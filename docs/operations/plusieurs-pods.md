# Plusieurs pods et mises à jour sans coupure

> **Pas encore utilisable.** Les descripteurs sont prêts, Canevif ne l’est pas : à plusieurs sur une base, les pods refusent de démarrer. Il manque les étapes D3 à D6 du [lot 44](../../specs/018-experience-mural/lots/44-d-plusieurs-pods.md). Aujourd’hui, **un seul pod**, et une mise à jour coupe le service le temps d’un redémarrage. Rien ici n’a été essayé sur un vrai OpenShift : [ce qui est prouvé, et ce qui ne l’est pas](../../specs/018-experience-mural/lots/44-d7-openshift.md).

| | Un pod, aujourd’hui | Plusieurs pods, après D6 |
|---|---|---|
| Rendu | `render-template` ou `oc process`, puis `render-postgres` | Le même, puis `render-pods --pas-encore` |
| Mise à jour | `Recreate` : l’ancien s’arrête, puis le nouveau démarre | Un pod de plus, puis un de moins, jamais moins que prévu |
| Nombre de pods | 1 | De 2 à 10, réglé par la charge |
| Volume de l’application | Un, pour la clé des liens visiteurs | Aucun |

## Un seul pod sur un Kubernetes sans OpenShift

À préparer, car OpenShift ne le fait pas à votre place :

