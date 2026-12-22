# Lot 31 · Tableaux

**But.** Un tableau qu’on règle à la souris, comme dans un tableur : lignes et colonnes de toute taille, ajoutées d’un clic. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente.

**Zone.** `src/table-style.ts`, `src/table-cells/`, `src/object-bar/TableControls.tsx`, `src/TableEditor.tsx`, dépôt des traits et des boutons dans `src/Canvas.tsx`. Après le lot 21. En parallèle de tous les autres, sauf le 38 qui le suit.

**Référence publique.** [Taille](https://support.mural.co/s/article/Resize-tables) : tirer un trait change une ligne ou une colonne ; tirer un bord les change toutes ; tirer un coin change l’ensemble. [Taille automatique](https://support.mural.co/s/article/Enable-table-auto-resize) : les cellules suivent leur contenu, un bouton de la barre l’arrête. [Lignes et colonnes](https://support.mural.co/s/article/Add-or-delete-table-rows-and-columns) : « + » au survol, en bas, à droite et entre deux. [Choisir](https://support.mural.co/s/article/Select-and-move-table-rows-and-columns) : six points au survol, Ctrl+clic pour plusieurs cellules. [Dupliquer](https://support.mural.co/s/article/Duplicate-a-table-row-or-column). [Mise en forme](https://support.mural.co/s/article/Format-table-design). [Note du 09/12/2025](https://www.mural.co/blog/product-release-notes-2025) : le premier clic choisit le tableau entier.

**État vu**, 1440 px.

- Tableau neuf : 280 × 185, 3 × 3, déjà rempli « Nom, Statut, Responsable », le dernier mot coupé.
- Sept lignes tapées dans une cellule : deux visibles, le tableau ne grandit pas. Colonnes et lignes toujours égales.
- Tirer un trait ou un bord déplace le tableau. Aucun « + », aucune poignée. Clic droit : aucune commande de ligne ou de colonne.
- Quatrième ligne ajoutée : les trois autres rétrécissent, la hauteur totale ne bouge pas.
- Gras ou taille sur B2:C3 : tout le tableau change. Le gras d’une cellule, posé dans le volet Propriétés, ne s’affiche jamais sur le tableau.

## À livrer

1. **Tableau neuf vide**, 3 × 3, 450 × 240, première cellule prête à écrire. Aucun texte d’exemple. Les tableaux déjà posés ne changent pas.
2. **Taille selon le contenu**, active d’office : une ligne grandit avec le texte de sa cellule la plus haute, une colonne avec son mot le plus long. Un bouton « Taille automatique » de la barre l’arrête pour ce tableau. Une ligne ne descend jamais sous la hauteur choisie à la main.
3. **Tirer un trait** change la colonne ou la ligne qui le précède ; les suivantes se décalent. **Tirer un bord** change toutes les colonnes ou toutes les lignes d’un coup. Curseur à double flèche sur les traits, main sur le bord extérieur du cadre pour déplacer. Valeur affichée pendant le geste, Échap annule.
4. **« + » au survol** : en bas, à droite, et entre deux lignes ou deux colonnes. La nouvelle prend la taille de sa voisine et le tableau grandit.
5. **Poignées** à six points au survol d’une ligne ou d’une colonne : un clic la choisit entière, un glisser la déplace, Suppr la retire, Ctrl+D la double juste après.
6. **Clic droit dans une cellule** : insérer au-dessus, au-dessous, à gauche, à droite ; dupliquer ; supprimer ; vider ; fusionner.
7. **Choisir.** Premier clic : tout le tableau. Second clic : la cellule. Double-clic : la saisie, dès le premier coup. Ctrl+clic ajoute une cellule, Maj+clic une plage. Un clic sur un trait choisit le tableau.
8. **Mettre en forme les seules cellules choisies** : police, taille, gras, italique, souligné, couleur du texte, alignement. Ctrl+B compris. Le résultat se voit sur le tableau et dans les exports. La première ligne n’est en gras que si on le demande.
9. **Coller une plage** de tableur dans une cellule la répartit à partir de là, avec les lignes et colonnes qui manquent. Quand un collage dépasse les limites, « Coller en grille » reste visible, éteint, avec la raison.
10. **Dupliquer un tableau** place la copie à droite, à 28 px. **Copier vers un autre tableau** garde le type des colonnes.

## Où ranger les tailles

**Aucun contrat nouveau.** Fonds et fusions sont déjà dans `points`, où une entrée hors de la grille est ignorée (`src/table-style.ts`, 5). Largeur de la colonne `c` : `x = (9000 + c) × 256 + 1`, `y` = largeur. Hauteur de la ligne `l` : `x = (9100 + l) × 256 + 1`. Taille automatique arrêtée : une entrée de plus à l’adresse 9200.

**Vérifié le 22 décembre 2026**, par un essai : `operationInput` accepte ces points dans la version actuelle comme dans `856a63a`, alors qu’un champ inconnu est refusé par les deux ; la version actuelle dessine le tableau comme s’ils n’existaient pas. Limite : si une ancienne page change un fond, elle réécrit `points` sans les tailles, et les colonnes redeviennent égales. Cela ne peut arriver que pendant la mise à jour.

## Où dans le code

- `layoutTable` (`src/table-style.ts`, 208) divise la boîte en parts égales ; canevas et exports la lisent tous. `writeTableStyle`, `reorderTableStyle`, `mergeCells` et `splitCells` doivent porter les tailles.
- `changeRows`, `changeColumns` et `structure` (`src/object-bar/TableControls.tsx`, 55 à 68) savent insérer, retirer et réordonner : les poignées et le menu les appellent.
- Texte d’exemple : `parseTableText` (`server/table-text.mjs`, 19) le rend pour tout tableau sans texte. Écrire des lignes vides à la création.
- Clics : `tableCellAt` (`src/Canvas.tsx`, 772), appelé en 6 752 et 7 239 ; `src/table-cells/TableCellLayer.tsx`.
- Mise en forme : `server/board-rich-table-cells.mjs` et `src/TableEditor.tsx` connaissent le texte riche d’une cellule. Plage collée : `pasteRange` (`src/TableEditor.tsx`, 754).
- Copie : décalage de 28 px dans `server/store.mjs` (4 583) ; types de colonnes absents de `ClipboardScene` (`src/clipboard.ts`), alors que `writeTableCellSidecars` (`server/store.mjs`) sait les écrire. Le lot 19 en a besoin aussi : le premier des deux qui passe le fait.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Tailles dans `points` | Champ nouveau, table nouvelle | Aucun gel de la mise à jour continue, retour arrière sans perte de contenu. |
| Le premier clic choisit le tableau, malgré la référence interne | Écrire au premier clic | La note de version de décembre 2025 est plus récente que la page d’aide et le dit clairement. |
| La taille se calcule chez la personne qui écrit et part avec le texte | La recalculer partout à l’affichage | Deux navigateurs mesurent un texte différemment : le tableau changerait de taille d’un poste à l’autre. |
| Limites gardées : 24 lignes, 10 colonnes, 8 192 caractères | Les relever | Une version plus ancienne refuserait le tableau. À relever avec un contrat, dans le lot 38. |
| Une fusion garde les textes des quatre cellules | N’en garder qu’un, comme chez Mural | Rien ne se perd. Écart voulu. |

## Vérifier

- Traits, bords et coins tirés à 25, 100 et 400 %, avec cellules fusionnées, tableau dans une zone, tableau verrouillé, au doigt à 390 px.
- Texte long, une ligne vide, dix lignes, un mot de 60 lettres. Taille automatique arrêtée puis remise.
- Insérer, déplacer, doubler, supprimer une ligne et une colonne au milieu d’une fusion, avec fonds, formats, types et formules : chaque élément suit sa cellule. Une seule annulation par geste.
- Deux personnes : l’une tire un trait pendant que l’autre écrit.
- PNG, SVG, PDF, PowerPoint, CSV, Excel, aperçu de l’accueil, tableau intégré : mêmes tailles qu’à l’écran.
- Bascule : écrire des tailles, revenir à la version précédente, puis à celle-ci.
- Tests existants des tableaux verts. Écrans regardés. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
