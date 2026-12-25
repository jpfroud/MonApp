Dixième préversion. **Elle n’est pas prête pour la production.** À essayer avec des données d’essai, dans Chrome, Edge ou Firefox : sur un PC Windows, ou sur OpenShift.

> **Depuis `aa058e7`, tout est gardé** : comptes, tableaux, réglages. Depuis `52b40a9` ou une version plus ancienne, elle part d’une base vide ; vos anciennes données restent entières dans l’ancienne installation.

**[Guide : mettre à jour, installer, essayer dans l’ordre, revenir en arrière](https://github.com/jpfroud/MonApp/releases/download/recette-canevif-4b48470/GUIDE-ESSAI-BASCULE.md)**

**[Parcours de recette, à suivre pas à pas](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/quality/recette-proprietaire.md)**

## Nouveau depuis `aa058e7`

- **Vote refait** : moins de clics, une page de résultats qui s’ouvre chez tous, et les voix qui restent sur les objets une fois cette page fermée.
- **Le texte d’un post-it suit sa taille** : tirer un coin agrandit le post-it et sa lettre ensemble.
- **Étirer plusieurs formes** librement, par les coins ou les côtés ; les flèches restent attachées.
- **`Ctrl+V` colle sous la souris**, et propose d’abord des post-it pour des lignes copiées.
- **Une flèche pressée juste après un déverrouillage** déplace toujours les objets choisis, au lieu de faire parfois défiler la vue.
- **Fenêtres** : une seule barre de défilement, titres et recherche toujours visibles.
- **Atelier** : `Tab` enchaîne les post-it privés, les groupes s’annoncent sur le tableau, le pointeur laser des autres est plus fluide.

## Mettre à jour depuis `aa058e7`

Décompresser `canevif-essai-4b48470.zip`, ouvrir PowerShell dans son dossier, puis lancer **la même option qu’à l’installation** :

| Installé avec | Commande |
|---|---|
| `-PlusieursPods` | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -PlusieursPods` |
| Kubernetes, un pod | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1` |
| Docker | `powershell -ExecutionPolicy Bypass -File .\canevif.ps1` |
| OpenShift | Le guide, dans le même projet et à la même adresse |

À plusieurs pods, le service continue pendant la mise à jour. Sinon, il s’arrête jusqu’à une demi-minute, puis les pages reprennent seules. **Pour revenir : la même commande avec `-Retour`**, vos données d’aujourd’hui sont gardées.

**Ne jamais supprimer les volumes Docker `canevif-donnees` et `canevif-app_…`, ni l’espace Kubernetes `canevif` ou `canevif-pods`.**

## À savoir avant un atelier

- **Le texte de chacun se voit pendant qu’il l’écrit**, avec son nom, sauf en mode privé.
- **Un vote ne montre que des totaux**, mais à un ou deux votants le résultat peut révéler un choix.
- **Les liens visiteurs sont permis par défaut.** Rien ne s’ouvre avant qu’un propriétaire crée un lien ; le guide dit comment les refuser.
- **Avec une IA branchée, des textes du tableau partent vers elle** quand un membre le demande. Le dire à tous.
- **Un document déposé est lisible par tous les membres du tableau.** Canevif ne cherche pas les virus.
- **Les appels de groupe** ne marchent pas avec plusieurs pods.

Le guide donne les défauts connus et ce qui n’est pas encore comme Mural.

## Vérifications

- **Parcours automatiques** : 2 895 réussis avec Chromium, 2 857 avec Firefox, 2 859 avec WebKit, aucun échec. La [passe complète du commit](https://github.com/jpfroud/MonApp/actions/runs/51836627732) est verte.
- **Essais du serveur**, sur un vrai PostgreSQL : 3 803 réussis. Cinq écarts attendus : des essais de l’ancienne base.
- **Mise à jour depuis `aa058e7`**, avec son vrai ZIP, puis retour : données gardées avec Docker, Kubernetes à un pod et à plusieurs. À plusieurs pods, aucune demande refusée. Essayé dans PowerShell sous Linux, **pas sous Windows**.
- **Plusieurs pods** : 120 personnes qui écrivent, un pod tué, figé ou coupé de sa base : aucune écriture perdue ni doublée.
- **Trois navigateurs** : une personne en français et l’autre en anglais sur le même tableau, sur grand écran et en largeur de téléphone.
- **Sécurité de l’image** : aucune alerte critique, une haute (CVE-2026-146838) sans correctif, acceptée par le propriétaire du projet pour la recette jusqu’au 21 janvier 2027. L’image de PostgreSQL, elle, n’a pas pu être analysée.
- **IA** : essayée avec une IA imitée, pas avec un vrai modèle.
- **Pas essayé** : un vrai Windows, Docker Desktop, un vrai OpenShift, plusieurs machines dans un cluster, un vrai Safari, un vrai téléphone, un vrai fournisseur d’identité.

Commit 4b484701b4cbe90c3ad21b6cbffab5af77181380
