# Lot 39 · Tableau dynamique et planificateur sur le canevas

**But.** Suivre un travail sans quitter le tableau : colonnes d’état, en-têtes toujours visibles, liens cliquables. Lignes « 39 » du [relevé](../../../docs/project/ecarts-mural.md). Après les lots 13, 31 et 33 ; pas en même temps que le lot 38.

**Zone de l’interface.** Panneau « Tableaux et zones », tableau posé sur le canevas. **Ce qui se voit le plus** : aucun planificateur « À faire, En cours, Fait » à poser.

**Référence publique.** [Note du 24/11/2026](https://www.mural.co/blog/product-release-notes) : tableaux dynamiques, avec ajout, masquage et figeage de lignes et de colonnes, liens cliquables et vue en colonnes, sur le canevas. Aucune page d’aide trouvée : le détail des gestes n’est pas connu. [Planificateur](https://support.mural.co/s/article/Smart-planner) : trois colonnes au départ ; double-clic dans une colonne pour ajouter une note ; la note prend l’étiquette de sa colonne et en change quand on la déplace ; supprimer une colonne rend ses notes au tableau.

1. **Planificateur** : une tuile pose trois colonnes, « À faire », « En cours » et « Fait ». Chaque colonne est une zone en grille : double-clic pour ajouter, glisser pour changer d’état.
2. **Étiquette automatique** : une note prend l’étiquette du nom de sa colonne et perd celle de la précédente ; renommer une colonne met ses notes à jour. Recherche, filtres et CSV s’en servent.
3. **Régler les colonnes** : ajouter, renommer, déplacer, supprimer. Les notes d’une colonne supprimée restent sur le tableau.
4. **Tableau, figer** la première ligne, la première colonne ou jusqu’à la cellule choisie, au clic droit : elles restent visibles au bord de la vue.
5. **Tableau, masquer et afficher** une ligne ou une colonne, au clic droit. **Liens** d’une cellule cliquables.

**En attente.** Vue en colonnes du tableau, regroupée par état : sans page d’aide, il faut que le propriétaire la montre une fois dans Mural.

**Dans le code.** Grilles : `src/grid-area.ts`, `server/grid-area-command.mjs`. Étiquettes : la commande du lot 13. Le planificateur est une zone qui contient des zones en grille ; il lui faut un marqueur, donc un drapeau de `snapshot`. Panneau : `src/board-shell/TablesPanel.tsx`. Données : `src/TableEditor.tsx` (1 083 et 1 161), `src/TableKanban.tsx`, dont on reprend les filtres et le tri. Figer et masquer : réglages par tableau, dans `points`, comme les tailles du lot 31. En-têtes au bord de la vue : dans le canevas seulement, pas dans les exports.

**Décisions prises en autonomie.**
- Planificateur fait de zones en grille. Écarté : un nouvel objet. Les gestes, les exports et la copie existent déjà.
- Garder le Kanban des cartes et la chronologie. Écarté : les remplacer. Ils font plus que Mural.
- Offert à tous. Écarté : le réserver à une offre, comme Mural.

**Vérifier.** Planificateur : ajouter, déplacer, renommer, supprimer une colonne pleine ; annuler ; deux personnes en même temps ; note verrouillée, privée ou en cours de vote. Figer : 25 à 400 %, tableau dans une zone, cellules fusionnées, saisie sous un en-tête figé. Tableau synchronisé et vue publiée inchangés. Page ancienne ouverte. 390 px, clavier. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
