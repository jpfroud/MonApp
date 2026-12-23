#!/usr/bin/env bash
# Joue les commandes du guide d'une préversion, dans l'ordre, puis celles du retour, sur un vrai conteneur de l'ancienne version.
#   scripts/agent/preversion-essais/guide.sh <dossier des quatre fichiers> <ancien commit> <ancienne image>
# Seuls les blocs « bash » sont joués : écrire en « sh » une boucle sans fin ou une commande qui attend une valeur.
# oc, skopeo et curl sont imités : ni cluster ni registre. Seul « oc exec » agit pour de vrai, dans le conteneur.
set -euo pipefail
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
files=$(realpath "$1") old=$2 image=$3
export WORK=$(mktemp -d) CONTAINER=canevif-guide-$$
trap 'docker rm --force "$CONTAINER" > /dev/null 2>&1 || true; docker volume rm "$CONTAINER" > /dev/null 2>&1 || true; rm -rf "$WORK"' EXIT

mkdir "$WORK/bin" "$WORK/ancien" "$WORK/essai"
cat > "$WORK/bin/oc" <<'OC'
#!/usr/bin/env bash
[ "$1" != -n ] || { [ "$2" = "$PROJET_ESSAI" ] || { echo "Mauvais projet : $2" >&2; exit 9; }; shift 2; }
case "$1 $2" in
  'whoami --show-server') echo https://api.recette.example.test:6443;;
  'project -q') echo "$PROJET_ESSAI";;
  'get deployment') cat "$WORK/en-place.json";;
  'process --local') shift 2; python3 -I "$WORK/bin/modele.py" "$@";;
  'exec deployment/monapp') shift 3; docker exec "$CONTAINER" "$@";;
  'apply --dry-run=server') jq -e '.kind == "List" and (.items | length) == 4' "$4" > /dev/null;;
  'apply -f') jq -r '.items[] | select(.kind == "Deployment") | .spec.template.spec.containers[0].image' "$3" >> "$WORK/images-appliquees";;
  'rollout status') ;;
  *) echo "Commande oc inconnue : $*" >&2; exit 9;;
esac
OC
cat > "$WORK/bin/modele.py" <<'PY'
# Rend un modèle comme « oc process --local -f <modèle> -p CLE=valeur … -o json ».
import json, re, sys
options = list(zip(sys.argv[1::2], sys.argv[2::2]))
template = json.load(open(dict(options)['-f'], encoding='utf8'))
values = {p['name']: p.get('value', '') for p in template['parameters']}
for key, value in (pair.split('=', 1) for option, pair in options if option == '-p'):
    if key not in values: sys.exit('Paramètre inconnu : ' + key)
    values[key] = value
for p in template['parameters']:
    if p.get('required') and not values[p['name']]: sys.exit('Paramètre requis : ' + p['name'])
def fill(node):
    if isinstance(node, dict): return {key: fill(value) for key, value in node.items()}
    if isinstance(node, list): return [fill(value) for value in node]
    if not isinstance(node, str): return node
    whole = re.fullmatch(r'\$\{\{(\w+)\}\}', node)
    return json.loads(values[whole[1]]) if whole else re.sub(r'\$\{(\w+)\}', lambda m: values[m[1]], node)
items = fill(template['objects'])
for item in items: item.setdefault('metadata', {}).setdefault('labels', {}).update(template.get('labels') or {})
json.dump({'kind': 'List', 'apiVersion': 'v1', 'metadata': {}, 'items': items}, sys.stdout)
PY
cat > "$WORK/bin/skopeo" <<'PY'
#!/usr/bin/env python3
# « copy » garde l'identité de l'image derrière une empreinte de registre inventée ; « inspect » la relit.
import hashlib, json, os, re, sys, tarfile
registry, args, names, digest_file = os.environ['WORK'] + '/registre.json', sys.argv[1:], [], None
while args:
    arg = args.pop(0)
    if arg in ('--override-os', '--override-arch', '--digestfile'):
        value = args.pop(0)
        if arg == '--digestfile': digest_file = value
    elif not arg.startswith('--'): names.append(arg)
