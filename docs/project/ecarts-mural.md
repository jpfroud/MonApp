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
| Cliquer dans un texte | Un clic place le curseur, deux prennent le mot, trois tout le texte. [note du 22/07/2025](https://www.mural.co/blog/product-release-notes-2025) | Le clic sur un objet déjà choisi ne fait rien ; le double-clic ouvre avec tout le texte sélectionné, donc la frappe suivante l’efface. | 1 | 21 |
| Titre d’une zone neuve | On le tape aussitôt. [aide](https://support.mural.co/s/article/create-a-new-area) | Le titre reste « Zone » ; les lettres tapées changent d’outil. Un tableau neuf ne prend pas non plus la frappe. | 1 | 21 |
| Tirer une sélection ou un groupe par le vide | On attrape l’ensemble entre deux objets. [notes du 07/10 et du 16/12/2025](https://www.mural.co/blog/product-release-notes-2025) | Le geste désélectionne et trace un cadre ; rien ne bouge. | 1 | 29 |
| Glisser depuis la barre de gauche | On tire l’objet sur le canevas ; la barre retient le dernier choisi. [note du 28/05/2025](https://www.mural.co/blog/product-release-notes-2025) | Rien n’est créé : les boutons n’acceptent que le clic. Le glisser marche depuis les panneaux. | 1 | 29 |
| Repères d’alignement | Actifs d’office : une ligne apparaît et l’objet s’aimante. Ctrl les suspend. [aide](https://support.mural.co/s/article/override-auto-alignment-lines) | Coupés d’office. Une note lâchée à 3 px du voisin y reste, sans ligne. Réglage caché : menu du titre, Affichage, Apparence. | 1 | 29 |
| Guide de démarrage | À la première entrée, un parcours montre comment créer, écrire, naviguer et inviter. On peut le rouvrir. [aide](https://support.mural.co/s/article/in-app-getting-started-guide) | Absent. Un tableau neuf montre une icône, « Un tableau à remplir » et une phrase sur le double-clic. | 1 | 28 |
| Mini-carte | Image réduite du tableau et de son contenu. [aide](https://support.mural.co/s/article/introduction-to-the-canvas-and-navigation) | 24 post-it de six couleurs et une zone donnent des tirets verts identiques. Clic et glissement marchent. | 1 | 28 |
| Alt+glisser | Duplique l’objet tiré. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Hors d’une zone, copie post-it, texte, rectangle et ellipse. **Dans une zone, toujours refusé** : « La sélection a changé. » Groupe, notes reliées, étoile, losange : rien. Zone, image, tableau, dessin, ligne : l’original part, sans copie. | 2 | 29 |
| Double-clic sur un post-it, puis Tab | Ajoute à la suite une note du même type. [aide](https://support.mural.co/s/article/add-a-sticky-note) | Marche en fin de saisie. Sur une note déjà écrite, Tab part vers la barre d’outils. | 2 | 21 |
| Zoom avec un objet sélectionné | « + » et « − » zooment autour de la sélection. [note du 09/12/2025](https://www.mural.co/blog/product-release-notes-2025) | Autour du centre de la vue : après trois « + », l’objet sort de l’écran. | 2 | 29 |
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

### Post-it, texte et objets

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Lien posé sur un objet | Un bouton reste en bas à droite de l’objet et ouvre la page. [aide](https://support.mural.co/s/article/link-an-object) | Aucune marque sur l’objet. « Ouvrir le lien associé » paraît en bas de l’écran, seulement si l’objet est choisi. `exemple.fr/video` est refusé, alors qu’un lien de texte l’accepte. | 2 | 23 |
| Réagir à un post-it | L’icône paraît au survol de la note ; survoler une réaction dit qui a réagi. [aide](https://support.mural.co/s/article/React-to-a-sticky-note) | Rien au survol : il faut choisir la note, puis passer par la barre. « 👍 1 » ne donne aucun nom. Six réactions fixes, sans ✅. | 2 | 22 |
| Fenêtre Actions | On tape « ajouter 5 titres », « tout verrouiller », un minuteur de N minutes ; on range, aligne, répartit ; on filtre par catégorie. [aide](https://support.mural.co/s/article/Actions) | « ajouter 25 post-it », « ranger », « aligner », « minuteur 5 minutes » : « Aucune action correspondante. » Les catégories ne se cliquent pas. | 2 | 23 |
| Maj sur la poignée d’un post-it | Maj garde les proportions ; écrit pour les formes et les zones. [aide](https://support.mural.co/s/article/keyboard-shortcuts) | Maj tenue avant l’appui : la note se déplace au lieu de grandir. Tenue après : sans effet. | 2 | 29 |
| Tab dans une liste, quand le retrait est impossible | Tab crée un sous-niveau, trois au plus. [aide](https://support.mural.co/s/article/Update-text-formatting) | Le curseur quitte le texte et la suite de la frappe lance des raccourcis. Dans un post-it, une autre note se crée. | 2 | 21 |
| Clic droit sur le fond : télécharger | Télécharger y figure, dont l’export CSV des post-it. [aide](https://support.mural.co/s/article/download-sticky-notes-as-a-csv-file) | Absent de ce menu. L’export existe par Ctrl+E et le menu du titre. | 2 | 23 |
| « Tout déverrouiller » | Clic droit sur un objet verrouillé. [aide](https://support.mural.co/s/article/lock-and-unlock-objects) | Absent de ce menu. Existe sur le fond, pour les post-it seulement, et dans Animer › Verrouillage. | 2 | 23 |
| Agir sur des objets verrouillés choisis | Clic droit : ranger dans une zone, ajouter au plan, supprimer. L’animateur peut aussi les déplacer. [aide](https://support.mural.co/s/article/select-and-edit-objects-even-if-they-re-locked) | Ni supprimer, ni plan, ni zone. Suppr et glisser : aucun effet, aucun message. | 2 | 23 |
| Verrou « animateurs seulement » | Les deux niveaux valent pour tout objet. [aide](https://support.mural.co/s/article/lock-and-unlock-objects) | Post-it et textes ont les deux ; formes, images, zones, traits et sélections mêlées, un seul. | 2 | décision du propriétaire : verrou `sqlite-v3` |
| Étiquettes d’un post-it | 20 par note, 25 caractères, 200 par tableau, chacune sa couleur. [aide](https://support.mural.co/s/article/organize-sticky-notes-with-tags) | 8 par note, 32 caractères, sans couleur. | 2 | 13 |
| Redimensionner une sélection | La poignée d’une note agit sur toutes. [aide](https://support.mural.co/s/article/Customize-sticky-notes) | Bon pour des notes ; une sélection mêlée n’a aucune poignée. | 2 | 16 |
| « Dissocier » au clic droit | Un groupe se défait à tout moment. | Après avoir déplacé le groupe, la commande manque jusqu’au rechargement. Ctrl+Maj+G marche. | 2 | 23 |
| Texte enregistré pendant la frappe | Une coupure ne fait pas perdre ce qu’on écrit. [note du 14/04/2025](https://www.mural.co/blog/product-release-notes-2025) | Rien n’est enregistré avant la fin de la saisie. Après quatre secondes de frappe puis un rechargement, la note est revenue à son ancien texte. | 2 | 21 |
| Changer le type d’un post-it qui a des réactions | Le type change, les réactions disparaissent. [aide](https://support.mural.co/s/article/React-to-a-sticky-note) | Refus, même message avec des étiquettes. | 3 | 23 |
| Vider un post-it | Enlève aussi les réactions et remet la taille d’origine. [aide](https://support.mural.co/s/article/delete-a-sticky-note) | Réactions, taille et gras restent. | 3 | 12 et 23 |
| Croquis sur un post-it | Changer de mode efface le contenu ; retour au texte par clic droit ; crayon et gomme dans la barre. [aide](https://support.mural.co/s/article/draw-on-a-sticky-note) | Texte et dessin se superposent. Le menu redit « Passer au croquis ». Ni crayon ni gomme en rechoisissant la note. | 3 | 23 |
| Dernier éditeur | Une icône de la barre l’affiche ; une colonne du CSV lui est réservée. [aide](https://support.mural.co/s/article/show-or-hide-the-last-editor-on-sticky-notes) | Rangé dans clic droit › Informations ; pas de colonne. | 3 | 23 |
| Cadenas | Reprend le dernier niveau employé ; marque visible sur l’objet. [aide](https://support.mural.co/s/article/lock-and-unlock-objects) | Revient à « Tout membre » ; marque visible seulement quand l’objet est choisi. | 3 | 23 |
| Zoomer sur une note | Une icône de la barre (page de 2023). [aide](https://support.mural.co/s/article/zoom-in-to-a-sticky-note) | Pas d’icône ; existe au clic droit et par Alt+2. | 3 | 23 |
| Grande taille de texte | On saisit une taille exacte, 256 au plus d’après la référence. [aide](https://support.mural.co/s/article/Update-text-formatting) | 128 au plus. À 60 dans une note de 160, le texte est coupé sans signe. | 3 | 23 |
| Markdown collé dans un texte ouvert | Mis en forme. [aide](https://support.mural.co/s/article/add-text-to-your-canvas) | Gras, italique, barré et listes : bon. Titres et citations restent bruts. | 3 | 25 |
| Couleur personnalisée | Couleur et opacité, ou code. [aide](https://support.mural.co/s/article/choose-custom-colors) | Sans opacité. | 3 | 23 |
| Passage surligné | Un fond de couleur derrière quelques mots. [note du 28/10/2025](https://www.mural.co/blog/product-release-notes-2025) | D’après le code : le fond vaut pour tout l’objet. | 3 | 23 |
| Couleurs et thèmes d’entreprise | L’administration prépare une palette proposée partout. [aide](https://support.mural.co/s/article/Set-company-colors-and-themes) | Absents. | 3 | à proposer après le lot 15 |

### Animation, présence, commentaires et présentation

Vu avec un hôte, une éditrice, un lecteur et un visiteur, chacun dans son navigateur. « À compléter » : le lot existe, mais sa fiche ne dit pas ce point.

| Geste ou fonction | Mural | Canevif, vu à l’écran | Poids | Lot |
|---|---|---|---|---|
| Présenter | Suit les étapes du plan ; un plan vide suffit depuis juin 2025. [aide](https://support.mural.co/s/article/presentation-mode) | Le plan est ignoré : toutes les zones défilent. Un plan fait d’un seul post-it est refusé. | 1 | 09, à compléter |
| Commenter n’importe où | Icône de la barre, touche C, clic droit ou panneau Texte. [aide](https://support.mural.co/s/article/comment-and-tag-collaborators), [note du 03/12/2026](https://www.mural.co/blog/product-release-notes) | Seulement sur un objet, par clic droit. Écrit sans objet, il reste dans le volet, sans repère. | 1 | 22 |
| Envoyer un commentaire | Entrée l’envoie. [aide](https://support.mural.co/s/article/comment-and-tag-collaborators) | Entrée va à la ligne : rien n’est enregistré. Il faut cliquer « Publier ». | 1 | 08, à compléter, et 22 |
| Réactions en direct | Neuf émojis ; des clics rapides en font voler davantage sur le tableau. [aide](https://support.mural.co/s/article/express-yourself-with-reactions) | Six choix, sans 👏 😢 👎. La liste se ferme à chaque envoi. Une petite pastille fixe avec le nom ; rien ne vole. | 1 | 30 |
| Menu Animer | Seul un animateur le voit. [aide](https://support.mural.co/s/article/introduction-to-the-canvas-and-navigation) | Un lecteur le voit, avec des outils qui ne lui servent à rien. | 1 | 14, à compléter |
| Suivre quelqu’un | Un clic sur son avatar suffit ; le menu vient au survol. [aide](https://support.mural.co/s/article/follow-collaborators) | Le clic ouvre un menu, où il faut choisir « Suivre la vue de… ». | 1 | 08, à compléter |
| Visiteur pendant une séance | Il a un avatar qui se déplace sous les yeux de tous ; il suit et peut être suivi. [aide](https://support.mural.co/s/article/what-is-a-visitor-in-mural) | L’hôte ne le voit nulle part. Lui ne reçoit ni minuteur, ni laser, ni curseurs, ni réactions, ni présentation commune. | 1 | 11, à compléter |
| Répondre à un commentaire | Un clic ouvre un champ où taper. [aide](https://support.mural.co/s/article/comment-and-tag-collaborators) | « Répondre » laisse le clavier au tableau : « Merci » a armé un outil, et le clic suivant a créé un rectangle. | 2 | 08, à compléter |
| Repère de commentaire | Avatar de l’auteur et aperçu du fil au survol ; il se déplace en le tirant. [note du 03/12/2026](https://www.mural.co/blog/product-release-notes) | Une bulle avec un nombre et l’infobulle du navigateur ; il ne bouge pas. | 2 | 22 |
| Mode privé lancé pendant une saisie | L’objet en cours d’écriture devient privé aussitôt. [note du 17/03/2026](https://www.mural.co/blog/product-release-notes) | Le texte disparaît de l’écran de son auteur jusqu’à Échap, et la note reste commune : l’hôte la lit. | 2 | 30 |
| Auteurs révélés | Clic droit, informations : on lit qui a ajouté l’objet. [aide](https://support.mural.co/s/article/private-mode) | « Attribution indisponible », chez l’hôte comme chez l’éditrice. | 2 | 30 |
| Contenu du mode privé | Tout ce qu’on ajoute est privé ; les autres en voient le contour. [aide](https://support.mural.co/s/article/private-mode) | Post-it seulement, vingt par personne ; texte et forme refusés, avec un message. | 2 | 30, seconde étape |
| Retirer un vote | Cliquer la bulle, puis retirer ; ou Maj+clic. [aide](https://support.mural.co/s/article/voting-sessions) | Cliquer la bulle ajoute un vote. Maj+clic retire bien. | 2 | 30 |
| Choisir la zone du vote | On la trace sur le tableau. [aide](https://support.mural.co/s/article/voting-sessions) | « La sélection » est grisée si rien n’était choisi avant d’ouvrir la fenêtre. | 2 | 30 |
| Voir où voter | La partie soumise au vote est mise en valeur. [aide](https://support.mural.co/s/article/voting-sessions) | Rien ne la distingue ; un clic ailleurs ne fait rien et ne dit rien. | 2 | 30 |
| Invitation à voter | Une fenêtre s’ouvre chez chacun, avec un bouton pour commencer. [aide](https://support.mural.co/s/article/voting-sessions) | Une barre « Participer » en haut, qu’on peut ignorer en continuant à modifier. | 2 | 30 |
| Lancer le mode privé, rassembler, laser, plan | Réservés aux animateurs. [aide](https://support.mural.co/s/article/summon-collaborators-in-a-mural) | Toute éditrice peut les utiliser, y compris amener l’hôte sur sa vue. | 2 | 14, à compléter |
| Laser choisi dans le menu | Le trait suit le pointeur dès qu’il bouge. [aide](https://support.mural.co/s/article/highlight-content-with-the-laser-pointer) | Rien sans tenir le bouton de la souris. Avec H maintenu, il suit bien. | 2 | 30 |
| Confettis | Dans le menu de son avatar et dans la barre de présentation. [aide](https://support.mural.co/s/article/celebrate-with-confetti) | Absents partout. | 2 | 30 ; bouton de la barre : 09 |
| Demander à tous de me suivre | Une commande de son avatar l’envoie à tous. [aide](https://support.mural.co/s/article/follow-collaborators) | « Inviter X à me suivre », une personne à la fois. | 2 | 08 |
| Curseurs | L’animateur les masque pour tous ; chacun coche ses propres réglages. [aide](https://support.mural.co/s/article/hide-cursors-for-collaborators) | Pas de masquage pour tous. Les deux réglages personnels marchent, sans aucune coche visible. | 2 | 08 |
| Présentation | Plein écran d’office, barre au survol avec minuteur, confettis, plan. [aide](https://support.mural.co/s/article/presentation-mode) | Dans la fenêtre, barre toujours visible, sans minuteur ni plan. Le titre de chaque zone est à moitié coupé en haut. | 2 | 09, à compléter |
| Consigne d’une étape | S’affiche en entier pendant la présentation. [aide](https://support.mural.co/s/article/add-instructions-to-a-mural-s-outline) | N’apparaît nulle part. En l’écrivant, le clavier reste sur le titre du panneau : le premier mot est perdu. | 2 | 09, à compléter |
| Masquer une étape | L’œil cache son contenu jusqu’à la révélation. [aide](https://support.mural.co/s/article/hide-steps-from-a-mural-s-outline) | Pas d’œil dans le plan. | 2 | 09 |
| Fenêtre des outils des participants | Un interrupteur, une liste, un aperçu. [aide](https://support.mural.co/s/article/custom-toolbar) | L’interrupteur et l’aperçu sont coupés à droite : 332 px dans 320. | 2 | 30 |
| Volet Personnes | En ligne puis hors ligne ; un clic montre le rôle. [aide](https://support.mural.co/s/article/view-mural-members) | Fenêtre qui bloque le tableau, présents seulement, sans rôle. | 2 | 08 |
| Retenir, puis libérer les vues | L’animateur bloque les vues sur la sienne. [aide](https://support.mural.co/s/article/summon-collaborators-in-a-mural) | Chacun suit jusqu’à son premier défilement ; rien pour retenir. | 3 | 30 |
| Début du mode privé | Chacun valide un écran d’explication. [aide](https://support.mural.co/s/article/private-mode) | Une barre en haut, rien à valider. | 3 | 30 |
| Curseurs en mode privé | Gris et anonymes. [aide](https://support.mural.co/s/article/private-mode) | Aucun curseur : choix de confidentialité du lot 07. | 3 | gardé |
| Échap avec le laser | Range le laser. [aide](https://support.mural.co/s/article/highlight-content-with-the-laser-pointer) | En présentation, ferme la présentation. | 3 | 09, à compléter |
| Étoile de l’animateur | Accompagne aussi son curseur. [aide](https://support.mural.co/s/article/guest-facilitators) | Seulement sur l’avatar. | 3 | 30 |
| Plan : flèches ↑ ↓, double-clic pour renommer, vignettes, groupe | Tous possibles. [aide](https://support.mural.co/s/article/add-content-to-a-mural-s-outline) | Aucun : ↑ ↓ sans effet, le double-clic surligne un mot, les vignettes sont vides, un groupe ne s’ajoute pas. | 3 | 09, à compléter |
| Vidéo dans une consigne | L’adresse collée devient un lecteur. [aide](https://support.mural.co/s/article/embed-a-youtube-video-in-a-mural-s-outline) | Reste du texte coupé, sans lien. | 3 | 25, avec le contenu web |
| Verrouiller la sélection depuis Animer | Trois choix : tout, la sélection, par type. [aide](https://support.mural.co/s/article/lock-and-unlock-objects) | Deux choix. | 3 | 30 |
| Sessions de vote | Une barre passe de l’une à l’autre ; suppression par cases ; nombre de personnes qui n’ont pas fini. [aide](https://support.mural.co/s/article/voting-sessions) | Une à la fois, par la page des résultats ; « 1 votant » compte celles qui ont voté. | 3 | 30 |
| Ajouter du temps | Depuis le décompte, à tout moment. [aide](https://support.mural.co/s/article/use-the-timer-to-time-box-activities) | Une minute à la fois, jamais en pause. | 3 | 30 |
| Avatars des visiteurs | Un thème au choix : animaux, instruments, transports. [aide](https://support.mural.co/s/article/choose-a-visitor-avatar-theme) | Absent, comme l’avatar lui-même. | 3 | 11, à compléter |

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
