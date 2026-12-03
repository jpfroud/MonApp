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

### Raccordement au démarrage standard

- [x] T014 [US1] Lire l’option groupe au CMD normal. Assembler l’adaptateur privé et la passerelle avec les modules existants, les fichiers de secrets montés et l’identité courante du relais. Préserver la configuration directe, les validations applicatives de session, SSO, origine et admission exacte et le refus explicite en cas de configuration incorrecte ou de relais indisponible. FR-002, FR-003, FR-006, FR-007, SC-002.
- [x] T015 [US1] Vérifier sur l’image au CMD normal l’option absente, l’option active, les entrées manquantes ou invalides et le relais absent. Couvrir HTTPS/WSS, droits et preuve SSO synthétique, refus API/métriques, absence de capture préalable, course à la dernière place, 26ᵉ refusé et réutilisation après retrait confirmé. La charge média à 25 comptes reste T010. SC-001 à SC-003.
  - [x] Passer les variantes de démarrage et le cas de RoomService injoignable avec superviseur actif. Admettre 25 comptes sur 26 connexions WSS en TLS 1.3, valider les 25 tickets sur LiveKit et refuser le rejeu sous une autre session. Vérifier la course pour la dernière place, les droits d’hôte, les refus d’accès aux routes privées et l’édition persistée. [Démarrage](../../.local/recette-demarrage-appels/run-9dfe9dd36e52/RECU-DEMARRAGE-APPELS.json) · [Admissions](../../.local/recette-demarrage-appels/run-78d7f4262d21/RECU-DEMARRAGE-APPELS.json)
  - [x] Réutiliser la dernière place après confirmation du retrait de l’identité exacte par LiveKit et refuser l’ancien ticket encore valide. Le membre retiré occupe une admission. [Retrait et admission suivante](../../.local/recette-demarrage-appels/run-b0bb41306e1c/RECU-DEMARRAGE-APPELS.json)
  - [x] Vérifier l’absence de capture avant action volontaire dans trois contextes Firefox avec le CMD normal. [Capture et flux Firefox](../../.local/recette-demarrage-appels/firefox-rtp/run-50f0bfa542e5/FIREFOX-RTP.json)
  - [x] Vérifier la preuve SSO synthétique avec le CMD normal. Le tableau d’organisation refuse HTTP et WSS sans preuve. Le propriétaire et l’éditeur vérifiés rejoignent l’appel. Un ticket sous une autre session ou après rotation de session est refusé. [Recette SSO](../../.local/sso-cmd-exact/run-3e3c70a55b6d/RECU-APPELS-SSO.json)

## Phase 3 — Révocation et tour privé (US2, P1)

- [ ] T006 [US2] Dans `server/board-calls.mjs` et dans le chemin de tour privé de `server/index.mjs` et `server/live.mjs`, intégrer la [transition de tour privé](data-model.md). Acquérir le verrou du tableau avant la coupure, tenir l’interdiction d’entrée jusqu’au commit ou à l’abandon et revalider la demande avant l’écriture. FR-004 et SC-002.
- [ ] T007 [US2] Dans l’adaptateur média décrit par [le contrat](contracts/transport.md), capturer l’ancienne salle et l’ancienne identité avant retrait. Gérer les créations tardives, les confirmations dépassées et les réponses `404` pendant une création. Borner la perte de contrôle par le superviseur du bac. FR-003, FR-004 et FR-007.
- [ ] T008 [US2] Dans les suites d’appel de `tests/product/` et `tests/browser/`, couvrir le jeton et le retrait tardifs, l’ouverture concurrente pendant le verrou, le retour d’une ancienne transition, la création tardive, la perte d’accès et la perte partielle de contrôle du SFU. Distinguer le résultat du serveur des mesures de réception. SC-002.
  - [x] Vérifier en Node le retrait individuel normal, l’escalade sur échec ou RPC suspendue, la preuve exacte et la conservation de la plus proche échéance lorsque le tour privé ou le partage d’écran se croise avec un retrait.
  - [x] Borner la réconciliation explicite interne et vérifier que son expiration maintient la garde jusqu’à une nouvelle demande. La [suite ciblée](../../tests/product/board-calls.test.mjs) couvre délai, déduplication et preuve tardive.
  - [ ] Mesurer la coupure chez les récepteurs dans le bac intégré et qualifier séparément le raccord opérateur de la réconciliation.

