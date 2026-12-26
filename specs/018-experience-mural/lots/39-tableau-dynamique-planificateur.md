# Lot 39 · Tableau dynamique et planificateur sur le canevas

**But.** Suivre un travail sans quitter le tableau : colonnes d’état, en-têtes toujours visibles, liens cliquables. Lignes « 39 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). Après les lots 13, 31 et 33 ; pas en même temps que le lot 38.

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

**Décisions prises pendant la réalisation.**
- Le planificateur est une zone libre qui contient des zones en grille marquées dans `points[0]`. Une version précédente garde ce point sans le lire. Écarté : un champ nouveau.
- Le serveur range et étiquette dans la transaction de chaque écriture, quelle que soit la page. Les colonnes ont la même largeur et la même hauteur ; vingt au plus.
- Une note qui entre dans une colonne perd les étiquettes des autres colonnes ; sortie vers le tableau, elle perd celle de sa colonne. Les notes d’une colonne supprimée se posent sous le planificateur et gardent leur étiquette.
- Une étiquette reprend le titre, coupé à 32 caractères. Elle n’entre pas dans la liste des étiquettes du tableau.
- Une note verrouillée garde ses étiquettes quand sa colonne change de nom : le verrou passe avant. Pendant un tour privé, les étiquettes ne suivent pas.
- Un objet verrouillé ne change pas de place : le geste qui le déplacerait est refusé, même parti d’une autre colonne. Seule la hauteur commune peut changer autour de lui ; un verrou d’animateur la retient aussi quand il porte sur la zone ou une colonne.
- Un visiteur ne peut ni renommer, ni déplacer, ni redimensionner un planificateur ou une colonne.
- Une plage collée passe par-dessus les rangs masqués. Supprimer un choix qui en contient l’annonce dans le menu.
- Pas de tuile pour les visiteurs, ni pour eux de commandes « Figer » et « Masquer » ; ils voient le résultat.
- Une fusion à cheval sur la limite est figée en entier. Un en-tête qui prendrait plus de la moitié de la vue ne se fige pas ; un tableau tourné, trop petit pour être lu ou synchronisé non plus.
- Une ligne masquée réduit le tableau et garde son contenu et sa taille. Un bouton au bord la rend, ainsi que le menu. Elle ne paraît pas dans les exports en image ; le CSV la contient.
- Seules les adresses `http` et `https` écrites en entier deviennent des liens. Un clic montre l’adresse avant de l’ouvrir ; deux clics ouvrent la saisie.

**Résultat**, 23 décembre 2026. Les points 1 à 5 sont livrés, avec les drapeaux `planners` et `tableViews`. Le schéma SQLite n’a pas changé.

**Contrôles**, sur l’état fusionné : suite produit complète, 2 929 essais réussis, aucun échec, 66 ignorés. Parcours `planner` et `table-view` : 8 sur 8 sous Chromium, Firefox et WebKit, et 8 sur 8 sous Chromium avec `SLOW=250`. Treize autres fichiers de parcours sous Chromium : 127 essais, aucun échec. Retour vers `21e63d8` et `e45dd7c` : les deux essais de transition passent, mais ils ne tournent pas dans la CI (`CANEVIF_PLANNER_PREVIOUS`, `CANEVIF_TABLE_VIEW_PREVIOUS`). Écrans regardés à 1440 et 390 px.

**Relecture** `enterprise-reviewer` : rien de bloquant, sept constats importants. Six sont corrigés avec leur essai ; le septième, l’ancienne page qui efface figeage et masquage, est gardé comme limite. Les corrections n’ont pas été relues.

**Pas essayé.** Figer à 25 et 400 % ou dans une zone, dans un navigateur ; verrou d’animateur sur une colonne ; vue publiée ; une vraie page ancienne.

**Limites.**
- Une note verrouillée empêche ses voisines de quitter leur colonne : c’est la règle de toutes les grilles.
- Renommer une étiquette depuis son éditeur ne renomme pas la colonne.
- Une note libre étiquetée « Fait » à la main perd cette étiquette en entrant dans « À faire ». Une note verrouillée pendant un renommage garde l’ancien nom, même une fois déverrouillée.
- Après un retour à une version précédente, une note déplacée garde l’ancienne étiquette jusqu’à son prochain déplacement, et les lignes masquées reparaissent, resserrées. Une ancienne page qui change l’aspect d’un tableau efface ses réglages figés et masqués.
- Sous un rang figé, les poignées et les « + » du bord disparaissent jusqu’au retour en haut du tableau.
- Un objet posé devant le tableau passe devant l’en-tête figé. Un lien reste un simple texte dans les exports.

**Reprise pour le lot 38 (objets dans les cellules).**
- `layoutTable` (`src/table-style.ts`) donne `cells`, les cellules visibles, `all`, toutes, puis `hidden` et `frozen`. Un rang masqué a deux traits au même endroit dans `xs` ou `ys` : ne pas diviser par sa largeur. `widths` et `heights` gardent sa taille d’avant.
- Adresses prises dans `points` : 9201 et 9202 (figé), 9300 et plus (colonnes masquées), 9400 et plus (lignes masquées), après 9000, 9100 et 9200 du lot 31. La suite est libre à partir de 9500, sous 10000.
- Un objet rangé dans une cellule masquée doit se cacher avec elle. Dans une cellule figée, il doit suivre `stuckOf` et `drawStuckTable` (`src/Canvas.tsx`), qui ne repeignent que le tableau : l’objet passerait devant l’en-tête.
- Pour savoir quelle cellule est sous un point de l’écran, passer par `cellAt`, jamais par `tableCellAt` seul.
