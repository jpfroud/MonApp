#!/usr/bin/env bash
# Démarre compose.yaml avec une image déjà construite, puis éprouve ce que le guide promet : scripts/check-compose-postgres.sh <image>
# Liaison chiffrée, second service refusé, coupure de la base, sauvegarde rendue dans une base neuve, puis IA et SSO obligatoire par leurs surcharges. Tout est synthétique et disparaît à la fin.
set -euo pipefail
cd "$(dirname "$0")/.."
export CANEVIF_IMAGE=${1:?Image de Canevif attendue}
project=canevif-pg-$$
work=$(mktemp -d)
docker tag "$CANEVIF_IMAGE" "$project-canevif"
layers=(-f compose.yaml)
compose() { docker compose -p "$project" "${layers[@]}" "$@"; }
finish() { status=$?; [ "$status" = 0 ] || compose logs --tail 40; compose down --volumes --timeout 10 >/dev/null 2>&1 || true; docker rmi "$project-canevif" >/dev/null 2>&1 || true; exit "$status"; }
trap finish EXIT
sql() { compose exec -T postgres psql --no-psqlrc -v ON_ERROR_STOP=1 -At "$@"; }
site=http://127.0.0.1:4173
# Tiré au sort : une valeur écrite ici, même inventée, déclenche la détection de secrets.
person=$(printf '{"name":"Essai","email":"essai@example.test","password":"%s"}' "$(openssl rand -hex 16)")
post() { curl --silent --output "$work/reponse" --write-out '%{http_code}' --max-time 20 -H "Origin: $site" -H 'Content-Type: application/json' "$site$1" -d "$person"; }
expect() { [ "$2" = "$3" ] || { echo "ÉCHEC : $1 — attendu « $3 », obtenu « $2 »"; exit 1; }; echo "ok : $1"; }

up() { compose up --detach --no-build --wait --wait-timeout 120 2>"$work/demarrage" || { cat "$work/demarrage"; exit 1; }; }
up
expect 'un compte se crée' "$(post /api/auth/register)" 201
expect 'la liaison est chiffrée' "$(sql canevif -c "SELECT DISTINCT ssl FROM pg_stat_ssl JOIN pg_stat_activity USING (pid) WHERE usename = 'canevif'")" t
expect 'le compte du service ne crée rien' "$(sql canevif -c "SELECT has_schema_privilege('canevif', 'public', 'CREATE'), rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname = 'canevif'")" 'f|f'
second=$(compose run --rm --no-deps -T -v /var/lib/canevif canevif 2>&1 || true)
expect 'un second service refuse de servir, en le disant' "$(grep -c 'refuse de servir' <<<"$second")" 1

compose restart --timeout 30 postgres >/dev/null 2>&1
for _ in $(seq 30); do code=$(post /api/auth/login || true); [ "$code" = 200 ] && break; sleep 1; done
expect 'le service reprend seul après un redémarrage de la base' "$code" 200

