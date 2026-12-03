# Tâches du quiz chronométré par manche

[Spécification](spec.md) · [Plan](plan.md) · [Modèle de données](data-model.md) · [Recette](quickstart.md)

## Phase 1 — Préparation

- [x] T001 Vérifier Node 24, le verrouillage pnpm et les fichiers de recette Windows dans specs/004-quiz-chronometre/quickstart.md.
- [x] T002 Reproduire le refus du champ de durée dans tests/product/presentation-quiz.test.mjs avec une horloge contrôlée et une base synthétique.

## Phase 2 — Fondations

- [x] T003 Ajouter la migration idempotente et les gardes des bulletins et inscriptions dans server/presentation-quiz.mjs et server/store.mjs. Suivre Manche de classement.duration_seconds, Activité du tableau.opened_at et Inscription membre.(board_id, run_id, user_id) dans [le modèle](data-model.md). FR-002, FR-004, FR-005, FR-012.
- [x] T004 Vérifier séparément la garde native avec les insertions et mises à jour membre et invité ainsi que l’inscription dans tests/product/presentation-quiz.test.mjs. Vérifier Bulletin confirmé.révision dans [le modèle](data-model.md). FR-004, FR-005, FR-012, SC-002.

## Phase 3 — Ouvrir et clore

L’animateur ouvre une manche chronométrée ou sans limite, puis ferme explicitement sa collecte. Le test vérifie les limites, le rejeu et l’absence de révélation anticipée.

- [x] T005 [US1] Ajouter l’entrée facultative et le rattachement atomique au cadre dans server/presentation-quiz.mjs, conformément à [Manche de classement.duration_seconds et activity_id](data-model.md). Couvrir les valeurs limites, la reprise exacte, le conflit de durée et le refus hors contexte dans tests/product/presentation-quiz.test.mjs. FR-001, FR-002, FR-006, FR-010, SC-001.
- [x] T006 [US1] Conserver la clôture explicite, son agrégat et le barème dans server/activities.mjs et tests/product/presentation-quiz.test.mjs, conformément à [Activité du tableau.closed_at et results](data-model.md). FR-008, FR-009, SC-005.
- [x] T007 [US1] Exposer le choix de durée et son rejeu avec le même identifiant dans src/PresentationQuiz.tsx et src/Activities.tsx. Vérifier la saisie au clavier dans tests/browser/presentation-quiz.spec.mjs. FR-001, FR-006, FR-011, SC-004.

## Phase 4 — Répondre avant l’échéance

Le test accepte à T−1 ms, conserve l’accusé au rejeu exact et refuse le premier bulletin, la correction et l’inscription à T.

- [x] T008 [US2] Appliquer l’échéance dans la même transaction aux écritures des deux types de bulletin dans server/activities.mjs. Garder la décision faite dans le savepoint, le rejeu exact et l’erreur stable. Suivre [Bulletin confirmé.révision](data-model.md). Couvrir les cas ciblés dans tests/product/presentation-quiz.test.mjs et rejouer tests/product/activity-audience-runtime.test.mjs. FR-004, FR-006, FR-010, SC-002.
- [x] T009 [US2] Garder le consentement volontaire et contrôler l’échéance avant nouvelle inscription dans server/presentation-quiz.mjs. Suivre [Inscription membre.(board_id, run_id, user_id)](data-model.md). Vérifier l’inscription et sa reprise dans tests/product/presentation-quiz.test.mjs. FR-005, FR-006, SC-003.
- [x] T010 [US2] Projeter la limite serveur puis rendre l’arrêt perceptible au clavier et sur 360 pixels dans src/Activities.tsx et src/PresentationQuiz.tsx. Couvrir les surfaces membres et invitées dans tests/browser/presentation-quiz.spec.mjs et tests/browser/activity-audience-tls.spec.mjs. FR-003, FR-009, FR-011, SC-004, SC-005.

