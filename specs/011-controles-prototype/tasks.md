# Tâches · Contrôles interactifs de prototype

Entrées · [Spec](spec.md), [plan](plan.md), [recherche](research.md), [modèle](data-model.md), [contrat](contracts/prototype-controls.md) et [recette](quickstart.md).

Les tâches sont ordonnées par parcours. `[P]` indique des fichiers disjoints et des prérequis communs déjà satisfaits. Les preuves attendues utilisent des données synthétiques.

## Phase 1 · Préparation

- [x] T001 Vérifier les commandes et la base synthétique de `specs/011-controles-prototype/quickstart.md` avec `package.json`, `playwright.config.mjs` et les fixtures existantes. Relever le commit du candidat, le port isolé et les régressions prototype initialement vertes. A01–A08.

## Phase 2 · Validation et restauration communes

- [x] T002 [P] Dans `tests/product/prototype-layout.test.mjs`, ajouter les cas rouges de validation d’un objet complet, y compris marqueur inconnu, mauvais type ou forme, libellé vide ou trop long, conflit de destination et définition ancienne inchangée. FR-001, FR-008.
- [x] T003 [P] Dans `tests/product/prototype-runtime.test.mjs`, écrire le scénario rouge créer, effacer, récupérer, puis modifier le libellé. Après la récupération et sur une copie de version, refuser le patch invalide et la liaison concurrente sans changer la révision, puis accepter un libellé valide. Ajouter un patch de renommage d’une case verrouillée et une archive à lot invalide. FR-001, FR-008, FR-009.
- [x] T004 Déclarer la propriété facultative, son prédicat partagé et la validation complète dans `src/model.ts`, `server/validation.mjs`, `server/validation.d.mts` et `server/prototype-targets.mjs`. Appliquer le contrat de [`BoardObject.id`, `BoardObject.type`, `BoardObject.shape`, `BoardObject.prototypeControl`, `BoardObject.text`, `BoardObject.frameParentId` et `BoardObject.prototypeTargetId`](data-model.md#définition-dobjet). Les patches de marqueur sont refusés à l’entrée. FR-001, FR-008.
- [x] T005 Dans `server/store.mjs`, vérifier après fusion les invariants de [`BoardObject.type`, `BoardObject.shape`, `BoardObject.prototypeControl`, `BoardObject.text`, `BoardObject.frameParentId` et `BoardObject.prototypeTargetId`](data-model.md#définition-dobjet). Appliquer le verrou au renommage et la validation d’archive avant la première écriture. Conserver les gardes de sélection, de cadre, de comparaison de cible, de rôle et de copie synchronisée. Rejouer T003 sur les chemins normaux et récupérés. FR-001, FR-007–FR-009.

**Point de contrôle** · Le serveur conserve la définition dans le JSON d’objet et les voies déjà autorisées. Le refus d’un patch invalidant est démontré sur une case restaurée.

## Phase 3 · US1 — Composer et jouer une case (P1)

**Essai indépendant** · L’éditeur utilise la palette et le lecteur joue au clavier, au clic et au toucher depuis un écran contenant aussi un lien de navigation. La révision n’avance que lors des actions d’édition autorisées.

- [x] T006 [P] [US1] Ajouter dans `tests/product/prototype-layout.test.mjs` les cas rouges de projection commune, contrôle imbriqué, opacité, découpe, superposition, identité invalide et borne de 100 interactions partagée avec les liens. FR-002, FR-003.
- [x] T007 [P] [US1] Écrire dans `tests/browser/prototype.spec.mjs` le parcours rouge de création par palette, rôle lecteur, clic, Espace et écran de 390 px. Couvrir un rendu JPEG retardé via le rappel de `HTMLCanvasElement.toBlob` utilisé par `src/Canvas.tsx`. Pour le lot retrait et recréation, rejouer dans la fixture les deux opérations confirmées, dans leur ordre, sous une seule livraison `ops` avant dessin. Garder la recette décorative de `tests/browser/wireframe-components.spec.mjs`. FR-001–FR-003, FR-006, FR-007, SC-001, SC-003.
- [x] T008 [P] [US1] Dans `src/prototype-layout.ts`, projeter les cibles par [`PrototypeInteraction.kind`, `PrototypeInteraction.id`, `PrototypeInteraction.label`, `PrototypeInteraction.left`, `PrototypeInteraction.top`, `PrototypeInteraction.width`, `PrototypeInteraction.height` et `PrototypeInteraction.targetId`](data-model.md#projection-dans-le-lecteur). Conserver le cadrage, l’ordre et la géométrie des destinations existantes. FR-002, FR-003.
- [x] T009 [P] [US1] Dans `src/wireframe-components.ts` et `src/App.tsx`, ajouter la variante interactive explicite, réutiliser l’édition de texte et l’insertion atomique avec les gardes d’atelier, et empêcher l’auteur de relier la case. Appliquer [`BoardObject.type`, `BoardObject.shape`, `BoardObject.prototypeControl`, `BoardObject.text`, `BoardObject.frameParentId` et `BoardObject.prototypeTargetId`](data-model.md#définition-dobjet). Alimenter [`PrototypeInteraction.incarnation`](data-model.md#projection-dans-le-lecteur) via les créations et retraits confirmés par le flux existant, y compris l’ordre interne d’un lot. FR-001, FR-003, FR-007, FR-008.
- [x] T010 [US1] Dans `src/PrototypePlayer.tsx` et `src/prototype-player.css`, poser la case native avec libellé et focus visibles. Lier [`PrototypeReading.checked`, `PrototypeInteraction.incarnation` et `PrototypePreview.job`](data-model.md#projection-dans-le-lecteur) au contrôle et au rendu actifs. Invalider les anciens travaux et les incarnations supprimées. Garantir une cible tactile atteignable et conserver le rendu asynchrone borné. FR-002, FR-003, FR-006, FR-007.
- [x] T011 [US1] Exécuter le premier parcours de `specs/011-controles-prototype/quickstart.md` et les régressions de `tests/product/prototype-runtime.test.mjs`, `tests/browser/prototype.spec.mjs` et `tests/browser/wireframe-components.spec.mjs`. Vérifier une seule bascule à chaque entrée et aucun message d’écriture, y compris dans la course retrait et recréation. SC-001, SC-003.

**Point de contrôle** · Le premier incrément est exécutable avec la seule intégration P1. Les refus d’édition après restauration et le rejet d’un rendu obsolète font partie de ce point de contrôle. Le reste de la feuille de route n’est pas requis pour cet essai.

## Phase 4 · US2 — Conserver et réinitialiser une lecture (P2)

**Essai indépendant** · Deux comptes de lecture choisissent des valeurs opposées sur le même écran, font un aller-retour et ouvrent une nouvelle lecture depuis le lien copié. Les valeurs sont distinctes et reviennent à l’état initial au redémarrage prévu.

- [x] T012 [US2] Dans `tests/browser/prototype.spec.mjs`, ajouter les cas rouges de deux lectures simultanées, navigation retour, remise à zéro sur place, lien copié depuis le second écran, rechargement, renommage sans changement d’incarnation et révocation reçue. Comparer les révisions, la projection d’objets et l’historique visibles par l’éditeur. FR-004–FR-007, SC-002, SC-003.
- [x] T013 [US2] Dans `src/PrototypePlayer.tsx` et `src/App.tsx`, appliquer les transitions de [`PrototypeReading.checked`, `PrototypeReading.history` et `PrototypeInteraction.incarnation`](data-model.md#projection-dans-le-lecteur). Le bouton recommence depuis l’écran d’ouverture, même quand aucun retour n’existe. Le lien garde la destination et l’accès existants. Un échange de scène dont la continuité est inconnue ne réutilise pas les états précédents. FR-004–FR-007.
- [x] T014 [US2] Rejouer A03 à A06 de `specs/011-controles-prototype/matrice-recette.md` dans les trois projets de `playwright.config.mjs`. Observer la reprise et la séparation des lectures, les états après révocation et les absences d’écriture du parcours. SC-002, SC-003.

## Phase 5 · US3 — Transmettre et vérifier le retour (P3)

**Essai indépendant** · Deux maquettes candidates échangent une définition des cases. Une reprise distincte applique la matrice sur les images exactes pour un même volume synthétique.

- [x] T015 [P] [US3] Étendre `tests/product/prototype-runtime.test.mjs` avec export et réimport JSON, duplication de tableau, récupération d’objet et restauration de version. Première tentative avec une définition invalide dans un lot, puis copie réussie. Comparer l’objet récupéré et les droits. FR-008–FR-010, SC-004.
- [x] T016 [P] [US3] Dans `tests/browser/prototype-portability.spec.mjs`, ajouter le collage autorisé d’une case et la comparaison avant/après des données exportées par le candidat. Vérifier la réinitialisation en entrant dans la copie et l’absence de choix du lecteur dans l’export. FR-006, FR-009, SC-004.
- [x] T017 [US3] Vérifier la transmission de [`BoardObject.id`, `BoardObject.prototypeControl`, `BoardObject.text`, `BoardObject.frameParentId` et `BoardObject.prototypeTargetId`](data-model.md#définition-dobjet) via `src/clipboard.ts`, `server/store.mjs` et `server/versions.mjs`. Corriger seulement une perte ou une validation manquante démontrée par T015 ou T016, en gardant la topologie de création et l’atomicité existantes. FR-008, FR-009.
- [x] T018 [US3] Sur les deux manifestes exacts attendus par `specs/011-controles-prototype/plan.md`, qualifier l’entrée de JSON et le collage enrichis du prédécesseur. Consigner le refus attendu, le résultat observé et l’absence de création partielle. FR-010, SC-004. [Réponse HTTP](../../.local/recette-prototype-controles/retour-format.json) · [Sélecteur et collage natif](../../.local/recette-prototype-controles/retour-format-navigateur.json)
- [x] T019 [US3] Sur une autre copie, exécuter le retour de service et la reprise avec la même base. Relever l’ouverture, une édition ordinaire, le redémarrage, la récupération d’objet, la copie de version et la définition retrouvée dans le candidat. Consigner le résultat par opération dans `.local/recette-prototype-controles/retour-volume.json`. FR-010, SC-004. [Reçu du volume](../../.local/recette-prototype-controles/retour-volume.json)

## Phase 6 · Revue et preuves

- [x] T020 [P] Soumettre le diff prototype à une revue indépendante des droits, des imports/restaurations et du rendu obsolète. Tracer les conclusions et risques dans `specs/011-controles-prototype/matrice-recette.md`. A01–A08.
- [x] T021 Rejouer les trois moteurs, la suite produit applicable et les régressions de versions et de cadres. Lier le build exact, les résultats effectifs et les limites dans `docs/interne/journal-des-essais.md` et `docs/interne/plan-en-cours.md`. Garder ouverts les cas sans preuve et les suites du prototypage. SC-001–SC-004.

## Dépendances et exécution

T001 ouvre T002 et T003 en parallèle. T004 puis T005 rendent les deux contrats rouges exécutables en vert. T006 et T007 s’écrivent en parallèle, puis T008 et T009 modifient des fichiers distincts. T010 réunit leurs résultats et T011 vérifie l’incrément P1. T012 à T014 ajoutent le parcours d’état et de partage après P1. Après T014, T015 et T016 peuvent se partager entre validation Node et navigateur. Cette séquence maintient un seul auteur de `tests/browser/prototype.spec.mjs` à la fois. T017, puis les preuves T018 et T019, attendent l’intégration qui sera emballée. T020 peut se dérouler pendant la recette si la version relue reste fixe. T021 clôt seulement les cas observés.

### Correspondance des exigences

| Exigence | Tâches de réalisation et de preuve |
|---|---|
| FR-001 | T003 à T005, T007, T009, T011 |
| FR-002 | T006 à T008, T010, T011 |
| FR-003 | T006 à T011 |
| FR-004 | T012 à T014 |
| FR-005 | T012 à T014 |
| FR-006 | T007, T010 à T014, T016 |
| FR-007 | T005, T007, T009 à T014 |
| FR-008 | T002 à T005, T009, T015, T017 |
| FR-009 | T003, T005, T015 à T017 |
| FR-010 | T015, T018, T019 |
| SC-001 | T007, T011, T021 |
| SC-002 | T012 à T014, T021 |
| SC-003 | T007, T011, T012, T014, T021 |
| SC-004 | T015, T016, T018, T019, T021 |

L’implémentation démarre par T001 à T011. Le candidat P1 est testable à ce point, avec les protections de validation et de rendu. Les récits suivants ajoutent les preuves du parcours complet. Une publication ou un retour qualifié suit les contrôles du [plan](plan.md#qualification-du-prédécesseur) et les autorisations du projet.