# Les commandes de docs/operations/postgresql.md : archive prise en service, sortie sur le poste, puis rendue depuis le poste.
expect 'une sauvegarde se vérifie' "$(compose exec -T postgres bash /outils/sauvegarder.sh | grep -c '^Sauvegarde vérifiée : canevif-')" 1
mkdir "$work/sauvegardes"
compose cp postgres:/sauvegardes/. "$work/sauvegardes/" >/dev/null 2>&1
archive=$(basename "$work"/sauvegardes/canevif-*.dump)
expect 'une restauration refuse une base en service' "$(compose exec -T postgres bash /outils/restaurer.sh "$archive" 2>&1 | grep -c 'sert encore cette base' || true)" 1
expect 'une archive inconnue est refusée' "$(compose exec -T postgres bash /outils/restaurer.sh ../run/canevif-postgres 2>&1 | grep -c 'Donner le nom' || true)" 1
expect 'un compte se crée après la sauvegarde' "$(person=${person/essai@/tard@} post /api/auth/register)" 201
compose stop canevif >/dev/null 2>&1
compose exec -T postgres rm "/sauvegardes/$archive"
printf 'tronquée' > "$work/abimee.dump"; chmod 600 "$work/abimee.dump"
expect 'l’archive sortie n’est lisible que par son propriétaire' "$(stat -c %a "$work/sauvegardes/$archive")" 600
compose cp "$work/abimee.dump" postgres:/sauvegardes/ >/dev/null 2>&1
compose cp "$work/sauvegardes/$archive" postgres:/sauvegardes/ >/dev/null 2>&1
compose exec -T --privileged --user 0 postgres chown 26:0 /sauvegardes/abimee.dump "/sauvegardes/$archive"
compose exec -T postgres bash /outils/restaurer.sh abimee.dump >/dev/null 2>&1 && { echo 'ÉCHEC : une archive abîmée a été acceptée'; exit 1; }
expect 'une archive abîmée ne change rien' "$(sql postgres -c "SELECT string_agg(datname, ' ' ORDER BY datname) FROM pg_database WHERE datname LIKE 'canevif%'")" canevif
compose exec -T postgres bash /outils/restaurer.sh "$archive" > "$work/restauration.txt"
expect 'la sauvegarde se rend' "$(grep -c '^Sauvegarde rendue' "$work/restauration.txt")" 1
expect 'la fermeture des accès s’annonce avant, et se compte après' "$(sed -n '1p' "$work/restauration.txt" | grep -c 'fermera les sessions')$(grep -c '^Fermés : sessions : [1-9]' "$work/restauration.txt")" 11
expect 'aucune session de la sauvegarde ne se rouvre' "$(sql canevif -c 'SELECT count(*) FROM sessions')" 0
former=$(sql postgres -c "SELECT datname FROM pg_database WHERE datname LIKE 'canevif_avant_%'")
sql postgres -c 'ALTER DATABASE canevif RENAME TO canevif_refusee' -c "ALTER DATABASE $former RENAME TO canevif" >/dev/null
up
expect 'le retour à l’ancienne base la rend entière' "$(person=${person/essai@/tard@} post /api/auth/login)" 200
compose stop canevif >/dev/null 2>&1
sql postgres -c "ALTER DATABASE canevif RENAME TO $former" -c 'ALTER DATABASE canevif_refusee RENAME TO canevif' >/dev/null
up
expect 'le compte se retrouve dans la base restaurée' "$(post /api/auth/login)" 200
expect 'ce qui a suivi la sauvegarde reste dans l’ancienne base' "$(person=${person/essai@/tard@} post /api/auth/login)" 401
expect 'l’ancienne base est gardée' "$(sql postgres -c "SELECT count(*) FROM pg_database WHERE datname LIKE 'canevif_avant_%'")" 1

# IA et SSO ensemble, sans serveur d’IA ni fournisseur d’identité : les réglages arrivent, les secrets se lisent, le SSO devient obligatoire pour un espace.
openssl rand -hex 16 > "$work/cle-ia"; openssl rand -hex 16 > "$work/secret-oidc"; chmod 644 "$work/cle-ia" "$work/secret-oidc"
export CANEVIF_AI_BASE_URL=https://ia.example.test/v1 CANEVIF_AI_MODEL=modele-essai CANEVIF_AI_KEY_PATH=$work/cle-ia
export CANEVIF_PUBLIC_ORIGIN=https://canevif.example.test CANEVIF_OIDC_ISSUER=https://identite.example.test/oidc CANEVIF_OIDC_CLIENT_ID=canevif CANEVIF_OIDC_SECRET_PATH=$work/secret-oidc
layers+=(-f compose.ai.yaml -f compose.oidc.yaml)
up
expect 'le SSO est réglé' "$(curl --silent --max-time 20 -H 'Host: canevif.example.test' "$site/api/auth/oidc/config" | grep -c '"enabled":true')" 1
expect 'l’IA est réglée, son serveur manque' "$(compose exec -T canevif node server/ai/check.mjs 2>&1 | grep -c 'L’IA n’est pas utilisable' || true)" 1
sql canevif >/dev/null <<SQL
INSERT INTO organizations (id, name) VALUES ('espace-essai', 'Essai');
INSERT INTO organization_members (organization_id, user_id, role) SELECT 'espace-essai', id, 'owner' FROM users;
INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) SELECT '$CANEVIF_OIDC_ISSUER', 'sujet-essai', id, '2026-01-01T00:00:00.000Z' FROM users;
SQL
owner=$(sql canevif -c 'SELECT id FROM users')
compose stop canevif >/dev/null 2>&1
compose run --rm --no-deps -T schema node server/postgres/manage.mjs migrate --contract organization-sso >/dev/null 2>&1
require() { compose run --rm --no-deps -T canevif node scripts/prepare-organization-sso.mjs --organization espace-essai --owner "$owner" --max-auth-age-seconds 300 --expected-version 0 "$@" 2>/dev/null; }
expect 'le SSO obligatoire se joue à blanc' "$(require | grep -c '"prepared":false,"policyVersion":1')" 1
expect 'le SSO obligatoire s’applique' "$(require --apply | grep -c '"prepared":true,"policyVersion":1')" 1
expect 'sans son réglage, le service refuse de démarrer' "$(compose run --rm --no-deps -T canevif 2>&1 | grep -c 'organization_sso_policy_activation_unavailable' | sed 's/[1-9][0-9]*/oui/')" oui
export CANEVIF_ORGANIZATION_SSO_RUNTIME=1
up
expect 'avec son réglage, le service démarre' "$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 20 -H 'Host: canevif.example.test' "$site/api/ready")" 200