## Phase 5 — Reprendre et revenir à l’image précédente

Les essais sont exécutés sur deux copies issues du même volume de recette. Les nouvelles écritures tardives sont refusées et les états confirmés sont comparés.

- [x] T011 [US3] Vérifier l’échéance et le reçu d’ouverture après redémarrage, révocation et archivage. Les nouveaux cas restent dans tests/product/presentation-quiz.test.mjs. Suivre [Activité du tableau.opened_at et Manche de classement.activity_id](data-model.md). FR-002, FR-006, FR-007, FR-010, SC-003.
- [x] T012 [US3] Exercer q1008b puis T273 sur deux copies de la base synthétique et revenir à l’image récente selon specs/004-quiz-chronometre/quickstart.md. Vérifier gardes, intégrité, clôture, résultats et refus au bon rôle. FR-008, FR-009, FR-012, SC-006.

## Phase 6 — Qualification

- [ ] T013 Exécuter les parcours des trois moteurs avec les fixtures HTTPS et SSO, les contre-tests de file et la comparaison de charge décrits dans specs/004-quiz-chronometre/quickstart.md. FR-003, FR-004, FR-010, FR-011, SC-002, SC-004.
- [ ] T014 Consigner les résultats et la revue indépendante dans specs/004-quiz-chronometre/plan.md. Conserver les preuves séparées pour les horloges Node et SQLite et pour le retour réel. FR-012, SC-006.

## Dépendances

La préparation précède la migration. Les essais de T004 s’écrivent avant la garde et s’exécutent contre T003. T005 et T008 partagent la recherche de limite, puis T009 ajoute l’inscription. Les surfaces de T007 et T010 suivent le contrat serveur stable. T011 et T012 utilisent un paquet cohérent et précèdent la qualification finale. Le premier incrément de développement couvre le serveur et ses preuves synthétiques.

## Preuves de la tranche serveur

- L’essai initial Node 24.22.3 a reproduit HTTP 400 invalid_request à l’ouverture chronométrée. Après changement, l’essai confirme le bulletin à T−1 ms puis refuse les nouvelles écritures à T. Le rejeu exact garde la révision 1. Les durées invalides et le changement de durée sous le même identifiant sont refusés. Deux quiz corrects donnent 2 000 points après clôture et publication.
- Le test de l’horloge SQLite utilise une activité de recette déjà expirée selon l’horloge native alors que Date.now simulé indique encore du temps. Les cinq gardes refusent deux insertions, deux mises à jour et l’inscription, puis le serveur récent renvoie HTTP 409. Le rejeu ne modifie aucun bulletin. L’intégrité et les clés étrangères sont valides.
- Les 27 tests ciblés Quiz, Activités, Audience et File sont passés sans saut. Les cinq tests Quiz et Stockage ont repassé après la vérification des rejeux inter-éditeurs.
- Un aller-retour du serveur q1008b au commit 2e3aeff, relancé depuis les sources vérifiées et sur le même fichier synthétique, a conservé l’activité ancienne et les cinq gardes. L’ancien serveur a refusé les trois écritures tardives par HTTP 500 générique et rendu HTTP 200 au rejeu exact. Le serveur récent a retrouvé l’échéance et clôturé l’activité. Les images Docker de retour et le parcours invité chronométré sous HTTPS restent à qualifier.
- La revue indépendante du diff et une sonde SQLite en mémoire ont confirmé le maintien des contrôles et la persistance des gardes. Le préambule GStack review a démarré. L’origine Git référencée est un bundle indisponible sur ce poste, ce qui empêche la revue préalable à fusion par sa voie distante.

## Preuve Docker de retour T273

L’image T273 exacte a démarré sous Linux avec l’UID arbitraire 1000740000, un volume SQLite synthétique, une racine en lecture seule et aucun réseau externe ni port publié. Deux opérations tardives par rôle ont été refusées par le serveur ancien. Les rejeux exacts de membre et d’invité ont conservé chacun une ligne de révision 1. Les cinq gardes sont restées en place. La sauvegarde du volume après ces essais est identique octet pour octet à la copie initiale.

