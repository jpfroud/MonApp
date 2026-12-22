#!/usr/bin/env bash
# Parcours navigateur en parallèle, un serveur et une base par fichier, puis le total et une ligne par échec.
# scripts/agent/browser-suite.sh [nom…]     noms de tests/browser sans extension ; tous les fichiers sans argument
# nom:ligne rejoue un seul scénario : plusieurs scénarios d’un même fichier passent ainsi en parallèle.
# JOBS : nombre de fichiers simultanés (4). PORT_BASE : premier port (4400). Les journaux restent dans .local/logs/browser.
# SLOW=250 : chaque message du direct arrive 250 ms plus tard, comme depuis un serveur distant. Journaux dans .local/logs/browser-250.
# Chromium refuse certains ports (5060, 5061, 6000…) : une plage qui en contient un est refusée d’emblée, au lieu d’échouer à l’ouverture.
cd "$(dirname "$0")/../.." || exit 1
[ -d /opt/node24/bin ] && export PATH="/opt/node24/bin:$PATH"
# Certificats jetables : sans eux, les parcours visiteurs, TLS et OIDC se déclarent ignorés.
if [ -z "${MONAPP_OIDC_BROWSER_CERTS:-}" ]; then certificates=$(scripts/agent/tls-certs.sh) || exit 1; eval "$certificates"; fi
export results=.local/logs/browser base=${PORT_BASE:-4400}
if [ "${SLOW:-0}" != 0 ]; then
  results=$results-$SLOW
  export MONAPP_SLOW_LIVE=$SLOW NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--import $PWD/scripts/agent/slow-live.mjs"
fi
mkdir -p "$results"
if [ $# -eq 0 ]; then set -- $(ls tests/browser/*.spec.mjs | xargs -n1 basename -s .spec.mjs); fi
for port in 1719 1720 1723 2049 3659 4045 4190 5060 5061 6000 6566 6665 6666 6667 6668 6669 6679 6697 10080; do
  if [ "$port" -gt "$base" ] && [ "$port" -le $((base + $#)) ]; then echo "PORT_BASE=$base : Chromium refuse le port $port de cette plage." >&2; exit 1; fi
done
for name in "$@"; do rm -f "$results/$name.log"; done
one() {
  local file=${1%%:*} line=${1#"${1%%:*}"}
  MONAPP_TEST_PORT=$((base + $2)) timeout 1800 node_modules/.bin/playwright test -c scripts/agent/playwright.config.mjs "tests/browser/$file.spec.mjs$line" \
    > "$results/$1.log" 2>&1
  echo "sortie $?" >> "$results/$1.log"
}
export -f one
index=0
for name in "$@"; do index=$((index + 1)); echo "$name $index"; done | xargs -P "${JOBS:-4}" -n 2 bash -c 'one "$0" "$1"'
node scripts/agent/browser-summary.mjs "$@"
