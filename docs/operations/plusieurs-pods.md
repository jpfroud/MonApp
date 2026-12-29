# Plusieurs pods et mises à jour sans coupure

> **Un seul pod reste la règle.** Plusieurs, c’est un choix de l’exploitation : une autre surcouche, des clés communes, une base plus grande. Les épreuves sont passées sur un Kubernetes jetable, **jamais sur un vrai OpenShift ni avec de vraies personnes** : [ce qui est prouvé, et ce qui ne l’est pas](../../specs/018-experience-mural/lots/44-d8-epreuves.md). Commencer par un essai.

Choisir plusieurs pods pour mettre à jour sans arrêter le service, pour continuer quand un pod tombe, ou au-delà de 750 personnes en même temps. Ne pas les choisir avec les **appels de groupe** : Canevif refuse alors de démarrer.

| | Un pod | Plusieurs pods |
|---|---|---|
| Surcouche | `openshift`, `docker-desktop` ou la base | La même, suivie de `-plusieurs-pods` |
| Mise à jour | `Recreate` : l’ancien s’arrête, puis le nouveau démarre | Un pod de plus, puis un de moins, jamais moins que prévu |
| Nombre de pods | 1 | De 2 à 10, réglé par la charge |
| Volume de l’application | Un, pour la clé des liens visiteurs | Aucun |

## Sur un Kubernetes sans OpenShift

