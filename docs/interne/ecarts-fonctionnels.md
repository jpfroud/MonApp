# Écarts fonctionnels avec Mural

Relevé du 22 décembre 2026, relu ligne à ligne dans le code le 25 décembre. Demande du propriétaire : « Que ce soit un vrai clone de Mural. »

Ce document relève ce qu’une personne habituée à Mural ferait dans Canevif et qui manque, marche autrement ou surprend. Il complète la [référence Mural](../../specs/018-experience-mural/reference-mural.md) et a préparé les lots 19 à 42. Les modèles de tableaux étaient hors sujet : ils sont venus au lot 71.

**237 écarts : 44 se voient dans les dix premières minutes, 118 sont courants, 75 rares.** Le vote, le minuteur, la recherche, les formes et la plupart des raccourcis sont déjà proches de Mural. Ce qui trahit la différence, ce sont les premiers gestes : taper, tirer, coller, relier des idées.

## Où en est-on, le 25 décembre 2026

**Les lots 19 à 42 sont livrés, puis complétés jusqu’au lot 82.** Cette section dit ce qui reste. Plus bas, les tableaux par sujet, les « plus visibles » et les cinquante gestes décrivent Canevif **tel qu’il était le 22 décembre** : ils gardent l’origine et les liens lus, pas l’état présent.

### Ce qui reste, sans service extérieur

| Sujet | Ce qui manque encore | Usage |
|---|---|---|
| Image déposée | Réduite à 1 400 px ; un GIF de plus de 560 Ko environ garde sa seule première image, et un message le dit | courant |
| SVG déposé | Changé en image de 2 880 px : net jusqu’à 400 % s’il garde sa taille de départ | rare |
| PDF posé en images | Refusé sur un canevas borné | rare |
| Verrou « animateurs seulement » | Un seul niveau pour un objet déjà dans une zone ou un groupe | atelier |
| « Supprimer malgré le verrou » | Pas pour une zone en grille, un post-it de grille, un texte ou un tableau mis en forme | rare |
| Poignées d’une sélection mêlée | Absentes si elle contient un objet verrouillé, une copie liée ou un post-it de grille | rare |
| Tourner | Zones, tableaux, documents, cartes et nœuds restent droits ; l’aide de Mural ne tranche pas | rare |
| Zone en grille | Refusée si la zone est groupée ou contient un verrou ou une autre grille | rare |
| Coller un grand tableau | 100 lignes et 26 colonnes au plus ; 24 × 10 pour un tableau à colonnes typées | rare |
| Plan | Un groupe d’objets de plusieurs types n’y entre pas ; un croquis ne se masque pas : l’entourer d’une zone | rare |
| Journal d’activité | Les objets seulement : ni arrivées, ni exports, ni minuteur, ni vote | rare |
| Refus d’une demande d’accès, ajout à un tableau | Rien ne les annonce à la personne concernée | courant |
| Phrase secrète d’un lien visiteur | S’ajoute et se change ; pour l’enlever, il faut un nouveau lien | rare |
| Votes sur un PNG ou un PDF | Absents. L’aide de Mural n’en dit rien ; le CSV donne les nombres | à vérifier devant Mural |

**Différences gardées.** Ctrl+Alt+C copie le style quand un objet est choisi et prend le connecteur sinon. Fusionner des cellules remplies garde leurs textes. Les curseurs sont suspendus en mode privé. Pas d’archive HTML.

