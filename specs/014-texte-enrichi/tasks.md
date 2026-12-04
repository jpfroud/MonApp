# Tâches · Texte enrichi sur le canevas

Les codes A01–A10 renvoient à la [recette](acceptance.md). Le [modèle](data-model.md) est la référence pour les limites et clés de validation. Les fichiers ci-dessous sont les points d’intégration proposés. Qualifier une tranche sur l’artefact exact avant de déclarer ses exigences acquises.

## Fondations

- [x] T001 Préparer des fixtures de texte canonique, graphèmes, plages mixtes, longueurs limites et données historiques dans `tests/product/board-rich-text.test.mjs`. Figer le [modèle](data-model.md#texte-et-représentation-de-format) et le refus intégral avant le rendu. A01, A06, A10.
- [x] T002 [P] Sélectionner les trois familles distribuées et leurs variantes servies localement. Épingler inventaire, licences et métriques des formats de fonte dans `public/fonts/`, `public/licenses/` et les vérifications de construction existantes. A01, A08.
- [x] T003 Mettre en place le codec partagé, la garde de portée/incarnation et les états de reçu dans `server/board-rich-text.mjs`, `server/validation.mjs`, `server/store.mjs`, `server/live.mjs` et `src/model.ts`, suivant le [contrat](contracts/editing.md#autorisation-et-comparative). Couvrir droit concurrent, écriture ancienne non marquée, rejeu identique et borne UTF-8 dans `tests/product/board-rich-text-runtime.test.mjs`. A05, A09, A10.
- [ ] T004 Mettre les formats hors du JSON historique via les [tables additives](data-model.md#persistance-et-transport) et protéger les écritures anciennes via la [garde SQLite](contracts/editing.md#compatibilité-du-volume). Éprouver suppression, restauration, remplacement, jetons, import et projection publique dans `server/store.mjs` et `tests/product/board-rich-text-runtime.test.mjs`. La qualification Linux réelle reste T018. A05, A09.

## US1 · Mettre en forme une sélection

- [x] T005 [US1] Construire la projection de segments, mesures et style hérité dans `src/board-rich-text-layout.ts`, avec un cache borné et un oracle de rendu partagé. Brancher le rendu riche dans `src/Canvas.tsx` avec les métriques et styles de `src/sticky-text-layout.ts` et `src/canvas-object-style.ts`, en gardant le calcul de taille automatique côté client. A01, A10.
- [ ] T006 [US1] Raccorder la sélection et les commandes de famille, gras, italique, soulignement et barré sur post-it, texte libre et titres dans `src/App.tsx`, `src/Canvas.tsx` et le composant d’édition ciblé. Exercer zoom, IME, toucher, choix de défaut multi-objets, annulation et rétablissement dans `tests/browser/canvas-rich-text.spec.mjs`. A01, A02, A05.
- [x] T007 [US1] Livrer une première verticale avec import/export natif et la scène confirmée sous la capacité correspondante. Le candidat `0b6f656` passe les scénarios de [sélection](../../tests/browser/canvas-rich-text.spec.mjs) et d’[archive native](../../tests/browser/board-rich-text-native-archive.spec.mjs) sur les trois moteurs. Le [test produit](../../tests/product/board-rich-text-native-archive.test.mjs) couvre le rejeu, les droits et les refus atomiques. Ces preuves portent sur la sélection, la synchronisation et le fichier natif des post-it et du texte libre dans A01, A05, A08 et A09. Les autres sorties et la qualification de l’ancienne image restent à exercer.
- [ ] T008 [P] [US1] Étendre le parcours à la forme, au nœud de carte mentale et aux surfaces de la [matrice](plan.md#surfaces-et-ordonnancement) dans `src/App.tsx`, `src/Canvas.tsx` et `src/TableEditor.tsx` avec les garde-fous du domaine. Vérifier la stabilité des identifiants de cellules et les droits des grilles liées. A07.

## US2 · Structurer des listes

- [x] T009 [US2] Gérer la projection des compteurs, ruptures, retraits et continuations dans `src/board-rich-text-layout.ts` et le validateur partagé, avec refus des références hors [modèle de liste](data-model.md#texte-et-représentation-de-format). Couvrir les transformations en tests Node. A03, A10.
- [x] T010 [US2] Raccorder les commandes clavier et le collage externe borné des listes sur les post-it et le texte libre dans `src/Canvas.tsx` et les transformations de liste. Les [scénarios navigateur](../../tests/browser/canvas-rich-text.spec.mjs) exercent les deux types, trois niveaux, les continuations, la sortie de focus, les marqueurs documentés et le collage Markdown. La composition et le saut de ligne logiciel sont simulés sur chacun des trois moteurs. Le clavier physique IME, l’alignement du caret pendant la frappe et les autres surfaces gardent leurs propres critères A02 et A07. [Saisie des listes](https://support.mural.co/s/article/Update-text-formatting) · [Collage dans les zones de texte](https://support.mural.co/s/article/add-text-to-your-canvas)

## US3 · Poser un lien sur des mots

- [x] T011 [US3] Raccorder application, édition et retrait sur les post-it et le texte libre au [contrat de lien](contracts/editing.md#autorisation-et-comparative). Les tests `tests/product/board-rich-text-link-runtime.test.mjs`, `tests/product/board-rich-text-runtime.test.mjs` et `tests/browser/board-rich-text-links.spec.mjs` couvrent les destinations distinctes, les états obsolètes, les URL refusées et l’absence de requête automatique. A04, A05.
- [ ] T012 [US3] Projeter les zones et la liste de liens accessibles depuis la scène confirmée dans `src/Canvas.tsx`, `src/App.tsx` et `src/VisitorBoard.tsx`, avec la politique de visibilité existante. Vérifier clic, clavier, toucher, glissement et suppression d’une seule destination dans `tests/browser/canvas-rich-text.spec.mjs`. A02, A04, A07.

## US4 · Conserver et transmettre

- [ ] T013 [US4] Brancher le fragment riche, la copie d’objet et la copie de style qui ne transporte ni texte ni liens dans `src/clipboard.ts`, `src/board-style-clipboard.ts` et le consommateur de collage dans `src/App.tsx`. Conserver les protections de réplication et éprouver refus total, remappage et texte brut de repli dans `tests/browser/canvas-rich-text.spec.mjs`. A06, A08.
- [ ] T014 [US4] Propager les formes autorisées dans la duplication, le format natif, les versions et les copies liées dans `server/store.mjs`, `server/board-batch-import-plan.mjs`, `server/board-synced-copies.mjs` et les points d’entrée de `src/App.tsx`. Tester texte canonique, retrait d’accès et restauration de scène, avec un cas où une destination ne doit pas être exposée. A05, A07–A09.
  - [x] T014a Conserver les formats de post-it et de zones de texte dans les objets dupliqués, copiés, collés ou coupés. Vérifier le refus atomique, la relecture depuis une seconde session, l’annulation, le rétablissement, le refus sur l’ancien protocole et les politiques de réplication. [Contrat de copie](contracts/editing.md#copier-dupliquer-et-couper-les-objets-enrichis) · [Recette navigateur](../../tests/browser/board-rich-text-copy.spec.mjs) · [Reçu du candidat](../../.local/RECU-2d2edb7.json)
- [ ] T015 [P] [US4] Adapter les sorties visuelles `src/Canvas.tsx`, `src/board-svg.ts` et `src/board-pdf.ts` aux [garanties](acceptance.md#sorties). Relire position et encre des styles, glyphes, retours de ligne et listes dans les sorties indépendantes du lecteur. A08.
- [ ] T016 [P] [US4] Élargir la projection éditable et déclarer les limites des sorties texte dans `src/board-pptx.ts` et `src/board-text-csv.ts`. Vérifier l’OOXML, les destinations, les profondeurs et le texte littéral. Rejouer les exports des documents publiés comme témoin historique. A08.

## Qualification

- [ ] T017 Faire relire codec, droits, liens, limites et écriture mixte. Exécuter typecheck, suites produit et trois navigateurs, puis comparer le rendu et la charge selon le profil actif. Enregistrer les références dans `specs/014-texte-enrichi/acceptance.md` et `docs/quality/product-recipe.md`. A01–A10.
- [ ] T018 Produire les deux images exactes, vérifier sauvegarde, refus de modification incompatible et relecture après retour dans `specs/014-texte-enrichi/acceptance.md`, puis vérifier les contrôles d’image et de dépendances applicables. A08–A10.

## Dépendances et jalons

T001 précède le codec et T002 peut avancer en parallèle. T003 et T004 précèdent toute capacité d’écriture annoncée. T005 précède T006. T007 constitue le premier aller-retour sur les deux types du jalon. Les protections T013–T016 applicables aux sorties annoncées font partie de ce jalon. T008 prépare les surfaces suivantes sans attribuer aux cellules un résultat de recette avant A07. T009 précède T010. T011 précède T012. Les voies de copie, d’export et de lecture passent leurs propres cas après chaque fonctionnalité renseignée. Les vérifications T017–T018 clôturent le périmètre complet.
