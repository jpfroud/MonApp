# Déployer Canevif sur OpenShift

Le [guide de bascule sur un même nœud](../docs/operations/rolling.md#openshift) décrit le mode expérimental sur un volume Linux `ReadWriteOnce` et la transition depuis `0acebfd`. Le [rendu roulant optionnel](render-rolling.mjs) s’applique après le rendu OIDC et exclut le relais des appels de groupe. Amorcer avec `--phase bootstrap` et utiliser `--phase update` pour les versions compatibles suivantes. Indiquer le même nom de nœud Kubernetes avec `--node` aux deux étapes.

Avec le fournisseur d’identité de votre organisation, suivre le [guide SSO OpenID Connect](../docs/operations/sso-installation.md). Appliquer le rendu OIDC après celui des appels le cas échéant. Les identifiants techniques du service et du volume restent inchangés.

Pour brancher une IA compatible OpenAI, suivre [Brancher une IA](../docs/operations/ia-installation.md). Son rendu s’applique après ceux du SSO et des appels.

Pour remplacer SQLite par PostgreSQL, dans son propre pod ou fourni par l’organisation, suivre [Canevif sur PostgreSQL](../docs/operations/postgresql.md). Ce rendu passe après tous les autres.

Pour tester la préversion privée du tableau sur un poste dédié, suivre le [guide de recette Canevif sur OpenShift Local](apercu-local.md).

Le [modèle JSON](monapp-template.json) crée un Deployment, un PVC, un Service interne et une Route. La commande `oc process --local` accepte ce format. [Syntaxe de `oc process`](https://docs.redhat.com/en/documentation/openshift_container_platform/4.18/html/cli_tools/openshift-cli-oc#oc-process)

## Paramètres du projet

- `IMAGE_REPOSITORY` est le registre et le chemin de l’image Linux. `IMAGE_SHA256` contient les 64 caractères hexadécimaux minuscules du digest, sans préfixe. Le Deployment assemble la référence `dépôt@sha256:digest`. Le compte de service utilise l’accès au registre déjà configuré dans le projet.
- `ROUTE_HOST` est le nom DNS public en minuscules, sans schéma ni port. Le certificat du routeur doit couvrir ce nom. Le routeur termine TLS et redirige HTTP vers HTTPS. Le Service interne reçoit HTTP avec le `Host` d’origine. Le serveur emploie cette même origine HTTPS et marque le cookie `Secure`. [Routes sécurisées](https://docs.redhat.com/en/documentation/openshift_container_platform/4.18/html/ingress_and_load_balancing/routes#secured-routes)
- `MONAPP_VISITOR_LINKS` vaut `1` par défaut depuis le 24 décembre 2026, à la demande du propriétaire : les liens de lecture sans compte sont permis. Pour les couper, ajouter `-p MONAPP_VISITOR_LINKS=0 -p MONAPP_VISITOR_CONTRIBUTION=0` à `oc process --local`. Rien ne s’ouvre tant que le propriétaire d’un tableau n’a pas créé de lien. Les tableaux d’organisation demandent aussi l’autorisation du propriétaire de l’organisation pour la classification effective. Vérifier le certificat de la Route et ouvrir le lien dans une fenêtre sans session membre pour la recette. [Liens visiteurs](../docs/operations/runbook.md)
- `MONAPP_VISITOR_CONTRIBUTION` vaut `1` par défaut : un lien peut permettre de modifier sans compte. Pour s’en tenir à la lecture, rendre le modèle avec `-p MONAPP_VISITOR_CONTRIBUTION=0`. Sur un tableau éligible, vérifier dans un navigateur sans compte la création, la modification et le déplacement d’un post-it, le format du texte et la révocation. Dans une organisation, la politique doit autoriser la contribution pour la classification du tableau. La qualification sur OpenShift partagé reste à faire. [Recette et retour arrière de la contribution](../docs/operations/runbook.md#contribution-visiteur-par-lien)
- `MONAPP_VISITOR_HISTORY_V13_STYLES` vaut `0` par défaut. L’image consolidée peut être utilisée ainsi pour la transition V13 et le retour arrière, sans nouvelles poses d’étiquettes, de contour, de largeur et de silhouette. Après qualification de la reprise, retrait des anciennes versions et migration V13 explicite, le paramètre `-p MONAPP_VISITOR_HISTORY_V13_STYLES=1` ouvre ces quatre réglages. [Procédure de transition et de retour V13](../docs/operations/rolling.md#transition-v13-consolidée-de-lapparence-des-post-it-visiteurs)
- `MONAPP_MIND_MAP_BRANCH_STYLES` vaut `0` par défaut. Après qualification de la reprise et retrait des versions incompatibles, `-p MONAPP_MIND_MAP_BRANCH_STYLES=1` ouvre les réglages de style des liaisons de carte mentale. [Transition](../docs/operations/rolling.md#style-des-liaisons-de-carte-mentale)
- Le propriétaire sélectionne **120 invités** dans **Capacité du lien** pour un grand atelier. La recette derrière la Route contrôle l’adresse client effective, la cadence d’arrivée, les droits et la convergence. Pour une phrase secrète, étaler les admissions avant de commencer l’atelier. [Recette grand atelier](../specs/015-contribution-visiteur/quickstart.md#t011b--ouvrir-un-atelier-de-120-invités)
- `STORAGE_CLASS` désigne un volume de stockage bloc monté en système de fichiers POSIX avec prise en charge du `fsGroup` du projet. `DATA_SIZE` vaut `10Gi` par défaut. Le répertoire monté `/var/lib/monapp` contient la base et ses fichiers WAL et SHM. SQLite WAL exige un système de fichiers accessible localement avec des verrous et une mémoire partagée fiables. [SQLite WAL](https://www.sqlite.org/wal.html)
- `TRUSTED_PROXY_IPS` peut contenir les adresses exactes des routeurs observées comme pairs directs par le Pod, séparées par une virgule. La Route remplace `X-Forwarded-For` et retire `Forwarded` et `X-Real-IP` de la requête transmise. Avec le paramètre vide, MonApp applique les limites de trafic à l’adresse du pair direct. **Pour une organisation, régler ce paramètre** : laissé vide, toutes les personnes comptent pour une seule adresse, celle du routeur, et partagent ensemble 510 débuts de connexion SSO et 500 essais de mot de passe en cinq minutes. Vérifier depuis deux adresses clientes que la limitation les distingue avant de régler ce paramètre en production. [Configuration des en-têtes transférés](https://docs.redhat.com/en/documentation/openshift_container_platform/4.18/html/ingress_and_load_balancing/routes#nw-route-specific-annotations_configuring-routes)

La liste `spec.httpHeaders.actions.response` est explicitement vide. L’API MicroShift 4.20 a accepté le modèle avec cette liste après avoir rejeté la valeur `null` déduite du champ omis.

Le conteneur est compatible avec le SCC `restricted-v2` et l’UID attribué par le projet. L’image doit autoriser l’accès du groupe `0` à ses fichiers exécutables et lisibles. Le PVC doit être accessible en écriture au groupe attribué au volume. La racine du conteneur est en lecture seule. Les montages applicatifs en écriture sont le PVC et `/tmp`. [Images OpenShift et UID arbitraires](https://docs.redhat.com/en/documentation/openshift_container_platform/4.18/html-single/images/index#images-create-guide-openshift_create-images)

Le rendu roulant applique `fsGroupChangePolicy: OnRootMismatch` pour préserver les permissions privées de la coordination lorsque la racine du volume a déjà les droits attendus. Vérifier ce comportement lors du deuxième montage sur une copie de recette, y compris si le pilote CSI applique lui-même les permissions. [Politique de changement des permissions du volume](https://kubernetes.io/docs/tasks/configure-pod-container/security-context/#configure-volume-permission-and-ownership-change-policy-for-pods)

En mode roulant, la sonde de démarrage interroge `/api/health` et la sonde de disponibilité interroge `/api/ready` avec le `Host` de la Route. La sonde de vie vérifie l’écoute TCP du Pod pour qu’un incident sur le successeur ne déclenche pas le redémarrage du relais sortant. [Sondes Kubernetes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)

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

En mode standard, conserver un seul processus MonApp utilisant cette base. `Recreate` arrête le Pod de l’ancienne révision avant une mise à jour du Deployment. Une suppression manuelle du Pod peut déclencher son remplacement pendant l’arrêt. Pour une maintenance avec accès au volume, mettre le Deployment à zéro et attendre la fin du Pod. Retenir le PVC pendant les mises à jour et conserver une sauvegarde compatible avant tout retour d’image. [Stratégie Recreate](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#recreate-deployment) · [Modes d’accès du volume](https://kubernetes.io/docs/concepts/storage/persistent-volumes/#access-modes)

## Recette du partage d’un tableau sans compte

Utiliser l’image et le modèle issus du même candidat. Sur un ancien checkout, lancer `oc process --local --parameters -f openshift/monapp-template.json` pour vérifier que le modèle contient les deux paramètres ci-dessous. Régénérer le manifeste à partir du candidat compatible, en conservant le digest, la Route et le stockage prévus pour ce candidat.

| Parcours à recetter | Paramètres à ajouter à `oc process --local` |
| --- | --- |
| Consulter sans compte, sans modifier | `-p MONAPP_VISITOR_CONTRIBUTION=0` |
| Consulter ou contribuer sans compte | Aucun, c’est la valeur par défaut |
| Aucun visiteur | `-p MONAPP_VISITOR_LINKS=0 -p MONAPP_VISITOR_CONTRIBUTION=0` |
| Activer les nouveaux réglages d’apparence après qualification V13 | `-p MONAPP_VISITOR_HISTORY_V13_STYLES=1` |

Pour un tableau d’organisation, activer aussi le mode correspondant pour sa classification dans **Liens visiteurs de l’organisation**. La Route doit être accessible et son certificat accepté sur le poste de l’invité.

1. Depuis le poste de l’invité, vérifier que le nom de la Route HTTPS est joignable et que le navigateur accepte son certificat. Le lien reprend exactement l’origine affichée sur le poste du propriétaire.
2. Côté propriétaire, ouvrir **Partager → Lien visiteur sans compte**, choisir **Lecture seule** ou **Peut contribuer**, puis **Créer un lien visiteur → Copier le lien visiteur**. Le bouton **Copier le lien privé** en haut de la fenêtre donne l’adresse réservée aux personnes qui ont déjà accès. Si les liens visiteurs sont indisponibles, **Partager** l’indique au propriétaire.
3. Sur l’autre poste, ouvrir le lien dans une fenêtre privée vierge. Ouvrir le tableau depuis la page de visite, sans fournir d’adresse e-mail ni créer de compte. En lecture seule, vérifier que les changements du propriétaire apparaissent. En contribution, ajouter un post-it et vérifier qu’il apparaît chez le propriétaire.
4. Côté propriétaire, choisir **Retirer le lien visiteur**. Vérifier la fermeture de la visite en cours et le refus à la réouverture de la même URL.

[Exploitation et retour arrière](../docs/operations/runbook.md#contribution-visiteur-par-lien)

## Rendu opt-in des appels de groupe

Préparer les deux images Linux amd64 dans le registre du projet et relever les digests qui y sont servis. Le rendu utilise le fichier JSON produit par `oc process --local` ci-dessus et ajoute le montage au Deployment MonApp. Il conserve le PVC, le Service et la Route existants.

```bash
node openshift/render-group-calls.mjs \
  --relay-image "$RELAY_IMAGE_DIGEST_REF" \
  --app-secret "$APP_CALL_SECRET_NAME" \
  --relay-secret "$RELAY_CONFIG_SECRET_NAME" \
  --app-uid "$APP_UID" --app-gid "$APP_GID" \
  --relay-uid "$RELAY_UID" --shared-gid "$PROJECT_FS_GROUP" \
  < monapp-resources.json > monapp-group-resources.json
```

- Renseigner deux UID et deux GID distincts, non privilégiés et admis par le projet. Le groupe partagé doit aussi convenir au PVC. Pour un SCC qui impose un espace utilisateur propre au Pod, ajouter `--user-namespace` et vérifier la plage d’identités et les montages remappés du pilote de stockage. [SCC OpenShift](https://docs.redhat.com/en/documentation/openshift_container_platform/4.21/html/authentication_and_authorization/managing-pod-security-policies) · [Espaces utilisateurs des Pods](https://docs.redhat.com/en/documentation/openshift_container_platform/4.21/html/nodes/working-with-pods)
- Fournir deux Secrets distincts dans le projet. Le Secret applicatif contient les clés `api-key` et `api-secret`. Le Secret du relais fournit la clé `livekit.yaml`, dont la valeur est un **objet JSON** lisible par LiveKit. Il utilise les mêmes identifiants dans `keys`, `"port": 7880` et `"bind_addresses": ["127.0.0.1"]`. Les autres sections admises sont `rtc`, `room`, `turn`, `api` et `logging`. La création automatique des salles est désactivée.
- Le premier init crée le sous-répertoire privé `endpoint` en `0750` dans un `emptyDir`. Il vérifie le document du relais et le copie dans un deuxième volume temporaire en mémoire. Le superviseur monte uniquement ce fichier préparé, en lecture seule. Une configuration absente, invalide ou qui demande une autre adresse fait échouer la lecture de la configuration par LiveKit avant toute écoute. MonApp et son init d’attente montent uniquement le Secret applicatif et le socket en lecture seule.
- Le dernier init attend jusqu’à trois secondes un superviseur joignable et un appel de lecture RoomService valide. L’échec de cette attente laisse le CMD habituel démarrer et décider de l’admission. Kubernetes doit pouvoir démarrer le conteneur superviseur pour atteindre cette étape. Si son image est indisponible ou que son propre init échoue, traiter l’événement du Pod. Appliquer la rotation des Secrets par remplacement coordonné du Pod. [Sidecars Kubernetes](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/)

Tester l’admission d’un Pod issu du manifeste dans le **projet de recette**. Le dry-run du Deployment vérifie le Deployment. La validation du Pod vérifie directement les identités et le SCC, avec le compte de service que le Deployment utilise.

```bash
oc -n "$OPENSHIFT_PROJECT" apply --dry-run=server -f monapp-group-resources.json
jq -e '.items[] | select(.kind == "Deployment" and .metadata.name == "monapp")
  | {apiVersion:"v1", kind:"Pod", metadata:{name:"monapp-group-admission", labels:.spec.template.metadata.labels}, spec:.spec.template.spec}' \
  monapp-group-resources.json \
  | oc -n "$OPENSHIFT_PROJECT" create --dry-run=server -f - -o jsonpath='{.metadata.annotations.openshift\.io/scc}{"\n"}'
```

Le Pod associe `media` à `127.0.0.1` pour garder `http://media:7880` privé. Pendant la recette, vérifier l’écoute sur la boucle locale et le refus sur l’adresse du Pod, l’accès au socket `0660`, le démarrage du tableau lorsque le relais est indisponible et le chemin WSS via la Route. Configurer séparément le Service L4 autorisé pour les ports ICE. L’API RoomService reste hors des Services et des Routes. [Recette des appels sur OpenShift](../specs/006-appels-groupe/quickstart.md#5-qualification-openshift-distincte) · [Ports média LiveKit](https://docs.livekit.io/transport/self-hosting/ports-firewall/)

Si le superviseur perd son processus ou que le socket du Pod devient périmé, fermer les admissions et confirmer l’arrêt du relais avant de remplacer le Pod. Le nouveau Pod reçoit un `emptyDir` neuf et conserve le PVC SQLite. Pour revenir au direct, reprendre le modèle avec `MONAPP_BOARD_CALLS=1` et le groupe désactivé après confirmation de l’arrêt. [Retour au direct](../specs/006-appels-groupe/quickstart.md#3-démarrage-depuis-le-cmd-normal)

## Reprise automatique du relais en recette

Le générateur accepte `--relay-recovery` avec une image du superviseur qui prend en charge `MONAPP_RELAY_RECOVERY=1`. Le Secret du relais fournit `livekit.yaml` au format JSON avec `port` à 7880 et une seule adresse `127.0.0.1`. Les identifiants sont générés par le superviseur. Ce mode utilise le Secret du modèle de configuration et ne prend aucun paramètre `--app-secret`.

```bash
node openshift/render-group-calls.mjs \
  --relay-recovery --relay-image "$RELAY_IMAGE_DIGEST_REF" \
  --relay-secret "$RELAY_CONFIG_SECRET_NAME" \
  --app-uid "$APP_UID" --app-gid "$APP_GID" \
  --relay-uid "$RELAY_UID" --shared-gid "$PROJECT_FS_GROUP" \
  < monapp-resources.json > monapp-group-recovery-resources.json
```

Le premier init prépare un sous-répertoire privé `credentials` dans un volume mémoire. Le relais y publie chaque paire d’identifiants atomiquement. MonApp et l’init d’attente montent ce sous-répertoire en lecture seule. Le relais utilise aussi un `/tmp` en mémoire pour ses configurations privées. L’init d’attente peut observer une publication retardée. Il vérifie l’identité exacte du relais et l’accès à RoomService avant de laisser le démarrage se poursuivre. Le tableau démarre à l’expiration de la fenêtre de trois secondes si le relais est absent.

Lorsqu’un enfant LiveKit déjà loué s’arrête, le superviseur le remplace dans le même Pod. Après la perte du superviseur lui-même, le conteneur redémarré reste en attente si son socket privé existe encore ou si le répertoire privé de projection reste occupé. Il conserve les montages et ne lance aucun média. Cette attente permet à Kubernetes de remettre le tableau derrière son Service dès que l’application est prête. L’opérateur confirme l’arrêt de l’ancien relais puis remplace le Pod en conservant le PVC pour retrouver les appels. Sur OpenShift partagé, qualifier les UID/GID et SELinux du SCC cible, la Route TLS, le trafic média sur deux réseaux et la réadmission après la coupure. [Critère SC-005](../specs/006-appels-groupe/spec.md#critères-de-réussite)
