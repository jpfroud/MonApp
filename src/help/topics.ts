export type HelpIcon = 'boards' | 'screen' | 'move' | 'note' | 'text' | 'shapes' | 'arrows' | 'pen' | 'image' | 'icons' | 'area' | 'tables' | 'tree' | 'cards' | 'tag' | 'select' | 'style' | 'lock'
  | 'import' | 'share' | 'people' | 'comment' | 'react' | 'clock' | 'vote' | 'mask' | 'quiz' | 'workshop' | 'present' | 'laser' | 'search' | 'history' | 'export' | 'view' | 'keyboard' | 'access' | 'phone' | 'library';
export type HelpPart = { title: string; lines: readonly string[]; /** Étapes ou repères à lire dans l’ordre. */ numbered?: boolean };
export type HelpTopic = {
  /** Fin de l’adresse de la rubrique : ne pas la changer, des liens y mènent. */
  id: string;
  title: string;
  icon: HelpIcon;
  summary: string;
  parts: readonly HelpPart[];
  /** Qui peut le faire, quand ce n’est pas tout le monde. */
  who?: string;
  /** Autres mots qu’on tape pour la trouver. */
  also?: string;
  see?: readonly string[];
};

/**
 * Textes de l’aide. « Nom » cite un bouton, un menu ou un réglage tel qu’il s’affiche : un test échoue s’il n’existe plus dans
 * l’application. Les touches s’écrivent entre accents graves ; `Mod` devient Ctrl ou ⌘.
 */
