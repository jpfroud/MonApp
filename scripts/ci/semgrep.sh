#!/usr/bin/env bash
# Analyse statique du code, pour product.yml et surveillance.yml. La version de Semgrep est dans .github/outils/semgrep/requirements.txt, que Dependabot suit.
#   scripts/ci/semgrep.sh [rapport.json]
set -euo pipefail
cd "$(dirname "$0")/../.."
work=${RUNNER_TEMP:-$(mktemp -d)}
report=${1:-$work/semgrep-canevif.json}
version=$(sed -n 's/^semgrep==//p' .github/outils/semgrep/requirements.txt)
python3 -m venv "$work/semgrep"
"$work/semgrep/bin/pip" install --quiet --requirement .github/outils/semgrep/requirements.txt
status=0
"$work/semgrep/bin/semgrep" scan --metrics=off --config p/javascript --config p/typescript \
  --strict --error --timeout 30 --json --output "$report" server src || status=$?
python3 scripts/ci/semgrep.py "$report" "$status" "$version"
