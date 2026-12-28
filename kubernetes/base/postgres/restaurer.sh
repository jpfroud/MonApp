#!/usr/bin/env bash
# Pour compose : rend une sauvegarde dans une base neuve, puis échange les noms. L’ancienne base reste à côté. Canevif doit être arrêté :
#   docker compose exec postgres bash /outils/restaurer.sh canevif-….dump
# Tant que la nouvelle base n’est pas entière, rien ne change pour Canevif. Guide : docs/operations/postgresql.md.
set -euo pipefail
export PGOPTIONS='-c client_min_messages=warning'
name=${1:-}
if [[ ! $name =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || [ ! -f "/sauvegardes/$name" ]; then
  echo 'Donner le nom d’une sauvegarde :' >&2; ls -1 /sauvegardes >&2; exit 2
fi
[ -r "/sauvegardes/$name" ] || { echo "Le compte de PostgreSQL ne peut pas lire $name : docker compose exec --privileged --user 0 postgres chown 26:0 /sauvegardes/$name" >&2; exit 2; }
sql() { psql --no-psqlrc --quiet --set ON_ERROR_STOP=1 -At postgres "$@"; }
present() { [ "$(sql -c "SELECT count(*) FROM pg_stat_activity WHERE datname = 'canevif' AND backend_type = 'client backend'")" != 0 ]; }
if present; then echo 'Canevif sert encore cette base. L’arrêter d’abord : docker compose stop canevif' >&2; exit 1; fi
echo "Cette restauration fermera les sessions, liens visiteurs, intégrations, jetons d’API, invitations et accès généraux par lien que contient la sauvegarde."
echo "Sans cela, ceux qui ont été retirés depuis se rouvriraient. Chacun se reconnectera, et les liens utiles seront à recréer, même en changeant seulement de machine."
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
  FOR place IN SELECT * FROM (VALUES ('sessions', 'sessions', 'true'), ('board_visitor_sessions', 'visites', 'true'), ('board_visitor_links', 'liens de visite', 'true'),
    ('board_activity_audience_sessions', 'participations par code', 'true'), ('board_read_grants', 'jetons de lecture', 'true'), ('board_note_grants', 'jetons d’écriture', 'true'),
    ('board_version_embeds', 'versions intégrées', 'true'), ('board_live_embeds', 'tableaux intégrés', 'true'),
    ('board_invites', 'accès généraux par lien', 'token_hash LIKE ''general:%'''), ('board_invites', 'invitations à un tableau', 'true'),
    ('organization_invites', 'invitations à un espace', 'true'), ('organization_guest_invites', 'invitations d’invités', 'true')) AS places (name, label, chosen) LOOP
    CONTINUE WHEN to_regclass('public.' || place.name) IS NULL;
    -- Compter ce qui servait encore ; effacer tout.
    EXECUTE format('WITH gone AS (DELETE FROM public.%I WHERE %s RETURNING *)
      SELECT count(*) FROM gone WHERE coalesce((to_jsonb(gone) ->> ''expires_at'')::bigint, 9223372036854775807) > extract(epoch FROM now()) * 1000', place.name, place.chosen) INTO total;
    IF total > 0 THEN told := told || (place.label || ' : ' || total); END IF;
  END LOOP;
  PERFORM set_config('canevif.fermes', coalesce(nullif(array_to_string(told, ' · '), ''), 'rien qui serve encore'), false);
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
echo "Sauvegarde rendue : $name. L’ancienne base reste sous le nom $former."
echo "Fermés : $closed."
echo "Chacun se reconnecte ; recréer les liens, invitations et jetons encore utiles. L’ancienne base permet de les comparer."
echo "Mots de passe, comptes, identités associées, droits et SSO obligatoire reviennent à la date de l’archive : les relire avant de relancer Canevif (docs/operations/postgresql.md)."
