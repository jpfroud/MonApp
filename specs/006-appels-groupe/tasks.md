# Tâches — Appels de groupe sur un tableau

Entrées [spécification](spec.md), [plan](plan.md), [contrat](contracts/transport.md), [données](data-model.md) et [recette](quickstart.md).

## Phase 1 — État isolé

- [x] T001 Dans `tests/product/board-call-admissions.test.mjs`, écrire les tests de capacité, séparation des générations, identité distincte par admission, reprise liée au socket et retrait tardif. Conserver le test de référence du mode direct dans `tests/product/board-calls.test.mjs`. FR-001, FR-003, SC-001 et SC-002.
- [x] T002 Dans `server/board-call-admissions.mjs`, introduire le registre isolé pour une [Admission](data-model.md) (`generation`, `accountId`, `sessionId`, `socket`, `mediaIdentity`, état local) et l’[état de contrôle](data-model.md) attaché à son identité. Réserver, activer, contrôler et fermer la génération. Conserver la réservation en retrait jusqu’à confirmation exacte. FR-001 et FR-003.

## Phase 2 — Admission et contrôle du tableau (US1, P1)

- [x] T003 [US1] Préparer un mode groupe injecté par les tests dans `server/board-calls.mjs` en utilisant T002 et l’interface de contrôle des droits déjà utilisée par `server/live.mjs`. Garder les quotas du mode direct, créer la [génération d’appel](data-model.md) en mémoire et appliquer le budget distinct du bac. La salle de relais reste à réaliser en T004. FR-001, FR-002 et FR-007.
- [ ] T004 [US1] Concevoir l’adaptateur privé du groupe et son raccord dans `server/index.mjs`. Restreindre les routes SDK de connexion, reprise et validation HTTP, l’[autorisation média](data-model.md) et le [transport actif](data-model.md) à la génération et à l’identité courantes. Vérifier session, SSO, origine et confidentialité des réponses et journaux. FR-002, FR-003 et FR-006.
- [ ] T005 [US1] Écrire les essais d’admission intégrée dans les suites d’appel de `tests/product/` et `tests/browser/`. Vérifier le refus du 26ᵉ, le rejeu, la place réutilisée et l’absence de pistes pour les comptes refusés. SC-001.
  - [x] Vérifier les 25 admissions de MonApp avec un vrai relais privé, la validation de chaque jeton, le refus du 26e compte, la réutilisation et le refus local de l’ancien jeton. [Reçu du banc serveur](../../.local/recette-appels-25-livekit/RECU-APPELS-25-df825a270d40.json)

## Phase 3 — Révocation et tour privé (US2, P1)

- [ ] T006 [US2] Dans `server/board-calls.mjs` et dans le chemin de tour privé de `server/index.mjs` et `server/live.mjs`, intégrer la [transition de tour privé](data-model.md). Acquérir le verrou du tableau avant la coupure, tenir l’interdiction d’entrée jusqu’au commit ou à l’abandon et revalider la demande avant l’écriture. FR-004 et SC-002.
- [ ] T007 [US2] Dans l’adaptateur média décrit par [le contrat](contracts/transport.md), capturer l’ancienne salle et l’ancienne identité avant retrait. Gérer les créations tardives, les confirmations dépassées et les réponses `404` pendant une création. Borner la perte de contrôle par le superviseur du bac. FR-003, FR-004 et FR-007.
- [ ] T008 [US2] Dans les suites d’appel de `tests/product/` et `tests/browser/`, couvrir le jeton et le retrait tardifs, l’ouverture concurrente pendant le verrou, le retour d’une ancienne transition, la création tardive, la perte d’accès et la perte partielle de contrôle du SFU. Distinguer le résultat du serveur des mesures de réception. SC-002.
  - [x] Vérifier en Node le retrait individuel normal, l’escalade sur échec ou RPC suspendue, la preuve exacte et la conservation de la plus proche échéance lorsque le tour privé ou le partage d’écran se croise avec un retrait.
  - [x] Borner la réconciliation explicite interne et vérifier que son expiration maintient la garde jusqu’à une nouvelle demande. La [suite ciblée](../../tests/product/board-calls.test.mjs) couvre délai, déduplication et preuve tardive.
  - [ ] Mesurer la coupure chez les récepteurs dans le bac intégré et qualifier séparément le raccord opérateur de la réconciliation.

## Phase 4 — Média et qualification (US3, P1)

- [ ] T009 [US3] Brancher l’adaptateur client borné dans `src/BoardCallPanel.tsx` et `src/boardCallMedia.ts`. Préserver l’acquisition volontaire, les réglages, l’accessibilité et le partage unique. Recetter deux pages avec édition et pistes sur les trois moteurs. FR-005 et SC-003.
- [ ] T010 [US3] Recetter 25 comptes sur le même tableau, dont deux pages au minimum, le 26ᵉ refusé et le profil de pistes avec 12 émetteurs et 13 récepteurs selon [quickstart.md](quickstart.md). Produire les [métriques de recette](data-model.md) agrégées. SC-001 à SC-003.
- [ ] T011 [P] [US3] Préparer la comparaison à 120 éditeurs dont 25 participent à l’appel, avec un passage de référence, dans les bancs de `scripts/`. Conserver les preuves séparées de cadence, convergence et latence. SC-004.
- [ ] T012 [P] [US3] Qualifier les chemins et restrictions média sur la préproduction cible autorisée au regard de `openshift/README.md`. Relever les chemins ICE, le repli, les SCC et la reprise avec des rapports distincts du bac. FR-008 et SC-005.

## Phase 5 — Revue

- [ ] T013 Soumettre les artefacts et les preuves de sécurité, droits, arrêt média et retour au mode direct à la revue indépendante avant branchement ou qualification, selon `docs/engineering/workflow.md`.

## Dépendances et exécution

- T001 et T002 forment le premier lot. Les tests isolés précèdent le branchement. Le mode, les routes, les dépendances et la garde de tableau ne sont pas activés par ce lot.
- T003 dépend de T002 et de sa relecture indépendante. T004 puis T005 s’appuient sur T003. T006 et T007 doivent être complets avant la validation de révocation T008. La garde de tableau s’ajoute au registre d’une génération.
- T009 utilise le contrat de T004 et les protections T006 à T008 avant la recette intégrée T010. T011 et T012 peuvent être préparés séparément après stabilisation du bac. La qualification OpenShift a besoin d’un environnement autorisé.

## Réception des caméras selon la visibilité

- [x] Relier l’intersection des tuiles distantes à la publication caméra de l’appel de groupe. Le typage et 49 tests Node ciblés passent. Le témoin Node vérifie la reprise, la republication et la séparation des admissions. La reprise RTP par défilement a sa recette ci-dessous.
- [ ] Dans le bac réel, comparer avant, pendant et après un défilement. Le témoin doit continuer à recevoir une caméra hors champ. Le candidat doit l’interrompre puis recevoir une image neuve dès son retour. Vérifier l’audio et le partage d’écran pendant les mêmes fenêtres.
- [ ] Comparer la fluidité dans un essai distinct avec visibilité instrumentée, avec les mêmes seuils SC-004. Conserver la recette T011 de capacité et ses contrôles de réception intégrale.
