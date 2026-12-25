#!/usr/bin/env bash
# Joue les commandes OpenShift du guide d'une préversion, dans l'ordre, sur les fichiers de son ZIP.
#   scripts/agent/preversion-essais/guide.sh <dossier des quatre fichiers>
# Seuls les blocs « bash » sont joués : écrire en « sh » une boucle sans fin ou une commande qui attend une valeur.
# oc, skopeo et curl sont imités : ni cluster ni registre. Le manifeste final est rendu pour de vrai, puis relu ici.
set -euo pipefail
files=$(realpath "$1")
export WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

mkdir "$WORK/bin" "$WORK/essai"
cat > "$WORK/bin/oc" <<'OC'
#!/usr/bin/env bash
[ "$1" != -n ] || { [ "$2" = "$PROJET_ESSAI" ] || { echo "Mauvais projet : $2" >&2; exit 9; }; shift 2; }
case "$1 $2" in
  'whoami --show-server') echo https://api.recette.example.test:6443;;
  'project -q') echo "$PROJET_ESSAI";;
  'process --local') shift 2; python3 -I "$WORK/bin/modele.py" "$@";;
  'create secret') for part in "$@"; do case "$part" in --from-file=*) [ "$(wc -c < "${part#*=}")" -ge 24 ] && [ "$(stat -c %a "${part#*=}")" = 600 ] && basename "${part#*=}" >> "$WORK/secrets"; esac; done;;
  'apply --dry-run=server') jq -e '.kind == "List"' "$4" > /dev/null;;
  'apply -f') cp "$3" "$WORK/applique.json";;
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
python3 -I - "$WORK/essai/GUIDE-ESSAI-BASCULE.md" > "$WORK/commandes.sh" <<'PY'
import re, sys, textwrap
print('\n'.join(textwrap.dedent(block) for block in re.findall(r'^ *```bash\n(.*?)^ *```', open(sys.argv[1], encoding='utf8').read(), re.S | re.M)))
PY

cd "$WORK/essai"
export PROJET_ESSAI=recette IMAGE_REPOSITORY=registre.example.test/recette/monapp ROUTE_HOST=canevif.example.test STORAGE_CLASS=local DATA_SIZE=10Gi \
  OIDC_ISSUER=https://sso.example.test/realms/recette OIDC_CLIENT_ID=canevif
PATH="$WORK/bin:$PATH" bash "$WORK/commandes.sh" 2>&1 | tee "$WORK/sortie.txt"
expected=$(grep -v '^verifier()' "$WORK/commandes.sh" | grep -cE "echo 'Vérifié'|^verifier ")
verified=$(grep -cx 'Vérifié' "$WORK/sortie.txt" || true)
echo "Contrôles du guide : $verified sur $expected."
[ "$expected" -gt 0 ] && [ "$verified" = "$expected" ] && ! grep -q ARRÊTER "$WORK/sortie.txt"
[ "$(sort "$WORK/secrets" | tr '\n' ' ')" = 'owner-password service-password ' ]
# Canevif et sa base, chacun dans son pod ; l'image envoyée ; l'étape de schéma avant le service.
jq -e --arg digest "$(cat "$WORK"/essai/canevif-*/digest-registre.txt)" '
  [.items[] | select(.kind == "StatefulSet")] as $base | [.items[] | select(.kind == "Deployment")] as $service
  | ($base | length) == 1 and ($service | length) == 1
  and ($service[0].spec.template.spec | (.containers[0].image | endswith("@" + $digest)) and .initContainers[0].name == "schema"
    and any(.containers[0].env[]; .name == "MONAPP_DB" and (.value | startswith("postgres://"))))' "$WORK/applique.json" > /dev/null
echo 'Manifeste appliqué : Canevif, sa base et son étape de schéma.'
