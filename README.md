# Canevif

Canevif est un tableau blanc collaboratif à interface originale. Le canevas infini réunit notes, diagrammes, grilles, commentaires, partage par rôle, ateliers et édition simultanée. Le projet utilise AI Production Starter 0.2.1 avec le profil Entreprise choisi pour Canevif. Les modèles de tableaux et d’espaces sont différés. [Profil actif](docs/engineering/active-profile.md) · [Périmètre fonctionnel](docs/project/feature-parity.md)

## Déployer sous Linux

Docker et OpenShift sont les cibles principales. L’image OCI Linux amd64 embarque Node.js 24, le serveur et l’interface compilée. Docker Compose permet une recette locale sur `http://127.0.0.1:4173` avec un volume de données persistant.

```shell
docker compose up --build
```

Le modèle OpenShift attend une image identifiée par digest, un nom d’hôte TLS et une classe de stockage bloc. Le service utilise une réplique et sa base PostgreSQL. Pour recetter le partage sans compte, utiliser une image et un modèle compatibles et activer les liens visiteurs sur la Route HTTPS. [Guide OpenShift](openshift/README.md) · [Essayer sur OpenShift Local](openshift/apercu-local.md) · [Activation du partage sans compte](openshift/README.md#recette-du-partage-dun-tableau-sans-compte) · [Exploitation](docs/operations/runbook.md)

## Démarrer en local

Utiliser Node.js 24 et pnpm 11.25.0.

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev
```

Ouvrir `http://127.0.0.1:5173`. Pour servir le build local, exécuter `pnpm build` puis `pnpm start` et ouvrir `http://127.0.0.1:4173`. Les deux modes écoutent sur la boucle locale par défaut. `pnpm dev` démarre une base PostgreSQL dans `.local/postgres` ; il faut PostgreSQL 16 sur le poste, ou Docker avec `docker compose up --build`. [Exploitation et sauvegarde](docs/operations/runbook.md)

Ouvrir l’application puis créer un compte ou choisir **Essayer avec un tableau exemple** pour essayer le parcours avec des données synthétiques. L’interface et le serveur partagent une origine.

## Travailler sur un tableau

- Pour inviter des personnes sans compte, ouvrir **Partager → Lien visiteur sans compte**, choisir **Lecture seule** ou **Peut contribuer**, puis créer et copier le lien. Le propriétaire règle la durée, choisit une capacité de 50 ou 120 invités et peut retirer le lien à tout moment. Les destinataires l’ouvrent directement dans leur navigateur. Ce partage dépend des réglages HTTPS de l’instance et, pour un tableau d’organisation, de sa politique. [Activer le partage par lien](docs/operations/runbook.md#contribution-visiteur-par-lien)
- Double-cliquer sur le fond du tableau pour ajouter une note, ou sur une note pour modifier son texte. La molette zoome en mode **Souris**. Pour déplacer la vue à deux doigts, choisir **Pavé tactile** dans **Options du tableau → Navigation du canevas**. `Ctrl+K` ou `⌘K` ouvre les commandes.
- Faire un clic droit sur le fond ou sur un objet pour ouvrir ses actions. Maintenir le bouton droit et glisser pour déplacer la vue. Utiliser **Ajouter** dans la barre d’outils pour placer une carte, une grille, un document ou un composant de maquette.
- Sur un écran tactile, déplacer la vue à deux doigts ou écarter les doigts pour zoomer autour de leur milieu.
- Utiliser `Ctrl+F` ou `⌘F` pour retrouver un objet sur le canevas. Les filtres par type, couleur, étiquette et dernière modification montrent chacun leur nombre d’objets. Un éditeur peut remplacer du texte dans un objet ou un lot. Le serveur refuse le lot si un texte a changé entre-temps.
- Dans **Mes tableaux**, combiner les filtres par propriétaire, statut et favoris. Trier par dernière modification, date de création ou nom. **Rechercher dans les contenus** retrouve des titres, descriptions, objets et commentaires dans les tableaux accessibles. Le volet **Informations du tableau** permet aux éditeurs de modifier la description et le statut.
- Dans **Mes tableaux**, choisir **Importer**, puis **PDF** pour feuilleter un fichier local et créer un tableau privé avec les pages choisies. Pour un PDF déjà présent dans **Fichiers du tableau**, les éditeurs habilités peuvent choisir **Extraire les pages** pour les placer dans le tableau courant. Chaque page devient une image dans un cadre.
- Dans les propriétés d’une image, renseigner son texte alternatif ou la marquer comme décorative. Le Plan et le SVG exporté reprennent ses informations d’accessibilité.
- Choisir **Vue Kanban** dans les options du tableau pour créer des cartes, déplacer leur statut, régler leur priorité ou échéance et les attribuer à un membre. Le titre d’une carte ouvre sa position sur le canevas. L’attribution expire avec l’accès du membre au tableau.
- Dans **Chronologie du tableau**, ajouter un jalon avec une date, un titre et une couleur. Depuis la liste **Jalons**, rejoindre sa date. Les versions nommées et les archives JSON conservent le calendrier.
- Dans un tableau d’organisation, le propriétaire peut choisir **Déplacer vers un autre espace**. L’aperçu détaille les changements d’accès avant la confirmation. Le lien du tableau reste valable pour ses membres autorisés.
- Un propriétaire peut choisir **Vue de départ** dans les options pour enregistrer le centre et le zoom affichés. Les liens directs continuent d’ouvrir leur objet ou leur discussion.
- Ouvrir **Vue d’ensemble**, près du zoom, pour déplacer la vue dans la mini-carte. Les flèches déplacent la vue, `Maj` accélère le mouvement et `Début` revient vers le centre du tableau. Dans **Mes tableaux**, marquer un tableau comme favori pour le retrouver dans la liste **Favoris**.
- Choisir une forme dans la barre d’outils. Les propriétés permettent de modifier le remplissage, le contour, l’opacité et la mise en forme des libellés.
- Dans les propriétés d’une note autocollante, ajouter ou réutiliser jusqu’à huit étiquettes. Le plan filtre par étiquette exacte et la recherche dans les contenus retrouve aussi leurs libellés.
- Ouvrir une grille synchronisée depuis les propriétés de sa copie. Un membre éditeur des deux tableaux peut choisir **Modifier les cellules** et enregistrer sur l’original. Si les données ont changé pendant la saisie, recharger les cellules avant de reprendre.
- Choisir **Importer un classeur Excel** dans les options du tableau ou la palette de commandes. Sélectionner une feuille visible et vérifier l’aperçu. La feuille devient une grille modifiable de 100 lignes et 26 colonnes au maximum.
- Double-cliquer sur une ligne, flèche ou connexion pour saisir son libellé. Il reste centré entre les extrémités quand l’une d’elles se déplace.
- Les propriétés d’une connexion règlent aussi le trajet droit, coudé ou courbe, le motif du trait et la flèche à chaque extrémité.
- Depuis les propriétés d’un objet, associer une adresse HTTP ou HTTPS. Les membres du tableau peuvent ouvrir la destination dans un onglet distinct.
- Dans la palette, choisir **Créer une carte mentale**. Dans un libellé, `Tab` ajoute un enfant et `Entrée` ajoute un nœud frère quand un parent existe. Les propriétés donnent aussi accès à ces actions.
- Ouvrir **Dessin à main levée** près du crayon pour régler séparément les outils. La gomme (`E`) efface les tracés touchés par un clic ou un geste. Les réglages sont repris dans ce navigateur pour le même compte.
- Copier, couper et coller une sélection avec `Ctrl+C`, `Ctrl+X` et `Ctrl+V`, ou les équivalents `⌘` sur macOS. `Ctrl+D` duplique la sélection sur le tableau. Le collage place les objets au centre de la vue et relie les connecteurs aux objets copiés dans la même sélection.
- Dans **Disposition**, regrouper, aligner et espacer les objets ou régler leur ordre de superposition. `Ctrl+G` groupe et `Ctrl+Maj+G` dissocie. Un clic sélectionne le groupe entier. Le double-clic et le plan du tableau donnent accès à ses membres. Les changements de disposition acceptent jusqu’à 200 objets à la fois. Les cadres restent derrière le contenu du tableau.
- La flèche à côté de **Note** ouvre **Ajouter des notes en série**. Saisir ou coller une idée par ligne, vérifier l’aperçu et confirmer jusqu’à 100 notes. Le lot s’annule et se rétablit en une seule fois. La palette de commandes propose la même action.
- Utiliser **Partager** pour inviter. Dans un espace de travail, taper le nom d’un membre et le choisir : il entre aussitôt. Pour toute autre adresse, Canevif prépare un lien à usage unique, valable 24 heures ou 7 jours, à copier ou à envoyer depuis sa propre messagerie ; il n’envoie aucun courriel. **Invitations en attente** les liste et les annule. En HTTP, sur une instance d’essai, une adresse déjà inscrite reçoit l’accès directement. Le lecteur suit le tableau, le commentateur peut aussi participer aux discussions et l’éditeur agit sur les objets.
- Sur un tableau personnel dont les liens visiteurs sont activés, choisir une durée et, si souhaité, **Protéger par une phrase secrète**. Transmettre la phrase séparément et retirer le lien pour fermer les visites.
- Demander l’accès depuis une adresse de tableau ou demander un rôle supérieur dans **Partager**. Le propriétaire examine la demande et confirme le rôle à accorder.
- Créer une organisation et ses espaces privés depuis **Mes tableaux**. Les membres rejoignent l’organisation par invitation et disposent des droits définis dans chaque espace. Le volet de partage d’un tableau affiche les droits hérités au propriétaire.
- Ouvrir **Journal d’audit** dans **Espaces de travail** pour consulter les actions de votre organisation. Filtrer par date UTC, acteur, action ou identifiant d’objet, puis choisir **Télécharger le CSV** pour exporter les filtres appliqués.
- Dans **Espaces de travail**, ouvrir **Groupes d’annuaire** pour consulter le catalogue de l’organisation. Si vous possédez aussi le tableau, ouvrir **Partager → Options avancées → Accès par groupe** pour choisir un groupe de l’annuaire actif et lui attribuer un rôle.
- Ouvrir **Gérer mes sessions** depuis **Mes tableaux** pour fermer une autre session ou l’ensemble des autres sessions.
- Ouvrir **Historique** pour consulter les versions automatiques et enregistrer une version nommée. Le propriétaire peut prévisualiser une version et la restaurer dans une copie privée. Les versions nommées couvrent jusqu’à 20 instantanés et 64 Mio par tableau. Les versions automatiques ont leur propre rétention.
- Dans **Suppressions récupérables**, un éditeur peut remettre un objet sur son tableau pendant les 30 minutes qui suivent sa suppression, dans la limite de la rétention locale.
- **Tableaux archivés** permet au propriétaire de récupérer le tableau original en privé pendant 90 jours.
- Ouvrir **Atelier** pour lancer un minuteur ou un vote. Les résultats apparaissent à la clôture. Utiliser **Présenter** sur un tableau avec des cadres pour parcourir les sections.
- Dans **Atelier**, ouvrir **Activités** pour proposer un sondage à choix unique ou multiple, une échelle, une réponse libre, un nuage de mots, un classement, une matrice ou un quiz. Chaque membre peut mettre sa réponse à jour pendant la collecte. Les résultats deviennent visibles à la clôture sans attribution aux comptes.
- Dans une présentation commune, **Quiz de la présentation** répartit les manches sur plusieurs cadres. Avec une durée, l’animateur peut choisir **Bonus de vitesse**. Une bonne réponse vaut alors 500 à 1 000 points selon le temps restant. Le classement pseudonyme apparaît après publication sur le dernier cadre. [Barème](specs/010-quiz-vitesse/spec.md)
- Dans **Activités**, le propriétaire peut copier le lien de participation destiné aux membres du tableau. Ce lien ouvre la question et les résultats sur téléphone. La connexion par l’organisation reprend l’activité après le retour du fournisseur.
- Après la clôture d’une activité, un éditeur peut confirmer **Ajouter les résultats en grilles** ou **Ajouter les résultats en notes**. Le tableau conserve les résultats de la synthèse sous forme d’objets éditables.
- Ouvrir **Ordre de présentation** dans les options du tableau pour déplacer ou omettre des cadres. Ce réglage s’applique à la présentation et au PDF et conserve tous les cadres sur le canevas.
- Ouvrir **Notes du présentateur** dans les propriétés d’un cadre ou pendant une présentation. Chaque compte retrouve ses notes après enregistrement. Un brouillon en cours reste disponible quand le volet se referme dans le même tableau.
- Choisir **Réagir** pendant un atelier ou une présentation. Les réactions sont visibles quelques secondes par les membres présents et restent hors de l’historique du tableau.
- Ouvrir **Chat du curseur** pour montrer un message aux membres connectés pendant la frappe. Entrée prépare un nouveau message et Échap ferme le champ. Les bulles expirent et le chat se suspend pendant un tour privé.
- Ouvrir **Discussion du tableau** depuis la barre supérieure pour retrouver les derniers échanges. Les lecteurs peuvent consulter la discussion. Les commentateurs et les éditeurs peuvent aussi écrire. **Messages précédents** remonte dans les 500 échanges conservés. Pendant une réflexion privée, la discussion reste visible par les membres du tableau.
- Activer **Pointeur laser** depuis la palette ou les commandes de présentation. Maintenir le pointeur et le déplacer pour montrer une zone aux participants présents.
- Dans **Atelier**, ouvrir une **Réflexion privée** pour préparer des notes visibles uniquement par leurs auteurs. La confirmation de publication les ajoute au tableau. Une publication anonyme affiche une attribution commune dans l’application.
- Commenter avec l’icône **Commentaire** ou la touche `C`, puis cliquer sur un objet ou à un endroit libre du tableau. Cliquer la pastille ouvre le fil pour répondre, le résoudre ou passer au suivant ; la glisser le déplace. Le volet **Commentaires** garde les fils résolus.
- Saisir `@` dans un commentaire et choisir un membre dans les suggestions. Le destinataire retrouve la mention dans **Activité** et peut ouvrir la discussion. Un éditeur peut choisir `@tableau` pour prévenir les membres du tableau.
- Sélectionner **Suivre le fil** dans une discussion pour recevoir ses réponses dans **Activité**. La notification ouvre la réponse correspondante.
- Cliquer sur l’avatar d’une personne, en bas du tableau, pour suivre sa vue. Le survol, un clic droit ou un appui long montre ses autres options. Naviguer soi-même ou choisir **Arrêter** y met fin. Depuis son propre avatar, un éditeur choisit **Demander à être suivi**. La personne qui anime peut **Rassembler les participants ici**, **Prendre la main** pour garder tout le monde sur sa vue, puis **Libérer**. Une personne qui saisit du texte, navigue ou présente reçoit une proposition au lieu d’être déplacée. Un vote ou une réflexion privée arrête les suivis.
- Ouvrir **Personnes** en haut du tableau pour voir qui est en ligne ou hors ligne et le rôle de chacun. La personne qui anime peut aussi masquer les curseurs des participants depuis son avatar.
- Exporter le tableau en PNG, SVG, PDF, CSV ou JSON depuis le menu. **Exporter la sélection en CSV** inclut le texte et les liens des objets sélectionnés, ainsi que le contenu des cadres sélectionnés. Le PDF contient tout le tableau sur une page. **Exporter les zones en PDF** produit une page par zone incluse dans la présentation, jusqu’à 30 pages, et annonce les objets laissés en dehors. Le SVG conserve les formes et le texte modifiables, avec les images matricielles intégrées. Importer une archive JSON depuis la liste des tableaux pour créer une copie privée des objets avec leur ordre de présentation.
- Après une coupure, continuer à éditer dans le tableau déjà ouvert. Quand l’application est de nouveau joignable, le même compte retrouve les modifications en attente déjà enregistrées dans ce navigateur. Le statut du tableau indique la reprise de la connexion et la synchronisation.
- Insérer une grille depuis les commandes. Les propriétés permettent de modifier les cellules, les lignes et les colonnes et d’exporter les données en CSV.
- Choisir **Importer un document Word** dans les options du tableau pour prévisualiser puis insérer les titres et paragraphes d’un fichier local .docx comme document éditable. Le fichier accepte jusqu’à 2 Mio et le document jusqu’à 64 blocs. Les structures non prises en charge affichent un refus avant insertion.
- Choisir **Importer un CSV** dans les options du tableau pour créer une grille éditable depuis un fichier UTF-8. La grille accepte jusqu’à 100 lignes et 26 colonnes. Les séparateurs pris en charge sont la virgule, le point-virgule et la tabulation.
- Ouvrir **Chronologie du tableau** pour voir les cartes à la semaine, au mois ou au trimestre. Sélectionner une carte pour saisir son début et son échéance. Glisser une barre pour déplacer la période, ou glisser une extrémité pour modifier une date. Les cartes sans date restent disponibles dans la vue.
- Dans **Dépendances** d’une carte, choisir **Bloque** ou **Bloquée par**, puis la carte liée. Le lien apparaît dans la chronologie et sur le canevas. Retirer les dépendances avant de supprimer une carte liée.
- Ouvrir **Apparence du tableau** pour choisir le fond commun et la grille personnelle. La grille à points ou à lignes peut aimanter la création, le redimensionnement et le déplacement des objets. Le lecteur choisit aussi son motif de grille.
- Ouvrir **Table des cartes** pour éditer les titres, descriptions et estimations des cartes du canevas. Filtrer, trier, grouper et calculer les estimations dans la même vue. Le CSV suit les filtres et l’ordre d’affichage.
- Choisir **Bloc de code** ou **Document** dans la palette, puis placer l’objet. Le bloc conserve son indentation. Le document organise les paragraphes, intertitres, puces et tâches et s’exporte en Markdown. **Exporter le document publié en PDF** télécharge la dernière version enregistrée sous forme de texte sélectionnable, selon les droits du tableau. Consultez le [répertoire de l’export PDF](docs/project/feature-parity.md#pdf-dun-document-publié) pour les caractères pris en charge.
- Choisir **Graphique** dans la palette ou le créer depuis les propriétés d’une grille. Choisir les catégories et valeurs pour obtenir une copie éditable. Afficher les mêmes données en barres, en courbe ou en secteurs et les exporter en CSV.
- Ouvrir **Fichiers du tableau** pour joindre ou télécharger un PDF, une image PNG, JPEG ou WebP, un fichier texte ou un CSV. Un éditeur peut récupérer un fichier retiré pendant quinze minutes.
- Choisir un **Cadre parent** depuis les propriétés d’un objet. Glisser un cadre à l’intérieur d’un autre pour l’imbriquer. Maintenir `Ctrl` ou `⌘` pendant le glissement pour le superposer. Le déplacement d’un cadre entraîne ses descendants.
- Choisir un **Écran cible** dans les propriétés d’un objet, puis ouvrir **Lire le prototype** pour suivre les zones cliquables et partager un lien vers l’écran courant.
- Dans **Notifications du tableau**, activer **Suivre tous les fils du tableau**. Les commentaires permettent d’exclure un fil tout en gardant ses mentions directes.
- Dans les propriétés d’un cadre, le propriétaire peut choisir **Préparer une révélation**. Les notes préparées deviennent visibles sur le tableau quand il sélectionne **Révéler sur le tableau**.
- Activer les **Guides d’alignement** dans l’apparence du tableau pour aligner les bords et les centres pendant un déplacement d’objet ou de groupe. Ce réglage est personnel.
- Installer Canevif depuis le menu d’un navigateur compatible pour l’ouvrir dans une fenêtre dédiée. En cas de coupure au lancement, la page de dépannage propose de réessayer. Un tableau déjà ouvert conserve son parcours de synchronisation.

## Vérifier le projet

```powershell
pnpm check
pnpm test
pnpm build
pnpm exec playwright install chromium firefox webkit
$env:MONAPP_ALL_BROWSERS = '1'
pnpm test:e2e
```

Le scénario protocolaire utilise une base éphémère et des comptes de test. Le banc navigateur utilise le build local et des pages Chromium instrumentées.

```powershell
pnpm test:load --clients 120 --objects 5000 --seconds 1200
pnpm test:browser-load --clients 120 --browsers 12 --objects 5000 --seconds 30
```

Le scénario protocolaire accepte `--exercise-versions` pour capturer et restaurer un état intermédiaire sous charge. L’option `--exercise-arrangement` vérifie que chaque éditeur reçoit le même changement groupé et que les groupes persistent après redémarrage. Le banc navigateur accepte `--diagnostics` et `--browser-processes` pour distinguer la composition des pages partageant un même processus des exécutions isolées sur le poste. `--ui-edits` utilise les champs de l’application dans Chromium et mesure le journal IndexedDB ainsi que le délai jusqu’à l’envoi. Le guide de sondes décrit la recette sur plusieurs postes. [Recette](docs/quality/product-recipe.md) · [Sondes Chromium](docs/quality/browser-probes.md) · [Périmètre fonctionnel](docs/project/feature-parity.md)

## État de la recette

La version locale passe 658 tests Node. Les 33 scénarios ciblés sur Chromium, Firefox et WebKit couvrent l’import Excel, la collaboration sur une grille liée, les exports PowerPoint et l’import Visio. Le paquet Windows antérieur `579c3329` installe 35 dépendances hors ligne et vérifie 426 fichiers. Sa copie portable vérifie 11 078 fichiers et retrouve une session dans la sauvegarde sous Node.js 24. [Recette produit](docs/quality/product-recipe.md) · [Installation locale](.local/recette-paquet-grilles-synchronisees-durable.log) · [Restauration](.local/recette-paquet-grilles-synchronisees-portable-restauration.log)

Sur le gel `26b54b94`, 120 éditeurs WebSocket simulés ont acquitté leurs 289 440 écritures en vingt minutes, avec un aller-retour simulé de 80 ms. Après redémarrage, le contrôle retrouve le tableau final et restaure une version intermédiaire. Le p95 du lot de 200 objets dépasse légèrement la cible. La fluidité sur plusieurs postes, le déploiement partagé et la parité fonctionnelle complète restent à qualifier. [Banc d’endurance](.local/recette-charge-endurance-26b54b94-120-10000-1200.json) · [Plan et preuves](docs/plans/current.md)
## Exploitation

La [sauvegarde](docs/operations/postgresql.md#sauvegarder-et-restaurer) se fait en service et se vérifie. Le fichier contient des données privées du projet. Les exigences d’identité, de TLS, de restauration et de capacité d’une installation partagée sont décrites dans le runbook. [Runbook](docs/operations/runbook.md)

[Règles du projet](AGENTS.md) · [Rapport de bootstrap](docs/quality/bootstrap-report.md)
