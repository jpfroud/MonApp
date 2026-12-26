#!/usr/bin/env bash
# Serveur jetable pour les vérifications à l’écran : scripts/agent/serve.sh [start|stop|restart]
# Il sert dist/ depuis le disque : après une modification de l’interface, `pnpm build` suffit ;
# après une modification de server/, le relancer. La base est celle de scripts/dev-database.sh, servie par un seul serveur à la fois, ou CANEVIF_DB.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -d /opt/node24/bin ] && export PATH="/opt/node24/bin:$PATH"
port="${PORT:-4300}"
pid_file=".local/serve-$port.pid"
mkdir -p .local/logs

stop() {
  [ -f "$pid_file" ] || return 0
  kill "$(cat "$pid_file")" 2>/dev/null || true
  rm -f "$pid_file"
}

start() {
  local database; database=${CANEVIF_DB:-$(scripts/dev-database.sh)} || return 1
  PORT="$port" HOST=127.0.0.1 CANEVIF_DB="$database" setsid node server/index.mjs > ".local/logs/serve-$port.log" 2>&1 < /dev/null &
  echo $! > "$pid_file"
  for _ in $(seq 1 50); do
    curl -sf -o /dev/null "http://127.0.0.1:$port/api/health" && { echo "http://127.0.0.1:$port"; return 0; }
    sleep 0.2
  done
  tail -5 ".local/logs/serve-$port.log" >&2
  return 1
}

case "${1:-start}" in
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  *) echo "usage : $0 [start|stop|restart]" >&2; exit 2 ;;
esac
