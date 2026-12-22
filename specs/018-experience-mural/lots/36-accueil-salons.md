# Lot 36 · Accueil et salons

**But.** Créer un tableau en un clic, et qu’il ne perde jamais son salon. Lignes « 36 » du [relevé](../../../docs/project/ecarts-mural.md). **Le point 1 corrige une perte : à faire en premier.** Après le lot 15 ; pas en même temps que les lots 18 et 26.

**Zone de l’interface.** Accueil. **Ce qui se voit le plus** : un tableau dupliqué ou restauré quitte son salon, puis « Déplacer » échoue avec une erreur 404.

**Référence publique.** [Créer](https://support.mural.co/s/article/create-a-mural), [dupliquer](https://support.mural.co/s/article/duplicate-a-mural) et [déplacer](https://support.mural.co/s/article/move-a-mural) : une fenêtre demande l’espace et le salon. [Archiver](https://support.mural.co/s/article/archive-or-unarchive-a-mural) : un tableau archivé s’ouvre sans se modifier. [Régler un salon](https://support.mural.co/s/article/change-room-settings), [favoris](https://support.mural.co/s/article/star-a-mural-template-or-room), [recherche](https://support.mural.co/s/article/search-for-murals-rooms-and-templates), [première arrivée](https://support.mural.co/s/article/sign-up-for-a-mural-account), [quitter un espace](https://support.mural.co/s/article/my-workspaces).

1. **Le salon n’est jamais perdu.** Dupliquer demande nom, espace et salon, celui d’origine proposé ; un lien interne mène, dans la copie, au même endroit de la copie. Restaurer remet dans le salon s’il existe et qu’on y a accès, sinon le message dit où. « Déplacer » marche aussi sans salon et pour un tableau personnel, et montre qui gagne ou perd l’accès ; glisser une tuile vers un salon ouvre la même fenêtre.
2. **Créer sans nom** : « Tableau sans titre » si le champ reste vide, remplacé d’un clic sur le titre. L’espace ou le salon choisi dans la colonne est proposé.
3. **Première arrivée** : un seul écran, « Votre espace de travail », nom proposé, « Rejoindre avec un lien » ou « Plus tard » ; puis l’accueil avec « Créer un tableau » bien visible. **Premier salon** : une seule fenêtre, qui crée aussi l’espace s’il manque.
4. **Régler un salon** : le renommer, le quitter, le supprimer s’il est vide, sinon choisir où vont ses tableaux. **Quitter un espace de travail**, avec la liste de ce qu’on perd ; ses tableaux reviennent au propriétaire de l’espace (règle du point 1 du lot 18) ; jamais pour son seul propriétaire.
5. **Recherche par mots**, dans n’importe quel ordre, mots incomplets acceptés, tableaux et salons ; les derniers ouverts d’abord.
6. **Favori** dans le menu du titre. **Au retour**, la page, l’espace et le tri sont conservés ; salons en ordre alphabétique français, les trois derniers ouverts en tête. **Avatar d’une tuile** : il montre la personne, sans ouvrir le tableau.
7. **Tableau archivé** : ouvert en lecture pour son propriétaire, bandeau « Archivé » et « Restaurer ».

**À confirmer par le propriétaire.** Dupliquer le tableau d’un autre quand on peut le modifier, comme Mural : aujourd’hui réservé au propriétaire, la copie resterait après un départ ; le construire éteint. Supprimer un tableau pour toujours. Données nouvelles : dossiers, type et description d’un salon, favori d’un salon, administrateur de salon et invitation au salon par adresse. Dupliquer ou déplacer un salon entier.

**Dans le code.** Cause des deux 404 : `ownedBoardForMove` (`server/store.mjs`, 3 714) refuse tout tableau sans `space_id`. Copie : `duplicateBoard` (7 222) transmet l’organisation, pas le salon. Restauration : `preparePrivateRestore` (`server/organizations.mjs`, 424). Déplacement : `moveBoard` (`server/store.mjs`, 7 124), `planBoardMove` ; un tableau personnel qui entre dans un espace change de règles pour ses liens et ses invités. Écrans : `src/home/CreateDialogs.tsx` (15, 98 et 123), `BoardLibrary` (`src/App.tsx`, 1 099), `boardMenuSections` (15 863). Recherche : `src/home/home-data.ts` (42 et 47). Ordre : `COLLATE NOCASE` (`server/organizations.mjs`, 106) range les accents après Z. `revokeMember` (274) refuse qu’on se retire soi-même. Version longue : `git show c27b175b:specs/018-experience-mural/lots/36-accueil-salons.md`.

**Décisions prises en autonomie.**
- Restaurer rend le salon, pas les personnes invitées une par une. Écarté : tout rendre. Une invitation vieille de 90 jours n’est peut-être plus voulue.
- Garder la fenêtre de création. Écarté : ouvrir aussitôt un tableau vide. Mural demande aussi où le ranger.

**Vérifier.** Dupliquer, archiver, restaurer, déplacer : tableau personnel, d’un salon, sans salon, d’un salon quitté ou supprimé, classé, avec lien visiteur ; après chaque geste, qui voit le tableau, comparé à l’annonce. Tableaux déjà bloqués aujourd’hui : ils se déplacent. Refus testés côté serveur pour chaque rôle et chaque ancien membre. Compte neuf jusqu’au premier post-it, au clavier puis à 390 px. Recherche : accents, apostrophes, 2 000 tableaux. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer` pour les points 1, 4 et 7.

**Résultat.** À remplir par la sous-session.
