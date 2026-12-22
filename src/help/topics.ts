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
      id: 'tableaux', title: 'Créer et retrouver ses tableaux', icon: 'boards', also: 'accueil salon favoris dossier archiver dupliquer renommer',
      summary: 'Tous vos tableaux se trouvent sur la page d’accueil, avec ceux que l’on partage avec vous.',
      parts: [
        { title: 'Créer', lines: [
          '« Nouveau tableau » demande un nom et un emplacement, puis ouvre le tableau.',
          'La flèche à côté propose de créer un salon ou d’importer un tableau.',
        ] },
        { title: 'Retrouver', lines: [
          'La recherche du haut propose les tableaux et les salons pendant que vous écrivez. `Entrée` cherche aussi dans les textes et les commentaires.',
          '« Récents » montre les tableaux ouverts depuis ce navigateur. L’étoile d’un tableau le garde dans « Favoris ».',
        ] },
        { title: 'Ranger', lines: [
          'Un salon réunit les tableaux d’une équipe et leurs accès.',
          'Le menu ⋮ d’un tableau sert à le renommer, le dupliquer, gérer ses accès, le changer de salon ou l’archiver.',
          'Pour en ranger plusieurs, faites `Mod` + clic sur chacun, ou `Maj` + clic pour prendre tout l’intervalle. `Échap` quitte la sélection.',
          'Un tableau archivé disparaît pour tout le monde et attend 90 jours dans « Tableaux archivés ». Une fois restauré, il redevient privé.',
        ] },
      ],
      who: 'Renommer, dupliquer, déplacer et archiver reviennent au propriétaire du tableau.',
      see: ['partage', 'importer'],
    },
    {
      id: 'ecran', title: 'Se repérer sur un tableau', icon: 'screen', also: 'interface menu barre bouton où',
      summary: 'Cinq groupes de commandes entourent le tableau. Sur un téléphone, les outils passent en bas.',
      parts: [
        { title: 'Autour du tableau', numbered: true, lines: [
          'Le tableau : son nom, « Options du tableau », « Annuler », « Rétablir » et « Actions ».',
          'L’équipe : « Animer », « Plan de présentation », « Présenter », « Commentaires », « Personnes », « Partager » et « Aide ».',
          'Les outils : sélectionner, déplacer la vue, puis tout ce qui s’ajoute.',
          'Les présents : « Réagir », qui est là, et inviter quelqu’un.',
          'La vue : « Tout afficher », « Vue d’ensemble », le zoom et « Mode concentration ».',
        ] },
        { title: 'Sur un objet', lines: [
          'Un objet sélectionné montre une barre au-dessus de lui : couleur, texte, verrou et ce qui lui est propre.',
          'Un clic droit donne toutes ses commandes. Dans le vide, il donne celles du tableau.',
        ] },
        { title: 'Une commande introuvable', lines: [
          '`Mod` + `/` ouvre « Actions » : écrivez ce que vous voulez faire, puis `Entrée`.',
        ] },
        { title: 'Plus de place', lines: [
          '« Mode concentration » ne laisse que les outils. `Échap` ramène le reste.',
        ] },
      ],
      see: ['vue', 'clavier', 'telephone'],
    },
    {
      id: 'vue', title: 'Se déplacer et zoomer', icon: 'move', also: 'bouger naviguer perdu molette pavé tactile agrandir réduire minimap carte main loupe',
      summary: 'Un tableau dépasse souvent l’écran. Voici comment en faire le tour sans se perdre.',
      parts: [
        { title: 'Se déplacer', lines: [
          'Maintenez `Espace` et glissez. Le bouton droit et celui du milieu font la même chose.',
          '« Déplacer la vue », ou `H`, garde la main ouverte. « Sélection », ou `V`, la referme.',
          'Sur un pavé tactile, glissez avec deux doigts. Sur un téléphone, un seul suffit.',
          'Sans rien de sélectionné, les flèches du clavier déplacent aussi la vue.',
        ] },
        { title: 'Zoomer', lines: [
          '`Mod` + molette zoome sous le pointeur. Au clavier, `+` et `−`. Au doigt, pincez.',
          'Maintenez `Z` et entourez ce que vous voulez voir de près.',
          '« Tout afficher », ou `0`, montre tout le contenu. Un clic sur le pourcentage propose des niveaux de zoom.',
        ] },
        { title: 'La mini-carte', lines: [
          '« Vue d’ensemble » ouvre une carte du tableau, avec la couleur de chaque objet.',
          'La partie claire est ce que vous voyez : glissez-la, ou cliquez ailleurs sur la carte pour y aller.',
        ] },
      ],
      see: ['affichage', 'personnes'],
    },
  ] },
  { title: 'Ajouter', topics: [
    {
      id: 'post-it', title: 'Post-it', icon: 'note', also: 'note idée papier sticky série couleur carré rond',
      summary: 'Une idée par papier : écrivez, choisissez une couleur, puis rapprochez ce qui va ensemble.',
      parts: [
        { title: 'En poser un', lines: [
          'Double-cliquez dans le vide et écrivez.',
          'Ou ouvrez « Post-it », ou `N`, puis cliquez une couleur. Glissez-la pour choisir l’endroit.',
          'Le volet propose trois formats : « Carré », « Rectangle » et « Rond ».',
          'Le bouton « Post-it » se glisse aussi vers le tableau : il pose le dernier format choisi.',
        ] },
        { title: 'En écrire plusieurs', lines: [
          'À la fin d’un texte, `Tab` ouvre un nouveau post-it à côté.',
          '« Post-it en série », dans « Plus d’outils », crée un post-it par ligne, ou par cellule copiée d’un tableur.',
          'Vous pouvez aussi coller ces lignes sur le tableau : « Options de collage » propose des post-it, un tableau ou des paragraphes.',
        ] },
        { title: 'Le modifier', lines: [
          'Sélectionnez-le et tapez : le texte s’écrit dedans. Double-cliquez pour placer le curseur dans le texte.',
          'La taille du texte s’adapte au papier tant que vous ne la réglez pas.',
          '« Passer au croquis », au clic droit, permet de dessiner sur le papier.',
        ] },
      ],
      see: ['style', 'etiquettes', 'reactions'],
    },
    {
      id: 'texte', title: 'Texte', icon: 'text', also: 'titre paragraphe écrire police gras italique liste puces lien',
      summary: 'Un titre pour structurer, un paragraphe pour en dire plus.',
      parts: [
        { title: 'En ajouter', lines: [
          'Ouvrez « Texte », ou `T`, puis cliquez « Titre » ou « Paragraphe », ou glissez-le à l’endroit voulu.',
          'Double-cliquez un texte pour l’écrire. `Échap` termine.',
        ] },
        { title: 'Mettre en forme', lines: [
          '`Mod` + `B`, `I` ou `U` met en gras, en italique ou souligne les mots choisis.',
          'Un tiret, ou `1.`, suivi d’un espace commence une liste. `Tab` et `Maj` + `Tab` changent de niveau.',
          'Dans la barre de l’objet, « Format du texte » donne la police, le style et les listes. L’alignement, le lien et la taille sont à côté.',
        ] },
      ],
      see: ['style', 'contenus'],
    },
    {
      id: 'formes', title: 'Formes', icon: 'shapes', also: 'rectangle cercle ellipse carré losange triangle organigramme bpmn processus schéma diagramme',
      summary: 'Des formes simples, celles d’un organigramme et celles d’un processus BPMN.',
      parts: [
        { title: 'En ajouter', lines: [
          'Ouvrez « Formes et connecteurs » : un clic pose la forme au centre, un glisser choisit l’endroit.',
          '« Rechercher une forme » la trouve par son nom. Les familles « Organigramme » et « Processus BPMN » se déplient.',
          '`R` ou `O`, puis un glisser dans le vide, trace un rectangle ou une ellipse à la bonne taille.',
        ] },
        { title: 'La modifier', lines: [
          'Tirez un coin pour changer sa taille, et la poignée ronde pour la tourner.',
          'Sélectionnez-la et tapez pour écrire dedans.',
          '« Changer de type » la remplace par une autre forme, ou par un post-it, sans perdre le texte.',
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
          'Si les points n’apparaissent pas, activez « Points de connexion » en bas de « Formes et connecteurs ».',
        ] },
        { title: 'Tracer librement', lines: [
          '« Ligne », « Flèche droite », « Connecteur coudé » et « Connecteur courbe » se tracent d’un glisser, avec ou sans objet au bout.',
        ] },
        { title: 'Le régler', lines: [
          'La barre du trait change « Trajet », ses deux bouts, « Style du trait » et l’épaisseur.',
          'Double-cliquez le trait pour écrire dessus.',
        ] },
      ],
      see: ['formes', 'carte-mentale'],
    },
    {
      id: 'dessin', title: 'Dessin à main levée', icon: 'pen', also: 'crayon stylo surligneur gomme effacer tracé croquis',
      summary: 'Crayon, surligneur et gomme, dans une barre qui remplace les autres le temps du dessin.',
      parts: [
        { title: 'Dessiner', lines: [
          '« Dessiner », ou `D`, ouvre la barre du dessin. « Terminer le dessin », `D` ou `Échap` la referme.',
          'Choisissez « Crayon », « Surligneur » ou « Gomme », puis la couleur et l’épaisseur.',
          '« Convertir les tracés réguliers en formes », dans « Réglages du dessin », change un rond ou un carré dessiné à la main en forme nette.',
        ] },
        { title: 'Corriger', lines: [
          'La gomme retire un trait entier.',
          'Un tracé se sélectionne, se déplace, se colore et se supprime comme un autre objet.',
        ] },
      ],
      see: ['formes', 'style'],
    },
    {
      id: 'images', title: 'Images, vidéos et fichiers', icon: 'image', also: 'photo pdf vidéo pièce jointe rogner recadrer emoji gif texte de remplacement',
      summary: 'Illustrez le tableau, ou gardez-y les documents dont l’équipe a besoin.',
      parts: [
        { title: 'Ajouter une image', lines: [
          'Glissez-la depuis votre ordinateur sur le tableau, ou collez-la avec `Mod` + `V`.',
          'Ou ouvrez « Images », puis « Importer une image ». « Déjà sur ce tableau » reprend une image déjà posée.',
          'L’onglet « Emojis » pose un emoji, qui s’agrandit comme une image.',
          'Une image pèse 12 Mo au plus. Une image animée devient fixe.',
        ] },
        { title: 'Ajouter un fichier', lines: [
          '« PDF, vidéo et fichiers », dans « Importer », ouvre « Fichiers du tableau » : ajoutez-y vos documents, jusqu’à 8 Mo chacun.',
          'Une vidéo peut se placer sur le tableau. Les pages d’un PDF s’extraient en images.',
        ] },
        { title: 'Régler une image', lines: [
          'Dans sa barre, « Recadrer l’image » et « Ajouter une légende ».',
          'Double-cliquez-la pour en choisir une autre : elle garde sa place et sa taille.',
          'Au clic droit, « Informations » puis « Propriétés » : écrivez son « Texte alternatif », que les lecteurs d’écran liront.',
        ] },
      ],
      see: ['icones', 'importer', 'accessibilite'],
    },
    {
      id: 'icones', title: 'Icônes', icon: 'icons', also: 'pictogramme symbole dessin',
      summary: 'Des pictogrammes à la couleur de votre choix, pour repérer une idée d’un coup d’œil.',
      parts: [{ title: 'En ajouter', lines: [
        'Ouvrez « Icônes » et écrivez un mot dans « Rechercher un pictogramme » : idée, équipe, risque…',
        'Choisissez la couleur, puis cliquez l’icône ou glissez-la sur le tableau.',
      ] }],
      see: ['images'],
    },
    {
      id: 'zones', title: 'Zones', icon: 'area', also: 'cadre section regrouper colonne partie page diapositive grille',
      summary: 'Une zone délimite une partie du tableau. Ce qu’elle contient se déplace avec elle.',
      parts: [
        { title: 'En créer une', lines: [
          'Dans « Tableaux et zones », prenez « Zone libre », ou « Zone en grille » pour des post-it rangés tout seuls.',
          'Ou appuyez sur `F` et entourez les objets à réunir.',
          'Double-cliquez son titre pour la nommer.',
        ] },
        { title: 'La remplir', lines: [
          'Glissez un objet dedans : il en fait partie. Sortez-le pour l’en détacher.',
          '« Disposition de la zone », dans sa barre, passe d’une disposition libre à une grille, et inversement.',
          'Quand vous la supprimez, vous choisissez de garder son contenu ou non.',
        ] },
        { title: 'S’en servir', lines: [
          'Chaque zone devient une page de la présentation et des exports.',
          '« Nouvelle zone », au clic droit sur une sélection, dans « Ajouter à », l’entoure d’un coup.',
        ] },
      ],
      see: ['presentation', 'exporter'],
    },
    {
      id: 'lignes-colonnes', title: 'Tableau en lignes et colonnes', icon: 'tables', also: 'cellule grille excel csv tableur fusionner',
      summary: 'Des lignes, des colonnes et des cellules où l’on écrit.',
      parts: [
        { title: 'En créer un', lines: [
          'Dans « Tableaux et zones », cliquez « Tableau » ou glissez-le à l’endroit voulu.',
          'Copiez des cellules dans un tableur et collez-les ici : « Coller en tableau », dans « Options de collage », garde leur disposition.',
          '« Classeur Excel » et « Fichier CSV », dans « Importer », en font un à partir d’un fichier : 24 lignes et 10 colonnes au plus.',
        ] },
        { title: 'Le remplir', lines: [
          'Cliquez une cellule et écrivez. `Tab` et les flèches passent à une autre.',
          'Cliquez le bord du tableau pour le sélectionner en entier.',
        ] },
        { title: 'Le transformer', lines: [
          '« Lignes et colonnes », dans sa barre, en ajoute ou en retire.',
          '`Maj` + clic étend le choix à plusieurs cellules : « Fusionner les cellules » les réunit, et le fond peut ne changer que pour elles.',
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
          '`Tab` ajoute une idée qui en découle, `Entrée` une idée au même niveau.',
          'À la souris, « Ajouter un nœud enfant » et « Ajouter un nœud voisin » sont dans la barre de l’idée.',
        ] },
        { title: 'La réorganiser', lines: [
          'Déplacez une idée où vous voulez : ses liens la suivent.',
          '« Masquer les nœuds enfants » replie une branche, pour vous seul.',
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
          'Dans « Options du tableau », « Vues et présentation » : « Vue Kanban » les range par état, « Chronologie du tableau » par date et « Table des cartes » en liste.',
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
        'Changer le nom ou la couleur d’une étiquette la change sur tout le tableau.',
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
      see: ['selection', 'zones'],
    },
    {
      id: 'importer', title: 'Importer', icon: 'import', also: 'fichier excel csv word pdf mermaid draw.io json powerpoint',
      summary: 'Apportez ce qui existe déjà au lieu de le recopier.',
      parts: [
        { title: 'Dans un tableau', lines: [
          '« Importer », dans les outils, accepte une image, un PDF, une vidéo, un classeur Excel, un fichier CSV et un document Word.',
          '« Diagramme Mermaid », « Page Draw.io » et « Organigramme CSV » deviennent des formes et des liens que vous pouvez modifier.',
          'Une image se glisse aussi directement sur le tableau.',
        ] },
        { title: 'Un tableau entier', lines: [
          'Sur l’accueil, la flèche à côté de « Nouveau tableau » en crée un depuis un fichier Canevif, PowerPoint, Visio, Draw.io, PDF ou Mermaid.',
        ] },
      ],
      see: ['images', 'lignes-colonnes', 'exporter'],
    },
  ] },
  { title: 'Organiser', topics: [
    {
      id: 'selection', title: 'Sélectionner, aligner et grouper', icon: 'select', also: 'choisir plusieurs ranger distribuer espacer grille guide copier coller dupliquer supprimer effacer devant derrière ordre',
      summary: 'Prenez plusieurs objets d’un coup, puis rangez-les d’un clic.',
      parts: [
        { title: 'Sélectionner', lines: [
          'Glissez dans le vide : tout ce que le cadre touche est sélectionné. Une zone doit y tenir en entier.',
          '`Mod` ou `Maj` + clic ajoute ou retire un objet. `Mod` + `A` prend tout, sauf ce qui est verrouillé.',
          'Quand la sélection mélange les types, « Filtrer par type » n’en garde qu’un.',
        ] },
        { title: 'Ranger', lines: [
          '« Aligner la sélection » met les objets sur une même ligne ou les espace également.',
          '« Ranger la sélection » en fait une rangée, une colonne ou une grille, ou les regroupe par type.',
          'Pour voir des traits quand un objet s’aligne avec ses voisins, activez « Aligner sur les autres objets » dans « Apparence du tableau ».',
          '`Mod` + `G` les groupe : ils se sélectionnent et se déplacent ensemble. `Mod` + `Maj` + `G` les sépare.',
          '« Mettre au premier plan » et « Mettre à l’arrière-plan », au clic droit, changent ce qui passe devant.',
        ] },
        { title: 'Copier', lines: [
          '`Mod` + `C` puis `Mod` + `V` copie, même d’un tableau à l’autre. `Mod` + `D` duplique à côté.',
          'Maintenez `Alt` et glissez un objet pour en tirer une copie.',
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
          'Le fond, le contour et le texte ont chacun leur couleur. « Mes couleurs » garde les vôtres.',
          '« Propriétés », au clic droit dans « Informations », donne tous les réglages, avec la taille et la position exactes.',
        ] },
        { title: 'Reprendre un style', lines: [
          '`Mod` + `Alt` + `C` copie le style d’un objet, `Mod` + `Alt` + `V` l’applique à la sélection.',
          'Le style passe entre objets semblables : d’un post-it à un autre, d’une forme à une autre, d’un trait à un autre.',
        ] },
      ],
      see: ['selection', 'texte'],
    },
    {
      id: 'verrou', title: 'Verrouiller', icon: 'lock', also: 'bloquer protéger cadenas fixer animateur figer',
      summary: 'Un objet verrouillé ne bouge plus et ne se modifie plus par accident.',
      parts: [
        { title: 'Un objet', lines: [
          'Le cadenas de sa barre le verrouille. `Mod` + `Maj` + `L` aussi.',
          'La flèche à côté du cadenas ouvre « Options de verrouillage ».',
        ] },
        { title: 'Tout un tableau', lines: [
          '« Verrouillage », dans « Animer », verrouille ou déverrouille tous les objets, ou certains types seulement.',
        ] },
      ],
      who: 'Le verrou d’animateur n’est posé et retiré que par le propriétaire du tableau.',
      see: ['atelier', 'selection'],
    },
    {
      id: 'recherche', title: 'Rechercher dans un tableau', icon: 'search', also: 'trouver filtrer filtre remplacer plan liste objet étiquette couleur auteur',
      summary: 'Retrouvez un objet par son texte, son type, sa couleur, son étiquette ou la personne qui l’a modifié.',
      parts: [
        { title: 'Chercher', lines: [
          '`Mod` + `F` ouvre la recherche. Écrivez un mot : `Entrée` va au résultat suivant, `Maj` + `Entrée` au précédent.',
          'Sans rien écrire, choisissez un type, une couleur ou une étiquette. Le nombre d’objets est affiché à côté.',
          'La liste du bas réunit les objets trouvés. Cliquez-en un pour y aller.',
        ] },
        { title: 'Agir sur les résultats', lines: [
          '« Tout sélectionner » les prend d’un coup, pour les colorer, les déplacer ou les supprimer.',
          '« Remplacer du texte » change un mot, dans un objet ou dans tous.',
        ] },
      ],
      see: ['etiquettes', 'vue'],
    },
    {
      id: 'historique', title: 'Annuler et retrouver une version', icon: 'history', also: 'erreur défaire restaurer sauvegarde récupérer supprimé corbeille version',
      summary: 'Le tableau s’enregistre tout seul. Vous pouvez revenir sur vos gestes, ou sur un état plus ancien.',
      parts: [
        { title: 'Annuler', lines: [
          '`Mod` + `Z` annule votre dernier geste, `Mod` + `Maj` + `Z` le rétablit. Le travail des autres ne bouge pas.',
          'Vous pouvez remonter 50 gestes, tant que la page reste ouverte.',
        ] },
        { title: 'Revenir plus loin', lines: [
          '« Historique », dans « Options du tableau », montre les dernières modifications.',
          '« Suppressions récupérables » rend un objet supprimé depuis moins de 30 minutes.',
          'Une version se garde toute seule pendant le travail, au plus une par heure, pendant 90 jours. « Enregistrer une version » en garde une sous un nom.',
          'Une version s’ouvre en aperçu et se compare au tableau actuel. « Restaurer en copie privée » l’ouvre dans un nouveau tableau, sans toucher au tableau actuel.',
        ] },
      ],
      who: 'Récupérer un objet demande de pouvoir modifier. Les versions reviennent au propriétaire.',
      see: ['personnes', 'tableaux'],
    },
  ] },
  { title: 'Travailler à plusieurs', topics: [
    {
      id: 'partage', title: 'Partager un tableau', icon: 'share', also: 'inviter collaborer travailler ensemble accès droit rôle lien éditeur lecteur lecture visiteur mail équipe',
      summary: 'Donnez à chaque personne le rôle dont elle a besoin.',
      parts: [
        { title: 'Inviter', lines: [
          'Dans « Partager », ouvrez « Options avancées », choisissez un rôle, puis « Créer un lien d’invitation ».',
          'Ce lien sert une seule fois, dans les 24 heures. Créez-en un par personne.',
          '« Copier le lien privé » donne l’adresse du tableau : elle n’ouvre qu’aux personnes qui ont déjà un accès.',
          'Une personne sans accès qui suit ce lien peut vous en demander un : la demande apparaît dans « Partager ».',
        ] },
        { title: 'Les rôles', lines: [
          'Le propriétaire modifie, anime et gère les accès.',
          'L’éditeur ajoute et modifie des objets.',
          'Le commentateur lit et commente.',
          'Le lecteur lit, et peut voter ou répondre à une activité.',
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
          'Survolez un portrait pour voir les autres options : l’amener à vous ou lui proposer de vous suivre.',
        ] },
        { title: 'Rassembler', lines: [
          '« Personnes » donne la liste complète, avec le rôle de chacun.',
          '« Demander à être suivi », au même endroit, le propose à tout le monde.',
          '« Rassembler les participants ici », dans « Animer », amène tout le monde sur votre vue.',
        ] },
        { title: 'Les curseurs', lines: [
          'Dans « Options du tableau », « Affichage » : « Afficher les curseurs » pour ceux des autres, « Partager mon curseur » pour le vôtre.',
          '`,` ouvre une bulle à côté de votre curseur : écrivez, tout le monde la lit.',
        ] },
      ],
      who: 'Rassembler tout le monde revient au propriétaire du tableau.',
      see: ['partage', 'presentation'],
    },
    {
      id: 'commentaires', title: 'Commentaires', icon: 'comment', also: 'discussion répondre mention notification résoudre fil arobase',
      summary: 'Discutez à propos d’un objet sans écrire dessus.',
      parts: [
        { title: 'Commenter', lines: [
          'Sélectionnez un objet, ouvrez « Commentaires », écrivez, puis « Publier ». Une bulle reste accrochée à l’objet.',
          'Sans sélection, le commentaire porte sur tout le tableau.',
          'Tapez @ et un nom pour prévenir une personne.',
        ] },
        { title: 'Suivre les échanges', lines: [
          '« Commentaires », en haut, réunit tous les fils du tableau. Un clic sur une bulle ouvre ceux de son objet.',
          '« Résoudre » ferme un fil qui a trouvé sa réponse. « Rouvrir » le ramène.',
          '« Suivre le fil » vous prévient des réponses.',
        ] },
      ],
      who: 'Le lecteur lit les commentaires sans pouvoir en écrire.',
      see: ['reactions', 'partage'],
    },
    {
      id: 'reactions', title: 'Réactions', icon: 'react', also: 'emoji applaudir pouce cœur avis',
      summary: 'Donnez votre avis d’un geste, sans interrompre personne.',
      parts: [{ title: 'Réagir', lines: [
        '« Réagir », en bas, fait monter un emoji que tout le monde voit quelques secondes.',
        '« Réactions du post-it », dans la barre d’un post-it, en laisse une dessus, avec un compteur. Cliquez le compteur pour ajouter ou retirer la vôtre.',
      ] }],
      who: 'Le lecteur voit les réactions sans pouvoir en ajouter.',
      see: ['commentaires', 'vote'],
    },
  ] },
  { title: 'Animer un atelier', topics: [
    {
      id: 'atelier', title: 'Préparer un atelier', icon: 'workshop', also: 'animer animation facilitateur groupes sous-groupes participants limiter outils',
      summary: '« Animer », en haut du tableau, réunit ce qui sert à conduire une séance.',
      parts: [
        { title: 'Avant de commencer', lines: [
          '« Verrouillage » fixe le décor pour que personne ne le déplace.',
          '« Outils des participants » ne laisse aux autres que les outils utiles à la séance.',
          '« Vue de départ », dans « Options du tableau » puis « Affichage », choisit ce que l’on voit en arrivant.',
        ] },
        { title: 'Pendant', lines: [
          '« Minuteur », « Vote », « Mode privé » et « Activités » se lancent quand vous en avez besoin.',
          '« Groupes d’atelier » répartit les personnes dans des zones, une par groupe.',
          '« Rassembler les participants ici » amène tout le monde sur votre vue.',
        ] },
      ],
      who: 'Le propriétaire dispose de tout. Un éditeur ne voit que ce qu’il peut lancer.',
      see: ['minuteur', 'vote', 'mode-prive', 'verrou'],
    },
    {
      id: 'minuteur', title: 'Minuteur', icon: 'clock', also: 'temps durée compte à rebours son chronomètre',
      summary: 'Un compte à rebours que tout le monde voit en haut du tableau.',
      parts: [{ title: 'S’en servir', lines: [
        'Dans « Animer », ouvrez « Minuteur », choisissez une durée, puis « Démarrer le minuteur ». Deux heures au plus.',
        'Un clic sur le compte à rebours permet d’ajouter une minute, de mettre en pause ou d’arrêter.',
        'Chaque personne choisit son propre « Son de fin », ou aucun.',
      ] }],
      who: 'Le propriétaire du tableau règle le minuteur.',
      see: ['atelier', 'vote'],
    },
    {
      id: 'vote', title: 'Vote', icon: 'vote', also: 'voter choisir prioriser classement résultats décision anonyme',
      summary: 'Chacun place ses voix sur les objets du tableau. Le classement arrive à la fin.',
      parts: [
        { title: 'Le lancer', lines: [
          'Dans « Animer », ouvrez « Vote » : un nom, le nombre de votes par personne, puis « Lancer le vote ».',
          'Sélectionnez d’abord des objets ou une zone pour ne faire voter que sur eux.',
        ] },
        { title: 'Voter', lines: [
          'Cliquez un objet pour lui donner une voix, `Maj` + clic pour la reprendre. Au doigt, touchez, ou appuyez longuement pour retirer.',
          '« Voter depuis une liste » fait la même chose au clavier.',
        ] },
        { title: 'Lire le résultat', lines: [
          'Le vote est anonyme. Le classement s’affiche à la fin, sur le tableau et dans une liste.',
          'Avec moins de trois votants, il n’est pas gardé : il révélerait les choix de chacun.',
          '« Résultats des votes », dans « Animer », retrouve les votes précédents.',
        ] },
      ],
      who: 'Le propriétaire lance le vote. Tout le monde peut voter, lecteurs compris.',
      see: ['atelier', 'reactions'],
    },
    {
      id: 'mode-prive', title: 'Mode privé', icon: 'mask', also: 'caché secret masquer brainstorming silence révéler anonyme',
      summary: 'Chacun écrit ses post-it sans voir ceux des autres. Tout apparaît ensemble à la fin.',
      parts: [
        { title: 'Le lancer', lines: [
          'Dans « Animer », ouvrez « Mode privé », décidez si les auteurs seront affichés à la fin, puis « Lancer le mode privé ».',
        ] },
        { title: 'Écrire en privé', lines: [
          'Posez vos post-it comme d’habitude, 20 au plus : personne d’autre ne les lit.',
          'Ceux des autres apparaissent comme des papiers vides.',
          '« Mes post-it en liste » réunit les vôtres, pour les relire ou les écrire au clavier.',
        ] },
        { title: 'Révéler', lines: [
          '« Tout révéler » montre tous les post-it en même temps. « Révéler les miens » ne montre que les vôtres, si cela a été permis.',
        ] },
      ],
      who: 'Il faut pouvoir modifier le tableau pour écrire en privé.',
      see: ['atelier', 'post-it'],
    },
    {
      id: 'activites', title: 'Activités : sondage, quiz, nuage de mots', icon: 'quiz', also: 'question réponse échelle matrice classement participation',
      summary: 'Posez une question à tout le monde, puis comparez les réponses.',
      parts: [{ title: 'En ouvrir une', lines: [
        'Dans « Animer », ouvrez « Activités », puis « Créer une activité » : sondage, quiz, nuage de mots, échelle, classement, matrice ou texte libre.',
        '« Démarrer l’activité » l’ouvre aux participants, une seule à la fois. « Clore l’activité » arrête les réponses.',
        'Les résultats paraissent ensuite, sans nom.',
      ] }],
      who: 'Tout le monde peut répondre, lecteurs compris.',
      see: ['vote', 'presentation'],
    },
    {
      id: 'presentation', title: 'Présenter', icon: 'present', also: 'diapositive plein écran projeter ordre plan notes diaporama',
      summary: 'Les zones du tableau deviennent des pages, dans l’ordre que vous choisissez.',
      parts: [
        { title: 'Présenter', lines: [
          '« Présenter » montre la première zone en grand. `→` et `←` passent de l’une à l’autre, `Échap` termine.',
          'Personne d’autre ne la voit. « Lancer une présentation commune », dans « Animer », propose à toutes les personnes présentes de la suivre.',
        ] },
        { title: 'Préparer', lines: [
          '« Ordre de présentation », dans « Options du tableau » puis « Vues et présentation », classe les zones et retire celles à ne pas montrer.',
          '« Notes du présentateur » garde un texte que vous seul voyez.',
        ] },
        { title: 'Suivre un plan', lines: [
          '« Plan de présentation », en haut, garde la liste des étapes d’une séance : des post-it, des textes ou des zones.',
          'Ajoutez-en une au clic droit, avec « Ajouter à ». Un clic sur une étape y amène la vue.',
        ] },
      ],
      who: 'Tout le monde peut présenter sur son écran. Lancer une présentation commune demande de pouvoir modifier.',
      see: ['zones', 'laser', 'exporter'],
    },
    {
      id: 'laser', title: 'Pointeur laser', icon: 'laser', also: 'montrer pointer attirer attention',
      summary: 'Une traînée de lumière qui montre quelque chose, puis s’efface.',
      parts: [{ title: 'S’en servir', lines: [
        'Maintenez `H` et déplacez la souris : les autres voient la traînée.',
        '« Pointeur laser », dans « Animer », le garde allumé. Le bouton existe aussi pendant une présentation.',
      ] }],
      see: ['presentation', 'personnes'],
    },
  ] },
  { title: 'Exporter et régler', topics: [
    {
      id: 'exporter', title: 'Exporter', icon: 'export', also: 'télécharger enregistrer imprimer pdf png svg powerpoint csv json visio image',
      summary: 'Emportez le tableau dans le format qu’il vous faut.',
      parts: [
        { title: 'Tout le tableau', lines: [
          'Dans « Options du tableau », ouvrez « Exporter » : PNG, PDF, PowerPoint, SVG ou CSV.',
          '« Exporter les zones en PDF » et « Exporter les zones en PowerPoint » font une page par zone.',
          '« Exporter en PowerPoint modifiable » garde des textes et des formes que l’on peut retoucher.',
        ] },
        { title: 'Une partie', lines: [
          'Au clic droit sur une sélection, « Télécharger » en fait une image PNG ou SVG.',
          'Dans « Options du tableau », « Exporter » propose aussi la sélection en CSV, en Mermaid ou en Visio.',
        ] },
        { title: 'Garder ou transférer', lines: [
          '« Exporter le tableau (JSON) » fait un fichier que l’accueil sait reprendre.',
        ] },
      ],
      see: ['importer', 'zones'],
    },
    {
      id: 'affichage', title: 'Régler l’affichage', icon: 'view', also: 'grille fond sombre nuit thème couleur souris pavé tactile molette limite préférence',
      summary: 'Le fond est commun à toute l’équipe. La grille, les guides et la souris ne concernent que vous.',
      parts: [
        { title: 'Le tableau', lines: [
          'Dans « Options du tableau », « Affichage » puis « Apparence du tableau » : le fond, les limites de l’espace de travail et la grille.',
          'Au même endroit, « Aligner sur les autres objets » montre des traits quand un objet s’aligne avec ses voisins.',
          '« Afficher la grille » et « Aligner sur la grille » se trouvent aussi au clic droit dans le vide. L’alignement demande une grille affichée.',
        ] },
        { title: 'La souris et le pavé tactile', lines: [
          'Dans « Options du tableau », « Navigation » choisit ce que font la molette et le glisser dans le vide.',
        ] },
      ],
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
          '`Mod` + `/` : trouver n’importe quelle action par son nom.',
        ] },
        { title: 'Bon à savoir', lines: [
          'Avec un post-it, une forme ou un texte sélectionné, une lettre s’écrit dedans. `Échap` rend les lettres aux outils.',
          'Le nom d’un bouton rappelle son raccourci quand vous le survolez.',
          'La liste sur le tableau ne montre que ce que votre rôle permet, et elle a sa propre recherche.',
        ] },
      ],
      see: ['accessibilite', 'ecran'],
    },
    {
      id: 'accessibilite', title: 'Au clavier et avec un lecteur d’écran', icon: 'access', also: 'accessibilité aveugle malvoyant nvda voiceover jaws annonce contraste description',
      summary: 'Un tableau se parcourt et se modifie sans souris.',
      parts: [
        { title: 'Parcourir', lines: [
          '`Alt` + `=` place le focus sur le tableau.',
          '`Alt` + `→` ou `←` sélectionne l’objet suivant ou précédent. `Alt` + `D` dit alors lequel c’est.',
          '`Alt` + `↓` ou `↑` va au premier objet d’un autre type : du premier post-it au premier texte, par exemple.',
          '`Alt` + `H` entre dans une zone ou un groupe, `Alt` + `Maj` + `H` en sort.',
          '`Alt` + `R` change l’ordre de lecture : par calque, par position ou par création.',
        ] },
        { title: 'Écouter', lines: [
          '`Alt` + `I` compte les objets du tableau, type par type. `Alt` + `D` annonce le type et le début du texte de l’objet sélectionné, `Alt` + `C` le texte entier.',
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
          '« Plus d’actions pour la sélection », dans la barre de l’objet, remplace le clic droit.',
        ] },
        { title: 'Les commandes', lines: [
          'En bas : « Post-it », « Dessiner », « Photo », « Texte » et les formes. « Plus d’outils » contient le reste.',
          '« Post-it » en pose un, prêt à écrire. Un appui long sur ce bouton propose les couleurs et les formats.',
          '« Photo » prend une photo ou en choisit une, et la pose sur le tableau.',
          '« Plus de commandes », en haut à droite, réunit l’animation, la présentation, les commentaires, les personnes et l’aide.',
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