- [x] T016 [US2] Raccorder le superviseur local au cycle de vie réel. Borner et authentifier le canal privé, surveiller RoomService pendant les appels actifs, associer admission et RPC à l’incarnation du SFU, annuler les requêtes anciennes et confirmer l’arrêt du processus exact avant de libérer la garde. Conserver l’indisponibilité en cas de preuve absente ou tardive. FR-003, FR-004, FR-006, FR-007, SC-002. [Sonde du superviseur](../../.local/qualification-superviseur-d07d6b3-de72b71cb577/RECU-SUPERVISEUR.json)
- [x] T017 [US2] Rejouer le retrait ordinaire, la panne exclusive RoomService avec RTP encore actif, l’arrêt vérifié dans les 5 s et le refus avec superviseur absent, tardif ou d’identité erronée. Vérifier que le tour privé reste fermé tant que la coupure reste indéterminée et que le tableau s’édite pendant la panne. SC-002.
  - [x] Suspendre le seul retrait `RemoveParticipant` sur l’identité admise dans Firefox avec 12 flux audio et vidéo actifs. Le flux témoin avance pendant la panne et `ListRooms` répond encore. L’arrêt vérifié de l’instance ferme les 12 flux dans la borne de 1 520,9 ms, l’ancien ticket reçoit 403 et l’édition du tableau continue. [Coupure sur retrait](../../.local/recette-demarrage-appels/firefox-rtp/run-50f0bfa542e5/FIREFOX-RTP.json)
  - [x] Vérifier le retrait ordinaire d’un participant relié au média. Les huit flux correspondants cessent dans la borne de 205,9 ms, les quatre flux des autres participants continuent et l’instance reste disponible. [Retrait ordinaire](../../.local/recette-demarrage-appels/firefox-rtp/run-deaebdfc90d0/FIREFOX-RTP.json)
  - [x] Couper RoomService sans retrait alors que le RTP circule. Le dernier paquet est borné à 1 699,1 ms, l’instance exacte s’arrête et le tableau reste éditable. [Perte globale du contrôle](../../.local/recette-demarrage-appels/firefox-rtp/run-b51d6f544740/FIREFOX-RTP.json)
  - [x] Refuser un tour privé face à un socket indisponible, une réponse tardive ou une identité erronée. Avant confirmation, aucune de ces variantes ne permet l’écriture du tour. Le bail indépendant arrête le relais exact et le dernier RTP reste sous 1 913 ms. [Indisponible](../../.local/recette-demarrage-appels/firefox-rtp/run-8b62974e7e79/FIREFOX-RTP.json) · [Tardif](../../.local/recette-demarrage-appels/firefox-rtp/run-2fc4f8355ada/FIREFOX-RTP.json) · [Autre identité](../../.local/recette-demarrage-appels/firefox-rtp/run-43c0b4a9b8be/FIREFOX-RTP.json)
  - [x] Arrêter brutalement MonApp seul pendant la réception RTP. Après l’arrêt, le relais exact s’éteint sans ordre d’arrêt et la dernière livraison RTP est bornée à 208,8 ms. Le navigateur ferme ses connexions avant l’arrêt du relais. Le conteneur redémarre avec le même volume, refuse l’ancien ticket et accepte une nouvelle édition persistée. [Arrêt brutal et reprise](../../.local/recette-demarrage-appels/firefox-rtp/run-a8351ab0e796/FIREFOX-RTP.json)
- [x] T018 [US2] Prouver le retour sur le même volume après arrêt vérifié du SFU et désactivation de l’opt-in. Relire le tableau, poursuivre l’édition, vérifier l’appel direct à quatre et le refus des anciennes admissions de groupe. FR-007, SC-002. [Arrêt et retour direct](../../.local/recette-demarrage-appels/run-78d7f4262d21/RECU-DEMARRAGE-APPELS.json)

## Phase 4 — Média et qualification (US3, P1)

