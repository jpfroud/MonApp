# Lot 78 · Kubernetes, OpenShift et Docker Desktop, une seule source

**But.** Essayer Canevif sur le Kubernetes de Docker Desktop, sous Windows, avec les mêmes fichiers que pour OpenShift. Demande du propriétaire, le 25 décembre 2026 : « Ne pas dupliquer. Garder les fichiers communs et ajouter les overlays OpenShift s’il y a des spécificités. » Tâche T93. Guide : [`kubernetes/`](../../../kubernetes/README.md).

## Fichier actuel → devient

| Avant, dans `openshift/` | Devient, dans `kubernetes/` |
|---|---|
| `monapp-template.json` | `base/canevif.yaml` et `canevif.env` pour le commun ; `overlays/openshift/route.yaml` pour la Route |
| `render-template.mjs` | Rien : `images`, `configMapGenerator` et `components/adresse` remplacent ses paramètres |
| `render-postgres.mjs` | `base/postgres.yaml`, `base/sauvegarde.yaml` ; `--host` devient `components/base-fournie`, `--without-backup` devient `components/sans-sauvegarde` |
| `render-kubernetes.mjs` | Rien : la base est déjà un Kubernetes ordinaire. L’Ingress est `components/ingress` |
| `render-ai.mjs` | `components/ia`, `ia-autorite`, `ia-modeles`, `sortie-fermee` |
| `render-oidc.mjs` | `components/sso` |
| `render-group-calls.mjs` | `components/appels`, `appels-reprise` |
| `group-call-init.mjs` | Déplacé dans `components/appels/`, monté tel quel au lieu d’être recopié dans le manifeste |
| `render-pods.mjs` | `components/plusieurs-pods`, `version-precedente` |
| `rendering.mjs` | Rien |
| `postgres/*` | Déplacé dans `base/postgres/`. Compose lit les mêmes fichiers |
| `README.md` | `kubernetes/README.md` |
| `apercu-local.md` | Retiré : lié à une image d’avant PostgreSQL, ses commandes ne marchaient plus. L’historique le garde |

Aucun rendu en Node ne reste. Nouveau : `base/cles.yaml`, `overlays/docker-desktop`, `exemple/`, `scripts/windows/canevif-kubernetes.ps1`.

## Ce qui change pour l’exploitation

- **Un rendu ne refuse plus un réglage faux.** Les scripts contrôlaient adresses et combinaisons ; Kustomize non. C’est Canevif qui refuse au démarrage, et dit pourquoi. L’ancien pod est alors déjà arrêté.
- **Les mots de passe se fabriquent dans le cluster**, partout. Un Secret déjà là n’est jamais remplacé.
- Changer un réglage redémarre Canevif sans autre geste.
- Les identités des appels de groupe sont écrites, à changer par un patch, au lieu d’être demandées.

Un essai compare huit modes avec les anciens rendus, gelés dans `tests/kubernetes/avant/`. Chaque différence a sa raison, écrite dans [`comparaison.test.mjs`](../../../tests/kubernetes/comparaison.test.mjs) ; une différence sans raison fait échouer la CI. À retirer quand plus aucune installation ne vient de la huitième.

## Docker Desktop

| Question | Réponse |
|---|---|
| Image sans registre, kubeadm | Le cluster partage les images de Docker |
| Image sans registre, kind | Chaque nœud a les siennes. La documentation ne dit pas qu’une image locale y soit visible : le script essaie, puis la copie dans les nœuds |
| Port | Service `LoadBalancer` sur 8443. La documentation ne le promet pas dans les deux modes : le script vérifie que Canevif répond, sinon donne la commande `kubectl port-forward` |
| Règles réseau | Pas établi que Docker Desktop les applique |
| metrics-server | Absent d’origine ; à poser pour les essais à plusieurs pods |

Sources : [Kubernetes dans Docker Desktop](https://docs.docker.com/desktop/use-desktop/kubernetes/), [stockage des images](https://docs.docker.com/desktop/features/containerd/), [images et kind, forum](https://forums.docker.com/t/docker-desktop-kubernetes-provisioned-by-kind-doest-share-the-same-registry-cache-as-docker-engine/147992), [fournisseur de LoadBalancer](https://github.com/docker/desktop-cloud-provider).

## Décisions prises en autonomie

- **Script à part**, pas une option de `canevif.ps1` : celui-ci garde des données et un retour qui n’ont rien de commun avec un cluster.
- **Un port pris arrête le script** avant tout changement, et il propose le suivant. Les deux installations peuvent tourner ensemble.
- **`-Retour` garde les données d’aujourd’hui**, comme `canevif.ps1` entre deux versions sur PostgreSQL.
- **Base seule sans liens visiteurs** : ils demandent une adresse publique. Les surcouches qui en ont une les ouvrent.
- **Le type Route est copié dans les essais**, pour ne rien télécharger en CI.

## Contrôles joués

Le 25 décembre 2026, sous Linux, sur un Kubernetes jetable à un nœud (k3s 1.31), espace en règle `restricted` :

- **Base seule** : installation, changement de réglage, sauvegarde.
- **Docker Desktop**, par le vrai script dans PowerShell 7 : refus d’un autre contexte et d’une autre adresse ; installation avec image absente du nœud ; reprise d’une installation ratée ; administration générale ; mise à jour ; retour ; version qui ne démarre pas, l’ancienne remise seule ; port pris ; désinstallation puis réinstallation ; script tué en pleine installation. Le compte créé au début entre encore à la fin.
- **Reprise** : une installation au rendu d’avant, sans compte de sauvegarde, mise à jour en suivant le guide, puis ramenée à l’ancien manifeste. Même compte, mêmes mots de passe, sauvegarde faite. Sans la classe de stockage d’origine, l’API refuse. Essayé avec l’Ingress, pas avec la Route.
- **ZIP de préversion** fabriqué, et les blocs OpenShift du guide joués dessus avec un `oc` imité.
- **Validation par l’API**, champs stricts : base, exemple, quatre surcouches, cinq assemblages d’options.
- Image du relais d’appels reconstruite.

**Pas essayé** : Windows, Windows PowerShell 5.1, Docker Desktop dans aucun de ses deux modes, un vrai OpenShift. Le port et la copie dans les nœuds ont été imités. Appels de groupe et plusieurs pods : validés, jamais lancés sous cette forme.