export const helpSections: readonly { title: string; topics: readonly HelpTopic[] }[] = [
  { title: 'Débuter', topics: [
    {
      id: 'tableaux', title: 'Créer et retrouver ses tableaux', icon: 'boards', also: 'accueil salon favoris dossier archiver supprimer dupliquer renommer quitter partir organisation espaces couverture description compte déconnexion session',
      summary: 'Tous vos tableaux se trouvent sur la page d’accueil, avec ceux que l’on partage avec vous.',
      parts: [
        { title: 'Créer', lines: [
          '« Nouveau tableau » demande un nom et un emplacement, puis ouvre le tableau.',
          'La flèche à côté propose « Nouveau salon » et « Importer ». Un premier salon demande de créer d’abord une organisation.',
        ] },
        { title: 'Retrouver', lines: [
          'La recherche du haut propose les tableaux et les salons pendant que vous écrivez. `Entrée` cherche aussi dans les textes et les commentaires.',
          '« Récents » montre les tableaux ouverts depuis ce navigateur. L’étoile d’un tableau le garde dans « Favoris ».',
        ] },
        { title: 'Ranger', lines: [
          'Un salon réunit les tableaux d’une équipe et leurs accès. « Accès et réglages », en haut du salon, y ajoute les membres de l’organisation.',
          'Le menu … d’un tableau sert à le renommer, le dupliquer, gérer ses accès ou l’archiver. Un tableau d’organisation peut aussi changer de salon.',
          '`Mod` + clic sélectionne plusieurs tableaux, `Maj` + clic prend tout l’intervalle. Vous pouvez alors les mettre en favoris ou télécharger leurs sauvegardes. `Échap` quitte la sélection.',
          'Sur le tableau, « Options du tableau » donne « Informations » : qui, quand et où. « Informations du tableau », au même endroit, permet de le décrire. « Couverture du tableau », dans les « Réglages du tableau », rubrique « Affichage », choisit son image.',
        ] },
        { title: 'Plusieurs espaces de travail', lines: [
          'Le nom de l’espace, à gauche, ouvre un menu pour en changer. « Voir mes espaces » les liste tous, avec votre rôle, et de quoi les ouvrir, les gérer ou les quitter.',
          'Si des espaces sont ouverts aux autres comptes, « Espaces à rejoindre » les montre au même endroit : entrez, ou demandez à entrer. Pour ouvrir le vôtre, allez dans « Administration », « Membres », « Rejoindre l’espace ».',
        ] },
        { title: 'Archiver ou quitter', lines: [
          'Un tableau archivé disparaît pour tout le monde et attend 90 jours dans « Tableaux archivés ». Une fois restauré, il redevient privé.',
          '« Quitter le tableau », dans le menu …, vous retire d’un tableau que l’on partage avec vous. Vos objets y restent. Pour y revenir, il faudra qu’on vous rende l’accès.',
          'Un accès reçu par un salon ou un groupe ne se quitte pas ainsi : Canevif vous dit alors à qui demander de le retirer.',
        ] },
        { title: 'Votre compte', lines: [
          '« Mon compte », en haut à droite, contient « Réglages du compte » : votre nom, votre mot de passe, la souris ou le pavé tactile, les notifications et vos espaces, une page pour chacun. « Gérer mes sessions » ferme celles que vous avez laissées ouvertes ailleurs. Sur un tableau, « Mon profil » change votre nom sans le quitter. La page d’une personne montre vos tableaux en commun : cliquez sur l’avatar d’une tuile, puis sur « Voir ses tableaux ». « Se déconnecter » est au même endroit.',
        ] },
      ],
      who: 'Renommer, dupliquer, déplacer, archiver et choisir la couverture reviennent au propriétaire du tableau. L’accès à un salon revient au propriétaire de l’organisation.',
      see: ['partage', 'importer'],
    },
    {
      id: 'ecran', title: 'Se repérer sur un tableau', icon: 'screen', also: 'interface menu barre bouton où débuter premiers pas tutoriel guide absent manque grisé impossible modifier lecture seule',
      summary: 'Cinq groupes de commandes entourent le tableau. Sur un téléphone, les outils passent en bas.',
      parts: [
        { title: 'Autour du tableau', numbered: true, lines: [
          'Le tableau : son nom, « Options du tableau », « Annuler », « Rétablir » et « Actions ».',
          'L’équipe : « Plan de présentation », « Présenter », « Commentaires », « Personnes », « Partager », « Aide » et « Mon compte ». « Animer » s’y ajoute pour les personnes qui animent.',
          'Les outils : sélectionner, déplacer la vue, puis tout ce qui s’ajoute.',
          'Les présents : « Réagir », qui est là, et inviter quelqu’un.',
          'La vue : « Tout afficher », « Vue d’ensemble », le zoom et « Mode concentration ».',
        ] },
        { title: 'Sur un objet', lines: [
          'Un objet sélectionné montre une barre au-dessus de lui : couleur, texte, verrou et ce qui lui est propre.',
          'Un clic droit donne le reste : copier, organiser, télécharger, supprimer. Dans le vide, il ajoute du contenu, importe un fichier, annule le dernier geste ou verrouille des objets.',
        ] },
        { title: 'Une commande introuvable', lines: [
          '`Mod` + `/` ouvre « Actions » : tapez ce que vous voulez faire, par exemple ajouter 10 post-it, ranger en ligne ou minuteur 5 minutes, puis `Entrée`. De 1 à 100 objets à la fois.',
          '« Lecture seule » ou « Commentaire », à côté du nom du tableau, veut dire que vous ne pouvez pas le modifier : les outils d’ajout et « Annuler » sont absents. « Partager » permet de demander un autre rôle.',
          'Pendant un atelier, les personnes qui animent peuvent aussi retirer des outils aux autres.',
        ] },
        { title: 'Les premiers gestes', lines: [
          '« Guide de démarrage », dans « Aide », les montre un par un sur votre tableau, si vous pouvez le modifier.',
        ] },
        { title: 'Plus de place', lines: [
          '« Mode concentration », ou `Maj` + `F`, ne laisse que les outils les plus courants ; les autres passent dans « Plus d’outils ». `Échap` ramène le reste.',
        ] },
      ],
      see: ['vue', 'clavier', 'telephone'],
    },
    {
      id: 'vue', title: 'Se déplacer et zoomer', icon: 'move', also: 'bouger naviguer perdu molette pavé tactile agrandir réduire minimap carte main loupe 100 %',
      summary: 'Un tableau dépasse souvent l’écran. Voici comment en faire le tour sans se perdre.',
      parts: [
        { title: 'Se déplacer', lines: [
          'Maintenez `Espace` et glissez. Le bouton droit et celui du milieu font la même chose.',
          '« Déplacer la vue », ou `H` : chaque glisser déplace alors la vue. Un second clic, ou `V`, revient à la flèche.',
          'Sur un pavé tactile, glissez avec deux doigts. Sur un téléphone, un seul suffit.',
          'Sans rien de sélectionné, les flèches du clavier déplacent aussi la vue.',
        ] },
        { title: 'Zoomer', lines: [
          'La molette zoome sous le pointeur. Sur un pavé tactile, pincez, ou faites `Mod` + défilement. Au clavier, `+` et `−`.',
          'Maintenez `Z` et entourez ce que vous voulez voir de près.',
          '« Tout afficher », ou `0`, montre tout le contenu, et `Alt` + `2` la sélection. Un clic sur le pourcentage propose des niveaux de zoom. Quand la vue ne montre plus aucun objet, « Cadrer le contenu » y ramène.',
          'Maintenez `X` et survolez un objet : il s’agrandit sur place comme sous une loupe, sans changer la vue.',
        ] },
        { title: 'La mini-carte', lines: [
          '« Vue d’ensemble » ouvre une carte du tableau, avec la couleur de chaque objet.',
          'La partie claire est ce que vous voyez : glissez-la, ou cliquez ailleurs sur la carte pour y aller.',
          'Sur un téléphone, ouvrez-la par « Plus de commandes », « Aide », « Trouver une action », puis « Afficher la vue d’ensemble ».',
        ] },
      ],
      see: ['affichage', 'personnes'],
    },
  ] },
  { title: 'Ajouter', topics: [
    {
      id: 'post-it', title: 'Post-it', icon: 'note', also: 'postit note idée papier sticky série couleur carré rond',
      summary: 'Une idée par papier : écrivez, choisissez une couleur, puis rapprochez ce qui va ensemble.',
      parts: [
        { title: 'En poser un', lines: [
          'Double-cliquez dans le vide et écrivez.',
          'Ou ouvrez « Post-it », ou `N`, puis cliquez une couleur. Glissez-la pour choisir l’endroit.',
          'Le volet propose trois formats : « Carré », « Rectangle » et « Rond ».',
          'Le bouton « Post-it » se glisse aussi vers le tableau : il pose le dernier format choisi.',
        ] },
        { title: 'En écrire plusieurs', lines: [
          'Dans un post-it écrit, `Tab` ouvre le suivant à côté. Dans une liste, il change le niveau.',
          '« Post-it en série », dans « Plus d’outils », crée un post-it par ligne, ou par cellule copiée d’un tableur.',
          'Vous pouvez aussi coller ces lignes sur le tableau : « Options de collage » propose des post-it, un tableau ou des paragraphes.',
        ] },
        { title: 'Le modifier', lines: [
          'Sélectionnez-le et tapez : le texte s’ajoute à la fin. Un clic de plus dans le texte y place le curseur, un double-clic prend un mot.',
          'La taille du texte s’adapte au papier tant que vous ne la réglez pas. Si le texte choisi plus grand déborde, il s’estompe en bas et « Taille automatique » le remet entier.',
          '« Passer au croquis », au clic droit, permet de dessiner sur le papier. Le croquis remplace le texte ; « Revenir au texte » fait l’inverse.',
          '« Vider le contenu », au clic droit, efface aussi la taille et le style choisis. La couleur du papier reste.',
        ] },
      ],
      see: ['style', 'etiquettes', 'reactions'],
    },
    {
      id: 'texte', title: 'Texte', icon: 'text', also: 'titre paragraphe écrire police gras italique surligner surlignage fluo liste puces lien',
      summary: 'Un titre pour structurer, un paragraphe pour en dire plus.',
      parts: [
        { title: 'En ajouter', lines: [
          'Ouvrez « Texte », ou `T`, puis cliquez « Titre » ou « Paragraphe », ou glissez-le à l’endroit voulu.',
          'Double-cliquez un texte pour l’écrire. `Échap` termine.',
        ] },
        { title: 'Mettre en forme', lines: [
          '`Mod` + `B`, `I` ou `U` met en gras, en italique ou souligne les mots choisis.',
          '`Mod` + `Maj` + `H` les surligne, ou enlève leur surlignage. « Format du texte » propose cinq couleurs.',
          'Un tiret, ou `1.`, suivi d’un espace commence une liste. `Tab` et `Maj` + `Tab` changent de niveau.',
          'Dans la barre de l’objet, « Format du texte » donne la police, le style et les listes. L’alignement, le lien et la taille sont à côté.',
        ] },
      ],
      see: ['style', 'contenus'],
    },
    {
      id: 'formes', title: 'Formes', icon: 'shapes', also: 'rectangle cercle ellipse carré losange triangle organigramme bpmn processus schéma diagramme tourner rotation pivoter',
      summary: 'Des formes simples, et celles d’un organigramme ou d’un processus de travail.',
      parts: [
        { title: 'En ajouter', lines: [
          'Ouvrez « Formes et connecteurs » : un clic pose la forme au centre, un glisser choisit l’endroit.',
          '« Rechercher une forme » la trouve par son nom. Les familles « Organigramme », « Bulles, flèches et bannières », « Processus BPMN » et « Infrastructure » se déplient.',
          '`R` ou `O`, puis un glisser dans le vide, trace un rectangle ou une ellipse à la bonne taille.',
        ] },
        { title: 'La modifier', lines: [
          'Tirez un coin pour changer sa taille. Pour tourner une forme, une image, un croquis ou un groupe à la souris, placez le pointeur juste au-dehors d’un coin : il devient une flèche courbe. Maj arrête l’objet tous les 15 degrés.',
          'Sélectionnez-la et tapez pour écrire dedans.',
          '« Changer de type » la remplace par une autre forme, un paragraphe ou un post-it, sans perdre le texte ; plusieurs objets choisis changent ensemble. Un post-it qui devient une forme perd ses étiquettes, que l’annulation rend, et ses réactions, après confirmation.',
        ] },
      ],
      see: ['fleches', 'carte-mentale'],
    },
    {
      id: 'fleches', title: 'Flèches et liens', icon: 'arrows', also: 'connecteur relier trait ligne schéma',
      summary: 'Un connecteur tient deux objets : quand l’un bouge, le trait suit.',
      parts: [
        { title: 'Relier deux objets', lines: [
          'Sélectionnez un objet, puis tirez un des quatre points qui l’entourent jusqu’à un autre objet.',
          'Lâché dans le vide, le trait propose de créer l’objet qui manque.',
          'Maintenez `C` et glissez d’un objet à l’autre pour en relier plusieurs à la suite.',
          'Sur un tableau, lâchez le trait dans une cellule : il la suit quand les lignes et les colonnes changent. Sur un point du bord, il tient le tableau entier.',
          'Une zone, un objet verrouillé ou une idée de carte mentale n’ont pas ces points. Ailleurs, vérifiez « Points de connexion », en bas de « Formes et connecteurs ».',
        ] },
        { title: 'Tracer librement', lines: [
          '« Ligne », « Flèche droite », « Connecteur coudé » et « Connecteur courbe » se tracent d’un glisser, avec ou sans objet au bout.',
        ] },
        { title: 'Le régler', lines: [
          'La barre du trait change « Trajet », ses deux bouts, « Style du trait » et l’épaisseur.',
          'Double-cliquez le trait pour écrire dessus.',
          'Un trait coudé se façonne à la main : tirez l’un de ses segments, ou poussez-le avec les flèches du clavier. Tiré au-delà de l’objet, le trait change de côté.',
          'Tirez un bout pour l’attacher ailleurs, même entre deux points du bord. « Tracé automatique » rend au trait son premier dessin.',
        ] },
      ],
      see: ['formes', 'carte-mentale'],
    },
    {
      id: 'dessin', title: 'Dessin à main levée', icon: 'pen', also: 'crayon stylo surligneur gomme effacer tracé croquis',
      summary: 'Crayon, marqueur, surligneur et gomme, dans une barre qui remplace les autres le temps du dessin.',
      parts: [
        { title: 'Dessiner', lines: [
          '« Dessiner », ou `D`, ouvre la barre du dessin. « Terminer le dessin » ou `Échap` la referme.',
          'Choisissez « Crayon », « Marqueur » ou « Surligneur », puis la couleur et l’épaisseur. Votre dernière pointe revient à la prochaine ouverture.',
          'Les traits tracés avant de terminer forment un seul croquis : il se déplace, s’agrandit et se copie d’un bloc. « Dissocier », au clic droit, rend les traits.',
          'Avec le crayon, « Réglages du dessin » propose « Convertir les tracés réguliers en formes » : un rond ou un carré dessiné à la main devient net.',
        ] },
        { title: 'Corriger', lines: [
          'La gomme efface ce qu’elle touche. « Réglages de la gomme » propose trois épaisseurs, ou « Trait entier ».',
          'Un tracé se sélectionne, se déplace, se colore et se supprime comme un autre objet.',
        ] },
      ],
      see: ['formes', 'style'],
    },
    {
      id: 'images', title: 'Images, vidéos et fichiers', icon: 'image', also: 'photo pdf vidéo pièce jointe glisser déposer rogner recadrer emoji émoji smiley gif texte de remplacement',
      summary: 'Illustrez le tableau, ou gardez-y les documents dont l’équipe a besoin.',
      parts: [
        { title: 'Ajouter une image', lines: [
          'Glissez-la depuis votre ordinateur sur le tableau, ou collez-la avec `Mod` + `V`.',
          'Ou ouvrez « Images », puis « Importer une image ». « Déjà sur ce tableau » reprend une image déjà posée.',
          'L’onglet « Émojis » les propose tous, avec une teinte de peau au choix. Cherchez-les par leur nom, en français ou en anglais. Un émoji posé reste net quand vous l’agrandissez. Dessins : Twemoji, licence CC BY 4.0.',
          'Une image pèse 12 Mo au plus. Jusqu’à six images ajoutées ensemble se posent côte à côte.',
          'Un dessin SVG devient une image nette, même de près. Un GIF bouge ; le bouton en haut à gauche de l’image l’arrête, pour vous seul. Trop lourd, il devient fixe.',
        ] },
        { title: 'Ajouter un fichier', lines: [
          'Glissez un ou plusieurs fichiers depuis l’ordinateur, collez-les, ou choisissez « Fichier de l’ordinateur » dans « Importer ». Chacun devient une tuile, à l’endroit choisi.',
          'Types acceptés : PDF, Word, Excel, PowerPoint, OpenDocument, TXT, CSV, Markdown, ZIP, MP3, WAV, M4A, MP4 et WebM. 8 Mo au plus par fichier, 50 fichiers et 40 Mo par tableau.',
          'Double-cliquez sur la tuile pour lire un PDF ou écouter un son. Un autre fichier se télécharge.',
          '« Extraire les pages », dans la barre d’un PDF, pose à sa droite toutes les pages ou celles que vous choisissez, 30 au plus. `Mod` + `Z` les retire toutes.',
          'Un document avec macros est refusé, comme les anciens formats DOC, XLS et PPT. Canevif ne recherche pas les virus.',
          'Supprimer une tuile garde le fichier. « Fichiers du tableau », dans « Importer », montre la liste complète et permet de le retirer.',
          'Pour changer un fichier Word ou Excel en objets modifiables, passez par sa ligne dans « Importer ».',
        ] },
        { title: 'Régler une image', lines: [
          'Dans sa barre, « Recadrer l’image » ne garde que la partie utile : tirez les poignées, `Maj` garde les proportions. `Entrée` ou un clic à côté valide, `Échap` annule. Une image animée ne se recadre pas.',
          'Double-cliquez-la pour la voir en grand.',
          '« Ajouter une légende », au même endroit, contient aussi sa « Description », que les lecteurs d’écran liront.',
          'Au clic droit, « Ajouter du contenu » puis « Remplacer l’image » en choisit une autre : elle garde sa place et sa taille.',
        ] },
      ],
      see: ['icones', 'importer', 'accessibilite'],
    },
    {
      id: 'icones', title: 'Icônes', icon: 'icons', also: 'pictogramme symbole dessin logo',
      summary: 'Des pictogrammes à la couleur de votre choix, pour repérer une idée d’un coup d’œil.',
      parts: [{ title: 'En ajouter', lines: [
        'Ouvrez « Icônes » et écrivez un mot dans « Rechercher un pictogramme » : idée, équipe, risque… `Entrée` pose la première icône trouvée.',
        'Sans rien écrire, vous voyez les « Courantes », puis toutes les autres, rangées par catégorie.',
        'Cliquez une icône pour la poser au centre, ou glissez-la à l’endroit voulu.',
      ] }, { title: 'Sa couleur', lines: [
        '« Couleur du pictogramme », en haut du volet, vaut pour les prochaines. Celle d’une icône déjà posée se change dans sa barre.',
      ] }],
      see: ['images'],
    },
    {
      id: 'zones', title: 'Zones', icon: 'area', also: 'cadre section regrouper entourer colonne partie page diapositive grille planificateur kanban état avancement suivi',
      summary: 'Une zone délimite une partie du tableau. Ce qu’elle contient se déplace avec elle.',
      parts: [
        { title: 'En créer une', lines: [
          'Dans « Tableaux et zones », prenez « Zone ». Pour des post-it rangés tout seuls, choisissez ensuite « Disposition de la zone » dans sa barre, puis la grille.',
          'Ou appuyez sur `F` et entourez les objets à réunir.',
          'Ou sélectionnez des objets : au clic droit, « Ajouter à » puis « Zone » les entoure.',
          'Une zone posée ou tracée attend aussitôt son titre ; `Entrée` le termine. Un double-clic dessus permet de le changer.',
          'Pour en refaire une pareille, mais vide : au clic droit, « Dupliquer la zone sans son contenu ». Ou maintenez `Alt` + `Maj` et glissez-la.',
        ] },
        { title: 'La remplir', lines: [
          'Glissez un objet dedans : il en fait partie. Sortez-le pour l’en détacher.',
          'Une carte mentale y entre tout entière, et la suit. Si un nœud dépasse, elle reste dehors.',
          '« Disposition de la zone », dans sa barre, passe d’une disposition libre à une grille, et inversement. Les post-it se rangent, les autres objets restent dessous.',
          'Une forme, une carte mentale ou une autre zone lâchées dans une grille se posent sous les post-it, et la grille s’agrandit.',
          'Dans une grille, la copie d’un post-it se range après l’original, et les autres se resserrent quand vous en supprimez un.',
          'Quand vous supprimez une zone, libre ou en grille, vous choisissez de garder son contenu ou non.',
        ] },
        { title: 'Suivre un travail avec un planificateur', lines: [
          'Dans « Tableaux et zones », « Planificateur » pose trois colonnes : à faire, en cours et fait. Double-cliquez dans une colonne pour y ajouter un post-it.',
          'Glissez un post-it d’une colonne à l’autre : son étiquette prend le nom de la nouvelle. Renommez une colonne d’un double-clic sur son titre, et les étiquettes suivent.',
          'Choisissez le planificateur ou une colonne : « Ajouter une colonne » est dans la barre. Glissez une colonne par son titre pour changer l’ordre.',
          'Si vous supprimez une colonne en gardant son contenu, ses post-it se posent sous le planificateur.',
        ] },
        { title: 'S’en servir', lines: [
          'Chaque zone devient une page des exports et, sans plan, une étape de la présentation, sauf si elle est placée dans une autre.',
          'Elle peut aussi former une étape du plan : au clic droit, « Ajouter à », puis « Plan de présentation ».',
        ] },
      ],
      see: ['presentation', 'exporter'],
    },
    {
      id: 'lignes-colonnes', title: 'Tableau en lignes et colonnes', icon: 'tables', also: 'cellule grille excel csv tableur fusionner figer masquer en-tête lien',
      summary: 'Des lignes, des colonnes et des cellules où l’on écrit.',
      parts: [
        { title: 'En créer un', lines: [
          'Dans « Tableaux et zones », cliquez « Tableau » ou glissez-le à l’endroit voulu.',
          'Copiez des cellules dans un tableur et collez-les ici : « Coller en tableau », dans « Options de collage », garde leur disposition.',
          '« Classeur Excel » et « Fichier CSV », dans « Importer », en font un à partir d’un fichier : 100 lignes et 26 colonnes au plus.',
        ] },
        { title: 'Le remplir', lines: [
          'La première cellule attend déjà votre texte. `Tab` et les flèches passent à une autre.',
          'Cliquez le bord du tableau pour le sélectionner en entier.',
        ] },
        { title: 'Le transformer', lines: [
          '« Lignes et colonnes », dans sa barre, en ajoute. Pour en retirer une, cliquez d’abord une de ses cellules.',
          '`Maj` + clic étend le choix à plusieurs cellules : « Fusionner les cellules » les réunit, et le fond peut ne changer que pour elles.',
          'Au clic droit dans une cellule, « Figer la première ligne » garde l’en-tête au bord de la vue. « Masquer la ligne » la retire sans rien effacer : « Afficher la ligne masquée » la rend.',
          'Une adresse web écrite dans une cellule devient un lien : cliquez dessus pour l’ouvrir.',
          'Lâchez un post-it, une image ou une forme sur une cellule : elle grandit autour, et l’objet suit ensuite le tableau, sa ligne et sa colonne. `Alt` + double-clic y ajoute un post-it. Pour l’en sortir, faites-le glisser dehors.',
        ] },
      ],
      see: ['importer', 'contenus'],
    },
    {
      id: 'carte-mentale', title: 'Carte mentale', icon: 'tree', also: 'mindmap branche arbre idée centrale nœud',
      summary: 'Une idée au centre, et des branches qui en partent.',
      parts: [
        { title: 'La faire pousser', lines: [
          'Cliquez « Carte mentale » et écrivez l’idée centrale.',
          '`Tab` ajoute une sous-idée et `Entrée` une idée au même niveau, pendant que vous écrivez ou sur l’idée choisie. Sur l’idée centrale, `Entrée` ajoute une sous-idée. `Maj` + `Entrée` va à la ligne.',
          'À la souris, survolez une idée : un « + » de chaque côté ajoute une sous-idée, et le petit « + » dessous une idée au même niveau.',
          'Sur une idée choisie, les flèches mènent à l’idée voisine.',
        ] },
        { title: 'La réorganiser', lines: [
          'Déplacez une idée où vous voulez : ses sous-idées la suivent. `Maj` + une flèche la déplace au clavier.',
          'Sur l’idée centrale, « Disposition horizontale » et « Disposition verticale » rangent toute la carte.',
          'Le « − » sous une idée replie sa branche, pour vous seul et jusqu’à votre prochaine visite. Cliquez le nombre pour la rouvrir.',
          'Supprimer une idée supprime aussi ses sous-idées. Une seule annulation les rend.',
        ] },
      ],
      see: ['formes', 'fleches'],
    },
    {
      id: 'contenus', title: 'Cartes, documents, code et graphiques', icon: 'cards', also: 'tâche kanban échéance responsable calendrier chronologie histogramme courbe secteur maquette copie liée',
      summary: 'Des contenus plus riches, rangés dans « Plus d’outils ».',
      parts: [
        { title: 'Ce que vous pouvez poser', lines: [
          '« Carte » : une tâche, avec un responsable, un état, une priorité et une échéance.',
          '« Document » : un texte long et mis en page, qui s’ouvre en grand.',
          '« Bloc de code » : un extrait de programme, à copier d’un clic.',
          '« Graphique » : des barres, une courbe ou des secteurs, à partir de quelques nombres.',
          '« Composants de maquette » : de quoi dessiner l’écran d’une application.',
          '« Copie liée » : un objet d’un autre tableau, tenu à jour. Seules les personnes qui ont accès à l’original la voient.',
        ] },
        { title: 'Voir les cartes autrement', lines: [
          'Dans les « Réglages du tableau », rubrique « Vues et présentation » : « Vue Kanban » les range par état, « Chronologie du tableau » par date et « Table des cartes » en liste.',
        ] },
      ],
      see: ['lignes-colonnes', 'texte'],
    },
    {
      id: 'etiquettes', title: 'Étiquettes', icon: 'tag', also: 'tag mot-clé classer trier filtrer',
      summary: 'Un mot-clé en couleur, à coller sur les post-it pour les classer.',
      parts: [{ title: 'S’en servir', lines: [
        'Sélectionnez un ou plusieurs post-it, puis cliquez l’étiquette dans leur barre.',
        '« Nouvelle étiquette » en crée une, avec une couleur et, au choix, une icône. Celles du tableau sont proposées en dessous.',
        'Le menu ⋮ d’une étiquette la modifie ou la supprime, sur tout le tableau.',
        'La recherche du tableau retrouve les post-it d’une étiquette.',
      ] }],
      see: ['recherche', 'post-it'],
    },
    {
      id: 'bibliotheque', title: 'Bibliothèque de contenu', icon: 'library', also: 'modèle réutiliser garder conserver bloc composant recopier autre',
      summary: 'Gardez ce que vous refaites souvent, et reposez-le sur n’importe quel tableau.',
      parts: [
        { title: 'Garder un contenu', lines: [
          'Sélectionnez un ou plusieurs objets. Au clic droit, choisissez « Ajouter à », puis « Bibliothèque de contenu ».',
          'Donnez-lui un nom facile à retrouver.',
          'Les vidéos, les copies liées, les commentaires et les votes restent sur leur tableau.',
        ] },
        { title: 'Le reposer', lines: [
          'Ouvrez « Bibliothèque de contenu » dans les outils. Un clic pose le contenu au centre de l’écran, un glisser à l’endroit choisi.',
          'Le menu ⋮ d’un contenu sert à le renommer ou à le retirer de la bibliothèque. Les copies déjà posées ne changent pas.',
        ] },
      ],
      who: 'Votre bibliothèque est personnelle. Elle vous suit d’un tableau à l’autre, et personne d’autre ne la voit.',
      see: ['modeles', 'selection', 'zones'],
    },
    {
      id: 'modeles', title: 'Modèles', icon: 'boards', also: 'template gabarit exemple partir départ publier réutiliser trame canevas type',
      summary: 'Partez d’un tableau déjà prêt, et publiez les vôtres.',
      parts: [
        { title: 'Partir d’un modèle', lines: [
          'À l’accueil, ouvrez « Modèles », ou « Partir d’un modèle » dans la fenêtre « Nouveau tableau » : le modèle devient un nouveau tableau.',
          'Sur un tableau, ouvrez « Modèles » : premier outil de la barre, ou « Plus d’outils » sur un téléphone. Le modèle choisi se pose au centre de la vue. « Annuler » le retire en une fois.',
          'L’étoile d’un modèle le garde en tête, dans « Favoris ».',
        ] },
        { title: 'Publier le vôtre', lines: [
          'Dans le menu du tableau, choisissez « Publier comme modèle », puis un nom, une catégorie, et qui le verra : vous, ou les membres de votre espace.',
          'Commentaires, votes, réactions, noms des participants, contenu masqué ou privé, vidéos et copies liées restent sur le tableau.',
          'Vérifiez vos textes et vos images avant de publier : un nom écrit sur le tableau est repris.',
          'Le menu ⋮ d’un modèle sert à le modifier ou à le retirer. Les tableaux déjà créés avec lui ne changent pas.',
        ] },
      ],
      who: 'Chacun publie pour soi les tableaux qu’il peut copier. Pour l’espace, il faut en être membre, et modifier ce tableau de l’espace ou posséder ce tableau personnel. Un invité ne publie pas. Un modèle de l’espace se retire par son auteur ou un administrateur.',
      see: ['bibliotheque', 'tableaux'],
    },
    {
      id: 'importer', title: 'Importer', icon: 'import', also: 'fichier excel csv word pdf mermaid draw.io json powerpoint mural migration',
      summary: 'Apportez ce qui existe déjà au lieu de le recopier.',
      parts: [
        { title: 'Dans un tableau', lines: [
          '« Importer », dans les outils, accepte une image, un PDF, une vidéo, un classeur Excel, un fichier CSV et un document Word.',
          '« Diagramme Mermaid », « Page Draw.io » et « Organigramme CSV » reprennent un schéma fait ailleurs : il devient des formes et des liens que vous pouvez modifier.',
          'Une image se glisse aussi directement sur le tableau.',
        ] },
        { title: 'Un tableau entier', lines: [
          'Sur l’accueil, la flèche à côté de « Nouveau tableau », puis « Importer », en crée un depuis un fichier Canevif, PowerPoint, Visio, Draw.io, PDF ou Mermaid.',
        ] },
        { title: 'Venir de Mural', lines: [
          'Au même endroit, « Depuis Mural » reprend vos tableaux à partir du dossier produit par l’outil d’extraction. Demandez ce dossier à la personne qui administre votre espace.',
          'Post-it, textes, formes, liaisons, zones, images et étiquettes restent modifiables. Commentaires et résultats de vote deviennent des post-it, dans une zone à droite du tableau.',
          'Les dessins à main levée et les grilles ne sont pas repris ; une icône ou un fichier laisse un cadre à son nom. « Télécharger le compte rendu détaillé » dit ce qui a été simplifié ou perdu, et à quel endroit.',
          'Le propriétaire d’un espace reprend tous les tableaux d’un coup : dans « Administration », ouvrez « Venir de Mural ».',
        ] },
      ],
      see: ['images', 'lignes-colonnes', 'exporter'],
    },
  ] },
  { title: 'Organiser', topics: [
    {
      id: 'selection', title: 'Sélectionner, aligner et grouper', icon: 'select', also: 'choisir objet plusieurs ranger distribuer espacer grille guide copier couper coller dupliquer supprimer effacer devant derrière ordre regrouper adresse url',
      summary: 'Prenez plusieurs objets d’un coup, puis rangez-les d’un clic.',
      parts: [
        { title: 'Sélectionner', lines: [
          'Glissez dans le vide : tout ce que le rectangle touche est sélectionné. Une zone n’est prise que si elle y tient en entier.',
          'Dans une zone, gardez `Maj` enfoncée, sinon la zone se déplace.',
          '`Mod` ou `Maj` + clic ajoute ou retire un objet. `Mod` + `A` prend tout, sauf ce qui est verrouillé.',
          'Quand la sélection mélange les types, « Filtrer par type » n’en garde qu’un.',
        ] },
        { title: 'Ranger', lines: [
          '« Aligner la sélection » met les objets sur une même ligne ou les espace également.',
          '« Ranger la sélection » en fait une rangée, une colonne ou une grille. Pour des post-it, elle les regroupe aussi par couleur, par étiquette, par auteur ou par mots-clés.',
          'Pour voir des traits quand un objet s’aligne avec ses voisins, activez « Aligner sur les autres objets » dans « Apparence du tableau ».',
          '`Mod` + `G` les groupe : ils se sélectionnent et se déplacent ensemble. `Mod` + `Maj` + `G` les sépare.',
          'Au clic droit, « Organiser » contient « Mettre au premier plan » et « Mettre à l’arrière-plan ».',
        ] },
        { title: 'Copier', lines: [
          'Pour copier et coller : `Mod` + `C`, puis `Mod` + `V`, même sur un autre tableau. `Mod` + `X` coupe, `Mod` + `D` duplique à côté.',
          'Un texte de Word, de Google Docs ou écrit en Markdown garde sa mise en forme, avec ses titres, ses listes et ses liens. « Coller comme image », au clic droit, prend l’image copiée avec lui.',
          'Maintenez `Alt` et glissez un objet, un groupe ou une zone pour en tirer une copie.',
        ] },
        { title: 'Faire un lien', lines: [
          'Au clic droit, « Copier le lien » donne une adresse qui ouvre le tableau sur cet objet.',
          '« Lien associé », dans « Ajouter du contenu », attache à l’objet une adresse à ouvrir.',
        ] },
        { title: 'Supprimer', lines: [
          '`Suppr` supprime la sélection. `Mod` + `Z` la ramène.',
        ] },
      ],
      see: ['style', 'verrou', 'historique'],
    },
    {
      id: 'style', title: 'Couleurs et mise en forme', icon: 'style', also: 'couleur fond bordure contour épaisseur police taille copier le style palette',
      summary: 'Tout se règle dans la barre au-dessus de l’objet, pour un seul ou pour toute la sélection.',
      parts: [
        { title: 'Changer l’apparence', lines: [
          'Plusieurs post-it, formes, zones ou textes choisis : « Thèmes de couleurs », sous la palette, les teinte d’un coup. Ceux d’une même couleur restent d’une même couleur ; un texte change d’arrière-plan.',
          '« Afficher le dernier éditeur », dans la barre ou au clic droit, écrit sous chaque objet choisi qui a changé son contenu en dernier. Un auteur anonyme le reste.',
          'Le fond, le contour et le texte ont chacun leur couleur. « Mes couleurs » garde les vôtres ; « Couleurs de l’espace » montre celles que l’administration a choisies.',
          '« Propriétés », au clic droit dans « Informations », donne tous les réglages, avec la taille et la position exactes.',
        ] },
        { title: 'Reprendre un style', lines: [
          '`Mod` + `Alt` + `C` copie le style d’un objet, `Mod` + `Alt` + `V` l’applique à la sélection.',
          'Le style passe entre objets semblables : d’un post-it à un autre, d’une forme à une autre, d’un trait à un autre.',
          'Pendant une activité, le style ne se recopie qu’entre formes et textes.',
        ] },
      ],
      see: ['selection', 'texte'],
    },
    {
      id: 'verrou', title: 'Verrouiller', icon: 'lock', also: 'déverrouiller débloquer libérer bloquer protéger cadenas fixer animateur figer',
      summary: 'Un objet verrouillé ne bouge plus et ne se modifie plus par accident.',
      parts: [
        { title: 'Un objet', lines: [
          'Le cadenas de sa barre le verrouille, un second clic le libère. `Mod` + `Maj` + `L` fait de même.',
          'Dans une zone, il la suit quand elle se déplace. Une zone que vous agrandissez prend aussi les objets verrouillés qu’elle recouvre.',
          'Sur certains objets, une personne qui anime voit une flèche à côté du cadenas : elle choisit qui pourra déverrouiller, tout membre ou seulement les animateurs. Le cadenas reprend ensuite ce choix.',
          'Un petit cadenas gris, au bas à droite, signale un objet verrouillé. Si vous essayez de le déplacer, un message propose « Déverrouiller ».',
        ] },
        { title: 'Tout un tableau', lines: [
          '« Tout déverrouiller », au clic droit, libère les objets de tous les types. Les verrous réservés aux animateurs restent, sauf pour une personne qui anime.',
          '« Verrouillage », dans « Animer », verrouille ou déverrouille tous les objets, la sélection, ou certains types seulement.',
        ] },
      ],
      who: 'Il faut pouvoir modifier le tableau. « Verrouillage » et le choix de qui déverrouille reviennent aux personnes qui animent.',
      see: ['atelier', 'selection'],
    },
    {
      id: 'recherche', title: 'Rechercher dans un tableau', icon: 'search', also: 'trouver filtrer filtre remplacer plan liste objet étiquette couleur auteur',
      summary: 'Retrouvez un objet par son texte, son type, sa couleur, son étiquette ou, pour un post-it, un texte ou une forme, la personne qui l’a modifié.',
      parts: [
        { title: 'Chercher', lines: [
          '`Mod` + `F` ouvre la recherche. Écrivez un mot : `Entrée` va au résultat suivant, `Maj` + `Entrée` au précédent.',
          'Sans rien écrire, choisissez un type, une couleur ou une étiquette. Le nombre d’objets est affiché à côté.',
          'La liste du bas réunit les objets trouvés. Cliquez-en un pour y aller.',
        ] },
        { title: 'Agir sur les résultats', lines: [
          '« Tout sélectionner » les prend d’un coup, pour les colorer, les déplacer ou les supprimer.',
          '« Remplacer » change un mot, dans un objet ou dans tous. Les textes mis en forme, les tableaux et les objets verrouillés restent comme ils sont.',
        ] },
      ],
      who: 'Remplacer demande de pouvoir modifier le tableau.',
      see: ['etiquettes', 'vue'],
    },
    {
      id: 'historique', title: 'Annuler et retrouver une version', icon: 'history', also: 'erreur défaire restaurer sauvegarde sauvegarder enregistrer récupérer supprimé corbeille version',
      summary: 'Le tableau s’enregistre tout seul. Vous pouvez revenir sur vos gestes, ou sur un état plus ancien.',
      parts: [
        { title: 'Annuler', lines: [
          '`Mod` + `Z` annule votre dernier geste, `Mod` + `Maj` + `Z` le rétablit. Le travail des autres ne bouge pas.',
          'Vous pouvez remonter 50 gestes, tant que la page reste ouverte.',
        ] },
        { title: 'Revenir plus loin', lines: [
          '« Journal d’activité », dans « Options du tableau », dit qui a changé quoi, et quand. Un clic sur une ligne mène à l’objet. Il se filtre par personne et par type d’objet.',
          'La liste « Afficher l’activité » propose « Suppressions récupérables » : les 100 derniers objets supprimés, depuis moins de 30 minutes. « Récupérer » les remet à leur place.',
        ] },
        { title: 'Les versions', lines: [
          'Une version se garde toute seule pendant le travail, puis quand la dernière personne qui modifie s’en va. Les 90 plus récentes restent, 90 jours au plus.',
          '« Historique des versions », dans « Options du tableau », les range sur une frise en bas de l’écran : déplacez le curseur pour revoir le tableau tel qu’il était.',
          'Sélectionnez des objets d’une version, puis « Récupérer » : ils s’ajoutent au tableau actuel, là où vous cliquez.',
          '« Enregistrer une version » en garde une sous un nom, 20 au plus : supprimez-en une pour faire de la place.',
          'Le menu … d’une version contient « Créer un tableau depuis cette version », qui ne touche pas au vôtre, et « Détails et partage de la version », qui la compare au tableau actuel.',
        ] },
      ],
      who: 'Tout le monde lit le journal. Y récupérer un objet demande de pouvoir modifier. Les versions sont réservées au propriétaire.',
      see: ['personnes', 'tableaux'],
    },
  ] },
  { title: 'Travailler à plusieurs', topics: [
    {
      id: 'partage', title: 'Partager un tableau', icon: 'share', also: 'inviter envoyer collaborer travailler ensemble accès droit rôle lien éditeur lecteur lecture animateur visiteur mail e-mail email courriel équipe transférer propriété',
      summary: 'Donnez à chaque personne le droit dont elle a besoin.',
      parts: [
        { title: 'Inviter', lines: [
          'Dans « Partager », tapez le nom d’un membre de l’espace de travail et choisissez-le : il entre aussitôt. Pour toute autre personne, tapez son adresse, choisissez un droit, puis « Inviter ».',
          'Canevif n’envoie pas de courrier. « Écrire » prépare le message dans votre messagerie, « Copier » garde le lien. Il sert une seule fois, dans les 24 heures ou les 7 jours selon votre choix. La ligne qui compte les personnes ayant accès liste ensuite les invitations en attente et les annule.',
          'Sans connaître l’adresse, passez par « Réglages avancés », onglet « Invitations » : « Créer un lien d’invitation ».',
          'Pour inviter une équipe, « Choisir un fichier CSV », au même endroit, prend une colonne de 50 adresses au plus, avec un droit pour toutes. Vous voyez les lignes écartées avant d’inviter, puis la réponse de chaque adresse.',
        ] },
        { title: 'Donner l’adresse du tableau', lines: [
          '« Copier le lien » donne un seul lien, valable pour tout le monde. « Accès par le lien » dit qui peut entrer avec un compte : « Restreint » au départ, les membres de l’espace de travail, ou toute personne ayant un compte si l’installation le permet. Choisissez aussi le droit donné.',
          'La personne couverte entre aussitôt et rejoint la liste. Les autres peuvent vous demander un accès : la demande apparaît dans « Partager » et dans « Activité », où vous l’acceptez ou la refusez. Dans « Partager », touchez la ligne qui compte les personnes ayant accès pour voir les demandes et changer le droit de chacun.',
          'Revenir à « Restreint » ferme l’entrée sans retirer les personnes déjà entrées. Pour retirer quelqu’un et l’empêcher de revenir, choisissez « Retirer et repasser à Restreint ».',
          'Si les liens sans compte sont activés, « Toute autre personne avec le lien » ouvre le tableau à qui reçoit ce lien, jusqu’à la date choisie. Une personne qui a déjà accès y entre avec son compte. Durée, phrase secrète et retrait du lien sont dans « Réglages avancés », onglet « Lien visiteur ».',
        ] },
        { title: 'Les droits', lines: [
          'Le propriétaire modifie, anime et gère les accès.',
          '« Peut animer » : l’animateur modifie, prépare le plan et anime la séance.',
          '« Peut modifier » : l’éditeur ajoute et modifie des objets.',
          '« Peut commenter » : le commentateur lit et commente.',
          '« Peut voir » : le lecteur lit, et peut voter ou répondre à une activité.',
        ] },
        { title: 'Changer un accès', lines: [
          'La liste à côté d’un nom change son droit. La corbeille retire son accès ; ses objets restent sur le tableau.',
          '« Transférer la propriété », dans « Réglages avancés », onglet « Tableau », confie le tableau à une autre personne. Vous en devenez éditeur.',
        ] },
      ],
      who: 'Seul le propriétaire donne ou retire un accès.',
      see: ['personnes', 'commentaires'],
    },
    {
      id: 'personnes', title: 'Voir qui est là et se suivre', icon: 'people', also: 'curseur présence avatar suivre rassembler participants travailler ensemble en ligne',
      summary: 'Les personnes présentes apparaissent en bas, et leurs curseurs sur le tableau.',
      parts: [
        { title: 'Suivre quelqu’un', lines: [
          'Cliquez son portrait : votre vue suit la sienne. Déplacez-vous vous-même pour arrêter.',
          'Survolez un portrait : un éditeur peut proposer à cette personne de le suivre, une personne qui anime peut l’amener sur sa vue.',
        ] },
        { title: 'Rassembler', lines: [
          '« Personnes » donne la liste complète, avec le rôle de chacun.',
          'Au même endroit, un éditeur trouve « Demander à être suivi », et une personne qui anime « Rassembler tout le monde ici ». Votre propre avatar, en bas, propose les mêmes commandes.',
          'Quand on vous suit et que vous animez, « Garder les vues avec moi » retient tout le monde sur votre vue. « Les libérer » laisse de nouveau chacun se déplacer.',
        ] },
        { title: 'Les curseurs', lines: [
          'Dans les « Réglages du tableau », rubrique « Affichage » : « Afficher les curseurs » pour ceux des autres, « Partager mon curseur » pour le vôtre. Votre avatar, en bas, les propose aussi.',
          'Sans rien de sélectionné, `,` ouvre une bulle à côté de votre curseur : écrivez, tout le monde la lit.',
        ] },
      ],
      who: 'Écrire à côté de son curseur ou proposer sa vue demande de pouvoir modifier. Amener les autres sur sa vue revient aux personnes qui animent.',
      see: ['partage', 'presentation'],
    },
    {
      id: 'commentaires', title: 'Commentaires et discussion', icon: 'comment', also: 'chat message conversation répondre mention notification prévenir activité résoudre fil arobase bulle repère pastille épingle',
      summary: 'Discutez à propos d’un objet ou d’un endroit du tableau, sans écrire dessus.',
      parts: [
        { title: 'Commenter', lines: [
          '« Commentaire », à gauche, ou `C` sans rien de sélectionné : cliquez un objet ou un endroit vide, écrivez, puis `Entrée`. Une pastille reste là.',
          'La pastille suit son objet, ou garde sa place dans le vide. Glissez-la pour déplacer toute la conversation.',
          'Vous pouvez aussi écrire en bas de « Commentaires » : sur l’objet sélectionné, sinon au centre de la vue.',
          'Tapez @, puis choisissez la personne dans la liste : elle est prévenue dans « Activité ».',
        ] },
        { title: 'Suivre les échanges', lines: [
          'Survolez une pastille pour lire le début, cliquez-la pour répondre sur place. Les flèches mènent au fil voisin.',
          'La coche résout un fil et retire sa pastille. L’onglet « Résolus » de « Commentaires » le garde et permet de le rouvrir. Un commentateur ne résout que les fils qu’il a ouverts.',
          'Le menu … d’un message modifie ou supprime le vôtre et copie son lien. « Suivre le fil », au même endroit, vous prévient des réponses. « Notifications du tableau », dans les « Réglages du tableau », rubrique « Accès et collaboration », vous fait suivre tous les fils.',
          'Un point bleu signale un fil où quelqu’un a écrit depuis votre dernière lecture, dans ce navigateur. Un clic droit sur la pastille résout le fil, le remet en non lu, copie son lien ou masque les commentaires pour vous. `Maj`+`C` les masque et les affiche.',
          '« Activité », sous « Mon compte », réunit ce qui vous concerne sur tous vos tableaux.',
        ] },
        { title: 'Parler à tout le monde', lines: [
          '« Discussion du tableau », dans « Options du tableau », est une conversation commune, sans lien avec un objet.',
        ] },
      ],
      who: 'Le lecteur lit les commentaires et la discussion sans pouvoir écrire.',
      see: ['reactions', 'partage'],
    },
    {
      id: 'reactions', title: 'Réactions', icon: 'react', also: 'emoji applaudir pouce cœur avis',
      summary: 'Donnez votre avis d’un geste, sans interrompre personne.',
      parts: [{ title: 'Réagir', lines: [
        '« Réagir », en bas, fait monter un emoji que tout le monde voit quelques secondes. Cliquez plusieurs fois pour en envoyer davantage.',
        'Les personnes qui animent lancent des confettis depuis leur avatar, en bas.',
        '« Couper les réactions », au même endroit pour tout le monde, cache celles des autres sur votre écran seulement.',
        '« Réactions du post-it », dans la barre d’un post-it, en laisse une dessus, avec un compteur. Cliquez le compteur pour ajouter ou retirer la vôtre.',
        'À la souris, passez sur un post-it : le bouton posé à son coin ouvre les mêmes réactions sans le choisir.',
      ] }],
      who: 'Le lecteur voit les réactions sans pouvoir en ajouter.',
      see: ['commentaires', 'vote'],
    },
  ] },
  { title: 'Ateliers', topics: [
    {
      id: 'atelier', title: 'Animer un atelier', icon: 'workshop', also: 'préparer animer animation animateur facilitateur coanimateur groupes sous-groupes participants limiter outils',
      summary: '« Animer », en haut du tableau, réunit ce qui sert à conduire une séance.',
      parts: [
        { title: 'Qui anime', lines: [
          'Le propriétaire du tableau anime toujours. Il peut donner ce rôle à des éditeurs : dans « Personnes », il clique un nom, puis coche « Peut animer ».',
          'Une étoile signale les personnes qui animent.',
          'Les autres n’ont pas le menu « Animer ». La rubrique « Atelier » des « Réglages du tableau » donne à tout le monde les activités et les résultats des votes.',
        ] },
        { title: 'Avant de commencer', lines: [
          '« Verrouillage » fixe le décor pour que personne ne le déplace.',
          '« Outils des participants » retire aux autres les outils que vous décochez. Dupliquer un objet déjà posé reste possible.',
          '« Vue de départ », dans les « Réglages du tableau », rubrique « Affichage », permet au propriétaire de choisir ce que l’on voit en arrivant.',
        ] },
        { title: 'Pendant', lines: [
          '« Minuteur », « Mode privé » et « Vote » se lancent quand vous en avez besoin. « Activités » est dans les « Réglages du tableau », rubrique « Atelier ».',
          '« Groupes d’atelier », dans la même rubrique, répartit entre au moins deux zones les personnes qui peuvent modifier le tableau.',
          '« Rassembler les participants ici », dans le menu de votre avatar, en bas, amène tout le monde sur votre vue.',
        ] },
      ],
      see: ['minuteur', 'vote', 'mode-prive', 'verrou'],
    },
    {
      id: 'minuteur', title: 'Minuteur', icon: 'clock', also: 'temps durée compte à rebours son chronomètre',
      summary: 'Un compte à rebours que tout le monde voit en haut du tableau.',
      parts: [{ title: 'S’en servir', lines: [
        'Dans « Animer », ouvrez « Minuteur », choisissez une durée, puis « Démarrer le minuteur ». Deux heures au plus.',
        'Un clic sur le compte à rebours permet d’ajouter une minute, de mettre en pause ou d’arrêter.',
        '« Son de fin » vaut pour tout le monde. Au même endroit, chacun peut « Couper le son sur cet appareil ».',
      ] }],
      who: 'Le minuteur se règle quand on anime. Tout le monde le voit.',
      see: ['atelier', 'vote'],
    },
    {
      id: 'vote', title: 'Vote', icon: 'vote', also: 'voter choisir choix prioriser classement résultats décision anonyme',
      summary: 'Chacun place ses voix sur les objets du tableau. Le classement arrive à la fin.',
      parts: [
        { title: 'Le lancer', lines: [
          'Dans « Animer », ouvrez « Vote », puis « Lancer un vote » : un nom, le nombre de votes par personne, puis « Lancer le vote ».',
          '« Où voter » limite le vote à la sélection, ou à « Une partie du tableau » que vous tracez. Le reste s’estompe pendant le vote.',
          '« Terminer », dans la barre du vote, l’arrête pour tout le monde.',
        ] },
        { title: 'Voter', lines: [
          'Une fenêtre s’ouvre chez chacun : « Commencer à voter », puis cliquez un objet pour lui donner une voix. Cliquez sa pastille pour la reprendre.',
          '« Plus tard » garde le tableau modifiable ; « Participer », dans la barre du vote, y revient. La barre dit combien de personnes votent encore, sans les nommer.',
          'Au doigt, touchez l’objet, ou appuyez longuement pour retirer votre voix.',
          '« Voter depuis une liste » fait la même chose au clavier. « Revenir au tableau » vous rend la main.',
        ] },
        { title: 'Lire le résultat', lines: [
          'Le vote est anonyme. À la fin, « Voir les résultats » ouvre le classement, et « Afficher sur le tableau » pose les totaux sur les objets, pour vous seul.',
          'À un ou deux votants, le résultat peut révéler le choix de chacun : attendez d’être au moins trois.',
          'Les flèches de la barre passent d’un vote terminé à l’autre. Dans les résultats, cochez plusieurs votes pour les supprimer ensemble.',
          '« Résultats des votes » retrouve les votes précédents, à côté de « Lancer un vote », ou dans les « Réglages du tableau », rubrique « Atelier ».',
        ] },
        { title: 'Poser une question', lines: [
          '« Question à choix », dans « Animer » puis « Vote », demande de choisir une des réponses que vous proposez, sans passer par les objets. Les autres y répondent dans les « Réglages du tableau », rubrique « Atelier ».',
        ] },
      ],
      who: 'Une personne qui anime lance le vote et le termine. Elle peut aussi laisser les éditeurs le terminer. Tout le monde peut voter, lecteurs compris.',
      see: ['atelier', 'reactions'],
    },
    {
      id: 'mode-prive', title: 'Mode privé', icon: 'mask', also: 'caché secret masquer brainstorming silence révéler anonyme',
      summary: 'Chacun pose post-it, textes, formes, traits, images et tableaux sans voir ceux des autres. Tout apparaît ensemble à la fin.',
      parts: [
        { title: 'Le lancer', lines: [
          'Dans « Animer », ouvrez « Mode privé », décidez si les auteurs seront affichés à la fin, puis « Lancer le mode privé ».',
        ] },
        { title: 'Écrire en privé', lines: [
          'Posez vos post-it, textes, formes, lignes, dessins, images et tableaux comme d’habitude, 200 au plus : personne d’autre ne les voit.',
          'Ceux des autres apparaissent comme des cadres vides.',
          'Un double-clic dans un tableau écrit la case ; Tab passe à la suivante.',
          'Les cartes, les zones et les fichiers reviennent à la fin du mode privé.',
          'Les étiquettes, les commentaires, le titre du tableau, les consignes de présentation et les jalons restent visibles de tous.',
          '« Mes objets en liste » réunit les vôtres, pour les relire ou les écrire au clavier.',
        ] },
        { title: 'Révéler', lines: [
          'Une personne qui anime clique « Tout révéler » : tous les objets apparaissent en même temps.',
          '« Révéler les miens » montre les vôtres avant la fin, si elle l’a permis.',
        ] },
      ],
      who: 'Le mode privé se lance quand on anime. Pour y écrire, il faut pouvoir modifier le tableau.',
      see: ['atelier', 'post-it'],
    },
    {
      id: 'activites', title: 'Activités : sondage, quiz, nuage de mots', icon: 'quiz', also: 'question réponse échelle matrice classement participation',
      summary: 'Posez une question à tout le monde, puis comparez les réponses.',
      parts: [
        { title: 'En ouvrir une', lines: [
          'Ouvrez « Activités », dans les « Réglages du tableau », rubrique « Atelier ».',
          '« Créer une activité » propose un sondage, un quiz, un nuage de mots, une échelle, un classement, une matrice ou un texte libre.',
          '« Démarrer l’activité » l’ouvre aux participants, une seule à la fois.',
        ] },
        { title: 'Répondre', lines: [
          'Chacun ouvre « Activités » au même endroit, et répond.',
          '« Clore l’activité » arrête les réponses. Les résultats paraissent ensuite, sans nom.',
        ] },
      ],
      who: 'Créer une activité demande de pouvoir modifier le tableau. Tout le monde peut répondre, lecteurs compris.',
      see: ['vote', 'presentation'],
    },
    {
      id: 'presentation', title: 'Présenter', icon: 'present', also: 'diapositive plein écran projeter ordre plan étape consigne masquer cacher rideau notes diaporama',
      summary: 'Montrez le tableau étape par étape, en plein écran.',
      parts: [
        { title: 'Présenter', lines: [
          '« Présenter », en haut, ouvre la première étape du plan. Sans plan, les zones défilent. Sans zone, tout le tableau s’affiche.',
          '`→` et `←` changent d’étape. `Échap` quitte le plein écran, un second `Échap` quitte la présentation.',
          'La barre s’efface après quelques secondes : amenez la souris en bas de l’écran pour la revoir. « … » réunit les commandes moins courantes, comme le plein écran, les notes ou les réactions.',
        ] },
        { title: 'Présenter à tous', lines: [
          '« Présenter » ne change que votre écran. « Faire suivre », dans la barre de présentation, propose à toutes les personnes présentes de suivre les mêmes étapes, à partir de celle affichée.',
          'Un second clic sur « Faire suivre » rend leur vue aux autres et vous laisse présenter. « Terminer » arrête la présentation pour tout le monde. Il faut au moins une étape dans le plan, ou une zone.',
          'Pendant ce temps, « … » permet de passer la main à une autre personne, de mettre la projection en pause, d’ouvrir le canevas à tous, de lancer un quiz ou d’ouvrir les commentaires.',
        ] },
        { title: 'Préparer le plan', lines: [
          '« Plan de présentation », en haut, puis « Ajouter une étape » : choisissez une zone, ou toutes. Si un objet est sélectionné, le bouton l’ajoute. Plusieurs objets donnent une zone autour d’eux.',
          'Le même ajout se trouve au clic droit : « Ajouter à », puis « Plan de présentation ». Dans le volet, glissez une étape pour changer l’ordre, cliquez-la pour y amener la vue.',
          'Le menu … d’une étape la renomme, la retire ou lui ajoute une consigne, qui s’affiche pendant la présentation. Les boutons au-dessus du champ la mettent en forme.',
          'L’œil cache une étape et ses commentaires à tout le monde, jusqu’à ce qu’une personne qui anime la révèle. C’est un rideau, pas une protection : n’y laissez rien de confidentiel.',
        ] },
        { title: 'Préparer les zones', lines: [
          '« Ordre de présentation », dans les « Réglages du tableau », rubrique « Vues et présentation », classe les zones pour la présentation sans plan et les exports PDF et PowerPoint. Il retire aussi celles à ne pas montrer.',
          '« Notes du présentateur », sous « … » pendant la présentation, garde un texte pour chaque zone, que vous seul voyez.',
        ] },
      ],
      who: 'Tout le monde peut présenter sur son écran et lire le plan. Faire suivre les autres demande de pouvoir modifier. Le plan et l’ordre des zones se préparent quand on anime.',
      see: ['zones', 'laser', 'exporter'],
    },
    {
      id: 'laser', title: 'Pointeur laser', icon: 'laser', also: 'montrer pointer attirer attention',
      summary: 'Une traînée de lumière qui montre quelque chose, puis s’efface.',
      parts: [{ title: 'S’en servir', lines: [
        'Maintenez `H` et déplacez la souris : les autres voient la traînée.',
        '« Pointeur laser », dans « Animer », le garde allumé : la traînée suit la souris sans appuyer, et `Échap` la range. Au doigt ou au stylet, tracez en appuyant. Il existe aussi dans la barre de présentation, ou sous « … » sur un téléphone.',
      ] }],
      who: 'Il est réservé aux personnes qui animent. Tout le monde voit la traînée.',
      see: ['presentation', 'personnes'],
    },
  ] },
  { title: 'Exporter et régler', topics: [
    {
      id: 'exporter', title: 'Exporter', icon: 'export', also: 'télécharger enregistrer imprimer pdf png svg powerpoint csv json visio image',
      summary: 'Emportez le tableau dans le format qu’il vous faut.',
      parts: [
        { title: 'Tout le tableau', lines: [
          'Dans « Options du tableau », ouvrez « Exporter », ou faites `Mod` + `E`. Choisissez le format : PNG pour une image, PDF pour imprimer, PowerPoint pour présenter, CSV pour un tableur, SVG pour une image nette à toute taille.',
          'Un PNG se fait en taille normale ou haute : ses dimensions sont annoncées. Le fond est blanc, celui du tableau, ou transparent.',
          'En PDF et en PowerPoint, vous pouvez demander une page par zone, dans l’ordre du plan. Une zone placée dans une autre n’a pas la sienne.',
          'Le format « PowerPoint modifiable » fait une diapositive par zone, avec des textes et des formes que l’on peut retoucher.',
        ] },
        { title: 'Une partie', lines: [
          'Au clic droit sur une sélection, « Télécharger » en fait une image PNG ou SVG. « Autres formats » y ouvre « Exporter » : PDF, PowerPoint, CSV, Mermaid ou Visio.',
          'Dans « Exporter », « Une partie à cadrer » vous laisse tracer un cadre sur le tableau.',
        ] },
        { title: 'Garder ou transférer', lines: [
          'Le format JSON fait une copie de sauvegarde. Pour la rouvrir : sur l’accueil, la flèche à côté de « Nouveau tableau », puis « Importer ».',
        ] },
      ],
      who: 'Dans une organisation, l’export peut être réservé au propriétaire du tableau.',
      see: ['importer', 'zones'],
    },
    {
      id: 'affichage', title: 'Régler l’affichage', icon: 'view', also: 'grille fond sombre nuit thème couleur souris pavé tactile molette limite préférence',
      summary: 'Le fond est commun à toute l’équipe. La grille, les traits d’alignement et la souris ne concernent que vous.',
      parts: [
        { title: 'Le tableau', lines: [
          'Ouvrez « Options du tableau », « Options », puis « Réglages du tableau ». « Général » réunit le nom, la couleur et la taille du canevas, le son du minuteur, les avatars des visiteurs et les liens collés. « Enregistrer » les applique ensemble.',
          'Les autres rubriques rangent les commandes moins courantes. « Affichage » contient « Apparence du tableau », pour la grille et les guides. « Actions » les retrouve toutes par leur nom.',
          'Au même endroit, « Aligner sur les autres objets » montre des traits quand un objet s’aligne avec ses voisins.',
          '« Afficher la grille » et « Aligner sur la grille » se trouvent aussi au clic droit dans le vide. L’alignement marche même grille masquée.',
        ] },
        { title: 'La souris et le pavé tactile', lines: [
          'Dans « Options du tableau », « Navigation » choisit ce que font la molette et le glisser dans le vide.',
        ] },
      ],
      who: 'Changer le fond demande de pouvoir modifier. Les limites reviennent au propriétaire.',
      see: ['vue', 'selection'],
    },
  ] },
  { title: 'Clavier, accessibilité, téléphone', topics: [
    {
      id: 'clavier', title: 'Raccourcis clavier', icon: 'keyboard', also: 'touche ctrl cmd commande combinaison',
      summary: 'Les plus utiles, à apprendre dans cet ordre. `?` ouvre la liste complète sur un tableau.',
      parts: [
        { title: 'Pour commencer', numbered: true, lines: [
          '`N` : post-it. `T` : texte. `D` : dessin. `V` : revenir à la sélection.',
          '`Mod` + `Z` : annuler. `Mod` + `D` : dupliquer. `Suppr` : supprimer.',
          '`Espace` + glisser : déplacer la vue. `0` : tout afficher.',
          '`Mod` + `/` : trouver un outil, un import ou un export par son nom.',
        ] },
        { title: 'Bon à savoir', lines: [
          'Avec un seul post-it, texte, forme ou carte sélectionné, ce que vous tapez s’écrit dedans, `0` et `?` compris. `Échap` rend ces touches au tableau.',
          'Le nom d’un bouton rappelle son raccourci quand vous le survolez.',
          'La liste sur le tableau ne montre que ce que votre rôle permet, et elle a sa propre recherche.',
        ] },
      ],
      see: ['accessibilite', 'ecran'],
    },
    {
      id: 'accessibilite', title: 'Au clavier et avec un lecteur d’écran', icon: 'access', also: 'accessibilité aveugle malvoyant nvda voiceover jaws annonce contraste description',
      summary: 'Un tableau se parcourt et se modifie sans souris. Chaque objet atteint est annoncé.',
      parts: [
        { title: 'Parcourir', lines: [
          '`Alt` + `=` ramène le clavier sur le tableau.',
          '`Alt` + `→` ou `←` sélectionne l’objet suivant ou précédent et annonce son type, sa couleur, son texte et sa position. Pour une zone, l’annonce donne son titre et ce qu’elle contient.',
          '`Alt` + `↓` ou `↑` choisit un type : les flèches ne s’arrêtent plus que sur lui. `Échap` revient à tous les objets.',
          '`Alt` + `H` entre dans une zone ou un groupe, `Alt` + `Maj` + `H` en sort.',
          '`Alt` + `R` change l’ordre de lecture : selon ce qui passe devant, selon la position ou selon la date de création.',
        ] },
        { title: 'Écouter', lines: [
          '`Alt` + `I` résume le tableau. `Alt` + `D` décrit l’objet sélectionné, `Alt` + `C` lit son texte en entier.',
        ] },
        { title: 'Agir', lines: [
          '`Mod` + `Entrée` ouvre le menu de l’objet, `Entrée` écrit dedans, les flèches le déplacent.',
          '« Rechercher dans le tableau » présente les objets en liste, et le vote a la sienne.',
        ] },
        { title: 'Rendre un tableau lisible pour tous', lines: [
          '« Vérifier l’accessibilité », dans « Aide », repère les images sans description, les zones sans titre et les textes trop pâles.',
        ] },
      ],
      see: ['clavier', 'recherche'],
    },
    {
      id: 'telephone', title: 'Sur un téléphone', icon: 'phone', also: 'mobile tactile doigt smartphone tablette photo appareil',
      summary: 'Les mêmes tableaux, avec des commandes à portée de pouce.',
      parts: [
        { title: 'Les gestes', lines: [
          'Glissez avec un doigt pour vous déplacer, pincez avec deux pour zoomer.',
          'Touchez un objet pour le sélectionner, touchez-le deux fois pour écrire dedans.',
          'Un appui long ouvre le menu de l’objet, ou celui du tableau : il remplace le clic droit. Le bouton …, au bout de la barre de l’objet, ouvre le même menu.',
          '« Choisir plusieurs », dans ce menu : touchez chaque objet, puis « Terminé ».',
          'Un appui long sur un endroit libre propose aussi « Coller ici » et « Rétablir ».',
          'Pendant un vote, l’appui long retire un vote.',
        ] },
        { title: 'Les commandes', lines: [
          'En bas : « Post-it », « Dessiner », « Photo », « Texte » et « Commentaire ». « Plus d’outils » contient le reste.',
          '« Post-it » en pose un, prêt à écrire. Un appui long sur ce bouton propose les couleurs et les formats.',
          '« Photo » prend une photo ou en choisit plusieurs, et les pose sur le tableau.',
          'Quand vous dessinez au stylet, un doigt déplace la vue.',
          '« Plus de commandes », en haut à droite, réunit la présentation, les commentaires, les personnes et l’aide, avec l’animation si vous animez.',
        ] },
        { title: 'Sur une grande tablette', lines: [
          'L’écran est disposé comme sur un ordinateur. Glissez avec deux doigts pour vous déplacer : un seul doigt sélectionne.',
        ] },
      ],
      see: ['ecran', 'post-it'],
    },
  ] },
];

export const helpTopics: readonly HelpTopic[] = helpSections.flatMap(({ topics }) => topics);
