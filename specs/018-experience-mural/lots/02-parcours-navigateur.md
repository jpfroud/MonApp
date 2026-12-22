# Lot 02 · Remettre les parcours navigateur au vert

**But.** Les 350 fichiers de `tests/browser` visent l’ancienne interface et n’ont pas été rejoués depuis la refonte. Les adapter aux nouveaux emplacements, sans perdre une vérification, et corriger les vrais défauts qu’ils révèlent.

**Méthode.**

1. Adapter d’abord les aides de `tests/browser/support.mjs` : `useLegacyCanvasLayout`, `showObjectProperties` (menu contextuel Informations › Propriétés, ou la palette « Propriétés de l’objet »), `chooseLibraryImport`, `setCanvasWheelMode` (menu du titre, Navigation), `showBoardOptionsGroup` (environ 300 usages), `openBoardHistory`. Ajouter une aide qui ouvre le bon sous-menu pour une commande contextuelle, et `openFacilitation(page, section)`.
2. Lancer un échantillon de 30 à 40 fichiers couvrant chaque famille, corriger, puis élargir par paquets en parallèle sur des ports différents.
3. Chaque échec est classé : emplacement changé (adapter), comportement voulu changé (adapter l’attente en le disant), vrai défaut (corriger l’application avec un test). Une attente n’est jamais retirée pour passer.

Rester dans `tests/` autant que possible : le lot 01 modifie `src/App.tsx` et `src/Canvas.tsx` en même temps. Un défaut de l’application se corrige par un petit commit séparé.

## Anciens et nouveaux noms

**Coquille.** « Ajuster au contenu (0) » → « Tout afficher (0) » · « Masquer/Afficher les commandes » → « Mode concentration » · bouton « Atelier » → menu « Animer » · `#present-board` → « Présenter » dans la barre du haut · panneaux ouverts par la barre d’outils : Sélection (V), Déplacer la vue (H), Post-it (N), Texte (T), Formes et connecteurs, Icônes, Images, Carte mentale, Tableaux et zones, Dessiner (P), Importer, Plus d’outils.

**Menu « Actions de la sélection ».**

| Avant | Maintenant |
|---|---|
| Informations du post-it / de l’objet | Informations › Auteur et modifications / Auteur et dimensions |
| Propriétés, Activité de l’objet | Informations › |
| Commenter la note / l’objet | Ajouter du contenu › Commentaire |
| Ajouter un lien associé | Ajouter du contenu › Lien associé |
| Plans, Grouper, Rotation | Organiser › |
| Ajuster à la sélection | Organiser › Zoomer sur la sélection |
| Format du texte | Modifier le texte |
| Dessiner sur le post-it | Passer au croquis |
| Copier, Couper, Coller ici, Copier / Appliquer le style | Copier › |
| Dupliquer le cadre seul | Copier › Dupliquer la zone sans son contenu |
| Exporter la sélection en image, SVG, CSV | Télécharger › |
| Créer une zone autour… | Ajouter à › Nouvelle zone |
| Raccorder | Organiser › Raccorder une extrémité |
| Ranger, Aligner, Convertir, Changer la forme, Recadrer, Déplacer, Réaction | dans la barre d’objet |

**Menu « Actions du tableau ».** « Ajouter une note » → « Ajouter un post-it » · « Ajouter une zone libre » → « Ajouter une zone » · « Ajuster au contenu » → « Tout afficher » · « Aligner les gestes sur la grille » → « Aligner sur la grille ».

**Barre d’objet** (`getByRole('group', { name: 'Mise en forme de la sélection' })`). Les tests l’ouvrent souvent par `press('Enter')`. Post-it : Déplacer la note, Verrouiller la note, Options de verrouillage, Format du texte, Gras, Lien du texte, Alignement du texte, Bordure du post-it, Couleur du post-it, Étiquettes du post-it, Réactions du post-it, Changer de type, Redimensionner. Texte : Couleur du texte, Arrière-plan du texte. Forme : Couleur de remplissage, Couleur du contour, Épaisseur du contour. Ligne : Trajet, Épaisseur, Style et Couleur du trait, Départ et Arrivée du trait. « Plus de couleurs » et « Appliquer la couleur » n’existent plus pour un membre : la palette de 48 couleurs s’applique au clic.

