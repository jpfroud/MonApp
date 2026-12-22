# Lot 38 · Tableaux : objets dans les cellules

**But.** Poser un post-it, une image, une icône ou une forme dans une cellule, et qu’ils suivent le tableau. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Après le lot 31, dont il emploie les tailles.

**Zone.** `src/table-style.ts`, dépôt, déplacement, copie et suppression dans `src/Canvas.tsx` et `src/App.tsx`. Pas en même temps que 24, 29 ou 33.

**Référence publique.** [Contenu d’un tableau](https://support.mural.co/s/article/Add-content-to-your-table) : bouton « Ajouter un post-it » de la barre, clic droit dans la cellule, glisser, ou Alt+double-clic ; images, formes, icônes et liaisons aussi ; la cellule s’agrandit si l’objet est plus grand. [Ordre des objets](https://www.mural.co/blog/product-release-notes-2025) : gardé dans une cellule.

**État vu**, 1440 px. Un post-it posé sur une cellule n’a aucun lien avec elle : le tableau déplacé de 100 px, il reste sur place. Ni bouton, ni entrée de menu. Alt+double-clic ouvre la saisie de la cellule. Une flèche lâchée sur une cellule s’accroche au bord du tableau entier.

## À livrer

1. **Ajouter.** Bouton « Ajouter un post-it » dans la barre quand une cellule est choisie, même entrée au clic droit, Alt+double-clic, et tout objet lâché ou collé sur une cellule. La cellule visée s’éclaire pendant le glisser.
2. **Taille.** L’objet se place dans la cellule avec une marge de 8 px. La ligne ou la colonne grandit s’il dépasse, sauf si la taille automatique est arrêtée.
3. **Suivre.** Déplacer, dupliquer, copier, verrouiller ou enregistrer le tableau emporte son contenu. Insérer, déplacer, agrandir ou supprimer une ligne ou une colonne déplace les objets des cellules concernées. Une seule annulation par geste.
4. **Sortir.** Glisser l’objet hors du tableau suffit.
5. **Supprimer** un tableau qui contient des objets propose « Tableau seul » ou « Tableau et contenu », comme pour une zone. Supprimer une ligne supprime ses objets, après le même choix.
6. **Liaison vers une cellule** : accrochée à la cellule, elle la suit.
7. **Avec un contrat de données** : 100 lignes, 26 colonnes et 64 000 caractères par tableau.

## Comment lier l’objet à sa cellule

**Sans rien enregistrer.** Un objet appartient à la cellule qui contient son centre, s’il est au-dessus du tableau dans l’ordre des plans. C’est déjà ce que voit l’utilisateur, et Mural lie tout objet lâché sur une cellule. Chaque geste calcule la liste au départ et envoie toutes les positions ensemble.

Restent libres : une zone, une liaison (elle suit ses bouts), un objet verrouillé, un objet privé d’une autre personne. Si le serveur refuse l’envoi, rien ne bouge et un message le dit.

## Où dans le code

- Cellule sous le pointeur : `tableCellAt` (`src/Canvas.tsx`, 772). Dépôt : `src/use-placement-drag.ts`, et la fin de `prepareMove` (6 358).
- Copie et suppression : `duplicateSelection` et `removeSelected` (`src/App.tsx`, 10 568 et 10 815), `src/clipboard.ts`, `src/board-shell/AreaRemovalDialog.tsx` à généraliser.
- Limites : `server/table-text.mjs` (3 à 6). Les relever demande un drapeau de `snapshot` : une version plus ancienne refuserait le tableau.
- Liaison : regarder ce que gardent `fromId`, `toId` et le point d’accroche avant de choisir ; le tableau et un point relatif peuvent suffire.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Appartenance déduite de la position | Lien enregistré entre l’objet et la cellule | Aucun contrat, aucun lien qui se casse, et les tableaux déjà garnis marchent aussitôt. |
| Demander avant de supprimer le contenu | Tout supprimer | L’aide ne le dit pas pour un tableau ; pour une zone, Mural demande. |
| Un objet verrouillé reste en place | Le déplacer avec le tableau | C’est le sens d’un verrou. Un message signale ceux qui n’ont pas suivi. |

## Vérifier

- Un essai par type d’objet, plus petit puis plus grand que la cellule, dans une cellule fusionnée, à cheval sur deux cellules.
- Tableau de 24 × 10 garni de 200 post-it : déplacement fluide, un seul envoi, une seule annulation.
- Insérer, déplacer et supprimer une ligne au milieu ; annuler, rétablir, recharger.
- Deux personnes : l’une déplace le tableau, l’autre un objet qu’il contient.
- Zone qui contient un tableau garni ; tableau dans une zone en grille ; manche privée ; vote en cours.
- Exports, aperçu, bibliothèque (lot 19), copie vers un autre tableau.
- Écrans regardés, 1440 et 390 px. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
