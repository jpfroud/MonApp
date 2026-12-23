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

**Résultat**, 23 décembre 2026. Les cinq points sont livrés, avec le drapeau `dynamicTables`. Le schéma SQLite n’a pas changé.

- *Départ.* Tuile « Tableau dynamique », posée au centre. La question « Que voulez-vous suivre ici ? » propose quatre départs et « Passer », qui donne une colonne Nom et cinq lignes. Elle reste posée pour tout le monde jusqu’à la réponse, et une annulation la rend.
- *Usage.* Au-dessus : nom modifiable, onglets, agrandir, ⋮ avec « Exporter en CSV ». Numéros de ligne ; type et tri dans l’en-tête. Les « + », les poignées et le menu des lignes et des colonnes sont ceux des lots 31 et 39. Une case se coche d’un clic ou par Espace ; choix, personne et date se proposent sous la cellule (Alt+↓ au clavier), et écrire une autre valeur l’ajoute.
- *Colonnes.* « + » ajoute la vue pour tout le monde, avec une colonne « État » s’il n’y a pas encore de choix. Chacun garde l’onglet qu’il regarde. Une carte se glisse, ou change de colonne par les flèches ; « Ajouter » crée une ligne déjà classée.
- *Post-it déposés.* Une ligne chacun, dans l’ordre de lecture, les lignes vides d’abord. Une seule annulation rend les post-it à leur place de départ.
- *Tableau simple.* 1 110 × 660 au lieu de 450 × 240 : sept post-it de large, quatre de haut, comme Mural.

**Comment.** `src/dynamic-table/` : `dynamic-table-style.ts` (réglages dans `points`, adresses 9500 à 9699, décrites en tête), `dynamic-table.ts` (calculs purs), `DynamicTableLayer.tsx` (calque), `TableLanes.tsx` (vue Colonnes). Toute écriture passe par `changeTable`. `takeNotes` (`src/App.tsx`) range les post-it. `keepDynamicTable` (`server/table-view-keep.mjs`) rend les réglages qu’une page plus ancienne effacerait.

**Décisions prises en autonomie.**
- Types choix, case, date et personne gardés dans `points`. Écarté : étendre les types de la fenêtre de données, que la version précédente refuserait de relire. Conséquence : les types de cette fenêtre (texte, décimal, date) et ceux du canevas ne se répondent pas encore.
- Trier range les lignes pour tout le monde et s’annule. Écarté : un tri propre à chacun, qui séparerait les numéros de ligne et les objets posés.
- Un post-it déjà sur le tableau et glissé sur un tableau dynamique devient une ligne et disparaît, comme un post-it neuf. Celui d’une bibliothèque ou d’une copie garde son original. Un lot dont le milieu tombe sur le tableau entre en entier.
- Un post-it vide, verrouillé, relié, dessiné, mis en forme, avec une étiquette, un lien ou des réactions reste posé : une cellule perdrait ce qu’il porte. Un message le dit.
- Une personne est un nom écrit, pas un compte : personne n’est prévenu. Un visiteur ne reçoit pas la liste des membres.
- La vue Colonnes n’est pas montrée dans la vidéo : elle suit la documentation publique.

**Limites.**
- 100 lignes, en-tête compris, et 26 colonnes, et non les 200 lignes demandées par « Vérifier ». Un dépôt trop grand est refusé en entier, avec un message.
- Dans les images et le PDF, les numéros de ligne et l’ordre du tri ne sont pas dessinés. L’aperçu d’un tableau dans l’accueil et le PowerPoint modifiable montrent le tableau ordinaire.
- Un objet posé devant le tableau passe derrière la vue Colonnes ; pendant un glisser, il se voit au travers. Un petit tableau y prend au moins 240 unités de haut.
- Un post-it créé vide sur le tableau, puis écrit, reste un post-it.
- Pendant un mode privé, le tableau ne change pas ; un message le dit.
- Une page de visiteur ouverte avant la mise à jour et qui change un fond retire nom, types et vues : `keepDynamicTable` ne couvre que les membres.
- Les fils de discussion d’un post-it rangé n’ont pas été examinés.

