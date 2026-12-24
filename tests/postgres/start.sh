#!/usr/bin/env bash
# Démarre un PostgreSQL jetable pour la suite produit : tests/postgres/start.sh DOSSIER [RÉGLAGES EN PLUS]. Sans réseau, sans durabilité, jamais pour de vraies données.
set -euo pipefail
folder=$1
bin=${POSTGRES_BIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}
as=()
if [ "$(id -u)" = 0 ]; then as=(setpriv --reuid=postgres --regid=postgres --clear-groups); fi
mkdir -p "$folder"
# Sans mot de passe : le dossier de la prise est la seule porte. Il ne s’ouvre à tous que pour root, dont PostgreSQL refuse le compte.
if [ "$(id -u)" = 0 ]; then chmod 777 "$folder"; else chmod 700 "$folder"; fi
"${as[@]}" "$bin/initdb" -D "$folder/data" -U canevif -A trust -E UTF8 --locale=C --no-sync > /dev/null
"${as[@]}" tee -a "$folder/data/postgresql.conf" > /dev/null <<CONF
listen_addresses = ''
unix_socket_directories = '$folder'
fsync = off
full_page_writes = off
synchronous_commit = off
wal_level = minimal
max_wal_senders = 0
shared_buffers = 1GB
max_connections = 400
autovacuum = off
checkpoint_timeout = 1h
max_wal_size = 8GB
jit = off
max_parallel_workers_per_gather = 0
${2:-}
CONF
"${as[@]}" "$bin/pg_ctl" -D "$folder/data" -l "$folder/journal" -w start > /dev/null
psql -q -h "$folder" -U canevif postgres -c 'CREATE TABLE canevif_essais (name text PRIMARY KEY, path text NOT NULL)'
