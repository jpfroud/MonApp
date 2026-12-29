#!/usr/bin/env bash
# Linux, avec Docker : met à jour le Canevif de ce dossier, avec les réglages de celui qui tourne : mêmes fichiers Compose, même nom de projet,
# mêmes variables. SSO, HTTPS, IA et inscription fermée restent donc comme ils sont, même si la fenêtre qui les avait réglés est fermée.
#   bash scripts/mettre-a-jour.sh            installe la version de ce dossier
#   ACCEPTER=1 bash scripts/mettre-a-jour.sh   accepte les réglages changés depuis dans un fichier ou dans cette fenêtre
#   bash scripts/mettre-a-jour.sh v1.0.4     revient à cette version, ou passe à elle
# Une sauvegarde est faite d’abord. Tant que la nouvelle image n’est pas construite, rien ne s’arrête. Guide : docs/operations/installation.md.
set -euo pipefail

stop() { echo "ARRÊT : $1" >&2; exit 1; }

# Tout est lu avant d’agir : changer de version remplace ce fichier pendant qu’il s’exécute.
main() {
  [ "$(basename "$(dirname "$0")")" = .git ] || [ "$(basename "$(dirname "$0")")" = scripts ] || stop 'lancer « bash scripts/mettre-a-jour.sh » depuis le dossier de Canevif.'
  local self; self=$(realpath "$0"); set -- "${1:-}"
  cd "$(dirname "$self")/.."
  local folder version=${1:-} found label project file name value
  folder=$(pwd -P)
  # Une seule à la fois dans ce dossier : deux ensemble pourraient ouvrir deux PostgreSQL sur les mêmes données. Lâché à la fin, même coupée.
  exec 8< "$folder"; ! command -v flock >/dev/null || flock --nonblock 8 || stop 'une autre mise à jour de ce dossier est en cours. La laisser finir. Rien n’a changé.'
  command -v docker >/dev/null || stop 'Docker est introuvable.'
  # Le même Docker jusqu’au bout, même si une autre fenêtre en change.
  [ -n "${DOCKER_HOST:-}" ] || DOCKER_CONTEXT=$(docker context show) || stop 'Docker ne dit pas quel contexte il emploie.'
  [ -n "${DOCKER_HOST:-}" ] || export DOCKER_CONTEXT
  found=$(docker ps -aq --filter label=com.docker.compose.service=canevif --filter "label=com.docker.compose.project.working_dir=$folder") || stop 'Docker ne répond pas.'
  [ -n "$found" ] || stop "aucun Canevif de ce dossier n’est en place, donc ses réglages ne se lisent pas. S’il a été retiré par « docker compose down », le relancer d’abord avec sa commande habituelle, ses « -f » compris, puis recommencer. Rien n’a changé."
  if [ "$(wc -l <<<"$found")" != 1 ]; then
    [ "$(xargs docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' <<<"$found" | sort -u | wc -l)" = 1 ] || stop 'plusieurs Canevif viennent de ce dossier. Rien n’a changé.'
    # Un remplacement coupé en laisse deux, aux mêmes réglages : celui qui tourne, sinon le plus ancien.
    value=$(docker ps -q --filter label=com.docker.compose.service=canevif --filter "label=com.docker.compose.project.working_dir=$folder" | head -n 1)
    found=${value:-$(tail -n 1 <<<"$found")}
  fi
  # Une version plus ancienne n’a pas ce script : celui-ci reste, hors de l’arbre.
  [ ! -d .git ] || [ "$self" -ef .git/canevif-mettre-a-jour.sh ] || cp "$self" .git/canevif-mettre-a-jour.sh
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

  # La durée de garde des sauvegardes est du côté de la base.
  # Un remplacement coupé en laisse deux sur le même volume : celle qui tourne, sinon la plus ancienne, jamais les deux.
  local base; base=$(docker ps -q --filter label=com.docker.compose.service=postgres --filter "label=com.docker.compose.project=$project" | tail -n 1)
  base=${base:-$(docker ps -aq --filter label=com.docker.compose.service=postgres --filter "label=com.docker.compose.project=$project" | tail -n 1)}
  [ -n "$base" ] || stop "le conteneur de PostgreSQL a été retiré : rien ne dit quelle base servait, et elle ne peut pas être sauvegardée. Regarder « docker volume ls --filter label=com.docker.compose.project=$project ». Rien n’a changé."
  keep CANEVIF_SAUVEGARDES_JOURS "$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$base" | sed -n 's/^CANEVIF_SAUVEGARDES_JOURS=//p')"

  # Avec les fichiers de la version en place : la base ne redémarre pas pour être sauvegardée.
  "${compose[@]}" config --quiet || stop 'les réglages de ce Canevif ne se relisent pas. Rien n’a changé.'
  # Une mise à jour coupée a pu laisser la base arrêtée : la relancer telle quelle.
  if [ -n "$base" ] && [ -z "$(docker ps -q --no-trunc --filter "id=$base")" ]; then
    # Jamais deux PostgreSQL sur les mêmes données.
    value=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/pgsql/data"}}{{.Name}}{{end}}{{end}}' "$base")
    [ -n "$value" ] || stop 'le volume de la base ne se retrouve pas. Rien n’a changé.'
    [ -z "$(docker ps -q --filter "volume=$value")" ] || stop "un autre conteneur se sert déjà du volume $value. L’arrêter d’abord : « docker ps --filter volume=$value ». Rien n’a changé."
    docker start "$base" >/dev/null 2>&1 || true
  fi
  local ready='' turn
  for turn in {1..60}; do
    [ -n "$base" ] && docker exec "$base" pg_isready -q -h 127.0.0.1 -U canevif -d canevif 2>/dev/null && { ready=1; break; }
    [ "$(docker inspect --format '{{.State.Status}}' "$base" 2>/dev/null)" = running ] || [ "$turn" -lt 5 ] || break
    sleep 1
  done
  if [ -n "$ready" ]; then
    echo 'Sauvegarde de la base…'
    docker exec "$base" bash /outils/sauvegarder.sh </dev/null || stop 'la sauvegarde a échoué. Rien n’a changé.'
  else
    [ -n "$version" ] || stop 'PostgreSQL ne démarre pas, la base ne peut donc pas être sauvegardée. Pour revenir à la version d’avant : bash .git/canevif-mettre-a-jour.sh vX.Y.Z'
    echo "PostgreSQL ne démarre pas : la base ne peut pas être sauvegardée. Les données et les sauvegardes précédentes restent dans leurs volumes."
    read -rp "Taper OUI pour passer quand même à $version : " value
    [ "$value" = OUI ] || stop 'Rien n’a changé.'
  fi

  if [ -n "$version" ]; then
    git rev-parse --quiet --verify "$version^{commit}" >/dev/null || stop "la version $version est inconnue. Rien n’a changé."
    git checkout --quiet "$version" || stop "la version $version ne peut pas être prise. Rien n’a changé."
  fi
  # Même nom d’image pour les trois services : une surcouche qui prend une image toute faite trouve celle-ci.
  version=$(git describe --tags --always 2>/dev/null || echo locale)
  export CANEVIF_IMAGE="canevif:${version//[^A-Za-z0-9_.-]/-}"
  # Les réglages en place doivent tous se retrouver, avant tout arrêt.
  settings=$("${compose[@]}" config canevif)
  for name in "${names[@]}"; do grep -qE "^ +$name: +[^ ]" <<<"$settings" || stop "le réglage $name serait perdu. Le Canevif en service n’a pas changé."; done
  # Une valeur que les fichiers laissent choisir doit rester la même, par exemple l’inscription fermée. Seuls les noms s’affichent.
  value=$({ "${compose[@]}" config --format json; printf '\0'; docker inspect "$found" ${base:+"$base"}; printf '\0'; cat "${files[@]}"; } \
    | docker run --rm --interactive --network none --entrypoint node "$(docker inspect --format '{{.Image}}' "$found")" -e '
      const [next, now, files] = require("node:fs").readFileSync(0, "utf8").split("\0");
      const after = JSON.parse(next).services.canevif.environment, chosen = new Set([...files.matchAll(/\$\{(CANEVIF_\w+)/gu)].map(found => found[1]).concat("CANEVIF_PUBLIC_ORIGIN"));
      const [there, base] = JSON.parse(now), plan = JSON.parse(next);
      const port = (plan.services.canevif.ports ?? []).find(one => one.target === 4173), open = there.HostConfig.PortBindings?.["4173/tcp"]?.[0];
      const every = address => address || "0.0.0.0";
      if (every(port?.host_ip) !== every(open?.HostIp)) console.log("CANEVIF_ECOUTE");
      if (String(port?.published ?? "") !== String(open?.HostPort ?? "")) console.log("CANEVIF_PORT");
      for (const [secret, name] of [["canevif-oidc", "CANEVIF_OIDC_SECRET_PATH"], ["canevif-ai-key", "CANEVIF_AI_KEY_PATH"]]) {
        const mounted = there.Mounts.find(one => one.Destination === `/run/secrets/${secret}`);
        if ((plan.secrets?.[secret]?.file ?? "") !== (mounted?.Source ?? "")) console.log(name);
      }
      const data = (plan.services.postgres.volumes ?? []).find(one => one.target === "/var/lib/pgsql/data");
      const [planned, used] = [plan.volumes?.[data?.source]?.name ?? data?.source, base.Mounts.find(one => one.Destination === "/var/lib/pgsql/data")];
      if (!planned || planned !== (used?.Name || used?.Source)) console.log("AUTRE-BASE");
      const kept = base?.Config.Env.find(line => line.startsWith("CANEVIF_SAUVEGARDES_JOURS="))?.split("=")[1] ?? "";
      if (kept !== String(plan.services.postgres.environment?.CANEVIF_SAUVEGARDES_JOURS ?? "")) console.log("CANEVIF_SAUVEGARDES_JOURS");
      for (const line of there.Config.Env) {
        const [name, value] = [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)];
        if (chosen.has(name) && String(after[name] ?? "").replaceAll("$$", "$") !== value) console.log(name);
      }') || stop 'les réglages n’ont pas pu être comparés. Canevif sert toujours.'
  ! grep -qx AUTRE-BASE <<<"$value" || stop 'les fichiers mènent à un autre volume que celui de la base en place. Canevif s’ouvrirait sur d’autres données. Le Canevif en service n’a pas changé.'
  [ -z "$value" ] || [ "${ACCEPTER:-}" = 1 ] || stop "ces réglages ne sont plus ceux du Canevif en service : $(tr '\n' ' ' <<<"$value"). Un fichier ou cette fenêtre en donne d’autres. Les corriger, ou accepter le changement : ACCEPTER=1 bash .git/canevif-mettre-a-jour.sh"
  echo "Construction de $CANEVIF_IMAGE. Canevif sert encore…"
  "${compose[@]}" build --quiet || stop 'la construction a échoué. Canevif sert toujours.'
  "${compose[@]}" up --detach --no-build --wait </dev/null || stop "la nouvelle version ne démarre pas. Vos données sont en place. Lire « docker compose --project-name $project logs », ou revenir : bash .git/canevif-mettre-a-jour.sh vX.Y.Z"
  echo "Canevif ${version} est en service, avec les réglages d’avant."
}
main "$@"
exit