- [ ] T009 [US3] Brancher l’adaptateur client borné dans `src/BoardCallPanel.tsx` et `src/boardCallMedia.ts`. Préserver l’acquisition volontaire, les réglages, l’accessibilité et le partage unique. Recetter deux pages avec édition et pistes sur les trois moteurs. FR-005 et SC-003.
- [ ] T010 [US3] Recetter 25 comptes sur le même tableau, dont deux pages au minimum, le 26ᵉ refusé et le profil de pistes avec 12 émetteurs et 13 récepteurs selon [quickstart.md](quickstart.md). Produire les [métriques de recette](data-model.md) agrégées. SC-001 à SC-003.
- [ ] T011 [P] [US3] Préparer la comparaison à 120 éditeurs dont 25 participent à l’appel, avec un passage de référence, dans les bancs de `scripts/`. Conserver les preuves séparées de cadence, convergence et latence. SC-004.
  - [x] Vérifier le témoin WebSocket en processus séparé. Il conserve Host, Origin, SNI et CA quand la destination TCP change, et relit une édition confirmée par le serveur. Raccorder le `send` propre au destinataire Linux et étalonner les horloges avant la comparaison. [Interface et recette du témoin](../../../../MonApp-Candidat-R11/.local/qualification-r11/sc004-placement/TEMOIN-PROTOCOLE.md)
- [ ] T012 [P] [US3] Qualifier les chemins et restrictions média sur la préproduction cible autorisée au regard de `openshift/README.md`. Relever les chemins ICE, le repli, les SCC et la reprise avec des rapports distincts du bac. FR-008 et SC-005.
  - [x] Vérifier sous Kubernetes local le sous-répertoire privé en `emptyDir`, le partage entre deux UID distincts, le montage applicatif en lecture seule et le bail sur l’instance exacte. L’admission OpenShift et les réseaux participants gardent leur recette distincte. [Montage privé](quickstart.md#montage-privé-du-superviseur)
  - [x] T019 Produire et tester le rendu opt-in du Pod à partir du modèle OpenShift existant. Vérifier l’initialisation, les montages distincts, les Secrets référencés par nom, la boucle locale de RoomService et la poursuite du démarrage du tableau lorsque le relais est indisponible. [Recette Kubernetes locale](quickstart.md#rendu-du-pod-et-démarrage-sur-kind)
  - [ ] T020 Concevoir, implémenter et vérifier la reprise d’une nouvelle incarnation média devant un tableau toujours éditable. Refuser les anciens tickets, neutraliser les opérations anciennes et conserver l’interdiction du tour privé tant que l’arrêt de l’ancienne incarnation reste indéterminé. Tester séparément l’arrêt de LiveKit, la perte du superviseur et la rotation d’une incarnation. FR-004, FR-007–FR-008.

## Phase 5 — Revue

- [ ] T013 Soumettre les artefacts et les preuves de sécurité, droits, arrêt média et retour au mode direct à la revue indépendante avant branchement ou qualification, selon `docs/engineering/workflow.md`.

## Dépendances et exécution

- T001 et T002 forment le premier lot. Les tests isolés précèdent le branchement. Le mode, les routes, les dépendances et la garde de tableau ne sont pas activés par ce lot.
- T003 dépend de T002 et de sa relecture indépendante. T004 puis T005 s’appuient sur T003. T006 et T007 doivent être complets avant la validation de révocation T008. La garde de tableau s’ajoute au registre d’une génération.
- T009 utilise le contrat de T004 et les protections T006 à T008 avant la recette intégrée T010. T011 et T012 peuvent être préparés séparément après stabilisation du bac. La qualification OpenShift a besoin d’un environnement autorisé.

T014 et T015 complètent T004 et T005 pour le CMD normal. T016 complète T007. T017 et T018 complètent T008 par la mesure RTP et le retour direct. Réutiliser les reçus du chemin injecté comme références et exécuter les contrôles d’intégration sur le nouveau digest. Garder T011 pour SC-004 et T012 pour SC-005 et la validation d’exploitation avant toute exposition de la cible.

## Réception des caméras selon la visibilité

- [x] Relier l’intersection des tuiles distantes à la publication caméra de l’appel de groupe. Le typage et 49 tests Node ciblés passent. Le témoin Node vérifie la reprise, la republication et la séparation des admissions. La reprise RTP par défilement a sa recette ci-dessous.
- [ ] Dans le bac réel, comparer avant, pendant et après un défilement. Le témoin doit continuer à recevoir une caméra hors champ. Le candidat doit l’interrompre puis recevoir une image neuve dès son retour. Vérifier l’audio et le partage d’écran pendant les mêmes fenêtres.
- [ ] Comparer la fluidité dans un essai distinct avec visibilité instrumentée, avec les mêmes seuils SC-004. Conserver la recette T011 de capacité et ses contrôles de réception intégrale.
