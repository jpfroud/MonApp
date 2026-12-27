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
fresh=canevif_neuve
former=canevif_avant_$(date -u +%Y%m%d_%H%M%S)
trap 'sql -c "DROP DATABASE IF EXISTS $fresh" || true' EXIT
sql -c "DROP DATABASE IF EXISTS $fresh" -c "CREATE DATABASE $fresh OWNER canevif_proprietaire TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C'"
pg_restore --username=canevif_proprietaire --dbname="$fresh" --no-owner --no-privileges --exit-on-error --single-transaction "/sauvegardes/$name"
psql --no-psqlrc --quiet --set ON_ERROR_STOP=1 "$fresh" -c 'ALTER COLLATION pg_catalog."und-x-icu" REFRESH VERSION' # Comme à chaque démarrage : comptes.sh.
# Une archive entière mais étrangère à Canevif s’arrête ici.
[ "$(psql --username=canevif_proprietaire --no-psqlrc -At "$fresh" -c "SELECT count(*) > 0 FROM public.cv_schema")" = t ]
# Une session, une visite, un jeton ou une invitation fermés depuis la sauvegarde se rouvriraient : tous se ferment, avant que cette base ne serve.
psql --username=canevif_proprietaire --no-psqlrc --quiet --set ON_ERROR_STOP=1 --single-transaction "$fresh" >/dev/null <<'SQL'
DO $fermer$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['sessions', 'board_visitor_sessions', 'board_visitor_links', 'board_activity_audience_sessions', 'board_read_grants', 'board_note_grants',
    'board_version_embeds', 'board_live_embeds', 'board_invites', 'organization_invites', 'organization_guest_invites'] LOOP
    IF to_regclass('public.' || name) IS NOT NULL THEN EXECUTE format('DELETE FROM public.%I', name); END IF;
  END LOOP;
END $fermer$;
SQL
sql <<SQL
BEGIN;
ALTER DATABASE canevif RENAME TO $former;
ALTER DATABASE $fresh RENAME TO canevif;
REVOKE ALL ON DATABASE canevif FROM PUBLIC;
GRANT CONNECT ON DATABASE canevif TO canevif;
COMMIT;
SQL
echo "Sauvegarde rendue : $name. L’ancienne base reste sous le nom $former."
echo "Sessions, liens de visite, intégrations, jetons, invitations et accès général par lien d’avant sont fermés : chacun se reconnecte, et les liens utiles se recréent."
echo "Droits et SSO obligatoire reviennent à la date de l’archive : les relire avant de relancer Canevif (docs/operations/postgresql.md)."
