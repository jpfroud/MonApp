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

## 3. Démarrage standard et retour direct sur le même volume

1. Préparer un réseau client interne, un réseau de contrôle séparé, un volume SQLite dédié et un certificat local vérifié. Épingler l’image Canevif, l’image du superviseur de recette et le digest LiveKit. Utiliser le CMD standard de Canevif, avec les routes de session et de tableau habituelles. Conserver un état de référence du tableau et identifier le volume de la recette.
2. Vérifier le groupe désactivé par défaut avec `CANEVIF_BOARD_CALLS` absent, puis le direct à quatre avec `CANEVIF_BOARD_CALLS=1` et le groupe encore désactivé. Vérifier l’absence des accès groupe et la limite directe. Demander ensuite le groupe avec une configuration privée manquante ou une identité de relais incohérente. L’appel est indisponible et le tableau reste accessible. Tester l’indisponibilité du seul relais après démarrage dans un passage distinct.
3. Démarrer avec `CANEVIF_BOARD_CALLS=1`, `CANEVIF_BOARD_GROUP_CALLS=1`, les montages privés et le superviseur prévus par le [contrat](contracts/transport.md#configuration-du-démarrage-local). Reprendre le parcours des deux pages et les vérifications de session, d’origine, de droit de tableau et de preuve SSO avec un fournisseur entièrement synthétique. Vérifier la connexion WSS et la validation HTTP, le refus d’une identité d’admission périmée, les compteurs RTP par piste, la coédition et les refus d’accès à l’API relayée, aux métriques et au superviseur depuis le client.
4. Isoler la panne aux requêtes RoomService lorsque le navigateur reçoit encore des paquets. Conserver le signal SDK et le chemin UDP jusqu’à l’intervention du superviseur. Relever les instants de fermeture de l’admission, de prise en charge par le superviseur, de sortie vérifiée du processus dédié et du dernier RTP observé. Vérifier la borne de 5 s et la poursuite de l’édition. Couvrir aussi la perte de contrôle détectée sans action d’un participant. Rejouer avec un résultat incertain ou une identité différente. L’appel reste fermé et le tour privé n’est pas écrit. Le reçu conserve seulement les durées, résultats et compteurs nécessaires.
   Répéter en arrêtant brutalement Canevif dans le bac. Mesurer l’expiration du bail, la sortie du même relais et la dernière réception RTP. Après redémarrage de Canevif, vérifier qu’aucune des anciennes admissions ne réapparaît et que le tableau se relit sur le même volume.

   Redémarrer Canevif avec l’option groupe et l’ancien relais. Tant que ce processus ne peut pas acquérir le contrôle du relais, une demande autorisée de tour privé reçoit `503 call_cutoff_unconfirmed` et le tableau reste éditable.
5. Fermer les admissions et confirmer l’arrêt du seul relais dédié avant le retour. Redémarrer Canevif sur le même volume avec le CMD normal, `CANEVIF_BOARD_CALLS=1` et le groupe désactivé. Relire le tableau et les révisions conservées, effectuer une nouvelle édition et rejoindre un appel direct avec les limites d’origine. Vérifier le refus des anciens moyens d’accès groupe et retirer les ressources du bac.
6. Dans la variante qui arrête brutalement le superviseur, constater l’arrêt de l’ancien relais. Redémarrer le nouveau superviseur avec un volume de contrôle vide et redémarrer Canevif avec ce montage. Conserver le même volume SQLite. Vérifier la nouvelle identité du relais, le refus d’une ancienne admission et la reprise de l’édition.

## 4. Charge de 25 comptes

1. Préparer 26 comptes Canevif avec des identités et sessions distinctes sur le même tableau. L’hôte et 24 membres sont admis. Le 26ᵉ membre autorisé reçoit l’état complet sans piste. Répéter la course à la dernière place, la tentative dupliquée puis la libération d’une place.
2. Conserver deux pages réelles au minimum et faire passer les autres clients de charge par la même admission. Exécuter un profil stabilisé de 12 émetteurs et 13 récepteurs, avec rotation. Conserver la liste anonymisée des pistes attendues et reçues, les compteurs d’octets ou de paquets RTP, le délai de réception et la charge du service. Vérifier le partage d’écran unique et les 24 autres connexions après révocation individuelle normale.
3. Mesurer la convergence et la latence du tableau pendant la charge de 25 comptes. La qualification ultérieure du niveau de service demande des mesures sur plusieurs machines avec 120 éditeurs dont 25 participent à l’appel, comparées au même scénario sans médias. Appliquer les seuils du tableau relevés dans la spécification. [Critères](spec.md#critères-de-réussite)

## 5. Qualification OpenShift distincte

### Montage privé du superviseur

Le bac Kubernetes local vérifie le montage avec les exécutables exacts de Canevif et du superviseur. L’admission Restricted v1.33 refuse le Pod témoin qui autorise l’élévation de privilèges. Un conteneur d’initialisation monte l’`emptyDir` au parent, utilise le même UID que le superviseur et crée le sous-répertoire avec le groupe partagé et le mode `0750`. Le superviseur monte uniquement ce sous-répertoire en écriture au chemin du socket. Canevif utilise un autre UID, reçoit ce groupe en groupe supplémentaire et monte le sous-répertoire en lecture seule. Le socket porte le mode `0660`. Le groupe et les UID du déploiement doivent être admis par le projet cible. [Recette de montage Kubernetes](../../.local/recette-montage-appels/run-df2b746f1cb4/RECU-MONTAGE-APPELS.json)

Le test appelle le client Canevif réel depuis son conteneur. Le bail est attribué au détenteur exact, une seconde identité est refusée et la coupure de l’instance autorisée réussit. La tentative d’écrire via le montage applicatif et celle d’ouvrir le superviseur dans un sous-répertoire `2750` sont refusées. Le banc n’écoute que sur la boucle locale pour le contrôle HTTP de LiveKit. Sur OpenShift, vérifier le montage sous SCC et SELinux, les événements de redémarrage du Pod et l’arrêt confirmé d’une ancienne incarnation avant toute reprise du socket.

### Rendu du Pod et démarrage sur Kind

Le rendu opt-in du 3 décembre 2026 a démarré sous Kubernetes 1.33.7 avec admission Restricted. Les deux images Linux amd64 démarrent avec leur commande standard et deux UID distincts. L’admission a refusé le Pod témoin qui demandait une élévation de privilèges. Canevif utilise le socket en lecture seule. Le superviseur monte sa configuration préparée en lecture seule et les deux conteneurs reçoivent uniquement leurs propres identifiants.

Avec une configuration valide, RoomService répond sur la boucle locale et refuse la connexion à l’adresse du Pod. Canevif accepte l’admission média et la lecture HTTP retrouve l’écriture acquittée par WebSocket. Après remplacement du Pod et introduction d’une adresse d’écoute wildcard, LiveKit ferme au démarrage et le port TCP 7880 reste indisponible. Canevif refuse l’appel de groupe, retrouve la révision 1 sur le même volume et enregistre la révision 2. Le cluster éphémère a été nettoyé. [Reçu du banc](../../../Canevif-Openshift-Appels/.local/recette-rendu-appels/run-535ef411e64f/RECU-T019.json)

Le reçu porte l’empreinte `84162a228ee6dd93cc972e5ddb8163a5a46d04c6c85e99e8a487d90f5adc57c8`. Kind a utilisé un volume local et des images importées par digest. La qualification SCC et SELinux, le WSS via la Route, les chemins média depuis deux réseaux et la reprise autonome d’une incarnation répondent à des critères distincts.

### Chemins média et exploitation

Dans une phase ultérieure, vérifier l’admission réelle par le SCC et les UID de la plateforme, la Route HTTPS et WSS de Canevif, les pare-feu et chemins L4, les certificats et les paires ICE depuis au moins deux réseaux. Tester UDP, le repli TCP et le repli TURN/TLS prévu. Mesurer à part l’échéance des identifiants et des allocations TURN, celle de la preuve Canevif, et l’arrêt RTP. Confirmer l’arrêt et la reprise uniquement du service média pendant l’édition du tableau. Conserver un rapport identifié pour ce déploiement. [Chemins et restrictions](research.md#réseaux-et-exploitation)

La décision d’exploitation traite également la responsabilité des alertes, l’identité et les droits du superviseur sur la plateforme, la rotation des secrets et la procédure opérateur de retour. Le résultat du bac local et celui des essais de capacité gardent leurs propres reçus.
