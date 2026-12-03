# Déployer MonApp sur OpenShift

Le [modèle JSON](monapp-template.json) crée un Deployment, un PVC, un Service interne et une Route. La commande `oc process --local` accepte ce format. [Syntaxe de `oc process`](https://docs.redhat.com/en/documentation/openshift_container_platform/4.18/html/cli_tools/openshift-cli-oc#oc-process)

Le guide de l’aperçu privé fournit l’archive Linux amd64 R11, les contrôles d’identité de l’image, le transfert vers le registre intégré et la recette à deux comptes sur OpenShift Local. [Essayer MonApp R11 sur OpenShift Local](apercu-local.md)

## Paramètres du projet

- `IMAGE_REPOSITORY` est le registre et le chemin de l’image Linux. `IMAGE_SHA256` contient les 64 caractères hexadécimaux minuscules du digest, sans préfixe. Le Deployment assemble la référence `dépôt@sha256:digest`. Le compte de service utilise l’accès au registre déjà configuré dans le projet.
- `ROUTE_HOST` est le nom DNS public en minuscules, sans schéma ni port. Le certificat du routeur doit couvrir ce nom. Le routeur termine TLS et redirige HTTP vers HTTPS. Le Service interne reçoit HTTP avec le `Host` d’origine. Le serveur emploie cette même origine HTTPS et marque le cookie `Secure`. [Routes sécurisées](https://docs.redhat.com/en/documentation/openshift_container_platform/4.18/html/ingress_and_load_balancing/routes#secured-routes)
- `STORAGE_CLASS` désigne un volume de stockage bloc monté en système de fichiers POSIX avec prise en charge du `fsGroup` du projet. `DATA_SIZE` vaut `10Gi` par défaut. Le répertoire monté `/var/lib/monapp` contient la base et ses fichiers WAL et SHM. SQLite WAL exige un système de fichiers accessible localement avec des verrous et une mémoire partagée fiables. [SQLite WAL](https://www.sqlite.org/wal.html)
- `TRUSTED_PROXY_IPS` peut contenir les adresses exactes des routeurs observées comme pairs directs par le Pod, séparées par une virgule. La Route remplace `X-Forwarded-For` et retire `Forwarded` et `X-Real-IP` de la requête transmise. Avec le paramètre vide, MonApp applique les limites de trafic à l’adresse du pair direct. Vérifier depuis deux adresses clientes que la limitation les distingue avant de régler ce paramètre en production. [Configuration des en-têtes transférés](https://docs.redhat.com/en/documentation/openshift_container_platform/4.18/html/ingress_and_load_balancing/routes#nw-route-specific-annotations_configuring-routes)

La liste `spec.httpHeaders.actions.response` est explicitement vide. L’API MicroShift 4.20 a accepté le modèle avec cette liste après avoir rejeté la valeur `null` déduite du champ omis.

Le modèle cible le SCC `restricted-v2` et l’UID attribué par le projet. Vérifier l’admission sur le cluster cible. L’image doit autoriser l’accès du groupe `0` à ses fichiers exécutables et lisibles. Le PVC doit être accessible en écriture au groupe attribué au volume. La racine du conteneur est en lecture seule. Les montages applicatifs en écriture sont le PVC et `/tmp`. [Images OpenShift et UID arbitraires](https://docs.redhat.com/en/documentation/openshift_container_platform/4.18/html-single/images/index#images-create-guide-openshift_create-images)

## Génération et vérification

Depuis la racine du dépôt, avec les paramètres du projet fournis par l’opérateur. Renseigner explicitement `DATA_SIZE` avec la capacité demandée pour ce projet, en tenant compte des mesures de croissance et de l’espace de retour. [Dimensionnement du volume](../docs/operations/runbook.md#précontrôle-de-capacité-du-volume)

```bash
oc process --local -f openshift/monapp-template.json \
  -p IMAGE_REPOSITORY="$IMAGE_REPOSITORY" \
  -p IMAGE_SHA256="$IMAGE_SHA256" \
  -p ROUTE_HOST="$ROUTE_HOST" \
  -p STORAGE_CLASS="$STORAGE_CLASS" \
  -p DATA_SIZE="$DATA_SIZE" \
  -o json > monapp-resources.json

oc -n "$OPENSHIFT_PROJECT" apply --dry-run=server -f monapp-resources.json
```

Pour un PVC existant, comparer la taille générée à la demande effective avant d’appliquer le manifeste.

~~~bash
oc -n "$OPENSHIFT_PROJECT" get pvc monapp-data -o jsonpath='{.spec.resources.requests.storage}{"\n"}'
~~~

Après une extension prise en charge par la StorageClass et le pilote, reporter la nouvelle demande du PVC dans les paramètres de déploiement ou la configuration GitOps qui fournit `DATA_SIZE`. Régénérer le manifeste et conserver cette valeur lors des mises à jour et des retours d’image. Vérifier la capacité déclarée par l’API, la fin des conditions d’extension et la capacité effective du système de fichiers monté. [Extension des PVC OpenShift](https://docs.redhat.com/en/documentation/openshift_container_platform/4.18/html/storage/expanding-persistent-volumes)

Dans le projet de préproduction choisi, l’application des ressources se vérifie avec l’état du Deployment et l’URL HTTPS canonique.

```bash
oc -n "$OPENSHIFT_PROJECT" apply -f monapp-resources.json
oc -n "$OPENSHIFT_PROJECT" rollout status deployment/monapp
curl --fail --silent --show-error "https://${ROUTE_HOST}/api/health"
```

Les sondes interrogent directement le Pod avec le `Host` canonique attendu par MonApp. La recette en préproduction doit aussi confirmer l’admission SCC, l’écriture sur le PVC, une session WebSocket via la Route et la restauration après redémarrage du Pod. Vérifier la réécriture des en-têtes à la sortie du routeur avec la topologie réseau du cluster. [Sondes HTTP Kubernetes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)

Conserver un seul processus MonApp utilisant cette base. `Recreate` arrête le Pod de l’ancienne révision avant une mise à jour du Deployment. Une suppression manuelle du Pod peut déclencher son remplacement pendant l’arrêt. Pour une maintenance avec accès au volume, mettre le Deployment à zéro et attendre la fin du Pod. Retenir le PVC pendant les mises à jour et conserver une sauvegarde compatible avant tout retour d’image. [Stratégie Recreate](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#recreate-deployment) · [Modes d’accès du volume](https://kubernetes.io/docs/concepts/storage/persistent-volumes/#access-modes)
