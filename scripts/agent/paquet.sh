#!/usr/bin/env bash
# Prépare les fichiers d'une version à partir d'un commit exact : image Linux amd64, ZIP, guide, SBOM, sommes. Ne publie rien.
#   scripts/agent/paquet.sh <commit> <dossier neuf> [<contrôles.md>]
# Le numéro est celui de package.json dans ce commit. <contrôles.md> : les contrôles réellement passés sur ce commit ; il termine
# le guide. Sans lui, le script s'arrête après l'image.
# PAQUET_IMAGE désigne une image déjà construite pour ce commit, par exemple celle que garde .github/workflows/image-version.yml :
# le paquet contient alors exactement celle qui a été contrôlée.
# Docker doit tourner. CANEVIF_NODE_IMAGE remplace l'image de construction, par exemple pour y ajouter le certificat d'un proxy :
# elle doit prolonger celle du Dockerfile, car son programme Node est livré. TRIVY_IMAGE et TRIVY_CACHE désignent un scanner et
# sa base déjà téléchargés. PAQUET_GUIDE remplace le guide du commit, quand il a été complété après lui.
set -euo pipefail
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
commit=$(git -C "$repo" rev-parse --verify "$1^{commit}")
out=$2 checks=${3:+$(realpath -e "$3")}
number=$(git -C "$repo" show "$commit:package.json" | jq -er .version)
[[ $number =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Unreadable version number in package.json: $number"; exit 1; }
image=canevif:$number tag=v$number
[ ! -e "$out" ] || { echo "The folder $out already exists."; exit 1; }
[ -z "$checks" ] || [ -s "$checks" ] || { echo "The checks file is empty: $checks"; exit 1; }
mkdir -p "$out"; out=$(realpath "$out"); source=$out/source package=$out/paquet
mkdir "$source" "$package"
git -C "$repo" archive --format=tar "$commit" | tar -x -C "$source"

layers() { docker image inspect --format '{{range .RootFS.Layers}}{{println .}}{{end}}' "$1"; }
if [ -n "${CANEVIF_NODE_IMAGE:-}" ]; then
  pinned=$(sed -n 's/^ARG CANEVIF_NODE_IMAGE=//p' "$source/Dockerfile")
  docker image inspect "$pinned" > /dev/null 2>&1 || docker pull --quiet "$pinned" > /dev/null
  expected=$(layers "$pinned")
  [ "$(layers "$CANEVIF_NODE_IMAGE" | head -n "$(wc -l <<< "$expected")")" = "$expected" ] \
    || { echo "CANEVIF_NODE_IMAGE does not extend $pinned."; exit 1; }
fi
[ -z "${PAQUET_IMAGE:-}" ] || docker load --input "$PAQUET_IMAGE" > /dev/null
if [ "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image" 2>/dev/null)" != "$commit" ]; then
  [ -z "${PAQUET_IMAGE:-}" ] || { echo "$PAQUET_IMAGE does not contain the image of $commit."; exit 1; }
  docker buildx build --platform linux/amd64 --load --provenance=false --sbom=false --progress=plain --network host \
    ${CANEVIF_NODE_IMAGE:+--build-arg CANEVIF_NODE_IMAGE="$CANEVIF_NODE_IMAGE"} ${HTTPS_PROXY:+--build-arg HTTPS_PROXY --build-arg HTTP_PROXY="$HTTPS_PROXY"} \
    --label "org.opencontainers.image.revision=$commit" --label "org.opencontainers.image.version=$number" \
    --target production --tag "$image" "$source" > "$out/construction.log" 2>&1 \
    || { tail -15 "$out/construction.log"; exit 1; }
fi
docker save --output "$package/canevif-linux-amd64.tar" "$image"
config=sha256:$(tar -xOf "$package/canevif-linux-amd64.tar" manifest.json | jq -er '.[0].Config' | grep -oE '[0-9a-f]{64}')
[ -n "$checks" ] || { echo "$tag · image $config"; exit 0; }

docker run --rm --network none -v "$package:/paquet:ro" -v "${TRIVY_CACHE:?}:/cache" "${TRIVY_IMAGE:?}" \
  image --cache-dir /cache --offline-scan --skip-db-update --skip-java-db-update --skip-version-check --quiet \
  --format cyclonedx --input /paquet/canevif-linux-amd64.tar > "$out/SBOM-CANEVIF.cdx.json"

# Les liens du guide mènent aux documents de ce commit, sans attendre la mise en ligne de la version.
site=$(git -C "$repo" remote get-url origin | sed -E 's#^.*[:/]([^/]+/[^/]+)$#https://github.com/\1#; s#\.git$##')
sed -E "s#@NUMERO@#$number#g; s#@COMMIT@#$commit#g; s#@CONFIG@#$config#g; s~\]\(([a-z.-]+\.md(#[^)]*)?)\)~](${site}/blob/$commit/docs/operations/\1)~g; s~\]\(\.\./\.\./([^)]+)\)~](${site}/blob/$commit/\1)~g" \
  "${PAQUET_GUIDE:-$source/docs/operations/installation.md}" | tr -d '\r' | sed -e "/^@CONTROLES@$/{r $checks" -e 'd}' > "$out/GUIDE.md"
if grep -nE '@[A-Z]+@' "$out/GUIDE.md"; then echo 'A marker of the guide is still to be filled in.'; exit 1; fi

cd "$source"
cp --parents compose.yaml compose.oidc.yaml compose.ai.yaml server/ai/config.mjs server/phrase.mjs server/organization-sso-proof.mjs scripts/passage-ancien-nom.sh \
  docs/operations/{sso-installation,ia-installation,runbook,postgresql,plusieurs-pods,passage-ancien-nom}.md \
  specs/001-tableau-collaboratif/{facilitator-lock-v3-transition,mind-map-branch-appearance,palette-personnelle-transition,sticky-clear}.md \
  specs/015-contribution-visiteur/history-v13-transition.md "$package"
cp -r kubernetes compose.https.yaml LICENSE THIRD-PARTY-NOTICES.txt "$package"
# Un lien vers un document que le ZIP n’a pas mène à GitHub, dans ce commit ; les autres restent sur place.
node "$repo/scripts/agent/liens-paquet.mjs" "$package" "$site/blob/$commit"
# L’image, le commit et l’indication d’ordre des octets de PowerShell 5.1 y restent exacts.
for script in scripts/windows/*.ps1; do
  sed -E "s#@NUMERO@#$number#g; s#@COMMIT@#$commit#g" "$script" > "$package/$(basename "$script")"
done
# Lu par « irm … | iex », il se donne à part, pas dans le ZIP.
mv "$package/installer.ps1" "$out/installer.ps1"
# Une étape de schéma publiée ne change plus jamais : elle doit être gelée avant.
(cd server/postgres/schema; jq -r 'to_entries[] | "\(.value)  \(.key)"' empreintes.json > "$out/gel.txt"
  sha256sum --strict --quiet -c "$out/gel.txt" && for step in *.sql *.sqlite.json; do grep -qF "  $step" "$out/gel.txt" || { echo "The step $step is not frozen: node scripts/postgres-schema.mjs --freeze"; exit 1; }; done) || exit 1
rm "$out/gel.txt"
cp "$out/GUIDE.md" "$out/SBOM-CANEVIF.cdx.json" "$package"
cd "$package"
find . -type f ! -name SHA256SUMS -printf '%P\n' | LC_ALL=C sort | xargs -d '\n' sha256sum > SHA256SUMS
zip -q -X -r "$out/canevif-$number.zip" .
cd "$out"
sha256sum "canevif-$number.zip" installer.ps1 GUIDE.md SBOM-CANEVIF.cdx.json > SHA256SUMS.txt
echo "$tag · image $config"; cat SHA256SUMS.txt
