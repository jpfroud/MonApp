# Lot 22 · Commentaires posés sur le tableau, et réactions

**But.** Commenter n’importe où, lire et répondre sur place. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Le lot 08 refait la liste dans le volet ; celui-ci traite ce qui se passe sur le canevas. À lancer après le lot 08, et pas en même temps que le lot 23, qui touche les mêmes menus.

**Référence publique.** [Commentaires](https://support.mural.co/s/article/comment-and-tag-collaborators), 09/06/2026 : clic droit sur le tableau ou sur un objet, ou tuile du panneau Texte à glisser ; lié à un objet, le commentaire le suit ; on le déplace en le tirant. [Notes de 2026](https://www.mural.co/blog/product-release-notes), 03/12 : icône dans la barre de gauche ou touche C, puis un clic n’importe où ; le repère porte l’avatar de l’auteur, le survol montre un aperçu, répondre et résoudre demandent moins de clics. 24/11 : le survol d’une réaction dit qui a réagi.

**État vu**, 1440 px. Aucun outil de commentaire dans la barre de gauche, aucune tuile dans le panneau Texte (Titre, Paragraphe), aucune entrée au clic droit dans le vide. Seul le clic droit sur un objet le permet, et la saisie s’ouvre dans le volet de droite. Un commentaire écrit sans objet choisi existe dans la liste, sans place sur le tableau. Le repère est une bulle avec un nombre et une infobulle du navigateur ; tiré, il ne bouge pas. Dans le volet, Entrée va à la ligne sans rien envoyer, et « Répondre » laisse le clavier au tableau : « Merci » a armé un outil, et le clic suivant a créé un rectangle. Ces deux défauts sont signalés au lot 08 ; les vérifier ici, puisque la saisie sur place reprend le même champ (`src/CommentMentionField.tsx`).

## À livrer

1. **Mode commentaire.** Outil « Commenter » dans la barre de gauche, sous Dessiner. Un clic dans le vide ou sur un objet ouvre une petite saisie à cet endroit, avec @mentions. Entrée envoie, Maj+Entrée passe à la ligne, Échap annule sans rien créer. Après l’envoi, retour à la sélection.
2. **Trois autres entrées.** Tuile « Commentaire » dans le panneau Texte, à cliquer ou à glisser ; « Commenter ici » au clic droit dans le vide ; « Commenter » sur un objet ouvre désormais la saisie à côté de lui.
3. **Touche C.** Appui bref : mode commentaire. Appui maintenu : liaison, comme aujourd’hui.
4. **Place.** Posé sur un objet, il le suit. Posé dans le vide, il garde son point. Tirer le repère le déplace, vers le vide ou vers un autre objet. Objet supprimé : le commentaire reste, à l’endroit où l’objet se trouvait.
5. **Repère.** Avatar de l’auteur, nombre de réponses, même taille à tous les zooms. Survol ou focus : auteur, date, début du texte, nombre de réponses. Clic : le fil s’ouvre sur place, avec répondre, résoudre, modifier, supprimer, précédent et suivant. Résolu, il quitte le tableau et reste dans le volet.
6. **Réactions.** Survol ou focus d’une réaction : noms des personnes, sans ajouter la sienne.
7. Au téléphone, la saisie et le fil s’ouvrent en bas de l’écran.

## Où ranger les données

Aucune colonne nouvelle. `comments.object_id` est un texte sans contrainte : un commentaire libre y écrit `point:x:y`, en unités du tableau.

**Vérifié le 22 décembre 2026** sur une base jetable : avec `point:120.5:-340`, la version `856a63a` et l’actuelle ouvrent le tableau, listent le commentaire et y répondent ; la réponse reprend la même valeur. L’ancienne version l’affiche dans la liste, sans repère.

- `createComment` (`server/store.mjs`, 7 919) accepte `position` au lieu de `objectId`, contrôle les bornes du canevas, et écrit la valeur lui-même : le client n’envoie jamais le texte `point:…`.
- Nouvelle action « déplacer » : le fil entier change de place dans une transaction, avec `comment_version`. Permise à l’auteur et aux éditeurs.
- Suppression d’un objet : la ligne supprimée perd son contenu, donc sa position (`deleteObject`, `server/store.mjs`, 1 030). Dans la même transaction, ses fils passent à `point:x:y:identifiant`. L’annulation recrée l’objet sous le même identifiant (vérifié) : le lien se rétablit alors.
- Réactions : le serveur ne rend aujourd’hui que le nombre et la réaction de la personne (`server/sticky-reactions.mjs`). Ajouter les noms, sauf en mode privé et pour les tableaux anonymes.
- Drapeau `commentPoints` dans `snapshot`. Sans lui, l’outil garde le comportement actuel.
- Canevas : `pinsForCommentThreads` (`src/App.tsx`, 2 525), `CommentPinButton` (`src/Canvas.tsx`, 2 071), `canvasContextActions` (`src/App.tsx`, 14 997), `src/TextPalette.tsx`, touche C (`src/Canvas.tsx`, 7 454). Nouveau composant pour la saisie et le fil, hors de `App.tsx`.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Position dans `object_id` | Colonne ou table nouvelle ; objet invisible sur le canevas | Une colonne bloque la mise à jour continue. Un type d’objet nouveau serait inconnu des onglets ouverts sur l’ancienne version, et se sélectionnerait ou s’exporterait par erreur. |
| C bref commente, C maintenu relie | Commenter seulement ; relier seulement | La note de décembre 2026 donne C au commentaire ; la référence et une note de mai 2025 le donnent à la liaison. Les deux gestes tiennent ensemble. |
| L’auteur et les éditeurs déplacent un commentaire | L’auteur seul | Un éditeur peut déjà résoudre et déplacer l’objet porteur. |
| Un objet supprimé laisse son commentaire | Le masquer, comme aujourd’hui | On ne perd pas une discussion. L’aide ne le précise pas. |
| Commentaires des visiteurs inchangés | Les ouvrir au vide | Table à part, liée à une note. À revoir après le lot 11. |

## Vérifier

- Les quatre entrées, souris, clavier et 390 px. Saisie vide, 4 000 caractères, mention, panne réseau pendant l’envoi : ni perte ni doublon.
- Déplacer un repère vers un objet, puis l’objet, puis supprimer l’objet et annuler. Zone en grille, carte mentale repliée, objet dans une zone masquée.
- Deux personnes : l’une déplace pendant que l’autre répond ou résout.
- Droits, un test par cas : lecteur, commentateur, éditeur, visiteur ; manche privée ; présentation partagée, où les repères restent cachés.
- Refus côté serveur : position hors du canevas, valeur `point:` envoyée par le client dans `objectId`, déplacement du commentaire d’autrui.
- Bascule vers la version précédente et retour. Sauvegarde, restauration, versions, recherche de l’accueil, notifications.
- C bref et C maintenu, clavier français, lecteur d’écran sur le repère. Écrans regardés. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer` pour les noms des réactions.

**Résultat.** À remplir par la sous-session.
