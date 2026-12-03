# Tâches du classement invité des quiz

La première livraison du parcours regroupe US1 à US3 au barème fixe. US4 ajoute ensuite le bonus de vitesse à la même cohorte. Les scénarios de référence et les critères de publication sont détaillés dans le [plan](plan.md), le [modèle](data-model.md), le [contrat](contracts/api.md) et la [matrice](matrice-recette.md).

## Préparation et fondations

- [x] T001 Partager le calcul SQLite du rang et de la position dans `server/quiz-ranking.mjs`, préserver le format membre dans `server/presentation-quiz-publication-store.mjs` et vérifier la pagination et le score zéro dans `tests/product/quiz-ranking.test.mjs`.
- [x] T002 Ajouter l’activation explicite désactivée par défaut, liée à l’origine d’audience HTTPS, dans `server/index.mjs` et vérifier la compatibilité des routes et du classement membre dans `tests/product/activity-audience-runtime.test.mjs`.
- [x] T003 Créer le schéma additif et ses suppressions dans `server/activity-audience-ranking.mjs`, puis le raccorder à `server/store.mjs`. Vérifier `Utilisation de l’exécution.(board_id, run_id)`, `Utilisation de l’invitation.grant_id`, `Cohorte.grant_id`, `Inscription.participant_id` et `Ligne figée.position` selon le [modèle](data-model.md#identités-et-périmètre). Tester les deux marqueurs consommés après des suppressions indépendantes dans `tests/product/activity-audience-ranking-store.test.mjs`.
- [x] T004 Centraliser les vérifications de portée invitée et de propriétaire animateur dans `server/activity-audience.mjs`, `server/presentation-quiz.mjs` et `server/index.mjs`. Préserver le compte épinglé, le contexte de présentation, la preuve SSO de l’invitation et sa portée. Couvrir le rejet d’un éditeur animateur et celui d’une autre session du même propriétaire dans `tests/product/activity-audience-runtime.test.mjs`.

## US1 · Jouer plusieurs manches et retrouver son classement

- [x] T005 [US1] Implémenter la réservation atomique et le rejeu sous droits du lien dans `server/activity-audience-ranking.mjs`. Le `GET` propriétaire épingle `run` pour différencier deux exécutions ayant les mêmes cadres. Tester A01 et A03 dans `tests/product/activity-audience-runtime.test.mjs` et `tests/product/activity-audience-ranking-store.test.mjs`.
- [x] T006 [US1] Écrire l’inscription volontaire dans la file d’activité sous `Inscription.participant_id` et `Inscription.pseudonyme`, avant tout bulletin confirmé sur les manches liées. Appliquer la borne exclusive au moment de l’écriture SQLite dans `server/activity-audience-ranking.mjs`. Tester les courses contre la réponse et le cas où le précontrôle passe à T−1 mais l’insertion arrive à T dans `tests/product/activity-audience-ranking-store.test.mjs`.
- [x] T007 [US1] Figer les dernières versions du `Bulletin ordinaire` des manches entièrement fixes, à partir des inscriptions encore présentes, avec `quizRankingFromTotals()` dans `server/activity-audience-ranking.mjs`. Valider `Ligne figée.pseudonyme`, `Ligne figée.rang`, `Ligne figée.position` et `Ligne figée.points`. Exercer les fermetures, les égalités, le zéro, une correction avant fermeture et la non-publication invitée lors de la seule publication membre dans `tests/product/activity-audience-ranking-store.test.mjs`.
- [x] T008 [US1] Raccorder le `GET` et le `POST` invités, la projection `Cohorte.génération`, le résultat personnel et le curseur authentifié dans `server/index.mjs` et `server/activity-audience-ranking.mjs`. Couvrir l’inscrit sans bulletin, la pagination, le cache désactivé et les tentatives de réemploi d’un curseur dans `tests/product/activity-audience-ranking-store.test.mjs` et `tests/product/activity-audience-runtime.test.mjs`.
- [x] T009 [US1] Relier les commandes et les états à `src/PresentationQuiz.tsx` et `src/AudienceParticipation.tsx`. Faire jouer les deux manches avec et sans consentement, le rechargement, la liste et la pagination à 360 px au clavier dans `tests/browser/activity-audience-ranking-tls.spec.mjs`.

## US2 · Garder le contrôle de l’invitation et de sa diffusion

- [ ] T010 [US2] Tester A04 à A07 dans `tests/product/activity-audience-ranking.test.mjs` et `tests/product/oidc.test.mjs`. Couvrir l’expiration, la rotation, le remplacement de session, la révocation, la politique, le changement de placement ou de propriétaire, l’archivage, le parrainage SSO et l’avance ordinaire hors de l’exécution.
- [x] T011 [US2] Effacer la vue lors du changement de portée, du refus d’accès ou de l’échéance dans `src/AudienceParticipation.tsx` et tester les réseaux retardés dans `tests/browser/activity-audience-ranking-ui.spec.mjs`. Reprendre l’échéance observée dans `src/Activities.tsx` sans prolonger l’autorisation. Qualifier la lecture d’un résultat figé après la fin de la présentation puis son refus après retrait de l’invitation dans `tests/browser/activity-audience-ranking-tls.spec.mjs`.
- [ ] T012 [US2] Exercer la non-divulgation à un invité hors cohorte, à un membre ordinaire et par les routes publiques dans `tests/product/activity-audience-ranking.test.mjs` et `docs/security/controls.md`. Vérifier les exports, les ETags ordinaires, le cache, les journaux et le WebSocket. Examiner les inférences permises par une cohorte pseudonymisée.

## US3 · Reprendre le quiz sans dévoiler une publication incomplète

- [x] T013 [US3] Tester l’arrêt avant et après le commit, la concurrence entre deux publications et la révocation au dernier contrôle dans `tests/product/activity-audience-ranking-store.test.mjs` et `tests/product/activity-audience-runtime.test.mjs`. Confirmer le caractère terminal du lien consommé et la stabilité du résultat figé.
- [x] T014 [US3] Exercer les allers-retours sur les images Linux exactes compatibles et une restauration séparée en suivant `specs/008-classement-quiz-invite/quickstart.md`. Rejouer un retrait postérieur à la sauvegarde avant de réexposer les résultats. Conserver les preuves A08 dans `docs/quality/product-recipe.md`, avec résultat visible uniquement dans la bonne portée et classements membre et invité séparés.
- [x] T015 [US3] Renouveler la mesure à 2 000 sièges, 20 manches et sous coédition en utilisant `tests/product/activity-audience-limits.test.mjs` et le [banc de capacité local](../../.local/charge-classement-invite/README.md). Mesurer attente, calcul et confirmation. Le résultat conserve la voie SQL directe pour le barème fixe. [Reçu du candidat `d19628a`](../../.local/recette-classement-invite-fixe/recu-capacite-d19628a.json)

## US4 · Appliquer le bonus de vitesse à une manche invitée

- [x] T016 [US4] Ajouter dans `server/activity-audience-ranking.mjs` la preuve de points du bulletin invité à la version et à l’instant exacts de son acceptation avec la borne serveur. Raccorder l’écriture à `server/activities.mjs`. Vérifier correction, rejeu, limite de clôture et absence d’ancienne preuve dans `tests/product/activity-audience-ranking-store.test.mjs`.
- [x] T017 [US4] Étendre le calcul au barème confirmé de chaque manche dans `server/activity-audience-ranking.mjs` et annoncer le barème dans l’interface invitée. Rejouer A10, y compris les valeurs 1 000, 750 et 500, la preuve manquante, le mélange fixe et bonus et le résultat membre indépendant dans `tests/browser/activity-audience-ranking-tls.spec.mjs`, `tests/product/activity-audience-ranking-store.test.mjs` et `tests/product/presentation-quiz.test.mjs`.

## Qualification et activation

- [ ] T018 Consolider résultats, limites et version exacte dans `docs/plans/current.md` et `docs/quality/product-recipe.md`. Faire relire l’implémentation, vérifier les tests des trois moteurs, la chaîne CI, les analyses de dépendances, de code et de secrets ainsi que l’image et le SBOM.
- [ ] T019 Consigner les décisions de confidentialité, de retrait, de conservation, de sauvegardes et de maintenance dans `docs/project/decisions.md` et `docs/security/controls.md`. Documenter dans `docs/operations/runbook.md` la preuve des retraits à réappliquer après restauration ou la désactivation du classement quand cette preuve manque. Garder l’activation réelle conditionnée à ces validations, à la recette sur la cible et à l’autorisation de promotion.

## Dépendances et organisation

Les fondations précèdent les commandes US1. Le stockage de T003, le CTE de T001 et le contrat HTTP permettent ensuite d’écrire les témoins négatifs en parallèle du raccordement de l’interface, sur des fichiers distincts. US2 et US3 se rejouent indépendamment sur le parcours US1 assemblé. La preuve US4 s’appuie sur la publication fixe déjà qualifiée. Les recettes TLS navigateur et les contrôles de retour d’image utilisent des bacs isolés. Les validations de T019 sont distinctes de la qualification technique sur données synthétiques.
