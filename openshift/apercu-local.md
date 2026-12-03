# Essayer MonApp sur Red Hat OpenShift Local

Cet aperçu privé sert à recueillir des retours sur le tableau collaboratif. Utiliser une instance OpenShift Local dédiée, deux comptes de test et des données inventées. La recette vérifie le fonctionnement sur le poste qui exécute OpenShift Local. La qualification d’OpenShift partagé, la charge répartie, le SSO et les appels de groupe ont des recettes séparées. Le modèle active une seule réplique de MonApp avec SQLite et les réglages par défaut. [Modèle OpenShift](README.md) · [Périmètre fonctionnel](../docs/project/feature-parity.md)

## 1. Vérifier le poste et récupérer la branche

Ouvrir un terminal Bash avec Git, `oc`, `curl`, `jq`, `sha256sum`, Skopeo et un accès authentifié au [dépôt GitHub privé](https://github.com/jpfroud/MonApp). Le téléchargement de l’archive demande `gh`. La reconstruction demande Docker Buildx. Si le transfert est fait depuis un autre environnement, comme WSL, vérifier que les noms `*.apps-crc.testing` y résolvent et y sont joignables. Garder les commandes dans le même terminal. [Installation et configuration CRC](https://crc.dev/docs/installing/) · [Réseau et DNS CRC](https://crc.dev/docs/networking/)

Démarrer le preset `openshift` selon le guide Red Hat s’il n’est pas déjà actif. Charger `oc` en exécutant la commande affichée par `crc oc-env`, puis ouvrir une session `developer` sur l’API locale avec la chaîne de confiance indiquée par l’opérateur. Saisir les identifiants via la connexion interactive et garder le contexte courant pendant toute la recette. [Démarrage et connexion avec CRC](https://crc.dev/docs/using/#accessing-the-openshift-cluster)

~~~bash
set +x
set -euo pipefail
umask 077
crc status
test "$(oc whoami --show-server)" = 'https://api.crc.testing:6443'
oc whoami
oc version

# Dans un nouveau dossier, cloner une fois avec :
# git clone https://github.com/jpfroud/MonApp.git
# cd MonApp
# Depuis le clone privé, récupérer le commit du tag de préversion.
RELEASE_TAG=apercu-2026-12-03
git fetch origin "refs/tags/$RELEASE_TAG"
git switch --detach 'FETCH_HEAD^{commit}'
test -z "$(git status --porcelain)"
SOURCE_COMMIT="$(git rev-parse HEAD)"
OUT="$(mktemp -d)"
OPENSHIFT_PROJECT="monapp-apercu-${SOURCE_COMMIT:0:8}"
APPS_DOMAIN=apps-crc.testing
ROUTE_HOST="monapp-$OPENSHIFT_PROJECT.$APPS_DOMAIN"
printf '%s\n' "$SOURCE_COMMIT" > "$OUT/commit.txt"
~~~

Le tag fige les octets de l’aperçu. La [branche `codex/monapp-apercu`](https://github.com/jpfroud/MonApp/tree/codex/monapp-apercu) sert à consulter les travaux en cours. Le nom de projet est déterminé par le commit. Si l’opérateur a fourni un autre projet dédié, définir `OPENSHIFT_PROJECT` et recalculer `ROUTE_HOST` avant de continuer. Si le projet existe, confirmer qu’il appartient à cette recette avant d’appliquer le modèle. La sortie de `oc whoami` peut identifier le compte local. Consigner seulement les versions et références nécessaires au passage de relais.

~~~bash
test "$(oc whoami --show-server)" = 'https://api.crc.testing:6443'
if ! oc get project "$OPENSHIFT_PROJECT" >/dev/null 2>&1; then
  oc new-project "$OPENSHIFT_PROJECT"
fi
oc -n "$OPENSHIFT_PROJECT" auth can-i create deployments.apps
oc -n "$OPENSHIFT_PROJECT" auth can-i create routes.route.openshift.io
oc -n "$OPENSHIFT_PROJECT" auth can-i create persistentvolumeclaims
if ! oc get nodes -L kubernetes.io/arch; then
  printf '%s\n' 'Vérifier Linux amd64 dans les renseignements du responsable CRC.' >&2
fi
~~~

Si la liste des nœuds ou des classes de stockage est réservée à l’administrateur, reprendre les renseignements vérifiés qu’il fournit. Le nœud d’exécution doit être Linux amd64. Sur un CRC de recette, conserver un projet et des comptes locaux. Le propriétaire du dépôt contrôle l’accès GitHub. L’opérateur CRC fournit l’accès au projet et le certificat de confiance.

## 2. Mettre l’image Linux amd64 dans le registre privé

Privilégier l’image exacte fournie avec le commit et son reçu, au format archive OCI ou déjà présente dans un registre privé accessible par les Pods. Relever le digest du manifeste **Linux amd64**, qui peut différer du digest de l’index multiarchitecture. Si l’image est déjà en ligne et que le projet sait la lire, utiliser directement sa référence de dépôt et son digest dans l’étape 3. Conserver les preuves d’identité de l’image et de son accès. [Accès au registre OpenShift](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html/registry/accessing-the-registry)

### Option A — Archive de la préversion GitHub

Si les pièces sont disponibles, télécharger le paquet privé de la [préversion `apercu-2026-12-03`](https://github.com/jpfroud/MonApp/releases/tag/apercu-2026-12-03) avec GitHub CLI authentifié. Comparer le commit du tag au checkout et vérifier la somme de l’archive. Skopeo lit directement l’archive et relève la plateforme et le digest de configuration. [Télécharger les pièces d’une release](https://cli.github.com/manual/gh_release_download) · [Lire les métadonnées d’une image avec Skopeo](https://github.com/containers/skopeo/blob/main/docs/skopeo-inspect.1.md)

~~~bash
RELEASE_TAG=apercu-2026-12-03
RELEASE_FILE=monapp-apercu-linux-amd64.tar
git fetch origin "refs/tags/$RELEASE_TAG"
test "$(git rev-parse 'FETCH_HEAD^{commit}')" = "$SOURCE_COMMIT"
gh release download "$RELEASE_TAG" --repo jpfroud/MonApp \
  --pattern "$RELEASE_FILE" --pattern SHA256SUMS --dir "$OUT"
ARCHIVE_SHA256="$(awk -v file="$RELEASE_FILE" '{
  name=$2; sub(/^\*/, "", name); sub(/\r$/, "", name);
  if (name == file) print tolower($1)
}' "$OUT/SHA256SUMS")"
[[ "$ARCHIVE_SHA256" =~ ^[0-9a-f]{64}$ ]]
( cd "$OUT"; printf '%s  %s\n' "$ARCHIVE_SHA256" "$RELEASE_FILE" | sha256sum -c - )
RELEASE_ARCHIVE="$OUT/$RELEASE_FILE"
ARCHIVE_IMAGE="monapp:$RELEASE_TAG"
IMAGE_SOURCE="docker-archive:$RELEASE_ARCHIVE:$ARCHIVE_IMAGE"
PLATFORM=(--override-os linux --override-arch amd64)
test "$(skopeo "${PLATFORM[@]}" inspect --no-tags \
  --format '{{.Os}}/{{.Architecture}}' "$IMAGE_SOURCE")" = 'linux/amd64'
skopeo "${PLATFORM[@]}" inspect --raw "$IMAGE_SOURCE" | \
  jq -er '.config.digest | select(test("^sha256:[0-9a-f]{64}$"))' > "$OUT/config-archive.digest"
PRESERVE_DIGEST=0
~~~

Le transfert de l’archive Docker peut produire un manifeste dans un autre format. Relever le digest servi par le registre CRC et vérifier que son digest de configuration correspond à celui du manifeste de l’archive. Une archive OCI native permet aussi de vérifier le digest Linux du manifeste de l’artefact source.

### Option B — Construire depuis le checkout

Si seul le code est disponible, un build local produit un nouvel artefact d’aperçu. Vérifier le commit et consigner le nouveau digest. Utiliser un builder Docker Buildx autorisé prenant en charge l’export OCI, par exemple un builder `docker-container` existant. L’image et les dépendances suivent le [Dockerfile](../Dockerfile). [Export OCI avec Docker Buildx](https://docs.docker.com/build/exporters/oci-docker/)

~~~bash
OCI_ARCHIVE="$OUT/monapp-linux-amd64.oci.tar"
docker buildx build --platform linux/amd64 --provenance=false --sbom=false \
  --metadata-file "$OUT/build-metadata.json" \
  --output "type=oci,dest=$OCI_ARCHIVE" .
sha256sum "$OCI_ARCHIVE" > "$OUT/archive.sha256"
IMAGE_SOURCE="oci-archive:$OCI_ARCHIVE"
PRESERVE_DIGEST=1
~~~

Pour utiliser une archive OCI native fournie avec le commit, substituer son chemin absolu dans `IMAGE_SOURCE` après contrôle de la somme SHA‑256 du fichier. Affecter `EXPECTED_LINUX_DIGEST` au digest Linux attesté dans le reçu source et garder `PRESERVE_DIGEST=1`. Skopeo doit refuser le transfert si le registre ne peut pas conserver le manifeste.

### Transférer l’image dans le registre CRC

Obtenir auprès de l’opérateur le chemin `REGISTRY_CA` du PEM public de confiance du registre. Le certificat doit couvrir la route utilisée. Avec l’ingress par défaut d’OpenShift 4.20 et ultérieur, le bundle public peut être lu dans `openshift-config-managed/default-ingress-cert`, clé `ca-bundle.crt`, si l’accès est accordé. Conserver un PEM fourni par l’opérateur pour une autre chaîne. [Certificats OpenShift](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html/security_and_compliance/certificate-types-and-descriptions)

Le registre intégré reste privé et l’accès en écriture est limité au projet dédié. Si la route est indisponible, l’opérateur peut indiquer une route déjà autorisée ou un dépôt privé géré. [Route et authentification du registre](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html/registry/securing-exposing-registry)

~~~bash
: "${IMAGE_SOURCE:?Source OCI ou Docker contrôlée}"
: "${PRESERVE_DIGEST:?Politique de transfert définie lors de la préparation}"
: "${REGISTRY_CA:?Chemin vers le certificat PEM approuvé du registre}"
test -f "$REGISTRY_CA"
test "$(oc whoami --show-server)" = 'https://api.crc.testing:6443'

STANDARD_REGISTRY_HOST="default-route-openshift-image-registry.$APPS_DOMAIN"
REGISTRY_HOST="$(oc -n openshift-image-registry get route default-route \
  -o jsonpath='{.spec.host}' 2>/dev/null || true)"
REGISTRY_HOST="${REGISTRY_HOST:-$STANDARD_REGISTRY_HOST}"
test "$REGISTRY_HOST" = "$STANDARD_REGISTRY_HOST"
REGISTRY_STATUS="$(curl --silent --show-error --cacert "$REGISTRY_CA" \
  --output /dev/null --write-out '%{http_code}' "https://$REGISTRY_HOST/v2/")"
[[ "$REGISTRY_STATUS" = 200 || "$REGISTRY_STATUS" = 401 ]]

test "$(oc -n "$OPENSHIFT_PROJECT" auth can-i update imagestreams.image.openshift.io/monapp --subresource=layers)" = yes
test "$(oc -n "$OPENSHIFT_PROJECT" auth can-i get imagestreams.image.openshift.io/monapp --subresource=layers)" = yes
REGISTRY_CERT_DIR="$OUT/registry-certs"
mkdir -p "$REGISTRY_CERT_DIR"
cp "$REGISTRY_CA" "$REGISTRY_CERT_DIR/registry-ca.crt"

(
  AUTH_FILE="$(mktemp "$OUT/registry-auth.XXXXXXXX")"
  trap 'rm -f -- "$AUTH_FILE"' EXIT
  printf '%s\n' '{"auths":{}}' > "$AUTH_FILE"
  oc whoami -t | skopeo login --authfile "$AUTH_FILE" --cert-dir "$REGISTRY_CERT_DIR" \
    --tls-verify=true --username "$(oc whoami)" --password-stdin "$REGISTRY_HOST"

  DEST="$REGISTRY_HOST/$OPENSHIFT_PROJECT/monapp"
  COPY_FLAGS=()
  if [[ "$PRESERVE_DIGEST" = 1 ]]; then COPY_FLAGS=(--preserve-digests); fi
  skopeo --override-os linux --override-arch amd64 copy "${COPY_FLAGS[@]}" \
    --digestfile "$OUT/digest.txt" --dest-authfile "$AUTH_FILE" \
    --dest-cert-dir "$REGISTRY_CERT_DIR" --dest-tls-verify=true \
    "$IMAGE_SOURCE" "docker://$DEST:$SOURCE_COMMIT"
  DIGEST="$(cat "$OUT/digest.txt")"
  [[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]]
  if [[ -n "${EXPECTED_LINUX_DIGEST:-}" ]]; then
    test "$DIGEST" = "$EXPECTED_LINUX_DIGEST"
  fi
  INSPECT=(--authfile "$AUTH_FILE" --cert-dir "$REGISTRY_CERT_DIR" --tls-verify=true)
  test "$(skopeo inspect "${INSPECT[@]}" --no-tags --format '{{.Os}}/{{.Architecture}} {{.Digest}}' \
    "docker://$DEST@$DIGEST")" = "linux/amd64 $DIGEST"
  skopeo inspect "${INSPECT[@]}" --raw "docker://$DEST@$DIGEST" > "$OUT/manifest-registre.json"
  jq -er '.config.digest' "$OUT/manifest-registre.json" > "$OUT/config-registre.digest"
  if [[ -f "$OUT/config-archive.digest" ]]; then
    cmp "$OUT/config-archive.digest" "$OUT/config-registre.digest"
  fi
)

IMAGE_REPOSITORY="image-registry.openshift-image-registry.svc:5000/$OPENSHIFT_PROJECT/monapp"
IMAGE_SHA256="$(sed 's/^sha256://' "$OUT/digest.txt")"
~~~

Le client envoie l’image par la Route TLS, puis le Pod la lit par le Service interne dans le même projet. Le compte de service doit avoir accès à l’image. Si le Pod reste en `ImagePullBackOff`, vérifier les événements et les droits de lecture du projet. Pour un registre privé externe, faire configurer le secret de lecture du compte de service du projet selon la procédure OpenShift. En cas de refus RBAC ou TLS, faire vérifier le compte et la chaîne approuvée par l’opérateur. [Skopeo et conservation du digest](https://github.com/podman-container-tools/skopeo/blob/main/docs/skopeo-copy.1.md) · [Accès aux images privées](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html-single/images/images)

## 3. Déployer par digest avec la Route HTTPS et le PVC

Renseigner `STORAGE_CLASS` avec une classe exploitable par ce projet. L’autodétection ci-dessous accepte une seule classe par défaut. Confirmer que le pilote fournit un montage de type système de fichiers POSIX sur stockage local ou bloc, compatible avec SQLite WAL, les verrous et le `fsGroup`. La classe par défaut seule ne démontre pas ces propriétés. Laisser `TRUSTED_PROXY_IPS` vide pour cette recette locale. [Paramètres du modèle](README.md#paramètres-du-projet) · [Stockage et sauvegarde](../docs/operations/runbook.md#service-partagé-sur-docker-ou-openshift)

~~~bash
test "$(oc whoami --show-server)" = 'https://api.crc.testing:6443'
: "${IMAGE_REPOSITORY:?Chemin du dépôt d’image vu par le Pod}"
[[ "$IMAGE_SHA256" =~ ^[0-9a-f]{64}$ ]]
if [[ -z "${STORAGE_CLASS:-}" ]]; then
  STORAGE_CLASS="$(oc get storageclass -o json | jq -er '
    [.items[] | select(
      .metadata.annotations["storageclass.kubernetes.io/is-default-class"] == "true" or
      .metadata.annotations["storageclass.beta.kubernetes.io/is-default-class"] == "true"
    ) | .metadata.name] | select(length == 1) | .[0]')"
fi
if ! oc get storageclass "$STORAGE_CLASS"; then
  printf '%s\n' 'Vérifier cette classe dans les renseignements du responsable CRC.' >&2
fi

if oc -n "$OPENSHIFT_PROJECT" get pvc monapp-data >/dev/null 2>&1; then
  PVC_CLASS="$(oc -n "$OPENSHIFT_PROJECT" get pvc monapp-data -o jsonpath='{.spec.storageClassName}')"
  test "$PVC_CLASS" = "$STORAGE_CLASS"
  DATA_SIZE="$(oc -n "$OPENSHIFT_PROJECT" get pvc monapp-data -o jsonpath='{.spec.resources.requests.storage}')"
else
  DATA_SIZE="${DATA_SIZE:-10Gi}"
fi

oc process --local -f openshift/monapp-template.json \
  -p IMAGE_REPOSITORY="$IMAGE_REPOSITORY" -p IMAGE_SHA256="$IMAGE_SHA256" \
  -p ROUTE_HOST="$ROUTE_HOST" -p STORAGE_CLASS="$STORAGE_CLASS" \
  -p DATA_SIZE="$DATA_SIZE" -p TRUSTED_PROXY_IPS= \
  -o json > "$OUT/monapp-resources.json"
oc -n "$OPENSHIFT_PROJECT" apply --dry-run=server -f "$OUT/monapp-resources.json"
oc -n "$OPENSHIFT_PROJECT" apply -f "$OUT/monapp-resources.json"
oc -n "$OPENSHIFT_PROJECT" rollout status deployment/monapp --timeout=5m
oc -n "$OPENSHIFT_PROJECT" get pvc,route,pods -l app.kubernetes.io/name=monapp
~~~

Une seule réplique utilise le PVC `ReadWriteOnce` avec une stratégie `Recreate`. Le Pod reçoit un UID non privilégié de son projet, la racine reste en lecture seule et les capacités Linux sont retirées. Relever le SCC réellement accordé. Un rejet SCC nécessite un diagnostic de la configuration du projet et du volume. Le contrôle attendu est un SCC de la famille `restricted` adapté à la version CRC. [SCC OpenShift](https://docs.redhat.com/en/documentation/openshift_container_platform/4.21/html/authentication_and_authorization/managing-pod-security-policies)

~~~bash
POD="$(oc -n "$OPENSHIFT_PROJECT" get pod -l app.kubernetes.io/name=monapp \
  --field-selector=status.phase=Running -o json | jq -er '.items | select(length == 1) | .[0].metadata.name')"
oc -n "$OPENSHIFT_PROJECT" get pod "$POD" \
  -o jsonpath='{.metadata.annotations.openshift\.io/scc}{"\n"}{.status.containerStatuses[0].imageID}{"\n"}'
oc -n "$OPENSHIFT_PROJECT" exec "$POD" -- node -e 'console.log(JSON.stringify({uid:process.getuid(), gid:process.getgid(), groups:process.getgroups()}))'
oc -n "$OPENSHIFT_PROJECT" exec "$POD" -- node -e 'const fs=require("node:fs"); fs.accessSync("/var/lib/monapp",fs.constants.W_OK);'
oc -n "$OPENSHIFT_PROJECT" get pvc monapp-data \
  -o jsonpath='{.status.phase}{" "}{.spec.accessModes[0]}{" "}{.status.capacity.storage}{"\n"}'

: "${ROUTE_CA:?Chemin vers le certificat PEM approuvé pour la Route MonApp}"
curl --fail --silent --show-error --cacert "$ROUTE_CA" "https://$ROUTE_HOST/api/health"
curl --silent --show-error --output /dev/null --write-out '%{http_code} %{redirect_url}\n' "http://$ROUTE_HOST/api/health"
~~~

Comparer le digest dans le Deployment et l’identité tirée par le Pod au reçu de l’image. Certains runtimes affichent un digest de configuration dans `imageID`. Le manifeste attendu provient alors du registre, qui lie explicitement ce digest de configuration au manifeste. La Route doit rediriger le HTTP vers l’origine HTTPS, transférer le WebSocket et conserver des cookies `Secure`. Sur un poste qui ouvre les navigateurs de recette, utiliser la confiance TLS fournie pour ce certificat. [Routes sécurisées OpenShift](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html/ingress_and_load_balancing/routes#secured-routes)

## 4. Faire la recette à deux comptes

1. Ouvrir `https://<ROUTE_HOST>` dans deux profils de navigateur distincts. Créer deux comptes synthétiques. Le premier crée un tableau, ouvre le partage et génère une invitation Éditeur. Utiliser le lien dans le second profil. Ne transmettre ni le lien d’invitation ni les cookies dans les reçus.
2. Sur les deux profils, attendre **En direct**. Ajouter une note nommée « Recette OpenShift Locale » depuis le premier profil, puis la modifier depuis le second. Vérifier l’apparition dans l’autre profil sans recharger. Dans les outils réseau, confirmer une connexion `wss://` vers la même Route et une réponse `101`. Vérifier l’attribut `Secure` du cookie sans afficher sa valeur.
3. Enregistrer un repère synthétique, relever l’identité du PVC, puis redémarrer le Deployment dédié. Vérifier le rétablissement du `Pod`, du contrôle HTTPS et des deux sessions. Retrouver la note et confirmer une nouvelle écriture depuis le compte invité.

~~~bash
oc -n "$OPENSHIFT_PROJECT" get pvc monapp-data -o jsonpath='{.metadata.uid}{"\n"}'
oc -n "$OPENSHIFT_PROJECT" rollout restart deployment/monapp
oc -n "$OPENSHIFT_PROJECT" rollout status deployment/monapp --timeout=5m
oc -n "$OPENSHIFT_PROJECT" get pvc monapp-data -o jsonpath='{.metadata.uid}{"\n"}'
curl --fail --silent --show-error --cacert "$ROUTE_CA" "https://$ROUTE_HOST/api/health"
~~~

## 5. Sauvegarder et préparer le retour

Le script livré utilise la copie en ligne SQLite et vérifie l’intégrité. Choisir un nom dédié et copier le résultat hors du PVC. L’image d’exécution n’a besoin que de Node pour les commandes suivantes. Le dossier `OUT` est local, privé et temporaire. Conserver la sauvegarde et son empreinte sur le stockage privé prévu pour la recette avant un changement d’image ou la suppression du bac. [Sauvegarde et restauration](../docs/operations/runbook.md#sauvegarde-et-restauration)

~~~bash
BACKUP_NAME="monapp-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
POD_BACKUP="/var/lib/monapp/$BACKUP_NAME"
oc -n "$OPENSHIFT_PROJECT" exec deployment/monapp -- node scripts/backup.mjs \
  --db /var/lib/monapp/monapp.sqlite --out "$POD_BACKUP"

POD_SUM="$(oc -n "$OPENSHIFT_PROJECT" exec deployment/monapp -- node --input-type=module -e '
  import { createReadStream } from "node:fs";
  import { createHash } from "node:crypto";
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(process.argv[1])) hash.update(chunk);
  console.log(hash.digest("hex"));
' "$POD_BACKUP")"
oc -n "$OPENSHIFT_PROJECT" exec deployment/monapp -- node --input-type=module -e '
  import { createReadStream } from "node:fs";
  import { pipeline } from "node:stream/promises";
  await pipeline(createReadStream(process.argv[1]), process.stdout);
' "$POD_BACKUP" > "$OUT/$BACKUP_NAME"
LOCAL_SUM="$(sha256sum "$OUT/$BACKUP_NAME" | cut -d' ' -f1)"
test "$LOCAL_SUM" = "$POD_SUM"
printf '%s  %s\n' "$LOCAL_SUM" "$BACKUP_NAME" > "$OUT/backup.sha256"
~~~

Pour un retour d’image, choisir le dernier digest déjà qualifié pour les données en place, vérifier le précontrôle avec une base arrêtée et tester d’abord la reprise sur un PVC distinct. Conserver la sauvegarde complète, la référence actuelle et le PVC. Si l’image précédente est compatible et que le contrôle sur la copie est vert, arrêter le Deployment avant de changer son image. Pendant l’arrêt, garder le volume hors écriture. Si le format exige une restauration, suivre le runbook sur un nouveau PVC et conserver le volume d’origine. [Précontrôle de retour et conditions de capacité](../docs/operations/runbook.md#précontrôle-du-paquet-de-retour)

~~~bash
test "$(oc whoami --show-server)" = 'https://api.crc.testing:6443'
: "${PREVIOUS_IMAGE:?Dépôt@sha256:digest de secours qualifié pour cette base}"
[[ "$PREVIOUS_IMAGE" =~ @sha256:[0-9a-f]{64}$ ]]
oc -n "$OPENSHIFT_PROJECT" get deployment monapp -o jsonpath='{.spec.template.spec.containers[0].image}{"\n"}' > "$OUT/image-avant-retour.txt"
POD="$(oc -n "$OPENSHIFT_PROJECT" get pod -l app.kubernetes.io/name=monapp \
  --field-selector=status.phase=Running -o json | jq -er '.items | select(length == 1) | .[0].metadata.name')"
oc -n "$OPENSHIFT_PROJECT" scale deployment/monapp --replicas=0
oc -n "$OPENSHIFT_PROJECT" wait --for=delete "pod/$POD" --timeout=120s
test -z "$(oc -n "$OPENSHIFT_PROJECT" get pod -l app.kubernetes.io/name=monapp -o name)"
~~~

Pendant l’arrêt, effectuer le précontrôle et confirmer que le PVC est hors écriture. Reprendre le bloc suivant après succès du précontrôle sur la base immobilisée et de la reprise isolée.

~~~bash
oc -n "$OPENSHIFT_PROJECT" set image deployment/monapp "monapp=$PREVIOUS_IMAGE"
oc -n "$OPENSHIFT_PROJECT" scale deployment/monapp --replicas=1
oc -n "$OPENSHIFT_PROJECT" rollout status deployment/monapp --timeout=5m
curl --fail --silent --show-error --cacert "$ROUTE_CA" "https://$ROUTE_HOST/api/health"
~~~

Reprendre la recette à deux comptes avec la note créée avant la bascule. Conserver la référence de retour dans les paramètres du prochain rendu du modèle. En cas de stockage plein, d’impossibilité de relire la sauvegarde ou de format incompatible, garder la procédure de reprise ouverte et consigner le blocage.

## Passage de relais à un autre agent

- Donner la branche de l’aperçu, le commit exact, le dépôt et le digest Linux utilisés. Joindre l’empreinte de l’archive ou le reçu de registre, ainsi que l’identifiant du build quand l’image a été reconstruite.
- Donner la version CRC/OpenShift, le projet privé, la Route locale, la classe et l’identifiant du PVC, le SCC réellement observé et le mode de confiance TLS.
- Consigner les résultats de l’admission, du `rollout`, du contrôle HTTPS, du WebSocket à deux comptes et de la reprise du tableau. Joindre les empreintes des sauvegardes et le résultat distinct de la restauration et du retour s’ils ont été exercés.
- Faire remonter les problèmes observés avec l’étape, les versions et un scénario reproductible sur données synthétiques. Garder les secrets, les fichiers d’authentification, les données et les invitations en dehors des messages, du dépôt et des journaux de diagnostic.