**Contrôles**, 23 décembre 2026. Suite produit : 3 062 réussis, 0 échec, 66 ignorés. Navigateur, `dynamic-table`, `table-tools`, `board-dock-add` et `table-contents` sur trois moteurs : 39, 38 et 38 réussis, 0 échec, un ignoré sur Firefox et un sur WebKit. Sept autres parcours de tableaux, de plan et de pose sur Chromium : 64 réussis. Aller et retour vers `e45dd7c` : réussi. Écrans regardés à 1440 et 390 px. Non essayés : le vote, les images PNG et le PDF, deux dépôts simultanés de post-it, un réseau lent.

**Relecture** indépendante, en lecture seule : deux défauts bloquants et sept importants, corrigés.
- *Bloquants.* La carte glissée garde le contenu vu à l’appui : elle suit sa ligne si quelqu’un trie, et se refuse si quelqu’un l’a déjà classée. Un post-it n’est retiré que si son texte est celui qui entre dans la ligne : le serveur compare (`expectedText` sur une suppression).
- *Importants.* Annuler un dépôt pendant un mode privé ne se relance plus sans fin ; lignes et colonne masquées évitées ; étiquettes et liens gardés ; rideau du plan devant le calque ; Échap abandonne la date ; valeur refusée si sa ligne n’est plus reconnue ; lecture et tris faits une fois par changement du tableau.
- *Mineurs corrigés* : le clavier suit la carte, les flèches changent d’onglet, agrandir un post-it resté posé ne le range pas. Les essais ajoutés ont aussi montré que le texte des cartes se sélectionnait et empêchait le glisser suivant : corrigé. Sous WebKit, un second appui rapide sur une case était refusé : corrigé. La relecture n’a pas été refaite sur ces corrections.

**Suite, 23 décembre 2026.**
- *Bibliothèque.* Un contenu fait seulement de post-it simples devient des lignes, glissé ou posé d’un clic au milieu de la vue. Un contenu mêlé se pose entier : le découper en perdrait une partie.
- *Exports.* PNG, SVG, PDF, PowerPoint et présentation portent le nom et le type des colonnes. La vue Colonnes s’exporte si c’est celle que la personne regarde ; écarté : une question de plus dans la fenêtre d’export. Des colonnes trop larges sont réduites à la largeur du tableau, sans rien couper. `src/dynamic-table/exported-table.ts`, `table-lanes.ts`.
- *Vote.* Une voix ne passait pas dans la vue Colonnes, qui recouvrait le canevas : corrigé.
- *Relecture*, `enterprise-reviewer`, corrections du 53 comprises. Importants corrigés : ranger un post-it effaçait ses réactions, il reste maintenant posé, et le serveur refuse aussi un post-it étiqueté, relié à une adresse ou mis en forme pendant le geste ; un export en Colonnes montrait les objets que la vue couvre à l’écran. Mineurs corrigés : une voix passe aussi sur le bas d’une vue plus haute que le tableau, une colonne calculée dit pourquoi elle ne change pas, le clavier ne suit plus une carte dont le déplacement a été refusé. Ces corrections n’ont pas été relues une seconde fois.
- *Limite.* Quand deux personnes déposent en même temps, la première ne peut plus annuler son dépôt : le tableau a changé depuis, comme pour toute écriture dans un tableau.
- *Téléphone.* Un tableau dynamique neuf garde sa largeur de 720 px sur ordinateur et se réduit pour tenir dans l’écran sur téléphone (`touch-tools:41`, échec signalé par le lot 51).
- *Essais de la suite.* Suite produit après fusion : 3 234 réussis, 0 échec, 67 ignorés. Parcours touchés sous Chromium, Firefox et WebKit : tous réussis. Réseau lent (250 ms) : `dynamic-table` et `connector-cells`, 19 réussis sous Chromium. Non regardé : une liaison vers une cellule à 390 px.
