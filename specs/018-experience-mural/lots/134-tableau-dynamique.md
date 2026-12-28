# Lot 134 · T153 — Tableau dynamique au niveau de Mural (1.0.6)

**But.** Types de colonnes, choix réglables et vues comme dans Mural, puis la mise en forme d’un mot dans une cellule. Aucun changement de schéma.

**État.** K3, K12, K13 et K62 faits. K47, K48 et K72 non commencés, voir « Reprise ».

## Fait

| Point | Ce qui change |
|---|---|
| K3 | Types Paragraphe, Nombre, Choix multiple et Adresse web. Changer de type ne récrit jamais une valeur ; un type qui ne lirait pas une valeur reste grisé, avec le nombre de cellules en cause. |
| K12 | « Régler les choix… » : ajouter, renommer (les cellules et les filtres suivent), colorer, ranger, supprimer. Un choix utilisé ne se supprime pas : le volet dit à quelles lignes. |
| K13, K62 | Plusieurs vues « Tableau » et « Colonnes » : ajouter, renommer, dupliquer, déplacer, supprimer. Chacune a son regroupement, son tri, ses filtres et ses colonnes masquées. |

![Types de colonnes](134/types.png)
![Choix d’une colonne](134/choix.png)
![Réglages d’une vue](134/reglages.png)
![À 390 px](134/telephone.png)

## Rangement et compatibilité

- Un JSON versionné dans `points`, à partir de l’adresse 40000 : `server/table-extras.mjs`. Il suit donc copie, modèle, bibliothèque, versions et archive JSON comme les autres réglages. Un bloc d’une version plus récente est gardé tel quel.
- Une page 1.0.5, membre ou visiteur, voit du texte à la place des types neufs. Ce qu’elle récrit garde les réglages : le serveur les lui rend, chacun avec sa colonne (`keepTableExtras`).
- Le `snapshot` annonce `tableColumns` ; sans lui, la page n’offre rien de neuf.
- À deux, une page dit sur quel état elle a calculé ses réglages (`expectedTableExtras`) ; dépassé, l’envoi est refusé dans la transaction, puis recalculé.
- **Retour à la 1.0.5** : aucune valeur de cellule ne se perd. Les réglages neufs restent tant que personne ne change le style du tableau ; une page 1.0.5 face à un serveur 1.0.5 récrit `points` sans eux. Pour l’éviter, la 1.0.5 devrait garder les points d’adresse 40000 et plus : décision à prendre avant sa publication.

## Décisions prises en autonomie

- « Tableau », la première vue, montre toujours tout et ne se supprime pas : c’est elle qu’affiche la 1.0.5. Regroupement et filtre se règlent dans une vue ajoutée. Retour : `overlayView`.
- Une vue « Tableau » ajoutée défile dans le cadre au lieu de l’agrandir : le cadre est le même pour tous.
- Un choix multiple s’écrit « a, b » dans la cellule, lisible en CSV, Excel et 1.0.5. Un nom de choix y est donc refusé avec une virgule.
- Un choix utilisé se refuse à la suppression plutôt que de vider des cellules.
- Un visiteur écrit dans les cellules mais ne règle ni types neufs, ni choix, ni vues.

## Limites

- Un tableau a 100 lignes et 26 colonnes au plus, limite antérieure : « 5 000 lignes » ne s’applique pas au tableau dynamique et n’a pas été mesuré.
- Limites : 12 vues, 40 choix réglés par colonne, environ 6 000 octets de réglages par tableau.
- La couleur d’un choix colore la cellule de « Tableau ». Une cellule à plusieurs choix n’y est pas colorée ; elle l’est dans une vue ajoutée.
- L’export CSV et Excel donne le tableau entier, pas la vue. Une image ou un PDF montre la vue regardée. PowerPoint et bibliothèque : pas d’essai propre à ce lot.
- L’aide publique de Mural a refusé la lecture automatique (401) : seule `reference-mural.md` a servi.

## Relecture

`enterprise-reviewer`, douze constats dont trois bloquants : saisie d’une vue ajoutée écrite dans la ligne d’un autre après un tri, réglages effacés par une page visiteur 1.0.5, date incomplète effacée. Tous corrigés ; la plupart ont leur essai.

Seconde relecture, sur les corrections : huit constats, dont un bloquant (colonne supprimée pendant une saisie : la page tombait) et cinq importants (texte refusé perdu, envoi rejoué appliqué deux fois, deux gestes rapides pris pour un conflit, reprise manquante, filtre ignoré en silence). Tous corrigés. Ces dernières corrections n’ont pas eu de troisième relecture. Sans essai propre : l’annulation d’un réglage croisée avec celui d’un autre, la reprise sur un tableau aux mots mis en forme, le réglage de filtre rapproché.

## Reprise : K47, K48, K72

1. Le canevas sait déjà peindre des mots mis en forme (`drawTable`, `richCells`) et le serveur les enregistre (`expectedTableFields`, `cellFormats`, `src/table-cells/cell-word-formats.ts`). Il manque la commande sur les mots choisis dans `CellTextBar` et l’affichage dans la zone de saisie.
2. Un mot mis en forme exige des identifiants de lignes et de colonnes (`tableFields`, `tableRowLayout`), absents d’un tableau simple : les créer au premier mot, dans la même écriture.
3. Dans `followCellWords`, seule une colonne `kind === 'text'` garde ses mots.
4. K72 n’a pas été réessayé. Geste : type Date donné dans Propriétés, enregistré, puis gras ou lien sur un mot dans ce volet.
5. `TableGrid` et `TableLanes` devront montrer ces mots eux aussi.

## Contrôles

Sur la branche commune fusionnée (`18ba035e`) :

- Suite produit entière : 4 216 essais, 4 151 réussis, 58 ignorés, 7 échecs. Cinq sont les écarts déjà attendus. `draft-history` (« des dates collées ») échouait aussi sur la branche commune sans ce lot, et réussit depuis. `pod-trials` a échoué une fois dans la suite entière et réussi deux fois seul.
- `table-column-views` (11 parcours), `dynamic-table` et `dynamic-table-exports` : trois moteurs, 108 sur 108.
- Quatorze autres fichiers de parcours sur les tableaux : Chromium seul, 116 sur 116. La suite navigateur entière est laissée à la CI.
- « Rouge sans le code » non rejoué essai par essai : les gestes n’existent pas avant ce lot. L’ordre des choix, Échap dans le volet et le menu couvert par la vue ont été vus en échec avant leur correction.
- `scripts/texts.mjs check` signale deux « Égj » dans `src/Canvas.tsx`, antérieurs à ce lot.
- Refusionné ensuite avec `cefa85d1` : types, essais produit des tableaux, visiteurs, langues et direct (313 réussis, 8 ignorés, aucun échec) et les trois fichiers sous trois moteurs (108 sur 108) rejoués. La suite produit entière ne l’a pas été.
