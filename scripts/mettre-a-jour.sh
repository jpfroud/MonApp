#!/usr/bin/env bash
# Linux, with Docker: updates the Canevif of this folder, with the settings of the one that is running: same Compose files, same project name,
# same variables. SSO, HTTPS, AI and closed registration therefore stay as they are, even if the window that set them is closed.
#   bash scripts/mettre-a-jour.sh            installs the version of this folder
#   ACCEPT=1 bash scripts/mettre-a-jour.sh   accepts the settings changed since in a file or in this window (ACCEPTER=1 still works)
#   bash scripts/mettre-a-jour.sh v1.0.4     goes back to this version, or moves to it
# A backup is made first. Nothing stops until the new image is built. Guide: docs/operations/installation.md.
set -euo pipefail

stop() { echo "STOPPED: $1" >&2; exit 1; }

# Tout est lu avant d’agir : changer de version remplace ce fichier pendant qu’il s’exécute.
main() {
  [ "$(basename "$(dirname "$0")")" = .git ] || [ "$(basename "$(dirname "$0")")" = scripts ] || stop 'run "bash scripts/mettre-a-jour.sh" from the Canevif folder.'
  local self; self=$(realpath "$0"); set -- "${1:-}"
  cd "$(dirname "$self")/.."
  local folder version=${1:-} found label project file name value
  folder=$(pwd -P)
  # Une seule à la fois dans ce dossier : deux ensemble pourraient ouvrir deux PostgreSQL sur les mêmes données. Lâché à la fin, même coupée.
  exec 8< "$folder"; ! command -v flock >/dev/null || flock --nonblock 8 || stop 'another update of this folder is running. Let it finish. Nothing changed.'
  command -v docker >/dev/null || stop 'Docker was not found.'
  # Le même Docker jusqu’au bout, même si une autre fenêtre en change.
  [ -n "${DOCKER_HOST:-}" ] || DOCKER_CONTEXT=$(docker context show) || stop 'Docker does not say which context it uses.'
  [ -n "${DOCKER_HOST:-}" ] || export DOCKER_CONTEXT
  found=$(docker ps -aq --filter label=com.docker.compose.service=canevif --filter "label=com.docker.compose.project.working_dir=$folder") || stop 'Docker does not answer.'
  [ -n "$found" ] || stop "no Canevif from this folder is in place, so its settings cannot be read. If 'docker compose down' removed it, first start it with its usual command, including its '-f' options, then try again. Nothing changed."
  if [ "$(wc -l <<<"$found")" != 1 ]; then
    [ "$(xargs docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' <<<"$found" | sort -u | wc -l)" = 1 ] || stop 'several Canevif installations come from this folder. Nothing changed.'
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
  for file in "${files[@]}"; do [ -r "$file" ] || stop "$file, which this Canevif uses, was not found. Nothing changed."; compose+=(-f "$file"); done
  IFS=, read -ra envs <<<"$(label .environment_file)"
  [ ${#envs[@]} -gt 0 ] || { [ ! -f .env ] || envs=("$folder/.env"); }
  for file in "${envs[@]}"; do [ -r "$file" ] || stop "$file, which this Canevif uses, was not found. Nothing changed."; compose+=(--env-file "$file"); fixed+=$(cat "$file")$'\n'; done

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
  [ -n "$base" ] || stop "the PostgreSQL container was removed: nothing says which database was in use, and it cannot be backed up. See 'docker volume ls --filter label=com.docker.compose.project=$project'. Nothing changed."
  keep CANEVIF_SAUVEGARDES_JOURS "$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$base" | sed -n 's/^CANEVIF_SAUVEGARDES_JOURS=//p')"

  # Avec les fichiers de la version en place : la base ne redémarre pas pour être sauvegardée.
  "${compose[@]}" config --quiet || stop 'the settings of this Canevif cannot be read back. Nothing changed.'
  # Une mise à jour coupée a pu laisser la base arrêtée : la relancer telle quelle.
  if [ -n "$base" ] && [ -z "$(docker ps -q --no-trunc --filter "id=$base")" ]; then
    # Jamais deux PostgreSQL sur les mêmes données.
    value=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/pgsql/data"}}{{.Name}}{{end}}{{end}}' "$base")
    [ -n "$value" ] || stop 'the database volume cannot be found. Nothing changed.'
    [ -z "$(docker ps -q --filter "volume=$value")" ] || stop "another container already uses the volume $value. Stop it first: 'docker ps --filter volume=$value'. Nothing changed."
    docker start "$base" >/dev/null 2>&1 || true
  fi
  local ready='' turn
  for turn in {1..60}; do
    [ -n "$base" ] && docker exec "$base" pg_isready -q -h 127.0.0.1 -U canevif -d canevif 2>/dev/null && { ready=1; break; }
    [ "$(docker inspect --format '{{.State.Status}}' "$base" 2>/dev/null)" = running ] || [ "$turn" -lt 5 ] || break
    sleep 1
  done
  if [ -n "$ready" ]; then
    echo 'Backing up the database...'
    docker exec "$base" bash /outils/sauvegarder.sh </dev/null || stop 'the backup failed. Nothing changed.'
  else
    [ -n "$version" ] || stop 'PostgreSQL does not start, so the database cannot be backed up. To go back to the previous version: bash .git/canevif-mettre-a-jour.sh vX.Y.Z'
    echo "PostgreSQL does not start: the database cannot be backed up. The data and the earlier backups stay in their volumes."
    read -rp "Type YES to go to $version anyway: " value
    [ "$value" = YES ] || [ "$value" = OUI ] || stop 'Nothing changed.'
  fi

  if [ -n "$version" ]; then
    git rev-parse --quiet --verify "$version^{commit}" >/dev/null || stop "version $version is unknown. Nothing changed."
    git checkout --quiet "$version" || stop "version $version cannot be checked out. Nothing changed."
  fi
  # Même nom d’image pour les trois services : une surcouche qui prend une image toute faite trouve celle-ci.
  version=$(git describe --tags --always 2>/dev/null || echo locale)
  export CANEVIF_IMAGE="canevif:${version//[^A-Za-z0-9_.-]/-}"
  # Les réglages en place doivent tous se retrouver, avant tout arrêt.
  settings=$("${compose[@]}" config canevif)
  for name in "${names[@]}"; do grep -qE "^ +$name: +[^ ]" <<<"$settings" || stop "the setting $name would be lost. The running Canevif did not change."; done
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
      }') || stop 'the settings could not be compared. Canevif is still running.'
  ! grep -qx AUTRE-BASE <<<"$value" || stop 'the files lead to another volume than the one of the current database. Canevif would open on other data. The running Canevif did not change.'
  [ -z "$value" ] || [ "${ACCEPT:-${ACCEPTER:-}}" = 1 ] || stop "these settings are no longer those of the running Canevif: $(tr '\n' ' ' <<<"$value"). A file or this window gives other ones. Fix them, or accept the change: ACCEPT=1 bash .git/canevif-mettre-a-jour.sh"
  echo "Building $CANEVIF_IMAGE. Canevif is still running..."
  "${compose[@]}" build --quiet || stop 'the build failed. Canevif is still running.'
  "${compose[@]}" up --detach --no-build --wait </dev/null || stop "the new version does not start. Your data is in place. Read 'docker compose --project-name $project logs', or go back: bash .git/canevif-mettre-a-jour.sh vX.Y.Z"
  echo "Canevif ${version} is running, with the same settings as before."
}
main "$@"
exit
