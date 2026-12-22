# Lot 38 · Tableaux : objets dans les cellules

**But.** Poser un post-it, une image, une icône ou une forme dans une cellule, et qu’ils suivent le tableau. Lignes « 38 » du [relevé](../../../docs/project/ecarts-mural.md). Après les lots 31, dont il emploie les tailles, et 33 ; pas en même temps que 29, 39 et 41.

**Zone de l’interface.** Tableau posé sur le canevas. **Ce qui se voit le plus** : on déplace le tableau, les post-it posés dessus restent en arrière.

**Référence publique.** [Contenu d’un tableau](https://support.mural.co/s/article/Add-content-to-your-table) : bouton « Ajouter un post-it » de la barre, clic droit dans la cellule, glisser, ou Alt+double-clic ; images, formes, icônes et liaisons aussi ; la cellule s’agrandit si l’objet est plus grand. [Notes de 2025](https://www.mural.co/blog/product-release-notes-2025) : l’ordre des objets est gardé dans une cellule.

1. **Ajouter** : bouton « Ajouter un post-it » quand une cellule est choisie, même entrée au clic droit, Alt+double-clic, et tout objet lâché ou collé sur une cellule, qui s’éclaire pendant le glisser.
2. **Taille** : marge de 8 px ; la ligne ou la colonne grandit si l’objet dépasse, sauf si la taille automatique est arrêtée.
3. **Suivre** : déplacer, dupliquer, copier, verrouiller ou enregistrer le tableau emporte son contenu ; insérer, déplacer, agrandir ou supprimer une ligne ou une colonne déplace les objets concernés. Une seule annulation par geste. Glisser l’objet hors du tableau suffit à le sortir.
4. **Supprimer** un tableau garni propose « Tableau seul » ou « Tableau et contenu », comme pour une zone ; de même pour une ligne ou une colonne.
5. **Liaison vers une cellule** : accrochée à la cellule, elle la suit.
6. **Avec un contrat de données** : 100 lignes, 26 colonnes et 64 000 caractères par tableau.

**Lier sans rien enregistrer.** Un objet appartient à la cellule qui contient son centre, s’il est au-dessus du tableau dans l’ordre des plans. Chaque geste calcule la liste au départ et envoie toutes les positions ensemble. Restent libres : une zone, une liaison (elle suit ses bouts), un objet privé d’une autre personne. Si le serveur refuse l’envoi, rien ne bouge et un message le dit.

**Objets verrouillés, une seule règle avec le lot 33** : ils gardent leur place dans ce qui les contient, zone ou tableau, et suivent donc son déplacement. La même commande du serveur sert aux deux.

**Dans le code.** Cellule sous le pointeur : `tableCellAt` (`src/Canvas.tsx`, 772). Dépôt : `src/use-placement-drag.ts` et la fin de `prepareMove` (6 358). Copie et suppression : `duplicateSelection` et `removeSelected` (`src/App.tsx`, 10 568 et 10 815), `src/clipboard.ts`, `src/board-shell/AreaRemovalDialog.tsx`, à généraliser. Limites : `server/table-text.mjs` (3 à 6), avec un drapeau de `snapshot`. Liaison : regarder d’abord ce que gardent `fromId`, `toId` et le point d’accroche.

**Décisions prises en autonomie.**
- Appartenance déduite de la position. Écarté : un lien enregistré. Aucun contrat, et les tableaux déjà garnis marchent aussitôt.
- Demander avant de supprimer le contenu. Écarté : tout supprimer. L’aide ne le dit pas pour un tableau ; pour une zone, Mural demande.
- Un objet verrouillé suit son tableau. Écarté : le laisser en place, ce qui le sortirait de sa cellule.

**Vérifier.** Un essai par type d’objet, plus petit puis plus grand que la cellule, dans une cellule fusionnée, à cheval sur deux. Tableau de 24 × 10 garni de 200 post-it : déplacement fluide, un seul envoi. Insérer, déplacer, supprimer une ligne au milieu ; annuler, rétablir, recharger. L’une déplace le tableau, l’autre un objet qu’il contient. Zone qui contient un tableau garni, manche privée, vote en cours, exports, bibliothèque. 1440 et 390 px. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
