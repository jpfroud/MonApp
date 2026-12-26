# Tâches — Barème de vitesse des quiz de présentation

[Spécification](spec.md) · [Plan, données et contrat](plan.md) · [Checklist de revue](checklists/requirements.md)

## Phase 1 — Préparation

- [x] T001 Relire la spécification, le modèle et la compatibilité du plan sous rôle indépendant. Les constats couvrent les deux parcours de réponse, la preuve SSO de l’hôte et du publieur, l’agrégat incomplet, la reprise ancienne et le budget. Les points sont calculés dans la base et purgés avec la transition de statut. [Checklist](checklists/requirements.md) · [Sonde SQLite locale](../../.local/recette-quiz-reference/garde-et-purge-prototype.log)
- [x] T002 Identifier un paquet prédécesseur exact et des fixtures locales synthétiques. Le quiz et les dépendances du paquet Linux `024c0c4` correspondent à la base de cette branche. Les sept tests de référence passent. SC-003–SC-007. [Reçu du prédécesseur](../../.local/recette-quiz-reference/RECU-REFERENCE.json)

## Phase 2 — Installation de la règle et de la garde

- [x] T003 Écrire les tests de migration idempotente et de refus de visibilité sous le SQL du prédécesseur. Vérifier anciennes manches, classements fixes et abandons. Utiliser `tests/product/presentation-quiz-storage.test.mjs` et une base jetable. FR-007, SC-006.
- [x] T004 Ajouter la migration dans `server/presentation-quiz.mjs` et `server/store.mjs`. Suivre [le modèle et la compatibilité](plan.md#modèle-et-cycle-des-données) pour le mode, les points par version et la version de publication. Vérifier la garde native à la transition et préserver la durée. FR-002, FR-004, FR-007.

## Phase 3 — US1 — Sélection et reprise du mode

- [x] T005 [US1] Ajouter dans `tests/product/presentation-quiz.test.mjs` les cas d’omission, de valeur non booléenne, d’activation sans durée, de rejeu exact, d’option modifiée et de génération périmée. SC-001.
- [x] T006 [US1] Adapter l’action d’ouverture, le rattachement et la projection dans `server/presentation-quiz.mjs`. Préserver le contrôle de l’animateur, de l’identité et le reçu après archivage. FR-001–FR-002.
- [x] T007 [US1] Intégrer le mode dans `src/PresentationQuiz.tsx`, `src/Activities.tsx` et la projection de `server/activities.mjs`. Vérifier la signature de tentative après perte du reçu et l’annonce du mode avant la réponse dans les deux parcours. Tester au clavier la plage, la valeur initiale et le retour sans durée. FR-001, SC-001.

## Phase 4 — US2 — Dernière version et décompte

- [x] T008 [US2] Étendre les témoins de réponses de `tests/product/presentation-quiz.test.mjs`. Contrôler une vraie correction, deux écritures concurrentes, un rejeu identique, la réponse inchangée, les refus d’échéance à T et d’accès, puis la clôture anticipée. FR-003–FR-006, SC-002–SC-003.
- [x] T009 [US2] Calculer et enregistrer les points à l’écriture dans `server/presentation-quiz.mjs`, pour la version et le classement en `draft` du bulletin membre. Vérifier atomicité, rejeu, limite native, cascades et une réponse ordinaire toujours autorisée après abandon qui ne recrée pas de points. FR-004–FR-005, SC-003.

## Phase 5 — US3 — Publication sûre et reprise

- [x] T010 [US3] Tester l’arrondi 1 000/750/500, le mode fixe, les égalités, le classement vide et le seul bulletin classable sans points, même faux. Comparer les résultats mixtes de la voie synchrone et du worker. FR-003, FR-005, FR-008, SC-002, SC-004.
- [x] T011 [US3] Adapter l’agrégat, sa vérification de complétude, l’invalidation à l’écriture, la transition et la purge indexée des points dans la même transaction que le changement de visibilité. FR-003, FR-005–FR-008.
- [x] T012 [US3] Exercer le refus de l’ancien worker via le CMD exact sur volume et le refus synchrone via le domaine exact sur une autre copie. Vérifier la reprise après un bloc interrompu, la purge après un démarrage ancien juste après le commit, les cas fixe et abandonné et un bulletin accepté sous l’ancien paquet. FR-004, FR-007–FR-008, SC-003–SC-006.
- [x] T013 [US3] Compléter `tests/product/oidc.test.mjs`, `tests/browser/presentation-quiz.spec.mjs` et `tests/browser/activity-audience-tls.spec.mjs` pour le second éditeur autorisé, les pertes SSO séparées de l’hôte et du publieur entre deux blocs, le résultat pseudonyme après reprise, et les réponses non classées. FR-006, FR-009, SC-004–SC-005.

## Phase 6 — Qualification et preuves

- [x] T014 Exécuter les tests ciblés, la recette des trois moteurs avec HTTPS et les contrôles du volume synthétique. Comparer fixe et bonus avec 40 000 membres distincts et des écritures concurrentes dans le budget de 12 secondes. Vérifier la limite de deux publications simultanées. SC-001–SC-007.
- [ ] T015 Faire relire l’implémentation et les droits en indépendant. Relier la preuve effectivement observée aux exigences et à la recette produit. Passer la CI applicable avant toute livraison. FR-001–FR-009.

La revue indépendante du code et des droits a été effectuée. La CI hébergée de la révision combinée reste à exécuter avant promotion. [Recette locale et preuves](../../docs/interne/journal-des-essais.md#quiz-de-présentation-avec-bonus-de-vitesse)

## Dépendances et ordre d’exécution

T001 et T002 précèdent l’implémentation. Écrire les régressions avant chaque raccord. T004 donne le contrat de données aux phases 3 et 4. T011 utilise ce contrat et les oracles de T010. T012 et T013 vérifient l’ensemble et précèdent la qualification et les revues finales. Livrer un parcours complet de l’ouverture au classement avant de considérer le lot terminé.