[Installer](../../kubernetes/README.md#un-autre-kubernetes). Les pods passent la norme `restricted` de Kubernetes.

### Ce que l’Ingress doit faire

Aucun réglage ne vaut pour tous les contrôleurs : les donner en annotations de l’Ingress `canevif`, par un patch.

| Besoin | Sinon |
|---|---|
| Garder le `Host` public | Canevif refuse la demande |
| WebSocket, et 310 s d’inactivité au moins sans réponse | Le direct se coupe et reprend sans cesse |
| Corps de demande aussi grand que les fichiers acceptés | Un import ou une image échoue en 413 |
| Retirer `Forwarded` et `X-Real-IP`, **remplacer** `X-Forwarded-For` par l’adresse du client | Canevif ignore ces en-têtes : toute l’organisation compte pour une seule adresse dans les limites d’essais. Ajouter à la suite, sans remplacer, a le même effet |
| À plusieurs pods : un cookie qui garde le navigateur sur son pod | Pendant une mise à jour, une page s’ouvre vide : l’ancien pod ne connaît pas les fichiers de la nouvelle version |

Les adresses du contrôleur se déclarent dans `CANEVIF_TRUSTED_PROXY_IPS`, une par une ; un contrôleur dont les pods changent d’adresse demande d’y revenir. `nginx`, par exemple, ajoute `X-Real-IP` d’office : à retirer dans sa configuration.

La Route d’OpenShift pose ce cookie elle-même. Sans elle, vérifier qu’il est en place **avant** de passer à plusieurs pods : rien ne le contrôle à votre place. Un navigateur qui bloque les cookies tiers n’a pas cette garantie pour un tableau intégré dans une autre page.

## Passer à plusieurs pods

### Préparer une fois

Les clés communes vont dans le Secret `canevif-cles`. `current`, 64 chiffres hexadécimaux, est obligatoire ; le Job d’installation la crée. Une installation qui passe d’un à plusieurs pods y met aussi `visitor-link-key`, la clé de son volume `canevif-data` : sans elle, les liens visiteurs déjà envoyés s’ouvrent toujours, mais leur adresse ne se réaffiche plus. [Détail et changement de clé](postgresql.md#les-clés-communes).

Ce passage demande un arrêt : Canevif à zéro, puis la nouvelle surcouche. PostgreSQL redémarre aussi, avec 250 connexions au lieu de 100.

### Mettre à jour

L’ordre compte, et `oc apply` n’attend pas la fin d’un Job.

```bash
copie=sauvegarde-$(date -u +%Y%m%d-%H%M%S)
# 1. sauvegarder, sous un nom neuf ; 2. la base et son schéma ; 3. les pods, un par un. Un échec arrête tout le reste.
oc create job --from=cronjob/canevif-postgres-sauvegarde "$copie" \
  && oc wait --for=condition=complete --timeout=30m "job/$copie" && oc logs "job/$copie" \
  && oc delete job/canevif-schema job/canevif-cles --ignore-not-found \
  && oc apply -k kubernetes/chez-nous -l 'app.kubernetes.io/name in (canevif-postgres,canevif-schema,canevif-reglages,canevif-cles)' \
  && oc wait --for=condition=complete --timeout=30m job -l app.kubernetes.io/name=canevif-schema \
  && oc apply -k kubernetes/chez-nous \
  && oc rollout status deployment/canevif
```

- **Le schéma se change pendant que l’ancienne version sert, si l’étape ne fait qu’ajouter.** Sinon le Job échoue et rien ne change : il faut arrêter le service pour cette version. [Détail](postgresql.md#changer-le-schéma).
- Le compte propriétaire du schéma n’est lu que par ce Job. Les pods de Canevif ne l’ont plus, et la sauvegarde a le sien, en lecture seule.
- Pièce `version-precedente`, avec l’image `canevif-precedent` sous `images` : chaque pod neuf copie les fichiers d’interface de l’image d’avant. Les pages ouvertes avant la mise à jour finissent de se charger. Une page ouverte depuis deux versions doit se recharger.
- Une page ouverte apprend en 10 à 24 minutes qu’une version est sortie : une ligne discrète, « Recharger » ou « Plus tard ». Elle ne se recharge jamais seule, et prévient si un texte n’est pas enregistré.

**Repasser à un seul pod** : après la surcouche à un pod, retirer ce que l’autre avait posé, sinon l’autoscaler redemande deux pods.

```bash
oc delete hpa/canevif pdb/canevif networkpolicy/canevif-pods networkpolicy/canevif-schema job/canevif-schema --ignore-not-found
```

**Revenir en arrière** : remettre l’ancienne image, avec `canevif-precedent` égal à l’image à quitter, puis appliquer. L’ancienne version ne démarre que si elle tolère les étapes de schéma posées depuis : [revenir à la version précédente](runbook.md#revenir-à-la-version-précédente).

**Après un arrêt à zéro**, l’autoscaler ne réveille rien : `oc scale deployment/canevif --replicas=2`.

### Dimensionnement en service

| Réglage | Valeur | Pourquoi |
|---|---|---|
| Mesure | Processeur, moyenne de 400 millièmes de cœur par pod | Un pod débordé plafonne vers 0,6 cœur, car il attend sa base : un seuil en pourcentage d’un cœur ne se déclencherait jamais |
| Ajouter | 2 pods par minute au plus, après 1 min de charge | Un pod neuf est prêt en moins d’une minute |
| Retirer | 1 pod toutes les 5 min, après 15 min calmes | Un retrait déplace ses tableaux |
| `minReplicas`, `maxReplicas` | 2 et 10 | 11 pods au plus : 16 tiennent ensemble (`CANEVIF_PODS_MAX`), et une mise à jour en fait passer jusqu’à 5 de plus |
| `POSTGRESQL_MAX_CONNECTIONS` | 250 | 16 connexions par pod au pire, 5 pods de passage, 10 gardées pour l’exploitation, dont 3 réservées par PostgreSQL. Chacune prend de la mémoire à la base : la mesurer. Avec une base fournie, vérifier son vrai `max_connections` |

La mémoire ne sert pas de mesure : Node la garde, et aucun pod ne se retirerait. Mesures d’un pod sur PostgreSQL : [Capacité](capacite.md#un-pod-sur-postgresql). **Le seuil est à recaler** sur le cluster et avec l’usage réel : lire `oc get hpa canevif` et la charge au moment où la confirmation dépasse 100 ms, puis viser environ les deux tiers.

Ajouter des pods sert plus de tableaux, pas un tableau plus grand : un tableau vit dans un seul pod.

### Servir plus de 11 pods

Aucune étape de schéma ni aucun arrêt : le schéma en admet 64. **Jamais éprouvé avec de vrais pods au-delà de 8** ; le faire d’abord sur une installation d’essai.

1. Vérifier que PostgreSQL suit : processeur, disque, mémoire. Il est seul à écrire.
2. Porter `POSTGRESQL_MAX_CONNECTIONS` à 16 par pod, pods de passage compris, plus 10. Changer ce réglage redémarre PostgreSQL.
3. Mettre `CANEVIF_PODS_MAX` dans la ConfigMap `canevif`, de 2 à 64, au moins 5 de plus que `maxReplicas`. La même valeur pour tous les pods.
4. Relever `maxReplicas`.

**Revenir à une version sans `CANEVIF_PODS_MAX`** (étape de schéma `0005-places` inconnue d’elle) : ramener d’abord `maxReplicas` à 10 et attendre le départ des pods en trop. Elle n’entre que dans les seize premières places.

Au-delà de la limite, un pod refuse de démarrer et le dit : « 16 pods servent déjà cette base ». Les autres continuent.

### Durées relevées

Sur un Kubernetes jetable d’un seul nœud, avec l’image réelle, pendant que 120 personnes écrivent sur un tableau et qu’un atelier se déroule. Aucune modification confirmée perdue ni doublée.

| Événement | Plus longue attente d’une confirmation |
|---|---|
| Pod ajouté | 0,5 s |
| Pod retiré proprement | 3,2 s |
| Pod tué | 8 s |
| Pod figé | 22 s |
| Pod isolé du réseau | 23 s |
| PostgreSQL redémarré | 11 s |
| Nœud perdu, avec un autre nœud en service | 45 s, sans rien faire |
| Nœud perdu qui portait PostgreSQL | Pas de reprise seule ; 20 à 25 s après le geste ci-dessous |
| Mise à jour avec étape de schéma, puis retour | 3,9 s, puis 3,5 s ; aucune demande refusée |

**Nœud perdu qui portait PostgreSQL** : Kubernetes ne déplace pas la base seul, car il ne sait pas si l’ancienne écrit encore. S’assurer d’abord que ce nœud est éteint, puis `oc delete pod canevif-postgres-0 --force --grace-period=0`. **Jamais sur un nœud seulement injoignable** : deux PostgreSQL ouvriraient les mêmes données. Le volume doit aussi pouvoir suivre sur un autre nœud. Essayé sur trois nœuds, avec un stockage commun : toutes les écritures confirmées étaient là.

**Les 22 à 23 s d’un pod figé ou isolé viennent de la page**, qui attend 20 s de silence avant d’ouvrir une autre liaison ; l’autre pod, lui, reprend le tableau en 5 s environ. Il n’est pas raccourci : PostgreSQL met jusqu’à 11 s à redémarrer, et toutes les pages se reconnecteraient d’un coup au pire moment.

Retirer un droit répond en 0,5 s ; en 5 s si un pod vient de mourir ; jusqu’à 16 s demandé à un pod isolé. Le détail : [épreuves](../../specs/018-experience-mural/lots/44-d8-epreuves.md).

### Ce qui peut encore couper

- **PostgreSQL est seul dans son pod.** Sa mise à jour, un changement de ses réglages ou l’arrêt de son nœud coupent les écritures le temps d’un redémarrage. Une base en haute disponibilité fournie par l’organisation l’évite.
- **Vider un nœud** : un pod Canevif à la fois. Celui de PostgreSQL n’est pas protégé.
- Deux pods se placent sur des nœuds et des zones différents si possible. Sur un seul nœud, ils tombent ensemble.
- Un pod dont le fil principal se bloque perd ses tableaux après 45 s. Si seule sa liaison à la base ne revient pas, il les garde jusqu’à ce que la sonde de vie l’arrête, deux minutes.
- Une demande de plus de 12 s, comme un gros téléchargement ou une réponse d’IA, peut être coupée quand son pod s’arrête.

## Surveiller

| Signal | Alerter quand |
|---|---|
| `kube_cronjob_status_last_successful_time` de `canevif-postgres-sauvegarde` | Plus de 26 h : la sauvegarde a échoué ou n’a pas eu lieu |
| Remplissage des volumes `canevif-postgres` et `canevif-postgres-sauvegarde` | Plus de 80 % |
| `kube_deployment_status_replicas_unavailable` de `canevif` | Plus de 10 min |
| Autoscaler au maximum | Plus de 15 min |
| Job `canevif-schema` en échec | Aussitôt : ne pas appliquer la suite |

Aucune de ces alertes n’est posée ici : elles dépendent de la supervision du cluster.

**Sortir les archives du cluster.** Elles sont en clair dans leur volume, à côté de la base. Tant qu’elles n’en sortent pas, la perte du stockage emporte tout. Le lieu, le rythme et la clé de chiffrement reviennent à l’exploitation. Un pod de passage les lit :

```bash
image=$(oc get statefulset/canevif-postgres -o jsonpath='{.spec.template.spec.containers[0].image}')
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
  volumes: [{ name: sauvegardes, persistentVolumeClaim: { claimName: canevif-postgres-sauvegarde } }]
YAML
oc wait --for=condition=Ready pod/lecture-sauvegardes
archive=$(oc exec lecture-sauvegardes -- bash -c 'ls -1 /sauvegardes | sort | tail -1')
set -o pipefail
oc exec lecture-sauvegardes -- cat "/sauvegardes/$archive" | gpg --encrypt --recipient "$CLE_EXPLOITATION" --output "$archive.gpg"
oc delete pod lecture-sauvegardes
```

Rien n’est écrit en clair sur le poste. Sur un Kubernetes sans OpenShift, ajouter au `securityContext` du pod `runAsUser: 26`, `runAsGroup: 0` et `fsGroup: 26`. Essayer une restauration depuis cette copie avant de s’y fier.
