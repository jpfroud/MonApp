# Appels de groupe sur un tableau

- **Branche** `006-appels-groupe`
- **Créée le** 3 décembre 2026
- **Base** `2e3aeff7106fe2ea2d8e7deaea2d82b21149cc3e`
- **État** Spécification de travail. Qualification MonApp et choix d’exploitation à réaliser.

Une équipe peut parler, se voir et partager son écran pendant qu’elle travaille sur le même tableau. Le passage de quatre à vingt-cinq comptes dans un appel doit préserver les règles d’accès et la fluidité du tableau. Les commandes et les choix de périphériques actuels restent accessibles dans le volet d’appel. [Signalisation actuelle](../../server/board-calls.mjs) · [Périphériques](../003-peripheriques-appel/spec.md) · [Parité fonctionnelle](../../docs/project/feature-parity.md)

## Parcours utilisateurs et recette

### P1 — Réunir vingt-cinq comptes sur le même tableau

Le propriétaire ou un éditeur habilité démarre l’appel. Les membres admis consultent son état et choisissent de le rejoindre. Le créateur de l’appel occupe une des 25 places. Le compteur reflète les comptes admis pendant les arrivées concurrentes, les départs et les reprises.

**Recette indépendante.** Créer dans MonApp 26 comptes distincts et synthétiques avec des accès au même tableau. Chacun ouvre sa propre session. Le propriétaire démarre, puis 25 comptes se présentent pour les 24 places restantes. Observer exactement 25 admissions au total et un refus explicite pour capacité atteinte. Identifier les comptes sans les publier dans le rapport. Vérifier qu’une répétition depuis la même session est idempotente et qu’un deuxième onglet ou une autre session du même compte n’obtient aucune place supplémentaire. Lorsqu’un participant quitte, la place se libère. Un compte toujours autorisé peut alors rejoindre volontairement. Le compte refusé ne reçoit ni accès média ni piste, et conserve ses droits habituels sur le tableau.

### P1 — Préserver les droits et la confidentialité pendant l’appel

Un membre d’un tableau privé rejoint après contrôle de ses droits actuels, de sa session et de la preuve SSO exigée par l’organisation. Le retrait des droits, la perte de la preuve ou le passage à un tour de contribution privé interrompt la participation concernée. L’utilisateur peut rejoindre de nouveau volontairement lorsque les droits et la connexion le permettent.

**Recette indépendante.** Sur un tableau privé, faire participer un propriétaire, un éditeur, un commentateur et un lecteur authentifiés dont la session est autorisée. Un lecteur et un commentateur peuvent rejoindre, leur tentative d’ouverture est refusée. Un compte hors périmètre, un visiteur par lien et un membre qui n’a plus la preuve SSO ne reçoivent ni autorisation ni média. Pendant une émission effective, retirer l’accès d’un membre au tableau ou laisser sa preuve SSO expirer. Vérifier sur l’émetteur, les récepteurs restants et le service média que l’accès et les pistes associés cessent. Rejouer l’ancienne demande d’accès ou l’autorisation déjà émise et vérifier le refus. Répéter avec le passage au tour privé et la perte d’accès de l’hôte. Après rétablissement d’un droit et d’une connexion, un retour à l’appel exige un contrôle courant et une action volontaire.

### P1 — Communiquer tout en continuant à éditer

Les participants activent séparément le micro, la caméra et le partage d’écran, gardent leurs périphériques choisis pendant la session et observent les transitions de l’appel. Ils peuvent continuer à éditer, se déplacer et suivre les changements du tableau pendant la réception des médias.

**Recette indépendante.** Depuis plusieurs machines et réseaux, 25 comptes rejoignent le même appel sur un tableau d’au moins 5 000 objets synthétiques. Au moins 12 comptes publient de l’audio et de la vidéo simultanément, les 13 autres reçoivent les pistes. Les rôles média tournent pour vérifier que chaque compte peut émettre et recevoir. À effectif stabilisé, tester le remplacement de périphérique, la coupure du micro, le passage caméra vers écran, le refus d’un deuxième partage, la reprise après une coupure, la fermeture de l’appel et l’édition concurrente. Utiliser des pistes synthétiques identifiables pour vérifier les pistes effectivement reçues côté navigateur.

### Cas limites

