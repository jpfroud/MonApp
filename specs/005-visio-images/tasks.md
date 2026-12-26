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
- [ ] T011 Faire relire l’implémentation et ses preuves en indépendant, vérifier la [checklist](checklists/requirements.md) et consigner les limites réelles de la recette dans `docs/interne/journal-des-essais.md`.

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
- [x] T015 Conserver les 10 tests Node et les 30 cas navigateur réussis, répartis entre Chromium, Firefox et WebKit, avec les régressions PNG et PowerPoint. La relecture confirme que les profils JPEG omis sont filtrés avant le décodage. [Recette](../../docs/interne/journal-des-essais.md#import-des-pages-visio) · [Rapports navigateur](../../.local/jpeg-navigateurs-ec016ef88470/resume.json) · [Node](../../.local/visio-jpeg-regressions-node.log)

## Extension JPEG progressif

- [x] T016 Étendre FR-007, la recette et les oracles Node et navigateur avant le code. Couvrir un vrai progressif couleur et monochrome, une anomalie de scan tardif, la troncature, les exclusions, le cache et le budget.
- [x] T017 Autoriser le SOF2 Huffman 8 bits mono ou trois composantes dans le filtre Visio du profil et faire passer les tests ciblés. Conserver le validateur partagé et les limites.
- [x] T018 Qualifier sur Chromium, Firefox et WebKit la conversion d’orientation, l’aperçu, le rechargement, le lot et les régressions PNG/PowerPoint. Avant le contrôle DQT, les 39 parcours passent en série sur la dérivée de recette sans SDK média, 13 par moteur, sans répétition. [Reçu navigateur](../../.local/jpeg-prog/navigateurs-b258a8b5d2c0/recu.json) · [Provenance du build](../../.local/jpeg-prog/memoire/derivee-provenance.json)
- [ ] T019 Décider de la borne progressive avant intégration à partir des 36 conversions Windows de la dérivée de recette. Les 35 mesures attribuables au navigateur isolé montrent une hausse du pic privé. Un relevé Chromium à 60 Mpx est écarté pour un descendant illisible. La revue indépendante confirme la portée de cette mesure. [Protocole](../../.local/jpeg-prog/memoire/README.md) · [Mesures](../../.local/jpeg-prog/memoire/SYNTHESE.json)

- [x] T020 Vérifier la stabilité DQT des composantes progressives dans le lecteur Visio. Accepter une redéfinition identique et la réutilisation légale, couvrir le premier SOS couleur partiel et conserver les politiques de couverture et de rejeu PDF. [Tests ciblés](../../.local/jpeg-prog/vert-dqt-portee.log) · [Décodage témoin](../../.local/jpeg-prog/decodage-couleur-dqt.json)
- [x] T021 Rejouer les trois moteurs avec le contrôle DQT Visio final et le témoin couleur à premier scan partiel, puis mesurer séparément l’effet d’un remplacement rapide pendant la promesse native de décodage. Les 39 parcours passent. Sous Chromium, les trois remplacements affichent le seul dernier aperçu sans requête de création. Le banc obtient cinq mesures attribuables sur six. [Rejeu final](../../.local/jpeg-prog/navigateurs-dqt-350d89af0bf0/recu.json) · [Mesure du remplacement](../../.local/jpeg-prog/memoire/remplacement-01/RECU.json)
- [x] T022 Reproduire le chevauchement de conversions de bitmap Visio en contrôle unitaire, puis le bloquer avec un créneau commun aux deux points d’entrée de l’onglet. Vérifier annulation avant acquisition et passage de main après rejet. La revue indépendante confirme le créneau réservé pendant le transfert. [Rouge](../../.local/jpeg-prog/rouge-conversions.log) · [Vert](../../.local/jpeg-prog/vert-conversions-final.log)
- [x] T023 Rejouer le remplacement et le passage individuel vers lot dans le navigateur. Les 42 parcours passent sans répétition sur la dérivée de recette sans SDK média, 14 par moteur. Les six mesures de parcours aboutissent, dont quatre attribuables en mémoire native. Les trois remplacements ont 0 ms de chevauchement de promesse. [Navigateurs](../../.local/jpeg-prog/conversions-504b76d4b76b/recu-navigateurs.json) · [Mémoire](../../.local/jpeg-prog/conversions-504b76d4b76b/recu-remplacement.json)
- [ ] T024 Mesurer le pic de préparation et le temps d’accès à l’aperçu sur les appareils cibles de l’import Visio. Conserver les données de repos, de conversion et de retour après fermeture, puis décider de la borne progressive avec T019.

Preuve Node 24.22.1 sur le worktree isolé. Le premier passage reproduit l’omission systématique du SOF2 sur les cas admis ou hors budget. Le second passe les trois tests Visio et les quatre tests du validateur JPEG de couverture. Les décodeurs utilisés dans les tests de budgets sont des doublures locales. Les 39 cas navigateur vérifient ensuite la conversion réelle et le lot. Le banc natif montre une hausse d’environ 100 Mio à 20 Mpx sous Chromium et Firefox. La borne reste à décider dans T019.
