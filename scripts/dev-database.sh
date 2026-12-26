#!/usr/bin/env bash
# La base de développement, gardée d’une fois à l’autre dans .local/postgres : scripts/dev-database.sh [start|stop]
# « start » la crée au besoin, met son schéma à jour et écrit son adresse, à donner à CANEVIF_DB. `pnpm dev` l’appelle de lui-même.
# Demande PostgreSQL 16 sur la machine ; sinon, « docker compose up --build » apporte le sien. Jamais pour de vraies données.
set -euo pipefail
cd "$(dirname "$0")/.."
bin=${POSTGRES_BIN:-$(ls -d /usr/lib/postgresql/*/bin /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin 2>/dev/null | sort -V | tail -1 || true)}
[ -n "$bin" ] || { echo 'PostgreSQL 16 est absent de cette machine : l’installer, ou lancer « docker compose up --build ».' >&2; exit 1; }
export POSTGRES_BIN=$bin PATH="$bin:$PATH"
root=$PWD/.local/postgres base=canevif_dev
as=(); if [ "$(id -u)" = 0 ]; then as=(setpriv --reuid=postgres --regid=postgres --clear-groups); fi
running() { "${as[@]}" "$bin/pg_ctl" -D "$root/data" status > /dev/null 2>&1; }
case "${1:-start}" in
  stop) if running; then "${as[@]}" "$bin/pg_ctl" -D "$root/data" -m fast stop > /dev/null; fi ;;
  start)
    mkdir -p .local "$root/fichiers"
    if [ ! -f "$root/data/PG_VERSION" ]; then tests/postgres/start.sh "$root" 'fsync = on
shared_buffers = 128MB
autovacuum = on' >&2; tests/postgres/service.sh "$root" "$base" >&2
    elif ! running; then
      # Une base créée par une version d’avant laissait son dossier ouvert à tous.
      if [ "$(id -u)" = 0 ]; then chown postgres "$root"; fi; chmod 700 "$root"
      "${as[@]}" "$bin/pg_ctl" -D "$root/data" -l "$root/journal" -w start > /dev/null; fi
    address() { echo "postgres://$1@localhost/$base?socket=$root&files=$root/fichiers"; }
    node --disable-warning=ExperimentalWarning server/postgres/manage.mjs migrate --database "$(address service_proprietaire)" --account service_canevif >&2
    address service_canevif ;;
  *) echo "usage : $0 [start|stop]" >&2; exit 2 ;;
esac