- Deux demandes arrivent à la dernière place. Une seule occupe la place et le refus de l’autre compte reste visible. Une place libérée n’est attribuée qu’à un compte actuellement admissible.
- Un compte change de réseau. Le tableau reprend ses droits habituels. Le retour en appel nécessite une admission valable et conserve une seule place pour ce compte. Micro, caméra et partage sont réactivés à l’initiative du participant.
- Une autorisation média encore dans sa fenêtre nominale est présentée après révocation. Elle ne permet plus de rejoindre ou de reprendre les pistes de cet appel. Le retour de droits passe par une nouvelle autorisation.
- Un compte revient dans la même génération après retrait. Il obtient une nouvelle identité média, y compris avec la même session et le même socket. Le retrait tardif de l’ancienne identité ne s’applique jamais à la nouvelle.
- La fermeture de l’appel, le départ de l’hôte ou la préparation d’un tour privé déclenche la coupure de l’appel en cours. Tant que la préparation du tour n’est pas achevée ou abandonnée, le tableau bloque l’ouverture et la reprise d’appels de groupe. Un appel fermé ne réapparaît pas au retour du réseau ni à la fin du tour privé.
- Un navigateur refuse une permission ou perd un périphérique. La piste concernée reste ou devient coupée. Les autres médias et le tableau continuent de fonctionner.
- Le service média ou son lien de contrôle devient indisponible. Les nouvelles admissions média sont refusées. Quand les droits ne peuvent plus être vérifiés, les pistes déjà établies s’arrêtent dans la borne de révocation. Les personnes peuvent continuer à utiliser le tableau.

## Exigences

### Exigences fonctionnelles

- **FR-001.** Admettre un maximum de 25 comptes authentifiés distincts dans un appel de groupe du même tableau. Compter l’hôte, appliquer la limite côté service et réserver l’admission de façon cohérente au dernier siège. Donner au 26ᵉ compte autrement autorisé un message accessible indiquant que l’appel est complet.
- **FR-002.** Vérifier les droits de tableau, l’identité, la session active, l’éligibilité de l’origine et, le cas échéant, la preuve SSO à chaque admission et reconnexion. L’émission et la réception restent liées à cette autorisation active. Conserver l’ouverture réservée au propriétaire ou à un éditeur habilité. Conserver la participation volontaire des membres autorisés, y compris les commentateurs et lecteurs. Exclure les visiteurs par lien, les comptes hors périmètre et les participants à un tour privé actif.
- **FR-003.** Limiter l’accès média à une génération d’appel, un tableau et une session admissible. Maintenir une seule participation par compte. Une autre session du compte ne remplace pas une participation active. Les commandes rejouées de la session active ne créent ni place ni piste supplémentaire. Attribuer une identité média opaque distincte à chaque nouvelle admission. Une autorisation ou une confirmation de retrait d’une admission précédente ne s’applique pas à la nouvelle.
- **FR-004.** Après retrait d’un droit ou expiration de session ou de preuve SSO, refuser les nouvelles admissions et reconnections dès que la décision prend effet. Couper la réception et l’émission associées dans la borne de recette, y compris si le client n’exécute pas la commande d’arrêt. Pour un tour privé, bloquer à l’échelle du tableau toute ouverture, entrée et reprise d’appel de groupe jusqu’à l’écriture du tour ou l’abandon. Une salle en cours de création est concernée. Confirmer l’arrêt média et revalider la demande avant l’écriture.
- **FR-005.** Présenter les commandes indépendantes du micro, de la caméra et de l’écran, avec les états d’envoi et les erreurs visibles au clavier et au lecteur d’écran. N’acquérir ni micro, ni caméra, ni écran avant une activation volontaire. Préserver la recette des périphériques, y compris la sortie audio lorsqu’elle est prise en charge. Maintenir un seul partage d’écran et garder la caméra de la personne qui partage coupée après l’arrêt du partage jusqu’à sa réactivation volontaire.
- **FR-006.** Protéger la confidentialité du tableau et du média. Isoler les pistes par appel et par session autorisée. Réserver la liste et les identifiants techniques nécessaires aux comptes admis. Écarter les pistes, les identifiants d’accès, les adresses de connexion et les libellés de périphériques des preuves de test et des journaux usuels. Conserver des métriques agrégées pour la capacité, les refus et les coupures.
- **FR-007.** Maintenir l’accès et la synchronisation du tableau indépendamment de la santé du média. En mode groupe, l’absence ou l’arrêt du service média doit produire un état d’appel explicite. Le déploiement du média est activé séparément et la fonction reste désactivée par défaut là où elle n’est pas qualifiée.
- **FR-008.** Qualifier séparément le chemin média et le chemin applicatif sur Docker et sur la préproduction OpenShift cible. Documenter les droits d’exécution, l’exposition réseau autorisée, TLS, UDP et les replis validés, l’isolation des secrets, les limites de ressources et l’arrêt ou le redémarrage du service média. La qualification OpenShift porte sur les contrôles effectivement appliqués par la plateforme et sur l’accès depuis les réseaux participants.

### Données

| Entité | Données et périmètre |
|---|---|
| Appel | Tableau, génération d’appel, hôte, état et nombre de places. Une génération fermée ne reprend pas lors d’un nouvel appel. |
| Participation | Compte, session, rôle courant, place et état de connexion. Les autorisations sont liées à cette participation et révocables. |
| Médias | Pistes de micro, caméra ou écran. Les destinataires appartiennent à la même génération d’appel et restent admissibles. |
| Preuve de recette | Comptes et pistes synthétiques, versions exactes, profils réseau, nombre de clients, matrices de pistes, événements de capacité et de révocation, mesures de transport et de rendu. |

