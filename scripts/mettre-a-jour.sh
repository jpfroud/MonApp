#!/usr/bin/env bash
# Linux, avec Docker : met à jour le Canevif de ce dossier, avec les réglages de celui qui tourne : mêmes fichiers Compose, même nom de projet,
# mêmes variables. SSO, HTTPS, IA et inscription fermée restent donc comme ils sont, même si la fenêtre qui les avait réglés est fermée.
#   bash scripts/mettre-a-jour.sh            installe la version de ce dossier
#   bash scripts/mettre-a-jour.sh v1.0.4     revient à cette version, ou passe à elle
# Une sauvegarde est faite d’abord. Tant que la nouvelle image n’est pas construite, rien ne s’arrête. Guide : docs/operations/installation.md.
set -euo pipefail

stop() { echo "ARRÊT : $1" >&2; exit 1; }

# Tout est lu avant d’agir : changer de version remplace ce fichier pendant qu’il s’exécute.
main() {
  cd "$(dirname "$0")/.."
  local folder version=${1:-} found label project file name value
  folder=$(pwd -P)
  command -v docker >/dev/null || stop 'Docker est introuvable.'
  found=$(docker ps -aq --filter label=com.docker.compose.service=canevif --filter "label=com.docker.compose.project.working_dir=$folder") || stop 'Docker ne répond pas.'
  [ -n "$found" ] || stop "aucun Canevif de ce dossier n’est en place, donc ses réglages ne se lisent pas. S’il a été retiré par « docker compose down », le relancer d’abord avec sa commande habituelle, ses « -f » compris, puis recommencer. Rien n’a changé."
  [ "$(wc -l <<<"$found")" = 1 ] || stop 'plusieurs Canevif viennent de ce dossier. Rien n’a changé.'
  label() { docker inspect --format "{{index .Config.Labels \"com.docker.compose.project$1\"}}" "$found"; }
  project=$(label '')
  local compose=(docker compose --project-name "$project" --project-directory "$folder") files=() envs=() fixed=''
  IFS=, read -ra files <<<"$(label .config_files)"
  for file in "${files[@]}"; do [ -r "$file" ] || stop "$file, dont ce Canevif se sert, est introuvable. Rien n’a changé."; compose+=(-f "$file"); done
  IFS=, read -ra envs <<<"$(label .environment_file)"
  [ ${#envs[@]} -gt 0 ] || { [ ! -f .env ] || envs=("$folder/.env"); }
  for file in "${envs[@]}"; do [ -r "$file" ] || stop "$file, dont ce Canevif se sert, est introuvable. Rien n’a changé."; compose+=(--env-file "$file"); fixed+=$(cat "$file")$'\n'; done

  # Ce que la fenêtre ou un fichier donne passe devant ; le reste vient du conteneur en place. Aucune valeur ne s’affiche.
  keep() { [ -n "${!1+x}" ] || grep -qE "^[[:space:]]*(export[[:space:]]+)?$1=" <<<"$fixed" || export "$1=$2"; }
  local settings names=() bound mounted
  settings=$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$found")
  while IFS='=' read -r name value; do
    [[ $name == CANEVIF_* && $name != CANEVIF_ANCIENS* ]] || continue
    [ -z "$value" ] || names+=("$name")
    [ "$name" = CANEVIF_DB ] || keep "$name" "$value"
  done <<<"$settings"
  value=$(sed -n 's/^CANEVIF_PUBLIC_ORIGIN=//p' <<<"$settings")
  if [[ $value =~ ^https://(\[[^]]+\]|[^:/]+) ]]; then keep CANEVIF_HOTE "${BASH_REMATCH[1]}"; fi
  bound=$(docker inspect --format '{{range (index .HostConfig.PortBindings "4173/tcp")}}{{println .HostIp .HostPort}}{{end}}' "$found")
  if read -r name value <<<"$bound" && [ -n "$value" ]; then keep CANEVIF_ECOUTE "$name"; keep CANEVIF_PORT "$value"; fi
  mounted=$(docker inspect --format '{{range .Mounts}}{{println .Destination .Source}}{{end}}' "$found")
  while read -r name value; do
    case $name in
      /run/secrets/canevif-oidc) keep CANEVIF_OIDC_SECRET_PATH "$value" ;;
      /run/secrets/canevif-ai-key) keep CANEVIF_AI_KEY_PATH "$value" ;;
    esac
  done <<<"$mounted"

  # Avec les fichiers de la version en place : la base ne redémarre pas pour être sauvegardée.
  "${compose[@]}" config --quiet || stop 'les réglages de ce Canevif ne se relisent pas. Rien n’a changé.'
  [ -n "$("${compose[@]}" ps --quiet --status running postgres)" ] || stop 'PostgreSQL ne tourne pas : relancer d’abord Canevif avec sa commande habituelle, puis recommencer. Rien n’a changé.'
  echo 'Sauvegarde de la base…'
  "${compose[@]}" exec -T postgres bash /outils/sauvegarder.sh </dev/null || stop 'la sauvegarde a échoué. Rien n’a changé.'

  if [ -n "$version" ]; then
    git rev-parse --quiet --verify "$version^{commit}" >/dev/null || stop "la version $version est inconnue. Rien n’a changé."
    git checkout --quiet "$version" || stop "la version $version ne peut pas être prise. Rien n’a changé."
  fi
  # Même nom d’image pour les trois services : une surcouche qui prend une image toute faite trouve celle-ci.
  version=$(git describe --tags --always 2>/dev/null || echo locale)
  export CANEVIF_IMAGE="canevif:${version//[^A-Za-z0-9_.-]/-}"
  # Les réglages en place doivent tous se retrouver, avant tout arrêt.
  settings=$("${compose[@]}" config canevif)
  for name in "${names[@]}"; do grep -qE "^ +$name: +[^ ]" <<<"$settings" || stop "le réglage $name serait perdu. Rien n’a changé pour le Canevif en service ; sauvegarde faite."; done
  echo "Construction de $CANEVIF_IMAGE. Canevif sert encore…"
  "${compose[@]}" build --quiet || stop 'la construction a échoué. Canevif sert toujours.'
  "${compose[@]}" up --detach --no-build --wait </dev/null || stop "la nouvelle version ne démarre pas. Vos données sont en place, et la sauvegarde est faite. Lire « docker compose --project-name $project logs », ou revenir : bash scripts/mettre-a-jour.sh vX.Y.Z"
  echo "Canevif ${version} est en service, avec les réglages d’avant."
}
main "$@"
exit
