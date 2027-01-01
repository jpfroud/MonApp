#!/usr/bin/env bash
# Joue des essais du produit sur PostgreSQL : tests/postgres/run.sh [essais…]. Sans argument, toute la suite. PARTS=4 fichiers à la fois.
# COVERAGE=1 mesure aussi les lignes de server/ jouées (coverage.mjs). SHARD=1/3 ne prend qu’un fichier sur trois. Résultats : .local/logs/postgres/<essai>.tap, puis un résumé par essai et par cause (report.mjs).
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
[ -d /opt/node24/bin ] && export PATH="/opt/node24/bin:$PATH"
if [ -d /dev/shm ]; then memory=/dev/shm; else memory=${TMPDIR:-/tmp}; fi
folder=${CANEVIF_TEST_POSTGRES:-$(mktemp -d "$memory/canevif-pg-XXXXXX")}
started=
if [ ! -d "$folder/data" ]; then tests/postgres/start.sh "$folder" || { echo 'PostgreSQL n’a pas démarré.'; exit 1; }; started=1; fi
results=.local/logs/postgres
mkdir -p "$results"
[ $# -gt 0 ] || { set -- tests/product/*.test.mjs tests/postgres/*.test.mjs tests/postgres/service/*.test.mjs; rm -f "$results"/*.tap "$results"/*.lcov; }
if [ -n "${SHARD:-}" ]; then mapfile -t files < <(printf '%s\n' "$@" | awk -v part="${SHARD%/*}" -v total="${SHARD#*/}" 'NR % total == part % total'); set -- "${files[@]}"; fi
node tests/postgres/janitor.mjs "$folder" & janitor=$!
# N’arrête et n’efface que ce que ce passage a démarré.
export CANEVIF_TEST_POSTGRES="$folder"
finish() { kill "$janitor" 2>/dev/null; [ -z "$started" ] || [ -n "${KEEP_POSTGRES:-}" ] || tests/postgres/stop.sh "$folder"; }
trap finish EXIT
trap 'exit 130' INT TERM
bridge="--import=file://$PWD/tests/postgres/register.mjs?$folder --disable-warning=ExperimentalWarning"
printf '%s\0' "$@" | xargs -0 -P "${PARTS:-4}" -I{} sh -c '
  # Les essais du service entrent par CANEVIF_DB, sans le pont.
  case "$1" in tests/postgres/service/*) ;; *) export NODE_OPTIONS="$3" ;; esac
  # Deux essais de dossiers différents peuvent porter le même nom : sans cela, le second résultat effacerait le premier.
  name="$2/$(basename "$1" .test.mjs)"
  case "$1" in *postgres/service/*) name="$2/service-$(basename "$1" .test.mjs)" ;; esac
  measure=
  [ -z "${COVERAGE:-}" ] || measure="--experimental-test-coverage --test-coverage-include=server/** --test-reporter=lcov --test-reporter-destination=$name.lcov"
  set -f
  timeout "${FILE_SECONDS:-420}" node --test $measure --test-reporter=tap --test-reporter-destination=stdout "$1" > "$name.tap" 2>&1' _ {} "$results" "$bridge"
node tests/postgres/report.mjs "$results" "$@"
