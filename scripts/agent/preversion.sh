#!/usr/bin/env bash
# Prépare les fichiers d'une préversion à partir d'un commit exact : image Linux amd64, guide, SBOM, empreintes. Ne publie rien.
#   scripts/agent/preversion.sh <commit> <dossier neuf> [<contrôles.md>]
# <contrôles.md> : les contrôles réellement passés sur ce commit ; il termine le guide. Sans lui, le script s'arrête après l'image.
# PREVERSION_IMAGE désigne une image déjà construite pour ce commit, par exemple celle que garde .github/workflows/preversion.yml :
# le paquet contient alors exactement celle qui a été contrôlée.
# Docker doit tourner. CANEVIF_NODE_IMAGE remplace l'image de construction, par exemple pour y ajouter le certificat d'un proxy :
# elle doit prolonger celle du Dockerfile, car son programme Node est livré. TRIVY_IMAGE et TRIVY_CACHE désignent un scanner et
# sa base déjà téléchargés. PREVERSION_GUIDE remplace le guide du commit, quand il a été écrit après lui.
set -euo pipefail
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
commit=$(git -C "$repo" rev-parse --verify "$1^{commit}")
out=$2 checks=${3:+$(realpath -e "$3")}
short=${commit:0:7} image=canevif:recette-${commit:0:7} tag=recette-canevif-${commit:0:7}
[ ! -e "$out" ] || { echo "Le dossier $out existe déjà."; exit 1; }
[ -z "$checks" ] || [ -s "$checks" ] || { echo "Le fichier des contrôles est vide : $checks"; exit 1; }
mkdir -p "$out"; out=$(realpath "$out"); source=$out/source package=$out/paquet
mkdir "$source" "$package"
git -C "$repo" archive --format=tar "$commit" | tar -x -C "$source"

layers() { docker image inspect --format '{{range .RootFS.Layers}}{{println .}}{{end}}' "$1"; }
if [ -n "${CANEVIF_NODE_IMAGE:-}" ]; then
  # Le Dockerfile d’un commit d’avant le lot 80 nomme autrement cette variable.
  node_arg=$(sed -n 's/^ARG \([A-Z]*_NODE_IMAGE\)=.*/\1/p' "$source/Dockerfile")
  pinned=$(sed -n "s/^ARG $node_arg=//p" "$source/Dockerfile")
  docker image inspect "$pinned" > /dev/null 2>&1 || docker pull --quiet "$pinned" > /dev/null
  expected=$(layers "$pinned")
  [ "$(layers "$CANEVIF_NODE_IMAGE" | head -n "$(wc -l <<< "$expected")")" = "$expected" ] \
    || { echo "CANEVIF_NODE_IMAGE ne prolonge pas $pinned."; exit 1; }
fi
[ -z "${PREVERSION_IMAGE:-}" ] || docker load --input "$PREVERSION_IMAGE" > /dev/null
if [ "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image" 2>/dev/null)" != "$commit" ]; then
  [ -z "${PREVERSION_IMAGE:-}" ] || { echo "$PREVERSION_IMAGE ne contient pas l'image de $commit."; exit 1; }
  docker buildx build --platform linux/amd64 --load --provenance=false --sbom=false --progress=plain --network host \
    ${CANEVIF_NODE_IMAGE:+--build-arg "$node_arg"="$CANEVIF_NODE_IMAGE"} ${HTTPS_PROXY:+--build-arg HTTPS_PROXY --build-arg HTTP_PROXY="$HTTPS_PROXY"} \
    --label "org.opencontainers.image.revision=$commit" --target production --tag "$image" "$source" > "$out/construction.log" 2>&1 \
    || { tail -15 "$out/construction.log"; exit 1; }
fi
docker save --output "$package/canevif-linux-amd64.tar" "$image"
config=sha256:$(tar -xOf "$package/canevif-linux-amd64.tar" manifest.json | jq -er '.[0].Config' | grep -oE '[0-9a-f]{64}')
[ -n "$checks" ] || { echo "$tag · image $config"; exit 0; }

docker run --rm --network none -v "$package:/paquet:ro" -v "${TRIVY_CACHE:?}:/cache" "${TRIVY_IMAGE:?}" \
  image --cache-dir /cache --offline-scan --skip-db-update --skip-java-db-update --skip-version-check --quiet \
  --format cyclonedx --input /paquet/canevif-linux-amd64.tar > "$out/SBOM-CANEVIF.cdx.json"

# Les liens du guide mènent aux documents de ce commit, sans attendre la mise en ligne de la préversion.
site=$(git -C "$repo" remote get-url origin | sed -E 's#^.*[:/]([^/]+/[^/]+)$#https://github.com/\1#; s#\.git$##')
sed -E "s#@COURT@#$short#g; s#@COMMIT@#$commit#g; s#@CONFIG@#$config#g; s~\]\(([a-z-]+\.md(#[^)]*)?)\)~](${site}/blob/$commit/docs/operations/\1)~g; s~\]\(\.\./\.\./([^)]+)\)~](${site}/blob/$commit/\1)~g" \
  "${PREVERSION_GUIDE:-$source/docs/operations/guide-preversion.md}" | tr -d '\r' | sed -e "/^@CONTROLES@$/{r $checks" -e 'd}' > "$out/GUIDE-ESSAI-BASCULE.md"
