#!/usr/bin/env bash
# Canevif sur PostgreSQL derrière HTTPS, visiteurs et administration générale compris : scripts/agent/preversion-essais/https-postgres.sh <image>
# Prépare l’étape B2 du lot 44 : les mêmes promesses que canevif.ps1, avec Compose. Tout est synthétique et disparaît à la fin.
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
export CANEVIF_IMAGE=${1:?Image de Canevif attendue} CANEVIF_PORT=${2:-8444}
project=essai-https-pg-$$ work=$(mktemp -d)
docker tag "$CANEVIF_IMAGE" "$project-monapp"
compose() { docker compose -p "$project" -f compose.yaml -f compose.postgres.yaml -f compose.https.yaml "$@"; }
finish() { status=$?; [ "$status" = 0 ] || compose logs --tail 30; compose down --volumes --timeout 10 > /dev/null 2>&1 || true; docker rmi "$project-monapp" > /dev/null 2>&1 || true; rm -rf "$work"; exit "$status"; }
trap finish EXIT
site=https://localhost:$CANEVIF_PORT
person=$(printf '{"name":"Essai","email":"essai@example.test","password":"%s"}' "$(openssl rand -hex 16)")
call() { curl --silent --insecure --noproxy '*' --max-time 20 --cookie "$work/pot" --cookie-jar "$work/pot" -H "Origin: $site" -H 'Content-Type: application/json' "$@"; }
expect() { [ "$2" = "$3" ] || { echo "ÉCHEC : $1 — attendu « $3 », obtenu « $2 »"; exit 1; }; echo "ok : $1"; }

compose up --detach --no-build --wait --wait-timeout 180 2> "$work/demarrage" || { cat "$work/demarrage"; exit 1; }
expect 'ouvert à ce PC seulement' "$(docker port "$(compose ps -q monapp)")" "4173/tcp -> 127.0.0.1:$CANEVIF_PORT"
expect 'la clé du certificat est privée' "$(compose exec -T monapp node -p "(require('node:fs').statSync('/var/lib/monapp/https.pem').mode&0o777).toString(8)")" 600
expect 'un compte se crée en HTTPS' "$(call -o /dev/null -w '%{http_code}' "$site/api/auth/register" -d "$person")" 201
compose stop monapp > /dev/null 2>&1
compose run --rm --no-deps -T schema node server/postgres/manage.mjs migrate --contract workspace-administration --contract visitor-options --contract space-openings --contract application-administration
compose up --detach --no-build --no-deps --wait monapp 2> /dev/null
expect 'personne n’administre encore' "$(call "$site/api/auth/me" | jq -r .applicationAdministrator)" null
compose exec -T monapp node server/manage-accounts.mjs administrator --email essai@example.test --add
expect 'administration générale' "$(call "$site/api/auth/me" | jq -r .applicationAdministrator)" true
board=$(call -H "X-MonApp-Account: $(call "$site/api/auth/me" | jq -r .user.id)" "$site/api/boards" -d '{"name":"Visite"}' | jq -r .board.id)
expect 'lien visiteur' "$(call -o /dev/null -w '%{http_code}' -H "X-MonApp-Account: $(call "$site/api/auth/me" | jq -r .user.id)" "$site/api/boards/$board/visitor-link" -d '{"durationHours":1,"role":"contribute"}')" 201
