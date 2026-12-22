# Lot 39 · Tableau dynamique et planificateur sur le canevas

**But.** Suivre un travail sans quitter le tableau : colonnes d’état, en-têtes toujours visibles, liens cliquables. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Après les lots 31 et 33.

**Zone.** `src/table-style.ts`, `src/TableEditor.tsx`, `src/TableKanban.tsx`, `src/board-shell/TablesPanel.tsx`, `src/grid-area.ts`. En parallèle de tous les lots sauf 31, 33 et 38.

**Référence publique.** [Note du 24/11/2026](https://www.mural.co/blog/product-release-notes) : tableaux dynamiques sur toutes les offres, avec ajout, masquage et figeage de lignes et de colonnes, liens cliquables et vue en colonnes, le tout sur le canevas. Aucune page d’aide trouvée : le détail des gestes n’est pas connu. [Planificateur](https://support.mural.co/s/article/Smart-planner) : trois colonnes au départ, à faire, en cours, fait ; double-clic dans une colonne pour ajouter une note ; la note prend l’étiquette de sa colonne et en change quand on la déplace ; un volet règle titre et colonnes ; supprimer une colonne rend ses notes au tableau.

**État vu.** Canevif a déjà des colonnes typées, des colonnes masquées, un Kanban et une chronologie, mais dans un volet ou une fenêtre, pas sur le tableau. D’après le code, rien ne fige une ligne, et un lien dans une cellule ne se clique pas sur le canevas.

## À livrer

1. **Planificateur.** Une tuile de plus dans « Tableaux et zones » pose trois colonnes, « À faire », « En cours » et « Fait ». Chaque colonne est une zone en grille : double-clic pour ajouter, glisser pour changer d’état.
2. **Étiquette automatique.** Une note prend l’étiquette du nom de sa colonne et perd celle de la précédente. Renommer une colonne met à jour ses notes. La recherche, les filtres et le CSV s’en servent.
3. **Régler les colonnes** : ajouter, renommer, déplacer, supprimer. Les notes d’une colonne supprimée restent sur le tableau.
4. **Tableau : figer** la première ligne, la première colonne ou jusqu’à la cellule choisie, par le clic droit. En défilant, elles restent visibles au bord de la vue.
5. **Tableau : masquer et afficher** une colonne par le clic droit. **Liens** d’une cellule cliquables.
6. **Vue en colonnes** du tableau, sur le canevas, regroupée par une colonne d’état. Glisser une carte change la cellule.

## Où dans le code

- Grilles : `src/grid-area.ts`, `server/grid-area-command.mjs`. Étiquettes : lot 13. Le planificateur est une zone qui contient des zones en grille ; il lui faut un marqueur, donc un drapeau de `snapshot`.
- Vues de données : `src/TableEditor.tsx` (1 083 et 1 161), `src/TableKanban.tsx`. Reprendre leurs règles de filtre et de tri.
- Figer : réglage par tableau, à ranger dans `points` comme les tailles du lot 31. Le dessin des en-têtes au bord de la vue se fait dans le canevas seulement, pas dans les exports.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Planificateur fait de zones en grille | Un nouvel objet | Les gestes, les exports et la copie existent déjà. |
| Commencer par les points 1 à 5 | Tout livrer ensemble | Sans page d’aide, la vue en colonnes demande que le propriétaire la montre une fois dans Mural. |
| Garder le Kanban des cartes et la chronologie | Les remplacer | Ils font plus que Mural. |

## Vérifier

- Planificateur : ajouter, déplacer, renommer, supprimer une colonne pleine ; annuler ; deux personnes en même temps ; note verrouillée, privée ou en cours de vote.
- Figer : zoom de 25 à 400 %, tableau dans une zone, cellules fusionnées, sélection et saisie sous un en-tête figé.
- Tableau synchronisé et vue publiée : inchangés. Bascule avec une page ancienne ouverte.
- 390 px, clavier, écrans regardés. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
