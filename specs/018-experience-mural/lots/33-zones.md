# Lot 33 · Zones et grilles

**But.** Lever les refus et les surprises qui restent dans les zones. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Le point 3 passe **avant le lot 29**, qui s’appuie sur lui.

**Zone.** `src/grid-area.ts`, `src/area-layout.ts`, `src/board-shell/AreaRemovalDialog.tsx`, `server/grid-area-*.mjs`, `server/area-layout-command.mjs`, `removeSelected` et `duplicateSelection` dans `src/App.tsx`. En parallèle de tous les lots sauf 24, qui touche la suppression.

**Référence publique.** [Modifier une zone](https://support.mural.co/s/article/Customize-an-area). [Zone libre ou en grille](https://support.mural.co/s/article/change-an-area-s-layout) : la grille s’étend et se resserre quand on ajoute ou retire un post-it ; on passe de l’une à l’autre à tout moment. [Supprimer](https://support.mural.co/s/article/delete-an-area) : la zone seule, ou la zone et son contenu, au menu comme avec la touche Suppr. [Ajouter à une zone](https://support.mural.co/s/article/add-objects-into-an-area).

**État vu**, 1440 px.

- Titre ouvert, « Nouveau » puis Entrée : une ligne vide s’ajoute, le champ paraît vide, « Nouveau⏎ » est enregistré.
- Post-it d’une grille, Suppr : « Retirez les post-it de la zone avant de supprimer la sélection. »
- Grille supprimée : aucun choix, les post-it restent. Une zone libre propose les deux.
- Zone qui contient un tableau, Ctrl+D : refus. Copier-coller marche.
- Ctrl+D ou Ctrl+V sur un post-it de grille : la copie se pose par-dessus la grille, hors d’elle.
- Grille lâchée en bas à droite : la vue saute pour la centrer.

## À livrer

1. **Entrée termine le titre** d’une zone. Une ligne vide en fin de titre, déjà enregistrée, ne s’affiche plus.
2. **Supprimer ou couper un post-it d’une grille**, seul ou à plusieurs : la grille se resserre, une seule annulation le remet à sa place. **Supprimer une grille** propose le même choix que pour une zone libre, y compris quand elle est dans une autre zone.
3. **Dupliquer une sélection qui contient un tableau**, seul, dans une zone ou avec d’autres objets, au clavier comme au menu.
4. **Dupliquer ou coller un post-it dans une grille** le range juste après l’original, ou à la fin.
5. **Passer en grille une zone mêlée** : les post-it se rangent, les autres objets restent dans la zone, sous la grille, et un message le dit. Un texte ou une forme lâchés dans une grille y entrent de la même façon et suivent la zone.
6. **La vue ne bouge pas** après la pose d’une grille ni après « Ajouter à › Zone ». Ce dernier crée la zone autour de la sélection sans fenêtre.
7. **Titre** à l’intérieur de la zone, en haut, taille 36 pour les zones neuves, sur fond blanc plein. Les zones existantes gardent les leurs.
8. **Objets verrouillés.** Une zone qu’on agrandit prend aussi ceux qu’elle recouvre. Ils gardent leur place dans la zone quand elle bouge.
9. **Canevas borné.** Avant de fixer une taille, dire combien d’objets resteraient dehors. Un objet sorti du cadre reste sélectionnable, pour le ramener.

## Où dans le code

- Titre : touches de l’éditeur (`src/Canvas.tsx`, 8 223), où seule une liaison se termine par Entrée ; place et taille dans `frameTitleBox` et `newFrameTitle` (`server/frame-appearance.mjs`), lus par le canevas et `src/board-svg.ts`.
- Retrait : aucune commande du serveur ne retire un post-it d’une grille, refus `gridAreaManaged` (`server/store.mjs`, 3 577). Ajouter `delete` à `server/grid-area-command.mjs`, annoncé par un drapeau de `snapshot` ; sans lui, garder le message actuel.
- Copie : `duplicateSelection` (`src/App.tsx`, 10 568) envoie toute sélection qui contient un tableau vers une voie réservée aux tableaux seuls. Reprendre la voie du copier-coller (`src/clipboard.ts`), qui sait le faire.
- Ajout dans une grille : `gridAreaPlan` crée déjà une note (`create-note`). Vue : `selectAndCenter` (`src/App.tsx`, 8 053 et 7 092).
- Zone mêlée : `src/area-layout.ts` (32), `server/grid-area-layout.mjs`. Bornes : `src/CanvasBoundsSettings.tsx`, `src/canvas-bounds.ts`.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Les objets qui ne sont pas des post-it restent sous la grille | Les sortir de la zone, ou refuser comme aujourd’hui | L’aide dit que tout peut changer de disposition à tout moment, mais ne décrit que les post-it. Ils ne se perdent pas et suivent la zone. |
| Titre intérieur pour les zones neuves seulement | Le déplacer partout | Un titre qui descend recouvrirait un contenu déjà placé. |
| Une zone agrandie prend les objets verrouillés | Les laisser dehors, comme l’a livré le lot 01 | [Note du 14/10/2025](https://www.mural.co/blog/product-release-notes-2025), plus récente que la page dont vient la référence. |

## Vérifier

- Grille de 1, 2, 12 et 60 post-it : supprimer le premier, un du milieu, le dernier, cinq d’un coup ; annuler, rétablir, recharger. Post-it verrouillé, privé, avec commentaires et votes.
- Zone agrandie sur un objet verrouillé, puis déplacée ; verrou des animateurs compris.
- Deux personnes : l’une supprime pendant que l’autre déplace dans la même grille.
- Dupliquer : tableau seul, tableau et post-it, zone avec tableau, zone dans une zone.
- Titre : Entrée, Maj+Entrée, Échap, clic dehors ; exports avec titre intérieur et extérieur.
- Bascule avec une page ancienne ouverte. Tests des zones verts. Écrans regardés, 1440 et 390 px. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
