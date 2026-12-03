# Tâches — Images PNG embarquées dans Visio

Entrées [spécification](spec.md), [plan](plan.md), [données](data-model.md), [contrat](contracts/import.md) et [recette](quickstart.md).

## Phase 1 — Préparation

- [x] T001 Vérifier le point de départ de la recette rouge dans `tests/browser/visio-import.spec.mjs` et conserver la preuve de l’échec sur l’objet image absent, avec création et objets de référence réussis.

## Phase 2 — Prérequis partagés

- [x] T002 [P] Conserver l’URI brute dans `src/office-package-xml.ts`. Livrer la donnée requise par [Référence de partie image](data-model.md) (`id`, `type`, `path`, `contentType`) via le résolveur et la déclaration existants. Préserver la classification des relations de tous les importeurs.
- [x] T003 [P] Préparer la lecture bornée du PNG statique dans `src/visio-images.ts`. Respecter [Partie traitée](data-model.md) (`path`, `width`, `height`, `animated`, `url`). Contrôler signature, cadrage des blocs, animation, dimensions et flux des pixels avant conversion avec `src/board-files.ts`. Préserver les plafonds et comportements PowerPoint.

## Phase 3 — US1 · Retrouver l’image et le dessin sur le tableau (P1)

Le parcours est testable à partir d’un dessin synthétique contenant un PNG lisible et de ses variantes. Le tableau individuel et le tableau issu d’un lot conservent le même objet après création et rechargement.

### Tests du parcours

- [x] T004 [P] [US1] Adapter `tests/browser/fixtures/visio.mjs` et `tests/browser/visio-import.spec.mjs` pour couvrir la recette positive, la priorité de visibilité, les proportions incompatibles, l’animation et les rejets de cible, de type ou de contenu. Réutiliser la vérification d’absence de requête de création et de récupération externe.
- [x] T005 [P] [US1] Étendre le test de lot dans `tests/browser/board-batch-import.spec.mjs` avec un PNG persistant et un VSDX invalide simultanément. Vérifier l’aperçu du fichier valide, l’absence d’aperçu pour l’autre, l’absence de création avant retrait, puis la création, le rejeu et la lecture autorisée.
- [x] T006 [US1] Prouver les bornes par côté et par bitmap, le cumul par cible canonique et le comptage des occurrences dans les octets de scène. Ajouter les témoins ciblés dans `tests/browser/visio-import.spec.mjs` ou tester les calculs isolément avec des seuils bas pour éviter des fixtures lourdes.

### Implémentation du parcours

- [x] T007 [US1] Reconnaître la forme bitmap étrangère visible dans `src/visio-scene.ts`. Calculer [Image dans la scène](data-model.md) (`id`, `layer`, `x`, `y`, `w`, `h`, `path`), en appliquant visibilité et placement avant d’ouvrir le média. Exiger l’URI d’image exacte sur les candidats éligibles.
- [x] T008 [US1] Dans `src/visio-scene.ts`, contrôler le PNG, son rapport et les budgets avant décodage. Enchaîner la conversion native avec contrôle d’annulation et mémoriser le résultat par cible. Produire [Objet natif](data-model.md) (`id`, `type`, `x`, `y`, `w`, `h`, `layer`, `frameParentId`, `url`). Compter chaque occurrence dans la taille UTF-8 d’[Aperçu ou import](data-model.md) (`objects`) avant rendu.
- [x] T009 [US1] Faire appliquer le plafond individuel par la lecture appelée dans `src/OfficeBoardImport.tsx` et passer le plafond par dessin du lot depuis `src/DiagramBatchImport.tsx`. Préserver la limite de requête, la préparation locale et l’aperçu de première page. Actualiser le texte d’aide Visio.

## Phase 4 — Vérifications transversales

- [x] T010 Exécuter [quickstart.md](quickstart.md) et conserver les résultats par moteur pour l’import Visio individuel, le lot et PowerPoint.
- [ ] T011 Faire relire l’implémentation et ses preuves en indépendant, vérifier la [checklist](checklists/requirements.md) et consigner les limites réelles de la recette dans `docs/quality/product-recipe.md`.

## Dépendances et ordre d’exécution

- T001 établit le point de départ. T002 et T003 sont indépendantes.
- T004 et T005 peuvent avancer en parallèle pendant les prérequis, avec des fichiers de test distincts. T006 suit la définition du calcul testé.
- T007 dépend de T002. T008 dépend de T003 et T007. T009 dépend de la préparation complète de T008.
- T010 attend les scénarios et l’implémentation. T011 attend les résultats.

## Stratégie d’implémentation

Faire passer le témoin individuel en conservant les rejets existants, puis vérifier les omissions et budgets. Brancher le seuil par dessin du lot et confirmer les garanties de création et de lecture. Terminer avec les régressions Office et la relecture.

## Extension JPEG

- [x] T012 Ajouter les témoins synthétiques baseline, avec orientation 6 et miroir, et écrire les régressions avant le code. Couvrir les erreurs de type, relation, troncature et EXIF, les plafonds, l’omission progressive et la cible répétée.
- [x] T013 Vérifier les marqueurs et dimensions JPEG et lire l’orientation EXIF primaire sans dépendance. Préserver la validation PNG. Réutiliser le budget cumulé, le cache et la conversion des images du tableau.
- [x] T014 Étendre les parcours existants par type de partie. La recette vérifie aperçu, orientation, création, rechargement, blocage du lot et absence de publication pendant la préparation.
- [x] T015 Conserver les 10 tests Node et les 30 cas navigateur réussis, répartis entre Chromium, Firefox et WebKit, avec les régressions PNG et PowerPoint. La relecture confirme que les profils JPEG omis sont filtrés avant le décodage. [Recette](../../docs/quality/product-recipe.md#import-des-pages-visio) · [Rapports navigateur](../../.local/jpeg-navigateurs-ec016ef88470/resume.json) · [Node](../../.local/visio-jpeg-regressions-node.log)
