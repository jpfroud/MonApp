# Lot 31 · Tableaux

> Place d’une copie : remplacée par le [lot 70](70-retours-septieme.md). Tout objet se double à droite, à 24, et non plus à 28 ou en +28/+28.

**But.** Régler un tableau à la souris, comme dans un tableur. Lignes « 31 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). Après le lot 20, qui fait naître les tableaux vides ; avant les lots 38 et 39.

**Zone de l’interface.** Tableau posé sur le canevas. **Ce qui se voit le plus** : lignes et colonnes ont toutes la même taille, et un texte long déborde.

**Référence publique.** [Taille](https://support.mural.co/s/article/Resize-tables), [taille automatique](https://support.mural.co/s/article/Enable-table-auto-resize), [lignes et colonnes](https://support.mural.co/s/article/Add-or-delete-table-rows-and-columns) : « + » au survol, en bas, à droite et entre deux. [Choisir](https://support.mural.co/s/article/Select-and-move-table-rows-and-columns) : six points au survol. [Dupliquer](https://support.mural.co/s/article/Duplicate-a-table-row-or-column), [mise en forme](https://support.mural.co/s/article/Format-table-design). [Note du 09/12/2025](https://www.mural.co/blog/product-release-notes-2025) : le premier clic choisit le tableau entier.

1. **Tableau neuf** : 3 × 3, 450 × 240. **Taille selon le contenu**, d’office : la ligne suit sa cellule la plus haute, la colonne son mot le plus long. « Taille automatique » l’arrête pour ce tableau.
2. **Tirer un trait** change la ligne ou la colonne qui le précède, les suivantes se décalent ; **tirer un bord** les change toutes. Curseur à double flèche, valeur affichée, Échap annule.
3. **« + » au survol**, en bas, à droite et entre deux : la nouvelle prend la taille de sa voisine et le tableau grandit.
4. **Poignées** à six points : un clic choisit la ligne ou la colonne, un glisser la déplace, Suppr la retire, Ctrl+D la double.
5. **Clic droit dans une cellule** : insérer des quatre côtés, dupliquer, supprimer, vider, fusionner.
6. **Choisir** : un clic, le tableau ; un clic de plus, la cellule ; un double-clic ouvre la saisie de la cellule, même si le tableau n’était pas choisi. Ctrl+clic ajoute une cellule, Maj+clic une plage.
7. **Mettre en forme les seules cellules choisies** : police, taille, gras, italique, souligné, couleur, alignement ; visible dans les exports. Bordure d’un tableau neuf : gris foncé, épaisseur moyenne.
8. **Coller une plage** dans une cellule la répartit à partir de là, avec les lignes et colonnes qui manquent. **Dupliquer** pose la copie à droite, à 28 px ; copier vers un autre tableau blanc garde le type des colonnes.

**Données, sans champ nouveau.** Dans `points`, qui porte déjà fonds et fusions : largeur de la colonne `c`, `x = (9000 + c) × 256 + 1`, `y` = largeur ; hauteur de la ligne `l`, `x = (9100 + l) × 256 + 1` ; taille automatique arrêtée, adresse 9200. Vérifié le 22 décembre 2026 : `operationInput` accepte ces points ici et dans `856a63a`, qui refusent tous deux un champ inconnu ; la version actuelle dessine le tableau comme s’ils n’existaient pas. Limite : une ancienne page qui change un fond efface les tailles, pendant la mise à jour seulement.

**Dans le code.** `layoutTable` (`src/table-style.ts`, 208), lu par le canevas et tous les exports ; `writeTableStyle`, `reorderTableStyle`, `mergeCells` et `splitCells` doivent porter les tailles. `structure` (`src/object-bar/TableControls.tsx`, 55 à 68) sait insérer, retirer, réordonner. Clics : `tableCellAt` (`src/Canvas.tsx`, 772), `src/table-cells/TableCellLayer.tsx`. Mise en forme : `server/board-rich-table-cells.mjs`. Plage : `pasteRange` (`src/TableEditor.tsx`, 754). Types de colonnes à la copie : premier des lots 19 et 31 qui passe. Version longue : `git show c27b175b:specs/018-experience-mural/lots/31-tableaux.md`.

**Décisions prises en autonomie.**
- Le premier clic choisit le tableau, malgré la référence interne. Écarté : écrire au premier clic. La note de décembre 2025 est plus récente que la page d’aide.
- La taille se calcule chez la personne qui écrit et part avec le texte. Écarté : la recalculer partout. Deux navigateurs mesurent un texte différemment.
- Limites gardées : 24 lignes, 10 colonnes, 8 192 caractères. Écarté : les relever ici ; une version plus ancienne refuserait le tableau (lot 38).
- Une fusion garde les textes de toutes les cellules. Écarté : n’en garder qu’un, comme Mural. Rien ne se perd.
- Les tailles enregistrées sont des proportions du cadre. Tirer un coin agrandit donc chaque rang, ici comme dans une version plus ancienne. Des rangs tous égaux n’enregistrent rien.
- Seuls les rangs touchés s’ajustent : un tableau ancien ne change qu’à l’endroit où l’on écrit. Un rang ajusté à son contenu se resserre avec lui ; un rang tiré à la main reste. Écarté : tout ajuster à la première frappe.
- Un mot de plus de 480 px se coupe au lieu d’élargir encore sa colonne.
- Une cellule choisie garde son texte peint ; la première lettre le remplace, Entrée ou F2 l’ouvre, Suppr la vide.
- Ctrl+D dans une cellule ouverte enregistre le texte puis double le tableau. Avec une ligne ou une colonne choisie par sa poignée, il la double.
- Dans un tableau choisi, « + » et poignées s’écartent du milieu des côtés, réservé au départ des connecteurs.
- Un style part avec le contenu inchangé, quand les colonnes ne sont pas typées : le serveur refuse alors un fond ou une taille calculés sur d’autres lignes, et la page recalcule. Contrepartie : annuler ce geste est refusé si quelqu’un a écrit dans le tableau depuis. Retour : retirer `guarded` dans `changeTable`.
- Coller une plage enregistre d’abord ce qui était tapé : rien ne se perd, au prix de deux annulations.
- La mise en forme d’une cellule tient dans `points`, à des adresses qu’une version plus ancienne ignore (`src/table-cell-format.ts`). Écarté : le texte enrichi des cellules, qui vise des mots, demande un accès de plus et ne suit pas une cellule vide.
- Sans cellule choisie, un réglage vaut pour tout le tableau et efface le même réglage porté par des cellules : ce qu’on demande se voit partout.
- Une cellule fusionnée prend l’aspect de sa première cellule, comme les fonds.
- La copie d’un tableau, ou d’un groupe de tableaux, se pose à droite ; dessous quand le bord du tableau blanc l’empêche ; à 28 px vers l’intérieur en dernier recours. Une copie qui tombe hors de sa zone n’en fait plus partie. Une sélection mêlée à d’autres objets garde +28/+28, l’affaire du lot 29.
- Un coin tiré s’arrête au texte et retient alors les tailles de chaque rang ; tant que tout tient, il n’enregistre que le cadre, comme avant. « Taille automatique » arrêtée laisse couper.
- Colonnes typées : contenu et aspect partent ensemble si le serveur annonce `tableLookEdits`, sinon en deux écritures comme avant. Schéma SQLite inchangé.
- Annuler ou rétablir est refusé, avec un message, si quelqu’un a changé depuis les fonds, tailles ou mises en forme du tableau : ils s’écrivent d’un bloc. Écarté : comparer aussi au serveur, qui demanderait un champ de plus.
- Un visiteur qui peut écrire reçoit les dimensions du tableau blanc, pour poser sa copie dessous quand la droite manque.

**Vérifier.** Traits, bords et coins à 25, 100 et 400 %, cellules fusionnées, tableau dans une zone ou verrouillé, au doigt. Insérer, déplacer, doubler, supprimer au milieu d’une fusion : fonds, formats, types et formules suivent leur cellule ; une annulation par geste. Une personne tire un trait pendant que l’autre écrit. Mêmes tailles dans tous les exports et l’aperçu. Aller et retour vers la version précédente. Relecture par `enterprise-reviewer`.

**Résultat.** Livré le 23 décembre 2026 : points 1 à 6, plage collée du point 8, bordure d’un tableau neuf du point 7, Ctrl+D dans une cellule ouverte. Code : `src/table-size.ts` (tailles, ajustement, cadre), `src/table-structure.ts` (insérer, retirer, déplacer, doubler, coller), `src/table-cells/TableTools.tsx` (traits, « + », poignées), `table-cell-actions.tsx` (clic droit). `settleTable` est le passage unique : il donne tailles et cadre à tout changement, ici, chez le visiteur et dans l’aperçu.

Contrôles : `table-tools`, `table-cells`, `visitor-tools`, `new-area-table-typing` et `drag-from-toolbar` sous les trois moteurs ; tous les parcours `table-*` et `synced-table*` sous Chromium ; `tests/product/table-style.test.mjs`. Écrans regardés à 1440 et 390 px. Relecture par `enterprise-reviewer` : un bloquant, quatre importants et deux mineurs, tous corrigés. Le geste au doigt n’est joué que sous Chromium (CDP).

Essais existants adaptés au nouveau comportement : le premier clic choisit le tableau (`table-cells`, `table-copies`, `canvas-selection-drag`, `content-library`) ; un tableau neuf mesure 450 × 240 (`drag-from-toolbar`) ; une ligne ou une colonne change le cadre (`table-bulk-rows`, `table-structural-columns`) ; tableaux de départ plus hauts, pour que le texte y tienne (`table-paste-range`, `table-cell-guard`).

**Suite et fin.** Livré le 23 décembre 2026 : points 7 et 8, une seule annulation avec des colonnes typées, coin arrêté au texte. Une ligne ajoutée par le volet Propriétés agrandit aussi un tableau typé. Code : `src/table-cell-format.ts`, `src/table-cells/table-text-format.ts`, `src/object-bar/TableTextControls.tsx` (barre et visiteurs), `server/table-copy-place.mjs`, `server/table-content-patch.mjs`, `squeezedTable` (`src/table-size.ts`).

Joué en plus :
- Exports PNG, SVG, PDF, PowerPoint et miniature : tailles de chaque rang relevées à la couleur de part et d’autre de chaque trait, encre et souligné d’une cellule vus dans les images (`tests/browser/table-cell-formats.spec.mjs`).
- Tableau tourné : le cas n’existe pas. Le serveur refuse une rotation active hors rectangles et ellipses ; un angle resté d’un ancien fichier ne change ni l’écran ni les exports. Le calcul du cadre tourné reste couvert par un essai produit.
- Aller et retour réel avec `21e63d8`, sur une base jetable et dans un vrai navigateur : un tableau mis en forme et un tableau typé créés ici, ouverts et modifiés par la préversion, puis rouverts ici. Tailles, mises en forme et colonnes intactes. La préversion montre des rangs égaux et le texte ordinaire. Reçus de copie : `CANEVIF_TABLE_COPY_PREVIOUS_STORE` avec le code de `21e63d8`, réussi.

Essais adaptés : la copie d’un tableau est attendue à droite (`table-copies`, `table-independent-duplicate`, produit et navigateur) ; deux cartes ajoutées agrandissent le tableau typé (`table-kanban`).

Contrôles : `table-cell-formats`, `table-copies`, `table-independent-duplicate`, `table-kanban`, `table-tools`, `table-cells`, `visitor-tools` et `board-complete-exports` sous les trois moteurs ; les autres parcours `table-*` et `synced-table*` sous Chromium ; suite produit, où deux essais étrangers au lot (`icon-library`, durée mesurée ; `follow-control`) ont échoué machine chargée, puis réussi trois fois sur trois joués seuls. Aléa WebKit de `table-tools` (« la poignée choisit une ligne ») trouvé et corrigé dans l’essai : il appuyait sur Suppr avant que la page ait la ligne doublée. Le geste au doigt n’est pas joué sous Firefox. Écrans regardés à 1440 et 390 px.

Relecture par `enterprise-security-reviewer`, sur les deux angles : aucun bloquant, quatre importants. Corrigés : annuler une taille de texte rendait 17 au lieu de 15 ; un visiteur ne pouvait pas dupliquer près du bord droit ; un retour arrière du serveur laissait dans l’historique un geste qui bloquait la file ; annuler effaçait la mise en forme ajoutée par quelqu’un d’autre, et un style calculé sur d’autres lignes passait avec des colonnes typées.

**Restes connus.**
- Une page de la préversion qui change un fond efface tailles et mises en forme, pendant la mise à jour seulement.
- Une cellule qui porte du texte enrichi (mots en gras ou liés) à grande police se mesure sans cette police.
- Largeur et hauteur saisies dans Propriétés, et mise à l’échelle de plusieurs objets, peuvent encore couper un texte.
- Un coin arrêté par le texte ne recalcule pas l’appartenance à une zone, comme un trait tiré.
- Deux personnes qui mettent en forme le même tableau au même instant, avant d’avoir reçu l’opération de l’autre : la dernière l’emporte, comme pour les fonds.
- Un geste combiné encore en attente quand le serveur revient à une version ancienne attend une version compatible, comme les autres changements de grille.
- Une cellule au texte enrichi ne montre à l’écran ni la police, ni le souligné, ni le barré posés sur la cellule entière.
- Un tableau agrandi par son contenu peut dépasser les bords du tableau blanc, comme un redimensionnement ordinaire.