Le reste attend un [accord du propriétaire](#ce-qui-attend-un-accord-du-propriétaire) ou un [service extérieur](#ce-qui-demande-un-compte-une-clé-une-dépense-ou-un-fournisseur-dia).

## Les plus visibles le 22 décembre, dans l’ordre

Les 44 écarts de poids 1. Les tableaux par sujet, plus bas, donnent le détail et le lien lu ; ils sont triés de la même façon, puis viennent les poids 2 et 3.

| Rang | Geste ou fonction | Dans Canevif | Lot |
|---|---|---|---|
| 1 | Taper sur un objet sélectionné | La lettre change d’outil, rien ne s’écrit | 20, transmis |
| 2 | Titre d’une zone neuve | Le nom tapé ne remplace pas « Zone » | 20, transmis |
| 3 | Écrire dans un tableau neuf | Aussitôt posé, il ne prend pas la frappe | 20, transmis |
| 4 | Cliquer dans un texte | Le clic ne place pas le curseur ; le double-clic sélectionne tout | 20, transmis |
| 5 | Contenu d’un tableau neuf | Trois titres d’exemple à effacer d’abord | 20, transmis ; taille : 31 |
| 6 | Créer sans donner de nom | Nom obligatoire | 36 |
| 7 | Première arrivée | Accueil vide, sans étape | 36 ; guide : 28 |
| 8 | Guide de démarrage | Absent | 28 |
| 9 | Repères d’alignement | Éteints au départ, réglage caché | 29 |
| 10 | Tirer une sélection ou un groupe par le vide | Désélectionne au lieu de déplacer | 16, transmis |
| 11 | Glisser depuis la barre de gauche | Rien ne se pose | 20, transmis |
| 12 | Ajouter un post-it | Au téléphone : panneau d’abord, puis texte illisible | 20, transmis |
| 13 | Icônes | 81 au total ; « camion » et « robot » ne donnent rien | 21, transmis |
| 14 | Émojis | 90 au total, recherche presque muette | 21, transmis |
| 15 | Coller une adresse web | Un simple texte, sans carte | 23 |
| 16 | Première image d’un tableau | La vue saute, l’image tombe ailleurs | 25 |
| 17 | Déposer un document | Word, Excel, vidéo : refusés sans un mot | 37 |
| 18 | Inviter par adresse | Impossible dans l’application livrée | 26 |
| 19 | Texte des autres pendant la frappe | N’apparaît qu’à la fin de la saisie | 42 |
| 20 | Commenter n’importe où | Seulement sur un objet | 08, transmis |
| 21 | Envoyer un commentaire | Entrée va à la ligne | 08, transmis |
| 22 | Ajouter une ligne ou une colonne | Aucun « + » au survol | 31 |
| 23 | Largeur d’une colonne, hauteur d’une ligne | Toujours égales ; le geste déplace le tableau | 31 |
| 24 | Cellule à la taille du contenu | Le texte long est coupé | 31 |
| 25 | Post-it, image ou forme dans une cellule | Ne suivent pas le tableau | 38 |
| 26 | Boutons + autour d’un nœud | Absents | 41 |
| 27 | Tab et Entrée sur un nœud choisi | N’ajoutent rien | 41 |
| 28 | Place d’un nœud neuf | Peut en recouvrir un autre | 41 |
| 29 | Nœud au texte long | Texte coupé | 41 |
| 30 | Déplacer toute la carte | Le nœud principal part seul | 41 |
| 31 | Supprimer un nœud | Ses enfants restent, détachés | 41 |
| 32 | Dessin terminé | Chaque trait est un objet à part | 34 |
| 33 | Entrée dans un titre | Ajoute une ligne au titre de la zone | 33 |
| 34 | Supprimer un post-it d’une grille | Refusé | 33 |
| 35 | Bibliothèque de contenu | Absente | 19 |
| 36 | Mini-carte | Des tirets verts à la place du contenu | 28 |
| 37 | Suivre quelqu’un | Deux clics au lieu d’un | 08, transmis |
| 38 | Réactions en direct | Six choix, rien ne vole | 30 |
| 39 | Présenter | Ignore le plan | 09, transmis |
| 40 | Menu Animer | Montré à un lecteur | 14, transmis |
| 41 | Visiteur pendant une séance | Invisible, et ne voit pas l’animation | 11, transmis |
| 42 | Profil | Ni nom ni mot de passe à changer | 26 ; avatar d’une tuile : 36 |
| 43 | Premier salon | Deux fenêtres de suite | 36 |
| 44 | Inscription | Adresse jamais vérifiée, pas de Google | externe |

## Défauts à corriger d’abord

**Tous corrigés, sauf le dernier** : sans courriel, un mot de passe oublié passe encore par l’administrateur, qui en pose un provisoire.

Plus graves qu’un écart : du contenu se perd, se montre à tort ou reste bloqué. Vus à l’écran, sauf le dernier, lu dans le code.

| Défaut | Lot |
|---|---|
| Mode privé lancé pendant qu’une personne écrit : sa note reste commune, l’animateur la lit. Un test actuel l’exige ; il est à changer | 30, point 1 |
| Texte en cours de frappe perdu si la page se recharge | 20, transmis |
| Deux personnes dans le même post-it : la dernière qui ferme efface les mots de l’autre, sans message | 42, point 1 |
| PDF d’un tableau qui a des zones : tout ce qui est à côté manque, sans message | 35, point 1 |
| Tableau de salon dupliqué ou restauré : il perd son salon et ne peut plus être déplacé | 36, point 1 |
| « Répondre » à un commentaire laisse le clavier au tableau : la réponse tapée change d’outil, le clic suivant crée un objet | 08, transmis |
| « Enregistrer une version » : le nom tapé ferme la fenêtre. Après vingt versions nommées, plus rien ne s’enregistre | 35, point 4 |
| Pages de PDF posées sur le tableau : impossibles à annuler | 37, point 3 |
| Post-it d’une zone en grille : impossible à supprimer | 33, point 1 |
| Mot de passe oublié : aucun moyen de revenir dans son compte | 18, point 8 |

## Lots proposés

Tous livrés ; l’ordre et l’effort ne servent plus qu’à l’historique.

Fiches de trente lignes au plus dans [`specs/018-experience-mural/lots/`](../../specs/018-experience-mural/lots), une par zone de l’interface. `max` là où une erreur montrerait un contenu privé ou ouvrirait un accès. **Ordre** : vague de lancement. **Visibilité** : 1 pour le lot dont un écart se voit le plus tôt.

| Ordre | Visibilité | Lot | Écarts 1 / 2 / 3 | Après | Pas en même temps que | Effort conseillé |
|---|---|---|---|---|---|---|
| 1 | 16 | [35 Exports, versions, journal](../../specs/018-experience-mural/lots/35-exports-versions-journal.md) | 0 / 9 / 1 | rien pour le point 1 ; 09 pour la suite | 32 | `max` |
| 1 | 13 | [33 Zones et grilles](../../specs/018-experience-mural/lots/33-zones.md) | 2 / 7 / 4 | rien | 38, 39, 41 | `high` |
| 1 | 14 | [19 Bibliothèque de contenu](../../specs/018-experience-mural/lots/19-bibliotheque.md) | 1 / 1 / 0 | rien : la base ne change pas | — | `max` |
| 1 | 3 | [28 Premiers pas, aide, mini-carte](../../specs/018-experience-mural/lots/28-premiers-pas-aide.md) | 3 / 2 / 6 | rien ; 20 et 29 pour le point 5 | — | `medium` |
| 1 | 21 | [32 Fenêtre Actions](../../specs/018-experience-mural/lots/32-fenetre-actions.md) | 0 / 1 / 0 | rien | 35 | `medium` |
| 2 | 15 | [30 Animer, compléments](../../specs/018-experience-mural/lots/30-animer-complements.md) | 1 / 10 / 6 | 20 pour le point 1 ; 08, 09 et 14 pour la suite | — | `max` |
| 2 | 1 | [31 Tableaux](../../specs/018-experience-mural/lots/31-tableaux.md) | 4 / 10 / 3 | 20 | 38, 39 | `high` |
| 2 | 4 | [29 Déplacer, dupliquer, aligner](../../specs/018-experience-mural/lots/29-deplacer.md) | 1 / 3 / 1 | 16, 20, et le point 2 du 33 | 27, 38, 41 | `high` |
| 2 | 5 | [23 Liens en carte](../../specs/018-experience-mural/lots/23-liens-en-carte.md) | 1 / 4 / 1 | 16 | 25, 40 | `high` |
| 2 | 20 | [22 Lien avec niveaux d’accès](../../specs/018-experience-mural/lots/22-lien-niveaux-acces.md) | 0 / 1 / 1 | 14 | 26 | `max` |
| 2 | 2 | [36 Accueil et salons](../../specs/018-experience-mural/lots/36-accueil-salons.md) | 4 / 12 / 5 | 15 | 18, 26 | `max` |
| 2 | 9 | [42 Texte des autres visible pendant la frappe](../../specs/018-experience-mural/lots/42-frappe-visible.md) | 1 / 1 / 0 | 20 pour le point 1 ; 24 et le point 1 du 30 pour la suite | 30 | `max` |
| 3 | 11 | [41 Cartes mentales](../../specs/018-experience-mural/lots/41-cartes-mentales.md) | 6 / 6 / 0 | 20, 29 | 33, 38 | `high` |
| 3 | 17 | [27 Téléphone et tablette](../../specs/018-experience-mural/lots/27-telephone.md) | 0 / 6 / 3 | 20 | 29, 34 | `medium` |
| 3 | 6 | [25 Coller et déposer](../../specs/018-experience-mural/lots/25-coller-deposer.md) | 1 / 7 / 6 | 16, 23 | 37 | `high` |
| 3 | 12 | [34 Formes, liaisons, dessin](../../specs/018-experience-mural/lots/34-formes-liaisons-dessin.md) | 1 / 6 / 4 | 29 pour les points 1 à 3 | 27 | `high` |
| 3 | 18 | [40 Barre d’objet, menus, verrous](../../specs/018-experience-mural/lots/40-barre-menus-verrous.md) | 0 / 4 / 10 | 13, 16, 23 | — | `high` |
| 3 | 8 | [26 Inviter, être prévenu, compte](../../specs/018-experience-mural/lots/26-partage-compte-notifications.md) | 2 / 4 / 6 | 09, 11, 14, 22 | 36 | `max` |
| 4 | 7 | [37 Documents](../../specs/018-experience-mural/lots/37-documents.md) | 1 / 1 / 2 | 25 | — | `high` |
| 4 | 10 | [38 Objets dans les cellules](../../specs/018-experience-mural/lots/38-objets-dans-cellules.md) | 1 / 1 / 1 | 31, 33 | 29, 39, 41 | `high` |
| 4 | 19 | [39 Tableau dynamique, planificateur](../../specs/018-experience-mural/lots/39-tableau-dynamique-planificateur.md) | 0 / 2 / 0 | 13, 31, 33 | 38 | `medium` |

Les lots 27, 29, 31, 33, 34, 38 et 41 touchent tous `src/Canvas.tsx` : à deux ou trois à la fois, pas tous ensemble.

### Transmis aux lots en cours

Tous livrés.

La session parente a rattaché ces écarts à des lots déjà ouverts. Chacun a reçu le détail, les liens lus et les lignes de code le 22 décembre 2026.

- **08** : commenter n’importe où ; Entrée envoie ; « Répondre » donne le clavier au champ ; un clic sur un avatar suit la personne ; curseurs, volet Personnes, noms des réactions.
- **09** : la présentation suit le plan ; plein écran, barre au survol, confettis ; consigne affichée ; Échap range d’abord le laser ; rôle modifiable dans Partager.
- **11** : le visiteur a un avatar, voit minuteur, laser, curseurs, réactions et présentation commune, ajoute une image et colle par le clic droit.
- **13** : vingt étiquettes par post-it ; texte entier au survol. **14** : commandes réservées aux animateurs, contrôlées par le serveur ; un lecteur ne voit pas le menu Animer.
- **18**, fiche écrite par le lot 15 : mot de passe perdu ou à changer (point 8), fichiers et personnes extérieures (9), couleurs de l’entreprise (10).
- **16** : tirer une sélection par le vide ; poignées d’une sélection mêlée ; raison affichée quand un collage est trop grand.
- **20 « Gestes directs »** : taper écrit, le clic place le curseur, rien ne se perd pendant la frappe, glisser depuis la barre, post-it au téléphone. **21 « Icônes »** : icônes, émojis et leur recherche.

## Méthode

- **Mural** : documentation publique seulement, environ 280 pages d’aide et les notes de version de 2024 à 2026, lues le 22 décembre 2026. Aucune connexion à Mural. Rien n’est copié : les descriptions sont reformulées.
- **Canevif** : version `42681b1`, essayée à la souris et au clavier dans Chromium, à 1440 × 900 puis à 390 × 844 avec toucher, sur des comptes inventés. Captures gardées en local. Les numéros de ligne des fiches valent pour cette version.
- **Poids** : 1, se voit dans les dix premières minutes ; 2, courant ; 3, rare. C’est une estimation, comme l’ordre ci-dessus.
- **Lot** : celui qui couvre l’écart. « Transmis » : envoyé à une session en cours. « Après accord » et « externe » renvoient aux deux sections qui suivent les tableaux. « Gardé » : écart voulu.
- **Contrôle** : deux relectures indépendantes ont comparé les écarts et les fiches avant leur raccourcissement, une troisième a relu les fiches 22, 23 et 42 ligne à ligne dans le code. Leurs constats sont intégrés ; les fiches corrigées n’ont pas été relues une seconde fois.

## Relevé par domaine, au 22 décembre

### Canevas, navigation et clavier

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Taper sur un objet sélectionné | On clique la forme et on écrit. [aide](https://support.mural.co/s/article/working-with-shapes) | Rien ne s’écrit : chaque lettre change d’outil. « note » finit sur la gomme. Après avoir posé un carré, « Dans la forme » a créé un post-it parasite contenant « la forme ». | 1 | 20, transmis |
| Cliquer dans un texte | Un clic place le curseur, deux prennent le mot, trois tout le texte. [note du 22/07/2025](https://www.mural.co/blog/product-release-notes-2025) | Le clic sur un objet déjà choisi ne fait rien ; le double-clic ouvre avec tout le texte sélectionné, donc la frappe suivante l’efface. | 1 | 20, transmis |
| Titre d’une zone neuve | On le tape aussitôt. [aide](https://support.mural.co/s/article/create-a-new-area) | Le titre reste « Zone » ; les lettres tapées changent d’outil. Un tableau neuf ne prend pas non plus la frappe. | 1 | 20, transmis |
| Tirer une sélection ou un groupe par le vide | On attrape l’ensemble entre deux objets. [notes du 07/10 et du 16/12/2025](https://www.mural.co/blog/product-release-notes-2025) | Le geste désélectionne et trace un cadre ; rien ne bouge. | 1 | 16, transmis |
| Glisser depuis la barre de gauche | On tire l’objet sur le canevas ; la barre retient le dernier choisi. [note du 28/05/2025](https://www.mural.co/blog/product-release-notes-2025) | Rien n’est créé : les boutons n’acceptent que le clic. Le glisser marche depuis les panneaux. | 1 | 20, transmis |
| Repères d’alignement | Actifs d’office : une ligne apparaît et l’objet s’aimante. Ctrl les suspend. [aide](https://support.mural.co/s/article/override-auto-alignment-lines) | Coupés d’office. Une note lâchée à 3 px du voisin y reste, sans ligne. Réglage caché : menu du titre, Affichage, Apparence. | 1 | 29 |
| Guide de démarrage | À la première entrée, un parcours montre comment créer, écrire, naviguer et inviter. On peut le rouvrir. [aide](https://support.mural.co/s/article/in-app-getting-started-guide) | Absent. Un tableau neuf montre une icône, « Un tableau à remplir » et une phrase sur le double-clic. | 1 | 28 |
| Mini-carte | Image réduite du tableau et de son contenu. [aide](https://support.mural.co/s/article/introduction-to-the-canvas-and-navigation) | 24 post-it de six couleurs et une zone donnent des tirets verts identiques. Clic et glissement marchent. | 1 | 28 |
| Alt+glisser | Duplique l’objet tiré. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Hors d’une zone, copie post-it, texte, rectangle et ellipse. **Dans une zone, toujours refusé** : « La sélection a changé. » Groupe, notes reliées, étoile, losange : rien. Zone, image, tableau, dessin, ligne : l’original part, sans copie. | 2 | 29 |
| Double-clic sur un post-it, puis Tab | Ajoute à la suite une note du même type. [aide](https://support.mural.co/s/article/add-a-sticky-note) | Marche en fin de saisie. Sur une note déjà écrite, Tab part vers la barre d’outils. | 2 | 20, transmis |
| Zoom avec un objet sélectionné | « + » et « − » zooment autour de la sélection. [note du 09/12/2025](https://www.mural.co/blog/product-release-notes-2025) | Autour du centre de la vue : après trois « + », l’objet sort de l’écran. | 2 | 29 |
| Raccourcis après un clic sur une barre | Ils demandent que le canevas ait le focus ; Alt+= le rend. [aide](https://support.mural.co/s/article/mural-screen-reader-and-keyboard-features-improve-canvas-accessibility) | Après « + » ou Main, Alt+1, Ctrl+Alt+0, Ctrl+Alt+N et Alt+M restent muets jusqu’au clic suivant. **Incertain** : Mural fait peut-être pareil. | 2 | 28 |
| Menu Aide du tableau | Vidéo, guide, raccourcis, centre d’aide, assistance. [aide](https://support.mural.co/s/article/access-a-mural-s-help-menu) | Raccourcis, Trouver une action, Vérifier l’accessibilité. Ni guide ni documentation. | 2 | 28 |
| Second clic sur la main | Revient à l’édition, comme Échap. [aide](https://support.mural.co/s/article/navigate-a-mural-without-accidentally-moving-objects) | La main reste active ; Échap revient. | 3 | 28 |
| Lettres D et H | D entre et sort du dessin ; H maintenu donne le laser. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Les deux marchent. La bulle annonce « Dessiner (P) », et H tapé brièvement garde la main. | 3 | 28 |
| Ctrl+Alt+C | Crée un connecteur. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Arme l’outil sans rien créer. Avec une sélection, copie son style. | 3 | 34 |
| Alt+Maj+glisser | Duplique une zone sans son contenu. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Marche par le bord ou le titre, pas par l’intérieur de la zone sélectionnée. | 3 | 29 |
| Alt+↑ et Alt+↓ | Choisissent un type d’objet ; Alt+→ ne parcourt plus que ce type. [aide](https://support.mural.co/s/article/mural-screen-reader-and-keyboard-features-improve-canvas-accessibility) | Vont au premier objet du type suivant, sans message ; Alt+→ reprend ensuite tous les types. | 3 | 28 |
| Annonces au clavier | Chaque objet atteint est lu : type, couleur, texte, position ; une zone annonce son contenu. [aide](https://support.mural.co/s/article/mural-screen-reader-and-keyboard-features-improve-canvas-accessibility) | Alt+→ n’annonce rien. Alt+D sur une zone dit seulement « Zone · Ma zone ». | 3 | 28 |
| X maintenu au survol | Agrandit l’objet, légèrement transparent. [aide](https://support.mural.co/s/article/pop-out-mural-objects) | L’agrandit d’environ 1,6 fois, dans un cadre opaque décalé. | 3 | 40 |
| Liste des raccourcis | Panneau, par fonction. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Fenêtre qui bloque et floute le tableau, en une longue colonne sans recherche. | 3 | 28 |
| Aligner sur la grille | Réglage à part de l’affichage de la grille. [aide](https://support.mural.co/s/article/navigate-your-mural-and-canvas) | Grisé quand la grille est masquée. **Incertain** : l’aide ne dit pas s’il agit alors. | 3 | 28 |
| Envoyer vers un écran tactile | Un code à six chiffres ouvre le tableau sur l’écran d’une salle. [aide](https://support.mural.co/s/article/send-an-existing-mural-to-an-interactive-touchscreen-display) | Absent. | 3 | après accord |

### Post-it, texte et objets

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Lien posé sur un objet | Un bouton reste en bas à droite de l’objet et ouvre la page. [aide](https://support.mural.co/s/article/link-an-object) | Aucune marque sur l’objet. « Ouvrir le lien associé » paraît en bas de l’écran, seulement si l’objet est choisi. `exemple.fr/video` est refusé, alors qu’un lien de texte l’accepte. | 2 | 23 |
| Réagir à un post-it | L’icône paraît au survol de la note ; survoler une réaction dit qui a réagi. [aide](https://support.mural.co/s/article/React-to-a-sticky-note) | Rien au survol : il faut choisir la note, puis passer par la barre. « 👍 1 » ne donne aucun nom. Six réactions fixes, sans ✅. | 2 | 08 et 40 ; ✅ : après accord |
| Fenêtre Actions | On tape « ajouter 5 titres », « tout verrouiller », un minuteur de N minutes ; on range, aligne, répartit ; on filtre par catégorie. [aide](https://support.mural.co/s/article/Actions) | « ajouter 25 post-it », « ranger », « aligner », « minuteur 5 minutes » : « Aucune action correspondante. » Les catégories ne se cliquent pas. | 2 | 32 |
| Maj sur la poignée d’un post-it | Maj garde les proportions ; écrit pour les formes et les zones. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Maj tenue avant l’appui : la note se déplace au lieu de grandir. Tenue après : sans effet. | 2 | 29 |
| Tab dans une liste, quand le retrait est impossible | Tab crée un sous-niveau, trois au plus. [aide](https://support.mural.co/s/article/Update-text-formatting) | Le curseur quitte le texte et la suite de la frappe lance des raccourcis. Dans un post-it, une autre note se crée. | 2 | 20, transmis |
| Clic droit sur le fond : télécharger | Télécharger y figure, dont l’export CSV des post-it. [aide](https://support.mural.co/s/article/download-sticky-notes-as-a-csv-file) | Absent de ce menu. L’export existe par Ctrl+E et le menu du titre. | 2 | 35 |
| « Tout déverrouiller » | Clic droit sur un objet verrouillé. [aide](https://support.mural.co/s/article/lock-and-unlock-objects) | Absent de ce menu. Existe sur le fond, pour les post-it seulement, et dans Animer › Verrouillage. | 2 | 40 |
| Agir sur des objets verrouillés choisis | Clic droit : ranger dans une zone, ajouter au plan, supprimer. L’animateur peut aussi les déplacer. [aide](https://support.mural.co/s/article/select-and-edit-objects-even-if-they-re-locked) | Ni supprimer, ni plan, ni zone. Suppr et glisser : aucun effet, aucun message. | 2 | 40 |
| Verrou « animateurs seulement » | Les deux niveaux valent pour tout objet. [aide](https://support.mural.co/s/article/lock-and-unlock-objects) | Post-it et textes ont les deux ; formes, images, zones, traits et sélections mêlées, un seul. | 2 | après accord |
| Étiquettes d’un post-it | 20 par note, 25 caractères, 200 par tableau, chacune sa couleur. [aide](https://support.mural.co/s/article/organize-sticky-notes-with-tags) | 8 par note, 32 caractères, sans couleur. | 2 | 13, transmis |
| Redimensionner une sélection | La poignée d’une note agit sur toutes. [aide](https://support.mural.co/s/article/Customize-sticky-notes) | Bon pour des notes ; une sélection mêlée n’a aucune poignée. | 2 | 16, transmis |
| « Dissocier » au clic droit | Un groupe se défait à tout moment. | Après avoir déplacé le groupe, la commande manque jusqu’au rechargement. Ctrl+Maj+G marche. | 2 | 40 |
| Texte enregistré pendant la frappe | Une coupure ne fait pas perdre ce qu’on écrit. [note du 14/04/2025](https://www.mural.co/blog/product-release-notes-2025) | Rien n’est enregistré avant la fin de la saisie. Après quatre secondes de frappe puis un rechargement, la note est revenue à son ancien texte. | 2 | 20, transmis |
| Changer le type d’un post-it qui a des réactions | Le type change, les réactions disparaissent. [aide](https://support.mural.co/s/article/React-to-a-sticky-note) | Refus, même message avec des étiquettes. | 3 | 40 |
| Vider un post-it | Enlève aussi les réactions et remet la taille d’origine. [aide](https://support.mural.co/s/article/delete-a-sticky-note) | Réactions, taille et gras restent. | 3 | 40 ; réactions : après accord |
| Croquis sur un post-it | Changer de mode efface le contenu ; retour au texte par clic droit ; crayon et gomme dans la barre. [aide](https://support.mural.co/s/article/draw-on-a-sticky-note) | Texte et dessin se superposent. Le menu redit « Passer au croquis ». Ni crayon ni gomme en rechoisissant la note. | 3 | 40 |
| Dernier éditeur | Une icône de la barre l’affiche ; une colonne du CSV lui est réservée. [aide](https://support.mural.co/s/article/show-or-hide-the-last-editor-on-sticky-notes) | Rangé dans clic droit › Informations ; pas de colonne. | 3 | 40 |
| Cadenas | Reprend le dernier niveau employé ; marque visible sur l’objet. [aide](https://support.mural.co/s/article/lock-and-unlock-objects) | Revient à « Tout membre » ; marque visible seulement quand l’objet est choisi. | 3 | 40 |
| Zoomer sur une note | Une icône de la barre (page de 2023). [aide](https://support.mural.co/s/article/zoom-in-to-a-sticky-note) | Pas d’icône ; existe au clic droit et par Alt+2. | 3 | 40 |
| Grande taille de texte | On saisit une taille exacte, 256 au plus d’après la référence. [aide](https://support.mural.co/s/article/Update-text-formatting) | 128 au plus. À 60 dans une note de 160, le texte est coupé sans signe. | 3 | 40 |
| Markdown collé dans un texte ouvert | Mis en forme. [aide](https://support.mural.co/s/article/add-text-to-your-canvas) | Gras, italique, barré et listes : bon. Titres et citations restent bruts. | 3 | 25 |
| Couleur personnalisée | Couleur et opacité, ou code. [aide](https://support.mural.co/s/article/choose-custom-colors) | Sans opacité. | 3 | 40 |
| Passage surligné | Un fond de couleur derrière quelques mots. [note du 28/10/2025](https://www.mural.co/blog/product-release-notes-2025) | D’après le code : le fond vaut pour tout l’objet. | 3 | 40 |
| Couleurs et thèmes d’entreprise | L’administration prépare une palette proposée partout. [aide](https://support.mural.co/s/article/Set-company-colors-and-themes) | Absents. | 3 | 18, après accord |

### Formes, liaisons, images, dessin et fichiers

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Coller une adresse web | Elle devient une carte avec vignette ; YouTube et Vimeo se lisent sur place. [aide](https://support.mural.co/s/article/add-links-to-a-mural) | Site, vidéo YouTube, document Google, image en `.png` : un simple texte de 320 px, sans carte, ni lecteur, ni image. | 1 | 23 |
| Déposer un document | Word, Excel, PowerPoint, PDF, texte : vignette sur le tableau, double-clic pour ouvrir. Zip, son, vidéo : objet fichier. [aide](https://support.mural.co/s/article/import-files-onto-your-canvas) | Word, PowerPoint, Excel, texte, vidéo, zip : refusés au survol, sans message. PDF : la fenêtre « Fichiers du tableau » s’ouvre, rien n’arrive sur le tableau. | 1 | 37 |
| Première image d’un tableau | Elle se pose là où on la lâche. [aide](https://support.mural.co/s/article/add-images-to-your-mural) | Tableau vide : la vue saute et l’image s’affiche en (751, 453), quel que soit le point de dépôt (trois dépôts, un collage). Les suivantes tombent juste. | 1 | 25 |
| Dessin terminé | Le croquis devient un seul objet : déplacer, tourner, agrandir, dupliquer, ajouter au plan. [aide](https://support.mural.co/s/article/draw-on-the-canvas) | Trois traits restent trois objets. Un trait n’a ni poignée ni rotation : 260 × 80 avant et après avoir tiré son coin. | 1 | 34 |
| Icônes | Très grande bibliothèque : un mot, puis taille et couleur. [aide](https://support.mural.co/s/article/add-icons) | 81 icônes. « argent », « chien », « camion », « soleil », « banque » : rien. « vélo » donne Code et Enveloppe. | 1 | 21, transmis |
| Émojis | Toute la bibliothèque Unicode ; les plus utilisés dès l’ouverture. [aide](https://support.mural.co/s/article/add-images-to-your-mural) | 90 émojis, sans choix récents. « coeur », « heart », « chat », « chien », « licorne », « france » : rien. | 1 | 21, transmis |
| Bibliothèque de contenu | Outil de la barre ; clic droit › Ajouter à ; recherche, renommer, retirer ; clic ou glisser. [aide](https://support.mural.co/s/article/create-and-reuse-content-with-the-content-library) | Absente de la barre, du clic droit et du code. | 1 | 19 |
| Lien sur une image | Bouton en bas à droite, « Ouvrir » au survol, double-clic. [aide](https://support.mural.co/s/article/hyperlink-an-image) | Aucun signe, même au survol. Le double-clic n’ouvre rien. Un petit lien paraît en bas d’écran quand l’image est choisie. | 2 | 23 |
| Contenu web vivant | Documents, tableaux de bord, Figma, Loom, cartes : utilisables sur place, plein écran, retour à la vignette. [aide](https://support.mural.co/s/article/Viewing-embedded-content-in-a-mural) | Absent : le même texte de 320 px. Rien dans le code pour ces services. | 2 | 23, après accord |
| Tourner un objet | Tout objet tourne par un coin, images comprises. [aide](https://support.mural.co/s/article/objects-in-mural) | Carré : 43,3°. Hexagone, losange, icône, image, trait de crayon : aucune poignée, angle 0. | 2 | 34 |
| Gomme | Efface par petites touches ; un réglage passe au trait entier ; épaisseur au choix. [aide](https://support.mural.co/s/article/draw-on-the-canvas) | 50 px gommés au milieu d’un trait de 400 px : tout le trait disparaît. Ni réglage, ni épaisseur. | 2 | 34 |
| GIF animé déposé | Il bouge sur le tableau, sans pause possible. [aide](https://support.mural.co/s/article/best-practices-for-accessible-gifs-in-mural) | Il se fige : seule la première image reste, convertie en WebP. | 2 | 25 |
| Dessin vectoriel SVG | Le fichier s’importe ; collé, il reste net à tout zoom. [aide](https://support.mural.co/s/article/import-files-onto-your-canvas), [note du 14/07/2026](https://www.mural.co/blog/product-release-notes) | Fichier refusé, au dépôt comme dans la fenêtre des fichiers. Code collé : un bloc de texte. | 2 | 25 |
| Copier vers un autre logiciel | Ctrl+C, puis coller ailleurs : une ligne de texte par objet. [aide](https://support.mural.co/s/article/paste-from-and-to-spreadsheets-and-documents) | On colle du code : `Canevif/1 [{"x":-300…`. « Copier le texte », au clic droit, donne bien une ligne par note. | 2 | 25 |
| Recadrer | Le cadre se règle sur l’image, dans le tableau ; Entrée valide. [aide](https://support.mural.co/s/article/crop-an-image) | Une fenêtre s’ouvre sur fond flouté, avec des champs en pixels. Coins, Maj, Entrée et reprise marchent. | 2 | 25 |
| Libellé d’une liaison | On le fait glisser le long du trait. [aide](https://support.mural.co/s/article/Edit-and-manage-connectors) | Il ne bouge pas (trois essais, jusqu’à 240 px). | 2 | 34 |
| Bouts d’une liaison | Flèche, cercle, losange et autres, à chaque bout. [aide](https://support.mural.co/s/article/Edit-and-manage-connectors) | Avec ou sans flèche, rien d’autre. | 2 | 34 |
| Bulles | Une famille de bulles dans le panneau Formes. [aide](https://support.mural.co/s/article/working-with-shapes) | Absentes. « bulle » : « Aucune forme trouvée. » | 2 | 34 |
| Chercher une forme | Par son nom, parmi formes et liaisons. [aide](https://support.mural.co/s/article/working-with-shapes) | « rectangle » ne trouve que le rectangle arrondi ; « circle » : rien. | 2 | 34 |
| Pages d’un document | Un bouton sur le fichier extrait tout ou une plage : PDF, Word, Excel, PowerPoint. [aide](https://support.mural.co/s/article/extract-pages-from-an-imported-file) | PDF seulement, depuis la fenêtre des fichiers. Pages posées impossibles à annuler : 8 objets avant et après (deux essais). | 2 | 37 |
| Image tirée d’un autre onglet | On la glisse sur le tableau, si le site le permet. [aide](https://support.mural.co/s/article/add-images-to-your-mural) | Refusée au survol. **Incertain** : glisser simulé avec l’adresse seule, sans fichier joint. | 2 | 23 |
| GIF et photos | Dans le panneau Images, avec les plus vus dès l’ouverture. [aide](https://support.mural.co/s/article/add-images-to-your-mural) | Absents. L’onglet Images propose seulement de déposer un fichier. | 2 | externe |
| Courbe à régler, tirets espacés | Un quatrième tracé qu’on déforme à la main, un quatrième style. [aide](https://support.mural.co/s/article/Edit-and-manage-connectors) | Direct, à angle droit, courbe ; les segments d’un trait à angles droits se tirent ([lot 59](../../specs/018-experience-mural/lots/59-connecteurs-a-la-main.md)). Quatre styles. | 3 | 34 |
| Copier un tableau vers un autre | Copier, ouvrir l’autre mural, coller : une copie identique. [aide](https://support.mural.co/s/article/duplicate-objects-within-and-between-murals) | Le type des colonnes se perd : « Décimal » devient « Texte » (deux essais). | 3 | 31 |
| Dernier pinceau | Le dernier choix revient quand on rouvre l’outil. [aide](https://support.mural.co/s/article/draw-on-the-canvas) | Vrai tant que la page reste ouverte. Après un rechargement, le crayon remplace le surligneur (deux essais). | 3 | 34 |
| Crayon sur la légende | Il paraît au survol et ouvre la modification. [aide](https://support.mural.co/s/article/add-edit-or-hide-image-captions) | Rien au survol, cinq points essayés. Le double-clic choisit l’image. | 3 | 25 |
| Ouvrir une image | Un double-clic l’ouvre, pour la copier. [aide](https://support.mural.co/s/article/paste-from-and-to-spreadsheets-and-documents) | Le double-clic la choisit seulement. | 3 | 25 |
| Taille des fichiers | 45 Mo au plus conseillés. [aide](https://support.mural.co/s/article/import-files-onto-your-canvas) | Image : 12 Mo, puis réduite (3840 × 2160 devient 1400 × 788). Fichier : 8 Mo. | 3 | 37, après accord |
| Photos HEIC, icônes ICO | Acceptées. [aide](https://support.mural.co/s/article/import-files-onto-your-canvas) | D’après le code : PNG, JPEG, WebP, GIF et AVIF seulement. | 3 | 25 |
| Coller beaucoup de texte | 256 Ko, avec un avertissement à 100 Ko. [aide](https://support.mural.co/s/article/paste-from-and-to-spreadsheets-and-documents) | D’après le code : refusé au-delà de 65 536 caractères. | 3 | 25 |
| Coller comme image | Au clic droit, des cellules ou une diapositive se collent en image. [aide](https://support.mural.co/s/article/paste-from-and-to-spreadsheets-and-documents) | Le clic droit propose « Coller ici », sans choix d’image ; rien dans le code. | 3 | 25 |
| Marqueur | On choisit une pointe. [aide](https://support.mural.co/s/article/draw-on-the-canvas) | Crayon et surligneur. **Incertain** : la référence §7 cite aussi un marqueur, l’aide ne nomme pas les pointes. | 3 | 34 |
| Restreindre les types de fichiers | L’entreprise limite, par type de fichier, le téléchargement par les personnes extérieures, et l’envoi par ses membres dans l’espace d’une autre. [aide](https://support.mural.co/s/article/file-type-restrictions) | D’après le code : absent. | 3 | 18 |
| Icônes AWS, Azure, Google Cloud | Dans Formes, offres payantes. [aide](https://support.mural.co/s/article/working-with-shapes) | Absentes. | 3 | externe |
| Drive, Dropbox, OneDrive | On choisit un fichier dans son compte. [aide](https://support.mural.co/s/article/import-files-onto-your-canvas) | Absents. | 3 | externe |
| Services reliés, schémas par IA | Hub d’intégrations, schéma à partir d’une demande. [aide](https://support.mural.co/s/article/Integrations-hub) | Schéma par IA fait au lot 68 ; hub absent. | 3 | externe |

### Zones et canevas

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Entrée dans un titre | Double-clic, puis nouveau nom ; l’aide ne dit pas quelle touche termine. [aide](https://support.mural.co/s/article/Customize-an-area) | Entrée ajoute une ligne : le champ paraît vide et « Nouveau⏎ » est enregistré. Échap ou un clic dehors valide. | 1 | 33 |
| Supprimer un post-it d’une grille | La grille se resserre quand on retire un post-it. [aide](https://support.mural.co/s/article/change-an-area-s-layout) | Suppr, Retour arrière, Ctrl+X et le menu refusent : « Retirez les post-it de la zone avant de supprimer la sélection. » Il faut d’abord le sortir. | 1 | 33 |
| Dupliquer une zone qui contient un tableau | Ctrl+D duplique la sélection. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Refus au clavier et au menu : « Sélectionnez uniquement les grilles autonomes pour les dupliquer ensemble. » Pareil pour un tableau et un post-it choisis ensemble. Copier-coller marche. | 2 | 33 |
| Place et taille du titre | En haut de la zone ; d’après la référence interne, à l’intérieur et en taille 36. [aide](https://support.mural.co/s/article/Customize-an-area) | Au-dessus du cadre, hors de la zone, en taille 24. | 2 | 33 |
| Supprimer une zone en grille | Choix entre la zone seule et la zone avec son contenu. [aide](https://support.mural.co/s/article/delete-an-area) | Aucun choix : la zone disparaît, les post-it restent. Une zone libre propose bien les deux. | 2 | 33 |
| Dupliquer ou coller un post-it dans une grille | La grille s’étend à chaque post-it ajouté. [aide](https://support.mural.co/s/article/change-an-area-s-layout) | Ctrl+D et Ctrl+V posent une copie libre, décalée de 28 px, par-dessus la grille. | 2 | 33 |
| Passer en grille une zone qui contient autre chose que des post-it | Possible à tout moment ; les objets se rangent. [aide](https://support.mural.co/s/article/change-an-area-s-layout) | Refus : « La grille range seulement des post-it. Sortez les autres objets de la zone. » | 2 | 33 |
| Texte ou forme lâchés dans une grille | L’aide ne parle que de post-it pour la grille. **Incertain.** [aide](https://support.mural.co/s/article/about-areas) | Le texte n’est pas pris : la grille déplacée de 150 px, il reste sur place. | 2 | 33 |
| Poser une zone en grille par glisser | Elle se dépose où on la lâche. [aide](https://support.mural.co/s/article/create-a-new-area) | La vue saute : lâchée en (1050, 720), la zone s’affiche au milieu de l’écran. Une zone libre ne bouge pas. | 2 | 33 |
| Ranger une sélection dans une zone neuve | Clic droit, « Ajouter à », puis « Zone ». [aide](https://support.mural.co/s/article/add-objects-into-an-area) | Fenêtre en deux temps ; l’aperçu n’affiche que « 3 objets, 314 × 294 ». Puis la vue se recentre. | 3 | 33 |
| Borner un canevas déjà rempli | Infini, taille fixe ou taille libre ; effet sur le contenu non précisé. [aide](https://support.mural.co/s/article/change-canvas-size) | Le cadre se centre sur l’origine, pas sur le contenu : trois notes à 2 700 px disparaissent, sans avertissement. | 3 | 33 |
| Objet sorti d’un canevas borné | Non précisé. [aide](https://support.mural.co/s/article/change-canvas-size) | Visible mais grisé, et plus sélectionnable. Il faut annuler ou ouvrir « Voir hors limites ». | 3 | 33 |

### Tableaux

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Écrire dans un tableau neuf | On clique une cellule et on écrit. [aide](https://support.mural.co/s/article/Add-content-to-your-table) | Aussitôt posé, il ne prend pas la frappe : « Ordre » finit sur la gomme. | 1 | 20, transmis |
| Contenu d’un tableau neuf | L’aide ne parle d’aucun texte d’exemple. [aide](https://support.mural.co/s/article/Add-a-table) | 3 × 3, 280 × 185, déjà rempli « Nom, Statut, Responsable », le dernier coupé. Il faut effacer avant d’écrire. | 1 | 20, transmis ; taille : 31 |
| Ajouter une ligne ou une colonne | Bouton + au survol : en bas, à droite et entre deux. [aide](https://support.mural.co/s/article/Add-or-delete-table-rows-and-columns) | Rien au survol des quatre côtés. Il faut choisir une cellule, puis ouvrir « Lignes et colonnes » dans la barre. | 1 | 31 |
| Largeur d’une colonne, hauteur d’une ligne | On tire le trait qui les sépare. [aide](https://support.mural.co/s/article/Resize-tables) | Curseur ordinaire, et le geste déplace tout le tableau de 80 px. Colonnes et lignes restent toujours égales. | 1 | 31 |
| Cellule à la taille du contenu | Les cellules grandissent d’office ; un bouton de la barre arrête ce réglage. [aide](https://support.mural.co/s/article/Enable-table-auto-resize) | Sept lignes tapées en B2 : quatre visibles, tableau toujours à 450 × 300. Aucun réglage. | 1 | 31 |
| Post-it, image ou forme dans une cellule | Bouton, clic droit, glisser ou Alt+double-clic ; la cellule s’agrandit. [aide](https://support.mural.co/s/article/Add-content-to-your-table) | Posés dessus sans lien : le tableau déplacé de 100 px, ils restent. Ni bouton ni menu ; Alt+double-clic ouvre la saisie. | 1 | 38 |
| Premier clic sur un tableau | Choisit le tableau entier, d’après la [note du 9 décembre 2025](https://www.mural.co/blog/product-release-notes-2025). La référence interne dit qu’il écrit. **Incertain.** [aide](https://support.mural.co/s/article/Select-and-move-a-table) | Ouvre la saisie de la cellule. Le tableau se choisit par son bord ou par Échap. | 2 | 31 |
| Poignées de ligne et de colonne | Six points au survol : choisir, glisser ailleurs, supprimer. [aide](https://support.mural.co/s/article/Select-and-move-table-rows-and-columns) | Aucune. Dans le volet Propriétés, les colonnes se déplacent une à une ; les lignes, jamais. | 2 | 31 |
| Clic droit dans une cellule | Insérer ou supprimer une ligne ou une colonne. [aide](https://support.mural.co/s/article/Add-or-delete-table-rows-and-columns) | Menu général de l’objet, sans ligne ni colonne. Aucun menu pendant la saisie. | 2 | 31 |
| Dupliquer une ligne ou une colonne | Ctrl+D ou menu : la copie vient juste dessous ou à droite. [aide](https://support.mural.co/s/article/Duplicate-a-table-row-or-column) | Ctrl+D sans effet. « Dupliquer les lignes » existe dans Propriétés seulement et ajoute à la fin. Rien pour les colonnes. | 2 | 31 |
| Dupliquer un tableau | La copie se place à droite. [aide](https://support.mural.co/s/article/Duplicate-a-table-row-or-column) | Copie décalée de 28 px, par-dessus l’original. | 2 | 31 |
| Ctrl+clic sur plusieurs cellules | Ajoute chaque cellule au choix. [aide](https://support.mural.co/s/article/Select-and-move-table-rows-and-columns) | Désélectionne tout le tableau. Maj+clic marche pour une plage. | 2 | 31 |
| Mettre en forme des cellules | Plusieurs cellules à la fois depuis le [16 juin 2026](https://www.mural.co/blog/product-release-notes). [aide](https://support.mural.co/s/article/Format-table-design) | B2:C3 choisies : Gras et + changent tout le tableau ; Ctrl+B sans effet. La première ligne reste toujours en gras. | 2 | 31 |
| Tirer un bord du tableau | Change d’un coup toutes les lignes ou toutes les colonnes. [aide](https://support.mural.co/s/article/Resize-tables) | Les bords déplacent le tableau ; seuls les quatre coins changent sa taille. | 2 | 31 |
| Taille après l’ajout d’une ligne | Non précisée. [aide](https://support.mural.co/s/article/Add-or-delete-table-rows-and-columns) | Hauteur totale figée : de trois à quatre lignes, chacune passe de 100 à 75 px. Au retrait, elles grandissent. | 2 | 31 |
| Coller une plage de tableur dans une cellule | Coller y est permis ; le cas d’une plage n’est pas précisé. [aide](https://support.mural.co/s/article/Add-content-to-your-table) | Toute la plage tombe dans B2, avec ses tabulations. Le volet Propriétés sait pourtant la répartir. | 2 | 31 |
| Coller un grand tableau | 256 Ko au plus, avertissement dès 100 Ko. [aide](https://support.mural.co/s/article/paste-from-and-to-spreadsheets-and-documents) | 30 × 4 ou 10 × 12 : « Coller en grille » disparaît sans explication. Limites : 24 lignes, 10 colonnes, 8 192 caractères. | 2 | 16, transmis ; limites : 38 |
| Copier du texte vers un tableur | Ctrl+C ou « Copier le texte » : une ligne par objet. [aide](https://support.mural.co/s/article/paste-from-and-to-spreadsheets-and-documents) | Ctrl+C donne du code, « Canevif/1 [{… », même pour un post-it. « Copier le texte » marche pour un post-it et manque au tableau. | 2 | 25 |
| Enregistrer un tableau dans la bibliothèque | Clic droit, un nom, puis on le repose. [aide](https://support.mural.co/s/article/Save-a-table) | Absent. | 2 | 19 |
| Flèche vers une cellule | S’accroche à une cellule, et son extrémité bleuit ([note du 28 avril 2025](https://www.mural.co/blog/product-release-notes-2025)). [aide](https://support.mural.co/s/article/Add-content-to-your-table) | Lâchée sur B2, elle s’accroche au bord du tableau entier. | 3 | 38 |
| Clic sur un trait intérieur | Choisit le tableau. [aide](https://support.mural.co/s/article/Select-and-move-a-table) | Ouvre la cellule voisine. | 3 | 31 |
| Fusionner des cellules remplies | Seul le texte le plus à gauche reste. [aide](https://support.mural.co/s/article/Merge-and-unmerge-table-cells) | Les quatre textes restent, l’un sous l’autre. Plus prudent : à garder. | 3 | gardé |
| Bordure par défaut | Gris foncé, épaisseur moyenne. [aide](https://support.mural.co/s/article/Format-table-design) | Gris-lavande clair, un peu moins de 2 px. | 3 | 31 |

### Cartes mentales

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Boutons + autour d’un nœud | Un + sur les quatre côtés ajoute un enfant ; un autre, dessous, un voisin. [aide](https://support.mural.co/s/article/About-mind-maps) | Aucun, ni au survol ni nœud choisi. Deux boutons dans la barre les remplacent. | 1 | 41 |
| Tab et Entrée sur un nœud choisi | Tab ajoute un enfant, Entrée un voisin. [aide](https://support.mural.co/s/article/About-mind-maps) | Tab part vers la barre d’outils, Entrée ouvre la saisie : aucun nœud. Les deux marchent pendant la saisie. | 1 | 41 |
| Place d’un nœud neuf | À droite par défaut, puis du côté déjà choisi. [aide](https://support.mural.co/s/article/About-mind-maps) | « Deux-A » posé exactement sur « Un-B », en (400, 52). Huit enfants descendent jusqu’à y = 532, parent hors de l’écran. | 1 | 41 |
| Déplacer toute la carte | Tirer le nœud principal emporte tout. [aide](https://support.mural.co/s/article/About-mind-maps) | Il part seul ; les branches restent et les liaisons s’étirent. | 1 | 41 |
| Supprimer un nœud | Ses enfants partent avec lui ; le nœud principal efface toute la carte. [aide](https://support.mural.co/s/article/About-mind-maps) | Les enfants restent, détachés. Nœud principal supprimé : toutes les branches restent. | 1 | 41 |
| Nœud au texte long | Non précisé. [aide](https://support.mural.co/s/article/About-mind-maps) | Taille fixe, 176 × 56 : le texte s’arrête à « Préparer la réunion ». | 1 | 41 |
| Rattacher un nœud ailleurs | On le lâche sur un autre nœud, qui s’éclaire ; ses enfants suivent. [aide](https://support.mural.co/s/article/About-mind-maps) | Rien ne s’éclaire, rien ne change : « Un-B » reste rattaché à « Un ». | 2 | 41 |
| Déplacer un nœud qui a des enfants | Ils suivent pendant un rattachement ; pour un simple déplacement, l’aide est ambiguë. **Incertain.** [aide](https://support.mural.co/s/article/About-mind-maps) | « Un » part seul, ses enfants restent. | 2 | 41 |
| Disposition de la carte | Horizontale ou verticale, à tout moment, par la barre. [aide](https://support.mural.co/s/article/About-mind-maps) | Absente : les enfants partent toujours à droite. | 2 | 41 |
| Replier des nœuds | Un − sur le nœud, puis le nombre de nœuds cachés, qui les rouvre. [aide](https://support.mural.co/s/article/About-mind-maps) | Par la barre seulement. Nœud désélectionné, rien n’indique les deux nœuds cachés ; tout se rouvre au rechargement. | 2 | 41 |
| Mettre en forme une liaison | Style, épaisseur, couleur, pointes et étiquette. [aide](https://support.mural.co/s/article/About-mind-maps) | Clic sans effet ; le double-clic pose un post-it. Le style est codé mais éteint ; aucune étiquette, même une fois allumé. | 2 | 41 ; style : après accord |
| Barre d’un nœud | Place non précisée. [aide](https://support.mural.co/s/article/About-mind-maps) | À 60 px au-dessus, elle couvre le nœud voisin : un clic visant « Projet » a verrouillé « Deux ». | 2 | 41 |
| Carte proposée par une IA | Des idées partent d’un nœud ; on les accepte ou non. [aide](https://support.mural.co/s/article/AI-powered-mind-maps) | Faite au [lot 68](../../specs/018-experience-mural/lots/68-ia.md), avec le LLM de l’organisation. | 3 | externe |

### Animation, présence, commentaires et présentation

Vu avec un hôte, une éditrice, un lecteur et un visiteur, chacun dans son navigateur. « À compléter » : le lot existe, mais sa fiche ne dit pas ce point.

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Présenter | Suit les étapes du plan ; un plan vide suffit depuis juin 2025. [aide](https://support.mural.co/s/article/presentation-mode) | Le plan est ignoré : toutes les zones défilent. Un plan fait d’un seul post-it est refusé. | 1 | 09, transmis |
| Texte des autres pendant la frappe | L’aide n’en parle pas. Une note laisse penser que l’objet en cours d’écriture se voit déjà. [note du 17/03/2026](https://www.mural.co/blog/product-release-notes) | La note reste vide, ou sur son ancien texte, jusqu’à la fin de la saisie ; rien ne dit que quelqu’un écrit. | 1 | 42 |
| Commenter n’importe où | Icône de la barre, touche C, clic droit ou panneau Texte. [aide](https://support.mural.co/s/article/comment-and-tag-collaborators), [note du 03/12/2026](https://www.mural.co/blog/product-release-notes) | Seulement sur un objet, par clic droit. Écrit sans objet, il reste dans le volet, sans repère. | 1 | 08, transmis |
| Envoyer un commentaire | Entrée l’envoie. [aide](https://support.mural.co/s/article/comment-and-tag-collaborators) | Entrée va à la ligne : rien n’est enregistré. Il faut cliquer « Publier ». | 1 | 08, transmis |
| Réactions en direct | Huit émojis ; des clics rapides en font voler davantage sur le tableau. [aide](https://support.mural.co/s/article/express-yourself-with-reactions) | Six choix, sans 👏 😢 👎. La liste se ferme à chaque envoi. Une petite pastille fixe avec le nom ; rien ne vole. | 1 | 30 |
| Menu Animer | Seul un animateur le voit. [aide](https://support.mural.co/s/article/introduction-to-the-canvas-and-navigation) | Un lecteur le voit, avec des outils qui ne lui servent à rien. | 1 | 14, transmis |
| Suivre quelqu’un | Un clic sur son avatar suffit ; le menu vient au survol. [aide](https://support.mural.co/s/article/follow-collaborators) | Le clic ouvre un menu, où il faut choisir « Suivre la vue de… ». | 1 | 08, transmis |
| Visiteur pendant une séance | Il a un avatar qui se déplace sous les yeux de tous ; il suit et peut être suivi. [aide](https://support.mural.co/s/article/what-is-a-visitor-in-mural) | L’hôte ne le voit nulle part. Lui ne reçoit ni minuteur, ni laser, ni curseurs, ni réactions, ni présentation commune. | 1 | 11, transmis |
| Deux personnes dans le même texte | L’aide n’en parle pas. | Post-it et texte : la dernière qui ferme efface les mots de l’autre, sans message. Forme : sa saisie est refusée et perdue, avec un message sur une « recherche ». | 2 | 42 |
| Répondre à un commentaire | Un clic ouvre un champ où taper. [aide](https://support.mural.co/s/article/comment-and-tag-collaborators) | « Répondre » laisse le clavier au tableau : « Merci » a armé un outil, et le clic suivant a créé un rectangle. | 2 | 08, transmis |
| Repère de commentaire | Avatar de l’auteur et aperçu du fil au survol ; il se déplace en le tirant. [note du 03/12/2026](https://www.mural.co/blog/product-release-notes) | Une bulle avec un nombre et l’infobulle du navigateur ; il ne bouge pas. | 2 | 08, transmis |
| Mode privé lancé pendant une saisie | L’objet en cours d’écriture devient privé aussitôt. [note du 17/03/2026](https://www.mural.co/blog/product-release-notes) | Le texte disparaît de l’écran de son auteur jusqu’à Échap, et la note reste commune : l’hôte la lit. | 2 | 30, point 1 |
| Auteurs révélés | Clic droit, informations : on lit qui a ajouté l’objet. [aide](https://support.mural.co/s/article/private-mode) | « Attribution indisponible », chez l’hôte comme chez l’éditrice. | 2 | 30 |
| Contenu du mode privé | Tout ce qu’on ajoute est privé ; les autres en voient le contour. [aide](https://support.mural.co/s/article/private-mode) | Post-it seulement, vingt par personne ; texte et forme refusés, avec un message. | 2 | 30, seconde étape |
| Retirer un vote | Cliquer la bulle, puis retirer ; ou Maj+clic. [aide](https://support.mural.co/s/article/voting-sessions) | Cliquer la bulle ajoute un vote. Maj+clic retire bien. | 2 | 30 |
| Choisir la zone du vote | On la trace sur le tableau. [aide](https://support.mural.co/s/article/voting-sessions) | « La sélection » est grisée si rien n’était choisi avant d’ouvrir la fenêtre. | 2 | 30 |
| Voir où voter | La partie soumise au vote est mise en valeur. [aide](https://support.mural.co/s/article/voting-sessions) | Rien ne la distingue ; un clic ailleurs ne fait rien et ne dit rien. | 2 | 30 |
| Invitation à voter | Une fenêtre s’ouvre chez chacun, avec un bouton pour commencer. [aide](https://support.mural.co/s/article/voting-sessions) | Une barre « Participer » en haut, qu’on peut ignorer en continuant à modifier. | 2 | 30 |
| Lancer le mode privé, rassembler, laser, plan | Réservés aux animateurs. [aide](https://support.mural.co/s/article/summon-collaborators-in-a-mural) | Toute éditrice peut les utiliser, y compris amener l’hôte sur sa vue. | 2 | 14, transmis |
| Laser choisi dans le menu | Le trait suit le pointeur dès qu’il bouge. [aide](https://support.mural.co/s/article/highlight-content-with-the-laser-pointer) | Rien sans tenir le bouton de la souris. Avec H maintenu, il suit bien. | 2 | 30 |
| Confettis | Dans le menu de son avatar et dans la barre de présentation. [aide](https://support.mural.co/s/article/celebrate-with-confetti) | Absents partout. | 2 | 09, transmis ; avatar : 30 |
| Demander à tous de me suivre | Une commande de son avatar l’envoie à tous. [aide](https://support.mural.co/s/article/follow-collaborators) | « Inviter X à me suivre », une personne à la fois. | 2 | 08, transmis |
| Curseurs | L’animateur les masque pour tous ; chacun coche ses propres réglages. [aide](https://support.mural.co/s/article/hide-cursors-for-collaborators) | Pas de masquage pour tous. Les deux réglages personnels marchent, sans aucune coche visible. | 2 | 08, transmis |
| Présentation | Plein écran d’office, barre au survol avec minuteur, confettis, plan. [aide](https://support.mural.co/s/article/presentation-mode) | Dans la fenêtre, barre toujours visible, sans minuteur ni plan. Le titre de chaque zone est à moitié coupé en haut. | 2 | 09, transmis |
| Consigne d’une étape | S’affiche en entier pendant la présentation. [aide](https://support.mural.co/s/article/add-instructions-to-a-mural-s-outline) | N’apparaît nulle part. En l’écrivant, le clavier reste sur le titre du panneau : le premier mot est perdu. | 2 | 09, transmis |
| Masquer une étape | L’œil cache son contenu jusqu’à la révélation. [aide](https://support.mural.co/s/article/hide-steps-from-a-mural-s-outline) | Pas d’œil dans le plan. | 2 | 09, transmis |
| Fenêtre des outils des participants | Un interrupteur, une liste, un aperçu. [aide](https://support.mural.co/s/article/custom-toolbar) | L’interrupteur et l’aperçu sont coupés à droite : 332 px dans 320. | 2 | 30 |
| Volet Personnes | En ligne puis hors ligne ; un clic montre le rôle. [aide](https://support.mural.co/s/article/view-mural-members) | Fenêtre qui bloque le tableau, présents seulement, sans rôle. | 2 | 08, transmis |
| Retenir, puis libérer les vues | L’animateur bloque les vues sur la sienne. [aide](https://support.mural.co/s/article/summon-collaborators-in-a-mural) | Chacun suit jusqu’à son premier défilement ; rien pour retenir. | 3 | 30 |
| Début du mode privé | Chacun valide un écran d’explication. [aide](https://support.mural.co/s/article/private-mode) | Une barre en haut, rien à valider. | 3 | 30 |
| Curseurs en mode privé | Gris et anonymes. [aide](https://support.mural.co/s/article/private-mode) | Aucun curseur : choix de confidentialité du lot 07. | 3 | gardé |
| Échap avec le laser | Range le laser. [aide](https://support.mural.co/s/article/highlight-content-with-the-laser-pointer) | En présentation, ferme la présentation. | 3 | 09, transmis |
| Étoile de l’animateur | Accompagne aussi son curseur. [aide](https://support.mural.co/s/article/guest-facilitators) | Seulement sur l’avatar. | 3 | 30 |
| Plan : flèches ↑ ↓, double-clic pour renommer, vignettes, groupe | Tous possibles. [aide](https://support.mural.co/s/article/add-content-to-a-mural-s-outline) | Aucun : ↑ ↓ sans effet, le double-clic surligne un mot, les vignettes sont vides, un groupe ne s’ajoute pas. | 3 | 09, transmis |
| Vidéo dans une consigne | L’adresse collée devient un lecteur. [aide](https://support.mural.co/s/article/embed-a-youtube-video-in-a-mural-s-outline) | Reste du texte coupé, sans lien. | 3 | 23 ; lecture sur place : après accord |
| Verrouiller la sélection depuis Animer | Trois choix : tout, la sélection, par type. [aide](https://support.mural.co/s/article/lock-and-unlock-objects) | Deux choix. | 3 | 30 |
| Sessions de vote | Une barre passe de l’une à l’autre ; suppression par cases ; nombre de personnes qui n’ont pas fini. [aide](https://support.mural.co/s/article/voting-sessions) | Une à la fois, par la page des résultats ; « 1 votant » compte celles qui ont voté. | 3 | 30 |
| Ajouter du temps | Depuis le décompte, à tout moment. [aide](https://support.mural.co/s/article/use-the-timer-to-time-box-activities) | Une minute à la fois, jamais en pause. | 3 | 30 |
| Avatars des visiteurs | Un thème au choix : animaux, instruments, transports. [aide](https://support.mural.co/s/article/choose-a-visitor-avatar-theme) | Absent, comme l’avatar lui-même. | 3 | 11, transmis |

### Accueil, partage, exports et versions

Essayé en HTTP, puis en HTTPS pour le partage et le lien visiteur : c’est l’écran qu’aura l’application livrée.

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Inviter par adresse | On tape un nom ou une adresse, on choisit un rôle, la personne reçoit un courriel. [aide](https://support.mural.co/s/article/invite-collaborators-to-your-mural) | En HTTPS, « Donner accès par e-mail » disparaît et le serveur répond 403 `invite_required`. Reste un lien à usage unique de 24 h, replié sous « Options avancées ». En HTTP, la section marche. | 1 | 26 |
| Créer sans donner de nom | Le nom peut rester vide et se change plus tard. [aide](https://support.mural.co/s/article/create-a-mural) | Nom obligatoire : champ vide, « Créer le tableau » ne crée rien. | 1 | 36 |
| Première arrivée | On crée ou rejoint un espace de travail ; un guide s’ouvre dans le premier tableau. [aide](https://support.mural.co/s/article/sign-up-for-a-mural-account) | Accueil vide aussitôt, sans étape. « Créer une organisation » n’est qu’un lien dans la colonne. La liste dit « Tous les espaces » alors qu’il n’y en a aucun. Pas de guide. | 1 | 36 ; guide : 28 |
| Profil | L’avatar mène au profil : nom, adresse, photo, nom affiché sur le canevas. Celui d’une tuile montre le profil de la personne. [aide](https://support.mural.co/s/article/profile-pages) | Le menu du compte n’a que « Gérer mes sessions » et « Se déconnecter ». Nom, adresse, photo, mot de passe : rien ne se change. L’avatar d’une tuile ouvre le tableau. | 1 | 26 ; avatar d’une tuile : 36 |
| Premier salon | Nom, type (ouvert, privé, confidentiel) et description. [aide](https://support.mural.co/s/article/create-a-room) | Sur un compte neuf, « Nouveau salon » ouvre « Créer une organisation » ; il faut ensuite recommencer. Le salon n’a qu’un nom, et tous sont privés. | 1 | 36 |
| Inscription | Avec Google, ou avec une adresse confirmée par un code. [aide](https://support.mural.co/s/article/sign-up-for-a-mural-account) | Nom, adresse, mot de passe de 8 caractères. L’adresse n’est jamais vérifiée. Pas de Google. | 1 | externe |
| PDF d’un tableau qui a des zones | Tout le tableau, par défaut ; le plan est un choix à part. [aide](https://support.mural.co/s/article/export-and-download-your-mural-s-content) | Deux zones et un post-it à côté : deux pages, une par zone. **Le post-it manque, sans aucun message.** Le PNG contient tout. Vu deux fois. | 2 | 35, point 1 |
| Dupliquer un tableau de salon | Une fenêtre demande nom, espace, salon et dossier. [aide](https://support.mural.co/s/article/duplicate-a-mural) | Aucune fenêtre. La copie naît **sans salon** : absente de sa page, et « Déplacer » répond « Le tableau n’est plus accessible… » (404). Vu trois fois. | 2 | 36, point 1 |
| Restaurer un tableau archivé | Par le filtre du salon ; il reparaît parmi les actifs. [aide](https://support.mural.co/s/article/archive-or-unarchive-a-mural) | « Restaurer en privé » retire les personnes, ce qui est annoncé, et **le salon**, ce qui ne l’est pas. « Déplacer » échoue ensuite (404) : il n’y revient plus. Vu deux fois. | 2 | 36, point 1 |
| Mettre un tableau personnel dans un salon | On choisit espace, salon, dossier, et si le partage est gardé. [aide](https://support.mural.co/s/article/move-a-mural) | Pas de « Déplacer » sur un tableau personnel, alors que c’est l’emplacement proposé d’office. Entre deux salons, cela marche. | 2 | 36 |
| Demander l’accès | Chaque propriétaire reçoit un courriel ; l’autre personne est prévenue de la réponse. [aide](https://support.mural.co/s/article/Request-access-to-a-mural) | Rien ne signale la demande : cloche vide, bouton Partager sans repère. Il faut ouvrir Partager sur ce tableau précis. La réponse n’est pas annoncée non plus. | 2 | 26 |
| Être prévenu d’une invitation | La cloche liste invitations, mentions, réponses et demandes d’accès. [aide](https://support.mural.co/s/article/Use-the-Notification-Center) | Ajout à un tableau : aucune notification. Seuls les commentaires, les mentions et les cartes attribuées en créent. | 2 | 26 |
| Ouvrir à tout l’espace de travail | Partager règle un accès général : restreint, espace, entreprise ; voir ou modifier. [aide](https://support.mural.co/s/article/share-a-link-to-your-mural) | Aucun accès général. Le lien privé est « réservé aux personnes qui ont déjà accès » ; sinon, lien visiteur sans compte. | 2 | 22 |
| Changer le rôle d’une personne | Une liste déroulante par personne. [aide](https://support.mural.co/s/article/manage-mural-members) | Le rôle est un simple texte. En HTTP, ressaisir l’adresse le change ; en HTTPS, cette section manque. | 2 | 09, transmis |
| Reprendre le lien visiteur | Le lien se copie à chaque ouverture de Partager. [aide](https://support.mural.co/s/article/share-a-link-to-your-mural) | Copiable une seule fois, juste après sa création. Ensuite : « Utilisez l’adresse copiée lors de la création, ou retirez ce lien… ». | 2 | gardé |
| Durée et mot de passe du lien visiteur | Sans fin, pour une durée ou jusqu’à une date ; mot de passe posé ou retiré à tout moment. [aide](https://support.mural.co/s/article/visitor-link-expiration) | 1 h, 24 h ou 7 jours ; phrase de 12 caractères au moins, choisie avant la création. Changer l’un ou l’autre oblige à envoyer un nouveau lien. | 2 | 26 |
| Choisir ce qu’on exporte | Une fenêtre demande le format, puis tout, une partie à cadrer ou le plan. [aide](https://support.mural.co/s/article/export-and-download-your-mural-s-content) | Ctrl+E liste sept formats et télécharge aussitôt. Ni partie, ni taille, ni fond à choisir. Une sélection s’exporte à part, par clic droit. | 2 | 35 |
| Netteté des exports | Jusqu’à 14 000 × 14 000 points. [aide](https://support.mural.co/s/article/export-and-download-your-mural-s-content) | 120 post-it sur 8 860 unités : PNG de 4 096 × 2 169 ; PDF en une image de 2 048 × 1 085, soit 37 points par post-it, texte baveux. SVG net. | 2 | 35 |
| Dupliquer le tableau d’une autre personne | C’est un droit par personne ; la copie appartient à qui la fait. [aide](https://support.mural.co/s/article/manage-mural-members) | Éditeur ou lecteur : pas de « Dupliquer », ni sur la tuile ni dans le menu du titre. Le serveur le réserve au propriétaire. | 2 | 36, après accord |
| Dossiers dans un salon | Trois niveaux au plus ; on y glisse les tuiles. [aide](https://support.mural.co/s/article/About-folders) | Absents, à l’écran comme par `grep`. Aucune tuile ne se glisse, ni vers un salon ni ailleurs. | 2 | 36, après accord |
| Régler un salon | Renommer, changer type et description, dupliquer, déplacer, supprimer. [aide](https://support.mural.co/s/article/change-room-settings) | « Accès et réglages » montre membres, groupes et classification. Un salon ne se renomme pas, ne se copie pas, ne se supprime pas. | 2 | 36 |
| Inviter dans un salon | Par adresse, par lien ou par fichier CSV ; administrateur, éditeur ou lecteur. [aide](https://support.mural.co/s/article/invite-and-remove-collaborators-from-a-room) | Une liste des seuls membres de l’organisation : Lecteur, Commentateur ou Éditeur. Ni adresse, ni lien, ni administrateur de salon. | 2 | 36, après accord |
| Emplacement proposé à la création | Espace et salon se choisissent ; depuis un salon, c’est lui. [aide](https://support.mural.co/s/article/create-a-mural) | Depuis un salon : bon. Avec « Studio Horizon » choisi dans la colonne, la fenêtre propose « Tableaux personnels ». | 2 | 36 |
| Chercher par mots | Une partie du titre suffit, même avec des mots abrégés. [aide](https://support.mural.co/s/article/search-for-murals-rooms-and-templates) | « atelier de » trouve « Atelier de lancement » ; « atelier lancement » ne trouve rien, ni « rétrospective 12 » « Rétrospective sprint 12 ». | 2 | 36 |
| Favoris | Par la tuile, par le menu du titre, et aussi pour un salon. [aide](https://support.mural.co/s/article/star-a-mural-template-or-room) | Par la tuile seulement. Rien dans le menu du titre, rien pour un salon. | 2 | 36 ; salon : après accord |
| Supprimer un tableau | Par la tuile ou le menu du titre, après confirmation, pour toujours. [aide](https://support.mural.co/s/article/delete-a-mural) | Absent partout. Seul « Archiver » existe, restaurable 90 jours. | 2 | 36, après accord |
| Qui voit les versions | Toute personne qui peut modifier, invités compris. [aide](https://support.mural.co/s/article/Version-History) | Le propriétaire seul. Pour un éditeur ou un lecteur, « Historique » ne montre que l’activité. | 2 | 35, après accord |
| Reprendre une partie d’une version | Une frise sur le canevas ; on choisit des objets, on les récupère, on les place. [aide](https://support.mural.co/s/article/Version-History) | Fenêtre à part, petit dessin sans les textes. Seul le texte d’un post-it se rétablit ; sinon, tout le tableau part dans une copie privée. | 2 | 35 |
| Vingtième version nommée | Vingt au plus aussi, mais on les renomme et on les supprime. [aide](https://support.mural.co/s/article/Version-History) | « Capacité de 20 versions nommées atteinte. » Aucun moyen d’en renommer ou d’en supprimer, ni à l’écran ni dans le serveur : on reste bloqué. | 2 | 35 |
| Nommer une version | On tape le nom, puis on enregistre. [aide](https://support.mural.co/s/article/Version-History) | « Enregistrer une version » s’ouvre avec le focus sur « Fermer ». Taper « Avant atelier » a fermé la fenêtre et choisi l’outil rectangle. Vu deux fois. | 2 | 35 |
| Journal d’activité | Depuis la création : objets, arrivées, départs, copies, exports, minuteur, vote. [aide](https://support.mural.co/s/article/use-the-activity-log-and-recover-content) | « Objet supprimé · Camille Martin · 22 déc. 2026 · Voir » : ni heure, ni type, ni texte. Cent lignes au plus : sur 121 changements, les 21 premiers manquent. | 2 | 35 |
| Mot de passe oublié | Un lien à la connexion permet de le changer. [aide](https://support.mural.co/s/article/reset-your-password) | Ni lien, ni route, ni script d’administration trouvés par `grep` : un mot de passe perdu ferme le compte. | 2 | 18 ; courriel : externe |
| Consulter un tableau archivé | Il s’ouvre sans se modifier, depuis le salon. [aide](https://support.mural.co/s/article/archive-or-unarchive-a-mural) | Impossible avant de le restaurer. Son adresse répond « Tableau introuvable. Demander un accès », même à son propriétaire. La liste ne dit pas de quel salon il vient. | 3 | 36 |
| Droits par personne | Administrateur, animateur, éditeur, lecteur ; puis télécharger, dupliquer, inviter. [aide](https://support.mural.co/s/article/manage-mural-members) | Lecteur, Commentateur, Éditeur, et un seul propriétaire. Aucun droit séparé. | 3 | après accord ; animateurs : 14 |
| Invitations en attente | On les liste, on change leur droit, on les annule. [aide](https://support.mural.co/s/article/View-pending-email-invitations-to-a-mural) | Un lien d’invitation créé n’apparaît plus nulle part et ne s’annule pas : il vaut 24 h ou une personne. | 3 | 26 |
| Lire la cloche | Qui, quoi et quand, par période : aujourd’hui, 7 jours, 30 jours. [aide](https://support.mural.co/s/article/Use-the-Notification-Center) | Date sans heure, aucune période. Sur l’accueil, le compteur a changé 28,8 s après la mention. | 3 | 26 |
| Préférences de notification | Une case par type et par canal : courriel, Slack, Teams. [aide](https://support.mural.co/s/article/notification-settings) | Une seule case : « Recevoir les attributions de cartes ». Suivre tous les fils se règle tableau par tableau. | 3 | 26, après accord ; canaux : externe |
| Tri, page et espace après un rechargement | L’aide ne dit pas s’ils sont gardés. [aide](https://support.mural.co/s/article/introduction-to-the-mural-dashboard) | Recharger ramène à « Accueil », à « Tous les espaces » et au tri par modification. **Incertain** : Mural fait peut-être pareil. | 3 | 36 |
| Ordre des salons | Les derniers ouverts, puis l’ordre alphabétique. [aide](https://support.mural.co/s/article/rooms-in-mural) | « Atelier Est, Projet client, Zèbre, Équipe design, économie » : les noms accentués passent après Z. Pas de derniers ouverts. | 3 | 36 |
| Quitter un espace de travail | Un bouton par espace. [aide](https://support.mural.co/s/article/my-workspaces) | Aucun moyen de quitter une organisation ou un salon ; le serveur refuse qu’on se retire soi-même. | 3 | 36 ; tableau : 14 |
| Étiquette de classification | Un clic dessus la change ; Partager avertit si l’accès est trop large. [aide](https://support.mural.co/s/article/Add-a-classification-label-to-your-mural) | Bien placée à droite du titre, mais le clic ne fait rien : il faut le menu du titre. Aucun avertissement dans Partager. | 3 | 26 ; avertissement : 22 |
| Versions automatiques | Gardées jusqu’à un an, de plus en plus espacées. [aide](https://support.mural.co/s/article/Version-History) | Une par heure au plus, 90 jours. Nommées en heure UTC : « 2026-12-22 19:46 UTC » quand il est 20 h 46 ici. | 3 | 35 ; durée : après accord |
| Intégrer dans une page | Dans Partager ; tout site, aucune échéance citée, avec un lien vers le tableau. [aide](https://support.mural.co/s/article/embed-view-only-murals) | Dans le menu du titre, si le serveur l’active, pour un tableau personnel. Un seul site, 1 ou 7 jours, sans lien. Dans la fenêtre, un libellé est recouvert. | 3 | 26 |
| Créer depuis un PDF | Un PDF venu de Miro ou d’ailleurs devient des objets modifiables. [aide](https://support.mural.co/s/article/create-a-mural) | Chaque page devient une image dans une zone : les deux carrés et leurs textes ne se modifient pas. | 3 | 37, après accord |
| HTML et données | Une archive zip. [aide](https://support.mural.co/s/article/export-and-download-your-mural-s-content) | Absent. Canevif propose en plus SVG, JSON et PowerPoint modifiable. | 3 | gardé |

### Nouveautés de Mural, 2025 et 2026, absentes des tableaux précédents

Lues dans les notes de version, et comparées au **code** de Canevif, pas à l’écran.

| Geste ou fonction | Mural | Canevif, d’après le code | Poids | Lot |
|---|---|---|---|---|
| Tableau dynamique | Lignes et colonnes ajoutées, masquées ou figées, liens cliquables et vue en colonnes, sur le canevas. [note du 24/11/2026](https://www.mural.co/blog/product-release-notes) | Colonnes typées et masquées, Kanban et chronologie existent, mais dans un volet. Rien à figer. | 2 | 39 ; vue en colonnes : en attente |
| Planificateur | Trois colonnes d’état ; la note prend l’étiquette de la colonne où on la pose. [aide](https://support.mural.co/s/article/Smart-planner) | Rien sur le canevas. | 2 | 39 |
| Coller depuis Word ou Google Docs | Le texte garde sa mise en forme. [note du 13/05/2025](https://www.mural.co/blog/product-release-notes-2025) | Texte brut. | 2 | 25 |
| Visiteur : ajouter une image | Il dépose une photo sans compte. [note du 03/02/2026](https://www.mural.co/blog/product-release-notes) | Post-it, texte, stylo, formes et liaisons seulement. | 2 | 11, transmis |
| Recherche de l’accueil | Les tableaux ouverts récemment viennent en premier. [note du 18/05/2026](https://www.mural.co/blog/product-release-notes) | Ordre de modification ; les ouvertures ne comptent pas. | 2 | 36 |
| Nom affiché | Chacun choisit le nom montré sur le canevas et dans Partager. [note du 28/05/2025](https://www.mural.co/blog/product-release-notes-2025) | Aucun réglage. | 2 | 26 pour le nom du compte ; nom à part : après accord |
| Visiteur : coller par le clic droit | Le menu du tableau suffit. [note du 10/03/2026](https://www.mural.co/blog/product-release-notes) | Menu sur une note seulement. | 3 | 11, transmis |
| Liens internes d’une copie | Ils mènent au même endroit dans la copie. [note du 22/07/2025](https://www.mural.co/blog/product-release-notes-2025) | Ils ramènent au tableau d’origine. | 3 | 36 |
| Survoler une étiquette ou un état | Le détail s’affiche. [note du 24/11/2026](https://www.mural.co/blog/product-release-notes) | Aucune infobulle. | 3 | 13, transmis |
| Zone neuve | Fond blanc plein. [note du 16/12/2025](https://www.mural.co/blog/product-release-notes-2025) | Blanc un peu transparent. | 3 | 33 |
| Mot joint à l’invitation | Quelques lignes avec l’invitation. [note du 14/04/2026](https://www.mural.co/blog/product-release-notes) | Adresse et rôle seulement. | 3 | 26 |

### Téléphone et tablette

Vu à 390 × 844, gestes au doigt simulés.

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Ajouter un post-it | Toucher l’icône pose la note, zoome dessus et ouvre le clavier. [aide](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device) | L’icône ouvre des couleurs, puis la saisie, sans zoom. Tableau à 15 % : note de 24 px, texte de 4 px, on écrit à l’aveugle. | 1 | 20, transmis |
| Suivre quelqu’un | La vue s’ajuste pour montrer la même chose que la personne suivie. [aide](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device) | Même centre et même zoom, pas le même cadre : trois notes à l’ordinateur, une seule au téléphone. | 2 | 27 |
| Dessiner | Crayon en bas de l’écran, réglages, puis bouton de fin. [aide](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device) | Rangé sous « … ». « Terminer le dessin » sort de l’écran : il finit à 435 px sur 390. | 2 | 27 |
| Supprimer | Toucher l’objet, puis la corbeille. [aide](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device) | Barre de 769 px pour 374 visibles, sans indice : balayer deux fois, « … », puis le dernier de douze choix. | 2 | 27 |
| Photos | Plusieurs photos à la fois, ou prise de vue. [aide](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device) | Une seule à la fois. Le panneau parle de glisser et de Ctrl+V. | 2 | 25 et 27 |
| Appui long | Ouvre le menu contextuel sur tablette. [note du 22/09/2026](https://www.mural.co/blog/product-release-notes) | N’ouvre rien ; un bouton « … » le remplace. | 2 | 27 |
| Choisir plusieurs objets, coller, rétablir | L’aide du téléphone n’en parle pas. | Un doigt qui glisse déplace la vue, même avec l’outil Sélection : ni cadre, ni alignement, ni groupe. « Copier » existe, rien pour coller. « Rétablir » n’est pas à l’écran. | 2 | 27 |
| Taille des boutons | Non précisée. | Outils du bas de 38 px, commandes du haut de 40 px, alors que la barre d’objet est à 44 px. | 2 | 20, transmis |
| Zone neuve | Non précisé. | 560 px de large pour 390 visibles ; la nommer au clavier ouvre le panneau Post-it. | 3 | 20 et 27 |
| Textes | Propres au téléphone. | « Double-cliquez », « Ctrl+V », « glissez ou cliquez ». | 3 | 27 |
| Stylet et rotation au doigt | Mode de dessin au stylet ; rotation au doigt. [note du 22/09/2026](https://www.mural.co/blog/product-release-notes) | D’après le code : le stylet agit comme une souris, la poignée de rotation refuse le toucher. | 3 | 27 |

## Les cinquante gestes, essayés à la main le 22 décembre

Rejoués depuis : voir l’[usage comparé](https://github.com/jpfroud/MonApp/blob/544bd85a2301d912e1625ef48988d746d773a5f0/docs/project/usage-compare.md).

« Bon » : même geste et même résultat que dans la documentation de Mural. Le numéro renvoie au lot qui traite l’écart. « — » : sans objet au doigt.

| Nº | Geste | 1440 px | 390 px, au doigt |
|---|---|---|---|
| 1 | Créer un tableau | Nom obligatoire (36) | Pareil |
| 2 | Poser un post-it depuis la barre | Bon | Panneau d’abord, aucun zoom (20) |
| 3 | Double-clic dans le vide | Bon : post-it en saisie | Bon |
| 4 | Tab pour la note suivante | Bon en fin de saisie ; pas sur une note rouverte (20) | — |
| 5 | Rouvrir un texte | Tout est sélectionné (20) | Pareil |
| 6 | Taper sur un objet choisi | Change d’outil (20) | — |
| 7 | Écrire dans une forme neuve | Change d’outil (20) | Deux touchers pour écrire : bon |
| 8 | Changer la couleur d’un post-it | Bon | Bon, barre à faire défiler |
| 9 | Taille, gras, alignement | Bon ; 128 au plus (40) | Bon, barre à faire défiler |
| 10 | Mettre en forme un mot | Bon | Barre présente ; choix d’un mot au doigt non essayé |
| 11 | Déplacer un objet | Bon, sans ligne d’alignement (29) | Bon |
| 12 | Choisir plusieurs objets | Bon : cadre et Maj+clic | Impossible : glisser déplace la vue (27) |
| 13 | Tirer la sélection par le vide | Rien ne bouge (16) | — |
| 14 | Agrandir par un coin | Bon ; Maj sans effet sur un post-it (29) | Bon |
| 15 | Tourner | Carré bon ; hexagone, losange, icône, image et trait sans poignée (34) | Poignée sans effet (27) |
| 16 | Dupliquer | Bon, sauf avec un tableau (33) | Au menu « … » |
| 17 | Alt+glisser | Bon pour un post-it, un texte, un rectangle ou une ellipse ; sans copie pour le reste, ou dans une zone (29) | — |
| 18 | Copier et coller | Bon ; deux collages se superposent (25) | « Copier » au menu « … » ; aucun moyen de coller (27) |
| 19 | Supprimer | Bon | Deux balayages, puis « … » (27) |
| 20 | Annuler et rétablir | Bon | Annuler bon ; Rétablir absent de l’écran (27) |
| 21 | Aligner, ranger, espacer | Bon | Impossible, faute de choisir plusieurs objets (27) |
| 22 | Grouper, dissocier | « Dissocier » manque après un déplacement (40) | « Dissocier » bon ; grouper impossible (27) |
| 23 | Verrouiller, déverrouiller | Bon ; marque et niveaux à revoir (40) | Au menu « … » |
| 24 | Coller plusieurs lignes | Lot 16, en cours | Aucun moyen de coller (27) |
| 25 | Coller une adresse web | Simple texte (23) | Aucun moyen de coller (27) |
| 26 | Ajouter un titre | Bon | Bon |
| 27 | Ajouter une forme | Bon ; recherche faible (34) | Bon |
| 28 | Relier deux objets | Bon | Bon |
| 29 | Régler une liaison | Libellé fixe, une seule pointe (34) | Mêmes réglages, au doigt |
| 30 | Ajouter une icône | Pose bonne ; 81 icônes (21) | Pareil |
| 31 | Ajouter un émoji | 90 émojis (21) | Pareil |
| 32 | Ajouter une image | La première fait sauter la vue (25) | Une seule à la fois (25) |
| 33 | Recadrer une image | Dans une fenêtre à part (25) | Bon au doigt, même fenêtre |
| 34 | Déposer un document | Refus sans message (37) | — |
| 35 | Dessiner | Traits séparés (34) | Bon ; bouton de fin coupé (27) |
| 36 | Gommer | Le trait entier disparaît (34) | Pareil |
| 37 | Créer une zone et la nommer | La frappe change d’outil (20) | Pareil ; zone plus large que l’écran (20 et 27) |
| 38 | Ranger dans une zone, la déplacer | Bon | Bon |
| 39 | Remplir puis vider une grille | Ajout bon, retrait refusé (33) | Pareil |
| 40 | Écrire dans une cellule | Bon ; tableau neuf déjà rempli (20) | Bon |
| 41 | Ajouter une ligne, élargir une colonne | Par la barre ; largeur impossible (31) | Pareil |
| 42 | Carte mentale | Nœuds superposés, pas de boutons (41) | Second nœud principal posé sur le premier |
| 43 | Zoomer et se déplacer | Bon ; zoom non centré sur la sélection (29) | Bon |
| 44 | Mini-carte | Des tirets à la place du contenu (28) | Absente |
| 45 | Chercher un texte | Bon | Bon |
| 46 | Commenter et répondre | Sur un objet seulement ; Entrée n’envoie pas (08) | Publier bon |
| 47 | Réagir en direct | Six choix, rien ne vole (30) | Pareil |
| 48 | Suivre quelqu’un | Deux clics au lieu d’un (08) | Cadre différent (27) |
| 49 | Minuteur et vote | Bons ; détails au lot 30 | Bons |
| 50 | Présenter | Ignore le plan (09) | Bon par ses boutons |

## Ce qui attend un accord du propriétaire

Rien à acheter. Mais la structure de la base, une règle de sécurité, un droit d’accès ou une option éteinte par défaut est en jeu. Livrés depuis, et retirés de ce tableau : le rôle d’invité dans un espace, les couleurs de l’entreprise, le verrou « animateurs seulement » (limites en tête de page).

| Écart | Ce qui bloque | Ce que cela changerait |
|---|---|---|
| Titre et vignette d’un lien collé (lot 23) | Le serveur devrait lire une page extérieure | Une image et un titre à la place d’une adresse |
| Contenu web vivant : vidéo, carte, document (lot 23) | Le navigateur de chacun chargerait un site extérieur, que la politique de sécurité interdit | Regarder une vidéo ou une page sans quitter le tableau |
| Vignette et pages de Word, Excel et PowerPoint ; PDF changé en objets modifiables (lot 37). Déjà faits : PowerPoint importé en objets, texte repris de Word, pages de PDF en images | Un convertisseur lourd à installer et à isoler sur le serveur | Lire un document sans l’ouvrir ailleurs |
| Fichiers de plus de 8 Mo (lot 37) | Volume du service et sauvegardes | Les 45 Mo de Mural |
| Versions ouvertes aux éditeurs (lot 35) | Un droit réservé au propriétaire du tableau ; elles montrent des contenus effacés depuis | Revenir en arrière sans le propriétaire |
| Dupliquer le tableau d’une autre personne (lot 36) | Un droit réservé au propriétaire du tableau ; la copie reste après un départ | Repartir du travail d’un collègue |
| Droits par personne : télécharger, dupliquer, inviter | Un seul rôle par personne dans la base | Des tableaux qu’on montre sans les laisser copier |
| Photo, adresse vérifiée ou changée (lot 26). Le nom et le mot de passe se changent déjà | Colonnes nouvelles | Reconnaître les gens |
| Avis d’ajout à un tableau, avis d’un refus d’accès (lot 26). Les préférences par type existent si l’administration est installée | Une sorte d’avis de plus dans la base | Savoir qu’on a été invité, ou refusé |
| Accès général « Toute personne ayant un compte » (lot 22). Écrit, mais éteint par `CANEVIF_GENERAL_ACCESS_ACCOUNTS` | L’inscription est libre et l’adresse n’est pas vérifiée : ce niveau ouvre à toute personne qui a le lien | Partager un tableau personnel par un simple lien, comme dans Mural |
| Lien visiteur sans fin (lot 26). Un an au plus aujourd’hui, ou une date choisie | `docs/security/policy.md` | Ne jamais renvoyer un lien |
| Dossiers ; type et administrateur d’un salon ; y inviter par adresse (lot 36). La description et le favori sont faits | Table et colonnes nouvelles | Ranger beaucoup de tableaux, déléguer un salon |
| Versions automatiques gardées un an (lot 35) | Volume de la base, à mesurer ; 90 jours aujourd’hui | Retrouver un vieil état |
| Supprimer un tableau pour toujours (lot 36) | Irréversible | Faire le ménage |
| Coche verte dans les réactions d’un post-it ; « Vider » qui les retire (lot 40) | La liste est inscrite dans une contrainte de la base ; compensation V2, éteinte | Un signe « d’accord » en un clic, une note vraiment vide |
| Style des liaisons d’une carte mentale (lot 41). L’étiquette est livrée | Écrit, mais éteint par `CANEVIF_MIND_MAP_BRANCH_STYLES` | Couleur et épaisseur des branches |
| Thèmes de l’entreprise (lot 18). Les couleurs sont faites | Données nouvelles, avec l’administration | Un tableau neuf déjà aux couleurs de la maison |
| Ouvrir un tableau sur l’écran d’une salle par un code à six chiffres | Un accès sans compte, à peser comme le lien visiteur | Projeter sans se connecter dans la salle |
| Visiteurs : écrire en mode privé, réagir à un post-it, modèles, panneau des commentaires | Des droits nouveaux pour une personne sans compte | Un visiteur prend toute sa part à l’atelier |
| SVG gardé vectoriel | Un dessin venu d’ailleurs resterait du code à assainir à chaque affichage | Net à tout zoom |

## Ce qui demande un compte, une clé, une dépense ou un fournisseur d’IA

Aucune fiche : le propriétaire décide. Ces fonctions existent chez Mural d’après ses pages publiques, lues le 22 décembre 2026.

| Fonction de Mural | Ce qu’elle apporterait | Ce qu’il faut |
|---|---|---|
| Idées, cartes mentales et schémas à partir d’une demande | Démarrer sans page blanche | Fait au [lot 68](../../specs/018-experience-mural/lots/68-ia.md) |
| Corriger, réécrire, raccourcir, traduire | Mettre au propre après un atelier | Fait au lot 68 |
| Résumer, regrouper par thème ou par ton, proposer un titre | Gagner du temps de synthèse. Canevif a déjà un résumé par extraits et un regroupement par mots partagés, sans IA | Fait au lot 68 |
| Photo de post-it en papier vers des notes | Ne plus retaper après un atelier en salle | Fournisseur de reconnaissance d’images |
| Compte rendu de réunion vers un tableau d’actions | Garder une suite après la réunion | IA et accès à la transcription |
| Assistant extérieur qui lit et modifie un tableau (connecteur MCP, Copilot). Un script lit déjà un tableau, sans écrire | Travailler sur un tableau depuis un autre outil | Règles d’accès à décider ; Copilot demande un accord d’administrateur |
| GIF et photos avec recherche | Illustrer sans quitter le tableau | Clés GIPHY et Unsplash, conditions d’affichage de chacun |
| Très grande bibliothèque d’icônes | Trouver presque n’importe quel mot. Le lot 21 ajoute déjà une grande bibliothèque libre, sans clé | Compte et clé Noun Project, conditions et tarif à lire |
| Icônes AWS, Azure et Google Cloud | Schémas d’architecture | Lire et accepter les conditions de chaque marque |
| Cartes Jira, Azure DevOps, GitHub, Linear, Asana, Planner, Salesforce | Suivre des tâches dans le tableau, accordées dans les deux sens | Un compte et une autorisation par service |
| Google Drive, Dropbox, OneDrive, SharePoint, agenda | Choisir un fichier ou joindre un tableau à une réunion | Application déclarée chez Google, Dropbox et Microsoft |
| Messages dans Slack et Teams | Être prévenu là où l’équipe travaille | Application déclarée chez chacun |
| Fiches de personne depuis LinkedIn | Cartes d’acteurs en un collage | Fournisseur de données payant, question de vie privée |
| Invitations, mentions et résumés par e-mail ; adresse confirmée par un code ; mot de passe oublié | Prévenir quelqu’un qui n’est pas connecté, être sûr de son adresse, retrouver son compte seul | Service d’envoi d’e-mails et domaine vérifié |
| S’inscrire avec Google | Entrer sans nouveau mot de passe | Application déclarée chez Google. La connexion d’entreprise existe déjà dans le code, non essayée ici |
| Applications iPhone, iPad et Android | Présence dans les magasins, stylet et appareil photo natifs | Comptes développeur payants, développement à part |

## Déjà comme Mural, vérifié à l’écran

- **Vue** : molette, pavé tactile, Espace+glisser, clic droit maintenu, Alt+1, Alt+2, Z, pourcentage, mode concentration, canevas borné, fonds et grille.
- **Objets** : créer par le panneau, par glissement depuis le panneau et par double-clic ; Tab en fin de saisie pose la note suivante ; redimensionner par les coins ; tourner un carré ; ordre des plans ; groupe ; ranger, aligner, espacer ; Ctrl+D ; copier d’un tableau à l’autre.
- **Texte** : gras, italique, souligné, barré, polices, listes, alignement, fond, lien sur un mot ; le coin agrandit le texte, le côté change la largeur.
- **Formes et liaisons** : changer de forme, contour, fond transparent ; tirer d’une forme à l’autre, lâcher dans le vide pour choisir, direct, angle droit, courbe, copier le style.
- **Images** : recadrer puis retrouver l’image entière, légende, texte alternatif, remplacer.
- **Tableaux** : fusionner, fond d’une cellule, coller des cellules Excel, exporter en CSV et en Excel.
- **Clavier** : la plupart des raccourcis de Mural sous Windows, liste par « ? », objets verrouillés pris avec Ctrl+Maj.
- **Animation** : minuteur et sons, vote de bout en bout, mode privé avec contours, laser par H, suivre, rassembler, curseurs nommés, outils retirés aux participants.
- **Commentaires et recherche** : mentions, résoudre, modifier ; résultats comptés, filtres, remplacement.
- **Plan et présentation** : ordre au glisser, lien d’une étape, sous-étapes, ← et →, présentation par un lecteur.
- **Accueil** : aperçus réels, favoris, récents, tri, renommer, déplacer entre deux salons, recherche sans accents.
- **Partage** : rôle changé en direct, lien visiteur en lecture ou en contribution, phrase secrète, retrait en quelques secondes.
- **Téléphone** : un doigt pour déplacer, pincer, double-toucher pour écrire, relier, voter, commenter, chercher, exporter.
- **En plus de Mural** : Kanban, chronologie et table des cartes, présentation commune, PowerPoint modifiable, SVG, import de schémas Mermaid, appel audio et vidéo éteint par défaut.

## À corriger dans la référence

La [référence](../../specs/018-experience-mural/reference-mural.md) a servi aux lots 01 à 16. Sur ces points, la documentation de Mural dit autre chose ou davantage. Les lots ont suivi la documentation, pas la référence ; ses sections 15 à 18 viennent ensuite des vidéos du propriétaire et l’emportent sur les deux.

| Section | La référence dit | La documentation dit |
|---|---|---|
| 1, 2, 4 | Le commentaire se prend dans le panneau Texte | Depuis le 03/12/2026, icône dans la barre de gauche, ou touche C, puis clic n’importe où |
| 3 | Un clic dans une cellule y écrit | Depuis le 09/12/2025, le premier clic choisit tout le tableau |
| 5 | C maintenu trace une liaison ; bouts de ligne bleus | C sert au commentaire ; bout blanc s’il est libre, bleu s’il est accroché |
| 6 | Rien sur les objets verrouillés | Une zone qu’on agrandit prend les objets verrouillés qu’elle recouvre (14/10/2025) ; le lot 01 les laisse dehors |
| 7 | Double-clic pour écrire | Un clic place le curseur, deux prennent le mot, trois tout le texte (22/07/2025) |
| 8 | — | `+` et `−` sans Ctrl, zoom centré sur la sélection, Ctrl+Retour arrière, sélection tirée par le vide |
| 9 | Verrouiller tout ou par type ; Maj+clic pour retirer un vote | Aussi la sélection ; aussi un clic sur la bulle |
| 10 | Barre de présentation avec « replier » | Bouton plein écran, confettis, barre au survol, ↑ et ↓ ; un plan vide suffit |
| 11 | « Toute autre personne avec le lien » | Quatre niveaux pour les comptes : restreint, espace, entreprise, tous ; plus un réglage pour les visiteurs |

## Ce qui n’a pas pu être vérifié

**Du côté de Mural.** Il n’a jamais été ouvert : tout vient de sa documentation. Elle se tait, ou se contredit, sur ces points ; un regard du propriétaire devant Mural suffirait.

- Ce que fait le premier clic sur un tableau : la note de décembre 2025 dit qu’il choisit le tableau, une page d’aide plus ancienne dit qu’il écrit.
- Ce que les autres voient pendant qu’une personne écrit, mise en forme comprise, et ce qui se passe quand deux personnes écrivent dans la même note (lot 42).
- La touche qui termine un titre de zone, la taille d’un tableau après l’ajout d’une ligne, une plage de tableur collée dans une cellule, un texte long dans un nœud.
- Un nœud de carte mentale qu’on déplace : ses enfants suivent-ils toujours ?
- Les voix d’un vote terminé sur une image ou un PDF exportés, et si le texte d’un PDF s’y cherche.
- Un objet qu’on tire jusqu’au bord de l’écran : la vue suit-elle ? Dans Canevif, oui, après un court arrêt.
- L’endroit exact d’un collage, et la touche C tenue ou brève.
- Les tableaux dynamiques, sans page d’aide.
- Certaines fonctions dépendent de l’offre payée : un compte gratuit ne les montre pas toutes.

**Du côté de Canevif.**

- Un vrai téléphone, une vraie tablette, un stylet, un lecteur d’écran, un Mac. Le toucher a été simulé.
- Safari sur un appareil Apple. Les essais tournent depuis sur les moteurs de Firefox et de Safari.
- Un vrai presse-papiers d’Excel, Word et Google Docs, un vrai glisser depuis le bureau ou un autre onglet : simulés.
- Les échéances réelles : liens, invitations, archives, versions. Lues dans le code et à l’écran.
- La connexion d’entreprise, les groupes d’annuaire, les courriels de mention.
- Plus de quatre personnes ensemble, et la fluidité des très grands tableaux.

**Du côté des fiches.** Cinq idées sans changement de la base ont été essayées sur des données jetables : ranger la bibliothèque dans `boards` à l’état 3 (lot 19), un accès général dans `board_invites` (lot 22), les tailles de colonnes dans `points` (lot 31), un commentaire posé sur un point (transmis au lot 08), la saisie ouverte par la première lettre, sous Chromium seulement (transmis au lot 20). Le reste vient de la lecture du code : à confirmer par chaque lot.
