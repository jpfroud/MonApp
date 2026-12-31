import { language, sentence, t } from '../i18n/text.ts';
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
const written: readonly { title: string; topics: readonly HelpTopic[] }[] = [
  { title: t('Débuter'), topics: [
    {
      id: 'tableaux', title: t('Créer et retrouver ses tableaux'), icon: 'boards', also: t('accueil salon favoris dossier archiver supprimer dupliquer renommer quitter partir organisation espaces couverture description compte déconnexion session'),
      summary: t('Tous vos tableaux se trouvent sur la page d’accueil, avec ceux que l’on partage avec vous.'),
      parts: [
        { title: t('Créer'), lines: [
          t('« Nouveau tableau » demande un nom et un emplacement, puis ouvre le tableau.'),
          t('La flèche à côté propose « Nouveau salon » et « Importer ». Un premier salon demande de créer d’abord une organisation.'),
        ] },
        { title: t('Retrouver'), lines: [
          t('La recherche du haut propose les tableaux et les salons pendant que vous écrivez. `Entrée` cherche aussi dans les textes et les commentaires ; les résultats se resserrent sur un espace de travail ou sur un propriétaire.'),
          t('« Récents » montre les tableaux ouverts depuis ce navigateur. L’étoile d’un tableau le garde dans « Favoris ».'),
        ] },
        { title: t('Ranger'), lines: [
          t('Un salon réunit les tableaux d’une équipe et leurs accès. « Accès et réglages », en haut du salon, y ajoute les membres de l’organisation. Tout membre de l’espace crée ses salons et peut y écrire. L’administration de l’espace peut se le réserver : « Ce que les membres peuvent faire », dans son partage.'),
          t('Le menu … d’un tableau sert à le renommer, le dupliquer, gérer ses accès ou l’archiver. Il peut aussi changer de salon, et passer dans un autre de vos espaces : un aperçu dit d’abord qui gagne ou perd l’accès.'),
          t('`Mod` + clic sélectionne plusieurs tableaux, `Maj` + clic prend tout l’intervalle. Vous pouvez alors les mettre en favoris ou télécharger leurs sauvegardes. `Échap` quitte la sélection.'),
          t('Sur le tableau, « Options du tableau » donne « Informations » : qui, quand et où. « Informations du tableau », au même endroit, permet de le décrire. « Couverture du tableau », dans les « Réglages du tableau », rubrique « Affichage », choisit son image.'),
        ] },
        { title: t('Plusieurs espaces de travail'), lines: [
          t('Le nom de l’espace, à gauche, ouvre un menu pour en changer. « Voir mes espaces » les liste tous, avec votre rôle, et de quoi les ouvrir, les gérer ou les quitter.'),
          t('Si des espaces sont ouverts aux autres comptes, « Espaces à rejoindre » les montre au même endroit : entrez, ou demandez à entrer. Pour ouvrir le vôtre, allez dans « Administration de l’espace », « Membres », « Rejoindre l’espace ».'),
        ] },
        { title: t('Archiver ou quitter'), lines: [
          t('Un tableau archivé disparaît pour tout le monde et attend 90 jours dans « Tableaux archivés », ou sous « Archivés » dans son salon. Hors d’un salon, il redevient privé une fois restauré.'),
          t('« Quitter le tableau », dans le menu …, vous retire d’un tableau que l’on partage avec vous. Vos objets y restent. Pour y revenir, il faudra qu’on vous rende l’accès.'),
          t('Un accès reçu par un salon ou un groupe ne se quitte pas ainsi : Canevif vous dit alors à qui demander de le retirer.'),
        ] },
        { title: t('Votre compte'), lines: [
          t('« Mon compte », en haut à droite, contient « Réglages du compte » : votre nom, votre mot de passe, la souris ou le pavé tactile, les notifications et vos espaces, une page pour chacun. « Gérer mes sessions » ferme celles que vous avez laissées ouvertes ailleurs. Sur un tableau, « Mon profil » change votre nom sans le quitter. La page d’une personne montre vos tableaux en commun : cliquez sur l’avatar d’une tuile, puis sur « Voir ses tableaux ». « Se déconnecter » est au même endroit.'),
        ] },
      ],
      who: t('Renommer, dupliquer, déplacer, archiver et choisir la couverture reviennent au propriétaire du tableau. L’accès à un salon revient aux personnes qui administrent l’espace.'),
      see: ['partage', 'importer'],
    },
    {
      id: 'ecran', title: t('Se repérer sur un tableau'), icon: 'screen', also: t('interface menu barre bouton où débuter premiers pas tutoriel guide absent manque grisé impossible modifier lecture seule'),
      summary: t('Cinq groupes de commandes entourent le tableau. Sur un téléphone, les outils passent en bas.'),
      parts: [
        { title: t('Autour du tableau'), numbered: true, lines: [
          t('Le tableau : son nom, « Options du tableau », « Annuler », « Rétablir » et « Actions ».'),
          t('L’équipe : « Plan de présentation », « Présenter », « Commentaires », « Personnes », « Partager », « Aide » et « Mon compte ». « Animer » s’y ajoute pour les personnes qui animent.'),
          t('Les outils : sélectionner, déplacer la vue, puis tout ce qui s’ajoute.'),
          t('Les présents : « Réagir », qui est là, et inviter quelqu’un.'),
          t('La vue : « Tout afficher », « Vue d’ensemble », le zoom et « Mode concentration ».'),
        ] },
        { title: t('Sur un objet'), lines: [
          t('Un objet sélectionné montre une barre au-dessus de lui : couleur, texte, verrou et ce qui lui est propre.'),
          t('Un clic droit donne le reste : copier, organiser, télécharger, supprimer. Dans le vide, il ajoute du contenu, importe un fichier, annule le dernier geste ou verrouille des objets.'),
        ] },
        { title: t('Une commande introuvable'), lines: [
          t('`Mod` + `/` ouvre « Actions » : tapez ce que vous voulez faire, par exemple ajouter 10 post-it, ranger en ligne ou minuteur 5 minutes, puis `Entrée`. De 1 à 100 objets à la fois.'),
          t('« Lecture seule » ou « Commentaire », à côté du nom du tableau, veut dire que vous ne pouvez pas le modifier : les outils d’ajout et « Annuler » sont absents. « Partager » permet de demander un autre rôle.'),
          t('Pendant un atelier, les personnes qui animent peuvent aussi retirer des outils aux autres.'),
        ] },
        { title: t('Les premiers gestes'), lines: [
          t('« Guide de démarrage », dans « Aide », les montre un par un sur votre tableau, si vous pouvez le modifier.'),
        ] },
        { title: t('Plus de place'), lines: [
          t('« Mode concentration », ou `Maj` + `F`, ne laisse que les outils les plus courants ; les autres passent dans « Plus d’outils ». `Échap` ramène le reste.'),
        ] },
      ],
      see: ['vue', 'clavier', 'telephone'],
    },
    {
      id: 'vue', title: t('Se déplacer et zoomer'), icon: 'move', also: t('bouger naviguer perdu molette pavé tactile agrandir réduire minimap carte main loupe 100 %'),
      summary: t('Un tableau dépasse souvent l’écran. Voici comment en faire le tour sans se perdre.'),
      parts: [
        { title: t('Se déplacer'), lines: [
          t('Maintenez `Espace` et glissez. Le bouton droit et celui du milieu font la même chose.'),
          t('« Déplacer la vue », ou `H` : chaque glisser déplace alors la vue. Un second clic, ou `V`, revient à la flèche.'),
          t('Sur un pavé tactile, glissez avec deux doigts. Sur un téléphone, un seul suffit.'),
          t('Sans rien de sélectionné, les flèches du clavier déplacent aussi la vue.'),
        ] },
        { title: t('Zoomer'), lines: [
          t('La molette zoome sous le pointeur. Sur un pavé tactile, pincez, ou faites `Mod` + défilement. Au clavier, `+` et `−`.'),
          t('Maintenez `Z` et entourez ce que vous voulez voir de près.'),
          t('« Tout afficher », ou `0`, montre tout le contenu, et `Alt` + `2` la sélection. Un clic sur le pourcentage propose des niveaux de zoom. Quand la vue ne montre plus aucun objet, « Cadrer le contenu » y ramène.'),
          t('Maintenez `X` et survolez un objet : il s’agrandit sur place comme sous une loupe, sans changer la vue.'),
        ] },
        { title: t('La mini-carte'), lines: [
          t('« Vue d’ensemble » ouvre une carte du tableau, avec la couleur de chaque objet.'),
          t('La partie claire est ce que vous voyez : glissez-la, ou cliquez ailleurs sur la carte pour y aller.'),
          t('Sur un téléphone, ouvrez-la par « Plus de commandes », « Aide », « Trouver une action », puis « Afficher la vue d’ensemble ».'),
        ] },
      ],
      see: ['affichage', 'personnes'],
    },
  ] },
  { title: t('Ajouter'), topics: [
    {
      id: 'post-it', title: t('Post-it'), icon: 'note', also: t('postit note idée papier sticky série couleur carré rond'),
      summary: t('Une idée par papier : écrivez, choisissez une couleur, puis rapprochez ce qui va ensemble.'),
      parts: [
        { title: t('En poser un'), lines: [
          t('Double-cliquez dans le vide et écrivez.'),
          t('Ou ouvrez « Post-it », ou `N`, puis cliquez une couleur. Glissez-la pour choisir l’endroit.'),
          t('Le volet propose trois formats : « Carré », « Rectangle » et « Rond ».'),
          t('Le bouton « Post-it » se glisse aussi vers le tableau : il pose le dernier format choisi.'),
        ] },
        { title: t('En écrire plusieurs'), lines: [
          t('Dans un post-it écrit, `Tab` ouvre le suivant à côté. Dans une liste, il change le niveau.'),
          t('« Post-it en série », dans « Plus d’outils », crée un post-it par ligne, ou par cellule copiée d’un tableur.'),
          t('Vous pouvez aussi coller ces lignes sur le tableau : « Options de collage » propose des post-it, un tableau ou des paragraphes.'),
        ] },
        { title: t('Le modifier'), lines: [
          t('Sélectionnez-le et tapez : le texte s’ajoute à la fin. Un clic de plus dans le texte y place le curseur, un double-clic prend un mot.'),
          t('Tirez un coin pour l’agrandir ou le réduire : il garde ses proportions et son texte suit.'),
          t('La taille du texte s’adapte au papier tant que vous ne la réglez pas. Si le texte choisi plus grand déborde, il s’estompe en bas et « Taille automatique » le remet entier.'),
          t('« Passer au croquis », au clic droit, permet de dessiner sur le papier. Le croquis remplace le texte ; « Revenir au texte » fait l’inverse.'),
          t('« Vider le contenu », au clic droit, efface aussi la taille et le style choisis. La couleur du papier reste.'),
        ] },
      ],
      see: ['style', 'etiquettes', 'reactions'],
    },
    {
      id: 'texte', title: t('Texte'), icon: 'text', also: t('titre paragraphe écrire police gras italique surligner surlignage fluo liste puces lien'),
      summary: t('Un titre pour structurer, un paragraphe pour en dire plus.'),
      parts: [
        { title: t('En ajouter'), lines: [
          t('Ouvrez « Texte », ou `T`, puis cliquez « Titre » ou « Paragraphe », ou glissez-le à l’endroit voulu.'),
          t('Double-cliquez un texte pour l’écrire. `Échap` termine.'),
        ] },
        { title: t('Mettre en forme'), lines: [
          t('`Mod` + `B`, `I` ou `U` met en gras, en italique ou souligne les mots choisis.'),
          t('`Mod` + `Maj` + `H` les surligne, ou enlève leur surlignage. « Format du texte » propose cinq couleurs.'),
          t('Un tiret, ou `1.`, suivi d’un espace commence une liste. `Tab` et `Maj` + `Tab` changent de niveau.'),
          t('Dans la barre de l’objet, « Format du texte » donne la police, le style et les listes. L’alignement, le lien et la taille sont à côté.'),
        ] },
      ],
      see: ['style', 'contenus'],
    },
    {
      id: 'formes', title: t('Formes'), icon: 'shapes', also: t('rectangle cercle ellipse carré losange triangle organigramme bpmn processus schéma diagramme tourner rotation pivoter'),
      summary: t('Des formes simples, et celles d’un organigramme ou d’un processus de travail.'),
      parts: [
        { title: t('En ajouter'), lines: [
          t('Ouvrez « Formes et connecteurs » : un clic pose la forme au centre, un glisser choisit l’endroit.'),
          t('« Rechercher une forme » la trouve par son nom. Les familles « Organigramme », « Bulles, flèches et bannières », « Processus BPMN » et « Infrastructure » se déplient.'),
          t('`R` ou `O`, puis un glisser dans le vide, trace un rectangle ou une ellipse à la bonne taille.'),
        ] },
        { title: t('La modifier'), lines: [
          t('Tirez un coin pour changer sa taille. Pour tourner une forme, une image, un croquis ou un groupe à la souris, placez le pointeur juste au-dehors d’un coin : il devient une flèche courbe. Maj arrête l’objet tous les 15 degrés.'),
          t('Sélectionnez-la et tapez pour écrire dedans.'),
          t('« Changer de type » la remplace par une autre forme, un paragraphe ou un post-it, sans perdre le texte ; plusieurs objets choisis changent ensemble. Un post-it qui devient une forme perd ses étiquettes, que l’annulation rend, et ses réactions, après confirmation.'),
          t('Plusieurs formes choisies s’étirent ensemble, par un coin ou par le milieu d’un côté : `Maj` garde les proportions. Un post-it parmi elles les garde toujours.'),
        ] },
      ],
      see: ['fleches', 'carte-mentale'],
    },
    {
      id: 'fleches', title: t('Flèches et liens'), icon: 'arrows', also: t('connecteur relier trait ligne schéma'),
      summary: t('Un connecteur tient deux objets : quand l’un bouge, le trait suit.'),
      parts: [
        { title: t('Relier deux objets'), lines: [
          t('Sélectionnez un objet, puis tirez un des quatre points qui l’entourent jusqu’à un autre objet.'),
          t('Lâché dans le vide, le trait propose de créer l’objet qui manque.'),
          t('Un clic sur un de ces points crée le même objet, vide, de ce côté, déjà relié. Au clavier : `Alt` + `Maj` et une flèche.'),
          t('Maintenez `C` et glissez d’un objet à l’autre pour en relier plusieurs à la suite.'),
          t('Sur un tableau, lâchez le trait dans une cellule : il la suit quand les lignes et les colonnes changent. Sur un point du bord, il tient le tableau entier.'),
          t('Une zone, un objet verrouillé ou une idée de carte mentale n’ont pas ces points. Ailleurs, vérifiez « Points de connexion », en bas de « Formes et connecteurs ».'),
        ] },
        { title: t('Tracer librement'), lines: [
          t('« Ligne », « Flèche droite », « Connecteur coudé » et « Connecteur courbe » se tracent d’un glisser, avec ou sans objet au bout.'),
        ] },
        { title: t('Le régler'), lines: [
          t('La barre du trait change « Trajet », ses deux bouts, « Style du trait » et l’épaisseur.'),
          t('Double-cliquez le trait pour écrire dessus.'),
          t('Un trait coudé se façonne à la main : tirez l’un de ses segments, ou poussez-le avec les flèches du clavier. Tiré au-delà de l’objet, le trait change de côté.'),
          t('Tirez un bout pour l’attacher ailleurs, même entre deux points du bord. « Tracé automatique » rend au trait son premier dessin.'),
        ] },
      ],
      see: ['formes', 'carte-mentale'],
    },
    {
      id: 'dessin', title: t('Dessin à main levée'), icon: 'pen', also: t('crayon stylo surligneur gomme effacer tracé croquis'),
      summary: t('Crayon, marqueur, surligneur et gomme, dans une barre qui remplace les autres le temps du dessin.'),
      parts: [
        { title: t('Dessiner'), lines: [
          t('« Dessiner », ou `D`, ouvre la barre du dessin. « Terminer le dessin » ou `Échap` la referme.'),
          t('Choisissez « Crayon », « Marqueur » ou « Surligneur », puis la couleur et l’épaisseur. Votre dernière pointe revient à la prochaine ouverture.'),
          t('Les traits tracés avant de terminer forment un seul croquis : il se déplace, s’agrandit et se copie d’un bloc. « Dissocier », au clic droit, rend les traits.'),
          t('Avec le crayon, « Réglages du dessin » propose « Convertir les tracés réguliers en formes » : un rond ou un carré dessiné à la main devient net.'),
        ] },
        { title: t('Corriger'), lines: [
          t('La gomme efface ce qu’elle touche. « Réglages de la gomme » propose trois épaisseurs, ou « Trait entier ».'),
          t('Un tracé se sélectionne, se déplace, se colore et se supprime comme un autre objet.'),
        ] },
      ],
      see: ['formes', 'style'],
    },
    {
      id: 'images', title: t('Images, vidéos et fichiers'), icon: 'image', also: t('photo pdf vidéo pièce jointe glisser déposer rogner recadrer emoji émoji smiley gif texte de remplacement'),
      summary: t('Illustrez le tableau, ou gardez-y les documents dont l’équipe a besoin.'),
      parts: [
        { title: t('Ajouter une image'), lines: [
          t('Glissez-la depuis votre ordinateur sur le tableau, ou collez-la avec `Mod` + `V`.'),
          t('Ou ouvrez « Images », puis « Importer une image ». « Déjà sur ce tableau » reprend une image déjà posée.'),
          t('L’onglet « Émojis » les propose tous, avec une teinte de peau au choix. Cherchez-les par leur nom, en français ou en anglais. Un émoji posé reste net quand vous l’agrandissez. Dessins : Twemoji, licence CC BY 4.0.'),
          t('Une image pèse 12 Mo au plus. Jusqu’à six images ajoutées ensemble se posent côte à côte.'),
          t('Un dessin SVG devient une image nette, même de près. Un GIF bouge ; le bouton en haut à gauche de l’image l’arrête, pour vous seul. Trop lourd, il devient fixe.'),
        ] },
        { title: t('Ajouter un fichier'), lines: [
          t('Glissez un ou plusieurs fichiers depuis l’ordinateur, collez-les, ou choisissez « Fichier de l’ordinateur » dans « Importer ». Chacun devient une tuile, à l’endroit choisi.'),
          t('Types acceptés : PDF, Word, Excel, PowerPoint, OpenDocument, TXT, CSV, Markdown, ZIP, MP3, WAV, M4A, MP4 et WebM. 8 Mo au plus par fichier, 50 fichiers et 40 Mo par tableau.'),
          t('Double-cliquez sur la tuile pour lire un PDF ou écouter un son. Un autre fichier se télécharge.'),
          t('« Extraire les pages », dans la barre d’un PDF, pose à sa droite toutes les pages ou celles que vous choisissez, 30 au plus. `Mod` + `Z` les retire toutes.'),
          t('Un document avec macros est refusé, comme les anciens formats DOC, XLS et PPT. Canevif ne recherche pas les virus.'),
          t('Supprimer une tuile garde le fichier. « Fichiers du tableau », dans « Importer », montre la liste complète et permet de le retirer.'),
          t('Pour changer un fichier Word ou Excel en objets modifiables, passez par sa ligne dans « Importer ».'),
        ] },
        { title: t('Régler une image'), lines: [
          t('Dans sa barre, « Recadrer l’image » ne garde que la partie utile : tirez les poignées, `Maj` garde les proportions. `Entrée` ou un clic à côté valide, `Échap` annule. Une image animée ne se recadre pas.'),
          t('Double-cliquez-la pour la voir en grand.'),
          t('« Ajouter une légende », au même endroit, contient aussi sa « Description », que les lecteurs d’écran liront.'),
          t('Au clic droit, « Ajouter du contenu » puis « Remplacer l’image » en choisit une autre : elle garde sa place et sa taille.'),
        ] },
      ],
      see: ['icones', 'importer', 'accessibilite'],
    },
    {
      id: 'icones', title: t('Icônes'), icon: 'icons', also: t('pictogramme symbole dessin logo'),
      summary: t('Des pictogrammes à la couleur de votre choix, pour repérer une idée d’un coup d’œil.'),
      parts: [{ title: t('En ajouter'), lines: [
        t('Ouvrez « Icônes » et écrivez un mot dans « Rechercher un pictogramme » : idée, équipe, risque… `Entrée` pose la première icône trouvée.'),
        t('Sans rien écrire, vous voyez les « Courantes », puis toutes les autres, rangées par catégorie.'),
        t('Cliquez une icône pour la poser au centre, ou glissez-la à l’endroit voulu.'),
      ] }, { title: t('Sa couleur'), lines: [
        t('« Couleur du pictogramme », en haut du volet, vaut pour les prochaines. Celle d’une icône déjà posée se change dans sa barre.'),
      ] }],
      see: ['images'],
    },
    {
      id: 'zones', title: t('Zones'), icon: 'area', also: t('cadre section regrouper entourer colonne partie page diapositive grille planificateur kanban état avancement suivi'),
      summary: t('Une zone délimite une partie du tableau. Ce qu’elle contient se déplace avec elle.'),
      parts: [
        { title: t('En créer une'), lines: [
          t('Dans « Tableaux et zones », prenez « Zone ». Pour des post-it rangés tout seuls, choisissez ensuite « Disposition de la zone » dans sa barre, puis la grille.'),
          t('Ou appuyez sur `F` et entourez les objets à réunir.'),
          t('Ou sélectionnez des objets : au clic droit, « Ajouter à » puis « Zone » les entoure.'),
          t('Une zone posée ou tracée attend aussitôt son titre ; `Entrée` le termine. Un double-clic dessus permet de le changer.'),
          t('Pour en refaire une pareille, mais vide : au clic droit, « Dupliquer la zone sans son contenu ». Ou maintenez `Alt` + `Maj` et glissez-la.'),
        ] },
        { title: t('La remplir'), lines: [
          t('Glissez un objet dedans : il en fait partie. Sortez-le pour l’en détacher.'),
          t('Une carte mentale y entre tout entière, et la suit. Si un nœud dépasse, elle reste dehors.'),
          t('« Disposition de la zone », dans sa barre, passe d’une disposition libre à une grille, et inversement. Les post-it se rangent, les autres objets restent dessous.'),
          t('Une forme, une carte mentale ou une autre zone lâchées dans une grille se posent sous les post-it, et la grille s’agrandit.'),
          t('Dans une grille, la copie d’un post-it se range après l’original, et les autres se resserrent quand vous en supprimez un.'),
          t('Quand vous supprimez une zone, libre ou en grille, vous choisissez de garder son contenu ou non.'),
        ] },
        { title: t('Suivre un travail avec un planificateur'), lines: [
          t('Dans « Tableaux et zones », « Planificateur » pose trois colonnes : à faire, en cours et fait. Double-cliquez dans une colonne pour y ajouter un post-it.'),
          t('Glissez un post-it d’une colonne à l’autre : son étiquette prend le nom de la nouvelle. Renommez une colonne d’un double-clic sur son titre, et les étiquettes suivent.'),
          t('Choisissez le planificateur ou une colonne : « Ajouter une colonne » est dans la barre. Glissez une colonne par son titre pour changer l’ordre. « Titre et colonnes » ouvre à côté tous les noms.'),
          t('Le volet « Propriétés » règle aussi le titre, les noms et l’ordre des colonnes.'),
          t('Si vous supprimez une colonne en gardant son contenu, ses post-it se posent sous le planificateur.'),
        ] },
        { title: t('S’en servir'), lines: [
          t('Chaque zone devient une page des exports et, sans plan, une étape de la présentation, sauf si elle est placée dans une autre.'),
          t('Elle peut aussi former une étape du plan : au clic droit, « Ajouter à », puis « Plan de présentation ».'),
        ] },
      ],
      see: ['presentation', 'exporter'],
    },
    {
      id: 'lignes-colonnes', title: t('Tableau en lignes et colonnes'), icon: 'tables', also: t('cellule grille excel csv tableur fusionner figer masquer en-tête lien'),
      summary: t('Des lignes, des colonnes et des cellules où l’on écrit.'),
      parts: [
        { title: t('En créer un'), lines: [
          t('Dans « Tableaux et zones », cliquez « Tableau » ou glissez-le à l’endroit voulu.'),
          t('Copiez des cellules dans un tableur et collez-les ici : « Coller en tableau », dans « Options de collage », garde leur disposition.'),
          t('« Classeur Excel » et « Fichier CSV », dans « Importer », en font un à partir d’un fichier : 100 lignes et 26 colonnes au plus.'),
        ] },
        { title: t('Le remplir'), lines: [
          t('La première cellule attend déjà votre texte. `Tab` et les flèches passent à une autre.'),
          t('Cliquez le bord du tableau pour le sélectionner en entier.'),
        ] },
        { title: t('Le transformer'), lines: [
          t('« Lignes et colonnes », dans sa barre, en ajoute. Pour en retirer une, cliquez d’abord une de ses cellules.'),
          t('`Maj` + clic étend le choix à plusieurs cellules : « Fusionner les cellules » les réunit, et le fond peut ne changer que pour elles.'),
          t('Au clic droit dans une cellule, « Figer la première ligne » garde l’en-tête au bord de la vue. « Masquer la ligne » la retire sans rien effacer : « Afficher la ligne masquée » la rend.'),
          t('Une adresse web écrite dans une cellule devient un lien : cliquez dessus pour l’ouvrir.'),
          t('Lâchez un post-it, une image ou une forme sur une cellule : elle grandit autour, et l’objet suit ensuite le tableau, sa ligne et sa colonne. `Alt` + double-clic y ajoute un post-it. Pour l’en sortir, faites-le glisser dehors.'),
        ] },
      ],
      see: ['importer', 'contenus'],
    },
    {
      id: 'carte-mentale', title: t('Carte mentale'), icon: 'tree', also: t('mindmap branche arbre idée centrale nœud'),
      summary: t('Une idée au centre, et des branches qui en partent.'),
      parts: [
        { title: t('La faire pousser'), lines: [
          t('Cliquez « Carte mentale » et écrivez l’idée centrale.'),
          t('`Tab` ajoute une sous-idée et `Entrée` une idée au même niveau, pendant que vous écrivez ou sur l’idée choisie. Sur l’idée centrale, `Entrée` ajoute une sous-idée. `Maj` + `Entrée` va à la ligne.'),
          t('À la souris, survolez une idée : un « + » de chaque côté ajoute une sous-idée, et le petit « + » dessous une idée au même niveau.'),
          t('Sur une idée choisie, les flèches mènent à l’idée voisine.'),
        ] },
        { title: t('La réorganiser'), lines: [
          t('Déplacez une idée où vous voulez : ses sous-idées la suivent. `Maj` + une flèche la déplace au clavier.'),
          t('Sur l’idée centrale, « Disposition horizontale » et « Disposition verticale » rangent toute la carte.'),
          t('Le « − » sous une idée replie sa branche, pour vous seul ; elle le reste à votre prochaine visite. Cliquez le nombre pour la rouvrir.'),
          t('Supprimer une idée supprime aussi ses sous-idées. Une seule annulation les rend.'),
        ] },
      ],
      see: ['formes', 'fleches'],
    },
    {
      id: 'contenus', title: t('Cartes, documents, code et graphiques'), icon: 'cards', also: t('tâche kanban échéance responsable calendrier chronologie histogramme courbe secteur maquette copie liée'),
      summary: t('Des contenus plus riches, rangés dans « Plus d’outils ».'),
      parts: [
        { title: t('Ce que vous pouvez poser'), lines: [
          t('« Carte » : une tâche, avec un responsable, un état, une priorité et une échéance.'),
          t('« Document » : un texte long et mis en page, qui s’ouvre en grand.'),
          t('« Bloc de code » : un extrait de programme, à copier d’un clic.'),
          t('« Graphique » : des barres, une courbe ou des secteurs, à partir de quelques nombres.'),
          t('« Composants de maquette » : de quoi dessiner l’écran d’une application.'),
          t('« Copie liée » : un objet d’un autre tableau, tenu à jour. Seules les personnes qui ont accès à l’original la voient.'),
        ] },
        { title: t('Voir les cartes autrement'), lines: [
          t('Dans les « Réglages du tableau », rubrique « Vues et présentation » : « Vue Kanban » les range par état, « Chronologie du tableau » par date et « Table des cartes » en liste.'),
        ] },
      ],
      see: ['lignes-colonnes', 'texte'],
    },
    {
      id: 'etiquettes', title: t('Étiquettes'), icon: 'tag', also: t('tag mot-clé classer trier filtrer'),
      summary: t('Un mot-clé en couleur, à coller sur les post-it pour les classer.'),
      parts: [{ title: t('S’en servir'), lines: [
        t('Sélectionnez un ou plusieurs post-it, puis cliquez l’étiquette dans leur barre.'),
        t('« Nouvelle étiquette » en crée une, avec une couleur et, au choix, une icône. Celles du tableau sont proposées en dessous.'),
        t('Le menu ⋮ d’une étiquette la modifie ou la supprime, sur tout le tableau.'),
        t('La recherche du tableau retrouve les post-it d’une étiquette.'),
      ] }],
      see: ['recherche', 'post-it'],
    },
    {
      id: 'bibliotheque', title: t('Bibliothèque de contenu'), icon: 'library', also: t('modèle réutiliser garder conserver bloc composant recopier autre'),
      summary: t('Gardez ce que vous refaites souvent, et reposez-le sur n’importe quel tableau.'),
      parts: [
        { title: t('Garder un contenu'), lines: [
          t('Sélectionnez un ou plusieurs objets. Au clic droit, choisissez « Ajouter à », puis « Bibliothèque de contenu ».'),
          t('Donnez-lui un nom facile à retrouver.'),
          t('Les vidéos, les copies liées, les commentaires et les votes restent sur leur tableau.'),
        ] },
        { title: t('Le reposer'), lines: [
          t('Ouvrez « Bibliothèque de contenu » dans les outils. Un clic pose le contenu au centre de l’écran, un glisser à l’endroit choisi.'),
          t('Le menu ⋮ d’un contenu sert à le renommer ou à le retirer de la bibliothèque. Les copies déjà posées ne changent pas.'),
        ] },
      ],
      who: t('Votre bibliothèque est personnelle. Elle vous suit d’un tableau à l’autre, et personne d’autre ne la voit.'),
      see: ['modeles', 'selection', 'zones'],
    },
    {
      id: 'modeles', title: t('Modèles'), icon: 'boards', also: t('template gabarit exemple partir départ publier réutiliser trame canevas type'),
      summary: t('Partez d’un tableau déjà prêt, et publiez les vôtres.'),
      parts: [
        { title: t('Partir d’un modèle'), lines: [
          t('À l’accueil, ouvrez « Modèles », ou « Partir d’un modèle » dans la fenêtre « Nouveau tableau » : le modèle devient un nouveau tableau.'),
          t('Sur un tableau, ouvrez « Modèles » : premier outil de la barre, ou « Plus d’outils » sur un téléphone. Le modèle choisi se pose au centre de la vue. « Annuler » le retire en une fois.'),
          t('L’étoile d’un modèle le garde en tête, dans « Favoris ».'),
        ] },
        { title: t('Publier le vôtre'), lines: [
          t('Dans le menu du tableau, choisissez « Publier comme modèle », puis un nom, une catégorie, et qui le verra : vous, ou les membres de votre espace.'),
          t('Commentaires, votes, réactions, noms des participants, contenu masqué ou privé, vidéos et copies liées restent sur le tableau.'),
          t('Vérifiez vos textes et vos images avant de publier : un nom écrit sur le tableau est repris.'),
          t('Le menu ⋮ d’un modèle sert à le modifier ou à le retirer. Les tableaux déjà créés avec lui ne changent pas.'),
          t('Si le tableau d’origine devient réservé, son modèle est suspendu : personne ne s’en sert plus, et seul son auteur le voit. L’administration de l’espace n’en voit qu’une place prise, sans nom, et peut la libérer. Il revient quand la copie est de nouveau permise.'),
        ] },
      ],
      who: t('Chacun publie pour soi les tableaux qu’il peut copier. Pour l’espace, il faut en être membre, et modifier ce tableau de l’espace ou posséder ce tableau personnel. Un invité ne publie pas. Un modèle de l’espace se retire par son auteur ou un administrateur.'),
      see: ['bibliotheque', 'tableaux'],
    },
    {
      id: 'importer', title: t('Importer'), icon: 'import', also: t('fichier excel csv word pdf mermaid draw.io json powerpoint mural migration'),
      summary: t('Apportez ce qui existe déjà au lieu de le recopier.'),
      parts: [
        { title: t('Dans un tableau'), lines: [
          t('« Importer », dans les outils, accepte une image, un PDF, une vidéo, un classeur Excel, un fichier CSV et un document Word.'),
          t('« Diagramme Mermaid », « Page Draw.io » et « Organigramme CSV » reprennent un schéma fait ailleurs : il devient des formes et des liens que vous pouvez modifier.'),
          t('Une image se glisse aussi directement sur le tableau.'),
        ] },
        { title: t('Un tableau entier'), lines: [
          t('Sur l’accueil, la flèche à côté de « Nouveau tableau », puis « Importer », en crée un depuis un fichier Canevif, PowerPoint, Visio, Draw.io, PDF ou Mermaid.'),
        ] },
        { title: t('Venir de Mural'), lines: [
          t('Dans Mural, ouvrez le tableau, cliquez sur la flèche à droite de son titre, puis « Download mural ». Choisissez « PDF file », puis « Download ».'),
          t('Sur l’accueil, « Venir de Mural » reçoit ce fichier. Vous pouvez aussi le déposer n’importe où sur la page. L’aperçu montre le résultat, puis « Créer mon tableau » le crée, visible de vous seul.'),
          t('Post-it, textes, formes, flèches et zones redeviennent modifiables. Une image ou un dessin non reconnu reste une image, à sa place. Commentaires, votes et auteurs ne sont pas repris.'),
          t('Canevif ne se connecte jamais à Mural : le fichier est lu sur votre appareil. Il garde tout ce que le tableau montre, même sous un autre objet. Relisez avant de partager.'),
          t('Le résultat vous déçoit ? « Enregistrer le diagnostic » décrit la structure du fichier sans texte, image ni nom, pour accompagner un signalement.'),
          t('Votre organisation vous a remis un dossier d’extraction ? « Autres façons de faire », puis « Importer ce dossier ». Il reprend aussi les étiquettes, les commentaires et les résultats de vote.'),
          t('Le propriétaire d’un espace reprend tous les tableaux d’un coup : dans « Administration de l’espace », ouvrez « Venir de Mural ».'),
        ] },
      ],
      see: ['images', 'lignes-colonnes', 'exporter'],
    },
  ] },
  { title: t('Organiser'), topics: [
    {
      id: 'selection', title: t('Sélectionner, aligner et grouper'), icon: 'select', also: t('choisir objet plusieurs ranger distribuer espacer grille guide copier couper coller dupliquer supprimer effacer devant derrière ordre regrouper adresse url'),
      summary: t('Prenez plusieurs objets d’un coup, puis rangez-les d’un clic.'),
      parts: [
        { title: t('Sélectionner'), lines: [
          t('Glissez dans le vide : tout ce que le rectangle touche est sélectionné. Une zone n’est prise que si elle y tient en entier.'),
          t('Dans une zone, gardez `Maj` enfoncée, sinon la zone se déplace.'),
          t('`Mod` ou `Maj` + clic ajoute ou retire un objet. `Mod` + `A` prend tout, sauf ce qui est verrouillé.'),
          t('Quand la sélection mélange les types, « Filtrer par type » n’en garde qu’un.'),
        ] },
        { title: t('Ranger'), lines: [
          t('« Aligner la sélection » met les objets sur une même ligne ou les espace également.'),
          t('« Ranger la sélection » en fait une rangée, une colonne ou une grille. Pour des post-it, elle les regroupe aussi par couleur, par étiquette, par auteur ou par mots-clés.'),
          t('Pour voir des traits quand un objet s’aligne avec ses voisins, activez « Aligner sur les autres objets » dans « Apparence du tableau ».'),
          t('`Mod` + `G` les groupe : ils se sélectionnent et se déplacent ensemble. `Mod` + `Maj` + `G` les sépare.'),
          t('Au clic droit, « Organiser » contient « Mettre au premier plan » et « Mettre à l’arrière-plan ».'),
        ] },
        { title: t('Copier'), lines: [
          t('Pour copier et coller : `Mod` + `C`, puis `Mod` + `V`, même sur un autre tableau. `Mod` + `X` coupe, `Mod` + `D` duplique à côté.'),
          t('Un texte de Word, de Google Docs ou écrit en Markdown garde sa mise en forme, avec ses titres, ses listes et ses liens. « Coller comme image », au clic droit, prend l’image copiée avec lui.'),
          t('Maintenez `Alt` et glissez un objet, un groupe ou une zone pour en tirer une copie.'),
        ] },
        { title: t('Faire un lien'), lines: [
          t('Au clic droit, « Copier le lien » donne une adresse qui ouvre le tableau sur cet objet.'),
          t('« Lien associé », dans « Ajouter du contenu », attache à l’objet une adresse à ouvrir.'),
        ] },
        { title: t('Supprimer'), lines: [
          t('`Suppr` supprime la sélection. `Mod` + `Z` la ramène.'),
        ] },
      ],
      see: ['style', 'verrou', 'historique'],
    },
    {
      id: 'style', title: t('Couleurs et mise en forme'), icon: 'style', also: t('couleur fond bordure contour épaisseur police taille copier le style palette'),
      summary: t('Tout se règle dans la barre au-dessus de l’objet, pour un seul ou pour toute la sélection.'),
      parts: [
        { title: t('Changer l’apparence'), lines: [
          t('Plusieurs post-it, formes, zones ou textes choisis : « Thèmes de couleurs », sous la palette, les teinte d’un coup. Ceux d’une même couleur restent d’une même couleur ; un texte change d’arrière-plan.'),
          t('« Afficher le dernier éditeur », dans la barre ou au clic droit, écrit sous chaque objet choisi qui a changé son contenu en dernier. Un auteur anonyme le reste.'),
          t('Le fond, le contour et le texte ont chacun leur couleur. « Mes couleurs » garde les vôtres ; « Couleurs de l’espace » montre celles que l’administration a choisies.'),
          t('« Propriétés », au clic droit dans « Informations », donne tous les réglages, avec la taille et la position exactes.'),
        ] },
        { title: t('Reprendre un style'), lines: [
          t('`Mod` + `Alt` + `C` copie le style d’un objet, `Mod` + `Alt` + `V` l’applique à la sélection.'),
          t('Le style passe entre objets semblables : d’un post-it à un autre, d’une forme à une autre, d’un trait à un autre.'),
          t('Pendant une activité, le style ne se recopie qu’entre formes et textes.'),
        ] },
      ],
      see: ['selection', 'texte'],
    },
    {
      id: 'verrou', title: t('Verrouiller'), icon: 'lock', also: t('déverrouiller débloquer libérer bloquer protéger cadenas fixer animateur figer'),
      summary: t('Un objet verrouillé ne bouge plus et ne se modifie plus par accident.'),
      parts: [
        { title: t('Un objet'), lines: [
          t('Le cadenas de sa barre le verrouille, un second clic le libère. `Mod` + `Maj` + `L` fait de même.'),
          t('Dans une zone, il la suit quand elle se déplace. Une zone que vous agrandissez prend aussi les objets verrouillés qu’elle recouvre.'),
          t('Sur certains objets, une personne qui anime voit une flèche à côté du cadenas : elle choisit qui pourra déverrouiller, tout membre ou seulement les animateurs. Le cadenas reprend ensuite ce choix.'),
          t('Un petit cadenas gris, au bas à droite, signale un objet verrouillé. Si vous essayez de le déplacer, un message propose « Déverrouiller ».'),
        ] },
        { title: t('Tout un tableau'), lines: [
          t('« Tout déverrouiller », au clic droit, libère les objets de tous les types. Les verrous réservés aux animateurs restent, sauf pour une personne qui anime.'),
          t('« Verrouillage », dans « Animer », verrouille ou déverrouille tous les objets, la sélection, ou certains types seulement.'),
        ] },
      ],
      who: t('Il faut pouvoir modifier le tableau. « Verrouillage » et le choix de qui déverrouille reviennent aux personnes qui animent.'),
      see: ['atelier', 'selection'],
    },
    {
      id: 'recherche', title: t('Rechercher dans un tableau'), icon: 'search', also: t('trouver filtrer filtre remplacer plan liste objet étiquette couleur auteur'),
      summary: t('Retrouvez un objet par son texte, son type, sa couleur, son étiquette ou, pour un post-it, un texte ou une forme, la personne qui l’a modifié.'),
      parts: [
        { title: t('Chercher'), lines: [
          t('`Mod` + `F` ouvre la recherche. Écrivez un mot : `Entrée` va au résultat suivant, `Maj` + `Entrée` au précédent.'),
          t('Sans rien écrire, choisissez un type, une couleur ou une étiquette. Le nombre d’objets est affiché à côté.'),
          t('La liste du bas réunit les objets trouvés. Cliquez-en un pour y aller.'),
          t('Un visiteur cherche de la même façon dans ce qu’il voit, sans choix de personne ni « Remplacer ».'),
        ] },
        { title: t('Agir sur les résultats'), lines: [
          t('« Tout sélectionner » les prend d’un coup, pour les colorer, les déplacer ou les supprimer.'),
          t('« Remplacer » change un mot, dans un objet ou dans tous. Les textes mis en forme, les tableaux et les objets verrouillés restent comme ils sont.'),
        ] },
      ],
      who: t('Remplacer demande de pouvoir modifier le tableau.'),
      see: ['etiquettes', 'vue'],
    },
    {
      id: 'historique', title: t('Annuler et retrouver une version'), icon: 'history', also: t('erreur défaire restaurer sauvegarde sauvegarder enregistrer récupérer supprimé corbeille version'),
      summary: t('Le tableau s’enregistre tout seul. Vous pouvez revenir sur vos gestes, ou sur un état plus ancien.'),
      parts: [
        { title: t('Annuler'), lines: [
          t('`Mod` + `Z` annule votre dernier geste, `Mod` + `Maj` + `Z` le rétablit. Le travail des autres ne bouge pas.'),
          t('Vous pouvez remonter 50 gestes, tant que la page reste ouverte.'),
        ] },
        { title: t('Revenir plus loin'), lines: [
          t('« Journal d’activité », dans « Options du tableau », dit qui a changé quoi, et quand. Un clic sur une ligne mène à l’objet. Il se filtre par personne et par type d’objet.'),
          t('La liste « Afficher l’activité » propose « Suppressions récupérables » : les 100 derniers objets supprimés, depuis moins de 30 minutes. « Récupérer » les remet à leur place.'),
        ] },
        { title: t('Les versions'), lines: [
          t('Une version se garde toute seule pendant le travail, puis quand la dernière personne qui modifie s’en va. Les 90 plus récentes restent, 90 jours au plus.'),
          t('« Historique des versions », dans « Options du tableau », les range sur une frise en bas de l’écran : déplacez le curseur pour revoir le tableau tel qu’il était.'),
          t('Sélectionnez des objets d’une version, puis « Récupérer » : ils s’ajoutent au tableau actuel, là où vous cliquez.'),
          t('« Enregistrer une version » en garde une sous un nom, 20 au plus : supprimez-en une pour faire de la place.'),
          t('Le menu … d’une version contient « Créer un tableau depuis cette version », qui ne touche pas au vôtre, et « Détails et partage de la version », qui la compare au tableau actuel.'),
        ] },
      ],
      who: t('Tout le monde lit le journal. Y récupérer un objet demande de pouvoir modifier. Les versions sont réservées au propriétaire.'),
      see: ['personnes', 'tableaux'],
    },
  ] },
  { title: t('Travailler à plusieurs'), topics: [
    {
      id: 'partage', title: t('Partager un tableau'), icon: 'share', also: t('inviter envoyer collaborer travailler ensemble accès droit rôle lien éditeur lecteur lecture animateur visiteur mail e-mail email courriel équipe transférer propriété'),
      summary: t('Donnez à chaque personne le droit dont elle a besoin.'),
      parts: [
        { title: t('Inviter'), lines: [
          t('Dans « Partager », tapez le nom d’un membre de l’espace de travail et choisissez-le : il entre aussitôt. Pour toute autre personne, tapez son adresse, choisissez un droit, puis « Inviter ».'),
          t('Canevif n’envoie pas de courrier. « Écrire » prépare le message dans votre messagerie, « Copier » garde le lien. Il sert une seule fois, dans les 24 heures ou les 7 jours selon votre choix. Le propriétaire du tableau peut l’ouvrir pour l’essayer sans l’user ; toute autre personne l’utilise, même déjà membre. La ligne qui compte les personnes ayant accès liste ensuite les invitations en attente et les annule.'),
          t('Un éditeur invite de la même façon. Il voit et annule ses seules invitations ; elles se ferment s’il perd ce droit. « Les éditeurs peuvent inviter », dans les « Réglages du tableau », le réserve au propriétaire.'),
          t('Sans connaître l’adresse, passez par « Réglages avancés », onglet « Invitations » : « Créer un lien d’invitation ».'),
          t('Pour inviter une équipe, « Choisir un fichier CSV », au même endroit, prend une colonne de 50 adresses au plus, avec un droit pour toutes. Vous voyez les lignes écartées avant d’inviter, puis la réponse de chaque adresse.'),
        ] },
        { title: t('Donner l’adresse du tableau'), lines: [
          t('« Copier le lien » donne un seul lien, valable pour tout le monde. « Accès par le lien » dit qui peut entrer avec un compte : « Restreint » au départ, les membres de l’espace de travail, ou toute personne ayant un compte si l’installation le permet. Choisissez aussi le droit donné.'),
          t('La personne couverte entre aussitôt et rejoint la liste. Les autres peuvent vous demander un accès : la demande apparaît dans « Partager » et dans « Activité », où vous l’acceptez ou la refusez. Dans « Partager », touchez la ligne qui compte les personnes ayant accès pour voir les demandes et changer le droit de chacun.'),
          t('Revenir à « Restreint » ferme l’entrée sans retirer les personnes déjà entrées. Pour retirer quelqu’un et l’empêcher de revenir, choisissez « Retirer et repasser à Restreint ».'),
          t('Si les liens sans compte sont activés, « Toute autre personne avec le lien » ouvre le tableau à qui reçoit ce lien, jusqu’à la date choisie. Une personne qui a déjà accès y entre avec son compte. Un visiteur peut ouvrir jusqu’à huit liens dans le même navigateur ; « Fermer la visite » ne ferme que celui de l’onglet. Durée, phrase secrète et retrait du lien sont dans « Réglages avancés », onglet « Lien visiteur ».'),
          t('Un lien en lecture montre « Demander à modifier », en haut du tableau : la demande part de votre compte Canevif vers le propriétaire.'),
        ] },
        { title: t('Les droits'), lines: [
          t('Le propriétaire modifie, anime et gère les accès.'),
          t('« Peut animer » : l’animateur modifie, prépare le plan et anime la séance.'),
          t('« Peut modifier » : l’éditeur ajoute et modifie des objets.'),
          t('« Peut commenter » : le commentateur lit et commente.'),
          t('« Peut voir » : le lecteur lit, et peut voter ou répondre à une activité.'),
        ] },
        { title: t('Changer un accès'), lines: [
          t('La liste à côté d’un nom change son droit. La corbeille retire son accès ; ses objets restent sur le tableau.'),
          t('« Transférer la propriété », dans « Réglages avancés », onglet « Tableau », confie le tableau à une autre personne. Vous en devenez éditeur.'),
        ] },
      ],
      who: t('Le propriétaire donne, change et retire les accès. Un éditeur peut inviter, au plus avec son propre droit, sauf si le tableau ou l’espace le réserve au propriétaire.'),
      see: ['personnes', 'commentaires'],
    },
    {
      id: 'personnes', title: t('Voir qui est là et se suivre'), icon: 'people', also: t('curseur présence avatar suivre rassembler participants travailler ensemble en ligne'),
      summary: t('Les personnes présentes apparaissent en bas, et leurs curseurs sur le tableau.'),
      parts: [
        { title: t('Suivre quelqu’un'), lines: [
          t('Cliquez son portrait : votre vue suit la sienne. Déplacez-vous vous-même pour arrêter.'),
          t('Survolez un portrait : un éditeur peut proposer à cette personne de le suivre, une personne qui anime peut l’amener sur sa vue.'),
        ] },
        { title: t('Rassembler'), lines: [
          t('« Personnes » donne la liste complète, avec le rôle de chacun.'),
          t('Au même endroit, un éditeur trouve « Demander à être suivi », et une personne qui anime « Rassembler tout le monde ici ». Votre propre avatar, en bas, propose les mêmes commandes.'),
          t('Quand on vous suit et que vous animez, « Garder les vues avec moi » retient tout le monde sur votre vue. « Les libérer » laisse de nouveau chacun se déplacer.'),
        ] },
        { title: t('Les curseurs'), lines: [
          t('Dans les « Réglages du tableau », rubrique « Affichage » : « Afficher les curseurs » pour ceux des autres, « Partager mon curseur » pour le vôtre. Votre avatar, en bas, les propose aussi.'),
          t('« Montrer les animateurs aux visiteurs en lecture », dans les « Réglages du tableau », montre leur nom, eux seuls, à qui ouvre un lien en lecture, qui peut alors suivre leur vue. Le réglage est éteint au départ.'),
          t('Le pointeur laser, lui, reste visible de tous, même quand votre curseur est masqué.'),
          t('Sans rien de sélectionné, `,` ouvre une bulle à côté de votre curseur : écrivez, tout le monde la lit.'),
        ] },
      ],
      who: t('Écrire à côté de son curseur ou proposer sa vue demande de pouvoir modifier. Amener les autres sur sa vue revient aux personnes qui animent.'),
      see: ['partage', 'presentation'],
    },
    {
      id: 'commentaires', title: t('Commentaires et discussion'), icon: 'comment', also: t('chat message conversation répondre mention notification prévenir activité résoudre fil arobase bulle repère pastille épingle'),
      summary: t('Discutez à propos d’un objet ou d’un endroit du tableau, sans écrire dessus.'),
      parts: [
        { title: t('Commenter'), lines: [
          t('« Commentaire », à gauche, ou `C` sans rien de sélectionné : cliquez un objet ou un endroit vide, écrivez, puis `Entrée`. Une pastille reste là.'),
          t('La pastille suit son objet, ou garde sa place dans le vide. Glissez-la pour déplacer toute la conversation.'),
          t('Vous pouvez aussi écrire en bas de « Commentaires » : sur l’objet sélectionné, sinon au centre de la vue.'),
          t('Tapez @, puis choisissez la personne dans la liste : elle est prévenue dans « Activité ».'),
        ] },
        { title: t('Suivre les échanges'), lines: [
          t('Survolez une pastille pour lire le début, cliquez-la pour répondre sur place. Les flèches mènent au fil voisin.'),
          t('La coche résout un fil et retire sa pastille. L’onglet « Résolus » de « Commentaires » le garde et permet de le rouvrir. Un commentateur ne résout que les fils qu’il a ouverts.'),
          t('Le menu … d’un message modifie ou supprime le vôtre et copie son lien. « Suivre le fil », au même endroit, vous prévient des réponses. Vous suivez d’office les fils que vous ouvrez ; « Ne plus suivre le fil » arrête. « Notifications du tableau », dans les « Réglages du tableau », rubrique « Accès et collaboration », vous fait suivre tous les fils.'),
          t('Un point bleu signale un fil où quelqu’un a écrit depuis votre dernière lecture, dans ce navigateur. Un clic droit sur la pastille résout le fil, le remet en non lu, copie son lien ou masque les commentaires pour vous. `Maj`+`C` les masque et les affiche.'),
          t('« Activité », sous « Mon compte », réunit ce qui vous concerne sur tous vos tableaux.'),
        ] },
        { title: t('Parler à tout le monde'), lines: [
          t('« Discussion du tableau », dans « Options du tableau », est une conversation commune, sans lien avec un objet.'),
        ] },
      ],
      who: t('Le lecteur lit les commentaires et la discussion sans pouvoir écrire.'),
      see: ['reactions', 'partage'],
    },
    {
      id: 'reactions', title: t('Réactions'), icon: 'react', also: t('emoji applaudir pouce cœur avis'),
      summary: t('Donnez votre avis d’un geste, sans interrompre personne.'),
      parts: [{ title: t('Réagir'), lines: [
        t('« Réagir », en bas, fait monter un emoji que tout le monde voit quelques secondes. Cliquez plusieurs fois pour en envoyer davantage.'),
        t('Les personnes qui animent lancent des confettis depuis leur avatar, en bas.'),
        t('Elles s’arrêtent pendant le mode privé : applaudir au moment d’écrire désignerait son auteur.'),
        t('« Couper les réactions sur mon écran », au même endroit pour tout le monde, cache celles des autres. « Couper les réactions des participants », pour les personnes qui animent, les arrête pour tout le tableau.'),
        t('« Réactions du post-it », dans la barre d’un post-it, en laisse une dessus, avec un compteur. Cliquez le compteur pour ajouter ou retirer la vôtre.'),
        t('À la souris, passez sur un post-it : le bouton posé à son coin ouvre les mêmes réactions sans le choisir.'),
      ] }],
      who: t('Le lecteur voit les réactions sans pouvoir en ajouter.'),
      see: ['commentaires', 'vote'],
    },
  ] },
  { title: t('Ateliers'), topics: [
    {
      id: 'atelier', title: t('Animer un atelier'), icon: 'workshop', also: t('préparer animer animation animateur facilitateur coanimateur groupes sous-groupes participants limiter outils'),
      summary: t('« Animer », en haut du tableau, réunit ce qui sert à conduire une séance.'),
      parts: [
        { title: t('Qui anime'), lines: [
          t('Le propriétaire du tableau anime toujours. Il peut donner ce rôle à des éditeurs : dans « Personnes », il clique un nom, puis coche « Peut animer ».'),
          t('Une étoile signale les personnes qui animent.'),
          t('Les autres n’ont pas le menu « Animer ». La rubrique « Atelier » des « Réglages du tableau » donne à tout le monde les activités et les résultats des votes.'),
        ] },
        { title: t('Avant de commencer'), lines: [
          t('« Verrouillage » fixe le décor pour que personne ne le déplace.'),
          t('« Outils des participants » retire aux autres les outils que vous décochez. Dupliquer un objet déjà posé reste possible.'),
          t('« Vue de départ », dans les « Réglages du tableau », rubrique « Affichage », permet au propriétaire de choisir ce que l’on voit en arrivant la première fois. Ensuite, chacun retrouve l’endroit qu’il a quitté.'),
        ] },
        { title: t('Pendant'), lines: [
          t('« Minuteur », « Mode privé » et « Vote » se lancent quand vous en avez besoin. « Activités » est dans les « Réglages du tableau », rubrique « Atelier ».'),
          t('« Groupes d’atelier », dans la même rubrique, répartit entre au moins deux zones les personnes qui peuvent modifier le tableau.'),
          t('« Rassembler les participants ici », dans le menu de votre avatar, en bas, amène tout le monde sur votre vue.'),
        ] },
      ],
      see: ['minuteur', 'vote', 'mode-prive', 'verrou'],
    },
    {
      id: 'minuteur', title: t('Minuteur'), icon: 'clock', also: t('temps durée compte à rebours son chronomètre'),
      summary: t('Un compte à rebours que tout le monde voit en haut du tableau.'),
      parts: [{ title: t('S’en servir'), lines: [
        t('Dans « Animer », ouvrez « Minuteur », choisissez une durée, puis « Démarrer le minuteur ». Deux heures au plus.'),
        t('Un clic sur le compte à rebours permet d’ajouter une minute, de mettre en pause ou d’arrêter.'),
        t('« Son de fin » vaut pour tout le monde. Au même endroit, chacun peut « Couper le son sur cet appareil ».'),
      ] }],
      who: t('Le minuteur se règle quand on anime. Tout le monde le voit.'),
      see: ['atelier', 'vote'],
    },
    {
      id: 'vote', title: t('Vote'), icon: 'vote', also: t('voter choisir choix prioriser classement résultats décision anonyme'),
      summary: t('Chacun place ses voix sur les objets du tableau. Le classement arrive à la fin.'),
      parts: [
        { title: t('Le lancer'), lines: [
          t('Dans « Animer », ouvrez « Vote », puis « Lancer un vote » : un nom, le nombre de votes par personne, puis « Lancer le vote ».'),
          t('« Où voter » limite le vote à la sélection, ou à « Une partie du tableau » que vous tracez. Le reste s’estompe pendant le vote.'),
          t('« Terminer », dans la barre du vote, l’arrête pour tout le monde. Une question s’affiche s’il y a moins de trois votants, ou si d’autres ont encore des votes à placer.'),
        ] },
        { title: t('Voter'), lines: [
          t('Une fenêtre s’ouvre chez chacun : « Commencer à voter », puis cliquez un objet pour lui donner une voix. Cliquez sa pastille pour la reprendre.'),
          t('« Plus tard » garde le tableau modifiable ; « Participer », dans la barre du vote, y revient. La barre dit combien de personnes votent encore, sans les nommer.'),
          t('Au doigt, touchez l’objet, ou appuyez longuement pour retirer votre voix.'),
          t('« Voter depuis une liste » fait la même chose au clavier. « Revenir au tableau » vous rend la main.'),
        ] },
        { title: t('Lire le résultat'), lines: [
          t('Le vote est anonyme. À la fin, la page des résultats s’ouvre chez tout le monde, sauf chez qui écrit ou présente, et le nombre de voix reste affiché sur les objets.'),
          t('À un ou deux votants, le résultat peut révéler le choix de chacun : attendez d’être au moins trois.'),
          t('« Masquer les votes », dans la barre du haut, les retire de votre écran seulement. « Afficher les votes », dans le menu « Vote », les remet. Après plusieurs votes, cliquez un nom dans cette barre pour voir ses voix.'),
          t('« Résultats des votes » retrouve les votes précédents, à côté de « Lancer un vote », ou dans les « Réglages du tableau », rubrique « Atelier ».'),
          t('« Supprimer des votes », dans « Animer » puis « Vote », efface ceux que vous cochez.'),
          t('Sans animer, ouvrez « Vote », en haut du tableau : « Afficher la page de résultats » et « Afficher les votes ». Un visiteur y lit les mêmes totaux, sans l’export.'),
        ] },
        { title: t('Poser une question'), lines: [
          t('« Question à choix », dans « Animer » puis « Vote », demande de choisir une des réponses que vous proposez, sans passer par les objets. Les autres y répondent dans les « Réglages du tableau », rubrique « Atelier ».'),
        ] },
      ],
      who: t('Une personne qui anime lance le vote et le termine. Elle peut aussi laisser les éditeurs le terminer. Tout le monde peut voter, lecteurs compris.'),
      see: ['atelier', 'reactions'],
    },
    {
      id: 'mode-prive', title: t('Mode privé'), icon: 'mask', also: t('caché secret masquer brainstorming silence révéler anonyme'),
      summary: t('Chacun pose post-it, textes, formes, traits, images et tableaux sans voir ceux des autres. Tout apparaît ensemble à la fin.'),
      parts: [
        { title: t('Le lancer'), lines: [
          t('Dans « Animer », ouvrez « Mode privé », décidez si les auteurs seront affichés à la fin, puis « Lancer le mode privé ».'),
        ] },
        { title: t('Écrire en privé'), lines: [
          t('Posez vos post-it, textes, formes, lignes, dessins, images et tableaux comme d’habitude, 200 au plus : personne d’autre ne les voit.'),
          t('Ceux des autres apparaissent comme des cadres vides.'),
          t('Un double-clic dans un tableau écrit la case ; Tab passe à la suivante.'),
          t('Les cartes, les zones et les fichiers reviennent à la fin du mode privé.'),
          t('Les étiquettes, les commentaires, le titre du tableau, les consignes de présentation et les jalons restent visibles de tous.'),
          t('« Mes objets en liste » réunit les vôtres, pour les relire ou les écrire au clavier.'),
        ] },
        { title: t('Révéler'), lines: [
          t('Une personne qui anime clique « Terminer », puis « Révéler » : tous les objets apparaissent en même temps.'),
          t('« Révéler les miens » montre les vôtres avant la fin, si elle l’a permis.'),
        ] },
      ],
      who: t('Le mode privé se lance quand on anime. Pour y écrire, il faut pouvoir modifier le tableau.'),
      see: ['atelier', 'post-it'],
    },
    {
      id: 'activites', title: t('Activités : sondage, quiz, nuage de mots'), icon: 'quiz', also: t('question réponse échelle matrice classement participation'),
      summary: t('Posez une question à tout le monde, puis comparez les réponses.'),
      parts: [
        { title: t('En ouvrir une'), lines: [
          t('Ouvrez « Activités », dans les « Réglages du tableau », rubrique « Atelier ».'),
          t('« Créer une activité » propose un sondage, un quiz, un nuage de mots, une échelle, un classement, une matrice ou un texte libre.'),
          t('« Démarrer l’activité » l’ouvre aux participants, une seule à la fois.'),
        ] },
        { title: t('Répondre'), lines: [
          t('Chacun ouvre « Activités » au même endroit, et répond.'),
          t('« Clore l’activité » arrête les réponses. Les résultats paraissent ensuite, sans nom.'),
        ] },
      ],
      who: t('Créer une activité demande de pouvoir modifier le tableau. Tout le monde peut répondre, lecteurs compris.'),
      see: ['vote', 'presentation'],
    },
    {
      id: 'presentation', title: t('Présenter'), icon: 'present', also: t('diapositive plein écran projeter ordre plan étape consigne masquer cacher rideau notes diaporama'),
      summary: t('Montrez le tableau étape par étape, en plein écran.'),
      parts: [
        { title: t('Présenter'), lines: [
          t('« Présenter », en haut, ouvre la première étape du plan. Sans plan, les zones défilent. Sans zone, tout le tableau s’affiche.'),
          t('`→` et `←` changent d’étape. `Échap` quitte le plein écran, un second `Échap` quitte la présentation.'),
          t('La barre s’efface après quelques secondes : amenez la souris en bas de l’écran pour la revoir. « … » réunit les commandes moins courantes, comme le plein écran, les notes ou les réactions.'),
        ] },
        { title: t('Présenter à tous'), lines: [
          t('« Présenter » ne change que votre écran. « Faire suivre », dans la barre de présentation, propose à toutes les personnes présentes de suivre les mêmes étapes, à partir de celle affichée.'),
          t('Un second clic sur « Faire suivre » rend leur vue aux autres et vous laisse présenter. « Terminer » arrête la présentation pour tout le monde. Il faut au moins une étape dans le plan, ou une zone.'),
          t('Pendant ce temps, « … » permet de passer la main à une autre personne, de mettre la projection en pause, d’ouvrir le canevas à tous, de lancer un quiz ou d’ouvrir les commentaires.'),
        ] },
        { title: t('Préparer le plan'), lines: [
          t('« Plan de présentation », en haut, puis « Ajouter une étape » : choisissez une zone, ou toutes. Si un objet est sélectionné, le bouton l’ajoute. Pour plusieurs objets, il propose une étape chacun, dans l’ordre de lecture, ou une seule zone autour d’eux, à nommer dans le plan.'),
          t('Le même ajout se trouve au clic droit : « Ajouter à », puis « Plan de présentation ». Dans le volet, glissez une étape pour changer l’ordre, cliquez-la pour y amener la vue.'),
          t('Le menu … d’une étape la renomme, la retire ou lui ajoute une consigne, qui s’affiche pendant la présentation. Les boutons au-dessus du champ la mettent en forme.'),
          t('L’œil cache une étape et ses commentaires à tout le monde, jusqu’à ce qu’une personne qui anime la révèle. C’est un rideau, pas une protection : n’y laissez rien de confidentiel.'),
        ] },
        { title: t('Préparer les zones'), lines: [
          t('« Ordre de présentation », dans les « Réglages du tableau », rubrique « Vues et présentation », classe les zones pour la présentation sans plan et les exports PDF et PowerPoint. Il retire aussi celles à ne pas montrer.'),
          t('« Notes du présentateur », sous « … » pendant la présentation, garde un texte pour chaque zone, que vous seul voyez.'),
        ] },
      ],
      who: t('Tout le monde peut présenter sur son écran et lire le plan. Faire suivre les autres demande de pouvoir modifier. Le plan et l’ordre des zones se préparent quand on anime.'),
      see: ['zones', 'laser', 'exporter'],
    },
    {
      id: 'laser', title: t('Pointeur laser'), icon: 'laser', also: t('montrer pointer attirer attention'),
      summary: t('Une traînée de lumière qui montre quelque chose, puis s’efface.'),
      parts: [{ title: t('S’en servir'), lines: [
        t('Maintenez `H` et déplacez la souris : les autres voient la traînée.'),
        t('« Pointeur laser », dans « Animer », le garde allumé : la traînée suit la souris sans appuyer, et `Échap` la range. Au doigt ou au stylet, tracez en appuyant. Il existe aussi dans la barre de présentation, ou sous « … » sur un téléphone.'),
      ] }],
      who: t('Il est réservé aux personnes qui animent. Tout le monde voit la traînée.'),
      see: ['presentation', 'personnes'],
    },
  ] },
  { title: t('Exporter et régler'), topics: [
    {
      id: 'exporter', title: t('Exporter'), icon: 'export', also: t('télécharger enregistrer imprimer pdf png svg powerpoint csv json visio image'),
      summary: t('Emportez le tableau dans le format qu’il vous faut.'),
      parts: [
        { title: t('Tout le tableau'), lines: [
          t('Dans « Options du tableau », ouvrez « Exporter », ou faites `Mod` + `E`. Choisissez le format : PNG pour une image, PDF pour imprimer, PowerPoint pour présenter, CSV pour un tableur, SVG pour une image nette à toute taille.'),
          t('Un PNG se fait en taille normale ou haute : ses dimensions sont annoncées. Le fond est blanc, celui du tableau, ou transparent.'),
          t('En PDF et en PowerPoint, vous pouvez demander une page par zone, dans l’ordre du plan. Une zone placée dans une autre n’a pas la sienne.'),
          t('Le format « PowerPoint modifiable » fait une diapositive par zone, avec des textes, des formes, des images et des connecteurs que l’on peut retoucher. Cartes mentales, groupes, dessins et objets tournés compris. Une zone placée dans une autre, une carte ou un document demande le PowerPoint ordinaire.'),
        ] },
        { title: t('Une partie'), lines: [
          t('Au clic droit sur une sélection, « Télécharger » en fait une image PNG ou SVG. « Autres formats » y ouvre « Exporter » : PDF, PowerPoint, CSV, Mermaid ou Visio.'),
          t('Dans « Exporter », « Une partie à cadrer » vous laisse tracer un cadre sur le tableau.'),
        ] },
        { title: t('Garder ou transférer'), lines: [
          t('Le format JSON fait une copie de sauvegarde. Pour la rouvrir : sur l’accueil, la flèche à côté de « Nouveau tableau », puis « Importer ».'),
        ] },
      ],
      who: t('Dans une organisation, l’export peut être réservé au propriétaire du tableau.'),
      see: ['importer', 'zones'],
    },
    {
      id: 'affichage', title: t('Régler l’affichage'), icon: 'view', also: t('grille fond sombre nuit thème couleur souris pavé tactile molette limite préférence'),
      summary: t('Le fond est commun à toute l’équipe. La grille, les traits d’alignement et la souris ne concernent que vous.'),
      parts: [
        { title: t('Le tableau'), lines: [
          t('Ouvrez « Options du tableau », « Options », puis « Réglages du tableau ». « Général » réunit le nom, la couleur et la taille du canevas, le son du minuteur, les avatars des visiteurs et les liens collés. « Enregistrer » les applique ensemble.'),
          t('Les autres rubriques rangent les commandes moins courantes. « Affichage » contient « Apparence du tableau », pour la grille et les guides. « Actions » les retrouve toutes par leur nom.'),
          t('Au même endroit, « Aligner sur les autres objets » montre des traits quand un objet s’aligne avec ses voisins.'),
          t('« Afficher la grille » et « Aligner sur la grille » se trouvent aussi au clic droit dans le vide. L’alignement marche même grille masquée.'),
        ] },
        { title: t('La souris et le pavé tactile'), lines: [
          t('Dans « Options du tableau », « Navigation » choisit ce que font la molette et le glisser dans le vide.'),
        ] },
      ],
      who: t('Changer le fond demande de pouvoir modifier. Les limites reviennent au propriétaire.'),
      see: ['vue', 'selection'],
    },
  ] },
  { title: t('Clavier, accessibilité, téléphone'), topics: [
    {
      id: 'clavier', title: t('Raccourcis clavier'), icon: 'keyboard', also: t('touche ctrl cmd commande combinaison'),
      summary: t('Les plus utiles, à apprendre dans cet ordre. `?` ouvre la liste complète sur un tableau.'),
      parts: [
        { title: t('Pour commencer'), numbered: true, lines: [
          t('`N` : post-it. `T` : texte. `D` : dessin. `V` : revenir à la sélection.'),
          t('`Mod` + `Z` : annuler. `Mod` + `D` : dupliquer. `Suppr` : supprimer.'),
          t('`Espace` + glisser : déplacer la vue. `0` : tout afficher.'),
          t('`Mod` + `/` : trouver un outil, un import ou un export par son nom.'),
        ] },
        { title: t('Bon à savoir'), lines: [
          t('Avec un seul post-it, texte, forme ou carte sélectionné, ce que vous tapez s’écrit dedans, `0` et `?` compris. `Échap` rend ces touches au tableau.'),
          t('Le nom d’un bouton rappelle son raccourci quand vous le survolez.'),
          t('La liste sur le tableau ne montre que ce que votre rôle permet, et elle a sa propre recherche.'),
        ] },
      ],
      see: ['accessibilite', 'ecran'],
    },
    {
      id: 'accessibilite', title: t('Au clavier et avec un lecteur d’écran'), icon: 'access', also: t('accessibilité aveugle malvoyant nvda voiceover jaws annonce contraste description'),
      summary: t('Un tableau se parcourt et se modifie sans souris. Chaque objet atteint est annoncé.'),
      parts: [
        { title: t('Parcourir'), lines: [
          t('`Alt` + `=` ramène le clavier sur le tableau.'),
          t('`Alt` + `→` ou `←` sélectionne l’objet suivant ou précédent et annonce son type, sa couleur, son texte et sa position. Pour une zone, l’annonce donne son titre et ce qu’elle contient.'),
          t('`Alt` + `↓` ou `↑` choisit un type : les flèches ne s’arrêtent plus que sur lui. `Échap` revient à tous les objets.'),
          t('`Alt` + `H` entre dans une zone ou un groupe, `Alt` + `Maj` + `H` en sort.'),
          t('`Alt` + `R` change l’ordre de lecture : selon ce qui passe devant, selon la position ou selon la date de création.'),
        ] },
        { title: t('Écouter'), lines: [
          t('`Alt` + `I` résume le tableau. `Alt` + `D` décrit l’objet sélectionné, `Alt` + `C` lit son texte en entier.'),
        ] },
        { title: t('Agir'), lines: [
          t('`Mod` + `Entrée` ouvre le menu de l’objet, `Entrée` écrit dedans, les flèches le déplacent.'),
          t('« Rechercher dans le tableau » présente les objets en liste, et le vote a la sienne.'),
        ] },
        { title: t('Rendre un tableau lisible pour tous'), lines: [
          t('« Vérifier l’accessibilité », dans « Aide », repère les images sans description, les zones sans titre et les textes trop pâles.'),
        ] },
      ],
      see: ['clavier', 'recherche'],
    },
    {
      id: 'telephone', title: t('Sur un téléphone'), icon: 'phone', also: t('mobile tactile doigt smartphone tablette photo appareil'),
      summary: t('Les mêmes tableaux, avec des commandes à portée de pouce.'),
      parts: [
        { title: t('Les gestes'), lines: [
          t('Glissez avec un doigt pour vous déplacer, pincez avec deux pour zoomer.'),
          t('Touchez un objet pour le sélectionner, touchez-le deux fois pour écrire dedans.'),
          t('Un appui long ouvre le menu de l’objet, ou celui du tableau : il remplace le clic droit. Le bouton …, au bout de la barre de l’objet, ouvre le même menu.'),
          t('« Choisir plusieurs », dans ce menu : touchez chaque objet, puis « Terminé ».'),
          t('Un appui long sur un endroit libre propose aussi « Coller ici » et « Rétablir ».'),
          t('Pendant un vote, l’appui long retire un vote.'),
        ] },
        { title: t('Les commandes'), lines: [
          t('En bas : « Post-it », « Dessiner », « Photo », « Texte » et « Commentaire ». « Plus d’outils » contient le reste.'),
          t('« Post-it » en pose un, prêt à écrire. Un appui long sur ce bouton propose les couleurs et les formats.'),
          t('« Photo » prend une photo ou en choisit plusieurs, et les pose sur le tableau.'),
          t('Quand vous dessinez au stylet, un doigt déplace la vue.'),
          t('« Plus de commandes », en haut à droite, réunit la présentation, les commentaires, les personnes et l’aide, avec l’animation si vous animez.'),
        ] },
        { title: t('Sur une grande tablette'), lines: [
          t('L’écran est disposé comme sur un ordinateur. Glissez avec deux doigts pour vous déplacer : un seul doigt sélectionne.'),
        ] },
      ],
      see: ['ecran', 'post-it'],
    },
  ] },
];

/**
 * Une traduction cite aussi un nom en français, « Tableau ⟦à cases⟧ » avec son contexte s’il en a un : l’aide montre alors
 * celui que l’application affiche dans cette langue, et le suit s’il change.
 */
export const namesShown = (text: string) => language === 'fr' ? text
  : text.replace(/«\s*([^»]+?)\s*»/gu, (_, name: string) => `“${sentence(name).replace(/ ⟦.*⟧$/u, '')}”`);

export const helpSections = written.map(({ title, topics }) => ({ title, topics: topics.map((topic): HelpTopic => ({
  ...topic, summary: namesShown(topic.summary), who: topic.who && namesShown(topic.who), parts: topic.parts.map(part => ({ ...part, lines: part.lines.map(namesShown) })),
})) }));
export const helpTopics: readonly HelpTopic[] = helpSections.flatMap(({ topics }) => topics);
