# Recette privée Canevif sur Red Hat OpenShift Local

Cette préversion privée sert à recetter le tableau collaboratif Canevif. Utiliser une instance OpenShift Local dédiée, deux comptes de test et des données inventées. Le modèle standard utilise une image Linux amd64, une réplique et un PVC SQLite dédié. Les appels sont désactivés pour cette recette. La qualification d’OpenShift partagé, du SSO et du média suit des recettes distinctes. [Modèle OpenShift](README.md) · [Périmètre fonctionnel](../docs/project/feature-parity.md)

## Changements depuis la préversion `92fe74a`

- Un lien direct vers un objet centre le tableau dès le premier affichage des objets. [Vérifier un lien direct](#ouvrir-un-lien-direct-vers-un-objet)
- Un contrôle de prototype peut ouvrir deux écrans différents selon l’état d’une case interactive. Chaque lecteur garde son choix dans sa propre session. [Jouer une navigation conditionnelle](#jouer-une-navigation-conditionnelle)
- Rejouer le double-clic dans le vide, le déplacement d’une note au lâcher, le zoom à la molette, le clic droit et les menus **Ajouter** et **Options du tableau** sur l’instance de recette. [Vérifier les gestes du tableau](#vérifier-les-gestes-du-tableau)
- Le conteneur Linux a passé les essais locaux de persistance et de restauration. La qualification d’OpenShift partagé et la charge avec 120 navigateurs sur des postes distincts restent ouvertes. [Sondes navigateur](../docs/quality/browser-probes.md)

## Démarrage rapide pour un agent

1. Utiliser un clone propre du dépôt privé et un contexte OpenShift Local dédié. Vérifier l’API CRC, le checkout du tag et les prérequis du poste. [Préparer le poste](#1-vérifier-le-poste-et-récupérer-le-tag)
2. Télécharger l’archive Canevif, le reçu, le SBOM et les sommes SHA-256. Contrôler leur identité, transférer l’image et relever le digest servi par le registre CRC. [Préparer l’image Linux amd64](#2-mettre-limage-linux-amd64-dans-le-registre-privé)
3. Rendre le modèle par digest, vérifier l’admission, puis contrôler la Route HTTPS et le PVC. Jouer la recette à deux comptes, vérifier les gestes du tableau puis la persistance après redémarrage. [Déployer](#3-déployer-par-digest-avec-la-route-https-et-le-pvc) · [Recette](#4-faire-la-recette-à-deux-comptes)
4. Consigner ce qui a été exécuté, les résultats observés et tout blocage. Garder les certificats publics locaux et les reçus utiles à la reprise. [Passage de relais](#passage-de-relais-à-un-autre-agent)

## 1. Vérifier le poste et récupérer le tag

Ouvrir un terminal Bash avec Git, `crc`, `oc`, `curl`, `jq`, `sha256sum`, Skopeo et un accès authentifié au [dépôt GitHub privé](https://github.com/jpfroud/MonApp). Le téléchargement des pièces de la préversion demande `gh`. Si le transfert est fait depuis un autre environnement, comme WSL, vérifier que les noms `*.apps-crc.testing` y résolvent et y sont joignables. Garder les commandes dans le même terminal. [Installation et configuration CRC](https://crc.dev/docs/installing/) · [Réseau et DNS CRC](https://crc.dev/docs/networking/)

Démarrer le preset `openshift` selon le guide Red Hat s’il n’est pas déjà actif. Charger `oc` en exécutant la commande affichée par `crc oc-env`, puis ouvrir une session `developer` sur l’API locale avec la chaîne de confiance indiquée par l’opérateur. Saisir les identifiants via la connexion interactive et garder le contexte courant pendant toute la recette. [Démarrage et connexion avec CRC](https://crc.dev/docs/using/#accessing-the-openshift-cluster)

~~~bash
set +x
set -euo pipefail
umask 077
crc status
test "$(oc whoami --show-server)" = 'https://api.crc.testing:6443'
oc whoami
oc version

# Dans un nouveau dossier, exécuter ces deux commandes une fois.
# git clone https://github.com/jpfroud/MonApp.git Canevif-Recette
# cd Canevif-Recette
# Depuis le clone privé, récupérer le tag de préversion.
RELEASE_TAG=recette-canevif-a58a7e9
BUILD_COMMIT=a58a7e9bdd3eb1eea777b02f3f38befe7b9857ce
BUILD_TREE=4a1f5d013c46855ab9adf501b70f782da0be88ed
test -z "$(git status --porcelain)"
git fetch origin "refs/tags/$RELEASE_TAG"
git switch --detach 'FETCH_HEAD^{commit}'
CHECKOUT_COMMIT="$(git rev-parse HEAD)"
test "$(git rev-parse "$BUILD_COMMIT^{tree}")" = "$BUILD_TREE"
git merge-base --is-ancestor "$BUILD_COMMIT" "$CHECKOUT_COMMIT"
git diff --exit-code "$BUILD_COMMIT" "$CHECKOUT_COMMIT" -- \
  Dockerfile .dockerignore package.json pnpm-lock.yaml pnpm-workspace.yaml \
  tsconfig.json vite.config.mjs index.html embed.html public src server \
  scripts/backup.mjs scripts/prepare-organization-sso.mjs \
  scripts/prepare-facilitator-lock-return.mjs scripts/check-classification-rollback.mjs \
  scripts/managed-release-preflight.mjs scripts/container-healthcheck.mjs \
  scripts/container-storage.mjs scripts/build-record.mjs openshift/monapp-template.json

OUT="$(mktemp -d)"
OPENSHIFT_PROJECT="${OPENSHIFT_PROJECT:-canevif-recette-${BUILD_COMMIT:0:8}}"
[[ "$OPENSHIFT_PROJECT" =~ ^[a-z]([a-z0-9-]*[a-z0-9])?$ ]]
test "$OPENSHIFT_PROJECT" != canevif-recette-603e7a51
test "$OPENSHIFT_PROJECT" != canevif-recette-99a98782
test "$OPENSHIFT_PROJECT" != canevif-recette-02bba30d
test "$OPENSHIFT_PROJECT" != canevif-recette-92fe74a5
(( ${#OPENSHIFT_PROJECT} <= 63 ))
PROJECT_DESCRIPTION="Recette Canevif $RELEASE_TAG"
APPS_DOMAIN=apps-crc.testing
ROUTE_HOST="$OPENSHIFT_PROJECT.$APPS_DOMAIN"
printf 'checkout=%s\nbuild=%s\n' "$CHECKOUT_COMMIT" "$BUILD_COMMIT" > "$OUT/commits.txt"
~~~

Le tag fige le checkout de recette. L’image a été construite depuis `a58a7e9`. La comparaison vérifie le Dockerfile applicatif, son contexte, tous ses fichiers copiés et le modèle standard. Le Dockerfile du relais et ses scripts de reprise sont livrés par l’image séparée du relais. Le dépôt privé conserve l’historique nécessaire à la comparaison. [Branche de recette](https://github.com/jpfroud/MonApp/tree/codex/canevif-recette-a58a7e9)

Le projet par défaut `canevif-recette-a58a7e9b` utilise son propre PVC et sa Route `https://canevif-recette-a58a7e9b.apps-crc.testing`. Pour mener les recettes en parallèle, garder les projets précédents et leurs PVC. Pour utiliser un autre projet dédié, définir `OPENSHIFT_PROJECT` avant le bloc précédent et vérifier que le certificat couvre sa Route. Si l’opérateur crée le projet, demander la description exacte `Recette Canevif recette-canevif-a58a7e9`. Le contrôle du bloc suivant arrête la recette devant un projet existant qui porte une autre description.

~~~bash
test "$(oc whoami --show-server)" = 'https://api.crc.testing:6443'
PROJECT_JSON="$(oc get project "$OPENSHIFT_PROJECT" --ignore-not-found -o json)"
if [[ -z "$PROJECT_JSON" ]]; then
  oc new-project "$OPENSHIFT_PROJECT" --description="$PROJECT_DESCRIPTION"
fi
test "$(oc get project "$OPENSHIFT_PROJECT" -o json | jq -er '.metadata.annotations["openshift.io/description"]')" = "$PROJECT_DESCRIPTION"
oc -n "$OPENSHIFT_PROJECT" auth can-i create deployments.apps
oc -n "$OPENSHIFT_PROJECT" auth can-i create routes.route.openshift.io
oc -n "$OPENSHIFT_PROJECT" auth can-i create persistentvolumeclaims
if ! oc get nodes -L kubernetes.io/arch; then
  printf '%s\n' 'Vérifier Linux amd64 dans les renseignements du responsable CRC.' >&2
fi
~~~

Si la liste des nœuds ou des classes de stockage est réservée à l’administrateur, reprendre les renseignements vérifiés qu’il fournit. Le nœud d’exécution doit être Linux amd64. Sur un CRC de recette, conserver un projet et des comptes locaux. Le propriétaire du dépôt contrôle l’accès GitHub. L’opérateur CRC fournit l’accès au projet et le certificat de confiance.

## 2. Mettre l’image Linux amd64 dans le registre privé

Utiliser l’archive Canevif vérifiée et son reçu. Si l’image exacte est déjà dans un registre privé accessible par le projet, vérifier son digest de configuration et la plateforme, puis utiliser le dépôt et le digest de manifeste servis par ce registre dans l’étape 3. Relever celui du manifeste **Linux amd64** lorsqu’un index multiarchitecture est publié. [Accès au registre OpenShift](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html/registry/accessing-the-registry)

### Télécharger l’archive de la préversion GitHub

Télécharger les pièces de la préversion privée avec GitHub CLI authentifié. Vérifier les sommes, le reçu et la configuration de l’image. Skopeo lit l’archive Docker avec son tag interne de qualification d’origine. Conserver les octets de l’archive téléchargée. [Préversion `recette-canevif-a58a7e9`](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-a58a7e9) · [Télécharger les pièces d’une release](https://cli.github.com/manual/gh_release_download) · [Lire les métadonnées d’une image avec Skopeo](https://github.com/containers/skopeo/blob/main/docs/skopeo-inspect.1.md)

~~~bash
RELEASE_FILE=canevif-linux-amd64.tar
RECEIPT_FILE=RECU-IMAGE-CANEVIF.json
ARCHIVE_IMAGE=monapp:canevif-a58a7e9bdd-8f5d47
EXPECTED_ARCHIVE_SHA=fcb85fc14cfeb58a6b65feb7e53e03253af6b86bdea1cc500d4debdee98f1d35
EXPECTED_CONFIG=sha256:8d49f1860cadc420a7bf3655c8f301d66dca5a0947e7b559f719c5cf33cde186
EXPECTED_PLATFORM_MANIFEST=sha256:e700f67dc10ff918151116e7c9ef4f9ba8afecc715bbcef3c8d03a2d6c4e80bc
gh release download "$RELEASE_TAG" --repo jpfroud/MonApp \
  --pattern "$RELEASE_FILE" --pattern "$RECEIPT_FILE" --pattern SBOM-CANEVIF.cdx.json \
  --pattern SHA256SUMS --dir "$OUT"
( cd "$OUT" && sha256sum --strict -c SHA256SUMS )
jq -e '.bomFormat == "CycloneDX"' "$OUT/SBOM-CANEVIF.cdx.json" > /dev/null
RELEASE_ARCHIVE="$OUT/$RELEASE_FILE"
test "$(sha256sum "$RELEASE_ARCHIVE" | cut -d' ' -f1)" = "$EXPECTED_ARCHIVE_SHA"
jq -e --arg commit "$BUILD_COMMIT" --arg tree "$BUILD_TREE" --arg tag "$ARCHIVE_IMAGE" \
  --arg archive "$EXPECTED_ARCHIVE_SHA" --arg config "$EXPECTED_CONFIG" \
  --arg manifest "$EXPECTED_PLATFORM_MANIFEST" '
    .source.commit == $commit and .source.gitTree == $tree
    and .source.platform == "linux/amd64" and .source.tag == $tag
    and .imageArchiveSha256 == $archive and .configDigest == $config
    and .platformManifestDigest == $manifest and .runtimeExecuted == true
  ' "$OUT/$RECEIPT_FILE" > /dev/null

IMAGE_SOURCE="docker-archive:$RELEASE_ARCHIVE:$ARCHIVE_IMAGE"
PLATFORM=(--override-os linux --override-arch amd64)
test "$(skopeo "${PLATFORM[@]}" inspect --no-tags \
  --format '{{.Os}}/{{.Architecture}}' "$IMAGE_SOURCE")" = 'linux/amd64'
skopeo "${PLATFORM[@]}" inspect --raw "$IMAGE_SOURCE" | \
  jq -er '.config.digest | select(test("^sha256:[0-9a-f]{64}$"))' > "$OUT/config-archive.digest"
test "$(cat "$OUT/config-archive.digest")" = "$EXPECTED_CONFIG"
~~~

Le transfert de l’archive Docker peut produire un manifeste dans un autre format. Relever le digest servi par le registre CRC et vérifier que son digest de configuration correspond à celui du manifeste de l’archive. Une archive OCI native permet aussi de vérifier le digest Linux du manifeste de l’artefact source.

### Transférer l’image dans le registre CRC

Obtenir auprès de l’opérateur le chemin `REGISTRY_CA` du PEM public de confiance du registre. Le certificat doit couvrir la route utilisée. Avec l’ingress par défaut d’OpenShift 4.20 et ultérieur, le bundle public peut être lu dans `openshift-config-managed/default-ingress-cert`, clé `ca-bundle.crt`, si l’accès est accordé. Conserver un PEM fourni par l’opérateur pour une autre chaîne. [Certificats OpenShift](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html/security_and_compliance/certificate-types-and-descriptions)

Le registre intégré reste privé et l’accès en écriture est limité au projet dédié. Le bloc suivant utilise la Route standard CRC et lui réserve le jeton OpenShift. Pour un autre registre privé, utiliser ses propres accès et la procédure de l’opérateur. [Route et authentification du registre](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html/registry/securing-exposing-registry)

~~~bash
: "${IMAGE_SOURCE:?Archive Docker de la préversion contrôlée}"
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
  skopeo --override-os linux --override-arch amd64 copy \
    --digestfile "$OUT/digest.txt" --dest-authfile "$AUTH_FILE" \
    --dest-cert-dir "$REGISTRY_CERT_DIR" --dest-tls-verify=true \
    "$IMAGE_SOURCE" "docker://$DEST:$CHECKOUT_COMMIT"
  DIGEST="$(cat "$OUT/digest.txt")"
  [[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]]
  INSPECT=(--authfile "$AUTH_FILE" --cert-dir "$REGISTRY_CERT_DIR" --tls-verify=true)
  test "$(skopeo inspect "${INSPECT[@]}" --no-tags --format '{{.Os}}/{{.Architecture}} {{.Digest}}' \
    "docker://$DEST@$DIGEST")" = "linux/amd64 $DIGEST"
  skopeo inspect "${INSPECT[@]}" --raw "docker://$DEST@$DIGEST" > "$OUT/manifest-registre.json"
  jq -er '.config.digest' "$OUT/manifest-registre.json" > "$OUT/config-registre.digest"
  cmp "$OUT/config-archive.digest" "$OUT/config-registre.digest"
)

IMAGE_REPOSITORY="image-registry.openshift-image-registry.svc:5000/$OPENSHIFT_PROJECT/monapp"
IMAGE_SHA256="$(sed 's/^sha256://' "$OUT/digest.txt")"
~~~

Le client envoie l’image par la Route TLS, puis le Pod la lit par le Service interne dans le même projet. Le compte de service doit avoir accès à l’image. Si le Pod reste en `ImagePullBackOff`, vérifier les événements et les droits de lecture du projet. Pour un registre privé externe, faire configurer le secret de lecture du compte de service du projet selon la procédure OpenShift. En cas de refus RBAC ou TLS, faire vérifier le compte et la chaîne approuvée par l’opérateur. [Skopeo et conservation du digest](https://github.com/podman-container-tools/skopeo/blob/main/docs/skopeo-copy.1.md) · [Accès aux images privées](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html-single/images/images)

## 3. Déployer par digest avec la Route HTTPS et le PVC

Renseigner `STORAGE_CLASS` avec une classe exploitable par ce projet. L’autodétection ci-dessous accepte une seule classe par défaut. Confirmer que le pilote fournit un montage de type système de fichiers POSIX sur stockage local ou bloc, compatible avec SQLite WAL, les verrous et le `fsGroup`. La classe par défaut seule ne démontre pas ces propriétés. Utiliser le modèle standard, avec `TRUSTED_PROXY_IPS` vide pour cette recette locale. [Paramètres du modèle](README.md#paramètres-du-projet) · [Stockage et sauvegarde](../docs/operations/runbook.md#service-partagé-sur-docker-ou-openshift)

Pour inclure le classement invité, définir `RECETTE_CLASSEMENT_INVITE=1` dans le même terminal avant ce bloc. Le réglage s’applique au Deployment de ce projet de recette. Utiliser uniquement des comptes et des bulletins synthétiques. Le PVC existant de cette recette conserve sa classe, sa taille demandée et son identité lors d’un nouvel `apply`.

~~~bash
test "$(oc whoami --show-server)" = 'https://api.crc.testing:6443'
test "$(oc get project "$OPENSHIFT_PROJECT" -o json | jq -er '.metadata.annotations["openshift.io/description"]')" = "$PROJECT_DESCRIPTION"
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

PVC_BEFORE=''
PVC_JSON="$(oc -n "$OPENSHIFT_PROJECT" get pvc monapp-data --ignore-not-found -o json)"
if [[ -n "$PVC_JSON" ]]; then
  jq -e '.metadata.labels["app.kubernetes.io/name"] == "monapp" and .metadata.deletionTimestamp == null
    and .spec.accessModes == ["ReadWriteOnce"] and .spec.volumeMode == "Filesystem"' <<< "$PVC_JSON" > /dev/null
  PVC_BEFORE="$(jq -er '.metadata.uid' <<< "$PVC_JSON")"
  PVC_CLASS="$(jq -er '.spec.storageClassName' <<< "$PVC_JSON")"
  test "$PVC_CLASS" = "$STORAGE_CLASS"
  DATA_SIZE="$(jq -er '.spec.resources.requests.storage' <<< "$PVC_JSON")"
else
  DATA_SIZE="${DATA_SIZE:-10Gi}"
fi

oc process --local -f openshift/monapp-template.json \
  -p IMAGE_REPOSITORY="$IMAGE_REPOSITORY" -p IMAGE_SHA256="$IMAGE_SHA256" \
  -p ROUTE_HOST="$ROUTE_HOST" -p STORAGE_CLASS="$STORAGE_CLASS" \
  -p DATA_SIZE="$DATA_SIZE" -p TRUSTED_PROXY_IPS= \
  -o json > "$OUT/monapp-resources.json"
case "${RECETTE_CLASSEMENT_INVITE:-0}" in
  0) ;;
  1)
    jq '(.items[] | select(.kind == "Deployment" and .metadata.name == "monapp")
      | .spec.template.spec.containers[] | select(.name == "monapp") | .env) += [
        {"name": "MONAPP_ACTIVITY_AUDIENCE", "value": "1"},
        {"name": "MONAPP_AUDIENCE_QUIZ_RANKING", "value": "1"}
      ]' "$OUT/monapp-resources.json" > "$OUT/monapp-recette-classement.json"
    mv "$OUT/monapp-recette-classement.json" "$OUT/monapp-resources.json"
    ;;
  *) printf '%s\n' 'RECETTE_CLASSEMENT_INVITE doit valoir 0 ou 1.' >&2; exit 1 ;;
esac
jq -e '
  [.items[] | select(.kind == "Deployment") | .spec.template.spec] | select(length == 1) | .[0] |
  ((.initContainers // []) | length) == 0
  and all(.containers[]?.env[]?; .name != "MONAPP_BOARD_CALLS" and .name != "MONAPP_BOARD_GROUP_CALLS")
' "$OUT/monapp-resources.json" > /dev/null
oc -n "$OPENSHIFT_PROJECT" apply --dry-run=server -f "$OUT/monapp-resources.json"
oc -n "$OPENSHIFT_PROJECT" apply -f "$OUT/monapp-resources.json"
if [[ -n "$PVC_BEFORE" ]]; then
  test "$(oc -n "$OPENSHIFT_PROJECT" get pvc monapp-data -o jsonpath='{.metadata.uid}')" = "$PVC_BEFORE"
fi
oc -n "$OPENSHIFT_PROJECT" rollout status deployment/monapp --timeout=5m
test "$(oc -n "$OPENSHIFT_PROJECT" get deployment monapp \
  -o jsonpath='{.spec.template.spec.containers[0].image}')" = "$IMAGE_REPOSITORY@sha256:$IMAGE_SHA256"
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

1. Ouvrir `https://<ROUTE_HOST>` dans deux profils de navigateur distincts. Créer deux comptes synthétiques. Le premier crée un tableau et ouvre **Partager**. Choisir le rôle **Éditeur**, puis **Créer un lien d’invitation**. Accepter l’invitation dans le second profil. Ne transmettre ni le lien d’invitation ni les cookies dans les reçus.
2. Sur les deux profils, attendre **En direct**. Ajouter une note nommée « Recette OpenShift Locale » depuis le premier profil, puis la modifier depuis le second. Vérifier l’apparition dans l’autre profil sans recharger. Dans les outils réseau, confirmer une connexion `wss://` vers la même Route et une réponse `101`. Vérifier l’attribut `Secure` du cookie sans afficher sa valeur.
3. Enregistrer un repère synthétique, relever l’identité du PVC, puis redémarrer le Deployment dédié. Vérifier le rétablissement du `Pod`, du contrôle HTTPS et des deux sessions. Retrouver la note et confirmer une nouvelle écriture depuis le compte invité.

~~~bash
test "$(oc whoami --show-server)" = 'https://api.crc.testing:6443'
PVC_BEFORE="$(oc -n "$OPENSHIFT_PROJECT" get pvc monapp-data -o jsonpath='{.metadata.uid}')"
test -n "$PVC_BEFORE"
oc -n "$OPENSHIFT_PROJECT" rollout restart deployment/monapp
oc -n "$OPENSHIFT_PROJECT" rollout status deployment/monapp --timeout=5m
test "$(oc -n "$OPENSHIFT_PROJECT" get pvc monapp-data -o jsonpath='{.metadata.uid}')" = "$PVC_BEFORE"
printf '%s\n' "$PVC_BEFORE" > "$OUT/pvc-uid.txt"
curl --fail --silent --show-error --cacert "$ROUTE_CA" "https://$ROUTE_HOST/api/health"
~~~

### Vérifier l’ouverture et le partage

1. Recharger le tableau dans le profil propriétaire et ouvrir **Partager** dès que le tableau s’affiche. Vérifier que **Personnes ayant accès** affiche les deux comptes attendus. Si l’état **Chargement des accès…** apparaît, il doit laisser place à la liste.
2. Fermer puis rouvrir **Partager** une fois le tableau **En direct**. Vérifier la liste et les rôles. Depuis le second profil, modifier une note avec « À vérifier · 20 ℃ », puis contrôler que le propriétaire reçoit le texte complet sans recharger.

### Vérifier les gestes du tableau

1. En mode Sélection, double-cliquer sur le fond. Le curseur doit être actif dans la nouvelle note. Saisir un texte, le valider, puis double-cliquer sur la note. Le même texte doit s’ouvrir et une seule note doit figurer sur le tableau.
2. Glisser la note et relâcher. Vérifier qu’elle reste à la destination dès le relâchement et que l’autre compte reçoit le déplacement. Une fois la modification visible des deux côtés, recharger et retrouver la note à la destination.
3. En mode **Souris**, faire tourner la molette au-dessus d’un repère. La vue doit zoomer autour du pointeur. Dans **Options du tableau → Navigation du canevas**, passer en **Pavé tactile**. Le défilement doit déplacer la vue et le pincement ou le défilement avec `Ctrl` ou `⌘` doit zoomer. Après rechargement, vérifier que le mode est conservé.
4. Faire un clic droit sur le fond puis sur une note. Le fond propose **Ajouter une note** et **Ajuster au contenu**. La note propose notamment **Propriétés**, **Copier le lien** et **Dupliquer**. Appuyer sur Échap pour fermer le menu, puis ouvrir le menu du fond et ajouter une note au pointeur.
5. Ouvrir **Ajouter** dans le dock puis **Options du tableau**. Vérifier que les outils de création et les réglages du tableau se trouvent dans leurs menus respectifs et que les menus restent utilisables au clavier.

### Vérifier l’import Draw.io et le PDF publié

1. Importer un diagramme Draw.io contenant un rectangle avec un lien HTTPS de test. Vérifier que l’aperçu ne charge pas la destination, puis que le lien est proposé sur la forme une fois importée. Recharger et contrôler que le lien est conservé.
2. Publier un document de test contenant « Température 20 ℃ · 5 ‰ · −3 · ‹ exemple › ». Télécharger le PDF depuis le document publié et vérifier que les signes s’affichent et sont sélectionnables. Vérifier aussi depuis un compte lecteur ayant accès au document publié.

### Relier deux écrans sur le canevas

1. Dans le tableau de test, ajouter deux cadres espacés nommés « Départ » et « Arrivée ». Créer une forme dans « Départ » et l’associer à ce cadre. Sélectionner la forme et ouvrir **Interaction du prototype** dans ses propriétés. Vérifier que **Écran cible du prototype** indique **Aucun écran lié**.
2. Cliquer sur **Relier sur le canevas**, prendre la forme et la glisser vers « Arrivée ». Pendant le geste, appuyer sur Échap puis relâcher. Vérifier que l’écran cible reste vide et que la forme est restée en place.
3. Refaire le geste, puis relâcher dans le cadre « Arrivée ». Le sélecteur doit afficher « Arrivée » et le second compte Éditeur doit retrouver cette cible sans recharger le tableau.
4. Sélectionner le cadre « Départ », ouvrir **Options du tableau**, puis **Prévisualiser le prototype**. Cliquer sur le contrôle dans l’aperçu et vérifier l’arrivée sur le deuxième écran. Recharger le tableau et vérifier la persistance du lien.

### Jouer une case interactive dans un prototype

1. Dans le cadre « Départ », ajouter une **Case à cocher interactive** depuis **Ajouter → Composants de maquette**. Lui donner le libellé « Me prévenir ». Conserver le bouton vers le cadre « Arrivée ».
2. Ouvrir **Options du tableau**, puis **Prévisualiser le prototype**. Rejoindre la case avec Tab, l’activer avec Espace et vérifier que la coche apparaît sans déplacement de l’écran. Refaire le geste à la souris ou au toucher.
3. Garder la case cochée dans le premier profil et ouvrir le même prototype dans le second. La seconde lecture commence décochée. Suivre le bouton vers « Arrivée », puis revenir dans le premier profil. La case y reste cochée. **Recommencer le prototype** et le rechargement repartent décochés.
4. Après les vérifications de coédition, passer le second profil en **Lecteur** depuis **Partager**. Vérifier qu’il peut cocher la case dans le prototype et que le propriétaire retrouve le même objet enregistré. [Recette du prototype](../specs/011-controles-prototype/quickstart.md)

### Ouvrir un lien direct vers un objet

1. Créer une note à distance du centre du tableau. Faire un clic droit sur la note et choisir **Copier le lien**.
2. Ouvrir ce lien dans le second profil, qui a déjà accès au tableau. Au premier affichage des objets, vérifier que la note est centrée sans passage visible par la vue d’ensemble.
3. Ouvrir ensuite l’adresse du tableau seul et vérifier que sa vue de départ est utilisée. Supprimer la note de test et rouvrir son lien. Vérifier que le tableau s’ouvre et signale l’objet indisponible.

### Jouer une navigation conditionnelle

1. Avec le compte propriétaire, ajouter un troisième cadre. Dans **Interaction du prototype**, sur le bouton du premier écran, choisir **Ajouter une condition** et sélectionner la case « Me prévenir ». Renseigner deux destinations distinctes dans **Écran si décochée** et **Écran si cochée**, puis cliquer sur **Appliquer**.
2. Ouvrir le prototype dans deux profils. Cocher « Me prévenir » dans un seul profil, puis activer le même bouton dans chacun. Vérifier que les deux profils arrivent sur les destinations attendues.
3. Recharger le tableau et vérifier que la règle reste enregistrée. Dans le prototype, **Recommencer le prototype** remet la case dans son état initial. [Recette complète](../specs/012-navigation-conditionnelle/quickstart.md)

### Vérifier le classement invité

1. Utiliser un tableau personnel synthétique et un quiz relié à deux activités. Mettre un barème fixe sur la première activité et une durée avec bonus de vitesse sur la deuxième. Garder la session propriétaire et ouvrir deux profils supplémentaires sans compte pour les invités.
2. Ouvrir la première manche dans la présentation. Dans **Participation sans compte**, créer l’invitation puis la lier au classement invité. Les deux invités la rejoignent depuis la Route HTTPS et activent leur participation au classement avant de répondre.
3. Clore la première manche, ouvrir la suivante, puis y faire avancer la même invitation. Faire voter les deux invités avant l’échéance. Clore le quiz, ouvrir le cadre final et publier le classement des membres puis celui des invités. Vérifier que les invités voient leur résultat seulement après la publication dédiée.
4. Redémarrer le Deployment dédié et vérifier que les scores publiés restent consultables par les mêmes sessions. Retirer l’invitation puis vérifier que les deux profils perdent l’accès au classement. Dans le compte rendu, conserver les observations de test en omettant les codes, liens, cookies et identifiants internes. [Scénarios et résultats attendus](../specs/008-classement-quiz-invite/quickstart.md)

## 5. Sauvegarder et préparer le retour

Le script livré utilise la copie en ligne SQLite et vérifie l’intégrité. Choisir un nom dédié et copier le résultat hors du PVC. L’image d’exécution n’a besoin que de Node pour les commandes suivantes. Le dossier `OUT` est local, privé et temporaire. Conserver la sauvegarde et son empreinte sur le stockage privé prévu pour la recette avant un changement d’image ou la suppression du bac. [Sauvegarde et restauration](../docs/operations/runbook.md#sauvegarde-et-restauration)

~~~bash
test "$(oc whoami --show-server)" = 'https://api.crc.testing:6443'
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
test "$(oc whoami --show-server)" = 'https://api.crc.testing:6443'
oc -n "$OPENSHIFT_PROJECT" set image deployment/monapp "monapp=$PREVIOUS_IMAGE"
oc -n "$OPENSHIFT_PROJECT" scale deployment/monapp --replicas=1
oc -n "$OPENSHIFT_PROJECT" rollout status deployment/monapp --timeout=5m
curl --fail --silent --show-error --cacert "$ROUTE_CA" "https://$ROUTE_HOST/api/health"
~~~

Reprendre la recette à deux comptes avec la note créée avant la bascule. Conserver la référence de retour dans les paramètres du prochain rendu du modèle. En cas de stockage plein, d’impossibilité de relire la sauvegarde ou de format incompatible, garder la procédure de reprise ouverte et consigner le blocage.

## Passage de relais à un autre agent

- Donner le tag et le commit du checkout, le commit du build, le dépôt et le digest Linux effectivement déployés. Joindre le reçu d’image, le SBOM et l’empreinte de l’archive ou le reçu de registre.
- Donner la version CRC/OpenShift, le projet privé, la Route locale, la classe et l’identifiant du PVC, le SCC réellement observé et le mode de confiance TLS.
- Consigner les résultats de l’admission, du `rollout`, du contrôle HTTPS, du WebSocket à deux comptes, des gestes du tableau et de la reprise après redémarrage. Joindre les empreintes des sauvegardes et les résultats de restauration ou de retour s’ils ont été exercés.
- Faire remonter les problèmes observés avec l’étape, les versions et un scénario reproductible sur données synthétiques. Garder les secrets, les fichiers d’authentification, les données et les invitations en dehors des messages, du dépôt et des journaux de diagnostic.