Le serveur récent a repris cette sauvegarde avec la même échéance. Il a renvoyé 409 pour les nouvelles réponses tardives et 200 pour les rejeux confirmés, puis clôturé la manche avec deux réponses. Les contrôles d’intégrité et de clés étrangères passent. Les demandes utilisent le HTTP de boucle locale et les en-têtes canoniques de la configuration HTTPS. La qualification de Route TLS n’entre pas dans cette preuve. [Reçu du retour T273](../../.local/quiz-retour-conteneur/run-b0eb7a79d95c/preuve-t273.json)

L’empreinte SHA-256 du reçu vaut a9ab2cd2fa03837fed86ae6fdc5e2f906152ece469d5b42e3df113cfd20a651e.

## Preuves du paquet commun

- Les trois moteurs passent le réglage de durée, la navigation au clavier, le maintien du focus et le parcours sans durée. Le contrôle de lecture lente reproduit un compteur tronqué avant correction puis passe après ancrage de l’affichage à la réception. Le serveur reste arbitre de l’écriture à l’échéance. [Parcours membres sur les fichiers exacts de l’image](../../.local/recette-integration-projection/quiz-r2-assets-docker.json)
- Chromium, Firefox et WebKit passent aussi le parcours d’un invité en HTTPS sur les fichiers extraits de la même image. La réponse confirmée reste visible au rechargement. Une correction tardive reçoit 409 et la solution reste protégée jusqu’à la clôture. [Parcours invités](../../.local/recette-integration-projection/quiz-r2-assets-docker-invites.json)
- L’image Docker récente ad40de74 ouvre un quiz de quinze secondes et confirme deux bulletins. Les allers-retours exacts avec T273 et q1008b conservent les deux réponses, leur révision et l’échéance. Les anciennes images refusent les mutations tardives. Au retour, l’image récente retrouve les protections et clôture le quiz sur deux réponses. Les contrôles SQLite passent et les ressources de recette sont nettoyées. [Reçu du paquet commun](../../.local/quiz-retour-conteneur/r2/run-d12c1d950f04/RECU-RETOUR-QUIZ-DOCKER-R2.json)
- Le test de file dépose une demande avant l’échéance puis vérifie la décision dans le point de sauvegarde après l’échéance. Un droit retiré entre les deux bloque même un rejeu exact. L’archivage suivi d’une restauration et d’un redémarrage conserve le reçu d’ouverture sans recréer les réponses confidentielles. Les 29 cas serveur ciblés passent. [File et archive](../../.local/recette-quiz-file-archive/RECU-QUIZ-FILE-ARCHIVE.json)

## Preuve Docker de retour q1008b

L’image q1008b exacte a repris une seconde base synthétique dans un autre volume isolé. Elle a refusé les deux écritures tardives du membre et les deux écritures de l’invité. Les rejeux exacts de chaque rôle ont gardé une seule ligne de révision 1. Le contexte de présentation q1008b permettait de transmettre une demande de participation au classement. La garde a refusé cette demande tardive et aucune inscription n’a été créée. Les cinq gardes sont présentes et la sauvegarde garde les mêmes octets. [Reçu du retour q1008b](../../.local/quiz-retour-conteneur/run-0c3cb2c5ab0f/preuve-q1008b.json)

L’empreinte SHA-256 du reçu vaut ae42dd9e4e5ba9ec17942fc8f1af32c51a421fdf3bd1efb836a93e20f6caebc8. Les deux anciennes images Docker sont vérifiées sur les refus et la persistance. La reprise du serveur chronométré a été exécutée à partir des sources locales sous Node 24, avec la même échéance et les deux réponses à la clôture. Il reste à exécuter la reprise avec l’image commune construite avec ce changement pour fermer T012.
