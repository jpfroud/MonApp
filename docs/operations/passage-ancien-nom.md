# Passer aux ressources nommées « canevif »

**Vaut à partir de la onzième préversion, pas encore publiée.** Jusqu’à la dixième, les pods, volumes et services s’appellent `monapp`. La onzième les nomme `canevif`. Kubernetes et Docker ne savent pas renommer un volume : `scripts/passage-ancien-nom.sh` le copie, vérifie la copie, puis démarre la nouvelle version.

| Gardé | Changé |
|---|---|
| Comptes, mots de passe, tableaux, versions, liens visiteurs, jetons de connecteur, sauvegardes, clés | Tout le monde se reconnecte une fois |
| Les anciens volumes, jamais modifiés ni effacés par le script | Les réglages `MONAPP_*` deviennent `CANEVIF_*` ; un ancien nom oublié empêche le démarrage et le message donne le nouveau |

Une seule coupure, le temps de la copie. Les mises à jour suivantes n’en ont pas besoin. Une version plus ancienne que la neuvième passe d’abord par la dixième.

## Docker

Avec les fichiers de la onzième et le `.env` aux nouveaux noms, dans le même dossier de projet :

```bash
scripts/passage-ancien-nom.sh docker verifier
scripts/passage-ancien-nom.sh docker passer
```

Ajouter à la fin les options habituelles de `docker compose` (`-p`, `-f`, `--env-file`). `SANS_CONSTRUCTION=1` si l’image est déjà chargée. La base ne se copie pas : seuls deux petits volumes changent de nom.

`docker compose up` lancé sans le passage est refusé et le dit. La base s’arrête alors : lancer `passer`, qui la relance.

Avec le script Windows, rien de tout cela : il fera le passage lui-même.

## Kubernetes et OpenShift

Il faut `bash`, `jq`, `kubectl` ou `oc`, le droit de créer volumes, Jobs et règles réseau dans le projet, et la place d’un second jeu de volumes.

1. Mettre votre surcouche aux nouveaux noms. Le script refuse s’il y reste `monapp` : kustomize ignorerait la ligne sans rien dire.
2. Vérifier. Rien ne change, la durée probable s’affiche :

   ```bash
   KUBECTL=oc scripts/passage-ancien-nom.sh verifier chemin/de/la/surcouche
   ```

3. Prévenir les utilisateurs, puis lancer la même commande avec `passer`.

`CONTEXTE=` choisit le cluster, `ESPACE=` le projet s’il n’est pas dans la surcouche.

Les nouveaux volumes, la nouvelle image et une sauvegarde relue sont prêts **avant** la coupure. Si une copie échoue ou si la nouvelle version ne répond pas (`ATTENTE=300` secondes), l’ancienne reprend seule. Si le poste s’éteint en plein passage ou en plein retour, lancer `revenir` : il repart de l’étape atteinte.

| Le script s’arrête sur | Faire |
|---|---|
| Une règle réseau ou un service de votre projet | Y ajouter le nouveau nom à côté de l’ancien, puis relancer avec `REGLES_VUES=1` |
| Un certificat `monapp-postgres-tls` fourni par votre organisation | Demander `canevif-postgres-tls`, au nom `canevif-postgres.<projet>.svc` |
| Un volume `canevif-…` qui existe déjà | Le regarder ; s’il vient d’un essai défait, l’effacer soi-même |
| Une adresse (Ingress ou Route) qui sert aussi une autre application | Donner à Canevif sa propre adresse |
| `monapp` dans la surcouche, alors qu’il ne reste que l’adresse de votre site ou de votre base | Relancer avec `NOMS_VUS=1` |
| L’image qui copie | En donner une que votre cluster peut charger et qui contient `bash` : `IMAGE_COPIE=…`. Surtout avec une base fournie par l’organisation |
| Le quota | Demander la place des deux jeux de volumes, le temps du passage |

## Revenir

```bash
scripts/passage-ancien-nom.sh docker revenir
ESPACE=mon-projet KUBECTL=oc scripts/passage-ancien-nom.sh revenir
```

Le script compare d’abord les réglages. Si l’un d’eux a changé depuis le passage, par exemple une inscription fermée, il donne son nom et demande un accord écrit.

Avec Docker, c’est la même base : rien n’est perdu. Avec Kubernetes, les données d’aujourd’hui sont rendues à l’ancienne base ; celles du passage restent à côté, sous `canevif_avant_<date>`.

`revenir --donnees-du-passage` reprend les données telles qu’au jour du passage. **Cela rouvre ce qui a été fermé depuis** : membres retirés, liens et jetons révoqués, anciens mots de passe, suspensions. Le script compte ces écarts et demande un accord écrit.

Revenir à la dixième, pas à la neuvième : celle-ci afficherait en texte brut les tableaux et graphiques modifiés depuis.

## Après quelques semaines

Quand un retour n’est plus envisagé, effacer soi-même les anciens objets : Deployment, StatefulSet, CronJob et volumes `monapp*`, puis le Secret `canevif-passage-objets`. Ils contiennent tous les comptes et tous les tableaux du jour du passage.

## Durées mesurées

Cluster jetable d’un nœud, base de 73 à 90 Mo. Une grosse base dure plus longtemps : `verifier` donne une fourchette.

| Installation | Passage | Retour |
|---|---|---|
| Kubernetes, un pod | 24 à 25 s | 10 à 14 s |
| Kubernetes, plusieurs pods | 31 à 43 s | 18 à 23 s |
| Kubernetes, base fournie par l’organisation | 22 s | 14 s |
| Surcouche OpenShift, cluster simulé | 26 à 29 s | 11 à 12 s |
| Docker | 6 à 8 s | 2 s |

Avec une base fournie par l’organisation, seul `canevif-data` se copie. Aucun vrai cluster OpenShift n’a servi à ces essais.
