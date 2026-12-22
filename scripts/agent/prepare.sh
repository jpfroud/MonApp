#!/usr/bin/env bash
# Prépare un conteneur neuf pour travailler sur Canevif : dépendances, GStack et Spec Kit aux versions
# épinglées, historique Git complet (les tests de transition en ont besoin) et compilation.
# Relançable sans risque ; ne modifie aucun fichier suivi par Git.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p .local/logs

gstack_tag=v1.104.2.0
gstack_commit=778934c098f5d5c5e33931ed9c9ecee1807f9fe7
spec_kit_tag=v1.4.5

[ -d /opt/node24/bin ] && export PATH="/opt/node24/bin:$PATH"
export PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH"
node -e 'process.exit(process.versions.node.startsWith("24.") ? 0 : 1)' || { echo "Node.js 24 est requis." >&2; exit 1; }
command -v pnpm >/dev/null || corepack enable

history() {
  [ "$(git rev-parse --is-shallow-repository)" = false ] || git fetch --quiet --unshallow origin
}

application() {
  pnpm install --frozen-lockfile --ignore-scripts
  pnpm build
}

gstack() {
  local root="$HOME/.claude/skills/gstack"
  if [ ! -d "$root" ]; then
    mkdir -p "$HOME/.claude/skills"
    git clone --quiet --branch "$gstack_tag" --single-branch --depth 1 https://github.com/garrytan/gstack.git "$root"
  fi
  [ "$(git -C "$root" rev-parse HEAD)" = "$gstack_commit" ] || { echo "GStack n’est pas à la version $gstack_tag attendue." >&2; return 1; }
  "$root/bin/gstack-config" set telemetry off
  "$root/bin/gstack-config" set cross_project_learnings false
  "$root/bin/gstack-config" set proactive core
  (cd "$root" && ./setup --no-browser -q)
}

spec_kit() {
  command -v specify >/dev/null || uv tool install specify-cli --from "git+https://github.com/github/spec-kit.git@$spec_kit_tag"
  specify version
}

declare -A running
for step in history application gstack spec_kit; do
  "$step" > ".local/logs/$step.log" 2>&1 &
  running[$step]=$!
done
failed=0
for step in "${!running[@]}"; do
  if wait "${running[$step]}"; then echo "$step : prêt"; else echo "$step : échec, voir .local/logs/$step.log"; tail -5 ".local/logs/$step.log"; failed=1; fi
done
exit "$failed"
