#!/usr/bin/env bash
# Contrôle l'image d'une préversion : démarrage sans privilège, base, sauvegarde, IA et SSO avec Compose, contenu et failles.
#   TRIVY_IMAGE=… TRIVY_CACHE=… scripts/agent/preversion-essais/image.sh <dossier produit par preversion.sh>
# À lire à la fin : une langue installée, un secret, ou une faille haute ou critique absente de docs/security/controls.md arrête la préversion.
set -uo pipefail
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
folder=$(realpath "$1") archive=$folder/paquet/canevif-linux-amd64.tar logs=$folder/essais status=0
mkdir -p "$logs"
docker load --quiet --input "$archive" > /dev/null || exit 1
image=$(tar -xOf "$archive" manifest.json | jq -er '.[0].RepoTags[0]')

step() { local name=$1; shift; "$@" > "$logs/$name.log" 2>&1 && echo "$name : réussi$(grep -E '^ℹ (pass|fail|skipped)' "$logs/$name.log" | sed 's/^ℹ / · /' | tr -d '\n')" || { echo "$name : ÉCHEC, lire $logs/$name.log"; status=1; }; }

cd "$repo"
step conteneur node scripts/check-container.mjs "$image"
step postgres scripts/check-compose-postgres.sh "$image"

python3 -I - "$archive" <<'PY' || status=1
import json, re, sys, tarfile
archive = tarfile.open(sys.argv[1])
read = lambda name: json.load(archive.extractfile(name))
manifest = read('manifest.json')[0]
files = set()
for layer in manifest['Layers']:
    with tarfile.open(fileobj=archive.extractfile(layer), mode='r:*') as content:
        for entry in content:
            name = entry.name.lstrip('./')
            head, _, base = name.rpartition('/')
            if base.startswith('.wh.'):
                gone = (head + '/' if head else '') + base[4:]
                files = {f for f in files if f != gone and not f.startswith(gone + '/')}
            elif not entry.isdir(): files.add(name)
config = read(manifest['Config'])['config']
found = {
    'langues installées': [f for f in files if re.search(r'^usr/(lib|share)/(locale|i18n)/|locale-archive', f)],
    'variables de langue': [v for v in config.get('Env') or [] if re.match(r'LANG|LC_', v)],
    'réglages, clés ou bases': [f for f in files if re.search(r'(^|/)(\.env|id_rsa|\.git/|\.npmrc)|\.sqlite$|\.key$', f)],
}
for title, names in found.items(): print(f'{title} : {len(names)} {sorted(names)[:5] or ""}')
sys.exit(any(found.values()))
PY
docker run --rm --network none --volume "$folder/paquet:/paquet:ro" --volume "${TRIVY_CACHE:?}:/cache" "${TRIVY_IMAGE:?}" image --cache-dir /cache --offline-scan --skip-db-update \
  --skip-java-db-update --skip-version-check --quiet --scanners vuln,secret --format json --input /paquet/canevif-linux-amd64.tar > "$logs/scan.json" || status=1
echo "base des failles du $(jq -r .UpdatedAt "$TRIVY_CACHE/db/metadata.json" | cut -c1-16)"
jq -r '[.Results[]? | .Vulnerabilities[]?] as $all | ("failles : " + ($all | group_by(.Severity) | map("\(.[0].Severity) \(length)") | join(", "))),
  ($all[] | select(.Severity == "HIGH" or .Severity == "CRITICAL") | "  \(.VulnerabilityID) · \(.PkgName) \(.InstalledVersion) · \(.Severity) · correctif : \(.FixedVersion // "aucun")"),
  "secrets : \([.Results[]? | .Secrets[]?] | length)"' "$logs/scan.json"
exit $status
