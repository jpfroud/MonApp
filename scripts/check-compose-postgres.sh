#!/usr/bin/env bash
# Démarre compose.postgres.yaml avec une image déjà construite, puis éprouve ce que le guide promet : scripts/check-compose-postgres.sh <image>
# Liaison chiffrée, second service refusé, coupure de la base, sauvegarde rendue dans une base neuve. Tout est synthétique et disparaît à la fin.
set -euo pipefail
cd "$(dirname "$0")/.."
export CANEVIF_IMAGE=${1:?Image de Canevif attendue}
project=canevif-pg-$$
work=$(mktemp -d)
docker tag "$CANEVIF_IMAGE" "$project-monapp"
compose() { docker compose -p "$project" -f compose.yaml -f compose.postgres.yaml "$@"; }
finish() { status=$?; [ "$status" = 0 ] || compose logs --tail 40; compose down --volumes --timeout 10 >/dev/null 2>&1 || true; docker rmi "$project-monapp" >/dev/null 2>&1 || true; exit "$status"; }
trap finish EXIT
sql() { compose exec -T postgres psql --no-psqlrc -v ON_ERROR_STOP=1 -At "$@"; }
site=http://127.0.0.1:4173
# Tiré au sort : une valeur écrite ici, même inventée, déclenche la détection de secrets.
person=$(printf '{"name":"Essai","email":"essai@example.test","password":"%s"}' "$(openssl rand -hex 16)")
post() { curl --silent --output "$work/reponse" --write-out '%{http_code}' --max-time 20 -H "Origin: $site" -H 'Content-Type: application/json' "$site$1" -d "$person"; }
expect() { [ "$2" = "$3" ] || { echo "ÉCHEC : $1 — attendu « $3 », obtenu « $2 »"; exit 1; }; echo "ok : $1"; }

compose up --detach --no-build --wait --wait-timeout 120 2>"$work/demarrage" || { cat "$work/demarrage"; exit 1; }
expect 'un compte se crée' "$(post /api/auth/register)" 201
expect 'la liaison est chiffrée' "$(sql canevif -c "SELECT DISTINCT ssl FROM pg_stat_ssl JOIN pg_stat_activity USING (pid) WHERE usename = 'canevif'")" t
expect 'le compte du service ne crée rien' "$(sql canevif -c "SELECT has_schema_privilege('canevif', 'public', 'CREATE'), rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname = 'canevif'")" 'f|f'
second=$(compose run --rm --no-deps -T -v /var/lib/monapp monapp 2>&1 || true)
expect 'un second service refuse de servir, en le disant' "$(grep -c 'refuse de servir' <<<"$second")" 1

compose restart --timeout 30 postgres >/dev/null 2>&1
for _ in $(seq 30); do code=$(post /api/auth/login || true); [ "$code" = 200 ] && break; sleep 1; done
expect 'le service reprend seul après un redémarrage de la base' "$code" 200

# Les commandes de docs/operations/postgresql.md.
compose exec -T postgres pg_dump --format=custom --no-owner --no-privileges canevif > "$work/canevif.dump"
compose stop monapp >/dev/null 2>&1
sql postgres -c 'ALTER DATABASE canevif RENAME TO canevif_avant' -c "CREATE DATABASE canevif OWNER canevif_proprietaire TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C'" >/dev/null
compose exec -T postgres pg_restore --username=canevif_proprietaire --dbname=canevif --no-owner --no-privileges --exit-on-error --single-transaction < "$work/canevif.dump"
compose run --rm --no-deps -T schema
compose up --detach --no-build --no-deps --wait monapp 2>/dev/null
expect 'le compte se retrouve dans la base restaurée' "$(post /api/auth/login)" 200
