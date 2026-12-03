# Recette prévue — Appels de groupe

Cette recette s’exécute après réalisation du premier incrément. Identifier le commit, le digest du relais, les versions des SDK, l’option active, les navigateurs et la topologie. Utiliser uniquement des comptes et des pistes synthétiques dans des bases et services jetables. Le banc de référence LiveKit seul reste identifié séparément. [Référence](research.md#comparaison-des-voies-média)

## 0. État isolé

Avec Node.js 24, exécuter `node --test tests/product/board-call-admissions.test.mjs tests/product/board-calls.test.mjs`. Vérifier les 25 places, une réservation idempotente et la nouvelle identité après retrait. Simuler une confirmation asynchrone de l’ancien retrait après réadmission sur le même compte, la même session et le même socket. Ces essais n’exécutent aucun service média.

Le prototype de T003 exerce le même point d’entrée pour 25 demandes au même instant après l’ouverture de l’hôte. Vérifier 25 places au total, le refus du dernier demandeur et le maintien de la limite directe à quatre. Le budget propre au prototype doit refuser les commandes au-delà de sa rafale initiale puis permettre une demande après réapprovisionnement.

## 1. Deux pages de navigation

1. Vérifier que l’option désactivée conserve le mode direct et ses limites de 4 participants, 12 comptes récents et 4 commandes par seconde avec rafale de 12. Vérifier également l’état du bouton si le groupe est actif mais le média indisponible.
2. Activer le mode de recette sur une origine HTTPS locale. Accéder au tableau privé sur deux pages. Avec le propriétaire et un membre, ouvrir puis rejoindre. Vérifier la salle créée avant connexion, les chemins WSS et HTTP de validation, les réglages de périphériques et l’absence de capture avant activation.
3. Publier des pistes synthétiques et observer leur réception. Faire une édition sur chaque page, relire la révision confirmée sur l’autre page et vérifier les commandes micro, caméra et partage. Vérifier l’absence d’accès direct au port `7880`, de route RoomService publique et de jetons ou données de session dans les journaux de chaque couche.

## 2. Révocation et pannes

1. Déclencher le retrait du droit du membre, l’expiration SSO puis la fermeture par l’hôte. Pour chaque cas, marquer l’instant de décision et relever l’interdiction d’entrée, la fermeture de signalisation, l’action du relais, la confirmation et la dernière réception sur un autre navigateur. Utiliser une émission synthétique qui peut continuer jusqu’à la coupure effective pour vérifier l’arrêt côté service.
2. Déclencher une reprise SDK au moment du retrait et refaire l’essai sur les chemins de validation de la version retenue. Après réadmission du même compte, vérifier qu’un ancien jeton et un retour tardif du retrait de l’ancienne identité ne peuvent agir sur la nouvelle. Retarder une création de salle et provoquer une réponse `404` au contrôle avant qu’elle aboutisse. Vérifier le nettoyage après le résultat tardif.
3. Demander un tour privé et tenter une nouvelle ouverture, une entrée et une reprise pendant la coupure. Vérifier l’absence d’écriture et de publication du tour avant confirmation, puis vérifier l’ouverture si les droits de l’animateur sont toujours applicables. Retirer ces droits pendant l’attente dans une variante négative et vérifier que le retour d’une ancienne transition ne libère pas le verrou d’une demande plus récente.
4. Après réception d’un média, injecter un délai ou un échec dans les seules requêtes du RoomService du bac. Le port privé peut transporter la signalisation et ce contrôle, donc appliquer la panne au niveau de l’adaptateur de recette. Conserver le chemin média initial jusqu’à l’intervention du superviseur pour vérifier la coupure réelle. Observer la borne de 5 s, le refus de reprise et l’édition du tableau. Observer également le cas sans confirmation afin de vérifier le refus ou l’attente du tour privé. Rapporter séparément un éventuel dépassement ou un arrêt non prouvé.

## 3. Charge de 25 comptes

1. Préparer 26 comptes MonApp avec des identités et sessions distinctes sur le même tableau. L’hôte et 24 membres sont admis. Le 26ᵉ membre autorisé reçoit l’état complet sans piste. Répéter la course à la dernière place, la tentative dupliquée puis la libération d’une place.
2. Conserver deux pages réelles au minimum et faire passer les autres clients de charge par la même admission. Exécuter un profil stabilisé de 12 émetteurs et 13 récepteurs, avec rotation. Conserver la liste anonymisée des pistes attendues et reçues, les compteurs d’octets ou de paquets RTP, le délai de réception et la charge du service. Vérifier le partage d’écran unique et les 24 autres connexions après révocation individuelle normale.
3. Mesurer la convergence et la latence du tableau pendant la charge de 25 comptes. La qualification ultérieure du niveau de service demande des mesures sur plusieurs machines avec 120 éditeurs dont 25 participent à l’appel, comparées au même scénario sans médias. Appliquer les seuils du tableau relevés dans la spécification. [Critères](spec.md#critères-de-réussite)

## 4. Qualification OpenShift distincte

Dans une phase ultérieure, vérifier l’admission réelle par le SCC et les UID de la plateforme, la Route HTTPS et WSS de MonApp, les pare-feu et chemins L4, les certificats et les paires ICE depuis au moins deux réseaux. Tester UDP, le repli TCP et le repli TURN/TLS prévu. Mesurer à part l’échéance des identifiants et des allocations TURN, celle de la preuve MonApp, et l’arrêt RTP. Confirmer l’arrêt et la reprise uniquement du service média pendant l’édition du tableau. Conserver un rapport identifié pour ce déploiement. [Chemins et restrictions](research.md#réseaux-et-exploitation)
