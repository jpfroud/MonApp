#!/usr/bin/env bash
# Détection de secrets, avec l'outil et la version de la CI : à lancer après « git commit », avant « git push ».
#   scripts/agent/secrets.sh            lit les commits que la branche distante n'a pas encore
#   scripts/agent/secrets.sh --tout     relit tout l'historique, comme la CI
#   scripts/agent/secrets.sh --ci       pareil, sans dire où : les journaux de la CI sont publics
# Une alerte arrivée dans l'historique partagé y reste : corriger avant de pousser. Pour un essai, tirer le mot de passe au sort.
set -euo pipefail
cd "$(dirname "$0")/../.."
version=8.30.1 empreinte=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
outil=.local/gitleaks-$version
if [ ! -x "$outil/gitleaks" ]; then
  mkdir -p "$outil"
  curl --fail --retry 5 --silent --show-error --location "https://github.com/gitleaks/gitleaks/releases/download/v$version/gitleaks_${version}_linux_x64.tar.gz" --output "$outil/archive.tar.gz"
  echo "$empreinte  $outil/archive.tar.gz" | sha256sum --check --quiet
  tar -xzf "$outil/archive.tar.gz" -C "$outil" gitleaks
fi
if [ "${1:-}" = --ci ]; then exec "$outil/gitleaks" git --redact --no-banner --ignore-gitleaks-allow .; fi
if [ "${1:-}" = --tout ]; then exec "$outil/gitleaks" git --redact --verbose --no-banner --ignore-gitleaks-allow .; fi
exec "$outil/gitleaks" git --redact --verbose --no-banner --ignore-gitleaks-allow --log-opts='HEAD --not --remotes=origin' .