| Objet | Contenu |
|---|---|
| Secret `canevif-base` | `owner-password`, `service-password`, `backup-password` : [commandes](postgresql.md#openshift) |
| Secret TLS `monapp-postgres-tls` | Certificat de la base, pour le nom `monapp-postgres.<espace>.svc` |
| ConfigMap `monapp-postgres-ca` | L’autorité qui l’a signé, clé `service-ca.crt` |
| Secret TLS de l’adresse publique | Nommé par `--tls-secret` |

Le renouvellement de ces certificats revient à l’exploitation ; `cert-manager` peut les tenir.

```bash
node openshift/render-template.mjs -p IMAGE_REPOSITORY="$DEPOT" -p IMAGE_SHA256="$EMPREINTE" -p ROUTE_HOST="$NOM" -p STORAGE_CLASS="$CLASSE" \
  | node openshift/render-postgres.mjs --secret-name canevif-base --storage-class "$CLASSE" --data-size 50Gi --memory 4Gi \
  | node openshift/render-kubernetes.mjs --ingress-class nginx --tls-secret canevif-tls > canevif.json
kubectl -n "$ESPACE" apply --dry-run=server --validate=strict -f canevif.json
```

Les pods passent la norme `restricted` de Kubernetes. **Les règles réseau ne valent que si le réseau du cluster les applique** : le vérifier.

### Ce que l’Ingress doit faire

Aucun réglage ne vaut pour tous les contrôleurs : les donner par `--annotation nom=valeur`, autant de fois qu’il faut.

| Besoin | Sinon |
|---|---|
| Garder le `Host` public | Canevif refuse la demande |
| WebSocket, et 310 s d’inactivité au moins sans réponse | Le direct se coupe et reprend sans cesse |
| Corps de demande aussi grand que les fichiers acceptés | Un import ou une image échoue en 413 |
| Retirer `Forwarded` et `X-Real-IP`, **remplacer** `X-Forwarded-For` par l’adresse du client | Canevif ignore ces en-têtes : toute l’organisation compte pour une seule adresse dans les limites d’essais. Ajouter à la suite, sans remplacer, a le même effet |
| À plusieurs pods : un cookie qui garde le navigateur sur son pod | Pendant une mise à jour, une page s’ouvre vide : l’ancien pod ne connaît pas les fichiers de la nouvelle version |

Les adresses du contrôleur se déclarent dans `MONAPP_TRUSTED_PROXY_IPS`, une par une ; un contrôleur dont les pods changent d’adresse demande d’y revenir. `nginx`, par exemple, ajoute `X-Real-IP` d’office : à retirer dans sa configuration.

`render-kubernetes` refuse plusieurs pods sans `--affinite-reglee`, qui atteste que le cookie est en place. La Route d’OpenShift le pose elle-même. Un navigateur qui bloque les cookies tiers n’a pas cette garantie pour un tableau intégré dans une autre page.

## Plusieurs pods, quand D6 sera livrée

### Préparer une fois

Les clés communes vont dans un Secret : [les clés communes](postgresql.md). `current` est obligatoire. **Une installation qui passe d’un à plusieurs pods doit aussi y mettre `visitor-link-key`**, la clé de son volume `monapp-data` : sans elle, les liens visiteurs déjà envoyés cessent de s’ouvrir. Garder ce volume jusqu’à ce qu’un ancien lien ait été vérifié.

Ce passage demande un arrêt : Canevif à zéro, puis le nouveau rendu. PostgreSQL redémarre aussi, avec 250 connexions au lieu de 100.

### Mettre à jour

L’ordre compte, et `oc apply` n’attend pas la fin d’un Job.

```bash
rendre() { node openshift/render-pods.mjs --pas-encore --keys-secret canevif-cles --previous-image "$IMAGE_EN_SERVICE" --part "$1" < monapp-postgres-resources.json; }

oc create job --from=cronjob/monapp-postgres-sauvegarde sauvegarde-avant-mise-a-jour       # 1. sauvegarder
oc wait --for=condition=complete --timeout=30m job/sauvegarde-avant-mise-a-jour
rendre schema | oc apply -f -                                                              # 2. la base et son schéma
oc wait --for=condition=complete --timeout=30m job -l app.kubernetes.io/name=monapp-schema
rendre service | oc apply -f -                                                             # 3. les pods, un par un
oc rollout status deployment/monapp
```

- **Le schéma se change pendant que l’ancienne version sert : pas encore possible.** `manage.mjs migrate` refuse tant qu’un Canevif sert la base. Une version sans étape de schéma n’est pas concernée : le Job constate et finit.
- Le compte propriétaire du schéma n’est lu que par ce Job. Les pods de Canevif ne l’ont plus, et la sauvegarde a le sien, en lecture seule.
- `--previous-image` : chaque pod neuf copie les fichiers d’interface de l’image d’avant. Les pages ouvertes avant la mise à jour finissent de se charger. Une page ouverte depuis deux versions doit se recharger.
- Une page ouverte apprend en 10 à 24 minutes qu’une version est sortie : une ligne discrète, « Recharger » ou « Plus tard ». Elle ne se recharge jamais seule, et prévient si un texte n’est pas enregistré.

**Revenir en arrière** : rendre l’ancienne image, avec `--previous-image` égal à l’image à quitter, puis appliquer la partie `service`. L’ancienne version ne démarre que si elle tolère les étapes de schéma posées depuis : [revenir à la version précédente](runbook.md#revenir-à-la-version-précédente).

**Après un arrêt à zéro**, l’autoscaler ne réveille rien : `oc scale deployment/monapp --replicas=2`.

### Dimensionnement en service

| Réglage | Valeur | Pourquoi |
|---|---|---|
| Mesure | Processeur, moyenne de 400 millièmes de cœur par pod | Un pod débordé plafonne vers 0,6 cœur, car il attend sa base : un seuil en pourcentage d’un cœur ne se déclencherait jamais |
| Ajouter | 2 pods par minute au plus, après 1 min de charge | Un pod neuf est prêt en moins d’une minute |
| Retirer | 1 pod toutes les 5 min, après 15 min calmes | Un retrait déplace ses tableaux |
| `--min`, `--max` | 2 et 10 | 11 pods au plus : le bail en admet 16 ensemble, et une mise à jour en fait passer jusqu’à 5 de plus |
| `--connections` | 250 | 16 connexions par pod au pire, 5 pods de passage, 10 gardées pour l’exploitation, dont 3 réservées par PostgreSQL. Chacune prend de la mémoire à la base : la mesurer. Avec une base fournie, vérifier son vrai `max_connections` |

La mémoire ne sert pas de mesure : Node la garde, et aucun pod ne se retirerait. Mesures d’un pod sur PostgreSQL : [Capacité](capacite.md#un-pod-sur-postgresql). **Le seuil est à recaler** sur le cluster et avec l’usage réel : lire `oc get hpa monapp` et la charge au moment où la confirmation dépasse 100 ms, puis viser environ les deux tiers.

Ajouter des pods sert plus de tableaux, pas un tableau plus grand : un tableau vit dans un seul pod.

### Ce qui peut encore couper

- **PostgreSQL est seul dans son pod.** Sa mise à jour, un changement de ses réglages ou l’arrêt de son nœud coupent les écritures le temps d’un redémarrage. Une base en haute disponibilité fournie par l’organisation l’évite.
- **Vider un nœud** : un pod Canevif à la fois. Celui de PostgreSQL n’est pas protégé.
- Deux pods se placent sur des nœuds et des zones différents si possible. Sur un seul nœud, ils tombent ensemble.
- Un pod dont le fil principal se bloque garde ses tableaux jusqu’à ce que la sonde de vie l’arrête, deux minutes.
- Une demande de plus de 12 s, comme un gros téléchargement ou une réponse d’IA, peut être coupée quand son pod s’arrête.
- Les appels de groupe : refusés à plusieurs pods jusqu’à D6.

## Surveiller

| Signal | Alerter quand |
|---|---|
| `kube_cronjob_status_last_successful_time` de `monapp-postgres-sauvegarde` | Plus de 26 h : la sauvegarde a échoué ou n’a pas eu lieu |
| Remplissage des volumes `monapp-postgres` et `monapp-postgres-sauvegarde` | Plus de 80 % |
| `kube_deployment_status_replicas_unavailable` de `monapp` | Plus de 10 min |
| Autoscaler au maximum | Plus de 15 min |
| Job `monapp-schema-…` en échec | Aussitôt : ne pas appliquer la suite |

Aucune de ces alertes n’est posée par le rendu : elles dépendent de la supervision du cluster.

**Sortir les archives du cluster.** Elles sont en clair dans leur volume, à côté de la base. Tant qu’elles n’en sortent pas, la perte du stockage emporte tout. Le lieu, le rythme et la clé de chiffrement reviennent à l’exploitation. Un pod de passage les lit :

```bash
image=$(oc get statefulset/monapp-postgres -o jsonpath='{.spec.template.spec.containers[0].image}')
oc apply -f - <<YAML
apiVersion: v1
kind: Pod
metadata: { name: lecture-sauvegardes }
spec:
  automountServiceAccountToken: false
  restartPolicy: Never
  activeDeadlineSeconds: 3600
  securityContext: { runAsNonRoot: true, seccompProfile: { type: RuntimeDefault } }
  containers:
    - name: lecture
      image: $image
      command: [sleep, '3600']
      securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
      volumeMounts: [{ name: sauvegardes, mountPath: /sauvegardes, readOnly: true }]
  volumes: [{ name: sauvegardes, persistentVolumeClaim: { claimName: monapp-postgres-sauvegarde } }]
YAML
oc wait --for=condition=Ready pod/lecture-sauvegardes
archive=$(oc exec lecture-sauvegardes -- bash -c 'ls -1 /sauvegardes | sort | tail -1')
set -o pipefail
oc exec lecture-sauvegardes -- cat "/sauvegardes/$archive" | gpg --encrypt --recipient "$CLE_EXPLOITATION" --output "$archive.gpg"
oc delete pod lecture-sauvegardes
```

Rien n’est écrit en clair sur le poste. Sur un Kubernetes sans OpenShift, ajouter au `securityContext` du pod `runAsUser: 26`, `runAsGroup: 0` et `fsGroup: 26`. Essayer une restauration depuis cette copie avant de s’y fier.