## Comportements voulus différents

- Le vide d’une zone la sélectionne et la déplace ; `Maj`+glisser y trace une sélection.
- Le bord d’une forme ou d’une zone sélectionnée la redimensionne ; l’image garde ses proportions sans `Maj`.
- Un texte créé mesure une ligne (260 × 36). Tirer un côté écrit `x, y, w, h` sans garde `textResize` ; tirer un coin garde la garde.
- Une liaison créée porte `lineAnchors: 'outline'` et ses côtés dans `points`. Trait des visiteurs : `#33404b`.
- Le canevas a le focus dès l’ouverture. La poignée de rotation n’apparaît qu’au toucher.
- Les objets d’une zone libre gardent leurs commandes, et une zone tient 600 objets (`02d875b`).
- Dans un export SVG, une image n’a plus ni cadre ni découpe.

À réécrire pour le nouveau geste : `canvas-connector-attachments.spec.mjs`. À surveiller : `connector-drop`, `connected-shape-reconnect`, `visitor-connectors`, `visitor-connector-styles`, `visitor-contribution`, `sticky-reactions`, `canvas-shape-proportions`, `text-resize`.

Ces points sont maintenant couverts par `board-shell-guards` et `sticky-quick-actions` : curseur dans un texte peint, paliers de verrou et de taille, connecteur d’un membre depuis le panneau, focus à l’ouverture.

## Résultat

