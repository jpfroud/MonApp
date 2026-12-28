# Lot 134 · T153 — Tableau dynamique au niveau de Mural (1.0.6)

**But.** Types de colonnes, choix réglables et vues comme dans Mural, puis la mise en forme d’un mot dans une cellule. Aucun changement de schéma.

**État.** Tous les points sont faits : K3, K12, K13, K62, K47, K48, K72 et A81.

## Fait

| Point | Ce qui change |
|---|---|
| K3 | Types Paragraphe, Nombre, Choix multiple et Adresse web. Changer de type ne récrit jamais une valeur ; un type qui ne lirait pas une valeur reste grisé, avec le nombre de cellules en cause. |
| K12 | « Régler les choix… » : ajouter, renommer (les cellules et les filtres suivent), colorer, ranger, supprimer. Un choix utilisé ne se supprime pas : le volet dit à quelles lignes. |
| K13, K62 | Plusieurs vues « Tableau » et « Colonnes » : ajouter, renommer, dupliquer, déplacer, supprimer. Chacune a son regroupement, son tri, ses filtres et ses colonnes masquées. |
| K47 | Gras, italique, code, couleur et lien sur les mots choisis d’une cellule, par la petite barre ou Ctrl+B et Ctrl+I. Un lien se corrige et se retire. Tout le texte choisi, ou rien : la commande vise la cellule, comme avant. |
| K48 | « * » puis une espace en début de ligne donne une puce. Entrée continue la liste, et la finit sur une puce vide. |
| K72, A81 | Les mots mis en forme se voient sur le tableau blanc et en PNG, SVG, PDF et PowerPoint. Cause : le canevas ne recevait jamais ceux d’un tableau ordinaire, seulement ceux d’une copie liée. Le geste exact du volet Propriétés n’a pas été rejoué. |

![Types de colonnes](134/types.png)
![Choix d’une colonne](134/choix.png)
![Réglages d’une vue](134/reglages.png)
![À 390 px](134/telephone.png)
![Mots mis en forme](134/mots.png)
![Liste](134/liste.png)

## Rangement et compatibilité

- Un JSON versionné dans `points`, à partir de l’adresse 40000 : `server/table-extras.mjs`. Il suit donc copie, modèle, bibliothèque, versions et archive JSON comme les autres réglages. Un bloc d’une version plus récente est gardé tel quel.
- Une page 1.0.5, membre ou visiteur, voit du texte à la place des types neufs. Ce qu’elle récrit garde les réglages : le serveur les lui rend, chacun avec sa colonne (`keepTableExtras`).
- Le `snapshot` annonce `tableColumns` ; sans lui, la page n’offre rien de neuf.
- À deux, une page dit sur quel état elle a calculé ses réglages (`expectedTableExtras`) ; dépassé, l’envoi est refusé dans la transaction, puis recalculé.
- **Retour à la 1.0.5** : aucune valeur de cellule ne se perd. Depuis `ee1a3213`, la 1.0.5 garde ce bloc quand un style change ; elle le perd si des colonnes changent de rang. Une page 1.0.4 l’efface toujours en changeant un style.
- **Mots mis en forme** : dans le même bloc, avec l’empreinte de leur texte. Si une page 1.0.5 change ce texte, les mots redeviennent ordinaires. Un tableau aux colonnes typées dans ses propriétés garde les siens sur le serveur, comme avant ce lot ; ils l’emportent dans leur cellule.

## Décisions prises en autonomie

