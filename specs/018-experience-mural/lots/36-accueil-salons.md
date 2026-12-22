# Lot 36 · Accueil et salons

**But.** Créer un tableau en un clic, et qu’il ne perde jamais son salon. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. **Le point 1 corrige une perte : à faire en premier.**

**Zone.** `src/home/`, `src/ArchiveLibrary.tsx`, `server/organizations.mjs`, `duplicateBoard`, `moveBoard` et `restoreArchivedBoard` dans `server/store.mjs`. En parallèle de tous les lots du tableau. Pas en même temps que 15 et 18, qui touchent les organisations.

**Référence publique.** [Créer](https://support.mural.co/s/article/create-a-mural) : le nom peut attendre. [Dupliquer](https://support.mural.co/s/article/duplicate-a-mural) et [déplacer](https://support.mural.co/s/article/move-a-mural) : une fenêtre demande l’espace et le salon. [Archiver](https://support.mural.co/s/article/archive-or-unarchive-a-mural) : un tableau archivé s’ouvre sans se modifier. [Salons](https://support.mural.co/s/article/change-room-settings) : renommer, supprimer. [Première arrivée](https://support.mural.co/s/article/sign-up-for-a-mural-account). [Recherche](https://support.mural.co/s/article/search-for-murals-rooms-and-templates). [Favoris](https://support.mural.co/s/article/star-a-mural-template-or-room).

**État vu**, 1440 px.

- Tableau d’un salon dupliqué : la copie n’est dans aucun salon, et « Déplacer » répond « Le tableau n’est plus accessible… ». Même blocage après avoir restauré un tableau archivé.
- Tableau personnel : aucun moyen de le mettre dans un salon, alors que c’est l’emplacement proposé d’office.
- Créer un tableau : le nom est obligatoire.
- Compte neuf, « Nouveau salon » : la fenêtre « Créer une organisation » s’ouvre ; il faut ensuite tout recommencer pour le salon.
- « atelier lancement » ne trouve pas « Atelier de lancement ».

## À livrer

1. **Le salon n’est jamais perdu.**
   - Dupliquer ouvre une fenêtre : nom, espace, salon. Le salon d’origine est proposé si on peut y créer. Un lien vers un endroit du tableau mène, dans la copie, au même endroit de la copie.
   - Restaurer remet le tableau dans son salon s’il existe encore et qu’on y a toujours accès ; sinon, le message dit où il va. Les personnes invitées une par une restent retirées, comme annoncé aujourd’hui.
   - « Déplacer » marche aussi pour un tableau d’espace sans salon, et pour un tableau personnel. La fenêtre montre qui gagne et qui perd l’accès, comme entre deux salons.
2. **Créer sans nom.** Champ facultatif ; « Tableau sans titre » sinon. Dans le tableau, un clic sur ce titre le remplace.
3. **Première arrivée** : un seul écran, « Votre espace de travail », avec un nom proposé, « Rejoindre avec un lien » et « Plus tard ». Puis l’accueil, avec « Créer un tableau » bien visible. « Tous les espaces » ne s’affiche que s’il y en a plusieurs.
4. **Premier salon** : une seule fenêtre. Sans espace de travail, elle demande aussi son nom et crée les deux.
5. **Régler un salon** : le renommer ; le quitter ; le supprimer s’il est vide, sinon choisir où vont ses tableaux.
6. **Recherche par mots**, dans n’importe quel ordre, mots incomplets acceptés, pour les tableaux et les salons. Les tableaux ouverts récemment viennent en premier.
7. **Favori** dans le menu du titre du tableau.
8. **Dupliquer le tableau d’un autre** quand on peut le modifier : la copie appartient à qui la fait, dans un lieu où il peut créer. Refusé si la classification réserve la copie au propriétaire.
9. **Tableau archivé** : s’ouvre en lecture pour son propriétaire, bandeau « Archivé » et « Restaurer ». La liste dit de quel salon il vient.
10. **Au retour**, la page, l’espace et le tri choisis sont conservés. Salons en ordre alphabétique français, les trois derniers ouverts en tête.

## Où dans le code

- Cause commune des deux 404 : `ownedBoardForMove` (`server/store.mjs`, 3 714) refuse tout tableau sans `space_id`. Un seul correctif débloque les deux.
- Copie : `duplicateBoard` (7 222) transmet l’organisation, pas le salon ; `case 'duplicate'` (`server/index.mjs`, 2 201) ; appels en `src/App.tsx` (1 293 et 12 261).
- Restauration : `preparePrivateRestore` (`server/organizations.mjs`, 424) détache le salon.
- Déplacement : `moveBoard` (`server/store.mjs`, 7 124), `planBoardMove` (`server/organizations.mjs`). Un tableau personnel qui entre dans un espace change de règles : liens visiteurs, invitations et invités extérieurs à revoir.
- Écrans : `CreateBoardDialog`, `CreateRoomDialog`, `CreateOrganizationDialog` (`src/home/CreateDialogs.tsx`, 15, 98 et 123), `BoardLibrary` (`src/App.tsx`, 1 099), `boardMenuSections` (15 863).
- Recherche : `matchesBoard` et `filterRooms` (`src/home/home-data.ts`, 42 et 47). Ordre : `COLLATE NOCASE` (`server/organizations.mjs`, 106) range les accents après Z ; trier dans le navigateur.
- Salon : seule la création existe (`createSpace`, 330) ; `revokeMember` (274) refuse qu’on se retire soi-même.

Aucune table nouvelle.

## En attente d’accord

- **Dossiers**, trois niveaux dans un salon : table nouvelle.
- **Type de salon** (ouvert, privé) et **description** : colonnes nouvelles.
- **Supprimer un tableau pour toujours** : irréversible, à accorder avec la rétention (`server/board-retention.mjs`).

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Restaurer rend le salon, pas les personnes invitées une par une | Tout rendre ; ne rien rendre | Le salon garde ses propres droits, à jour. Une invitation personnelle vieille de 90 jours n’est peut-être plus voulue. |
| Garder la fenêtre de création | Ouvrir aussitôt un tableau vide | Mural demande aussi où le ranger. Entrée suffit pour valider. |
| Un salon plein ne se supprime pas d’un coup | Archiver tous ses tableaux | Trop de contenu en un geste. |

## Vérifier

- Dupliquer, archiver, restaurer, déplacer : tableau personnel, d’un salon, d’un espace sans salon, d’un salon quitté, d’un salon supprimé, classé, avec lien visiteur actif, avec pièces jointes. Après chaque geste, qui voit le tableau ? Comparer à l’annonce de la fenêtre.
- Rôles : propriétaire, éditeur, lecteur, membre du salon, ancien membre. Refus testés côté serveur.
- Tableaux déjà bloqués aujourd’hui, sans salon : ils se déplacent.
- Compte neuf jusqu’au premier post-it, chronométré, au clavier seul puis à 390 px.
- Recherche : accents, majuscules, apostrophes, chiffres, 2 000 tableaux.
- Écrans regardés. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer` pour les points 1, 5, 8 et 9.

**Résultat.** À remplir par la sous-session.
