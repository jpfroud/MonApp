# Nouveautés

Ce qui change pour qui utilise ou exploite Canevif. Les versions suivent la [numérotation sémantique](https://semver.org/lang/fr/).

## 1.0.11 · 31 décembre 2026

**En bref**

- **Venir de Mural, sans administrateur** : exportez votre tableau en PDF, déposez-le dans Canevif, et retrouvez des objets modifiables.
- **118 modèles au lieu de 28**, en français et en anglais : réunions, bilans, idées, stratégie, projets, produit, usagers, décisions, processus, équipes, formation et schémas.

**À savoir avant de mettre à jour** : la base ne change pas.

### Nouveau

- **« Venir de Mural »**, sur l’accueil : trois étapes, un aperçu avant de créer, puis un compte rendu de ce qui est modifiable, simplifié ou manquant. Post-it, formes, textes, flèches, tracés et zones redeviennent des objets ; le reste garde sa place en image. Dix fichiers au plus à la fois. Essayé sur un seul vrai export de Mural, sans image, flèche ni objet tourné : comparez le résultat à l’original.
- **Votre fichier Mural se lit dans votre navigateur** : seul le tableau obtenu s’enregistre dans Canevif.
- **90 modèles de plus**, prêts à remplir : jardin de l’équipe, matrice de décision, carte des récits utilisateur, pré-mortem, organigramme, logigramme, séance de formation… Tout s’y modifie.
- **Durée et nombre de personnes** sur chaque modèle et sous sa vignette.
- **Trois catégories de plus** : Produit, Organisation des équipes, Schémas. « Résolution de problèmes » s’appelle maintenant « Amélioration et processus ». Chaque catégorie dit combien de modèles elle contient.
- **Recherche de modèles** : ceux dont le nom répond viennent d’abord, que vous l’écriviez en français ou en anglais.

### Corrigé

- **Lettres tapées pendant que s’ouvre la fenêtre d’un texte rendu** : elles ne se perdent plus. La fenêtre laisse finir, ou les ajoute à ce qu’elle montre.
- **Parcourir vite tous les modèles** n’atteint plus la limite de lectures par minute.
- **Modèles, avec une police un peu large** : la fin de quelques textes ne se perd plus à l’écran ni à l’export.

## 1.0.10 · 31 décembre 2026

**En bref**

- **Installation et mise à jour sous Windows** : un antivirus qui examine encore les fichiers ne les arrête plus.

**À savoir avant de mettre à jour** : la base ne change pas, et Canevif lui-même non plus.

### Corrigé

- **« Decompression ratee… Access to the path… is denied »**, avec la ligne à coller : Windows refusait de renommer un dossier dont un fichier était encore tenu, et l’installation s’arrêtait. Elle attend 20 secondes au plus, puis finit autrement. Un dossier incomplet ne sert toujours jamais. `-MettreAJour` fait de même.
- **Copie des données et réglages de l’installation**, sous Windows : même attente avant d’abandonner.
- **Message juste** : un accès refusé ne se dit plus manque de place. Le message dit quoi faire, et l’antivirus reste en marche.
- **Restes d’un essai interrompu** : la ligne à coller efface les dossiers provisoires des fois précédentes.

## 1.0.9 · 30 décembre 2026

**En bref**

- **« PowerPoint modifiable »** garde les cartes mentales, les groupes, les dessins et les objets tournés.
- **Hors connexion** : une zone étirée prend ses objets au retour, et une archive garde les masques du plan.

**À savoir avant de mettre à jour** : la base ne change pas.

### Nouveau

- **« PowerPoint modifiable »** accepte les cartes mentales avec leurs liaisons, les groupes, les dessins, les post-it dessinés, les rectangles arrondis et les objets tournés. Le contour tireté d’une colonne le reste.
- **Classification** : quand un niveau plus sensible permet ce qu’un niveau moins sensible interdit, la page du catalogue le signale. Le réglage de l’IA aussi.

### Corrigé

- **Zone étirée pendant une coupure** : au retour de « En direct », elle prend les objets qu’elle couvre et rend les autres.
- **Archive JSON faite sans connexion** : elle garde les masques du plan.
- **Assistant IA au téléphone** : une correction faite après avoir rouvert une proposition se garde, même si l’on ferme par la croix.
- **Stockage du navigateur bloqué** : un message dit pourquoi le tableau reste en lecture.
- **Mode privé** : contrôles renforcés ([ce que la 1.0.8 laissait faire](docs/security/corrigees.md#corrigées-par-la-109)).
- **Texte supprimé puis rendu** : importé trop bas pour son contenu, il garde sa hauteur au lieu de revenir agrandi.

### Documentation

- **[Faiblesses corrigées, en clair](docs/security/corrigees.md)** : ce que la 1.0.7 laissait faire.

## 1.0.8 · 30 décembre 2026

**En bref**

- **Des gestes plus proches de ceux que vous connaissez** : clic droit, texte, étiquettes, planificateur, infobulles.
- **« PowerPoint modifiable »** garde les images, les icônes, les lignes et les connecteurs.
- **Textes et annulation** : une étiquette tapée pendant une coupure revient à son auteur ; vider un post-it s’annule toujours.

**À savoir avant de mettre à jour** : la base ne change pas.

### Nouveau

- **Images, icônes et connecteurs dans « PowerPoint modifiable »** : une image reste une image, avec sa légende ; un connecteur droit ou coudé reste attaché à ses objets. Une courbe garde son dessin. Une carte mentale, un groupe ou un post-it dessiné fait encore refuser l’export.
- **Poser un objet au clavier** : l’outil choisi, une zone, une forme ou un tableau par exemple, se pose avec `Entrée` au milieu de la vue.
- **« Titre et colonnes »**, dans la barre d’un planificateur : le volet de tous ses noms.

### Changé

- **Planificateur** : le poser n’ouvre plus aucun volet.
- **Outil Texte (`T`)** : il pose un paragraphe à la même taille que le panneau et que `Ctrl` + `Alt` + `T`. Avant, le texte était deux fois plus petit.
- **Panneau Texte au clavier** : `T` puis `Entrée` pose un paragraphe, comme un clic. Le titre est à une flèche.
- **Étiquette d’un post-it** : seule, elle prend la largeur de son nom au lieu de toute la note, aussi dans les exports.
- **Clic droit** : plus aucune ligne encadrée d’avance. Au clavier, rien ne change.
- **Dupliquer (`Ctrl` + `D`)** : la copie ne se pose plus sur un objet voisin. Elle va un peu plus loin à droite, ou dessous.
- **Texte collé** : il a la taille d’un paragraphe du panneau. Les textes déjà posés ne changent pas.
- **Vote** : l’invitation dit qui le lance, quand vous voyez déjà cette personne parmi les présents.
- **Point de connexion** : un clic crée l’objet suivant et place aussitôt le curseur dedans.

### Corrigé

- **Volet « Propriétés »** : il ne couvre plus l’objet choisi. La vue glisse juste ce qu’il faut, et revient quand il se ferme.
- **Paragraphe ajouté depuis le panneau** : il ne s’écrit plus par-dessus le titre voisin.
- **Infobulles** : entières sous la barre du haut ; sur une fenêtre étroite, elles ne couvrent plus les outils voisins.
- **Tableau vide ouvert à plusieurs** : le premier post-it de quelqu’un ne déplace plus la vue des autres quand ils le voient déjà.
- **Présenter** : un message affiché juste avant ne reste plus sur la première étape.
- **Ligne ou connecteur ajouté au clavier** : il ne se colle plus au trait d’avant.
- **« Vider le contenu » d’un post-it** : vider, changer un style, puis annuler les deux rend bien le texte. Avant, la seconde annulation était refusée.
- **Mode privé** : contrôles renforcés ([ce que la 1.0.7 laissait faire](docs/security/corrigees.md#corrigées-par-la-108)).
- **Associer votre identité d’organisation** : refusée, la page dit enfin pourquoi, et à qui demander l’autorisation ou la réactivation.
- **Changer de compte pendant l’administration** : l’accueil s’ouvre toujours sur « Accueil ».
- **Lecteur d’écran** : la description demandée juste après un déplacement n’est plus remplacée par lui.
- **Modèles** : contrôles renforcés ([ce que la 1.0.7 laissait faire](docs/security/corrigees.md#corrigées-par-la-108)) ; l’administration d’un espace peut retirer un modèle suspendu, sans voir ce qu’il contient.
- **Étiquette d’une liaison de carte mentale** : tapée quand la liaison réseau tombe, elle revient à son auteur au lieu de se perdre.

### Documentation

- **[Faiblesses corrigées, en clair](docs/security/corrigees.md)** : ce que les versions 1.0.5 et 1.0.6 laissaient faire, qui pouvait en profiter, et quoi vérifier chez vous.

## 1.0.7 · 30 décembre 2026

**En bref**

- **Écrire à deux dans le même texte ou la même cellule** : les deux textes se réunissent, chacun garde son style.
- **Copier jusqu’à 600 objets**, même avec une grille, un tableau ou des mots mis en forme, en une seule annulation.
- **« PowerPoint modifiable »** : les tableaux de cellules deviennent de vrais tableaux.
- **Journal d’un espace** : une restriction levée sur un tableau a sa ligne, avec l’avant et l’après.

**À savoir avant de mettre à jour** : la base ne change pas, et depuis la 1.0.4 personne ne se reconnecte. Le retour à la 1.0.6 reste possible.

### Nouveau

- **Tableaux dans « PowerPoint modifiable »** : un tableau de cellules devient un vrai tableau PowerPoint, avec ses couleurs, ses cellules fusionnées, ses mots mis en forme et ses liens. Les lignes et les colonnes masquées n’y sont pas. Une image, une icône ou un connecteur dans la zone fait encore refuser l’export.
- **Fenêtre « Actions »** : « tableau dynamique », « planificateur » et « émoji » s’y trouvent, et bien d’autres mots courants y mènent : dessin, sondage, imprimer, calendrier, fond, « suivez-moi ».
- **Copier jusqu’à 600 objets avec une grille, un tableau ou une mise en forme** : doubler ou coller, en une seule annulation. Au-delà de 200 objets, la copie réunit jusqu’à 60 zones, tableaux, cartes, images et autres objets particuliers. Couper garde ses limites.
- **Journal d’un espace : « Restriction levée sur un tableau »**, avec le niveau d’avant et celui d’après. Si le tableau part ensuite de l’espace, la ligne de son départ le rappelle, avec la date et la personne. Sur un tableau que vous n’ouvrez pas, un niveau posé par l’analyse automatique n’est pas nommé.
- **« Grouper » au clic droit** : proposé jusqu’à 600 objets, comme le raccourci.
- **Déplacer un tableau vers un autre espace** : si votre espace le conserve, la fenêtre le dit d’emblée, sans attendre la confirmation.
- **Journal d’un espace, règles des membres** : chaque règle changée a sa ligne, avec son sens : invitations par les éditeurs, création de salons.

### Changé

- **Annuler une copie de plusieurs objets** : si quelqu’un en a changé un depuis, il reste avec ce qui en dépend, et les autres partent. Avant, toute l’étape se perdait.
- **Fichier CSV du journal** : une dernière colonne, `board_withheld`, marque les lignes dont le tableau vous est tu, comme à l’écran. Avec le détail des classifications, trois colonnes disent ce qui a été levé, quand et par qui.

### Corrigé

- **Écrire à deux dans un texte mis en forme** : les deux textes se réunissent, avec leurs styles, comme pour un texte simple. Si vous récrivez tous deux le même mot, le vôtre reste affiché, à copier.
- **Écrire à deux dans la même cellule** : les deux ajouts se réunissent. Une date, un nombre ou un choix ne se mélange jamais.
- **Copie d’un tableau de cellules, supprimée puis remise** : la duplication s’annule encore.
- **Tableau dynamique qui demande « Que voulez-vous suivre ici ? »** : un double-clic puis la frappe ne changent plus d’outil.
- **Session finie pendant qu’on écrit dans une cellule** : le texte se perdait. Il attend maintenant sur l’écran de connexion.
- **Date d’un tableau dynamique dont un mot est mis en forme** : elle s’affiche comme les autres dates.
- **Étiquettes et noms de tableau en arabe ou en hébreu, export SVG** : la ponctuation est à sa place.
- **Commentaires** : modifier, déplacer, résoudre ou supprimer est refusé si un autre compte est entré dans le même navigateur.
- **Liens d’invitation copiés à la main** : fermer la fenêtre ne demande plus rien. Une fois les liens prêts, le clavier est toujours sur « Copier le lien ».
- **Rétablir un contenu retiré** : 180 objets reviennent trois fois plus vite, et les autres attendent moins.
- **Grands gestes et regroupements de post-it** : le service répond mieux quand plusieurs personnes en font en même temps.
- **Étapes masquées, classification automatique** : plusieurs contrôles renforcés. [Ce que la 1.0.6 laissait faire](docs/security/corrigees.md#corrigées-par-la-107).
- **Fichiers du tableau** : quand quelqu’un ajoute ou change un fichier, vos boutons ne bougent plus sous la souris.
- **Windows** : fenêtre fermée pendant une copie, le lancement suivant range le conteneur resté là.

## 1.0.6 · 29 décembre 2026

**En bref**

- **Un gros geste ne fait plus attendre les autres** : grande copie, tableau archivé rouvert, contenu posé, commentaire suivi par toute une salle.
- **Beaucoup de visiteurs à la fois** : leurs gestes s’enregistrent bien plus vite.
- **Kubernetes à un seul pod** : une demande partie pendant un redémarrage ne reste plus sans réponse jusqu’à deux minutes.
- **Chacun invite et crée ses salons** : un éditeur invite sur son tableau, tout membre crée un salon, **dès la mise à jour**. Pour réserver ces droits à l’administration : « Administration de l’espace », « Partage et visiteurs », « Ce que les membres peuvent faire ».
- **Changer un tableau d’espace** : un aperçu dit d’abord qui gagne et qui perd l’accès.
- **Textes** : l’arabe et l’hébreu se lisent et s’écrivent dans le bon sens, et un texte commencé se perd moins facilement.

**À savoir avant de mettre à jour** : sur Kubernetes à un seul pod, chaque redémarrage coupe environ trois secondes de plus. La première mise à jour depuis la 1.0.5 peut encore laisser une demande sans réponse : c’est l’ancienne version qui s’arrête. Une étape s’ajoute à la base pendant le service ; le retour à la 1.0.5 reste possible, et les réglages neufs se retrouvent à la mise à jour suivante.

**À faire avant de mettre à jour, si l’IA est réglée avec `CANEVIF_AI_PERSONAL_BOARDS=0`** : nommer les espaces autorisés dans `CANEVIF_AI_SPACES`. Sans cette liste, l’IA se ferme dans tous les espaces, et Canevif le dit à son démarrage. Avant, chacun la rouvrait en créant son propre espace. [Réglages de l’IA](docs/operations/ia-installation.md#limites).

### Nouveau

- **Inviter en tant qu’éditeur**, au plus avec son propre droit. Ses liens se ferment dès qu’il perd ce droit ; le propriétaire voit qui a créé chacun, et peut l’interdire dans les réglages du tableau.
- **Créer un salon sans administrer l’espace**, jusqu’à cinq par jour. Qui crée un salon en devient éditeur, administration comprise.
- **Déplacer un tableau vers un salon d’un autre de ses espaces.** Les droits venus de l’ancien espace, les invitations, le lien visiteur et les intégrations s’arrêtent.
- **Montrer les animateurs aux visiteurs en lecture** : réglage du tableau, éteint au départ. Ils voient leur nom, eux seuls, et peuvent suivre leur vue.
- **Suivi des fils** : qui ouvre un fil de commentaires le suit d’office et peut arrêter.
- **Tableau dynamique, colonnes** : nouveaux types Nombre, Paragraphe, Choix multiple et Adresse web. Changer de type ne modifie aucune valeur.
- **Tableau dynamique, choix** : les choix d’une colonne s’ajoutent, se renomment, se colorent, se rangent et se suppriment. Un choix encore utilisé dit à quelles lignes.
- **Tableau dynamique, vues** : plusieurs vues « Tableau » et « Colonnes », chacune avec son regroupement, son tri, ses filtres et ses colonnes masquées.
- **Mots d’une cellule** : gras, italique, code, couleur et lien sur les mots choisis ; « * » puis une espace commence une liste.
- **Arabe et hébreu** : les textes se lisent, s’écrivent et s’exportent de droite à gauche, mêlés ou non de mots latins et de chiffres.
- **Salon** : « Archivés » montre vos tableaux archivés depuis ce salon et les rend. Sa tuile a le menu … de sa page.
- **Recherche de l’accueil** : les résultats se resserrent sur un espace de travail ou sur un propriétaire. Changer d’espace garde la recherche.
- **Nom d’un espace de travail** : il se change dans « Administration de l’espace », « Vue d’ensemble ».
- **Inviter dans un espace** : plusieurs adresses à la fois, un lien pour chacune, à copier d’un coup ou à envoyer de votre messagerie.
- **Visiteur en lecture** : « Demander à modifier », en haut du tableau, prévient le propriétaire.

### Changé

- **Étapes masquées du plan** : elles restent masquées dans une copie, une archive JSON ou une version rouverte. Qui ne peut pas les révéler reçoit l’archive sans elles ; la fenêtre le dit avant, et l’archive de plusieurs tableaux dit combien manquent.
- **Mode privé** : pas de réactions pendant une manche ; un visiteur y relit les totaux d’un vote terminé.
- **Confidentialité et comptes d’un espace** : plusieurs contrôles renforcés, dont l’association d’une identité d’organisation. [Ce que la 1.0.5 laissait faire](docs/security/corrigees.md#corrigées-par-la-106).

### Corrigé

- **Post-it écrit hors ligne avant une manche anonyme manquée** : il revient à son auteur au lieu de paraître sous son nom.
- **Tableau dynamique** : les dates suivent la langue de la personne, dans ses vues ajoutées aussi.
- **Mots mis en forme dans un tableau** : ils se voient aussi sur le tableau blanc et dans les images, PDF, SVG et PowerPoint en image, et non plus dans les seules propriétés.
- **Atelier avec une centaine de visiteurs** : quand tous écrivent, un geste s’enregistre le plus souvent en moins d’une seconde, au lieu de cinq.
- **Commentaires suivis par beaucoup de personnes** : une rafale de commentaires ne bloque plus le service.
- **Dupliquer un tableau de plus de 10 000 objets, ou avec une vidéo**, et **rouvrir un grand tableau archivé** : les autres continuent de travailler pendant ce temps.
- **Poser ou retirer un contenu de la bibliothèque, ranger des post-it en grille, mettre un tableau en favori** : le reste du service répond pendant le geste.
- **Page restée sans réponse** : après cinq secondes de silence, une lecture, ou la création d’un tableau ou d’un commentaire, repart seule, sans doublon.
- **Kubernetes à un seul pod** : éteint, Canevif refuse aussitôt les nouvelles demandes pendant trois secondes, le temps que Kubernetes cesse de lui en envoyer.
- **Texte mis en gras sans connexion** : il n’empêche plus d’écrire ailleurs et part seul au retour. Refusé, il vous revient.
- **Légende, étiquette ou lien refusés** : votre texte revient dans « Texte non ajouté ».
- **Tableau protégé par votre organisation** : un texte commencé quand votre identité est à revérifier attend dans l’onglet, sans s’afficher, puis vous revient.
- **Texte plus long que son objet** : la ligne où vous écrivez reste visible.
- **Texte refermé vide, ou vidé** : il ne reste plus sur le tableau. « Annuler » rend celui qui avait un texte.
- **Gras, italique ou couleur sur plusieurs textes** : les mots déjà mis en forme suivent.
- **« Appliquer le style »** : la police, le souligné et le barré suivent aussi.
- **Lignes collées en mode privé** : chacune devient un post-it privé.
- **PowerPoint modifiable** : les étiquettes et les liens des objets suivent.
- **Safari et clavier japonais** : valider un mot ne ferme plus le champ.
- **Journal** : télécharger le fichier d’un tableau, seul, dans un lot ou en PowerPoint modifiable, y laisse une ligne par personne, tableau et jour.
- **Lien visiteur avec phrase** : une salle entière entre avec la bonne phrase. Seules les phrases fausses comptent.
- **Déconnexion** : ce navigateur oublie vos tableaux récents, vos dernières vues et vos lectures. Un travail pas encore envoyé vous attend, chiffré.
- **Tableau gelé** : les sous-titres d’une vidéo ne se retirent plus et ne se remplacent plus.
- **Exports par zone et d’une partie choisie** : ils s’arrêtent aux limites du canevas.
- **Étapes masquées** : un export en image, PDF, PowerPoint ou CSV ne contient leur contenu que pour qui peut les révéler. Les autres obtiennent un cadre « Étape masquée » ; un export JSON part sans elles. La fenêtre d’export le dit avant.
- **Tableaux intégrés à un site** : beaucoup de lecteurs à la fois ne ralentissent plus Canevif.
- **Gros tableaux** : les ouvrir à plusieurs, en enregistrer une version ou les exporter en PowerPoint modifiable ne fait plus attendre les autres.
- **Première installation** : importer ou dupliquer un gros tableau prend quelques secondes, au lieu de vingt et plus.
- **Invitations** : une personne retirée d’un espace ne peut plus y revenir avec l’invitation d’un autre, gardée de son administration. Après une connexion d’entreprise manuelle, vous revenez à votre invitation. Un message vous dit que votre propre lien, essayé, reste valable.
- **Jetons de lecture sans HTTPS** : la fenêtre dit ce qui manque et avec quels réglages.
- **Serveur sans place** : la page le dit, au lieu d’une erreur sans cause.
- **Exploitation** : réglage faux au démarrage dit en français ; jeton d’annuaire expiré et appels de groupe perdus écrits au journal, avec quoi faire.
- **Windows, Kubernetes** : une mise à jour efface l’image de la version qui ne sert plus au retour, et elle seule.
- **Documents joints au ZIP** : plus de lien cassé.
- **Guide à plusieurs pods** : quoi faire quand le nœud de PostgreSQL est perdu.
- **Planificateur** : son volet règle le titre, les noms, l’ordre et l’ajout des colonnes. Il s’ouvre à la pose, sauf sur un petit écran.
- **Plus de 200 objets choisis** : copier, couper et doubler vont jusqu’à 2 000 objets simples, en une seule annulation. Avec une grille, un tableau, un croquis ou un texte mis en forme, la limite reste de 200.
- **Grouper et dissocier** : jusqu’à 600 objets d’un seul geste, au lieu de 200. Un groupe fait au même moment par une autre personne n’est plus remplacé : Canevif vous le dit.
- **Cartes mentales** : un nœud suit la taille de son texte et écarte ses voisins ; verrouiller une carte verrouille sa branche repliée ; deux ajouts au même instant ne se recouvrent plus.
- **Zones** : « Zone seule » accepte un objet verrouillé ; plusieurs post-it entrent ensemble dans une grille ; une zone rangée dans une autre s’ajoute au plan, sous celle qui la tient.
- **Flèche dont l’objet part avec sa zone** : elle reste où on la voyait, et l’annulation la rend.
- **Recherche** : « Tout sélectionner » ouvre les branches repliées, « suivant » continue après une suppression, et un tableau montre la cellule trouvée.
- **Pendant une saisie** : le bouton du milieu déplace la vue sans fermer le texte, et la barre ne couvre plus le champ.
- **Annuler sur un texte importé** : il retrouve sa hauteur.
- **Bout d’une flèche accrochée à un tableau** : le tirer déplace la flèche, et ne change plus la taille du tableau.
- **Double-clic rapide au bord d’un tableau** : la cellule s’ouvre.
- **« Fermer la visite »** vaut pour tous les onglets du lien, et s’affiche toujours comme un départ.
- **Texte commencé quand la session finit** : il attend votre retour dans l’onglet.
- **« Précédent » à l’accueil** revient à la page d’avant au lieu de quitter Canevif, et la liste reprend sa hauteur au retour d’un tableau.
- **« Réessayer » après une étoile refusée** refait le geste.
- **Lien visiteur ouvert avec un compte sans accès** : votre nom est déjà rempli, et la page ne vous envoie plus vers « Tableau introuvable ». « Précédent » n’annonce plus un lien expiré.
- **Compte désactivé dans un espace** : la page d’un tableau introuvable le dit et permet de demander votre réactivation.
- **Écrire au bord de l’écran ou sous un volet** : la vue glisse pour montrer ce que vous tapez.
- **Rechercher en mode privé** trouve aussi vos propres objets.
- **Changer de nom pendant une présentation** : les autres voient aussitôt le nouveau.
- **Commentaires résolus** : un vieux fil jamais ouvert ne paraît plus « Non lu » après la mise à jour ; une réponse neuve, si.
- **Commentaire d’un visiteur** : si le post-it disparaît ou si le lien est retiré pendant la frappe, la phrase entière lui revient, et rien ne se pose sur le tableau. Commencer un autre commentaire n’efface plus le premier.

### Exploiter

- **Inscriptions par mot de passe** : 300 par adresse réseau en cinq minutes, de quoi inscrire une salle entière. `CANEVIF_REGISTRATIONS_PER_NETWORK` change ce nombre.

## 1.0.5 · 29 décembre 2026

**En bref**

- **Votre texte et ceux des autres** : objet verrouillé, supprimé ou changé pendant que vous écrivez, coupure, second onglet, mode privé : le texte revient ou se réunit, au lieu de se perdre.
- **Annuler et rétablir** : un geste arrêté par un verrou ou par une autre personne ne bloque plus les précédents.
- **Flèches** : plus de crochet entre objets proches ; l’aller et le retour s’écartent.
- **Tableaux de cellules** : taper dans une ligne ou une colonne neuve, coller une plage et travailler à deux sans erreur.
- **Ateliers** : une coupure brève n’arrête plus la présentation ; vote, minuteur et mode privé reprennent où ils en étaient.
- **Téléphone et clavier** : pincer agrandit partout, et le clavier reste où vous étiez.
- **Installation** : `-Restaurer` sous Windows, un script de mise à jour sous Linux, et des arrêts qui disent quoi faire.

**À savoir avant de mettre à jour** : personne n’a à se reconnecter depuis la 1.0.4. Une étape s’ajoute à la base pendant le service, et le retour à la version d’avant reste possible.

### Nouveau

- **Windows, remettre une copie** : `canevif.ps1 -Restaurer`, suivi du dossier de la copie, rend vos comptes et vos tableaux. Les données d’aujourd’hui sont copiées d’abord. Comme toute restauration, elle ferme les liens et les sessions de la copie.
- **Linux, mise à jour et retour** : un script garde tous les réglages de Canevif en marche, sauvegarde la base et construit la nouvelle version avant d’arrêter l’ancienne. Employer la nouvelle ligne du [guide](docs/operations/installation.md#linux-avec-docker).
- **Kubernetes sur un PC** : `-Sauvegarder` copie la base à la demande. La sauvegarde de nuit se rattrape si le PC était éteint.
- **Base PostgreSQL de votre organisation avec plusieurs pods** : une pièce toute prête.
- **PDF et PowerPoint par zone** : les pages suivent vraiment l’ordre du plan, post-it et textes compris ; les zones absentes du plan viennent ensuite.
- **Export CSV** : couleur et taille de chaque objet, et une partie du tableau à cadrer.
- **PowerPoint avec un graphique** : il s’importe. Le graphique n’est pas repris, et l’aperçu le dit.

### Corrigé

**Écrire, coller et étiqueter**

- **Objet verrouillé ou supprimé pendant que vous écrivez** : votre texte vous revient aussitôt, avec la fin de votre phrase.
- **Ctrl+Z dans un texte** : il défait un mot, plus une lettre. Les raccourcis marchent aussi avec un clavier russe ou grec.
- **Taper juste après Tab** : le second texte n’est plus perdu si vous le terminez avant que le post-it suivant s’ouvre.
- **Mots coupés** : le texte rétrécit avant de couper un mot courant. Les guillemets restent avec leur mot.
- **Long document** : au-delà de cent paragraphes, il se colle en plusieurs textes, et un seul Ctrl+Z les retire.
- **Listes** : une liste décalée se colle, et Retour arrière ôte une puce.
- **Étiquettes** : chacune a sa puce tant que la place suffit. Choisir une couleur pour un nom connu la change sur tout le tableau.
- **« Ranger en grille »** : une rangée posée à la main garde son ordre.
- **Visiteur qui colle un texte avec un lien** : le texte se pose, sans l’adresse.

**Choisir, déplacer et travailler à plusieurs onglets**

- **Même note écrite hors connexion dans deux onglets** : les deux textes sont gardés, sans doublon. S’ils ne peuvent pas se réunir, le vôtre revient dans « Texte non ajouté ».
- **Supprimer une zone ou un tableau avec son contenu** : si un objet y arrive pendant la question, rien n’est supprimé et la page le dit.
- **Planificateur verrouillé** : une colonne ne s’y ajoute ni ne s’en retire plus. La page demande de le déverrouiller d’abord.
- **Fond verrouillé** : `Maj` et glisser depuis une forme ou une image verrouillée trace un cadre de sélection.
- **`Ctrl+Alt+N`, `M`, `X` et `L`** répétés posent côte à côte, plus l’un sur l’autre.
- **Poignées** : cliquer sur une poignée ne change plus la taille. Un petit objet vu de loin suit le bon coin, et un objet réduit au minimum garde son bord opposé en place.
- **Position et taille dans les Propriétés** : Entrée valide, et une valeur impossible rend la vraie. Un objet placé hors de sa zone la quitte.
- **Aligner des zones** emmène leur contenu, et chacune garde le sien.
- **Gomme** : un dessin choisi garde tous ses morceaux choisis après une coupe.
- **Connecteurs** : reposer un bout au même endroit n’ajoute plus d’étape à annuler.
- **Clavier** : après Échap, `Alt+H` entre de nouveau dans le groupe choisi.
- **Chat du curseur** : la bulle ne se cache plus sous la barre d’outils.
- **Kanban au téléphone** : les dates s’affichent en entier.

**Annuler et rétablir**

- **Geste arrêté par un verrou** : il attend, et les plus anciens s’annulent. Le verrou levé, il s’annule à son tour.
- **Plusieurs objets changés ensemble, l’un supprimé par quelqu’un** : le changement s’annule sur les autres.
- **Objet sorti d’une zone, verrouillée ensuite** : il reprend sa place, et la page dit qu’il n’est plus dans la zone.
- **Objet remis** : il reprend son rang, entre ce qu’il couvrait et ce qui le couvrait. Les copies aussi gardent leur ordre.
- **`Ctrl+Z`** marche aussi depuis un curseur de réglage.
- **Clic simple dans une sélection de plusieurs objets** : il ne garde que l’objet cliqué. Glisser emporte toujours tout.

**Tableaux et cellules**

- **« + » d’une ligne ou d’une colonne** : le nom se tape aussitôt dans la cellule neuve, au lieu de choisir un outil.
- **À deux dans un tableau** : plus d’erreur quand tout est enregistré, et chacun annule sa saisie sans toucher aux cellules de l’autre.
- **Colonne d’un tableau dynamique** : un clic sur son nom montre ses commandes. Un type que ses valeurs ne permettent pas est grisé.
- **Coller des cellules** : le tableau montre tout le texte, et peut arriver en tableau dynamique. Une colonne copiée se recolle en colonne.
- **Case décochée, puis texte tapé aussitôt** : le texte s’enregistre.
- **Double-clic près d’un trait** : la cellule voisine s’ouvre. La barre d’objet ne cache plus les poignées des colonnes.
- **Très grands tableaux** : le zoom saccade moins.

**Grands tableaux et travaux longs**

- **Importer, dupliquer ou rouvrir un grand tableau** : les autres personnes ne sentent plus d’arrêt pendant ce temps. Le nouveau tableau paraît d’un coup, une fois complet.
- **Copie relancée après une coupure** : elle rend celle qui est déjà faite, au lieu d’en créer une deuxième.
- **Import par lot, mots clés et transcription** : chaque compte a son tour ; un compte très actif ne prend plus toutes les places.
- **Flèches entre objets proches** : plus de crochet. Le coude se place au milieu, et deux objets presque alignés se relient d’un trait droit. Les tracés faits à la main ne changent pas.
- **Aller et retour entre deux objets** : les deux flèches s’écartent, leurs textes aussi.
- **Texte d’une flèche** : il passe à la ligne, puis rapetisse, avant d’être coupé.
- **Plusieurs flèches choisies** : style, bouts et trajet changent ensemble.
- **Deux objets créés du même côté** : le second se range à côté du premier, au lieu de le cacher.
- **Flèche copiée seule** : elle garde sa longueur et son chemin. `Maj` redresse aussi un connecteur tracé dans le vide.
- **Objet relié supprimé** : la flèche reste où on la voyait, et l’annulation la rattache.
- **Branches repliées d’une carte mentale** : elles se copient, s’agrandissent, se cherchent et se remplacent avec la carte.
- **Aligner et ranger** : une idée emmène sa branche, et un objet tourné compte comme on le voit.
- **Zone pleine** : le post-it suivant se pose entièrement dehors, plus à cheval sur le bord.
- **Zone en grille** : même contour gris que les autres zones, sauf couleur choisie.

**Téléphone, clavier et affichage**

- **Pincer à deux doigts** sur une carte, une note privée, une cellule, un commentaire ou un recadrage agrandit le tableau, au lieu de déplacer ou de modifier l’objet. Pendant qu’on écrit, la page ne grossit plus.
- **Clavier** : après un bouton qui s’éteint ou disparaît, on reste au même endroit au lieu de repartir du haut de la page. Dans ce cas, `Suppr` attend votre geste suivant.
- **Volets** : Commentaires et Question à choix prennent le clavier quand on les ouvre avec lui. Échap ferme aussi le Journal d’activité, la Discussion et la Question à choix.
- **Clavier suisse ou allemand** : `Ctrl+-` réduit de nouveau la page au lieu d’ouvrir « Actions ».
- **Téléphone couché** : la barre d’outils, les panneaux d’outils et les réglages restent entiers et défilent.
- **Stylet** : il déplace un objet même paume posée, et son bouton ouvre le menu.
- **Au doigt** : les champs des fenêtres et des volets s’écrivent en plus grand.
- **Contraste élevé et fonds foncés** : les couleurs, l’outil choisi et les numéros de ligne se voient.
- **Tableau dynamique** : le « + » ne passe plus par-dessus une liste ouverte, et le tableau blanc ne glisse plus quand on parcourt les colonnes au clavier.
- **Consigne de la carte mentale** : visible sur ordinateur.

**Exports, fichiers reçus et versions**

- **Fond d’un texte** : gardé dans l’export JSON, dans une version enregistrée, dans le tableau créé depuis elle et dans ce que vous y récupérez. Les versions déjà enregistrées ne l’ont pas. Une version plus ancienne de Canevif refuse un fichier JSON qui contient de tels fonds, sans rien créer.
- **Versions** : elles gardent le fond du tableau, et les jalons aussi pour les versions automatiques.
- **Dupliquer un tableau** : la vue de départ, la taille du canevas et la couverture suivent. Réessayer après une coupure ne fait plus deux copies, ni deux versions.
- **SVG** : mots mis en forme dans les formes, espaces, transparences et adresses des cellules.
- **PowerPoint modifiable et Visio** : textes centrés dans leur forme ; branches des cartes mentales dans Visio.
- **Images reçues** : une photo incomplète est refusée au lieu d’être posée à moitié. Dessins SVG en em, en rem ou avec d’anciens accents. Image copiée depuis un document.
- **PDF reçus** : réponses des formulaires visibles, pages numérisées à 600 points par pouce.
- **CSV et Excel** : « 2,5 » reste entier dans un fichier à points-virgules ; une petite feuille s’importe à côté d’une longue.
- **Coupures** : le choix de collage et la fenêtre d’import Word restent ouverts ; un recadrage dont la réponse s’est perdue peut s’annuler. L’export et l’import JSON laissent le temps à une liaison lente.
- **Objet verrouillé par quelqu’un** : l’adresse que vous tapiez dans ses propriétés vous est rendue.
- **Ctrl+P** : le tableau garde ses proportions, sans l’interface.

**Données et copies**

- **Données absentes de Docker ou du cluster** : le script le dit au lieu de partir en silence d’une base vide.
- **Docker réglé sur un autre contexte** : le script Windows s’arrête sans rien toucher à l’autre Canevif, et dit comment revenir au bon.
- **Disque plein pendant une copie** : plus d’archive incomplète qui ressemble à une bonne.
- **Clé des liens visiteurs** : copiée même si le conteneur de Canevif a été supprimé.
- **Guide de restauration** : commandes corrigées pour Kubernetes et OpenShift, à un ou plusieurs pods.

**Installations et mises à jour bloquées**

- **Windows** : la mise à jour passe même si l’image d’avant a été effacée de Docker. Un port déjà pris est annoncé avant tout changement. Une première installation coupée se reprend ; si sa base est inutilisable, le script dit comment la refaire.
- **Ligne à coller** : elle réemploie le dossier déjà téléchargé, ne laisse plus de dossier incomplet et s’arrête si le réseau se fige. Elle accepte un proxy avec mot de passe.
- **Kubernetes** : Canevif démarre même si le DNS extérieur ne répond pas.
- **Certificat de la base** fabriqué un jour où l’horloge avançait : il se refait seul avec Compose et sous Windows.

**Commentaires, partage et recherche**

- **« Partager mon curseur »** décoché le reste, après un rechargement et dans tous vos onglets du même navigateur.
- **Long fil** : la réponse d’une autre personne ne vous ramène plus en bas. Les réponses ont le même ordre pour tous, et « Non lu » suit entre vos onglets.
- **Fil résolu** : une réponse écrite après sa résolution s’y signale « Non lu ».
- **Mentionner souvent la même personne** : au-delà de dix fois en dix minutes, le commentaire part quand même, sans nouvel avis pour elle.
- **« Activité »** reste dépliée quand elle s’actualise.
- **Suivre au doigt** : toucher un avatar ouvre son menu, la vue ne saute plus. « Rassembler » marche juste après « Demander à être suivi ».
- **Recherche** : « l'école » trouve « l’école », « coeur » trouve « cœur », et les espaces insécables ne gênent plus. Les descriptions, étiquettes et libellés de branche se trouvent dans tous les modes.
- **« Tout afficher »** montre un contenu très étendu et les étapes masquées. **100 %** garde le centre de votre vue. `Ctrl` et la molette sur une barre agrandissent le tableau, pas la page.
- **Onglet du navigateur** : il porte le nom du tableau ou de la page.
- **Lien d’invitation** : l’ouvrir vous-même pour l’essayer ne le détruit plus, si le tableau est à vous ou si vous administrez l’espace.
- **Espace ou salon** : réessayer après une réponse perdue n’en crée plus un second.
- **Créer un compte** : l’adresse déjà tapée reste. Le menu d’un tableau défile dans une fenêtre basse.

**Présenter, voter et animer**

- **Présentation** : une coupure brève ne l’arrête plus pour tout le monde, la place attend trente secondes. Échap ferme d’abord les notes. Sa fin se dit aux membres, et chacun retrouve sa vue d’avant. Qui ne l’a pas rejointe range et supprime de nouveau dans les zones. La bande d’un vote ne cache plus le titre présenté.
- **Vote** : une voix posée sur un objet masqué ensuite se reprend. Un texte privé à reprendre ne cache plus le vote suivant. Le réglage en cours reste si le rôle d’animation est retiré. Le texte d’une étape masquée ou d’une copie liée n’apparaît jamais dans les résultats, même une fois l’objet supprimé.
- **Activités** : les choix d’un sondage à plusieurs réponses se lisent, et les longues réponses posées en grille ne sont plus coupées.
- **Minuteur** : il continue pendant une coupure, et changer le son n’efface plus « Temps écoulé ».
- **Mode privé** : un collage trop long dit ce qui a été coupé. Supprimer une note depuis un autre onglet, ou révéler pendant une saisie, rend le texte commencé. Un tracé interrompu par un droit retiré se dit.
- **Liens visiteurs** : prolonger un lien prolonge les visites ouvertes, sept jours au plus après sa création. Une visite fermée dit pourquoi. Le minuteur ne passe plus sous la bande du vote.
- **`H` maintenu** donne le laser même depuis un bouton de la barre.

### Amélioré

- **Place sur le disque** : sous Windows avec Docker, l’image d’une version qui ne sert plus au retour part à la mise à jour suivante.
- **Plusieurs pods** : ils se répartissent sur des nœuds différents quand c’est possible, même sans étiquette de zone.
- **Messages** : adresse réseau impossible, clé d’IA vide, volume manquant, pod sans place et certificat expiré sont nommés.
- **Pour qui anime** : `Ctrl+Maj+clic` sur un objet verrouillé permet de le déplacer, et `Ctrl+X` le coupe. Les autres restent devant le verrou.
- **Post-it dessiné** : sa barre ouvre le croquis, avec le crayon et la gomme.
- **Plan de présentation** : une étape se glisse à la souris par toute sa ligne ou sa tuile.

### Changé

- **Activité ouverte** : un bandeau « Répondre » l’annonce à chacun.
- **Mode privé** : « Tout révéler » devient « Terminer », à droite, comme pour un vote. Qui le lance en lit aussi l’explication.
- **Vote** : les types d’objets se choisissent aussi pour une sélection ou une partie du tableau. Supprimer un vote demande une confirmation claire.
- **Présentation** : le plein écran revient dans la barre.

## 1.0.4 · 28 décembre 2026

**À savoir avant de mettre à jour** : en HTTPS, chacun se reconnecte une fois. À plusieurs pods, cela peut arriver deux fois pendant la mise à jour, le temps que le dernier pod soit remplacé, et une connexion par l’organisation commencée à ce moment peut être à refaire. Ce que vous avez fait pendant l’arrêt s’enregistre après votre reconnexion.

### Corrigé

- **`Suppr` et `Retour arrière`** n’effacent un objet que depuis le tableau, jamais depuis un bouton, un volet, un menu ou un champ. Même règle pour `Ctrl+X` et `Ctrl+D`, et pour les visiteurs.
- **Cellules choisies** : `Suppr` les vide, au lieu de supprimer tout le tableau après le menu d’une cellule.
- **Hauteur dans les Propriétés** : la corriger ne supprime plus le post-it.
- **Fenêtres** : Échap, la croix ou un clic à côté ne jettent plus une longue saisie ; la page demande d’abord. Un clic à côté ne jette plus non plus un nom commencé.
- **Texte rendu** : si une autre personne supprime l’objet, retire votre accès ou lance un mode privé pendant que vous écrivez, votre texte revient dans « Texte non ajouté ». De même si le serveur le refuse après coup ou si la session se termine.
- **Propriétés et description du tableau** : elles n’écrasent plus ce qu’une autre personne vient d’écrire.
- **Commentaires** : la suite se tape sans attendre la réponse du serveur, et une réponse revient si son fil est supprimé.
- **Archiver pendant un mode privé** : la fenêtre dit combien d’objets privés seront perdus et le fait confirmer.
- **Photos** : ajoutées pendant que vous écrivez, présentez ou perdez la liaison, elles se posent ensuite. Si votre droit de modifier est retiré, la page le dit.
- **Recadrage** : il reste ouvert si quelqu’un déplace l’image, et dit pourquoi il se ferme.
- **Export JSON** : plus léger, donc moins souvent refusé à l’import. Il prévient s’il dépasse 15 Mo et compte les fichiers qu’il n’emporte pas.
- **Tableaux** : dates triées dans le temps, « 1 200 » compté dans les sommes, année « 27 » lue 2027. Cocher n’efface plus un texte.
- **Import Excel et CSV** : codes postaux, téléphones et pourcentages comme dans le classeur. Lignes, colonnes, feuilles, diapositives et objets masqués : laissés de côté et comptés.
- **Cellule avec un mot en gras** : s’écrit, se fusionne, se double et se supprime comme les autres, et garde son gras.
- **Plusieurs cellules** : `Ctrl+C`, `Ctrl+X` et `Ctrl+V` y marchent. Une plage d’Excel avec un guillemet n’est plus refusée. Un collage trop long dit ce qui a été coupé.
- **Écrire aussitôt après un double-clic dans une grille** : les premières lettres ne se perdent plus.
- **Zones** : `Ctrl+X` coupe un planificateur ; un texte s’y agrandit, une icône y change de couleur ; ce qu’on aligne ou relie hors d’une zone ne part plus avec elle.
- **Dessin** : un long trait ne s’arrête plus en route. Une flèche tenue s’annule d’un coup.
- **Mode privé** : une série de cent post-it s’enregistre en quelques secondes et ne se perd plus à la révélation.
- **Après une coupure** : supprimer un objet n’efface plus ce qu’une autre personne y a écrit ou verrouillé entre-temps. Il reste, et la page le dit. Même règle pour les visiteurs.
- **Écrire à deux dans le même post-it juste après l’avoir déplacé** : vos deux textes sont réunis, au lieu d’un brouillon refusé.
- **`Ctrl+Z` plusieurs fois de suite, pendant un enregistrement** : les derniers gestes s’annulent dans l’ordre, sans en oublier un.
- **Liaison coupée ou droit retiré au milieu d’un mot** : le mot entier s’enregistre au retour, ou vous revient.
- **Page rechargée au moment où un texte est refusé** : le texte ne disparaît plus avec elle.
- **« Texte non ajouté »** : cette fenêtre attend que vous ayez fini votre phrase avant de s’ouvrir.
- **Annuler, rétablir, ou supprimer une ligne de tableau avec son contenu** : ce qu’une autre personne vient d’y changer reste aussi.
- **Connexion renouvelée pendant que vous remplissez les Propriétés** : le brouillon d’une grille ou d’une description d’image reste sous vos yeux.
- **Page fermée avec des modifications en attente** : un autre de vos onglets sur ce tableau les enregistre aussitôt, sans passer sur un travail plus récent.
- **Droit de modifier retiré pendant l’envoi** : toute modification perdue se dit, même un simple déplacement.
- **Grandes sélections** : déplacer 1 000 objets s’enregistre en 3 secondes environ, au lieu de 15. Au-delà de 600 objets avec une zone, la page dit pourquoi rien ne bouge.
- **`Tab` sans liaison** : il ouvre le post-it suivant, comme en ligne.

### Changé

- **Rechercher** : `Suppr` n’efface plus l’objet depuis un résultat. Revenez d’abord au tableau, d’un clic ou avec `Alt+=`.

### Amélioré

**Comptes et connexions**

- **Mon compte** montre l’identité d’organisation associée et permet de la retirer. Une association récente se signale sur l’accueil. Changer de mot de passe propose aussi ce retrait, coché d’avance.
- **Connexion** : plusieurs personnes d’une même salle entrent ensemble, y compris par un lien protégé par une phrase. Un appareil déjà utilisé garde sa propre part d’essais.

### Exploiter

- **Mot de passe provisoire** (`manage-accounts.mjs password`) : il retire aussi l’identité associée. `--keep-identity` la garde.
- **Nouvelles commandes** `identity` et `address` : voir ou retirer une identité associée, lister et libérer une adresse que rien ne prouve. [Guide](docs/operations/sso-installation.md).
- **Annuaire Microsoft Entra** : une suspension envoyée en texte est acceptée.
- **Restauration** : les sessions, liens de visite, intégrations, jetons, invitations et accès général par lien de la sauvegarde sont fermés, même en changeant seulement de machine. La commande l’annonce, puis les compte. Recréer les liens utiles.
- **Plusieurs pods** : sur une machine très chargée, les pages reviennent plus vite quand un pod est remplacé.
- **API par jeton et participation aux activités** : chaque réseau a sa propre part de demandes.
- **Installation sous Windows** : le mot de passe d’un proxy ne s’affiche plus dans la fenêtre.

## 1.0.3 · 28 décembre 2026

Corrections de la 1.0.2. **Mise à jour conseillée à tous** : un croquis ou un texte de cellule ne se perd plus. PostgreSQL ne change pas.

### Corrigé

**Dessins et textes perdus**

- **Croquis de post-it** : si une manche privée commence, vos traits deviennent des dessins privés. Si la liaison tombe, ou si le post-it change, même à l’instant où votre doigt se lève, la page les garde et propose **Poser mon dessin**. Quitter le tableau avec un croquis ouvert prévient d’abord.
- **Tableau de cellules** : plusieurs cellules refusées à la suite reviennent toutes, dans une fenêtre à copier.
- **Dessin privé pas encore enregistré** à la fin de la manche : la page vous le rend.
- **Annuler et rétablir à plusieurs** : ce qu’une autre personne a changé depuis reste, même après une coupure, et la page le dit.
- **Cellules écrites hors ligne, puis page fermée** : si elles sont refusées au retour, leur texte revient à copier.
- **Fin du mode privé pendant que vous écrivez ou dessinez** : la phrase entière, l’objet en cours, une image ou un CSV encore en chargement vous reviennent, au lieu de partir sur le tableau.
- **Commentaire, note ou champ fermé par quelqu’un d’autre** pendant que vous écrivez, par exemple par « Faire suivre » : la suite de votre frappe n’agit plus sur le tableau. La fin d’un commentaire rejoint son brouillon.
- **« Texte non ajouté »** : cette fenêtre ne se ferme plus que par un bouton, pas par Échap ni par un clic à côté.
- **Droit de modifier retiré pendant une coupure** : la page dit aussi que des dessins ou des images n’ont pas été enregistrés.
- **Date d’une carte tapée au clavier** : elle s’enregistre entière, en sortant du champ ou avec Entrée. Avant, l’an 2 ou une date vide partait pour tout le monde.
- **Fond d’un texte** : gardé en copiant le texte et en dupliquant le tableau. L’archive JSON ne le contient pas encore.
- **Note ouverte pendant un enregistrement** : l’espace du début n’est plus avalée.

**Mode privé sans auteurs**

- Un texte ou un croquis repris au début de la manche prend un papier, une encre et une épaisseur ordinaires, pour ne pas désigner son auteur.

**Gestes**

- **Rétablir** : une copie dont on a changé le type revient dans ce type. Le raccourci marche aussi dans une cellule où rien n’est écrit.
- **Tout annuler, puis tout rétablir** : après une copie mise en forme, le texte d’un post-it ne manque plus. Un nœud de carte mentale et un tableau rangé dans une cellule retrouvent leur taille.
- **Outil glissé depuis la barre** : il pose toujours son objet, même si le tableau reprend le curseur pendant le geste.
- **Molette** : elle avance aussi sur la ligne entre deux rangées d’un tableau de cellules.
- **Texte écrit par quelqu’un d’autre** : il ne disparaît plus un instant quand il s’enregistre.
- **Neige** qui n’a pas pu se charger : redemandée d’elle-même.

### Amélioré

- **Serveur** : une page qui ne lit plus ses réponses ne garde plus de mémoire.
- **Page qui n’a pas pu s’ouvrir** : elle s’ouvre seule dès que le serveur répond, à la même adresse.
- **Mots** : « post-it » partout en français, « sticky note » partout en anglais.
- **Lecteur d’écran** : « Objet relié créé » est aussi dit à un visiteur.
- **En anglais**, « Étape masquée » est traduit sur la petite image d’un tableau.

## 1.0.2 · 27 décembre 2026

Corrections de la 1.0.1. **Mise à jour conseillée à tous** : elle évite plusieurs pertes de texte et resserre la sécurité. PostgreSQL ne change pas.

### Corrigé

**Textes et gestes perdus**

- **Visiteur** : ce qu’il tape pendant une coupure n’est plus perdu. Une liaison lente ne le met plus dehors avec « Ce lien a expiré ».
- **Mode privé** : un texte refusé par la manche revient à son auteur, même si quelqu’un a supprimé la note entre-temps. L’étiquette d’une liaison qu’il écrivait au lancement lui revient aussi.
- **Coupure pendant un geste** : un objet déplacé, une zone étirée ou une flèche en cours restent où vous les avez lâchés, et s’enregistrent au retour.
- **Vote arrivé après la fin** : la page le dit, au lieu de laisser croire qu’il a compté.

**Écrire à la suite avec Tab**

- Visiteur, dans une zone en grille : `Tab` ouvre le post-it suivant, au lieu de perdre ce qui est tapé.
- Dans un modèle, `Tab` passe au post-it vide suivant. Dans une zone pleine, la note suivante se pose dessous, sans en sortir.

**Annuler et rétablir**

- Une forme écrite, annulée puis rétablie, retrouve son texte.
- Un objet supprimé puis remis garde ses étapes d’avant : place, taille, mise en forme.
- La copie d’un tableau de cellules s’annule de nouveau après avoir été modifiée.
- Le choix de qui peut déverrouiller n’est plus perdu si l’on quitte l’objet aussitôt.

**Ouvrir Canevif**

- Si le serveur manque ou tarde, la page l’attend, au lieu de montrer la connexion ou de rester blanche.
- Une session fermée ailleurs ramène à la connexion.
- Une invitation déjà acceptée ramène où elle menait. Un espace complet le dit avant l’envoi de l’invitation.

**Sécurité**

- Un droit retiré pendant la préparation d’une réponse est vérifié de nouveau avant l’envoi.
- Le serveur referme ses fichiers dès qu’un envoi s’interrompt.

### Amélioré

- **Neige** : elle se pose sur le bord haut des post-it. Toujours éteinte par défaut, et pour soi seul.
- **Modèles** : ce que l’on ajoute se pose devant, et les textes se lisent sur le fond « Nuit ». Les tableaux déjà créés ne changent pas.
- **Fichiers** : un CSV d’Excel s’importe avec ses accents ; une zone colorée s’exporte en PowerPoint modifiable.
- **Textes de l’écran** : « Post-it » partout, petits textes gris plus lisibles.
- **Recherche** : « coeur » trouve « cœur », et l’inverse.
- **Textes très longs et contours en tirets** : affichés plus vite.
- **Accueil et administration** : noms longs, arabes ou hébreux bien coupés, membres d’un salon comptés, panneaux ouverts à l’écran.

### Exploiter

- Un réglage faux au démarrage se lit en une phrase ; un interrupteur mal écrit est annoncé.
- Le journal dit pourquoi une connexion d’entreprise est refusée, sans donnée personnelle. L’écran donne un code qui retrouve la ligne.
- Une panne de PostgreSQL, disque plein compris, est nommée dans le journal.

## 1.0.1 · 27 décembre 2026

Corrections de la 1.0.0. **Mise à jour conseillée à tous** : dans la 1.0.0, un clic droit pouvait figer la page. PostgreSQL ne change pas.

### Corrigé

- **Page figée par un clic droit**, ou en choisissant plusieurs objets. Cela arrivait à de rares places, après un déplacement ou un dessin à un zoom autre que 100 %. Ce qui était enregistré n’était pas touché.
- **Mode privé** : un texte écrit pendant la manche mais reçu après sa fin ne se montre plus à tout le monde. Il revient à son auteur, qui choisit de le montrer ou non.
- **Texte refusé en mode privé** : il n’est plus renvoyé tout seul après la fin, et le corriger n’affiche plus « modifiée par quelqu’un d’autre » à tort.
- **Objet lâché ou texte écrit par une autre personne** : il ne repasse plus un instant par son ancienne place ou son ancien contenu quand le réseau ou le serveur est lent.
- **Serveur figé quelques secondes** : les personnes actives ne sont plus déconnectées à son réveil.
- **Stockage du navigateur bloqué** : vos modifications partent quand même après trois secondes, avec un avertissement.

### Amélioré

- **Neige** : de vrais flocons, qui tombent dans le tableau et le suivent quand on se déplace. Elle reste éteinte par défaut, et pour soi seul.

### Exploiter

- L’effacement des volumes de l’ancien nom vérifie mieux qu’ils sont bien ceux de Canevif, et que les clés ont été copiées.
- `jose`, la bibliothèque de connexion d’entreprise, passe à la version 6.3.1.

## 1.0.0 · 26 décembre 2026

Première version numérotée.

### Utiliser

- Un tableau sans bord : post-it, texte, formes, flèches, dessin, images, icônes, zones, tableaux, cartes mentales et 28 modèles.
- À plusieurs : curseurs et frappe en direct, suivi d’une personne, commentaires, mentions et réactions.
- Ateliers : minuteur, votes, mode privé, sondages et quiz, présentation commune.
- Partage par personne, par lien, ou avec des visiteurs sans compte.
- Imports PDF, Excel, CSV, Word, PowerPoint, Visio, Draw.io et Mermaid. Exports PNG, PDF, SVG, PowerPoint, CSV et JSON.
- Interface en français et en anglais, utilisable au clavier et sur téléphone.

### Exploiter

- **Une seule ligne à coller sous Windows**, pour installer ou mettre à jour, avec Docker ou Kubernetes. Sinon, Docker Compose, ou Kustomize sur Kubernetes et OpenShift.
- **`-MettreAJour` suit les versions numérotées**, publiées et contrôlées. Celui d’une version d’avant ne voit pas la 1.0.0 : prendre la ligne à coller.
- PostgreSQL 16.16 est la seule base. Un ou plusieurs pods.
- **Un processeur x86-64-v3, avec AVX2, est nécessaire** : les scripts Windows le vérifient avant d’arrêter la version en place. [Le vérifier ailleurs](docs/operations/postgresql.md#processeur-nécessaire).
- Node.js 24.24.0.
- Une mise à jour retire seule les restes de l’ancien nom. `-EffacerAncienNom` efface aussi, sur demande, les anciens volumes.
- Arrêt mesuré pour la mise à jour de PostgreSQL : environ 15 secondes avec Docker, 25 à un pod, 7 à 8 à plusieurs pods.
- Connexion d’entreprise OpenID Connect, annuaire SCIM, journal d’audit, administration générale.
- IA compatible OpenAI, absente tant qu’elle n’est pas réglée.

### Licence

- Canevif est placé dans le domaine public, par The Unlicense.

Ce qui n’a pas été essayé est dans les [limites connues](README.md#limites-connues-et-environnements-vérifiés). Les versions d’essai d’avant la 1.0.0 restent sur la [page des versions](https://github.com/jpfroud/canevif/releases).
