# Lot 01 · Les zones prennent leur contenu

**But.** Dans le navigateur, une zone se comporte comme dans la [référence, section 6](../reference-mural.md#6-zones). Aujourd’hui un objet créé dans une zone n’y est pas rattaché : la zone se déplace sans lui.

**Déjà fait (`02d875b`).** Le serveur accepte le lot atomique `op-batch-area` (2 à 600 opérations, message `{ type, id, draftScope, operations }`) et l’annonce par `areaBatches`. Voir `server/area-batch.mjs` et `tests/product/area-batch.test.mjs` :

- `create` d’une zone libre ; `update` limité à `x`, `y`, `w`, `h`, `frameParentId`, avec `expectedFrameLayout: { x, y, parentId }` obligatoire ; `delete` d’une zone, une fois vidée dans le même lot.
- Un objet qui change de zone dans le lot n’a pas à suivre le déplacement de la zone.
- Le lot arrive aux autres navigateurs en un seul message `ops`.

## Comportement attendu

1. **Prendre.** Une zone libre et déverrouillée prend les objets libres, déverrouillés, entièrement à l’intérieur : créés dedans, déposés (seuls, en groupe ou en sélection mêlée), présents quand la zone est créée, déplacée ou agrandie. La plus petite zone gagne. Un groupe entre en entier ou pas du tout. Un objet sorti quitte la zone.
2. **Emporter.** Déplacer une zone emporte son contenu et les zones imbriquées. Au début du geste, les objets libres déjà posés dans la zone partent avec elle, même s’ils n’étaient pas rattachés (anciens tableaux, visiteurs).
3. **Montrer.** Pendant le geste : contour bleu de la zone de destination, objets pris teintés en bleu, barre d’objet estompée.
4. **Supprimer.** Une fenêtre propose « Zone seule », « Annuler », « Zone et son contenu » (rouge). Une zone vide se supprime directement.
5. **Annuler.** Chaque geste est une seule étape d’historique, dans les deux sens. Annuler « zone seule » recrée la zone puis rattache ; annuler une création détache tout puis supprime.
6. **Commander.** Les objets d’une zone libre gardent toutes leurs commandes, dont l’alignement. Seules les notes d’une zone en grille en perdent.
7. **Lire.** Les zones sont peintes et exportées par niveau d’imbrication. Le titre d’une nouvelle zone est plus grand et en gras (24, contre 14 aujourd’hui).

## Décisions

- Sans `areaBatches` (serveur précédent, hors ligne) : comportement actuel, sans rattachement.
- Ne prennent pas de zone parente : les lignes attachées aux deux bouts, les nœuds de carte mentale, les copies liées. Une ligne dont les deux bouts sont dans la zone est pourtant exportée et copiée avec elle (`frameContentSelection`).
- Un objet verrouillé reste en place s’il est libre ; membre de la zone, il bloque le déplacement avec le message existant. Une zone verrouillée ne prend rien.
- Une forme reliée créée depuis un objet de zone reçoit `frameParentId` si la zone la contient entièrement (accepté par `server/connected-shape.mjs`).
- Supprimer une zone imbriquée « seule » donne son contenu à la zone du dessus.
- Un geste avec `Ctrl` garde le parent actuel, comme aujourd’hui.

## Où

- `src/frame-layout.ts` : `frameDropParent`, `selectionFrameDropParents`, `frameMoveSelection` (un groupe partagé avec l’extérieur doit suivre au lieu d’échouer), `frameContentSelection`, `parentAreaRoots`. Y mettre les fonctions pures d’absorption et de création, avec leurs tests.
- `src/Canvas.tsx` : `prepareFrameMove`, `canDropFrameObject` (refuse zones, objets pivotés, liaisons), `observeFrameSelection` (renonce dès qu’un membre est une zone ou un objet pivoté), `dropFrameSelection`, `dropFrameObject`, `moveSelection`, `prepareMove`, les validations de déplacement, de redimensionnement et de création dans `finishPointer`, `resizeSelectedFromKeyboard`, `MAX_INTERACTION_CHANGES` (200, à porter à 600 pour une zone).
- `src/App.tsx` : `SyncState` et lecture de `snapshot` (à côté de `lineEndRelease`), `atomicBatchMessage`, `dispatchPending`, `enqueueOperations` (un lot exige aujourd’hui un seul `kind`), `HistoryEntry` et `invertOperation`, `staleLayoutHistoryCodes`, `removeSelected` (refuse une zone pleine), `enqueueCanvasOperation`, `insertCanvasObject`, `insertContextSticky`, insertion d’images, de diagrammes et de documents.
- Conditions à lever ou à réserver aux grilles : `alignmentAvailable` (exige aucun parent), `isDirectObjectLockTarget`, copies de tableau, `canCropImage`, `canClusterNotes`. À exclure pour les notes de grille, que le serveur refuse : ordre des plans, conversion, verrou par lot.
- Ordre de peinture : `orderObjects` dans `src/canvas-object-style.ts`, puis vérifier `src/board-svg.ts`, `src/board-visio-export.ts`, `src/board-pptx-editable-scene.ts`, `src/board-accessibility.ts`.
- Plan de présentation : `presentationOutlineSource` et `server/presentation-outline.mjs` (`eligibleRoot` exige aucun parent). Regarder ce que devient une étape dont l’objet entre dans une zone.

## Vérifier

- Tests produit des fonctions pures : imbrication, groupe, verrou, objet pivoté, limite de 600, annulation.
- Un parcours navigateur par point ci-dessus, dont un avec un second navigateur qui regarde, et un avec un serveur sans `areaBatches`.
- Parcours existants à adapter : `sticky-frame-drop`, `frame-hierarchy`, `parent-area`, `outline-nesting`, `auto-grid-area`, `frame-appearance`, `frame-image-export`, `drawio-page-insert` (message « jusqu’à 200 objets »).
- Fluidité : déplacer une zone de 600 objets sans saccade visible.

## Résultat

**Fait.** Les sept points sont dans le navigateur. Fonctions pures dans `src/frame-layout.ts` et `src/board-areas.ts`, geste dans `src/Canvas.tsx`, historique et suppression dans `src/App.tsx`, fenêtre dans `src/board-shell/AreaRemovalDialog.tsx`. S’y ajoutent :

- le regroupement de notes accepte celles d’une zone libre, et son annulation rend chaque note à la sienne ;
- un post-it ou un texte garde son étape du plan de présentation quand une zone libre le prend ;
- une zone recréée reprend les objets qu’elle entoure, même si leur suppression est sortie du journal (100 entrées) ; un objet dont la zone a disparu reste sur le tableau, sans zone ;
- le titre des zones n’est plus rogné et le volet du plan n’est plus écrasé à 1280 × 720.

**Contrôles passés.** `pnpm check`, `pnpm build`, suite produit : 1 948 tests, 1 890 réussis, 0 échec, 58 ignorés (déjà avant le lot). Parcours : `area-content` (10, dont second navigateur, serveur sans `areaBatches`, retour de 233 objets et zone de 600 : 16,7 ms par image, médiane et 95e centile, sur ce poste) et les huit parcours à adapter. Relecture indépendante du diff : deux constats bloquants et quatre importants, corrigés et testés, sauf le collage enrichi, corrigé sans parcours dédié.

**Écarts restants.**

- Au-delà de 200 objets, « Zone et son contenu » supprime un par un. L’annulation rend tout en une étape, mais un refus au milieu peut laisser une suppression partielle.
- Redimensionner un objet ordinaire ne change pas sa zone. Une zone collée ou dupliquée ne prend les objets déjà présents qu’à son prochain déplacement.
- Une copie enrichie glissée avec Alt dans une autre zone n’y entre pas : le serveur la compare à sa source.
- Une zone en grille n’a jamais de zone parente : elle ne suit pas la zone libre où elle est posée. La zone créée par un regroupement naît à la racine.
- Avec une sélection mêlée, « Zone seule » ne supprime que les zones ; la fenêtre le dit.
- Une annulation demandée avant l’accusé du serveur est ignorée. Une zone épinglée qui entre dans une zone non épinglée quitte encore le plan.
- Les commandes d’ordre des plans et l’aperçu des copies liées ignorent les niveaux. Les pages importées gardent un titre de 14.
- Des textes affichés disent encore « cadre » (regroupement, présentation, export CSV, messages du serveur).
- Sans parcours navigateur : forme reliée créée dans une zone, geste avec `Ctrl`, ordre de peinture dans chaque export. Les règles sont testées côté produit ; l’ordre ne l’est que dans la fonction commune `orderObjects`, pas dans les fichiers exportés.
- Parcours touchés seulement pour un libellé, rouges à l’identique avant le lot (ils visent l’ancienne interface), donc au lot 02 : `breakout-navigation-lock`, `canvas-container-navigation`, `pictogram-picker`, `wireframe-components`. Aussi rouges : `zone-palette`, `note-clusters`, `note-color-clusters`, `canvas-clusters-direct`.
