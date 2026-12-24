#!/usr/bin/env bash
# Joue des essais du produit sur le vrai service PostgreSQL, postes compris : tests/postgres/served.sh [essais…]. Sans argument, tous ceux qui
# n’ouvrent pas eux-mêmes la base, n’en sauvegardent pas le fichier SQLite et ne rangent rien à côté de son fichier, sans ancienne version ni mode roulant. MONAPP_BOARD_DESKS=0 les rejoue sans poste ; PARTS=4 fichiers à la fois.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
[ -d /opt/node24/bin ] && export PATH="/opt/node24/bin:$PATH"
if [ -d /dev/shm ]; then memory=/dev/shm; else memory=${TMPDIR:-/tmp}; fi
export CANEVIF_TEST_POSTGRES=${CANEVIF_TEST_POSTGRES:-$(mktemp -d "$memory/canevif-pg-XXXXXX")}
started=
if [ ! -d "$CANEVIF_TEST_POSTGRES/data" ]; then tests/postgres/start.sh "$CANEVIF_TEST_POSTGRES" || { echo 'PostgreSQL n’a pas démarré.'; exit 1; }; started=1; fi
trap '[ -z "$started" ] || tests/postgres/stop.sh "$CANEVIF_TEST_POSTGRES"' EXIT
export CANEVIF_TEST_SERVED=modele_$$ NODE_NO_WARNINGS=1
node tests/postgres/served.mjs "$CANEVIF_TEST_SERVED" || exit 1
[ $# -gt 0 ] || mapfile -t files < <(grep -l temporaryDatabase tests/product/*.test.mjs | xargs grep -L 'node:sqlite\|server/store.mjs\|server/database.mjs\|scripts/backup.mjs\|dirname(\|database\.path +\|copyFile\|join(database\|startRelease\|rolling')
[ $# -gt 0 ] && files=("$@")
results=.local/logs/served${MONAPP_BOARD_DESKS:-}
rm -rf "$results" && mkdir -p "$results"
printf '%s\0' "${files[@]}" | xargs -0 -P "${PARTS:-4}" -I{} sh -c 'timeout 180 node --test --test-reporter=tap "$1" > "$2/$(basename "$1" .test.mjs).tap" 2>&1' _ {} "$results"
psql -q -h "$CANEVIF_TEST_POSTGRES" -U canevif postgres -c "DROP DATABASE $CANEVIF_TEST_SERVED WITH (FORCE)"
grep -hE '^# (tests|pass|fail|cancelled|skipped)' "$results"/*.tap | awk '{total[$2] += $3} END {for (name in total) print name, total[name]}'
failures=$(grep -E '^ *not ok' "$results"/*.tap | sed "s#^$results/##" | cut -c1-200)
[ -z "$failures" ] || { echo "$failures"; exit 1; }