if grep -nE '@[A-Z]+@' "$out/GUIDE-ESSAI-BASCULE.md"; then echo 'Un repère du guide reste à remplir.'; exit 1; fi

cd "$source"
# Un commit d’avant le retrait de SQLite (lot 44, B2) a encore le mode roulant et un Compose à part pour PostgreSQL.
for former in compose.postgres.yaml openshift/render-rolling.mjs docs/operations/rolling.md; do
  if [ -f "$former" ]; then cp --parents "$former" "$package"; fi
done
cp --parents compose.yaml compose.oidc.yaml \
  server/organization-sso-proof.mjs docs/operations/{sso-installation,runbook}.md \
  specs/001-tableau-collaboratif/{facilitator-lock-v3-transition,mind-map-branch-appearance,palette-personnelle-transition,sticky-clear}.md \
  specs/015-contribution-visiteur/history-v13-transition.md "$package"
# Un commit d’avant le lot 68 n’a pas l’IA.
if [ -f compose.ai.yaml ]; then cp --parents compose.ai.yaml server/ai/config.mjs server/phrase.mjs docs/operations/ia-installation.md "$package"; fi
# Kustomize depuis le lot 78 ; avant lui, un modèle et des rendus en Node.
if [ -d kubernetes ]; then
  cp -r kubernetes "$package"; cp --parents docs/operations/{postgresql,plusieurs-pods}.md "$package"
else
  cp --parents openshift/{*-template.json,render-oidc.mjs,render-group-calls.mjs,group-call-init.mjs} "$package"
  cp openshift/*-template.json "$package"
fi
if [ -f openshift/render-ai.mjs ]; then cp --parents openshift/render-ai.mjs "$package"; fi
# Un commit d’avant le lot 44 n’a pas PostgreSQL.
if [ -f openshift/render-postgres.mjs ]; then cp --parents openshift/render-postgres.mjs openshift/postgres/* server/postgres/location.mjs docs/operations/postgresql.md "$package"; fi
# Un commit d’avant l’étape D7 du lot 44 n’a pas ce module, que partagent les rendus.
if [ -f openshift/rendering.mjs ]; then cp --parents openshift/rendering.mjs "$package"; fi
# Le passage de l’ancien nom au nouveau, hors Windows. La dixième a déjà le script, mais ne porte pas les nouveaux noms : son paquet ne change pas.
if [ -f server/former-installation.mjs ]; then cp --parents scripts/passage-ancien-nom.sh docs/operations/passage-ancien-nom.md "$package"; fi
# Un commit d’avant le lot 72 n’a pas le script Windows. L’image, le commit et l’indication d’ordre des octets de PowerShell 5.1 y restent exacts.
if [ -f scripts/windows/canevif.ps1 ]; then cp compose.https.yaml "$package"; fi
# La licence et celles des composants, à partir de la version 1.0.0.
if [ -f THIRD-PARTY-NOTICES.txt ]; then cp LICENSE THIRD-PARTY-NOTICES.txt "$package"; fi
for script in scripts/windows/*.ps1; do
  [ ! -f "$script" ] || sed -E "s#@COURT@#$short#g; s#@COMMIT@#$commit#g" "$script" > "$package/$(basename "$script")"
done
# Une étape de schéma publiée ne change plus jamais : elle doit être gelée avant.
if [ -f server/postgres/schema/empreintes.json ]; then
  (cd server/postgres/schema; jq -r 'to_entries[] | "\(.value)  \(.key)"' empreintes.json > "$out/gel.txt"
    sha256sum --strict --quiet -c "$out/gel.txt" && for step in *.sql *.sqlite.json; do grep -qF "  $step" "$out/gel.txt" || { echo "L’étape $step n’est pas gelée : node scripts/postgres-schema.mjs --freeze"; exit 1; }; done) || exit 1
  rm "$out/gel.txt"
fi
# Un rendu dont un module manque ne se verrait que sur le poste de la personne qui installe.
for render in "$package"/openshift/render-*.mjs; do
  [ -f "$render" ] || continue
  node --input-type=module -e 'await import(process.argv[1])' "file://$render" || { echo "Le paquet ne contient pas tout ce que demande $(basename "$render")."; exit 1; }
done
cp "$out/GUIDE-ESSAI-BASCULE.md" "$out/SBOM-CANEVIF.cdx.json" "$package"
cd "$package"
find . -type f ! -name SHA256SUMS -printf '%P\n' | LC_ALL=C sort | xargs -d '\n' sha256sum > SHA256SUMS
zip -q -X -r "$out/canevif-essai-$short.zip" .
cd "$out"
sha256sum "canevif-essai-$short.zip" GUIDE-ESSAI-BASCULE.md SBOM-CANEVIF.cdx.json > SHA256-TELECHARGEMENTS.txt
echo "$tag · image $config"; cat SHA256-TELECHARGEMENTS.txt
