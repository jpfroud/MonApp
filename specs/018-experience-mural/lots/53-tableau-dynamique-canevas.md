# Lot 53 · Tableau dynamique sur le canevas

**But.** Créer et tenir une liste de travail directement sur le tableau, comme dans Mural. La fiche 39 attendait que le propriétaire montre l’outil : c’est fait, [relevé, section 17](../reference-mural.md). La vue ajoutée par « + » n’est pas montrée dans la vidéo ; la documentation publique parle d’une vue en colonnes.

**Existe déjà** : colonnes typées, filtres, tri, Kanban et vues gardées dans la fenêtre de données (`src/TableEditor.tsx`, `src/TableKanban.tsx`, `src/TableSavedViews.tsx`), figer et masquer sur le canevas (lot 39). Il s’agit de les amener sur le canevas, pas de les refaire.

1. **Tuile « Tableau dynamique »** dans « Tableaux et zones », et départ guidé : suivre des tâches, noter des décisions, classer des idées, vide, passer.
2. **Sur le canevas** : nom modifiable au-dessus, agrandir, ⋮ ; numéros de ligne, type de la colonne et tri dans l’en-tête, + à droite et en bas, menu des lignes et des colonnes. Une valeur se change dans la cellule selon son type : texte, choix, case, date, personne.
3. **Vues** : onglets « Tableau » et « Colonnes » (regroupées par état), + pour en ajouter ; glisser une carte change son état pour tout le monde.
4. **Post-it déposés dessus** : une ligne chacun, dans l’ordre de lecture ; une seule annulation. Le post-it d’origine reste s’il vient de la bibliothèque ou d’une copie. Le sort d’un post-it déjà sur le tableau n’est pas montré : le ranger dans la ligne et le dire dans la décision.
5. **Tableau simple** : comparer sa taille de départ à celle de Mural (3 × 3, sept post-it de large, quatre de haut) et l’aligner si l’écart se voit.

**Données.** Même objet `table`, un marqueur dans `points` à partir de 9500 si nécessaire (fiche 39, « Reprise »). Aucun changement du schéma SQLite ; l’ancienne version montre un tableau ordinaire.

**Voisins.** 38 (objets dans les cellules), 51 (panneau). Ne pas mener en même temps que la suite du 38.

**Vérifier.** Deux personnes en même temps, 200 lignes, annulation, visiteur, mode privé et vote ; export CSV, PNG, PDF ; aller et retour vers `e45dd7c` ; clavier, 1440 et 390 px, trois moteurs ; relecture indépendante.

**Résultat.** À remplir par la sous-session.
