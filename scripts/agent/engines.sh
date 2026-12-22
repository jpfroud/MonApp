#!/usr/bin/env bash
# Firefox et WebKit aux versions du Playwright du projet, donc celles de la CI, avec leurs bibliothèques système.
# Une quarantaine de secondes la première fois, rien ensuite. Dossier à part : Playwright nettoie le sien
# et pourrait retirer le Chromium préinstallé de /opt/pw-browsers.
# eval "$(scripts/agent/engines.sh)" définit PLAYWRIGHT_BROWSERS_PATH.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -d /opt/node24/bin ] && export PATH="/opt/node24/bin:$PATH"
export PLAYWRIGHT_BROWSERS_PATH="$HOME/.cache/ms-playwright"
mkdir -p .local/logs "$PLAYWRIGHT_BROWSERS_PATH"

# Un seul lancement à la fois : apt refuse deux installations simultanées.
exec 9> "$PLAYWRIGHT_BROWSERS_PATH/canevif.lock"
flock 9
version=$(node_modules/.bin/playwright --version)
ready="$PLAYWRIGHT_BROWSERS_PATH/canevif-${version##* }"
if [ ! -f "$ready" ]; then
  echo "Installation de Firefox et WebKit, journal dans .local/logs/engines.log" >&2
  node_modules/.bin/playwright install --with-deps firefox webkit > .local/logs/engines.log 2>&1 \
    || { tail -5 .local/logs/engines.log >&2; exit 1; }
  touch "$ready"
fi
printf 'export PLAYWRIGHT_BROWSERS_PATH=%q\n' "$PLAYWRIGHT_BROWSERS_PATH"
