#!/usr/bin/env bash
# Joue pour de vrai scripts/mettre-a-jour.sh : une installation avec HTTPS, IA et inscription fermée, réglée dans une fenêtre refermée depuis,
# passe à la version suivante puis revient, sans perdre un réglage. Environ une minute.
#   IMAGE=canevif:<déjà construite> scripts/agent/essais/mise-a-jour-linux.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
image=${IMAGE:?Image de Canevif déjà construite} project=essai-mise-a-jour-$$ port=${PORT:-8499}
work=$(mktemp -d)
base=(docker compose -p "$project" -f compose.yaml -f compose.https.yaml -f compose.ai.yaml -f a-moi.yaml)
finish() { cd "$work"; docker rm -f "$project-canevif-1" "$project-schema-1" "$project-postgres-1" "$project-postgres-cles-1" > /dev/null 2>&1 || true
  docker volume ls -q --filter "label=com.docker.compose.project=$project" | xargs -r docker volume rm > /dev/null; docker network ls -q --filter "label=com.docker.compose.project=$project" | xargs -r docker network rm > /dev/null; rm -rf "$work"; }
trap finish EXIT
git ls-files -z compose*.yaml kubernetes/base/postgres scripts/mettre-a-jour.sh | xargs -0 cp --parents -t "$work"
cd "$work"
g() { GIT_CONFIG_GLOBAL=/dev/null git -c user.name=essai -c user.email=essai@example.test "$@"; }
printf 'FROM %s AS production\nLABEL essai=1\n' "$image" > Dockerfile
# shellcheck disable=SC2016
echo 'services: { canevif: { environment: { CANEVIF_PASSWORD_REGISTRATION: "${CANEVIF_PASSWORD_REGISTRATION-1}" } } }' > a-moi.yaml
openssl rand -hex 16 > cle-ia; chmod 640 cle-ia; chgrp 0 cle-ia 2> /dev/null || true; echo cle-ia > .gitignore
g init -q -b main; g add .; g commit -qm un; g tag v9.0.1; sed -i s/essai=1/essai=2/ Dockerfile; g commit -qam deux; g tag v9.0.2; g tag v9.0.3-rc.1; g checkout -q v9.0.1
env CANEVIF_IMAGE="$image" CANEVIF_PORT="$port" CANEVIF_AI_BASE_URL=https://ia.example.test/v1 CANEVIF_AI_MODEL='un modèle' CANEVIF_AI_KEY_PATH="$work/cle-ia" CANEVIF_PASSWORD_REGISTRATION=0 \
  "${base[@]}" up -d --no-build --wait > /dev/null 2>&1
settings() { docker inspect "$project-canevif-1" --format '{{json .HostConfig.PortBindings}}{{range .Config.Env}}{{println .}}{{end}}{{range .Mounts}}{{println .Destination .Source}}{{end}}' | sort; }
label() { docker inspect "$project-canevif-1" --format '{{index .Config.Labels "essai"}}'; }
before=$(settings)
grep -q '^CANEVIF_PASSWORD_REGISTRATION=0$' <<< "$before"
g checkout -q "$(g tag --sort=-version:refname | grep -Em1 '^v[0-9.]+$')" && bash scripts/mettre-a-jour.sh > sortie 2>&1 || { cat sortie; exit 1; }
[ "$(label)" = 2 ] && [ "$(settings)" = "$before" ] || { echo 'ÉCHEC : la mise à jour a changé un réglage ou de version.'; exit 1; }
bash scripts/mettre-a-jour.sh v9.0.1 > sortie 2>&1 || { cat sortie; exit 1; }
[ "$(label)" = 1 ] && [ "$(settings)" = "$before" ] || { echo 'ÉCHEC : le retour a changé un réglage ou de version.'; exit 1; }
curl -fsk --noproxy '*' "https://localhost:$port/api/ready" > /dev/null
# Un fichier .env qui rouvrirait l’inscription : refusé par son nom. Base laissée arrêtée par une coupure : reprise.
echo CANEVIF_PASSWORD_REGISTRATION=1 > .env; ! bash scripts/mettre-a-jour.sh > sortie 2>&1; grep -q 'CANEVIF_PASSWORD_REGISTRATION' sortie; rm .env
echo CANEVIF_ECOUTE=0.0.0.0 > .env; ! bash scripts/mettre-a-jour.sh > sortie 2>&1; grep -q 'CANEVIF_ECOUTE' sortie; rm .env
# Une seconde base créée, jamais lancée, par un remplacement coupé : elle ne démarre pas à côté de la première.
docker create --name "$project-double" --label com.docker.compose.service=postgres --label "com.docker.compose.project=$project" --label com.docker.compose.oneoff=False "$image" node -e 0 > /dev/null
(cd / && bash "$work/scripts/mettre-a-jour.sh") > sortie 2>&1 || { cat sortie; exit 1; }
[ "$(docker inspect --format '{{.State.Status}}' "$project-double" 2> /dev/null || echo created)" = created ] || { echo 'ÉCHEC : la seconde base a démarré.'; exit 1; }
docker rm -f "$project-double" > /dev/null 2>&1 || true
[ "$(settings)" = "$before" ]
docker stop "$project-postgres-1" > /dev/null
docker run -d --name "$project-double" --entrypoint sleep --volume "${project}_postgres-data:/d" "$(docker inspect --format '{{.Config.Image}}' "$project-postgres-1")" 600 > /dev/null
! bash scripts/mettre-a-jour.sh > sortie 2>&1; grep -q 'already uses the volume' sortie; [ "$(docker inspect --format '{{.State.Running}}' "$project-postgres-1")" = false ]; docker rm -f "$project-double" > /dev/null
 bash .git/canevif-mettre-a-jour.sh > sortie 2>&1 || { cat sortie; exit 1; }
[ "$(settings)" = "$before" ] || { echo 'ÉCHEC : la reprise a changé un réglage.'; exit 1; }
# Deux lancements ensemble : un seul travaille, l’autre s’arrête avant de rien toucher.
bash scripts/mettre-a-jour.sh > un 2>&1 & first=$!; two=0; bash scripts/mettre-a-jour.sh > deux 2>&1 || two=1; one=0; wait "$first" || one=1
[ $((one + two)) = 1 ] && grep -q 'is running' un deux || { cat un deux; echo 'ÉCHEC : deux mises à jour ensemble.'; exit 1; }
rm un deux; [ "$(settings)" = "$before" ] && [ "$(docker ps -q --filter "volume=${project}_postgres-data" | wc -l)" = 1 ]
# Des fichiers qui mèneraient à un autre volume : refusé, même en acceptant les réglages changés, et ce volume n’est pas créé.
cp a-moi.yaml gardee; echo "volumes: { postgres-data: { name: $project-autre } }" >> a-moi.yaml
! ACCEPTER=1 bash scripts/mettre-a-jour.sh > sortie 2>&1; grep -q 'another volume' sortie; ! docker volume inspect "$project-autre" > /dev/null 2>&1; mv gardee a-moi.yaml
[ "$(settings)" = "$before" ]
mv a-moi.yaml ailleurs; ! bash scripts/mettre-a-jour.sh > sortie 2>&1 && grep -q introuvable sortie && [ "$(settings)" = "$before" ]; mv ailleurs a-moi.yaml
echo 'Réussi : mise à jour, retour et refus, réglages identiques.'