- « Tableau », la première vue, montre toujours tout et ne se supprime pas : c’est elle qu’affiche la 1.0.5. Regroupement et filtre se règlent dans une vue ajoutée. Retour : `overlayView`.
- Une vue « Tableau » ajoutée défile dans le cadre au lieu de l’agrandir : le cadre est le même pour tous.
- Un choix multiple s’écrit « a, b » dans la cellule, lisible en CSV, Excel et 1.0.5. Un nom de choix y est donc refusé avec une virgule.
- Un choix utilisé se refuse à la suppression plutôt que de vider des cellules.
- Un visiteur voit tout et écrit dans les cellules, mais ne règle ni types neufs, ni choix, ni vues, ni mots mis en forme.
- La puce est un signe « • » écrit dans le texte : elle se lit aussi en CSV, Excel et 1.0.5. Un retrait automatique des lignes longues manque donc.
- Les mots vont dans `points` et non dans les identifiants de colonnes du serveur : ceux-ci figeaient le tableau à 24 lignes et fermaient l’écriture aux visiteurs.

## Limites

- Un tableau a 100 lignes et 26 colonnes au plus, limite antérieure : « 5 000 lignes » ne s’applique pas au tableau dynamique et n’a pas été mesuré.
- Limites : 12 vues, 40 choix réglés par colonne, environ 6 000 octets de réglages par tableau, mots mis en forme compris.
- Pendant la saisie, la cellule reste en texte simple. Les cartes de « Colonnes » et la ligne de titre n’ont pas de mots mis en forme.
- La couleur d’un choix colore la cellule de « Tableau ». Une cellule à plusieurs choix n’y est pas colorée ; elle l’est dans une vue ajoutée.
- L’export CSV et Excel donne le tableau entier, pas la vue. Une image ou un PDF montre la vue regardée. « PowerPoint modifiable » refusait déjà les tableaux.
- L’aide publique de Mural a refusé la lecture automatique (401) : seule `reference-mural.md` a servi.

## Relecture

`enterprise-reviewer`, douze constats dont trois bloquants : saisie d’une vue ajoutée écrite dans la ligne d’un autre après un tri, réglages effacés par une page visiteur 1.0.5, date incomplète effacée. Tous corrigés ; la plupart ont leur essai.

Seconde relecture, sur les corrections : huit constats, dont un bloquant (colonne supprimée pendant une saisie : la page tombait) et cinq importants (texte refusé perdu, envoi rejoué appliqué deux fois, deux gestes rapides pris pour un conflit, reprise manquante, filtre ignoré en silence). Tous corrigés. Les trois corrections restées sans essai en ont un.

Troisième relecture, neuve : dix constats, dont trois bloquants, tous dus aux identifiants de colonnes créés par le premier mot mis en forme (tableau figé à 24 lignes, annulation coupée, visiteurs empêchés d’écrire). Le rangement a été changé, ce qui retire la cause. Les autres sont corrigés : versions passées, ligne cachée, adresse écrite à côté d’un mot, lien à corriger, cellule récrite sans saisie.

## Contrôles

Sur la branche commune fusionnée (`18ba035e`) :

- Suite produit entière : 4 216 essais, 4 151 réussis, 58 ignorés, 7 échecs. Cinq sont les écarts déjà attendus. `draft-history` (« des dates collées ») échouait aussi sur la branche commune sans ce lot, et réussit depuis. `pod-trials` a échoué une fois dans la suite entière et réussi deux fois seul.
- `table-column-views` (11 parcours), `dynamic-table` et `dynamic-table-exports` : trois moteurs, 108 sur 108.
- Quatorze autres fichiers de parcours sur les tableaux : Chromium seul, 116 sur 116. La suite navigateur entière est laissée à la CI.
- « Rouge sans le code » non rejoué essai par essai : les gestes n’existent pas avant ce lot. L’ordre des choix, Échap dans le volet et le menu couvert par la vue ont été vus en échec avant leur correction.
- `scripts/texts.mjs check` signale deux « Égj » dans `src/Canvas.tsx`, antérieurs à ce lot.
- Refusionné ensuite avec `cefa85d1` : types, essais produit des tableaux, visiteurs, langues et direct (313 réussis, 8 ignorés, aucun échec) et les trois fichiers sous trois moteurs (108 sur 108) rejoués. La suite produit entière ne l’a pas été.