command, source = names[:2]
if source.startswith('docker://'): config = json.load(open(registry))[source.split('@')[1]]
else:
    path, tag = re.fullmatch(r'docker-archive:(.+\.tar):(\S+)', source).groups()
    manifest = json.load(tarfile.open(path).extractfile('manifest.json'))[0]
    if tag not in manifest['RepoTags']: sys.exit('Étiquette absente : ' + tag)
    config = 'sha256:' + re.search(r'[0-9a-f]{64}', manifest['Config'])[0]
if command == 'inspect': print(json.dumps({'config': {'digest': config}}))
elif command == 'copy':
    digest = 'sha256:' + hashlib.sha256(config.encode()).hexdigest()
    json.dump({digest: config}, open(registry, 'w')); open(digest_file, 'w').write(digest)
else: sys.exit('Commande skopeo inconnue : ' + command)
PY
printf '#!/usr/bin/env bash\necho ready\n' > "$WORK/bin/curl"
chmod +x "$WORK"/bin/{oc,skopeo,curl}

cp "$files"/{canevif-essai-*.zip,GUIDE-ESSAI-BASCULE.md,SBOM-CANEVIF.cdx.json,SHA256-TELECHARGEMENTS.txt} "$WORK/essai"
git -C "$repo" archive "$old" openshift server/organization-sso-proof.mjs | tar -x -C "$WORK/ancien"
cp "$WORK/ancien/openshift/monapp-template.json" "$WORK/ancien"
previous=registre.example.test/recette/monapp@sha256:$(printf 'b%.0s' {1..64})
jq -n --arg image "$previous" '{spec: {template: {spec: {containers: [{image: $image, env: [{name: "MONAPP_TRUSTED_PROXY_IPS", value: "10.0.0.4,10.0.0.5"}]}]}}}}' > "$WORK/en-place.json"

# Le guide renvoie au retour à ses étapes 3 et 5 : elles sont rejouées dans le dossier de l'ancienne version.
python3 -I - "$WORK/essai/GUIDE-ESSAI-BASCULE.md" > "$WORK/commandes.sh" <<'PY'
import re, sys, textwrap
guide = open(sys.argv[1], encoding='utf8').read()
blocks = lambda part: [textwrap.dedent(b) for b in re.findall(r'^ *```bash\n(.*?)^ *```', part, re.S | re.M)]
update = blocks(guide[guide.index('## Mettre à jour'):guide.index('## Quoi essayer')])
again = [next(b for b in update if key in b) for key in ('oc process', 'render-oidc', 'render-rolling')]
print('\n'.join(update + blocks(guide[guide.index('## Revenir à la version d’avant'):]) + again))
PY
docker volume create "$CONTAINER" > /dev/null
docker run --detach --name "$CONTAINER" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
  --volume "$CONTAINER:/var/lib/monapp" --env MONAPP_SECURE_COOKIES=0 "$image" > /dev/null
for _ in $(seq 60); do docker exec "$CONTAINER" node scripts/container-healthcheck.mjs > /dev/null 2>&1 && break; sleep 0.5; done

cd "$WORK/essai"
export PROJET_ESSAI=recette IMAGE_REPOSITORY=registre.example.test/recette/monapp ROUTE_HOST=canevif.example.test STORAGE_CLASS=local DATA_SIZE=10Gi \
  NODE=noeud-1 OIDC_ISSUER=https://sso.example.test/realms/recette OIDC_CLIENT_ID=canevif PAQUET_ANCIEN=$WORK/ancien
PATH="$WORK/bin:$PATH" bash "$WORK/commandes.sh" 2>&1 | tee "$WORK/sortie.txt"
expected=$(grep -v '^verifier()' "$WORK/commandes.sh" | grep -cE "echo 'Vérifié'|^verifier ")
verified=$(grep -cx 'Vérifié' "$WORK/sortie.txt" || true)
echo "Contrôles du guide : $verified sur $expected. Dernière image appliquée : $(tail -1 "$WORK/images-appliquees")"
[ "$verified" = "$expected" ] && ! grep -q ARRÊTER "$WORK/sortie.txt" && [ "$(tail -1 "$WORK/images-appliquees")" = "$previous" ]
