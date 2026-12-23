#!/usr/bin/env bash
# Contrôle l'image d'une préversion : démarrage sans privilège, essais joués dedans, sauvegarde, contenu et failles.
#   TRIVY_IMAGE=… TRIVY_CACHE=… scripts/agent/preversion-essais/image.sh <dossier produit par preversion.sh>
# À lire à la fin : une langue installée, un secret, ou une faille haute ou critique absente de docs/security/controls.md arrête la préversion.
set -uo pipefail
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
folder=$(realpath "$1") archive=$folder/paquet/canevif-linux-amd64.tar logs=$folder/essais status=0
mkdir -p "$logs"
docker load --quiet --input "$archive" > /dev/null || exit 1
image=$(tar -xOf "$archive" manifest.json | jq -er '.[0].RepoTags[0]')
eval "$("$repo/scripts/agent/tls-certs.sh")"
# Ces certificats jetables, valables un jour, doivent être lisibles par le compte sans privilège du conteneur.
trap 'rm -rf "$logs/certs"' EXIT
install -D --mode 0644 --target-directory "$logs/certs" "$MONAPP_OIDC_BROWSER_CERTS"/*

step() { local name=$1; shift; "$@" > "$logs/$name.log" 2>&1 && echo "$name : réussi$(grep -E '^ℹ (pass|fail|skipped)' "$logs/$name.log" | sed 's/^ℹ / · /' | tr -d '\n')" || { echo "$name : ÉCHEC, lire $logs/$name.log"; status=1; }; }
inside() { docker run --rm --pull never --network none --read-only --tmpfs '/tmp:rw,nodev,nosuid,size=256m,mode=1777' --cap-drop ALL --security-opt no-new-privileges \
  --volume "$folder/source/tests:/opt/monapp/tests:ro" --volume "$folder/source/openshift:/opt/monapp/openshift:ro" --volume "$logs/certs:/fixture:ro" \
  --env MONAPP_OIDC_BROWSER_CERTS=/fixture --entrypoint node "$@"; }
backup() {
  local name=canevif-sauvegarde-$$ code
  docker volume create "$name" > /dev/null
  docker run --detach --name "$name" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges --volume "$name:/var/lib/monapp" --env MONAPP_SECURE_COOKIES=0 "$image" > /dev/null
  for _ in $(seq 60); do docker exec "$name" node scripts/container-healthcheck.mjs > /dev/null 2>&1 && break; sleep 0.5; done
  docker exec "$name" node scripts/backup.mjs --db /var/lib/monapp/monapp.sqlite --out /var/lib/monapp/copie.sqlite; code=$?
  docker rm --force "$name" > /dev/null; docker volume rm "$name" > /dev/null; return $code
}

cd "$repo"
step conteneur node scripts/check-container.mjs "$image"
step bascule inside --env MONAPP_SECURE_COOKIES=0 "$image" --test --test-reporter=spec \
  tests/product/{openshift-rolling,rolling-assets,rolling-database,rolling-handover,rolling-mixed-releases,rolling-oidc,account-color-palette,oidc-automatic,sticky-reactions,object-activity}.test.mjs
step visiteur inside "$image" --test --test-reporter=spec --test-name-pattern 'a guest pen checks bounds and workshop policy' tests/product/visitor-links.test.mjs
step sauvegarde backup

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
