# Texte enrichi sur le canevas

**État** · Spécification à relire · **Socle** · `140cb9801bbe67ad104c47fe1fc3fb6fa7e7cf8d` · [Parcours Mural](https://github.com/jpfroud/MonApp/blob/544bd85a2301d912e1625ef48988d746d773a5f0/docs/project/parite-usage-mural.md)

## Parcours et essais indépendants

### US1 · Mettre en forme une sélection · P1

Une éditrice ouvre le texte d’un post-it, sélectionne « quand même », choisit une famille de caractères, puis souligne cette portion. Elle peut aussi appliquer le gras, l’italique ou le barré. Les autres mots gardent leur apparence, y compris si certains portaient déjà un style différent. Elle sélectionne ensuite plusieurs objets compatibles pour leur appliquer un style de base commun. Les styles déjà choisis sur des portions restent en place. Elle voit le résultat avant la validation, puis le retrouve après rechargement et depuis une seconde session.

Dans le composeur membre, **Couleur du texte** applique une encre à la plage sélectionnée. Les choix tiennent compte du fond du libellé. **Par défaut** retire la couleur explicite de la plage et reprend l’encre de l’objet en conservant ses liens et ses autres marques. [Couleur du texte dans Mural](https://support.mural.co/s/article/Update-text-formatting)

Le choix **Palette et couleurs personnalisées** ouvre la même palette que celle des objets, depuis la mise en forme d’une plage ou d’un libellé complet et le composeur d’une cellule. Les cinq teintes adaptées au fond restent accessibles directement. Les 24 teintes usuelles, la saisie hexadécimale, le sélecteur visuel et les couleurs personnelles s’appliquent à la sélection. Mémoriser une nouvelle couleur modifie la palette du compte avant toute application au texte. En l’absence du service de palette personnelle, les couleurs usuelles et personnalisées sont disponibles. Une sélection ou un format changé pendant l’ouverture interrompt l’application. Échap rend le focus au choix de couleur. [Recette](../../tests/browser/canvas-rich-text-color.spec.mjs) · [Cellules](../../tests/browser/table-rich-cell.spec.mjs)

**Essai indépendant** · Sur « C’est quand même pas mal », sélectionner au clavier une plage comprenant un caractère accentué, appliquer deux styles et changer la famille uniquement sur cette plage. Valider, rouvrir, annuler puis rétablir. Vérifier la distinction des styles, le texte exact et le maintien de la taille automatique ou choisie. Refaire une modification avec une composition IME et sélectionner une plage au toucher.

### US2 · Structurer des listes · P1

Un éditeur transforme des lignes en liste à puces ou numérotée. Il continue un item avec Entrée, insère un saut à l’intérieur de l’item avec Maj+Entrée et modifie son niveau avec Tab ou Maj+Tab. Quand le niveau ne peut pas augmenter, Tab ne fait rien dans un objet du canevas et passe au contrôle suivant dans une cellule ; dans un nœud de carte mentale, la première puce ajoute un enfant. Échap permet de sortir de la zone d’édition au clavier. Les listes se poursuivent entre items consécutifs du même niveau et recommencent après une rupture de groupe. Une ligne de continuation ne reçoit pas de numéro. Un quatrième niveau est indisponible et le niveau courant reste stable.

**Essai indépendant** · Transformer trois lignes en liste numérotée, imbriquer jusqu’à trois niveaux, revenir d’un niveau, continuer un item et sortir de la liste. Vérifier texte, structure et numéros au clavier et après rechargement. Coller depuis un environnement externe un texte à puces ou numéroté pris en charge, avec un aperçu intelligible du résultat dès l’édition.

### US3 · Poser un lien sur des mots · P1

Une éditrice sélectionne une portion de texte, ajoute une destination et peut la corriger ou la retirer. Le lien du reste de l’objet conserve son rôle propre. La modification d’un lien ne déclenche aucune navigation. Une personne habilitée à lire l’objet peut ouvrir la destination par une action explicite au clavier, au pointeur ou au toucher. La destination est lisible avant activation.

Depuis la barre **Format du texte**, une édition membre d’un post-it, d’un paragraphe, d’un rectangle ou d’une ellipse peut modifier le libellé complet sans ouvrir le composeur : famille, encre, soulignement, barré, listes et lien du texte. Les types et commandes suivent les capacités annoncées par le serveur. Le formulaire de lien vérifie la destination, conserve la saisie jusqu’au reçu, puis ferme sur confirmation. Un conflit d’édition, une perte du droit ou une sélection remplacée empêche le brouillon de s’appliquer à une autre cible. **Modifier le texte** ouvre le composeur pour travailler sur une plage précise. [Recette](../../tests/browser/canvas-rich-text.spec.mjs)

**Essai indépendant** · Un post-it possède un lien d’objet et deux liens sur des mots distincts. Depuis une autre session, atteindre et ouvrir chacun des deux liens textuels par son nom. Vérifier que glisser, sélectionner et éditer restent possibles. Retirer un lien et confirmer que l’autre lien et celui de l’objet sont intacts. Une destination refusée laisse intact le texte et les marques précédentes.

### US4 · Conserver et transmettre sans écrasement · P1

Une personne habilitée peut copier une sélection ou un objet, le dupliquer, l’exporter et retrouver sa mise en forme en réimportant le format natif. Elle peut rouvrir une version, restaurer un objet et continuer une édition après le redémarrage. Si une autre session modifie entre-temps le texte ou les marques, Canevif garde le brouillon de la première et lui permet de repartir de la version confirmée. Un retour à une version précédente préserve la lecture en texte simple et les écritures ordinaires autorisées. Les écritures incompatibles sont refusées avant toute perte de mise en forme.

**Essai indépendant** · Deux comptes éditent le même texte. Le second confirme une modification qui rend la sélection du premier obsolète. Vérifier le refus, la conservation du brouillon, puis un nouveau commit et un aller-retour par le presse-papiers, le fichier natif et la version enregistrée. Sur le même volume synthétique, une ancienne image peut déplacer l’objet sans perdre les choix. Une ancienne édition de son texte enrichi échoue explicitement. Les objets simples gardent leur parcours historique.

## Exigences

- **FR-001** Proposer les choix depuis la sélection ou le point d’édition. Le post-it, le texte libre et les titres disposent de la totalité des commandes. Les libellés de forme, les nœuds de carte mentale et les cellules de texte sont aussi couverts. Les cellules calculées ou typées, les identifiants de données et les textes générés gardent leurs propres règles. Le plan précise les commandes disponibles sur chaque surface et leur affichage en lecture ou en présence d’un verrou.

  Dans le composeur d’une cellule de texte, la palette commune s’applique à la plage sélectionnée. **Par défaut** retire sa couleur en conservant ses autres marques et ses liens. Le composeur accepte aussi une couleur personnalisée.
- **FR-002** Fournir au moins trois familles locales distinctes et les styles gras, italique, souligné et barré sur les portions compatibles. Conserver la taille explicite, l’ajustement automatique, la couleur et l’alignement choisis. Le style d’objet reste applicable à plusieurs objets compatibles. Une marque individuelle prime sur son défaut d’objet.
- **FR-003** Prendre en charge les listes à puces et numérotées, emboîtées jusqu’à trois niveaux. Couvrir création, continuation, insertion d’un saut dans l’item, changement de niveau, sortie et collage externe pris en charge. La hiérarchie et la numérotation restent lisibles à l’écran et dans les exports qui portent la structure.
- **FR-004** Ajouter, modifier ou retirer un lien HTTP(S) sur une plage non vide. La cible d’un lien textuel, le lien d’objet et la navigation de prototype restent indépendants. Refuser les destinations ambiguës et les liens imbriqués. Ouvrir seulement à l’initiative de la personne, sans requête vers la destination pendant la saisie, l’import, la mise en page ou l’aperçu.
- **FR-005** Permettre l’édition et la lecture à la souris, au clavier, au lecteur d’écran et au toucher. Le traitement des caractères combinés, des emoji, de la composition IME et des sauts de ligne préserve le texte et la sélection. Aucun raccourci de format ou de liste ne valide une composition en cours. Les contrôles gardent leur libellé et leur état après réouverture.
- **FR-006** Publier chaque action confirmée au plus une fois. Le serveur compare le texte, la mise en forme et l’identité de l’objet avec ceux qu’a lus l’éditeur. Il applique les droits actuels, le verrou, la portée de session et les restrictions existantes. Les lecteurs, une sélection remplacée et un brouillon obsolète ne peuvent pas écrire. Un conflit laisse une récupération explicite du brouillon. Annuler et rétablir restituent exactement la mise en forme et le texte de l’action confirmée.
- **FR-007** Conserver le texte canonique destiné à la recherche, aux lecteurs, au remplacement et aux sorties littérales. Garder les marques lors d’une insertion en dehors de leur portée et protéger les frontières explicites de la sélection. Les opérations qui modifient une plage, une liste ou le texte dans un canal ancien suivent les règles publiées et ne réaffectent jamais un lien à des mots inattendus.
- **FR-008** Conserver les styles, listes et liens dans les copies Canevif, la duplication, le fichier natif, les versions et la restauration dans la version compatible. Une sélection textuelle partielle ne transporte que ses propres marques. Un format enrichi invalide échoue dans son entier. Une copie liée, une vue publique ou une surface exportée ne donne pas de nouvelles permissions sur un objet ou une destination.
- **FR-009** Conserver l’apparence dans les exports visuels pris en charge et la structure dans les exports modifiables qui l’acceptent. Les formats textuels à champs limités restituent le texte et annoncent leur périmètre. Une limitation d’export n’altère pas l’original et ne se traduit pas par une troncature silencieuse du texte.
- **FR-010** Garder la lecture et les écritures autorisées des données historiques. Après un retour d’image, sur un objet enrichi, le lecteur historique obtient le texte simple et les écritures ordinaires préservent les choix stockés. Une écriture ancienne incompatible ou un fichier enrichi lu par un validateur incompatible échoue avant mutation. Une reprise retrouve les choix conservés et les reçus confirmés sur le candidat.
- **FR-011** Borner le texte enrichi, le nombre de plages, les liens, les listes et le coût de rendu. Afficher un refus compréhensible avant toute mutation si la représentation ne tient pas dans les bornes. Aucun texte n’est interprété comme du HTML, du script ou du CSS et aucune police ne provient d’une URL saisie ou collée.

## Entités et limites d’usage

- **Texte canonique** · Contenu lisible de l’objet ou de la cellule, indépendant de l’apparence.
- **Mise en forme** · Défauts de caractères, marques sur des plages et structure de liste liées à un texte précis. Elle reste séparée des choix d’affichage personnels et des liens d’objet.
- **Brouillon** · Texte, choix et sélection privés à l’éditeur jusqu’à confirmation. Un brouillon interrompu n’écrase jamais un changement distant.
- Le document structuré, le tableau et les libellés ont des modèles distincts. La tranche réutilise leurs principes de validation et traite les cellules de texte dans leur parcours propre. Elle ne modifie pas le format des documents publiés ni les formules existantes.

## Critères de réussite

- **SC-001** Les trois moteurs montrent une sélection composée d’au moins deux styles distincts, à deux niveaux de zoom et après rechargement. Le texte est identique et l’éditeur et le rendu confirmé gardent les mêmes choix.
- **SC-002** Un parcours clavier crée les deux types de listes et les trois niveaux, poursuit un item ou sort de la liste. Deux sessions relisent la même structure. Un quatrième niveau ne produit aucune écriture.
- **SC-003** Deux liens sur un même objet restent distincts et accessibles par nom. L’édition et le rendu déclenchent zéro requête vers leurs destinations. Toute tentative refusée laisse la révision, le texte et les marques intacts.
- **SC-004** Sur deux comptes, le conflit confirmé ne perd aucun brouillon, un commit accepté produit une révision et son rejeu en produit zéro. Annuler puis rétablir retrouve les deux états exacts. La réception seule ne modifie aucun autre objet.
- **SC-005** Chaque sortie annoncée est relue par l’oracle défini dans la [recette](acceptance.md). Le format natif conserve le texte, l’ordre, les marques et les adresses. L’essai des deux images atteste séparément lecture, refus d’écriture et retour sur le même état.

## Références et décisions

La tranche reprend des comportements documentés, avec les commandes et le style de Canevif. La famille, les listes et la sélection de lien sont vérifiées pour les types pris en charge. L’absence de lien fiable sur un type spécialisé doit rester explicite dans la recette. [Mise en forme](https://support.mural.co/s/article/Update-text-formatting) · [Liens de sélection](https://support.mural.co/s/article/Hyperlink-text) · [Polices des zones de texte](https://learning.mural.co/lessons/add-titles-and-text-boxes)
