#!/usr/bin/env bash
# Parcours navigateur en parallèle, un serveur et une base par fichier, puis le total et une ligne par échec.
# scripts/agent/browser-suite.sh [nom…]     noms de tests/browser sans extension ; tous les fichiers sans argument
# nom:ligne rejoue un seul scénario, à la ligne exacte de son test( : plusieurs scénarios d’un même fichier passent ainsi en parallèle.
# BROWSERS : moteurs à jouer (chromium), par exemple BROWSERS="firefox webkit" ; BROWSERS=all pour les trois.
# JOBS : nombre de fichiers simultanés (4). PORT_BASE : premier port (7000).
# Les journaux restent dans .local/logs/browser : nom.log pour Chromium, nom.firefox.log et nom.webkit.log.
# SLOW=250 : chaque message du direct arrive 250 ms plus tard, comme depuis un serveur distant. Journaux dans .local/logs/browser-250.
# SLOW_HTTP=250 : chaque réponse de /api aussi, journaux dans .local/logs/browser-250-http. Le parcours n’apprend alors rien avant la page.
# CANEVIF_TEST_DIR=scripts/agent/essais : les parcours joués à la main, par exemple pages-croisees.
# Les navigateurs refusent certains ports (5060, 5061, 6000…) : une plage qui en contient un est refusée d’emblée, au lieu d’échouer à l’ouverture.
cd "$(dirname "$0")/../.." || exit 1
# Tous les serveurs de la passe partagent un PostgreSQL jetable, une base par fichier.
if [ -z "${CANEVIF_TEST_POSTGRES:-}" ]; then exec tests/postgres/with.sh scripts/agent/browser-suite.sh "$@"; fi
[ -d /opt/node24/bin ] && export PATH="/opt/node24/bin:$PATH"
browsers=${BROWSERS:-chromium}
if [ "$browsers" = all ]; then browsers="chromium firefox webkit"; fi
for browser in $browsers; do
  case "$browser" in
    chromium) ;;
    firefox | webkit) others=1 ;;
    *) echo "BROWSERS=$BROWSERS : choisir parmi chromium, firefox et webkit, ou all." >&2; exit 1 ;;
  esac
done
if [ -z "${browsers// /}" ]; then echo "BROWSERS est vide : choisir parmi chromium, firefox et webkit, ou all." >&2; exit 1; fi
if [ -n "${others:-}" ]; then location=$(scripts/agent/engines.sh) || exit 1; eval "$location"; fi
# Certificats jetables : sans eux, les parcours visiteurs, TLS et OIDC se déclarent ignorés.
if [ -z "${CANEVIF_OIDC_BROWSER_CERTS:-}" ]; then certificates=$(scripts/agent/tls-certs.sh) || exit 1; eval "$certificates"; fi
export results=.local/logs/browser base=${PORT_BASE:-7000}
if [ "${SLOW:-0}" != 0 ] || [ "${SLOW_HTTP:-0}" != 0 ]; then
  results=$results-${SLOW:-0}
  if [ "${SLOW_HTTP:-0}" != 0 ]; then results=$results-http; fi
  export CANEVIF_SLOW_LIVE=${SLOW:-0} CANEVIF_SLOW_HTTP=${SLOW_HTTP:-0} NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--import $PWD/scripts/agent/slow-live.mjs"
fi
mkdir -p "$results"
if [ $# -eq 0 ]; then set -- $(ls tests/browser/*.spec.mjs | xargs -n1 basename -s .spec.mjs); fi
runs=()
for browser in $browsers; do
  for name in "$@"; do if [ "$browser" = chromium ]; then runs+=("$name"); else runs+=("$name.$browser"); fi; done
done
for port in 1719 1720 1723 2049 3659 4045 4190 5060 5061 6000 6566 6665 6666 6667 6668 6669 6679 6697 10080; do
  if [ "$port" -gt "$base" ] && [ "$port" -le $((base + ${#runs[@]})) ]; then echo "PORT_BASE=$base : les navigateurs refusent le port $port de cette plage." >&2; exit 1; fi
done
for run in "${runs[@]}"; do rm -f "$results/$run.log"; done
one() {
  local name=$1 browser=chromium
  case "$1" in *.firefox | *.webkit) name=${1%.*} browser=${1##*.} ;; esac
  local file=${name%%:*} line=${name#"${name%%:*}"}
  local folder; folder=$(mktemp -d "$PWD/.local/parcours-XXXXXX")
  CANEVIF_TEST_FOLDER=$folder CANEVIF_BROWSER=$browser CANEVIF_TEST_PORT=$((base + $2)) timeout 1800 node_modules/.bin/playwright test -c scripts/agent/playwright.config.mjs "${CANEVIF_TEST_DIR:-tests/browser}/$file.spec.mjs$line" \
    > "$results/$1.log" 2>&1
  echo "sortie $?" >> "$results/$1.log"
  rm -rf "$folder"
}
export -f one
index=0
for run in "${runs[@]}"; do index=$((index + 1)); echo "$run $index"; done | xargs -P "${JOBS:-4}" -n 2 bash -c 'one "$0" "$1"'
node scripts/agent/browser-summary.mjs "${runs[@]}"
