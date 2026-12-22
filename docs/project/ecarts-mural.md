# Écarts avec Mural

**Audit en cours**, commencé le 22 décembre 2026. Demande du propriétaire : « Que ce soit un vrai clone de Mural. »

Ce document relève ce qu’une personne habituée à Mural ferait dans Canevif et qui manque, marche autrement ou surprend. Il complète la [référence Mural](../../specs/018-experience-mural/reference-mural.md) et prépare les lots suivants. Les modèles de tableaux sont hors sujet.

## Méthode

- **Mural** : documentation publique seulement, environ 280 pages d’aide et de produit et les notes de version, lues le 22 décembre 2026. Aucune connexion à Mural. Rien n’est copié : les descriptions sont reformulées.
- **Canevif** : version `42681b1`, essayée à la souris et au clavier dans Chromium, à 1440 × 900 puis à 390 × 844 avec toucher, sur des comptes inventés. Captures gardées en local.
- **Poids** : 1, se voit dans les dix premières minutes ; 2, courant ; 3, rare.
- **Lot** : celui qui couvre l’écart. Les lots 19 et suivants sont nouveaux.

## Relevé par domaine

### Canevas, navigation et clavier

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Taper sur un objet sélectionné | On clique la forme et on écrit. [aide](https://support.mural.co/s/article/working-with-shapes) | Rien ne s’écrit : chaque lettre change d’outil. « note » finit sur la gomme. Après avoir posé un carré, « Dans la forme » a créé un post-it parasite contenant « la forme ». | 1 | 21 |
| Tirer une sélection ou un groupe par le vide | On attrape l’ensemble entre deux objets. [notes du 07/10 et du 16/12/2025](https://www.mural.co/blog/product-release-notes-2025) | Le geste désélectionne et trace un cadre ; rien ne bouge. | 1 | 21 |
| Glisser depuis la barre de gauche | On tire l’objet sur le canevas ; la barre retient le dernier choisi. [note du 28/05/2025](https://www.mural.co/blog/product-release-notes-2025) | Rien n’est créé : les boutons n’acceptent que le clic. Le glisser marche depuis les panneaux. | 1 | 21 |
| Repères d’alignement | Actifs d’office : une ligne apparaît et l’objet s’aimante. Ctrl les suspend. [aide](https://support.mural.co/s/article/override-auto-alignment-lines) | Coupés d’office. Une note lâchée à 3 px du voisin y reste, sans ligne. Réglage caché : menu du titre, Affichage, Apparence. | 1 | 21 |
| Guide de démarrage | À la première entrée, un parcours montre comment créer, écrire, naviguer et inviter. On peut le rouvrir. [aide](https://support.mural.co/s/article/in-app-getting-started-guide) | Absent. Un tableau neuf montre une icône, « Un tableau à remplir » et une phrase sur le double-clic. | 1 | 28 |
| Mini-carte | Image réduite du tableau et de son contenu. [aide](https://support.mural.co/s/article/introduction-to-the-canvas-and-navigation) | 24 post-it de six couleurs et une zone donnent des tirets verts identiques. Clic et glissement marchent. | 1 | 28 |
| Alt+glisser | Duplique l’objet tiré. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Copie post-it, formes et textes. Zone, image, tableau, dessin, ligne, carte : aucune copie, et l’original est déplacé. | 2 | 21 |
| Double-clic sur un post-it, puis Tab | Ajoute à la suite une note du même type. [aide](https://support.mural.co/s/article/add-a-sticky-note) | Marche en fin de saisie. Sur une note déjà écrite, Tab part vers la barre d’outils. | 2 | 21 |
| Zoom avec un objet sélectionné | « + » et « − » zooment autour de la sélection. [note du 09/12/2025](https://www.mural.co/blog/product-release-notes-2025) | Autour du centre de la vue : après trois « + », l’objet sort de l’écran. | 2 | 21 |
| Raccourcis après un clic sur une barre | Ils demandent que le canevas ait le focus ; Alt+= le rend. [aide](https://support.mural.co/s/article/mural-screen-reader-and-keyboard-features-improve-canvas-accessibility) | Après « + » ou Main, Alt+1, Ctrl+Alt+0, Ctrl+Alt+N et Alt+M restent muets jusqu’au clic suivant. **Incertain** : Mural fait peut-être pareil. | 2 | 28 |
| Menu Aide du tableau | Vidéo, guide, raccourcis, centre d’aide, assistance. [aide](https://support.mural.co/s/article/access-a-mural-s-help-menu) | Raccourcis, Trouver une action, Vérifier l’accessibilité. Ni guide ni documentation. | 2 | 28 |
| Second clic sur la main | Revient à l’édition, comme Échap. [aide](https://support.mural.co/s/article/navigate-a-mural-without-accidentally-moving-objects) | La main reste active ; Échap revient. | 3 | 28 |
| Lettres D et H | D entre et sort du dessin ; H maintenu donne le laser. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Les deux marchent. La bulle annonce « Dessiner (P) », et H tapé brièvement garde la main. | 3 | 28 |
| Ctrl+Alt+C | Crée un connecteur. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Arme l’outil sans rien créer. Avec une sélection, copie son style. | 3 | 28 |
| Alt+Maj+glisser | Duplique une zone sans son contenu. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Marche par le bord ou le titre, pas par l’intérieur de la zone sélectionnée. | 3 | 28 |
| Alt+↑ et Alt+↓ | Choisissent un type d’objet ; Alt+→ ne parcourt plus que ce type. [aide](https://support.mural.co/s/article/mural-screen-reader-and-keyboard-features-improve-canvas-accessibility) | Vont au premier objet du type suivant, sans message ; Alt+→ reprend ensuite tous les types. | 3 | 28 |
| Annonces au clavier | Chaque objet atteint est lu : type, couleur, texte, position ; une zone annonce son contenu. [aide](https://support.mural.co/s/article/mural-screen-reader-and-keyboard-features-improve-canvas-accessibility) | Alt+→ n’annonce rien. Alt+D sur une zone dit seulement « Zone · Ma zone ». | 3 | 28 |
| X maintenu au survol | Agrandit l’objet, légèrement transparent. [aide](https://support.mural.co/s/article/pop-out-mural-objects) | L’agrandit d’environ 1,6 fois, dans un cadre opaque décalé. | 3 | 28 |
| Liste des raccourcis | Panneau, par fonction. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Fenêtre qui bloque et floute le tableau, en une longue colonne sans recherche. | 3 | 28 |
| Aligner sur la grille | Réglage à part de l’affichage de la grille. [aide](https://support.mural.co/s/article/navigate-your-mural-and-canvas) | Grisé quand la grille est masquée. **Incertain** : l’aide ne dit pas s’il agit alors. | 3 | 28 |
| Envoyer vers un écran tactile | Un code à six chiffres ouvre le tableau sur l’écran d’une salle. [aide](https://support.mural.co/s/article/send-an-existing-mural-to-an-interactive-touchscreen-display) | Absent. | 3 | à décider |

### Téléphone et tablette

Vu à 390 × 844, gestes au doigt simulés.

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Ajouter un post-it | Toucher l’icône pose la note, zoome dessus et ouvre le clavier. [aide](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device) | L’icône ouvre des couleurs, puis la saisie, sans zoom. Tableau à 15 % : note de 24 px, texte de 4 px, on écrit à l’aveugle. | 1 | 27 |
| Suivre quelqu’un | La vue s’ajuste pour montrer la même chose que la personne suivie. [aide](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device) | Même centre et même zoom, pas le même cadre : trois notes à l’ordinateur, une seule au téléphone. | 2 | 27 |
| Dessiner | Crayon en bas de l’écran, réglages, puis bouton de fin. [aide](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device) | Rangé sous « … ». « Terminer le dessin » sort de l’écran : il finit à 435 px sur 390. | 2 | 27 |
| Supprimer | Toucher l’objet, puis la corbeille. [aide](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device) | Barre de 769 px pour 374 visibles, sans indice : balayer deux fois, « … », puis le dernier de douze choix. | 2 | 27 |
| Photos | Plusieurs photos à la fois, ou prise de vue. [aide](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device) | Une seule à la fois. Le panneau parle de glisser et de Ctrl+V. | 2 | 27 |
| Appui long | Ouvre le menu contextuel sur tablette. [note du 22/09/2026](https://www.mural.co/blog/product-release-notes) | N’ouvre rien ; un bouton « … » le remplace. | 2 | 27 |
| Taille des boutons | Non précisée. | Outils du bas de 38 px, commandes du haut de 40 px, alors que la barre d’objet est à 44 px. | 2 | 27 |
| Textes | Propres au téléphone. | « Double-cliquez », « Ctrl+V », « glissez ou cliquez ». | 3 | 27 |
| Stylet et rotation au doigt | Mode de dessin au stylet ; rotation au doigt. [note du 22/09/2026](https://www.mural.co/blog/product-release-notes) | D’après le code : le stylet agit comme une souris, la poignée de rotation refuse le toucher. | 3 | 27 |

## Ce qui demande un compte, une clé, une dépense ou un fournisseur d’IA

Aucune fiche : le propriétaire décide. Ces fonctions existent chez Mural d’après ses pages publiques, lues le 22 décembre 2026.

| Fonction de Mural | Ce qu’elle apporterait | Ce qu’il faut |
|---|---|---|
| Idées, cartes mentales et schémas à partir d’une demande | Démarrer sans page blanche | Fournisseur d’IA : clé, coût à l’usage, accord sur l’envoi du contenu |
| Corriger, réécrire, raccourcir, traduire | Mettre au propre après un atelier | Même fournisseur |
| Résumer, regrouper par thème ou par ton, proposer un titre | Gagner du temps de synthèse. Canevif a déjà un résumé par extraits et un regroupement par mots partagés, sans IA | Même fournisseur |
| Photo de post-it en papier vers des notes | Ne plus retaper après un atelier en salle | Fournisseur de reconnaissance d’images |
| Compte rendu de réunion vers un tableau d’actions | Garder une suite après la réunion | IA et accès à la transcription |
| Assistant extérieur qui lit et modifie un tableau (connecteur MCP, Copilot) | Travailler sur un tableau depuis un autre outil | Règles d’accès à décider ; Copilot demande un accord d’administrateur |
| GIF et photos avec recherche | Illustrer sans quitter le tableau | Clés GIPHY et Unsplash, conditions d’affichage de chacun |
| Très grande bibliothèque d’icônes | Trouver presque n’importe quel mot. Le lot 20 passe déjà de 81 à 2 140 icônes, sans clé | Compte et clé Noun Project, conditions et tarif à lire |
| Icônes AWS, Azure et Google Cloud | Schémas d’architecture | Lire et accepter les conditions de chaque marque |
| Cartes Jira, Azure DevOps, GitHub, Linear, Asana, Planner, Salesforce | Suivre des tâches dans le tableau, accordées dans les deux sens | Un compte et une autorisation par service |
| Google Drive, OneDrive, SharePoint, agenda | Choisir un fichier ou joindre un tableau à une réunion | Application déclarée chez Google et Microsoft |
| Messages dans Slack et Teams | Être prévenu là où l’équipe travaille | Application déclarée chez chacun |
| Fiches de personne depuis LinkedIn | Cartes d’acteurs en un collage | Fournisseur de données payant, question de vie privée |
| Invitations, mentions et résumés par e-mail | Prévenir quelqu’un qui n’est pas connecté | Service d’envoi d’e-mails et domaine vérifié |
| Applications iPhone, iPad et Android | Présence dans les magasins, stylet et appareil photo natifs | Comptes développeur payants, développement à part |

## Sections de la référence qui restent à comparer

Faites : 8 gestes et raccourcis, 13 mobile. Relevés en cours : 1 coquille, 2 panneaux d’outils, 3 barre d’objet, 4 menus contextuels, 5 sélection et liaisons, 6 zones, 7 texte, carte mentale et dessin, 9 animation, 10 personnes, commentaires, recherche et plan, 11 partage, 12 accueil, 13 visiteur. À ajouter : import et export, notifications, nouveautés de 2025 et 2026.
