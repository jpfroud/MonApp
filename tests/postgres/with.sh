#!/usr/bin/env bash
# Lance une commande avec un PostgreSQL jetable, effacé à la fin : tests/postgres/with.sh node scripts/load.mjs --clients 12
# Par le pont d’essai (register.mjs), un chemin de fichier donné comme base devient une base de ce PostgreSQL.
set -uo pipefail
[ -d /opt/node24/bin ] && export PATH="/opt/node24/bin:$PATH"
here=$(cd "$(dirname "$0")" && pwd)
if [ -n "${CANEVIF_TEST_POSTGRES:-}" ]; then exec "$@"; fi
if [ -d /dev/shm ]; then memory=/dev/shm; else memory=${TMPDIR:-/tmp}; fi
CANEVIF_TEST_POSTGRES=$(mktemp -d "$memory/canevif-pg-XXXXXX")
export CANEVIF_TEST_POSTGRES
"$here/start.sh" "$CANEVIF_TEST_POSTGRES" || { echo 'PostgreSQL n’a pas démarré.' >&2; exit 1; }
# Sans lui, une longue passe garde toutes ses bases en mémoire.
node "$here/janitor.mjs" "$CANEVIF_TEST_POSTGRES" & janitor=$!
trap 'kill "$janitor" 2>/dev/null; "$here/stop.sh" "$CANEVIF_TEST_POSTGRES"' EXIT
trap 'exit 130' INT TERM
export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--import=file://$here/register.mjs?$CANEVIF_TEST_POSTGRES --disable-warning=ExperimentalWarning"
"$@"