**Livré. Passe complète Chromium sur `7b23d29d`, lot 07 compris : 1 274 réussis, 0 échec, 4 ignorés, aucune reprise** ([CI, passe 51154797231](https://github.com/jpfroud/MonApp/actions/runs/51154797231)). T01 à T03, T05 à T13 et T27 sont cochées. T04 reste ouverte : la bibliothèque de contenu n’existe pas encore (lot 17).

Les 4 ignorés demandent une ancienne version du client ou du serveur (`mind-map-branch-style:154`, `visitor-sticky-palette:629`) ou la création de notes par API, désactivée par défaut (`board-note-grants`, 2). Aucun ne porte une de ces tâches.

Passes locales précédentes : `67149905` 1 205 réussis et 9 échecs, `77e9ec3c` 1 224 et 5, `a74244a2` 1 259 et 2. Celles de la CI sont dans [la fiche d’intégration](integration.md). Chaque échec est expliqué plus bas : des parcours qui agissaient trop tôt ou visaient l’ancienne interface, des ports refusés par Chromium, et des défauts de l’application, corrigés.

### Couverture de T01 à T13

Chaque ligne nomme les parcours qui portent la tâche, tous verts sur `7b23d29d`. `selection-tour` est `board-selection-tour`, `shell-tour` est `board-shell-tour`, écrits pour combler les trous.

| Tâche | Parcours |
|---|---|
| T01 Barre du titre | `shell-tour`, `board-options`, `board-classification`, `actions-dialog` |
| T02 Barre d’actions | `shell-tour`, `board-outline-focus`, `board-call`, `outline-navigation`, `canvas-comment-pins`, `account-sessions` |
| T03 Barre d’outils | `shell-tour`, `board-dock-add`, `board-first-workflow`, `touch-editor-qualification` |
| T04 Panneaux d’outils | `shell-tour`, `sticky-palette`, `text-palette`, `bpmn-shapes`, `pictogram-picker`, `zone-palette`, `selection-tour` (carte mentale), `library-import-menu`. **Ouverte : la bibliothèque de contenu n’existe pas (lot 17).** |
| T05 Présence, navigation, concentration | `shell-tour`, `canvas-only`, `canvas-remote-presence`, `canvas-view-controls`, `board-tools` |
| T06 Volets flottants | `shell-tour`, `board-outline-focus`, `canvas-startup-panel` |
| T07 Post-it | `selection-tour`, `sticky-palette`, `canvas-sticky-double-click`, `canvas-sticky-sequence-input` |
| T08 Navigation | `selection-tour` (cadre, Espace, main, molette ou pavé tactile sans réglage), `canvas-select-locks`, `canvas-wheel`, `touch-navigation` |
| T09 Sélection et raccourcis | `selection-tour` (contour, poignées, points de connexion, bouts de ligne), `canvas-context-menu`, `actions-dialog`, `canvas-sticky-double-click`, `shape-dimensions` |
| T10 Dessin | `selection-tour` (barre dédiée), `drawing`, `eraser`, `workshop-tools` |
| T11 Barre d’objet | `selection-tour` (une ligne pour six familles), `sticky-quick-actions`, `shape-quick-style`, `connection-quick-style`, `facilitator-lock*`, `canvas-sticky-toolbar-placement` |
| T12 Sélection multiple | `selection-tour` (filtre), `canvas-packing` (ranger, aligner), `sticky-selection-*`, `canvas-sticky-appearance-selection` |
| T13 Menus contextuels | `canvas-context-menu`, `touch-object-context-menu` |

### Reste à faire

- T04, avec la bibliothèque de contenu du lot 17.
- Commandes perdues pendant un enregistrement lent : lot 24 (voir les défauts ouverts).
- Firefox et WebKit, jamais rejoués ici : lot 04. Sur `7b23d29d`, quatre échecs Firefox venaient d’un test écrit ici, `zone-title-edit` : Firefox rend le nom de la police sans guillemets. Corrigé dans le commit suivant, à confirmer par sa passe.
- Deux échecs Firefox nouveaux sur cette passe, cause probable lue dans le test, pour le lot 04 : `table-independent-duplicate:299` compte une seule fois les messages envoyés, peut-être avant que Playwright ne les signale ; `object-destination:145` ouvre le menu dès « En direct », peut-être avant la sélection de l’objet du lien.

### Outils

- `scripts/agent/browser-suite.sh nom1 nom2` : fichiers en parallèle (`JOBS`, `PORT_BASE` à 7000, `MONAPP_ACTION_TIMEOUT=5000`), une ligne par échec. Sans nom, toute la suite, environ 20 minutes. Une plage qui contient un port refusé par Chromium (5060, 5061, 6000…) est refusée.
- `scripts/agent/browser-suite.sh nom:ligne` rejoue un seul scénario : un gros fichier se découpe ainsi en parallèle.
- `scripts/agent/tls-certs.sh` : certificats jetables dans `.local/tls`, avec `openssl`. La suite les prépare seule, donc les parcours visiteurs, TLS et OIDC ne sont plus ignorés.
- Un échec qui passe seul se prouve en ralentissant : dans une copie du parcours, `context.routeWebSocket` livre les messages du direct 250 ms plus tard, ou quatre exécutions tournent ensemble avec `--repeat-each`. Un parcours agit dès que le serveur a répondu, avant que la page ne le montre ; l’échec ne dit donc pas à lui seul que l’application a tort.
- Un échec propre à la CI peut venir de ses polices : `FONTCONFIG_FILE` vers une configuration sans Inter les reproduit ici. C’est ainsi que `zone-title-edit` a été compris, après une première explication fausse.
- Une passe complète se lance depuis un arbre séparé (`git worktree add`), sur une construction que le travail en cours ne change pas.
- Aides dans `tests/browser/support.mjs` : `contextCommand`, `openBoardSearch`, `selectFromSearch`, `showObjectProperties`, `showSelectionProperties`, `openCommandPalette`, `openFacilitation`, `openActivity`, `armTool`, `freeAreaCenter`, `openAtStartView`, `undoReady`, `redoReady`, `slowReceipts` (réponses du serveur retenues puis livrées), `droppedCommand`.

### Causes établies

- **Verrou** : plus de fenêtre de confirmation. Le propriétaire choisit le niveau dans « Options de verrouillage » ou Verrouiller ›, appliqué aussitôt. Si l’objet change pendant la lecture, rien n’est écrit et un message le dit.
- Un objet groupé, contenu dans une zone, miroir ou relié prend maintenant le verrou ordinaire seul ; le niveau animateur ne lui est pas proposé.
- **Déplacer** n’est plus dans le menu, seulement dans la barre, qui s’estompe pendant le geste au lieu de disparaître. Un objet que la zone survolée va prendre est teinté en bleu : voulu.
- **Taille** : les paliers sont 8, 16, 24, 36, 48… ; en automatique, le champ affiche « Auto ». `text-resize:277` : cinq révisions, car la hauteur s’ajuste aussi, mais une seule annulation. Un post-it est créé en 160 × 160.
- Le panneau des formes pose une forme toute faite ; seules les touches `R` et `O` dessinent. L’opacité et les épaisseurs libres sont dans Propriétés.
- `private-workshop-group-calls` : le relais refuse tout appel quand son bail de 3 s n’est pas renouvelé, sécurité voulue. Une machine saturée plus longtemps le faisait expirer pendant la préparation. L’échec est reproduit une fois sur 40 exécutions simultanées ; après ralentissement de l’horloge du bail dans deux scénarios, 40 sur 40 passent.
- **Palette des visiteurs** : créer, colorer et modifier marche déjà en un geste, sur ordinateur et téléphone. Les tests visaient l’ancienne palette : 12 couleurs principales, jaune en premier, Menthe dans « Plus de couleurs ». Les vrais défauts trouvés sont corrigés plus bas. Reste pour le lot 11 : la recoloration propose d’autres teintes que la création, et un texte visiteur de plus de deux lignes reste coupé.
- `start-view:104`, `frame-appearance:88`, `shared-presentation-outline-focus:152` : la vue cadre dans la surface laissée libre par les barres (`freeAreaCenter` la mesure).
- `canvas-shape-proportions:330` : une note qui dépasse de la zone redimensionnée en sort, d’où une révision de plus, annulée d’un geste.
- `canvas-sticky-resize:160` : un post-it posé près d’un autre en reprend la forme.
- Un clic sur l’outil Post-it ou Texte ouvre le panneau sans armer le pointeur ; `n` et `t` l’arment.
- **`Ctrl+Z` pressé trop tôt** (`area-layout` et douze autres fichiers) : la réponse du serveur arrive avant que l’application ne l’ait traitée, et la touche est ignorée. Attendre `undoReady` ou `redoReady`.
- **`read ECONNRESET`** (`private-workshop:123`, une fois) : le serveur ferme une connexion inactive après 6 secondes, réglage par défaut de Node ; une requête du test partie à cet instant échoue. Reproduit hors de l’application, jamais avec `maxRetries`. Un navigateur reprend seul une lecture.
- **Molette puis clic** (`canvas-selection-formatting`) : la vue glisse 72 ms ; un clic l’arrête où elle est, voulu. Attendre que la barre ait retrouvé sa place.
- **Vue de départ** (`touch-navigation:67`) : la page annonce d’abord la vue d’un canevas vide, puis celle du contenu, 30 px plus loin, centré dans la surface libre. Rien ne bouge à l’écran, car les objets ne sont pas encore là.
  `eraser:16` visait aussi avec cette première vue ; il part maintenant d’une vue fixée.
- **Mode dessin** (`touch-navigation:111` et `139`) : la barre d’outils y est masquée ; lire « Crayon » dans « Outils de dessin ».
- **Attentes sans effet** : `object-recovery` attendait la disparition d’une note dans une liste que le lecteur n’avait pas ouverte ; `identity-invitation:122` quittait les réglages du salon avant la lecture de ses membres ; `sticky-tag-manager` cherchait l’étiquette supprimée hors de la liste, donc `Échap` ne fermait pas le volet et `Ctrl+Z` allait dans le champ ; `canvas-sticky-double-click:173` lisait l’alignement alors que le brouillon montrait déjà le même texte.
- **Type d’objet** (`object-conversion:134`) : après une conversion, la barre montre le nouveau type 23 ms plus tard en médiane, mesuré 32 fois. La liste des types reste ouverte dans l’intervalle depuis `e4fc46d5` ; les autres panneaux se referment, car leur cible a changé.
- **Niveau de verrou** (`facilitator-lock-batches`) : « Seuls les animateurs » demandé 19 ms après « Verrouiller » est refusé, avec un message, tant que la page n’a pas traité la réponse. Attendre `undoReady`.

Familles utiles : `#object=` et `reload` n’ouvrent plus `Propriétés`, appeler `showObjectProperties` ; « 2 objets » ne se lit que dans ce volet ; pour une sélection multiple, la palette n’a pas « Propriétés de l’objet » : passer par le menu contextuel, Informations › Propriétés ; commandes de menu par `contextCommand` ; « Ajouter » dans la barre du bas → « Plus d’outils » ou « Icônes » ; un panneau d’outil s’ouvre sans prendre le focus.

### Défauts ouverts de l’application

- Une liaison qui part du bas d’un symbole BPMN traverse son libellé.
- Un libellé BPMN de plus de six lignes est coupé sans signe, comme dans toute forme.
- **Commande demandée pendant un enregistrement : perdue ou refusée** (lot 24). Sur une connexion lente, une personne rapide croit avoir agi. Quand les messages du direct arrivent 250 ms plus tard, la suite Chromium donne 1 197 réussis et 72 échecs (`1182f1c7`). Ce n’est pas surtout `Ctrl+Z`, comme écrit ici d’abord : un essai qui retient « Annuler » et « Rétablir », au clavier et aux boutons, ramène ces 72 échecs à 57 (seuls les 42 fichiers concernés ont été rejoués avec lui). Les autres suivent une autre touche, un clic ou un glisser. Le bouton « Annuler » peut être actif et sans effet tant que le message du direct manque : `facilitator-lock-batches:455` échoue 6 fois sur 6, et passe 6 fois sur 6 avec l’essai. L’essai n’est pas livré ; il est transmis au lot 24. Parcours concernés : `alignment-guides` · `area-content` · `area-layout` · `auto-grid-area` · `auto-grid-next` · `board` · `board-plain-text` · `board-recording` · `board-rich-text-copy` · `board-style-clipboard` · `canvas-clusters-direct` · `canvas-context-menu` (3) · `canvas-image-crop` · `canvas-rich-text-color` · `canvas-rich-text-shape-copy` · `canvas-shape-proportions` · `canvas-sticky-appearance` · `canvas-sticky-multi-resize` · `connector-drop` (4) · `connector-step` · `diagram-frame-move` · `drawio-import` · `facilitator-lock` (6) · `facilitator-lock-batches` (7) · `mind-map` · `mind-map-style-selection` (3) · `note-author-clusters` · `note-color-clusters` · `note-keyword-clusters` · `note-tag-clusters` · `parent-area` · `pictogram-picker` · `shared-presentation` (2) · `sticky-clear` · `sticky-frame-drop` (3) · `sticky-palette` · `sticky-quick-actions` (5) · `table-cells` · `table-rich-cell` (2) · `text-resize` (2) · `workshop-live-timer` · `workshop-lock-families` (3).
- Mineur : un réglage de plusieurs notes est refusé sans message si un autre membre change l’une d’elles entre l’appui et le relâchement du bouton.
- Mineur : dans la barre, un second choix fait dans les quelques millisecondes où le premier, retenu, part enfin passe avant lui ; la première valeur reste. Déduit du code, jamais observé.
- Mineur : « Fusionner les cellules » demandé deux fois pendant une réponse lente bloque les réglages suivants 8 secondes, puis l’annonce.
- Remettre à l’origine une note colorée en entier et par passages écrit l’encre `#29263d` sur le texte : la couleur de l’objet, masquée, reparaîtrait si tout le texte était effacé puis ressaisi. Non vérifié.

### Corrigé dans l’application

Session de clôture, avec un test :

- **Libellé BPMN sous le symbole** : chaque ligne peinte se choisit au clic, et elle seule ; une liaison atteint la forme posée dessous ; le champ de saisie grandit avec le texte ; « Tout afficher », l’aperçu et l’export d’une sélection ne le coupent plus. Vérifié à l’œil à l’écran, en PNG et en SVG.
- **Réglages demandés pendant un enregistrement lent** : ils partent un à un, dans l’ordre. Avant, trois « + » pendant l’attente n’en faisaient qu’un, une police effaçait « Italique », et une couleur choisie après une taille se perdait en silence. Revenir à la valeur encore affichée compte aussi, comme un réglage demandé avant que l’écran ne montre l’écriture en cours : une couleur ou une ligne de menu choisie juste après « Annuler » se perdait sans un mot. Un trait au bas de la barre montre l’attente ; un réglage abandonné, après 8 secondes ou un changement de sélection ou de cellule, est annoncé.
- **Tableau pendant un enregistrement lent** : « Supprimer la ligne », puis un clic dans une autre cellule, supprimait la ligne de cette autre cellule (vérifié sur l’ancienne construction) ; la commande est maintenant abandonnée et annoncée. Deux « Ajouter une ligne » de suite en ajoutent deux. Un fond garde la portée choisie avec lui.
- **Barre stable à la fin d’une saisie** : au premier texte d’un post-it ou d’une zone de texte, « Lien du texte » quittait la barre puis y revenait, ce qui déplaçait les autres boutons de 18 px sous le pointeur ; la barre disparaissait aussi le temps d’une image.
- **Curseur partagé** : la dernière position d’un geste n’était pas envoyée si elle suivait la précédente de moins de 42 ms. Les autres voyaient le curseur s’arrêter avant l’endroit montré (62 px à côté dans un essai), ou ne pas revenir s’il venait d’être masqué. Elle part maintenant à la fin de ce délai ; quitter le tableau, masquer son curseur, voter en privé ou présenter l’annule. Au lancement d’une présentation, un dernier mouvement pouvait laisser le curseur figé chez les autres jusqu’à 55 secondes ; le retrait part une fois la présentation affichée, et même si l’envoi est saturé.
- **Police du champ de saisie** : pour un titre de zone et le libellé d’une ligne, le champ prenait la police du système et le texte peint « Inter, Segoe UI ». Sur un ordinateur où les deux diffèrent, comme un Mac, le texte changeait de police et bougeait de deux pixels au début de la saisie.
- **Taille du texte** : « Réduire » n’agrandit plus une note dense, dont la taille automatique est sous 8 ; depuis 23,7, « Augmenter » passe par 24. Une sélection de tailles différentes l’annonce au lecteur d’écran.
- **Mouvement réduit** : le contenu d’un volet remplacé restait visible quelques images, le temps de s’effacer niveau par niveau ; il disparaît tout de suite. La gomme cachait ainsi mal les autres barres, et un sous-menu recouvrait la liste sur téléphone.
- **Propriétés au doigt** : case « Verrouiller l’objet » carrée dans une ligne de 40 px ; pastilles de couleur rondes à toute largeur.
- **« Plus de couleurs »** tient dans l’écran d’un téléphone.
- **Molette** : elle n’annule plus une pose tant que rien n’a bougé.
- **Panneau « Format du texte »** entier à 360 × 800 ; clavier gardé après le choix d’un résultat de recherche sur écran étroit ; libellé d’une tâche utilisateur entier.

Session précédente, avec un test sauf mention :

- Le libellé d’un événement ou d’une passerelle BPMN s’écrit sous le symbole, exports compris.
- Message du verrou interrompu, aussi depuis la barre.
- Police d’une sélection : annulable même quand la hauteur des textes a changé. Première taille d’un texte : elle attend l’écriture en cours.
- Encre d’origine d’une note colorée en entier et par passages : une seule annulation.
- « Lecture seule » et « Commentaire » visibles près du titre sur téléphone, sans débordement de 320 à 768 px.
- Un message n’empêche plus de toucher la commande qu’il recouvre, comme la fermeture d’un volet (sans test dédié).
- Verrou au doigt : options à 44 px sans recouvrement, menu contenu dans 390 px.
- Étiquettes : le clavier reste dans le panneau quand une ligne disparaît ; « Créer » est annoncé indisponible quand la limite est atteinte.
- Focus rendu au bouton du plan quand la fenêtre change de largeur.

Avant, avec un test sauf mention :

- Visiteurs : forme refusée par le serveur, seconde ligne de texte coupée, panneaux plus larges que le téléphone, erreur recouverte par le panneau.
- Verrous : après une annulation coupée puis reprise, « Rétablir » ne rendait pas la protection. Tests ajoutés aussi pour l’ordre après deux rétablissements, l’objet supprimé entre-temps et le rectangle, seul ou avec une note.
- Panneau Texte : il revenait après la saisie ; titre décentré, aperçu deux fois trop petit.
- Couleurs : bouton du pictogramme en double après une recoloration, appui long qui écrasait le choix d’un autre membre, pastilles de 34 px au doigt portées à 40.
- Toucher : boutons de la barre d’objet et de « Plus d’outils » à 44 px, couleurs supplémentaires du post-it agrandies.
- Le menu contextuel ne couvre plus son bouton sur un écran bas ; la molette annule un dépôt en cours ; l’outil Formes s’allume pendant l’appui sur `C`.

Premières sessions :

- Annuler et Rétablir « Seuls les animateurs » rendent ou reprennent les verrous remplacés, en une étape, pour un objet ou une sélection. Si un verrou a changé entre-temps, rien n’est écrit et un message l’explique. Le serveur ne sait pas tout changer d’un coup : une coupure au milieu laisse une partie des verrous repris, avec un message.
- Couleur personnelle : un enregistrement tardif ne s’applique plus après « Annuler » ou une nouvelle saisie ; le focus revient au bouton « Modifier ».
- Sessions précédentes : brouillon en conflit impossible à abandonner, focus du formulaire de lien, Tab au niveau de liste maximal, vue qui saute à la première pose, ancien tracé au lâcher d’une extrémité, verrou du menu interrompu sans message, avatars et menu de présence, Suppr sur un avatar, visionneuse de diagramme recouverte, premier centrage, « Annuler le croquis », verrou de groupe périmé, sous-menu au clavier, focus des panneaux, barre d’un lecteur.

### Décisions prises en autonomie

À relire par le propriétaire à sa recette.

- **Réglage demandé pendant un enregistrement** : retenu puis appliqué, abandonné et annoncé après 8 secondes ou si la sélection change. Autre option : griser la barre à chaque enregistrement, qui clignoterait. Retour en arrière : `useWhenReady` dans `src/object-bar/ObjectBar.tsx`.
- **Curseur partagé** : la dernière position d’un geste part jusqu’à 42 ms après lui. Autre option : la perdre, comme avant.
- **Téléphone** : un doigt déplace la vue, sans sélection multiple au doigt.
- La barre colore tout un texte, passages colorés compris ; Propriétés garde les passages.
- **Encres du post-it** : cinq encres directes ; « Plus de couleurs », dans « Format du texte », donne la couleur libre, « Mes couleurs » et l’encre d’origine. Sur un objet déjà coloré, l’origine s’écrit `#29263d`, car le serveur ne sait pas effacer ce champ.
- **`Ctrl+Maj+L`** sur un lot mixte verrouille tout, annulable. « Seuls les animateurs » s’applique sans aperçu, annulable.
- **« Ajouter » une couleur personnelle** l’enregistre et l’applique ; avant, « Mémoriser » n’appliquait rien.
- À 360 et 390 px, le panneau s’ouvre du côté opposé à la note.
- Au toucher, plus de commande pour copier le style d’un passage ni enchaîner le post-it suivant ; le croquis au clavier n’est plus accessible en usage courant.
- Une personne en lecture ne voit plus les outils de création, au lieu de les voir désactivés. Même règle pour l’outil Post-it quand seule la clé d’envoi a expiré, et pour Gras, Italique et Couleur sur des nœuds de carte à texte riche.
- **Clavier après un choix** : une couleur choisie au doigt rend le clavier au tableau ; `Échap` dans la palette de texte le rend au bouton « Texte (T) ».
- **Tailles différentes** : la barre montre « – » au lieu de « Mixte ».
- **Commande demandée pendant un enregistrement** : la retenir plutôt que l’ignorer, au lot 24. Autre option : griser les commandes à chaque enregistrement, qui clignoteraient.
- **« Annuler » après un changement de police** laisse le texte à la hauteur de ses lignes (69 au lieu de 110 dans le test).
- **Serveur plus ancien** : « Format du texte » reste proposé ; la barre envoie une opération par nœud, donc l’une peut passer et l’autre être refusée.
- Le mode dessin propose Crayon, Surligneur et Gomme ; Mural a aussi un marqueur.

### Contrôles

- Sur `7b23d29d`, en CI : suite produit de 2 007 tests, 1 949 réussis, 0 échec, 58 ignorés ; qualité, construction, sécurité, paquet et conteneur verts.
- Relectures indépendantes des commits du lot, puis de la file de commandes de la barre : constats corrigés avec un parcours, deux points mineurs gardés dans les défauts ouverts.
- Reste admis : si un pair retire puis repose un verrou entre-temps, Annuler ne le détecte pas quand l’état final est le même.
