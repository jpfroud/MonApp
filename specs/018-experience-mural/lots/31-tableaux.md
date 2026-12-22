# Lot 31 · Tableaux

**But.** Régler un tableau à la souris, comme dans un tableur. Lignes « 31 » du [relevé](../../../docs/project/ecarts-mural.md). Après le lot 20, qui fait naître les tableaux vides ; avant les lots 38 et 39.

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

**Vérifier.** Traits, bords et coins à 25, 100 et 400 %, cellules fusionnées, tableau dans une zone ou verrouillé, au doigt. Insérer, déplacer, doubler, supprimer au milieu d’une fusion : fonds, formats, types et formules suivent leur cellule ; une annulation par geste. Une personne tire un trait pendant que l’autre écrit. Mêmes tailles dans tous les exports et l’aperçu. Aller et retour vers la version précédente. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
