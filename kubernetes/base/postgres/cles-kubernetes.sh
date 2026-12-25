#!/usr/bin/env bash
# Pour le Job canevif-cles : rejoue cles.sh, le même qu’avec compose, puis range le résultat dans des Secrets du cluster.
# Chaque Secret se crée d’un seul geste, ou reste celui qui existait. Aucune valeur ne va au journal ni en argument d’une commande.
set -euo pipefail
umask 077
mkdir -p /cles/{sauvegardes,base,schema,service}
CANEVIF_NOM_BASE="canevif-postgres.$CANEVIF_PROJET.svc" bash /outils/cles.sh
for name in backup-password current; do openssl rand -hex 32 | tr -d '\n' > "/cles/$name"; done

account=/var/run/secrets/kubernetes.io/serviceaccount
# poser NOM TYPE clé=fichier…
poser() {
  local name=$1 type=$2 entry entries='' status
  shift 2
  for entry in "$@"; do entries+="${entries:+,}\"${entry%%=*}\":\"$(base64 -w0 < "${entry#*=}")\""; done
  printf '{"apiVersion":"v1","kind":"Secret","type":"%s","metadata":{"name":"%s","labels":{"app.kubernetes.io/name":"canevif-cles"}},"data":{%s}}' "$type" "$name" "$entries" > /tmp/secret.json
  printf 'header = "Authorization: Bearer %s"\n' "$(cat "$account/token")" > /tmp/acces
  status=$(curl --silent --show-error --retry 5 --retry-connrefused --config /tmp/acces --cacert "$account/ca.crt" --header 'Content-Type: application/json' \
    --data @/tmp/secret.json --output /dev/null --write-out '%{http_code}' "https://kubernetes.default.svc/api/v1/namespaces/$CANEVIF_PROJET/secrets")
  case "$status" in
    201) echo "Secret $name créé." ;;
    409) echo "Secret $name déjà là : gardé." ;;
    *) echo "Secret $name refusé par le cluster : $status." >&2; return 1 ;;
  esac
}
poser canevif-base Opaque owner-password=/cles/base/accounts/owner-password service-password=/cles/base/accounts/service-password backup-password=/cles/backup-password
# Sur OpenShift, le cluster donne ce certificat et le renouvelle.
[ "${CANEVIF_CERTIFICAT:-}" = cluster ] || poser canevif-postgres-tls kubernetes.io/tls tls.crt=/cles/base/tls/tls.crt tls.key=/cles/base/tls/tls.key ca.crt=/cles/service/ca.crt
# Docker Desktop à plusieurs pods : ils servent tous le même certificat, que le navigateur ne connaît pas.
if [ -n "${CANEVIF_HTTPS_NOM:-}" ]; then
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 365 -subj "/CN=$CANEVIF_HTTPS_NOM" -addext "subjectAltName=DNS:$CANEVIF_HTTPS_NOM" \
    -keyout /cles/https.key -out /cles/https.crt 2> /dev/null
  poser canevif-https kubernetes.io/tls tls.crt=/cles/https.crt tls.key=/cles/https.key
fi
poser canevif-cles Opaque current=/cles/current # Clés communes à plusieurs pods : docs/operations/plusieurs-pods.md.
