Neuvième préversion, la première sur PostgreSQL. **Elle n’est pas prête pour la production.** À essayer avec des données d’essai, dans Chrome, Edge ou Firefox : sur un PC Windows, ou dans un projet OpenShift neuf.

> **Elle part d’une base vide.** Les comptes et les tableaux d’une version d’avant n’y seront pas. Ils restent entiers dans l’ancienne installation, que l’on rouvre à tout moment. Pour emporter un tableau : l’exporter avant, l’importer ensuite.

**[Guide : installer, essayer dans l’ordre, revenir en arrière](https://github.com/jpfroud/MonApp/releases/download/recette-canevif-aa058e7/GUIDE-ESSAI-BASCULE.md)**

**[Parcours de recette, à suivre pas à pas](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/quality/recette-proprietaire.md)**

## Nouveau depuis `52b40a9`

- **Créer la suite au clavier** : `Alt` + `Maj` + une flèche pose le même objet, vide, à côté et relié.
- **Un atelier survit à une coupure** : présentation, vue guidée et sous-groupes reprennent. L’animateur a 30 secondes pour revenir et garder la main.
- **La page se rétablit seule** quand le serveur ne répond plus, et renvoie ce qui attendait, sans doublon.
- **Une nouvelle version s’annonce** en bas de l’écran. La page ne se recharge jamais seule.
- **Saisie** : plus de mots mélangés dans un tableau tout juste créé, plus de lettre perdue après une annulation.
- **Connexion d’entreprise** : prouver de nouveau son identité n’arrête plus une présentation.
- **Plusieurs pods, au choix** : mise à jour sans coupure, et service qui continue quand un pod tombe. Un seul pod reste la règle.

## Installer

Télécharger `canevif-essai-aa058e7.zip`, puis suivre le guide, qui a aussi des règles pour un agent qui installe.

| Où | Comment |
|---|---|
| Windows avec Docker, **à essayer d’abord** | `powershell -ExecutionPolicy Bypass -File .\canevif.ps1` |
| Windows avec le Kubernetes de Docker Desktop | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Port 8444` |
| La même chose à deux pods, avec démonstration | `-PlusieursPods`, puis `-PlusieursPods -Demonstration` |
| OpenShift | Un projet neuf et une autre adresse, avec `oc apply -k` |

Il faut Internet la première fois : PostgreSQL se télécharge, environ 600 Mo. **Ne jamais supprimer les volumes Docker `canevif-donnees` et `canevif-app_…`.**

**Revenir à `52b40a9`** : `canevif.ps1 -Retour` sous Windows, ou l’ancienne adresse sur OpenShift. Vos anciennes données y sont comme vous les aviez laissées ; ce que vous avez fait ici attend votre retour.

## À savoir avant un atelier

- **Le texte de chacun se voit pendant qu’il l’écrit**, avec son nom, sauf en mode privé.
- **Les liens visiteurs sont permis par défaut.** Rien ne s’ouvre avant qu’un propriétaire crée un lien ; le guide dit comment les refuser.
- **Avec une IA branchée, des textes du tableau partent vers elle** quand un membre le demande. Le dire à tous.
- **Un document déposé est lisible par tous les membres du tableau.** Canevif ne cherche pas les virus.
- **À un seul pod, une mise à jour coupe le service** jusqu’à une demi-minute. Les pages reprennent seules.
- **Les appels de groupe** ne marchent pas avec plusieurs pods.

Le guide donne les défauts connus et ce qui n’est pas encore comme Mural.

## Vérifications

- **Parcours automatiques** : 2 856 réussis avec Chromium, 2 819 avec Firefox, 2 821 avec WebKit, aucun échec. La [passe complète du commit](https://github.com/jpfroud/MonApp/actions/runs/51772311495) est verte.
- **Essais du serveur**, sur un vrai PostgreSQL : 3 773 réussis. Cinq écarts attendus : des essais de l’ancienne base.
- **Windows avec Docker** : installation, passage depuis `52b40a9`, retour et reprise, puis une panne et une coupure à chaque étape. Essayé dans PowerShell sous Linux, **pas sous Windows**.
- **Windows avec Kubernetes** : de la même façon, sur un Kubernetes jetable. À deux pods, aucune demande refusée pendant une mise à jour.
- **Plusieurs pods** : 120 personnes qui écrivent, un pod tué, figé ou coupé de sa base : aucune écriture perdue ni doublée.
- **Trois navigateurs** : une personne en français et l’autre en anglais sur le même tableau, sur grand écran et en largeur de téléphone.
- **Sécurité de l’image** : aucune alerte critique, une haute (CVE-2026-146838) sans correctif, acceptée par le propriétaire du projet pour la recette jusqu’au 21 janvier 2027. L’image de PostgreSQL, elle, n’a pas pu être analysée.
- **IA** : essayée avec une IA imitée, pas avec un vrai modèle.
- **Pas essayé** : un vrai Windows, Docker Desktop, un vrai OpenShift, plusieurs machines dans un cluster, un vrai Safari, un vrai téléphone, un vrai fournisseur d’identité.

Commit aa058e7f4279cfed8b784bb8bca80509c0d3cdf3