## Critères de réussite

- **SC-001.** Sous admissions concurrentes, exactement 25 comptes distincts entrent, l’hôte compris. Le 26ᵉ est refusé pour capacité. Une place est libérée après départ. Aucun compte n’occupe une deuxième place et aucun compte refusé ne reçoit de piste.
- **SC-002.** Toutes les tentatives hors droit sont refusées, y compris la reconnexion avec une autorisation précédemment valable. Une nouvelle admission du même compte survit à la fin tardive d’un retrait de l’ancienne. La préparation du tour privé bloque une nouvelle ouverture, attend les créations en cours et échoue si les droits de l’animateur ont été retirés. Cible proposée de coupure des pistes existantes au plus tard 5 secondes après la décision effective de révocation ou la perte du contrôle de l’autorisation. Chronométrer séparément l’interdiction d’entrée, l’arrêt local et la dernière piste reçue par les autres comptes.
- **SC-003.** Sur les trois moteurs Chromium, Firefox et WebKit, vérifier les pistes reçues et les commandes de démarrage, d’arrêt, de remplacement et de reprise pour les capacités offertes par le navigateur. Vérifier l’état présenté lorsque le navigateur bloque une permission ou ne propose pas une capacité. Dans le banc intégré à 25 comptes, recueillir pour chaque parcours le délai d’admission et du premier média reçu, le volume, la perte de paquets et les images perdues avec les conditions réseau. Proposer comme première cible de contrôle un p95 de 5 secondes pour la réception du premier média après une admission en réseau stable. Conserver à part les chiffres pendant les coupures ou replis.
- **SC-004.** En charge mixte à 120 éditeurs actifs du même tableau, dont 25 participent à l’appel, maintenir la convergence et les objectifs existants du tableau. Appliquer le p95 de 50 ms pour le geste au premier retour local, le p95 de 250 ms pour l’affichage distant, le p95 de 20 ms et le p99 de 34 ms pour les intervalles entre images sur l’écran de référence. Mesurer avec média actif et dans un passage comparable sans média. Distinguer les clients de protocole des navigateurs instrumentés. [Protocole de charge du tableau](../../docs/plans/current.md)
- **SC-005.** En préproduction OpenShift, vérifier un appel intégré depuis au moins deux réseaux, le repli média validé, le retrait d’accès, l’arrêt et la reprise du service média et la poursuite de l’édition du tableau. Conserver la preuve et l’identifiant du déploiement OpenShift séparément du résultat Docker.

## Hypothèses et preuves disponibles

- Le banc indépendant LiveKit sur Docker Desktop a réuni 12 émetteurs et 13 récepteurs. Il a constaté 312 livraisons de pistes sur les 312 attendues, un débit cumulé déclaré de 28,5 Mbit/s chez les récepteurs et une perte déclarée de 0 %. C’est une mesure de transport sur ce poste avec des clients de charge. La recette intégrée devra créer les comptes côté MonApp, vérifier l’admission, les droits, la portée des sessions, la révocation, la reconnexion, les pistes réellement reçues dans le navigateur, la fluidité du tableau et l’environnement OpenShift. Reçu local `appels-groupe/monapp-rtc-8b7bae317191/recu.json`, SHA-256 `14EE74D3CA7F2F57207B93A96CD7238789BD1BD5186C0B7ABC66008A13CD1C50`, dans le dossier `recette-nouveau-pc-20261202` du worktree de reprise.
- Ce lot qualifie un appel par tableau. Les 25 comptes sont des comptes de l’application avec des identités et des sessions distinctes, provisionnés avec des données synthétiques pour la recette. La capacité de plusieurs appels simultanés et celle d’un scénario où 25 caméras restent actives en permanence seront mesurées si elles sont annoncées. Le profil de référence de ce lot utilise 12 émetteurs caméra simultanés et une rotation des rôles média.
- Le relais candidat reste à choisir lors du plan technique sur la base de la révocation, de la capacité, de l’exploitation et des mesures. Les seuils média proposés sont des cibles de travail à éprouver, et les paramètres de production et le choix d’infrastructure suivent les validations humaines du profil Entreprise. [Constitution](../../.specify/memory/constitution.md) · [Exploitation actuelle](../../docs/operations/runbook.md#appels-du-tableau)
- Le calendrier et les invitations planifiées, l’enregistrement d’un appel, la transcription en direct et les filtres ou effets vidéo restent dans la parité des usages. Leurs recettes et leurs décisions de confidentialité relèvent de lots dédiés. La capture locale et le traitement des sous-titres déjà décrits pour les pièces jointes restent des parcours distincts. [Parité fonctionnelle](../../docs/project/feature-parity.md)
