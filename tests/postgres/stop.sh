#!/usr/bin/env bash
# Arrête et efface le PostgreSQL jetable de start.sh.
set -euo pipefail
folder=$1
[ -f "$folder/data/postmaster.pid" ] && kill -QUIT "$(head -1 "$folder/data/postmaster.pid")" && sleep 1
[ -f "$folder/data/PG_VERSION" ] && rm -rf "$folder"
