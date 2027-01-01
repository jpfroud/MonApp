#!/usr/bin/env bash
# Pour compose : rend une sauvegarde dans une base neuve, puis échange les noms. L’ancienne base reste à côté. Canevif doit être arrêté :
#   docker compose exec postgres bash /outils/restaurer.sh canevif-….dump
# Tant que la nouvelle base n’est pas entière, rien ne change pour Canevif. Guide : docs/operations/postgresql.md.
set -euo pipefail
export PGOPTIONS='-c client_min_messages=warning'
name=${1:-}
if [[ ! $name =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || [ ! -f "/sauvegardes/$name" ]; then
  echo 'Give the name of a backup:' >&2; ls -1 /sauvegardes >&2; exit 2
fi
[ -r "/sauvegardes/$name" ] || { echo "The PostgreSQL account cannot read $name: docker compose exec --privileged --user 0 postgres chown 26:0 /sauvegardes/$name" >&2; exit 2; }
sql() { psql --no-psqlrc --quiet --set ON_ERROR_STOP=1 -At postgres "$@"; }
present() { [ "$(sql -c "SELECT count(*) FROM pg_stat_activity WHERE datname = 'canevif' AND backend_type = 'client backend'")" != 0 ]; }
if present; then echo 'Canevif still uses this database. Stop it first: docker compose stop canevif' >&2; exit 1; fi
echo "This restore will close the sessions, visitor links, embeds, API tokens, invitations and general access by link that the backup contains."
echo "Otherwise, those removed since would open again. Everyone will sign in again, and the links you need will have to be created again, even if you only change machines."
fresh=canevif_neuve
former=canevif_avant_$(date -u +%Y%m%d_%H%M%S)
trap 'sql -c "DROP DATABASE IF EXISTS $fresh" || true' EXIT
sql -c "DROP DATABASE IF EXISTS $fresh" -c "CREATE DATABASE $fresh OWNER canevif_proprietaire TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C'"
pg_restore --username=canevif_proprietaire --dbname="$fresh" --no-owner --no-privileges --exit-on-error --single-transaction "/sauvegardes/$name"
psql --no-psqlrc --quiet --set ON_ERROR_STOP=1 "$fresh" -c 'ALTER COLLATION pg_catalog."und-x-icu" REFRESH VERSION' # Comme à chaque démarrage : comptes.sh.
# Une archive entière mais étrangère à Canevif s’arrête ici.
[ "$(psql --username=canevif_proprietaire --no-psqlrc -At "$fresh" -c "SELECT count(*) > 0 FROM public.cv_schema")" = t ]
# Une session, une visite, un jeton ou une invitation fermés depuis la sauvegarde se rouvriraient : tous se ferment, avant que cette base ne serve.
closed=$(psql --username=canevif_proprietaire --no-psqlrc --quiet -At --set ON_ERROR_STOP=1 --single-transaction "$fresh" <<'SQL'
DO $fermer$ DECLARE place record; total bigint; told text[] := '{}'; BEGIN
  FOR place IN SELECT * FROM (VALUES ('sessions', 'sessions', 'true'), ('board_visitor_sessions', 'visits', 'true'), ('board_visitor_links', 'visitor links', 'true'),
    ('board_activity_audience_sessions', 'participations by code', 'true'), ('board_read_grants', 'read tokens', 'true'), ('board_note_grants', 'write tokens', 'true'),
    ('board_version_embeds', 'embedded versions', 'true'), ('board_live_embeds', 'embedded boards', 'true'),
    ('board_invites', 'general access by link', 'token_hash LIKE ''general:%'''), ('board_invites', 'board invitations', 'true'),
    ('organization_invites', 'workspace invitations', 'true'), ('organization_guest_invites', 'guest invitations', 'true')) AS places (name, label, chosen) LOOP
    CONTINUE WHEN to_regclass('public.' || place.name) IS NULL;
    -- Compter ce qui servait encore ; effacer tout.
    EXECUTE format('WITH gone AS (DELETE FROM public.%I WHERE %s RETURNING *)
      SELECT count(*) FROM gone WHERE coalesce((to_jsonb(gone) ->> ''expires_at'')::bigint, 9223372036854775807) > extract(epoch FROM now()) * 1000', place.name, place.chosen) INTO total;
    IF total > 0 THEN told := told || (place.label || ': ' || total); END IF;
  END LOOP;
  PERFORM set_config('canevif.fermes', coalesce(nullif(array_to_string(told, ', '), ''), 'nothing still in use'), false);
END $fermer$;
SELECT current_setting('canevif.fermes');
SQL
)
sql <<SQL
BEGIN;
ALTER DATABASE canevif RENAME TO $former;
ALTER DATABASE $fresh RENAME TO canevif;
REVOKE ALL ON DATABASE canevif FROM PUBLIC;
GRANT CONNECT ON DATABASE canevif TO canevif;
COMMIT;
SQL
echo "Backup restored: $name. The former database stays under the name $former."
echo "Closed: $closed."
echo "Everyone signs in again; create the links, invitations and tokens you still need again. The former database lets you compare them."
echo "Passwords, accounts, linked identities, access rights and mandatory SSO go back to the date of the archive: review them before starting Canevif again (docs/operations/postgresql.md)."
