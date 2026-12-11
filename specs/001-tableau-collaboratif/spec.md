# Spécification — Tableau collaboratif

Statut du premier incrément en recette locale. Le 2026-11-29, l’utilisateur a demandé d’avancer en autonomie et de faire la recette du résultat après présentation du premier parcours et du mode consultatif de GStack.

## Parcours et vérification

### Créer et partager un tableau

Un propriétaire ouvre un compte, crée un tableau et accorde à un collègue un droit de lecture, de commentaire ou d’édition. L’invité retrouve les tableaux auxquels il a accès et le propriétaire peut retirer cet accès. Un tableau privé et ses opérations sont isolés des autres comptes.

### Éditer le tableau à plusieurs

Deux éditeurs ajoutent et modifient des notes, du texte et des formes au clavier, à la souris ou au trackpad. Ils naviguent sur le canevas et voient les curseurs et les changements de l’autre. L’édition d’un même champ suit un ordre commun. Le commentaire et la lecture suivent les droits du rôle.

En mode sélection, un éditeur double-clique sur le fond pour créer une note et saisir son texte immédiatement. Un double-clic sur un objet conserve le comportement de cet objet. En lecture seule, ces gestes respectent les droits du membre. À la fin d’un déplacement, le prochain dessin du canevas conserve la position locale du dépôt pendant l’envoi. Un refus ou un changement d’accès applique ensuite l’état autorisé.

Un déplacement libre à la souris avec **Maj** suit un axe horizontal ou vertical. Le premier mouvement significatif sous **Maj** choisit l’axe, qui reste fixe jusqu’au relâchement de la touche. L’aperçu tient immédiatement compte du changement de modificateur et le dépôt utilise la même position. **Maj+clic** continue de modifier la sélection en l’absence de glissement. Les objets déjà gérés par une grille gardent leurs propres gestes de réorganisation. [Raccourcis de déplacement dans Mural](https://support.mural.co/s/article/keyboard-shortcuts)

Le menu du fond propose **Ajouter un titre** à un éditeur. Il crée un objet texte natif au point visé, applique une taille de titre et le gras, puis ouvre la saisie. Le clic droit et le menu clavier utilisent la même commande. Depuis le canevas, **Ctrl+Alt+H** crée un titre au centre de la vue et **Ctrl+Alt+T** y ouvre un paragraphe à la taille de texte habituelle. [Ajout de titres dans Mural](https://support.mural.co/s/article/add-text-to-your-canvas) · [Raccourcis](https://support.mural.co/s/article/keyboard-shortcuts)

**Ctrl+Alt+R** et **Ctrl+Alt+O** ajoutent respectivement un rectangle et une ellipse au centre de la vue, avec la couleur courante. **Ctrl+Alt+L** ajoute une ligne horizontale de la couleur courante au centre de la vue. Sans sélection, **Ctrl+Alt+C** active l’outil Connecteur pour tracer une liaison. Sur une sélection compatible, le raccourci continue de copier le style. **Ctrl+Alt+U** ouvre le sélecteur d’images. Les restrictions d’atelier s’appliquent à ces commandes comme aux outils de la barre. [Raccourcis](https://support.mural.co/s/article/keyboard-shortcuts)

La taille automatique d’un post-it privilégie le retour à la ligne entre mots pendant la saisie et à l’affichage. Une chaîne sans espace peut se répartir entre plusieurs lignes lorsque garder ses mots entiers imposerait une réduction de plus d’un tiers. Les suites de caractères chinois, japonais et coréens conservent leurs retours entre caractères. La saisie préserve le texte exact et ses sauts de ligne. Une taille manuelle reste celle choisie par l’éditeur. [Conventions de retour à la ligne](https://www.w3.org/International/articles/css3-text/index)

Sur un tableau membre connecté qui prend en charge la confirmation du texte enrichi, un éditeur peut choisir **Enregistrer et ajouter le suivant** à la souris ou au toucher pendant la saisie d’un post-it seul et non vide. En fin de texte hors liste, **Tab** déclenche la même action. Une sélection de texte, le reste du texte et une note vide gardent la navigation au clavier. Dans une liste, **Tab** et **Maj+Tab** changent le niveau lorsqu’un changement est possible. Hors liste, **Maj+Tab** revient au contrôle précédent. La validation attend la fin de la composition de texte.

La note suivante, vide et adjacente, reprend les dimensions, le contour, le fond, la bordure et les réglages du texte de la note enregistrée. Le lien et le contenu appartiennent à leur note d’origine. Elle s’ouvre en saisie uniquement après confirmation de la sauvegarde dans le même contexte d’édition. Une écriture en attente ou refusée laisse le brouillon disponible dans la note courante. Une relance après perte de réponse conserve la même tentative et ouvre une seule note suivante. [Enchaîner des notes dans Mural](https://learning.mural.co/lessons/add-create-and-customize-sticky-notes) · [Raccourcis de référence](https://support.mural.co/s/article/Keyboard-shortcuts-Mac)

Dans une zone en grille, **Tab** ou **Suivant** insère la note juste après la source dans l’ordre de la zone. La grille recalcule les positions et ouvre le composeur après publication. Si la zone est pleine, verrouillée ou modifiée entre-temps, la saisie déjà confirmée est conservée et aucun post-it libre n’est créé. Si une réponse de création se perd, la relance dans le même onglet et la même zone reprend la tentative, même après une modification du texte source.

Après sélection de plusieurs post-it modifiables, l’éditeur peut saisir le bord ou le coin de l’un d’entre eux. Le même écart de largeur et de hauteur s’applique à chaque note autour de sa propre ancre opposée. Le geste s’arrête à la première limite atteinte par une note. Le dépôt, l’annulation et le rétablissement portent sur l’ensemble. Une modification concurrente de la géométrie ou une cible remplacée ou verrouillée fait refuser l’ensemble. Le redimensionnement de groupe conserve la dimension mémorisée par les gestes individuels. [Redimensionnement des post-it](https://support.mural.co/s/article/Customize-sticky-notes)

Sur un tableau membre, **Maj** maintient les proportions d’un rectangle, d’une ellipse ou d’une zone libre modifiable pendant le redimensionnement par un coin. Le coin opposé reste fixe. L’aperçu change lorsque l’on presse ou relâche **Maj** pendant le geste. Le dépôt confirme les dimensions visibles en une action réversible. **Échap** annule le geste en cours. La zone libre conserve les positions et les rattachements de son contenu. Une zone en grille se redimensionne par sa largeur et recalcule la disposition de ses notes. [Raccourcis de redimensionnement](https://support.mural.co/s/article/keyboard-shortcuts)

L’action **Apparence du post-it** est accessible au clavier et au toucher depuis une sélection unique sur un tableau membre. Elle permet de choisir **Rectangle**, **Carré** ou **Rond**, trois tailles et les **Dimensions d’origine** du format courant, ainsi que d’afficher ou de masquer la bordure. Le texte, sa mise en forme, le fond et les liens appartiennent toujours au même post-it. Chaque réglage confirmé s’annule en une action sans écrire par-dessus une modification concurrente de la même apparence.

Un éditeur peut redimensionner un post-it libre, un rectangle ou une ellipse sélectionnée avec **Ctrl+Alt+Maj** et la touche **+** ou **−**. Sur Mac, **⌘** remplace **Ctrl**. La commande garde le centre et les proportions, respecte les limites de la vue et produit une seule action d’historique.

Les dimensions d’origine de Canevif sont 188 × 160 pour le rectangle et 160 × 160 pour le carré et le rond. Les changements individuels confirmés sur une note libre alimentent la préférence de dimensions du prochain double-clic dans le même compte et tableau. Un post-it déjà rangé dans une zone en grille conserve ses dimensions gérées par la zone. Il peut changer sa bordure et, lorsque ses dimensions le permettent, son contour sans réorganiser la zone. Un lecteur retrouve l’apparence confirmée et les anciens post-it gardent leur rendu historique. Avec le focus sur le canevas membre, **Ctrl+Alt+N**, **Ctrl+Alt+M** et **Ctrl+Alt+X** créent et ouvrent respectivement un carré, un format large de ratio 5:3 et un rond. Les trois formats ont une hauteur de 160 unités. Le point de création est le centre de la vue. Une zone en grille à cet endroit applique les mêmes droits, l’ordre et la confirmation que le double-clic. La création au clavier conserve la préférence de dimensions du double-clic. [Bordure et dimensions d’origine](https://support.mural.co/s/article/Customize-sticky-notes) · [Formats de note de référence](https://support.mural.co/s/article/Keyboard-shortcuts-Mac)

**Croquis du post-it** ouvre le même éditeur local depuis le clic droit ou la barre flottante d’un post-it modifiable. L’éditeur permet de dessiner des traits au pointeur ou au clavier et de les retirer avec la gomme. Le croquis et le texte du post-it coexistent. **Enregistrer** confirme le croquis en une seule action d’historique. Annuler la saisie conserve la note telle qu’elle était. Un lecteur du tableau voit le croquis confirmé. Le déplacement et la taille gardent les traits dans le repère du post-it. Une cible verrouillée, remplacée ou dont le croquis a changé demande de rouvrir l’éditeur. [Croquis et gomme dans Mural](https://support.mural.co/s/article/draw-on-a-sticky-note)

Le menu contextuel propose **Exporter les post-it en CSV** à un membre autorisé à répliquer le contenu lorsque la sélection contient uniquement des post-it. Le fichier contient une ligne par note sélectionnée, y compris les notes vides. Les colonnes donnent son identifiant, son texte brut, le fond affiché, la largeur et la hauteur en unités du tableau, le lien associé et les étiquettes. L’attribution reste dans les surfaces autorisées du tableau. Le CSV écrit en texte littéral les valeurs que le tableur pourrait interpréter comme des formules. Les contrôles d’organisation et de classification s’appliquent au lancement et à la remise du fichier. [Export CSV des post-it dans Mural](https://support.mural.co/s/article/download-sticky-notes-as-a-csv-file)

Le canevas et le SVG dessinent le croquis dans la silhouette de la note. Les fichiers JSON natifs et la duplication du tableau emportent les traits. Un importateur historique qui ne reconnaît pas le champ refuse le fichier. Un export PowerPoint modifiable d’un post-it dessiné propose un export en images. La rotation complète des post-it suit une tâche propre, car leur corps et leurs poignées utilisent actuellement le repère sans rotation.

Copier, coller et dupliquer une sélection conservent les traits et la mise en forme du libellé. Le presse-papiers utilise la représentation V2 pour une sélection avec croquis et la V3 si elle contient une zone en grille complète. Un lecteur historique qui ne prend pas en charge cette représentation refuse le collage. Couper un post-it avec croquis exige un accès à la réplication et une connexion qui annonce l’action. La coupe attend l’écriture dans le presse-papiers et vérifie la scène au moment de la suppression. Annuler restaure les mêmes objets dans le contexte d’origine avec leurs traits, dans la fenêtre de récupération. Le geste refuse les dépendances ou métadonnées qu’il ne peut pas restituer. Le transfert de sélection avec des cellules mises en forme reste distinct.

L’aperçu propriétaire d’une version nommée ou automatique affiche le tracé de la révision sauvegardée. **Restaurer en copie privée** crée un tableau indépendant dans lequel le croquis reste modifiable. L’action **Rétablir le texte** vise le libellé.

L’aperçu V5 d’une copie liée de cadre affiche les croquis confirmés de ses post-it visibles lorsque le membre a toujours accès aux deux tableaux et que leur politique autorise la réplication. La projection V8 affiche aussi le croquis d’un post-it lié directement. Le transport ajoute les points normalisés du tracé. Le croquis direct utilise le budget restant après les aperçus de cadres, les libellés et les formats de cellules. Les clients V1 à V7 conservent leur rendu du post-it lié directement. Quand le membre perd l’accès à l’origine, le marqueur neutre revient. Les archives et les exports du tableau de destination conservent le marqueur neutre.

En mode souris, la molette verticale zoome autour du pointeur. En mode pavé tactile, le défilement déplace la vue et le pincement ou le défilement avec `Ctrl` ou `⌘` zoome. Le réglage de navigation se conserve dans le navigateur. [Navigation à la souris et au pavé tactile](https://help.miro.com/hc/en-us/articles/360017731053-Using-Miro-with-a-mouse-trackpad-or-touchscreen) · [Gestes de création et de navigation](https://www.mural.co/blog/5-essential-skills-get-started-mural)

**Alt+=** remet le focus sur le canevas depuis les commandes ou le plan, sauf pendant une saisie, un dialogue ou une présentation. Les flèches déplacent la vue quand la sélection ne contient aucun objet déplaçable. **Maj+flèche** triple le déplacement de la vue. Les deux gestes respectent le cadre de navigation et sont disponibles en lecture seule. La sélection d’un objet déplaçable conserve son pas habituel.

Avec le focus sur le canevas membre, **Alt+←** et **Alt+→** sélectionnent et centrent l’objet précédent ou suivant. **Alt+Origine** et **Alt+Fin** sélectionnent le premier ou le dernier. **Alt+↑** et **Alt+↓** passent au type d’objet précédent ou suivant et centrent son premier représentant accessible. **Alt+D** annonce le type et le libellé de l’objet sélectionné dans une zone accessible, sans déplacer le focus ni modifier le tableau. Le parcours boucle dans l’ordre d’affichage, depuis les cadres puis les couches du fond au premier plan. Il garde le focus sur le canevas, passe les objets masqués ou transparents et respecte les limites de navigation actives. Un lecteur peut utiliser ces raccourcis. **Ctrl+Entrée** ouvre le même menu que **Maj+F10** et garde la confirmation habituelle dans les champs de saisie. Si un seul objet accessible est sélectionné, le menu ouvert au clavier propose **Annoncer la sélection**, y compris lorsque le navigateur réserve **Alt+D**. [Navigation clavier dans Mural](https://support.mural.co/s/article/keyboard-shortcuts)

Pendant un zoom animé, le pourcentage suit la vue affichée. Un nouveau cran part du point visible sous le pointeur. Si la molette a déjà changé la vue lors de l’ouverture, l’arrivée des premiers objets conserve ce cadrage. L’indication d’un tableau vide laisse le canevas recevoir le double-clic.

Un membre peut cadrer les objets sélectionnés depuis leur menu, la palette de commandes ou **Alt+2** sur le canevas. La commande ajuste la vue personnelle et conserve la sélection et la scène confirmée. **0** et **Alt+1** cadrent le contenu du tableau ou du cadre de navigation. **Ctrl+Alt+0** ramène le zoom à la taille réelle, dans les limites de la vue active. En maintenant **Z**, un clic zoome autour du pointeur et un glisser trace la zone à cadrer. **Alt+Z** inverse le zoom. Les lecteurs disposent du même geste. **Échap**, la perte du focus ou l’annulation du pointeur retire le cadre provisoire et conserve la sélection et la vue. [Raccourcis de navigation dans Mural](https://support.mural.co/s/article/keyboard-shortcuts)

Sur le canevas, **X** maintenu avec le pointeur sur un post-it, un texte, une forme, une image, un document ou une vidéo ouvre un aperçu local agrandi. Il suit l’objet visible survolé et garde la vue et la sélection. Relâcher la touche, déplacer le pointeur vers le fond, appuyer sur **Échap** ou quitter le canevas retire l’aperçu. Le même geste est disponible en lecture. [Agrandir un objet dans Mural](https://support.mural.co/s/article/pop-out-mural-objects)

Un clic droit court propose les actions de l’objet visé ou celles du tableau sur le fond. Un glisser au bouton droit déplace la vue, sans modifier ni sélectionner les objets franchis. Le menu s’ouvre aussi au clavier et rend le focus au canevas à la fermeture avec Échap. Sur un fond libre, la note créée depuis le menu ouvre la saisie au point demandé. Dupliquer, coller et supprimer utilisent les mêmes opérations qu’au clavier et suivent les droits et les protections du tableau.

Au toucher, un membre sélectionne un objet par un appui ou plusieurs objets par un glisser sur le fond en mode **Sélection**. Un appui bref sur **Plus d’actions pour la sélection** ouvre le même menu que le clic droit pour les objets sélectionnés. Une note seule en édition conserve le bouton **Plus d’actions pour la note**. Un lecteur accède aux actions autorisées par son rôle. Fermer le menu rend le focus au bouton qui l’a ouvert, ou au canevas si la sélection a disparu. La sélection seule et l’ouverture ou la fermeture du menu conservent la révision du tableau. [Menu tactile de référence](https://support.mural.co/s/article/using-mural-on-an-interactive-display)

**Alt + glisser** duplique un post-it libre ou la sélection de post-it libres. Un aperçu suit le pointeur et garde les sources en place. Le dépôt reproduit les positions relatives, les liens, le texte enrichi et les croquis. L’annulation et le rétablissement portent sur toutes les copies. **Échap**, la perte du focus ou une source modifiée depuis le départ invalide le geste. La transaction contrôle les droits actuels et compare les sources confirmées avant de créer les copies. Le premier parcours couvre les post-it autonomes, déverrouillés et sans copie liée comme source de la commande. [Duplication dans Mural](https://support.mural.co/s/article/duplicate-objects-within-and-between-murals)

### Rotation des rectangles et ellipses

Un éditeur peut sélectionner un rectangle ou une ellipse autonome, puis faire glisser la poignée en bas à gauche. Le centre reste fixe et l’aperçu local affiche l’angle. Le corps et le libellé tournent ensemble. **Échap**, la perte du droit ou une annulation de pointeur abandonne le geste. Au relâchement, les autres lecteurs reçoivent une seule révision, réversible avec **Annuler**. Le nouveau dessin reste à l’écran pendant la confirmation.

Après rotation, la silhouette, les prises de taille, les liens du libellé et les extrémités des connecteurs correspondent à l’objet peint. La forme reste lisible et son angle est conservé après réouverture, copie native et restauration. Les sorties visuelles portent la même orientation. Les formats modifiables qui refusent une forme tournée indiquent l’alternative visuelle. [Geste de référence dans Miro](https://help.miro.com/hc/en-us/articles/360017730953-Working-with-objects#h_01JFXB44J6NPSESAZJ8M6M57P7)

**Rotation de la forme** s’ouvre depuis la sélection ou le clic droit et permet de saisir au clavier un angle de −180 à 180 degrés. Zéro degré retire la rotation visible. Sur un canevas de dimensions fixes, cette commande permet de remettre une forme déjà tournée à zéro. Le groupement, le rattachement à un cadre et la création d’une copie liée redeviennent disponibles à zéro degré. L’angle brut d’une forme historique garde son rendu initial jusqu’à une rotation volontaire.

La poignée sert aussi aux post-it et aux textes autonomes. **Rotation du post-it** ou **Rotation du texte** fournit le même réglage au clavier. Le texte en cours de saisie, le croquis, les poignées et les ancres suivent le repère du post-it. Le redimensionnement par le bord suit les axes du post-it tourné et garde le bord opposé fixe. Les réactions restent lisibles sous l’objet. La rotation porte sur une action annulable et se conserve dans l’archive native. Les notes gérées par une grille et les objets liés, rattachés ou groupés restent sur leur repère habituel. [Rotation des post-it dans Mural](https://support.mural.co/s/article/move-and-rotate-sticky-notes) · [Rotation des textes dans Mural](https://support.mural.co/s/article/add-text-to-your-canvas)

### Trouver les commandes pendant le travail

Les options du tableau présentent l’historique, la navigation et la palette de commandes au premier niveau. Les opérations spécialisées sont regroupées par usage, notamment la gestion, l’affichage, l’import, la présentation, les accès et l’export. Ouvrir un groupe affiche ses actions dans le même panneau. Retour et Échap ramènent au niveau précédent et rendent le focus à la commande qui l’a ouvert. Les résultats restent accessibles à la souris et au clavier à une largeur de 390 pixels.

L’utilisateur peut créer une note et la mettre en forme depuis la sélection, atteindre les autres familles d’objets depuis les outils de création, retrouver un objet puis revenir au cadrage de travail. Le partage explique le rôle accordé par chaque action, y compris le lien destiné aux personnes qui ont déjà accès. Le rôle du visiteur reste visible quand l’interface se resserre. Depuis la bibliothèque, l’utilisateur retrouve son tableau récent et ses actions de gestion selon ses droits.

Le bouton **Ajouter** rassemble les outils Carte, Grille, Document et Composants de maquette. La bibliothèque propose **Importer** pour choisir le format d’entrée du fichier, avec retour du focus au bouton après annulation. Le partage donne un rôle propre à chaque octroi par e-mail ou lien d’invitation, avec les accès spécialisés dans **Options avancées**.

La sélection d’une note, d’un texte ou d’une forme modifiable affiche la couleur, le gras et l’italique près de l’objet peint. La barre suit le cadrage et respecte les rangées de navigation. Elle se retire pendant le déplacement et la saisie directe, pour les copies liées et quand le membre perd le droit de modifier l’objet. Les raccourcis d’annulation restent disponibles quand un bouton de la barre a le focus.

Au format compact, **Voir** ramène le résultat du Plan sur le canevas et referme le volet. La recherche et les filtres sont retrouvés à la réouverture. En atelier, un résultat hors du cadre laisse le Plan ouvert et indique la limite. Le bandeau du tableau indique le mode **Lecture seule** ou **Commentaire** selon le rôle actif. Sur les cartes de la bibliothèque, le menu propose de copier l’adresse privée et donne le renommage au propriétaire.

La recette de prise en main part d’un compte neuf, aux largeurs 1280 et 390 pixels. Elle enchaîne création du tableau, navigation, création, déplacement, mise en forme, recherche et partage. Une seconde session vérifie l’accès et le rôle accordés. La recette relève les détours nécessaires pour trouver une action, l’ordre du focus et les effets visibles des gestes pendant les animations. [Navigation et barres d’outils Miro](https://help.miro.com/hc/en-us/articles/360017730553-Toolbars) · [Prise en main Mural](https://support.mural.co/s/article/how-to-use-mural-your-quickstart-guide)

### Retrouver et partager un objet

Un membre recherche un objet par son texte ou son type, puis sélectionne le résultat pour centrer le canevas sur l’objet. Un lien direct ouvre le même objet pour un compte qui dispose déjà d’un droit sur le tableau. Un autre compte reste soumis au contrôle d’accès du tableau.

Dans le **Plan du tableau**, lorsqu’une recherche ou un filtre produit plusieurs résultats, **Résultat précédent**, **Résultat suivant** et les flèches dans le champ de recherche parcourent les correspondances. La vue se centre sur le résultat et sa page reste visible dans le Plan. Le parcours est aussi disponible en lecture. Une navigation d’atelier limitée à un cadre suit les commandes de révélation du Plan. [Recherche dans Mural](https://support.mural.co/s/article/find-content-in-a-mural)

**Sélectionner les résultats** cadre l’ensemble des correspondances visibles, quelle que soit leur page, puis ouvre leurs propriétés. Les cibles entièrement transparentes, les branches repliées et les objets centrés hors des limites masquées sont écartés. Le lecteur peut sélectionner et cadrer. Un éditeur peut ensuite déclencher une **Disposition** selon les protections de la sélection, y compris les groupes, les cadres et les verrouillages. La sélection seule n’écrit aucune révision. La commande de sélection est indisponible pendant le remplacement de texte ou lorsque la navigation d’atelier est limitée à un cadre. [Organisation des résultats dans Mural](https://support.mural.co/s/article/find-content-in-a-mural)

Dans les filtres du **Plan du tableau**, le membre peut limiter les résultats aux post-it d’une couleur de fond. La liste présente les couleurs visibles dans la scène et leur nombre de notes. Le remplissage explicite compte en priorité, puis la couleur de la note et son fond par défaut. Les variantes hexadécimales équivalentes se regroupent. Le filtre se combine avec le texte et les étiquettes. Il n’écrit rien sur le tableau et respecte le rôle de lecture. [Recherche dans Mural](https://support.mural.co/s/article/find-content-in-a-mural)

Le filtre par dernier éditeur et le badge de post-it suivent une modification de texte ou d’apparence effectivement confirmée sur l’incarnation courante. Une création, un déplacement, un verrouillage ou la bascule du badge ne changent pas cette attribution. Le badge reste masqué par défaut. La projection nomme un membre encore autorisé ou utilise le pseudonyme déjà publié dans l’historique membre. Une note marquée anonyme demeure anonyme après récupération. En l’absence de preuve suffisante, le dernier éditeur reste inconnu. Le tableau partagé, l’export et l’archive n’exposent aucune identité supplémentaire. [Dernier éditeur dans Mural](https://support.mural.co/s/article/show-or-hide-the-last-editor-on-sticky-notes)

Le menu de sélection permet d’afficher ou de masquer le badge sur un ou plusieurs post-it modifiables. Le réglage s’applique aux membres du tableau et suit l’incarnation du post-it. Le Plan fournit la même information sous forme de texte, y compris si le zoom ou la taille de l’objet ne laissent pas la place à un badge lisible sur le canevas. Une ancienne version peut continuer à modifier les notes. À la réouverture sur la version courante, une écriture ancienne non attestée retire l’attribution connue jusqu’à la prochaine modification vérifiée.

### Reprendre le travail

Après une coupure ou un redémarrage, les opérations acquittées sont encore présentes. Une opération rejouée ne s’applique qu’une fois. Les deux clients retrouvent le même état. Les opérations en attente et le retour de la connexion sont perceptibles.

Dans un tableau déjà ouvert, les opérations en attente sont conservées chiffrées dans le navigateur avant leur envoi. Une fois le serveur joignable, le même compte les récupère après rechargement, avec les identifiants d’origine et l’ordre de chaque lot. Le serveur déduplique les opérations déjà enregistrées, préserve les refus définitifs et clôt l’ancienne période d’édition quand les droits sont retirés. Une modification liée à ces anciens droits ne peut pas être rejouée sous un nouveau droit. L’ouverture initiale de l’application nécessite de joindre le serveur.

### Réutiliser une sélection

Un membre sélectionne des objets et copie leur contenu. Un éditeur colle ou duplique la sélection. Les copies ont leurs propres identifiants, conservent leur disposition et relient les connecteurs aux copies des objets sélectionnés. Une liaison vers un objet absent conserve le tracé et devient indépendante. L’annulation porte sur l’action de copie ou de suppression groupée. Un éditeur peut aussi coller un texte ou une image dans le canevas. Les champs de texte conservent les commandes ordinaires du presse-papiers.

### Choisir le format d’un collage externe

Sur le canevas en édition, coller des données tabulées ou plusieurs lignes de texte ouvre un choix au point de dépôt. Un aperçu court montre le contenu avant toute écriture. L’éditeur peut conserver les cellules dans une grille, ajouter un post-it par cellule ou ligne renseignée, séparer les paragraphes ou conserver un seul bloc. La première ligne de la grille sert d’en-tête. Les cellules vides conservent leur position dans la grille et dans le placement des notes par cellule. Les textes, tabulations citées et formules restent littéraux. Le parcours garde la priorité des sélections natives, des images et des références de copies liées. Une saisie dans un champ ou un composeur reste locale à cet éditeur. [Collage dans Mural](https://support.mural.co/s/article/paste-from-and-to-spreadsheets-and-documents)

La lecture du presse-papiers extérieur utilise le texte brut sous une limite de 65 536 unités UTF-16. Les limites des notes, des grilles et des libellés existants déterminent les choix proposés. Une plage tabulée mal formée peut rester un seul texte dans sa limite. Une annulation ou un changement de portée avant la confirmation ne publie rien. La confirmation revalide le tableau, la session et, dans un atelier à navigation limitée, le cadre accessible. Un seul **Annuler** retire les objets du collage confirmé. Le collage est relu depuis une seconde session et après rechargement.

### Retrouver une version enregistrée

Le propriétaire nomme l’état courant du tableau depuis l’historique. Il retrouve la date, la révision et le nombre d’objets. Une restauration crée dans sa bibliothèque un tableau privé indépendant qui contient les objets de cette version et préserve leurs relations. Le tableau partagé, les droits et les discussions d’origine restent dans le tableau d’origine. Le propriétaire peut répéter l’opération sans écraser une copie existante.

L’aperçu en lecture seule retrouve les objets de la version, les présente sur le canevas et donne accès à la restauration. Une version automatique peut être créée après une modification du tableau, à une échéance d’environ une heure ou après le départ du dernier éditeur. L’historique distingue les versions automatiques et nommées. La conservation automatique est bornée par l’âge et le stockage. [Limites et fonctionnement](../../docs/architecture/overview.md) · [Versions de référence](https://help.miro.com/hc/en-us/articles/360021668819-Board-history-versions)

Depuis l’aperçu privé, le propriétaire peut comparer les objets de la version à la scène confirmée du tableau en direct. Le résultat indique la révision lue et répartit les objets ajoutés, modifiés et retirés en pages de 20. Les brouillons locaux restent hors comparaison. Le résultat est retiré quand l’accès en direct ou les droits nécessaires expirent, ou quand un atelier privé s’ouvre. La relecture partagée reste limitée aux objets historiques.

### Organiser le canevas et importer une grille

Un éditeur regroupe jusqu’à 200 objets et déplace ou dissocie le groupe. Un clic peut sélectionner le groupe entier. Le plan du tableau donne accès à chaque membre. La disposition permet d’aligner les unités sélectionnées, de répartir au moins trois unités et de gérer leur ordre de superposition. Un groupe reste une unité pour le déplacement et l’alignement. Le serveur applique la disposition d’un seul tenant et refuse l’ensemble si une cible manque ou est verrouillée. Un éditeur peut annuler, rétablir, recharger ou reconnecter son tableau en retrouvant le résultat enregistré.

Un éditeur peut importer un fichier CSV UTF-8, séparé par virgules, points-virgules ou tabulations. Le fichier valide devient une grille modifiable, avec les mêmes limites que les grilles créées dans l’éditeur. Les valeurs restent littérales, y compris les formules, et l’export applique la protection CSV existante.

Un éditeur peut saisir ou coller des idées depuis l’outil de notes en série. Chaque ligne renseignée devient une note. L’aperçu indique combien de notes seront créées et aucune note n’est publiée avant la confirmation. La limite est de 100 notes et de 600 unités UTF-16 par note. Une création refusée laisse la saisie disponible. Un lot confirmé se rejoue sans doublon et s’annule ou se rétablit en une seule action. Dans un atelier à navigation limitée, le lot est placé dans le cadre du participant et le rétablissement conserve ce rattachement. [Saisie en série de référence](https://help.miro.com/hc/en-us/articles/360017572054-Sticky-notes)

Le même dialogue propose un format explicite pour les cellules d’un tableur. La plage tabulée conserve ses lignes et ses colonnes jusqu’à 50 par 100. Les 100 cellules au plus qui contiennent du texte deviennent des notes après confirmation. Une cellule vide garde son emplacement. Les retours à la ligne et tabulations encadrés par des guillemets restent dans la même note. Les caractères des formules restent littéraux. L’aperçu affiche les dimensions et les coordonnées des premières cellules renseignées. [Collage de cellules de référence](https://help.miro.com/hc/en-us/articles/360017572054-Sticky-notes#pasting-from-a-spreadsheet-google-sheets-excel-etc-0-9)

Un éditeur peut rassembler des notes libres qu’il a sélectionnées dans un nouveau cadre natif. L’aperçu indique les notes concernées et le titre du cadre. La confirmation conserve les identifiants, les contenus et les positions des notes. Si une note a été déplacée, verrouillée, rattachée ou recréée pendant l’aperçu, la confirmation demande une actualisation. Un cadre renommé, déplacé ou complété par un autre membre protège ces modifications lors d’une tentative d’annulation. Les regroupements par couleur et par étiquette étendent ensuite la même opération aux cadres multiples. Une note à plusieurs étiquettes exige une indication du nombre de copies avant confirmation. [Regroupement de référence](https://help.miro.com/hc/en-us/articles/4409706795410-Clustering)

### Revenir à un tableau ou à une vue

La bibliothèque combine la recherche, l’espace, les favoris, le statut et le propriétaire sur la liste des tableaux accessibles au compte. Le tri par dernière modification est initial. Le membre peut aussi choisir le nom ou la date de création. Un droit d’édition seul classe le tableau parmi ceux d’autres propriétaires. Après actualisation, un transfert se reflète dans le filtre. Les contrôles retrouvent leurs valeurs initiales au retour du tableau. [Scénario de qualification](../../tests/browser/board-library-organization.spec.mjs)

Chaque membre peut marquer un tableau accessible et le retrouver dans ses favoris. La mini-carte représente le contenu et la vue actuelle. La souris et le clavier déplacent la vue en conservant le zoom. Un membre connecté peut suivre le centre et le zoom d’un participant sur le même tableau. Un propriétaire ou un éditeur peut rassembler une personne ou le groupe. Le destinataire reprend la main dès qu’il navigue. Une invitation attend un accord si le destinataire saisit du texte, utilise un dialogue, présente ou vient de naviguer.

À 839 pixels de large ou moins, le bouton **Voir** d’un résultat du Plan centre l’objet, ferme le volet et rend le focus au canevas. Entrée dans la recherche fait de même si un seul résultat correspond et que le remplacement de texte est fermé. Le terme, les filtres et la page sont conservés à la réouverture du Plan. Le bouton principal du résultat garde l’accès aux propriétés. Si la navigation d’atelier est limitée à un cadre et que le point de centrage de l’objet en sort, le Plan reste ouvert et indique la raison.

### Planifier les cartes

La chronologie affiche les cartes du tableau à la semaine, au mois ou au trimestre. Une seule date produit une barre d’un jour. Les cartes sans date restent accessibles pour la planification. Un éditeur crée ou ouvre une carte, modifie les dates au clavier ou déplace la barre et ses extrémités. Les dates se synchronisent entre la chronologie, le canevas et le Kanban. Les deux bornes sont comparées à l’écriture. En cas de conflit, le membre peut reprendre l’état enregistré ou conserver les champs qu’il a modifiés. Le lecteur consulte la chronologie et les dates. [Chronologie de référence](https://help.miro.com/hc/en-us/articles/20185235301650-Timeline)

Les éditeurs ajoutent et retirent des dépendances entre cartes déverrouillées. Les lecteurs peuvent consulter leur direction et ouvrir le connecteur sur le canevas. Les flèches de la chronologie relient les cartes visibles de la page. Le serveur refuse les cycles, les doublons et les extrémités absentes. La suppression d’une carte liée affiche l’action à effectuer avant de réessayer. [Dépendances de référence](https://help.miro.com/hc/en-us/articles/20185235301650-Timeline)

La table des cartes projette les mêmes objets et permet aux éditeurs de modifier le titre, la description et l’estimation. Les lecteurs peuvent filtrer, grouper et calculer les estimations sur la totalité de leur sélection. Une estimation à zéro participe aux calculs. Le CSV conserve l’ordre des lignes filtrées et neutralise les valeurs interprétables comme formules. Les responsables restent visibles sur le tableau selon les droits du membre. [Tables de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables)

### Adapter le canevas

Le propriétaire ou un éditeur choisit le fond commun parmi onze teintes. Chaque compte peut afficher une grille à points, une grille à lignes ou masquer la grille. L’aimantation des gestes utilise l’espacement visible et conserve les écarts entre les objets sélectionnés. [Fonds de tableau](https://help.miro.com/hc/en-us/articles/11371735242770-Board-background-color) · [Options de grille](https://help.miro.com/hc/en-us/articles/360017730553-Toolbars)

### Exporter des supports

Les éditeurs règlent l’ordre de présentation des cadres et les pages à inclure. Une modification concurrente permet de reprendre un nouvel ordre depuis la version enregistrée. Le lecteur peut consulter l’ordre. Une présentation conserve la page courante pendant un changement d’ordre et avance vers une page disponible si celle qu’elle affiche est omise. Le réglage s’applique à la présentation et au PDF. Le canevas continue d’afficher les cadres omis. [Ordre des cadres dans Miro](https://help.miro.com/hc/en-us/articles/8512850754962-Interactive-Presentation-Mode)

Le menu et les commandes proposent un PDF avec une page rasterisée par cadre inclus dans l’ordre de présentation, ou une page du tableau en l’absence de cadre. L’export borne le nombre de pages et la mémoire utilisée. Le SVG conserve les vecteurs, le texte, les calques et les images matricielles intégrées, sans script ni requête externe. Les objets qui débordent des cadres restent visibles dans le PNG et le SVG de l’ensemble du tableau. [Ordre des pages du PDF dans Miro](https://help.miro.com/hc/en-us/articles/360017572754-How-to-export-your-board)

### Recueillir des contributions privées

Un éditeur ouvre une réflexion privée depuis **Atelier**. Chaque éditeur prépare et retrouve ses notes, y compris après reconnexion. Avant publication, les autres comptes et les exports voient seulement le contenu commun. Le responsable du tour configure la publication individuelle et les droits de clôture. La clôture révèle les contributions restantes dans une transaction qui préserve l’ordre du tableau. Le mode anonyme affiche une attribution commune dans l’historique et les messages temps réel. Le serveur conserve l’identité réelle dans le journal opérationnel. Les outils ordinaires du canevas continuent d’agir sur le tableau commun. [Comportement de référence](https://help.miro.com/hc/en-us/articles/9794413310482-Private-mode)

### Prévenir un membre et reprendre une discussion

Un auteur mentionne un membre du tableau dans un commentaire. Un éditeur peut mentionner le tableau entier. L’écriture du commentaire et des notifications s’effectue dans la même transaction. Le destinataire voit un extrait dans **Activité**, peut le marquer comme lu ou non lu, et ouvre directement la discussion. Le compteur peut se mettre à jour pendant que le destinataire travaille sur un autre tableau. La révocation retire de l’activité les contenus liés au tableau concerné. [Mentions](https://help.miro.com/hc/en-us/articles/360017730893--Mentioning-people-on-the-board) · [Activité](https://help.miro.com/hc/en-us/articles/360034278893-Feed)

Chaque membre, y compris un lecteur, peut suivre un fil. Une réponse notifie ses abonnés dans **Activité**, à l’exception de son auteur. La notification ouvre la réponse exacte. Une mention et un abonnement déclenchés par le même commentaire produisent une seule notification par destinataire. Le suivi est privé et persiste après rechargement. Une désinscription prend effet dans les autres onglets ouverts. [Suivi des fils](https://help.miro.com/hc/en-us/articles/360017730893--Mentioning-people-on-the-board)

Un auteur qui dispose toujours du droit de commenter peut modifier ou supprimer son message. La saisie d’une modification reste disponible en cas de conflit. Le serveur renvoie l’état courant et le client demande une relecture avant de reprendre. Une suppression retire le texte du fil, de la recherche et de l’activité. Les réponses restent accessibles sous un message supprimé. [Commentaires de référence](https://help.miro.com/hc/en-us/articles/360017730873-Comments)

La discussion du tableau permet aux membres de lire les messages et aux rôles qui peuvent commenter de participer. Elle conserve les 500 derniers messages, se met à jour dans les onglets ouverts et recharge l’historique à l’ouverture. Si une réponse se perd après l’enregistrement, le même envoi reste disponible dans le volet et son rejeu produit un seul message. Les révisions du canevas, les copies et les fichiers exportés omettent cette conversation. Le volet indique que la discussion est partagée pendant une réflexion privée. [Outils de collaboration Miro](https://help.miro.com/hc/en-us/articles/360017730553-Toolbars)

### Demander l’accès ou un rôle supérieur

Une personne authentifiée qui connaît l’adresse d’un tableau peut demander un rôle. L’accusé est identique pour toute demande valide et ne révèle rien sur le tableau. Un lecteur ou un commentateur peut demander un rôle supérieur depuis le partage. Le propriétaire examine les demandes dans le tableau et confirme un rôle au plus égal à celui demandé. L’approbation conserve les droits déjà acquis, se propage aux sessions ouvertes et survit au redémarrage. Une demande entièrement satisfaite permet une demande ultérieure de rôle supérieur. [Droits d’accès de référence](https://help.miro.com/hc/en-us/articles/360017572194-Board-access-rights)

### Classer et partager des tableaux dans des espaces privés

Le propriétaire d’une organisation invite des membres par lien à usage unique et définit leurs rôles dans chaque espace privé. L’annuaire lui permet de gérer les membres. Un nouvel éditeur crée un tableau dans un espace qui lui donne un droit d’écriture. Chaque membre ouvre les tableaux qu’il peut lire et retrouve le rôle hérité ou accordé directement. Le rôle effectif utilise le plus élevé de ces deux accès. Un propriétaire de tableau retire un droit direct depuis le partage. Le propriétaire d’organisation traite les droits de l’espace, avec recalcul des accès concernés. Le rôle de propriétaire du tableau reste explicite.

La duplication et la restauration produisent une copie privée au sein de la même organisation. Le retrait d’un membre supprime ses accès dans les espaces et ses droits directs sur les tableaux concernés. Un membre qui possède un tableau actif doit d’abord traiter la propriété ou l’archivage de ce tableau. Les tableaux personnels sont accessibles depuis la bibliothèque générale.

### Appliquer les niveaux de classification de l’organisation

Le propriétaire de l’organisation prépare un catalogue ordonné avec des noms, des couleurs, une description et un guide HTTPS facultatif par niveau. Un brouillon enregistré reste privé et peut être repris ou abandonné. La publication rend le catalogue lisible aux membres depuis les tableaux auxquels ils ont accès. Les nouvelles créations héritent du niveau par défaut publié. Les tableaux déjà créés conservent leur niveau. Une duplication ou une restauration de version dans l’organisation reprend le niveau courant de la source, y compris lorsqu’elle est non classifiée. [Classification de référence](https://help.miro.com/hc/en-us/articles/4417739162258-Data-classification)

Le propriétaire ou un éditeur d’un tableau peut changer le niveau. Le serveur vérifie le compte actif, la portée d’écriture et les versions du niveau et du catalogue. Une baisse de niveau ou son retrait exige un motif. Les autres membres voient le nouveau niveau. Le propriétaire de l’organisation retrouve le motif et les deux niveaux dans le journal. Un niveau utilisé par un tableau actif ou récupérable reste dans le catalogue jusqu’à sa réaffectation ou à l’expiration du délai de récupération.

Le propriétaire peut remplacer le défaut de l’organisation dans un espace privé par un niveau publié ou rétablir l’héritage. Un éditeur qui crée un nouveau tableau dans l’espace reçoit son défaut effectif. Le catalogue conserve les niveaux utilisés comme défauts d’espace. Le journal conserve chaque changement du réglage. [Défaut de référence par équipe](https://help.miro.com/hc/en-us/articles/4402822899986-Team-permissions-on-Enterprise-plan)

Le propriétaire examine les niveaux touchés par un brouillon et les usages qui empêchent leur retrait. L’aperçu compte les tableaux actifs, les archives protégées et les défauts explicites d’espace sans exposer les tableaux correspondants. Le serveur recalcule ces usages quand le propriétaire confirme.

### Limiter la réplication sur un niveau publié

Le propriétaire de l’organisation peut réserver au propriétaire du tableau la lecture des pièces jointes et de leurs sous-titres, les téléchargements, les exports de contenu, la copie structurée et la capture d’écran dans MonApp. Le réglage prend effet à la publication et suit les changements de rôle. Les membres gardent leurs droits sur le canevas et voient la liste des pièces jointes. Une baisse de niveau qui lève cette restriction demande le propriétaire du tableau.

La copie structurée et les exports locaux des tableaux d’organisation exigent une connexion en direct pour vérifier les droits courants. Une tâche d’export qui perd ce droit s’arrête avant la remise du fichier. Le rétablissement du droit permet de lancer un nouvel export. [Restriction de référence](https://help.miro.com/hc/en-us/articles/28839068735890-Guardrails-reference)

### Transférer la propriété d’un tableau

Le propriétaire choisit un membre du tableau, vérifie son identité et confirme le transfert. Le nouveau propriétaire reçoit la gestion des membres et des versions. L’ancien propriétaire devient éditeur et conserve le périmètre de ses brouillons. Une transaction enregistre le nouveau propriétaire, invalide les invitations encore inutilisées et écrit la trace de l’action. Les sessions ouvertes reçoivent les rôles qui en résultent. L’organisation d’origine borne le choix du nouveau propriétaire. [Transfert de propriété de référence](https://help.miro.com/hc/en-us/articles/7534591807122-How-to-transfer-board-ownership)

### Consulter les actions d’une organisation

Un propriétaire d’organisation consulte un journal paginé, du plus récent au plus ancien. Les actions administratives et leurs traces passent dans la même transaction. Le journal expose des types d’action, des identifiants, des rôles et l’heure de l’événement. Le contenu des tableaux et leurs droits suivent la politique d’accès du tableau. La limite est de 10 000 actions par organisation, enregistrées à partir de l’installation de cette version.

Le propriétaire peut limiter la liste à des dates UTC inclusives, un acteur désigné par son identifiant, un type d’action ou un objet concerné. Le téléchargement CSV couvre les actions correspondant aux filtres appliqués dans la rétention, y compris celles des autres pages. Il contient les identifiants, les rôles et les dates UTC du journal. Le serveur vérifie de nouveau le compte et le rôle avant de préparer le fichier. [Journal de référence](https://help.miro.com/hc/en-us/articles/360017571434-Audit-logs)

Le CSV téléchargé depuis l’interface ajoute les identifiants et noms des niveaux précédent et suivant, ainsi que le motif d’un abaissement. Les valeurs texte sont protégées pour l’ouverture dans un tableur. Les appels à l’API historique conservent les neuf colonnes d’origine. Le paramètre `details=classification` sélectionne le format étendu.

Le propriétaire peut aussi ouvrir par API une fenêtre de lecture des actions conservées, de la plus ancienne à la plus récente. Il indique le dernier UUID enregistré lorsqu’il reprend une collecte. L’ouverture fournit les UUID qui délimitent la fenêtre. Chaque page contient au plus 100 actions. À fenêtre et taille identiques, les ajouts plus récents préservent les actions et leur ordre tant que les deux repères restent conservés. Une purge ou une ancienne sauvegarde peut rendre un repère indisponible. Le serveur signale alors la nécessité d’ouvrir explicitement une nouvelle fenêtre, avec une lacune possible dans l’historique collecté. La session, le compte épinglé, le rôle et la preuve SSO éventuelle sont vérifiés à chaque requête.

### Créer et déplacer une carte mentale

Un éditeur ouvre **Créer une carte mentale** depuis la palette et saisit le libellé de la racine. Dans le champ, `Tab` crée un enfant et `Entrée` crée un nœud frère lorsqu’un parent existe. `Maj+Entrée` insère un saut de ligne. `Maj+Tab` quitte le champ. Les propriétés proposent aussi l’ajout d’un enfant ou d’un nœud frère. Chaque nœud conserve son lien dans l’état partagé et peut être déplacé séparément. Le serveur vérifie l’appartenance du parent au tableau et l’absence de cycle. Le tracé suit les extrémités pendant le déplacement, y compris après rechargement, et apparaît dans les exports graphiques. [Carte mentale de référence](https://help.miro.com/hc/en-us/articles/360017730753-Mind-map)

Le panneau **Propriétés** propose de replier la branche d’un nœud qui contient des descendants, y compris en lecture seule. La commande fonctionne au clic et au clavier. Le canevas, la minicarte et le Plan masquent les descendants et leurs liaisons. Le volet Commentaires masque les fils rattachés aux objets masqués. Un lien direct vers un objet ou un commentaire rouvre les branches parentes nécessaires. Le repli appartient à la vue courante. Le tableau partagé, ses révisions et ses exports complets conservent le contenu de la branche. [Repli de référence](https://help.miro.com/hc/en-us/articles/360017730753-Mind-map#expanding-and-collapsing-mind-maps)


### Parler et montrer son écran depuis le tableau

Sur une instance où les appels sont activés, un propriétaire ou un éditeur peut ouvrir un appel. Jusqu’à quatre comptes membres du tableau peuvent participer et continuer à naviguer et à éditer selon leur rôle. Chaque compte choisit lui-même de rejoindre la conversation et utilise un seul onglet à la fois. Le micro et la caméra démarrent coupés. Un participant peut demander au navigateur de choisir un écran, une fenêtre ou un onglet. Le tableau accorde le partage à un participant à la fois. Arrêter le partage libère la source de capture.

La recette observe des images et de l’audio reçus dans une autre session. Un autre onglet qui reste hors de l’appel reçoit seulement son statut. La révocation, la perte de connexion et l’ouverture d’un atelier privé arrêtent les pistes et connexions dans le client. Les versions, les recherches, les exports et les backups du tableau gardent leur contenu habituel. La qualification de cette tranche porte sur des connexions directes en boucle locale. Les réseaux avec relais, les grands appels et l’enregistrement relèvent de critères distincts.

### Répondre à une matrice ou à un quiz

Un éditeur peut poser une question structurée avec deux listes de deux à six libellés distincts pour une matrice. Chaque membre choisit une case à l’intersection d’une ligne et d’une colonne. Dans un quiz d’une question, il choisit une des deux à huit options. Il peut corriger sa réponse pendant la collecte. L’état de l’activité ouverte ne publie ni les réponses des autres ni la solution du quiz. Après la clôture, chaque membre voit la matrice de comptage ou la bonne option et les résultats anonymes du quiz. Le redémarrage conserve les résultats, et la mise à niveau conserve les activités des quatre formats existants.

Après la clôture, un éditeur peut confirmer l’ajout de ces résultats en grilles ou en notes sur le tableau. Tous les lecteurs du tableau peuvent alors lire les objets créés. Les résultats conservent les libellés et les comptages de la synthèse, y compris les axes et cases vides de la matrice. Si la source a plafonné la synthèse, le lot indique cette limite. L’insertion affecte une suite contiguë de révisions dans une transaction. Un réessai identique retrouve cette suite sans recréer les objets. [Activités de référence](https://help.miro.com/hc/en-us/articles/31128769674130-Engage-activities)

### Participer depuis un téléphone

Le propriétaire copie le lien de participation depuis Activités. Un membre authentifié ouvre une page adaptée au téléphone et répond à l’activité en cours. Le lien identifie le tableau et les droits de ce membre sont vérifiés sur chaque lecture et réponse. La page utilise les mêmes réponses privées, conflits de version et résultats clôturés que le tableau. Les outils d’animation et le canevas restent dans l’éditeur. Lors d’une connexion par l’organisation, la page retrouve la destination de cet onglet après le retour du fournisseur. Le retrait de l’accès efface la question, le brouillon de réponse et les résultats de cette vue à la prochaine vérification.

### Répondre à un sondage à choix unique ou multiple

Un éditeur propose un sondage avec des choix distincts et indique le nombre maximal de choix par réponse. Le participant sélectionne puis confirme ses choix dans le tableau ou la vue de participation, et peut les modifier pendant la collecte. À la clôture, les résultats donnent le nombre de répondants ainsi que le total et la part correspondante pour chaque choix, y compris les choix sans vote. Le sondage utilise l’insertion de résultats en grilles et en notes. La mise à niveau conserve les activités et bulletins déjà présents, ainsi que les sessions d’invitation encore valides.

### Rejoindre une activité par code

Sur une installation HTTPS qui active cette fonction, le propriétaire d’un tableau personnel peut ouvrir l’activité en cours à des personnes sans compte. Il obtient un code temporaire, un lien et un QR généré sur son appareil. La page de participation accepte le code et ouvre une session limitée à cette activité. Elle présente la question, la réponse de cette session et les résultats agrégés après clôture. Les réponses des membres et des invités suivent les mêmes validations et le même plafond. Le propriétaire peut fermer les nouvelles admissions et les sessions déjà ouvertes en retirant le code. Le tableau, ses membres et ses objets gardent leurs droits propres. La suspension du propriétaire et l’archivage du tableau retirent aussi l’accès. L’affichage s’efface à l’échéance de la session, y compris en cas de coupure. [Activités Engage](https://help.miro.com/hc/fr/articles/31128769674130-Engage-activit%C3%A9s)

Pour enchaîner deux activités, le propriétaire clôture la première, ouvre la suivante et confirme son partage avec la même invitation. Les invités déjà admis retrouvent la nouvelle question dans leur session. Le code et son échéance restent valables. Les réponses et résultats de l’activité clôturée restent sur le tableau. Une commande de réponse à l’ancienne activité est refusée après le passage.

### Revenir aux résultats d’une activité

Un membre peut ouvrir l’historique des activités clôturées du tableau et parcourir les résultats du plus récent au plus ancien. La liste indique la question, la date de clôture, le type et le nombre de réponses. Le détail reprend exactement l’agrégat enregistré. Un éditeur peut ajouter un ancien résultat au tableau en grilles ou en notes. La consultation et la navigation conservent la révision du canevas. Les droits courants du tableau s’appliquent aux pages, aux détails et à l’insertion.

### Joindre un fichier au tableau

Un éditeur choisit un fichier local dans l’espace Fichiers du tableau. Le membre qui dispose d’un accès courant peut parcourir les noms, connaître leur taille et télécharger les octets d’origine. Le téléchargement passe par la session authentifiée du tableau. Un éditeur retire une pièce jointe et peut la récupérer pendant le délai affiché. Une copie privée du tableau reprend ses fichiers sous de nouveaux identifiants. L’archivage, la restauration d’un tableau et la sauvegarde de l’installation conservent ses fichiers selon les mêmes droits et durées que le tableau. Le serveur traite les octets comme une pièce jointe et le navigateur les remet au gestionnaire de téléchargements. L’aperçu des pages et l’ajout de fichiers depuis des services partenaires ont leurs propres parcours. [Ajout de fichiers dans Miro](https://help.miro.com/hc/en-us/articles/360017731013-Uploading-files-to-boards)

### Protéger une note pendant un atelier

Le propriétaire du tableau peut poser et lever un verrou d’animation dans les propriétés d’une note autocollante, d’un texte ou d’une ellipse sans cadre ni groupe. Les éditeurs peuvent gérer le verrou ordinaire. Le serveur protège l’objet contre les modifications et le retrait tant que le verrou d’animation est actif. Le contrôle utilise la session, le compte et les droits courants du tableau, ainsi que la preuve SSO éventuelle. Un éditeur voit si le déverrouillage ordinaire est permis et retrouve l’état confirmé après une modification concurrente. Le propriétaire lève les verrous d’animation des textes et des ellipses avant d’archiver le tableau.

Le registre durable associe le verrou à la génération de la note. Une copie transporte le verrou ordinaire de l’objet et la protection d’animation reste sur le tableau d’origine. Un retour à une version antérieure à ce registre exige la levée des verrous actifs sur la base de service arrêtée. [Verrouillage d’animation dans Mural](https://learn.mural.co/lessons/keep-content-in-place-with-facilitator-locking)

### Déplacer un cadre et ses éléments imbriqués

Un éditeur peut choisir le cadre parent d’un cadre ou d’un objet et annuler ce rattachement. Déplacer un cadre translate sa branche dans un seul lot. Le redimensionnement agit sur sa bordure. L’annulation de la translation utilise les positions encore courantes. Un cycle, une géométrie devenue obsolète ou un descendant protégé fait échouer le lot entier. Les cadres racines forment les pages de présentation. Le choix d’un parent, les liens entre objets et la mise en page survivent à un export et import JSON et à la copie d’une branche. [Cadres dans Miro](https://help.miro.com/hc/en-us/articles/360018261813-Frames)

### Personnaliser l’apparence d’une zone

Le menu **Dupliquer le cadre seul** crée à proximité un cadre distinct avec son titre et son apparence. Un cadre libre conserve ses dimensions. Une zone en grille conserve son mode et sa largeur et recalcule la hauteur d’une grille vide. Les objets imbriqués restent dans la zone d’origine. La commande exige un cadre déverrouillé et le droit de répliquer le contenu. L’annulation et le rétablissement portent sur le seul cadre créé.

Sur un cadre libre ou une zone en grille, **Alt+Maj** avec un glisser sur le titre ou la bordure permet de choisir le point de dépôt. L’aperçu en pointillés suit le pointeur avec les dimensions de la copie vide, et les poignées de redimensionnement ont la priorité. **Échap** ou l’ouverture d’un tour privé annule le geste. Au dépôt, la commande revérifie le cadre et les droits observés au départ. [Duplication de zone dans Mural](https://support.mural.co/s/article/keyboard-shortcuts)

Un éditeur sélectionne un cadre libre ou une zone en grille et ouvre **Apparence de la zone**. Il choisit le fond, une bordure continue ou pointillée, la couleur et l’épaisseur du contour, et la taille ou la visibilité du titre. Le fond et la bordure peuvent devenir transparents. Le double-clic dans le titre ouvre son édition. Le titre caché reste le nom de la zone dans le Plan et dans les propriétés. Les actions de présentation peuvent toujours retrouver le cadre par ce nom. [Apparence des zones dans Mural](https://support.mural.co/s/article/Customize-an-area)

Chaque réglage passe par l’historique de dessin et se confirme sous les droits actuels de la zone. La révision observée protège son incarnation. Un changement entre l’ouverture et la confirmation du même réglage déclenche un refus au lieu de l’écraser. Le style n’affecte ni la position des enfants ni l’organisation de la grille. Les lecteurs voient l’état confirmé et le SVG du tableau rend les mêmes contours et la même visibilité du titre. Les champs présents restent attachés à la zone dans le JSON et les versions privées.

L’application retire les champs du titre visible et du contour continu quand ces réglages retrouvent leurs valeurs historiques. Une version antérieure peut lire la scène du tableau mais ne restitue pas les nouveaux réglages. Son validateur d’archive ou de corbeille peut refuser un cadre qui les porte. Le retour à une version compatible rend de nouveau ces opérations disponibles.

### Entrer dans un cadre libre ou en sortir par glisser-déposer

Sur un tableau membre, un éditeur peut rattacher un seul objet natif autonome à un cadre libre en le déplaçant. Ce geste concerne les post-it, textes, formes autonomes, images, cartes et miroirs de cartes, tableaux de données, documents, blocs de code, graphiques et vidéos. Il concerne aussi les traits et tracés aux dimensions propres qui se déplacent individuellement. Les connecteurs ancrés, nœuds de carte mentale et copies liées synchronisées gardent leurs gestes actuels. Les ateliers privés ou à navigation limitée, les présentations et les zones en grille suivent leurs parcours dédiés.

Au relâchement, le cadre éligible de plus petite surface qui contient intégralement l’objet devient son parent. Pour des cadres emboîtés par contenance, cela donne le plus intérieur. À surface égale, le premier candidat selon l’ordre déjà utilisé par le dépôt de cadre l’emporte. Un dépôt à cheval sur le bord peut rattacher l’objet à un cadre englobant qui le contient en entier. Sans cadre contenant éligible, l’objet revient au niveau du tableau. Un cadre déjà verrouillé peut conserver un objet qu’il contient déjà. **Ctrl** ou **⌘** conserve le parent pendant un déplacement. Le choix explicite de parent reste disponible dans les Propriétés.

Le déplacement et le changement de parent se confirment ensemble. La confirmation relit les droits, protections et états de l’objet et des cadres concernés. Si une modification concurrente compromet le dépôt, le refus conserve les coordonnées et le parent alors confirmés. Un second membre voit la position et le rattachement confirmés, et un déplacement ultérieur du cadre emporte son contenu rattaché. Une seule action **Annuler** ou **Rétablir** restaure les coordonnées et le parent correspondants sous les mêmes protections.

Le témoin initial utilise un post-it autonome. Il vérifie l’entrée, la sortie, le dépôt à cheval sur le bord, le passage entre un cadre imbriqué et son parent, le choix stable entre deux cadres de même surface, puis l’annulation et le rétablissement vus par un second membre. Mural documente l’ajout d’objets par glisser-déposer dans une zone ainsi que le déplacement des zones libres et imbriquées avec leur contenu. [À propos des zones](https://support.mural.co/s/article/about-areas) · [Créer une zone](https://support.mural.co/s/article/create-a-new-area)

### Déposer des groupes et des sélections dans des cadres libres

Un éditeur membre peut déplacer jusqu’à 200 objets éligibles dans un même geste en édition ordinaire du tableau. Au relâchement, chaque objet autonome et chaque groupe complet déplacé choisit son cadre séparément. Un groupe se rattache en bloc, en gardant ses membres et leur disposition relative. Le cadre commun doit contenir entièrement la boîte englobante des contours visibles de tous ses membres après translation. Chaque unité choisit le plus petit cadre éligible par surface, avec le même ordre de départage que pour un objet seul. Sans cadre compatible, l’unité revient au niveau du tableau. Pour un groupe qui part de plusieurs parents, ce choix s’applique à tous ses membres. **Ctrl** ou **⌘** conserve tous les parents et translate la sélection en une seule action d’historique.

Le geste existant s’applique à l’ensemble de la sélection déplacée si elle déplace un cadre avec ses éventuels descendants, un connecteur ancré, un nœud de carte mentale, une copie liée synchronisée ou un groupe dont un membre est masqué. Les objets verrouillés que le geste courant laisse en place y restent. Les ateliers, la présentation et la contribution sans compte gardent leurs propres règles.

Le dépôt confirme dans un seul lot les positions et les parents de toutes les unités déplacées. Il relit les droits, les verrous, la géométrie, l’identité et la composition des unités et l’état des cadres concernés. Les limites de capacité s’évaluent sur le résultat de toutes les entrées et sorties avant l’écriture. Si les premiers choix dépassent une capacité, les unités excédentaires cherchent un cadre compatible par ordre de surface, puis restent au niveau du tableau si aucun ne peut les contenir. Un conflit laisse entier l’état alors confirmé. Un seul **Annuler** restaure les positions et les parents propres à chaque membre, y compris lorsque son groupe partait de plusieurs cadres. Un seul **Rétablir** rejoue le résultat sous les mêmes protections.

La recette compare, avec deux membres, un groupe à cheval sur le bord, une sélection dont les unités rejoignent des cadres différents, un groupe à plusieurs parents qui rejoint un cadre puis retrouve ses parents d’origine et un dépôt interrompu par une modification concurrente. Mural documente le dépôt d’objets groupés dans une zone et distingue le groupe de la zone libre. Les règles de contenance, de sélection et d’historique ci-dessus sont celles de Canevif. [Rechercher du contenu dans Mural](https://support.mural.co/s/article/find-content-in-a-mural) · [À propos des zones](https://support.mural.co/s/article/about-areas)

### Créer et organiser une zone en grille

La commande **Ranger en grille** du panneau **Disposition** réorganise ponctuellement les objets sélectionnés. Une zone en grille dispose automatiquement ses post-it après un changement de composition ou de largeur. Mural documente les zones vides, l’organisation automatique des post-it en rangées et colonnes, l’agrandissement et la contraction de la zone ainsi que le redimensionnement de sa bordure. Le placement, l’historique et les règles de composition ci-dessous sont définis pour Canevif. [À propos des zones](https://support.mural.co/s/article/about-areas) · [Créer une zone](https://support.mural.co/s/article/create-a-new-area) · [Personnaliser une zone](https://support.mural.co/s/article/Customize-an-area)

En édition ordinaire d’un tableau membre, **Ajouter**, puis **Zone en grille**, crée une zone vide que l’éditeur peut renommer dans les Propriétés. **Créer une zone en grille avec la sélection** crée une zone à partir de post-it autonomes et libres de tout cadre. Ces commandes sont accessibles au clavier. Après confirmation, la zone devient la sélection courante.

En mode **Sélection**, un double-clic dans un espace libre de la zone insère un post-it à la place correspondante dans l’ordre de la grille. Le post-it reprend la couleur courante et les dimensions habituelles du double-clic. La création, le rattachement et la nouvelle disposition sont confirmés ensemble avant l’ouverture du composeur sur le post-it. Le texte confirmé dispose de sa propre action d’historique. Une zone verrouillée, pleine ou indisponible refuse le geste. Le double-clic sur un post-it existant ouvre son texte et le double-clic sur le fond hors zone crée toujours une note libre. [Geste de création dans Mural](https://learn.mural.co/lessons/add-create-and-customize-sticky-notes)

Au dépôt, un post-it entre dans la zone, choisit une place dans son ordre ou en ressort vers le canevas. L’éditeur peut repérer la place visée avant de relâcher. **Monter dans la zone**, **Descendre dans la zone** et **Retirer de la zone** donnent accès à la réorganisation et au retrait au clavier. Chaque post-it garde son identité, son contenu, son style et ses dimensions. Un lecteur consulte le titre, les post-it et la disposition confirmée.

L’éditeur modifie la largeur par le bord droit ou au clavier. La hauteur se recalcule à partir des rangées et reste au moins égale à 80. Elle retrouve cette hauteur minimale lorsque la zone est vide. En unités du tableau, la marge est de 20 de chaque côté et l’écart entre les notes et les rangées est de 24. La largeur minimale est de 128, ou de la largeur du post-it le plus large augmentée de 40 si ce total est supérieur. Les notes se suivent par ordre et passent à la ligne quand la largeur restante devient insuffisante. Le zoom et la taille d’écran laissent la disposition confirmée stable.

La création et chaque changement de composition, d’ordre ou de largeur se confirment en une seule écriture logique et en une seule action d’historique. Chaque zone contient jusqu’à 199 post-it. **Annuler** et **Rétablir** retrouvent l’état cohérent de la zone et de ses notes. La confirmation relit les droits, les verrous, les incarnations et l’état de la zone et des objets concernés. Un geste annulé ou un conflit conserve l’état alors confirmé. La recette vérifie qu’un second membre reçoit le même résultat et qu’un rejeu de la même commande conserve son reçu. Un visiteur en lecture seule retrouve la disposition à partir de son lien sans compte.

Le rechargement retrouve la zone, son mode, son ordre et ses post-it. L’export JSON d’un tableau connecté qui contient une zone en grille produit une archive Canevif V3. Son import crée un tableau indépendant avec la même disposition, les mêmes rattachements et les styles de texte enregistrés. La duplication du tableau conserve ces éléments. Une version nommée ou automatique restaurée en copie reprend la grille telle qu’elle était à la capture. L’ordre, la largeur et la composition des zones restent modifiables dans chaque copie. Les droits de consultation, de réplication et de restauration s’appliquent à leurs parcours respectifs. [Restauration des versions](https://help.miro.com/hc/en-us/articles/360021668819-Board-history-versions)

Les archives JSON V1 et V2 conservent leur représentation en cadres libres. **Copier**, **Coller** et **Dupliquer** réutilisent une zone complète sur le même tableau ou sur un autre tableau autorisé. Le cadre et ses notes reçoivent de nouveaux identifiants. Le rang, la géométrie et les formats sont conservés. Une confirmation ou une annulation agit sur toute la sélection. **Rétablir** restaure les mêmes identifiants et une grille modifiée entre-temps provoque un refus de l’annulation sans suppression partielle. Le parcours **Couper** doit également respecter les droits, les verrous et les conditions de restauration de la source. [Copie de cadres entre tableaux](https://help.miro.com/hc/en-us/articles/360018261813-Frames)

**Couper** attend l’écriture dans le presse-papiers avant de supprimer la sélection. **Annuler** restaure la source pendant le délai de récupération de 30 minutes. Le collage est une copie dans le tableau de destination. **Rétablir** agit sur la source. L’écriture relit les verrous, les dépendances, les identités d’objet et la portée confirmée. Quand la sélection comporte des données liées que le futur rétablissement ne pourrait pas conserver, la coupe est refusée avant suppression.

Les notes personnelles de présentation suivent l’annulation du cadre d’origine. Elles restent privées et retrouvent leur auteur pourvu qu’il conserve son accès. Le collage, l’historique partagé et la réponse de coupe ne reçoivent ni leur contenu ni un indicateur de présence. L’ancien moteur refuse l’annulation des coupes dont il ne comprend pas la preuve. Après retour au moteur compatible, une nouvelle demande d’annulation peut restaurer les notes pendant le délai restant.

### Cliquer de l’accueil aux autres écrans d’un prototype

Un éditeur associe un objet du tableau à un cadre cible du même tableau. Le lecteur du prototype affiche un cadre à la fois et propose les interactions de l’écran au clavier ou au clic. Un membre peut revenir sur le chemin parcouru ou ouvrir directement un écran depuis le lien qu’on lui partage. L’ouverture du lien vérifie les droits ordinaires du tableau. La prévisualisation produit une image locale du cadre et superpose des boutons natifs. Elle conserve les révisions du tableau. Le JSON et les copies préservent les liens internes qu’ils emportent. [Prototypes dans Miro](https://help.miro.com/hc/en-us/articles/26654269713682-Miro-Prototypes)

La palette **Composants de maquette** ajoute un écran d’ordinateur, de tablette ou de téléphone et des contrôles éditables au canevas. Les pièces d’un contrôle se déplacent ensemble et peuvent être retirées par une seule annulation. Un bouton peut être relié à un autre écran du prototype. Dans un atelier limité à un cadre, la palette vérifie la taille du composant et l’attache à ce cadre. [Bibliothèque de maquettes de référence](https://help.miro.com/hc/en-us/articles/360017572154-Wireframing-library)


Dans les propriétés d’un contrôle, l’action **Relier sur le canevas** permet de glisser ce contrôle vers un cadre écran, y compris son cadre parent. Si plusieurs cadres se recouvrent, le dernier dessiné à cet endroit est la cible proposée. Le trait et le cadre surligné restent locaux pendant le geste. Un relâchement valide enregistre un seul changement de cible. Échap, la perte de capture ou un relâchement hors cadre abandonnent le geste. Si le client a reçu une modification du contrôle ou du cadre visé, il abandonne aussi le geste et invite l’éditeur à recommencer. Un changement de droits ferme le geste. L’éditeur peut toujours utiliser le sélecteur d’écran au clavier.

Le geste se déroule dans le tableau en direct, y compris pendant un appel ou un enregistrement local. La session mémorise le contrôle, le lien attendu et les cadres confirmés dans la projection. Au relâchement, elle vérifie les modifications déjà reçues. Le serveur compare le lien source attendu et valide que le cadre cible existe encore sur le tableau, comme pour le sélecteur. Le lecteur de prototype, les connecteurs graphiques et la caméra conservent leurs usages. La recette vérifie le chevauchement, une seule révision et le parcours de lecture, puis l’annulation sans écriture et l’historique.

### Rejouer la présentation d’une version nommée

Lorsque le propriétaire enregistre une version nommée, le serveur conserve l’ordre des cadres racines présentés et l’apparence du fond avec la scène. Les cadres omis restent visibles dans l’exploration de la version et leurs pages sont écartées du parcours. Le propriétaire peut parcourir ce qui a été enregistré, lancer la lecture et la mettre en pause dans l’aperçu. Une réorganisation ou un renommage du tableau courant ne change pas le parcours enregistré. Les notes privées restent dans leur périmètre. [Restitution de référence](https://help.miro.com/hc/en-us/articles/35405180333202-Talktrack)

Le propriétaire peut confirmer le partage de ce parcours avec les membres actuels du tableau. Le lien ouvre le contenu de la version et l’ordre enregistré en lecture seule après vérification de la session et du rôle. L’ouverture par la connexion d’organisation reprend le parcours dans le même onglet. Le retrait du lien ou l’archivage ferme l’accès au parcours. Le propriétaire conserve son accès à l’aperçu et à la restauration privée. Pour partager de nouveau le même parcours après retrait, il crée un nouveau lien.

### Enregistrer une démonstration à l’écran

Sur une instance qui active la capture, le propriétaire ou un éditeur connecté peut choisir une surface dans le sélecteur du navigateur et ajouter sa voix sur demande. La personne voit l’état et peut arrêter l’enregistrement tout en continuant à manipuler le tableau. La vidéo locale est bornée à trois minutes et à 8 Mio. La personne peut visionner, télécharger ou effacer cette vidéo. Les pistes s’arrêtent à la fin de la capture, lors du départ du tableau ou de la perte de l’édition. La vidéo est préparée dans l’onglet. [Capture d’écran](https://www.w3.org/TR/screen-capture/) · [Enregistrement de média](https://www.w3.org/TR/mediastream-recording/)

### Conserver et lire une vidéo dans les fichiers du tableau

Un éditeur peut joindre une vidéo WebM ou MP4 dans les limites de stockage du tableau. Après avoir visionné une capture locale, il peut aussi confirmer son ajout aux fichiers accessibles aux membres. Ces membres ouvrent la vidéo sur demande ou la téléchargent. Le lecteur vérifie les droits lors de l’ouverture et ferme l’aperçu dès qu’un contrôle constate le retrait du fichier ou la perte de l’accès. La copie du tableau et la restauration d’une sauvegarde conservent les octets. La session de capture et l’envoi du fichier restent deux actions distinctes.

### Placer et ouvrir une vidéo sur le canevas

Un éditeur peut insérer une vidéo active des fichiers du tableau sous forme de tuile. La tuile se déplace comme les autres objets et apparaît dans le plan. Le membre ouvre le lecteur à partir d’une commande accessible de la tuile. Le fichier reste accessible selon les droits actuels sur le tableau. Le retrait suspend la lecture et la remise en service du même fichier la rétablit. La duplication du tableau relie la tuile au fichier de la copie. Le presse-papiers portable, le JSON, les versions de scène et les vues visiteurs conservent le libellé et la géométrie de la tuile. Les exports visuels dessinent la tuile.

### Transcrire une vidéo jointe

Sur une instance équipée du moteur de transcription, un éditeur peut demander la transcription française d’une vidéo jointe. Les outils configurés sur l’instance extraient la piste et produisent des segments horodatés. Les segments se lisent près de la vidéo, ouvrent le passage correspondant et s’exportent en WebVTT. Le calcul local traite une piste d’au plus trois minutes. L’instance contrôle à nouveau l’accès et la version du fichier avant de renvoyer le texte. L’aperçu est temporaire. [Sous-titres WebVTT](https://www.w3.org/TR/webvtt1/)

Un éditeur peut corriger le texte et publier les segments pour les membres du tableau. La fiche conserve les sous-titres après rechargement et affiche la révision actuelle lorsqu’une autre personne publie entre-temps. Le retrait du fichier suspend l’accès aux sous-titres et leur rétablissement suit celui du fichier. La duplication du tableau copie la transcription avec la vidéo associée. Un éditeur peut retirer les sous-titres en conservant la vidéo.

### Présenter les cadres en direct sur le tableau

Un propriétaire ou un éditeur en ligne peut lancer la présentation commune des cadres inclus. Les membres du tableau peuvent rejoindre la présentation et la quitter à tout moment. Un membre qui rejoint en cours de présentation voit le cadre actuel. Les changements successifs suivent l’ordre choisi au départ. Les cadres supprimés ou rattachés à un autre cadre sortent du parcours. La fermeture de la connexion de l’animateur, la perte de l’édition et le passage à l’atelier privé terminent la présentation. Les notes du présentateur restent personnelles. [Présentation de référence](https://help.miro.com/hc/en-us/articles/34307373858450-Presentation-mode)

Le minuteur de l’atelier apparaît sur le canevas et pendant la présentation commune. Les membres retrouvent l’échéance en rejoignant le tableau ou en rétablissant la connexion. Le propriétaire conserve les commandes de l’atelier. L’arrêt retire le minuteur, et sa fin est annoncée une seule fois.

L’animateur peut proposer le pilotage à un autre éditeur connecté. Lorsque cet éditeur accepte, les participants gardent le cadre affiché et voient le nom de la nouvelle personne qui pilote. L’ancien animateur peut suivre la présentation. Le nouvel animateur peut avancer, arrêter la session ou proposer le pilotage à son tour. Le serveur vérifie à nouveau les droits du destinataire lors de l’acceptation. Une invitation expirée, retirée ou adressée à un autre compte ne change pas le pilotage.

L’animateur peut ouvrir le canevas pendant la même présentation. Les personnes qui y participent naviguent et collaborent selon leurs droits habituels. Elles peuvent quitter la session depuis le canevas. Quand l’animateur revient aux cadres, les personnes encore présentes retrouvent le cadre courant. La position est conservée si elle reste disponible. Le passage de main reste accessible dans les deux modes.

L’animateur peut voiler la projection commune et afficher un repère neutre aux participants qui la suivent. Il peut avancer dans les cadres et passer la main sous le voile. La personne qui pilote révèle ensuite le cadre courant. Tant que le voile est actif, la présentation reste dans le mode cadres. Un membre qui quitte la projection retrouve le tableau selon ses droits. L’activation exige des onglets connectés compatibles. Un ancien navigateur qui arrive pendant le voile reçoit les invitations de présentation à la révélation.

L’animateur peut ouvrir la lecture des fils rattachés au cadre révélé et à ses objets. Chaque participant ouvre lui-même le volet. Un membre autorisé à commenter peut y publier un nouveau fil en texte simple, attaché au cadre courant. Le serveur revérifie le cadre et les droits des deux comptes au moment de publier. Après une coupure, un envoi déjà transmis peut être réessayé dans le même contexte avec le même identifiant. Le voile et le changement de cadre ferment le volet et effacent le brouillon.

### Importer un diagramme textuel

Un membre peut coller un organigramme Mermaid ou ouvrir un fichier `.mmd` ou `.mermaid`, choisir un nom et examiner l’aperçu. L’import crée un tableau privé contenant des formes et des connecteurs éditables. Les orientations courantes, les libellés, les décisions, les liens et les cycles sont conservés. Les liens continuent de suivre leurs formes après déplacement. Une syntaxe inconnue est signalée avant création du tableau. Si la réponse se perd, le même envoi retrouve le tableau créé pour le compte qui a ouvert l’import. [Syntaxe des organigrammes](https://mermaid.js.org/syntax/flowchart.html)

L’import `classDiagram` accepte les classes simples, les libellés, les membres en bloc ou à la ligne, les orientations et les relations UML simples, avec rôle et multiplicités facultatifs. Les classes et les liens suivent la même insertion, la même annulation et les mêmes droits que les organigrammes. Les flèches du canevas indiquent les extrémités marquées et le libellé précise le type UML et les multiplicités. Les espaces de noms, les directives et les liens interactifs sont en dehors du dialecte pris en charge. [Syntaxe des classes](https://mermaid.js.org/syntax/classDiagram.html)

Le même parcours accepte `sequenceDiagram` avec déclarations et alias de participants ou d’acteurs, messages pleins ou pointillés, messages à soi-même, numérotation et notes sur ou autour des participants. Les en-têtes, lignes de vie, messages et notes sont des objets natifs. Le déplacement d’une ligne de vie déplace ses ancrages. L’aperçu vérifie le dialecte et les limites avant création du tableau privé. Une instruction hors de ce dialecte indique la ligne à corriger. [Syntaxe des séquences](https://mermaid.js.org/syntax/sequenceDiagram.html)

#### Importer une carte mentale Mermaid

Depuis la bibliothèque ou un tableau ouvert en édition, coller un plan `mindmap` ou choisir un fichier Mermaid UTF-8. L’aperçu montre une carte mentale native. La confirmation crée un tableau privé depuis la bibliothèque ou insère la carte sur le tableau courant en une action annulable. L’arbre reste éditable au clavier et au pointeur. Le déplacement d’un nœud conserve ses branches, et le repli garde son comportement local. [Syntaxe officielle Mermaid](https://mermaid.js.org/syntax/mindmap.html)

- Accepter une racine, des libellés Unicode simples sur une ligne, `id[Texte]`, `id(Texte)` et `id((Texte))` avec les trois silhouettes correspondantes. Un libellé de forme peut être entre guillemets pour contenir ses délimiteurs. Plusieurs nœuds peuvent avoir le même libellé. Un identifiant explicite reste unique dans le fichier.
- Les espaces déterminent la parenté. Chaque nœud prend pour parent le dernier ancêtre strictement moins indenté. Les lignes vides et commentaires seuls `%%` n’affectent pas l’arbre. Accepter le BOM et les fins de ligne usuelles. Limiter la source à 64 Kio en UTF-8, les libellés à 240 caractères, la carte à 200 nœuds et la profondeur à 12 sous la racine.
- Indiquer la ligne pour une deuxième racine, une tabulation d’indentation, un identifiant répété, une forme inconnue, une directive, un style, une classe, une icône ou un libellé enrichi hors périmètre. Une erreur laisse la confirmation inactive et ne produit aucun envoi. Les parcours existants appliquent toujours leurs droits et limites d’insertion.
- La recette vérifie la parenté, l’ordre des nœuds, le rendu des branches et le rechargement du tableau privé. Sur un tableau existant, une insertion crée une révision par nœud. Un seul annuler efface toute la carte, et un seul rétablir recrée les nœuds et les branches avec leurs références remappées. La recette vérifie aussi l’ajout d’un enfant au clavier. Le lot réutilise la même lecture de carte mentale. L’export Mermaid de la carte fait l’objet d’une tranche distincte.

### Importer un document Word

Sur un tableau ouvert en édition, un membre peut choisir un fichier .docx simple de 2 Mio au plus et vérifier localement les titres et les paragraphes. La confirmation crée un document natif avec un maximum de 64 blocs et 8 192 unités UTF-16 encodées. L’annulation du dialogue et le refus laissent le tableau intact. Après confirmation, l’objet peut être annulé et rétabli. Un participant dont la navigation est limitée à un groupe insère le document dans le cadre attribué si celui-ci est déverrouillé et dispose de la place nécessaire. L’import refuse notamment le texte masqué par propriétés directes ou styles utilisés, les champs, les liens externes, les révisions, les tableaux, les images et les listes Word. [Documents dans Miro](https://help.miro.com/hc/en-us/articles/20164660410898-Docs-in-Miro)

### Suggérer un changement dans un document

Un éditeur propose un nouveau titre ou un nouveau texte pour un bloc de document. Les éditeurs du tableau comparent les deux textes et acceptent ou rejettent la proposition. Son auteur peut aussi la retirer. Seule une acceptation modifie le document. Si le champ proposé a changé, l’acceptation signale le conflit. Les modifications d’autres blocs sont conservées. Les propositions en attente sont accessibles aux éditeurs habilités pour le document courant. Les lecteurs, versions, copies et exports reçoivent le contenu du document validé.

### Fusionner des modifications indépendantes

Quand le document confirmé a changé pendant une saisie, l’éditeur connecté peut réunir les modifications dont les titres et textes de blocs sont compatibles. Le résultat reste dans son brouillon jusqu’à l’enregistrement. Deux valeurs différentes du même champ ou un changement de structure gardent les choix de résolution existants. Le serveur vérifie le texte attendu et l’identité du document dans la même transaction. Une modification plus récente, un remplacement du document ou un retrait du droit laisse le brouillon disponible. Une fusion déjà confirmée n’ajoute aucune révision.

### Réutiliser une carte sur un même tableau

Un éditeur peut poser une représentation liée d’une carte dans une autre zone du tableau. La représentation conserve sa position, ses dimensions et son ordre d’affichage. Le titre et les champs de planification proviennent de la même carte. Une modification depuis une représentation est visible aux autres emplacements. Les vues de planification comptent cette carte une fois. La copie complète du tableau emporte la carte et ses représentations dans un nouveau tableau privé.

### Exporter une présentation PowerPoint

Un membre télécharge un fichier `.pptx` contenant les cadres racines inclus dans la présentation, selon leur ordre de lecture. Chaque diapositive 16:9 contient une image du cadre ajustée à sa taille et accompagnée d’un titre accessible. Le fichier omet les cadres écartés et les notes privées. Un tableau sans cadre produit une diapositive avec le canevas. [Structure PresentationML](https://learn.microsoft.com/en-us/office/open-xml/presentation/structure-of-a-presentationml-document)

Le membre disposant du droit de réplication peut aussi exporter en PowerPoint modifiable depuis un tableau connecté. Le serveur lit dans le même instant les cadres principaux inclus, leur ordre et leurs objets rattachés. Le fichier contient des textes, des rectangles, des ellipses, des losanges et des triangles natifs dans les cadres compatibles. Il préserve leurs proportions et la transparence de leurs remplissages et contours. Les objets simplement superposés, les cadres omis, les notes et les liens ne figurent pas dans le fichier. Un cadre contenant une copie liée, un sous-cadre ou un objet incompatible empêche le téléchargement et le message désigne le cadre. Le fichier accepte jusqu’à 30 diapositives et 512 objets, cadres compris. [Formes PresentationML](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.presentation.shape?view=openxml-3.0.1)

### Importer une présentation PowerPoint

Un membre sélectionne un fichier `.pptx`, examine l’aperçu et crée un tableau privé. Chaque diapositive crée un cadre, dans l’ordre d’origine. Les textes, les formes simples et les images JPEG ou PNG reconnues restent modifiables sur le tableau. L’aperçu signale les éléments passifs écartés. Les notes restent dans le fichier d’origine. Les relations externes actives, macros et archives protégées sont refusées avant toute création. L’import accepte jusqu’à 30 diapositives et 32 Mio d’archive, dans les limites des objets d’un tableau. [Import de présentation de référence](https://help.miro.com/hc/en-us/articles/25542531289234-Miro-Slides) · [Structure PresentationML](https://learn.microsoft.com/en-us/office/open-xml/presentation/structure-of-a-presentationml-document)

### Intégrer une version dans un site

Sur une instance configurée pour les intégrations, le propriétaire d’un tableau personnel choisit une version enregistrée, l’origine HTTPS exacte d’un site et une durée d’un ou sept jours. Il obtient le code à placer sur ce site. La version s’ouvre en lecture seule, avec son ordre de cadres et sans dépendre d’une session membre. Les notes personnelles, les commentaires et les références aux fichiers privés restent dans le tableau. Les changements ultérieurs du tableau courant restent séparés. Le retrait ou l’expiration rend la publication inaccessible. Le code donne accès au contenu de la version à toute personne qui obtient son jeton, et la politique du navigateur limite les sites qui l’affichent dans une iframe. [Intégration de référence](https://help.miro.com/hc/en-us/articles/360016335640-Embed-a-Miro-board) · [Politique de cadrage](https://www.w3.org/TR/CSP3/#directive-frame-ancestors)

Le propriétaire peut également publier le tableau personnel courant, par une commande séparée. Il choisit le site parent HTTPS exact et une durée d’un ou sept jours. Cette publication en lecture seule suit les modifications des cadres, notes, textes, formes, traits, connecteurs, tracés et grilles compatibles. Les tableaux d’organisation sont exclus, y compris pour un propriétaire authentifié par SSO. La projection écarte les commentaires, les notes personnelles, les pièces jointes, les URL de ressources et de liens, le contenu lié à d’autres tableaux et les règles de formule privées.

Le lecteur vérifie l’accès toutes les quatre secondes. Le retrait, l’archivage, le changement de propriétaire, la suspension du compte propriétaire, le placement dans une organisation ou l’expiration coupent les nouvelles lectures. La scène affichée en ligne ne survit pas plus de huit secondes à sa dernière vérification valide.

Le propriétaire peut limiter la publication à un cadre de cette version et ses descendants rattachés. La publication reçoit la branche du cadre, son titre et les liens internes à cette branche. Un objet libre situé dans le cadre reste privé. Un lien qui traverse la limite du partage reste privé. La vue de lecture ouvre le cadre directement.

### Dessiner un processus BPMN

Un éditeur place des événements de début, intermédiaires, de fin ou de minuterie, des tâches simples ou utilisateur et des passerelles exclusives ou parallèles. Les libellés des tâches restent dans le corps du symbole. Ceux des événements et des passerelles gardent une place sous leur contour. Les connecteurs restent attachés au symbole lorsque celui-ci est déplacé. Les symboles passent avec les autres objets du tableau dans le JSON, les images et le SVG. [Notation BPMN 2.0.2](https://www.omg.org/spec/BPMN/2.0.2/)

### Provisionner un groupe d’annuaire

L’annuaire configuré découvre la ressource Group puis peut créer, rechercher, lire, modifier et supprimer un groupe. Un groupe contient jusqu’à 200 membres directs provisionnés dans ce même annuaire. Le serveur valide toutes les références avant de publier une mise à jour et produit ses propres liens d’identité. Un retrait ciblé formé avec un filtre ou une liste de valeurs laisse les autres membres en place. Le redémarrage conserve l’annuaire et sa trace des changements. Le propriétaire de l’organisation peut consulter les noms, les effectifs et les dates dans le catalogue. Les droits du tableau et de l’espace suivent les attributions qui leur sont propres. [SCIM de référence](https://help.miro.com/hc/en-us/articles/37593868431378-SCIM) · [Protocole](https://www.rfc-editor.org/rfc/rfc7644.html#section-3.5.2) · [Client Microsoft Entra](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups#update-group-remove-members)

### Partager un tableau avec un groupe d’annuaire

Le propriétaire d’un tableau et de son organisation peut choisir un groupe de l’annuaire configuré et lui donner un rôle de lecteur, de commentateur ou d’éditeur. Le rôle de chaque membre actuel de l’organisation correspond au plus fort des droits directs, d’espace et de groupe. Le groupe accorde un accès au tableau choisi. Le propriétaire du tableau peut retirer un accès de groupe, y compris après un transfert de propriété. Quand l’annuaire modifie les membres d’un groupe ou le supprime, les droits suivent dans la même transaction. Une personne dont le dernier accès est retiré est déconnectée du tableau. La perte de l’édition invalide les modifications en attente de cette attribution. L’archivage retire les droits de groupe et les nouvelles copies sont privées.

### Faire hériter un espace des droits d’un groupe

Le propriétaire de l’organisation peut donner un rôle sur un espace privé à un groupe de l’annuaire actif. Le groupe donne aux membres actuels de l’organisation accès à l’espace et à ses tableaux. Les droits directs et de groupe s’additionnent selon le rôle le plus fort. Un membre qui reçoit l’édition peut créer un tableau dans l’espace et en devient propriétaire. Le retrait de son accès à l’espace conserve cette propriété. Les changements d’annuaire qui touchent plusieurs tableaux recalculent leurs droits dans la même transaction. Les copies et la restauration d’un tableau archivé restent privées.

### Rejoindre un tableau par un lien visiteur sans compte

Sur une instance HTTPS qui autorise les liens visiteurs, le propriétaire d’un tableau personnel peut créer et copier un lien depuis la fenêtre **Partager**, sans ouvrir ses options avancées. Dans une session de navigateur neuve, le destinataire confirme l’ouverture et consulte le tableau sans saisir d’adresse e-mail ni créer de compte. Le lien peut être réutilisé jusqu’à son expiration ou son retrait, dans la limite de sessions prévue. Le tableau indique clairement le rôle de lecture. Les autres tableaux et les actions réservées aux membres restent hors de cette session.

La contribution sans compte fait partie de la cible de parité. Elle demande une autorisation explicite, une portée d’écriture sur un tableau et une recette de révocation en direct. [Critères de parité](../../docs/project/parite-usage-mural.md#parcours-prioritaire--rejoindre-un-tableau-sans-compte)

### Protéger un lien visiteur

Le propriétaire peut choisir une phrase secrète au moment de créer un lien visiteur. Il partage le lien et la phrase séparément. Le visiteur peut saisir la phrase dans un champ masqué et ouvrir le tableau en lecture seule. Une phrase absente ou erronée garde la demande ouverte et conserve une visite valide d’un autre tableau. Retirer le lien ferme les visites correspondantes. Pour changer la phrase, le propriétaire crée un nouveau lien après le retrait. La sauvegarde conserve le sel et le vérificateur. Un paquet antérieur ne reconnaît pas les jetons des liens protégés. [Protection des liens publics de référence](https://help.miro.com/hc/en-us/articles/360014617239-Password-protection-for-public-boards)

### Regrouper les notes par couleur

Un éditeur peut répartir une sélection de notes libres entre des cadres d’après leur couleur de remplissage. Il voit la répartition et la nouvelle disposition avant confirmation et peut donner un titre à chaque cadre. La confirmation déplace les notes existantes, conserve leurs liens et commentaires et publie les cadres et leurs notes dans le même lot. Une position, une couleur, un rattachement ou une génération qui a changé depuis l’aperçu demande une nouvelle confirmation. L’annulation remet les notes à leurs anciennes positions si les cadres et leurs rattachements le permettent. [Regroupement de référence](https://help.miro.com/hc/en-us/articles/4409706795410-Clustering)

### Regrouper les notes par étiquettes

Le regroupement présente un cadre par étiquette et un cadre pour les notes sans étiquette. Une note qui porte plusieurs étiquettes conserve son original dans le premier groupe selon l’ordre des clés normalisées. Chaque autre groupe reçoit une copie identifiée séparément. Le serveur vérifie le droit de réplication lorsque la disposition nécessite des copies. L’aperçu distingue les originaux déplacés et les copies créées. La confirmation et l’historique publient chacun un lot. L’annulation restaure les positions d’origine et protège les cadres ou copies modifiés et les nouvelles références locales. [Regroupement par étiquette de référence](https://help.miro.com/hc/en-us/articles/4409706795410-Clustering#how-to-cluster-sticky-notes-by-tag)

### Regrouper les notes par auteur

Un éditeur peut prévisualiser un cadre par auteur actif. Les noms d’affichage proviennent des membres du tableau et les homonymes ont des groupes distincts. Les contributions publiées anonymement partagent un groupe. Les notes importées, restaurées sans provenance ou créées par un ancien membre partagent le groupe « Attribution indisponible ». Les cadres utilisent des titres neutres par défaut. L’éditeur peut choisir d’y inscrire les noms affichés et voit que ces titres sont ensuite visibles dans les exports et les vues de lecture. La confirmation revérifie les attributions et déplace les originaux en un lot. [Regroupement de référence](https://help.miro.com/hc/en-us/articles/4409706795410-Clustering)

### Regrouper les notes par mots-clés partagés

Un éditeur peut demander une proposition de cadres à partir des termes qui reviennent dans les notes sélectionnées. L’aperçu montre le mot-clé et le nombre de notes de chaque cadre. Un cadre rassemble les notes auxquelles la proposition ne trouve aucun mot-clé commun. Le serveur analyse le texte dans l’instance. Quand un titre reprend un terme des notes, l’action suit la règle de réplication du tableau. La confirmation vérifie que le texte et les positions sont ceux de l’aperçu et conserve les identifiants des notes. L’annulation restaure les positions d’origine. Une comparaison sémantique entre langues et la détection du sentiment ont leurs propres critères. [Regroupement par mots-clés de référence](https://help.miro.com/hc/en-us/articles/4409706795410-Clustering#how-to-cluster-sticky-notes-by-keywords)

### Synthétiser des notes sélectionnées

Un éditeur connecté peut ouvrir une synthèse locale pour une sélection de 1 à 40 notes synchronisées. Le navigateur hiérarchise les mots communs et jusqu’à huit extraits cités. Chaque citation renvoie à la note correspondante dans le canevas. Une modification des sources masque l’aperçu jusqu’à un nouveau calcul sur les mêmes notes encore accessibles.

L’aperçu suit la session, la classification et la preuve SSO du tableau. La perte d’accès retire les extraits. L’aperçu reste en mémoire pendant son ouverture et ne modifie ni les objets ni la révision du tableau.

### Exporter le cadre sélectionné en image

Un membre autorisé peut sélectionner un cadre et télécharger une image JPEG. Le fichier reprend les dimensions relatives du cadre et son contenu, y compris ses descendants imbriqués. Un objet libre simplement superposé reste hors du fichier. La sortie est recadrée aux limites du cadre et le rendu limite sa résolution. Le droit d’export est vérifié avant le rendu et avant le téléchargement. Le tableau garde sa scène et sa révision. [Export d’un cadre de référence](https://help.miro.com/hc/en-us/articles/360017572754-How-to-export-your-board#save-as-image)

### Exporter des cadres choisis en SVG ou PDF

Un membre autorisé peut enregistrer le cadre sélectionné en SVG. Le fichier vectoriel reprend la branche et fixe sa zone visible aux limites du cadre. Les formes et textes restent vectoriels lorsque leur représentation d’origine le permet. Le membre peut aussi sélectionner plusieurs cadres et télécharger un PDF à une page par cadre dans l’ordre de sélection. Un cadre imbriqué peut être choisi explicitement. Chaque page contient la branche du cadre. Le rendu du PDF réutilise les images JPEG de l’export compact. Les connecteurs gardent leurs ancrages visibles et aucun de ces téléchargements ne modifie le tableau. Les droits de réplication s’appliquent jusqu’au téléchargement. [Sélection et formats de référence](https://help.miro.com/hc/en-us/articles/360017572754-How-to-export-your-board)

### Copier et appliquer le style d’un objet

Un éditeur peut copier le style courant d’un texte ou d’une forme. Il peut ensuite l’appliquer à une sélection compatible du même tableau. La typographie, la couleur du texte et l’opacité s’appliquent aux deux types. Le remplissage et le contour d’une forme s’appliquent aux formes. Le lot conserve les textes, la géométrie, les groupes, les balises et les liens des cibles. Les droits de réplication s’appliquent à la copie du style et à ses écritures groupées. La commande accepte les raccourcis de mise en forme. L’annulation et le rétablissement portent sur le lot entier. L’annulation rétablit l’apparence précédente pour les propriétés touchées, y compris les valeurs visuelles par défaut. [Mise en forme de référence](https://help.miro.com/hc/en-us/articles/360017572094-Text#copying-text-and-style)

### Importer plusieurs diagrammes dans un espace

Depuis la bibliothèque, un membre peut choisir jusqu’à huit fichiers PDF, VSDX, `.mmd`, `.mermaid` ou `.drawio` dans le même lot. Chaque entrée montre le nom du futur tableau, les pages ou le résumé du diagramme et l’état de préparation. Le lecteur PDF rend les pages localement et le lecteur Visio garde les formes, les textes et les connecteurs pris en charge. Un fichier Mermaid UTF-8 d’au plus 64 Kio est lu localement selon les mêmes dialectes et limites que l’import individuel. Son aperçu montre la scène native issue du même répartiteur. Un fichier `.drawio` est traité par le lecteur individuel avec les mêmes limites. Le lot affiche sa première page et conserve les groupes et liaisons des pages importées. Un encodage invalide, une syntaxe refusée ou un dépassement de limite empêche la publication du lot jusqu’au retrait du fichier concerné. Les autres aperçus restent disponibles.

Le membre vérifie la destination avant confirmation. La bibliothèque utilise l’espace sélectionné lorsque le membre peut y créer des tableaux. Sans espace sélectionné, chaque tableau est privé. La confirmation crée un tableau par fichier, dans l’ordre affiché et dans une transaction. Les droits de création sont vérifiés au moment de l’écriture. Chaque scène est limitée à 6 Mio et l’ensemble de la demande à 12 Mio et 10 000 objets. Le reçu est lié au compte, à la destination et au contenu normalisé du lot. Un rejeu de la même demande rend les tableaux existants si le membre y a toujours accès. Un reçu privé de l’un de ses tableaux ne recrée aucune donnée. [Import groupé de référence](https://help.miro.com/hc/en-us/articles/32654343447442-Bulk-import-diagrams-to-Miro)

Vérifier sur un lot mixte qu’une première réponse perdue permet de retrouver les mêmes tableaux dans le même ordre. Vérifier la parenté d’une carte mentale, les liaisons d’un organigramme et les groupes natifs Draw.io après rechargement, ainsi que l’accès du lecteur de l’espace et le refus d’un compte extérieur.

### Consulter un cadre dans la vue diagramme

Depuis les propriétés d’un cadre, un membre peut ouvrir la vue diagramme. Il retrouve le contenu du cadre et peut zoomer, naviguer et choisir un élément dans le plan. La vue reflète les changements confirmés du tableau. La sortie restaure la caméra et le focus précédents. Une révocation donne la priorité aux règles d’accès du tableau.

### Déplacer une forme depuis la vue diagramme

Un éditeur peut sélectionner un rectangle ou une ellipse directement rattachée au cadre affiché et le déplacer avec les commandes du volet. Le cadre et le zoom courants restent disponibles. La forme confirmée change de position chez les autres membres. Les connecteurs suivent leurs ancres. L’historique individuel enregistre une écriture, avec annulation et rétablissement.

Le déplacement exige le cadre, la position et la révision confirmés lors du geste. Au moment d’écrire, le serveur vérifie la session, la permission et la preuve SSO requise. Une forme ou un cadre verrouillé, une copie liée, une contribution d’atelier privé, une réaffectation ou un remplacement d’objet produisent un refus sans écriture partielle. L’utilisateur peut reprendre après synchronisation. Une installation qui ne publie pas la capacité de déplacement propose la consultation.

### Filtrer et trier les cellules d’un tableau

Dans les propriétés d’une grille, un membre peut filtrer les lignes par texte dans toutes les colonnes ou dans une colonne, puis trier sur une colonne dans les deux sens. La première ligne reste affichée comme en-tête. Le tri et le filtre n’affectent ni les autres membres, ni la représentation sur le canevas, ni le CSV de la grille. Une cellule visible conserve son emplacement d’origine lors de la saisie. La vue reste stable jusqu’à la confirmation du brouillon. Les filtres avancés combinent des conditions de texte, de nombre, de date et de cellule vide avec « Toutes » ou « Au moins une ». Le filtre rapide continue de s’appliquer. Une règle suit sa colonne lorsqu’elle est déplacée. Elle est suspendue tant que sa colonne est absente.

Une écriture des cellules indique la version de la grille sur laquelle elle repose. Le serveur refuse une valeur périmée. Après un refus, le brouillon reste disponible et un rechargement explicite montre la grille actuelle. Le lecteur peut explorer la grille avec les mêmes contrôles de vue. Les ajouts et retraits de lignes ou de colonnes restent disponibles pour les éditeurs. [Recherche, tri et filtres dans les tables de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables)

Une nouvelle écriture d’une enveloppe versionnée `monapp-table/1` non rectangulaire doit être refusée avant persistance, sans révision ni publication. Les données historiques restent lisibles et restaurables. La vérification de ce contrat est suivie dans T207.

### Modifier plusieurs lignes d’une grille

Un éditeur sélectionne les lignes de données affichées dans les propriétés d’une grille. Il peut renseigner une colonne pour les lignes choisies, les dupliquer ou les retirer du brouillon. La ligne d’en-tête reste en place. Le filtre et le tri gardent l’identité des lignes d’origine. Les copies sont ajoutées dans l’ordre du tableau. Le brouillon montre les changements avant tout envoi. L’éditeur peut les annuler ou confirmer une écriture qui compare toujours la grille précédemment lue. Un lecteur voit le résultat confirmé. [Édition groupée des tables de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables)

### Calculer les valeurs d’une colonne

Un membre peut afficher un décompte, une somme, une moyenne, un minimum ou un maximum pour une colonne de sa vue de grille. Le calcul suit les lignes de données visibles et se met à jour avec le filtre. La grille conserve l’ordre et le contenu de ses lignes. Les opérations numériques utilisent les valeurs décimales au format français ou avec un point. Le texte et les cellules sans valeur numérique restent exclus des calculs numériques. Une moyenne arrondie est signalée. L’en-tête reste hors du calcul. Les choix de calcul et les résultats restent dans la vue courante. [Calculs de colonnes de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables)

### Calculer une valeur à partir de plusieurs colonnes

Un éditeur ouvre les réglages d’une colonne et prépare une formule avec les colonnes décimales saisies de la même ligne, des constantes, des parenthèses et les opérations d’addition, de soustraction, de multiplication et de division. La formule suit les identifiants des colonnes à travers leurs renommages et déplacements. Le brouillon affiche les résultats avant publication, en lecture seule dans la colonne calculée. Un changement de type ou un retrait qui rend une référence invalide exige de modifier d’abord la formule.

Les opérandes et résultats acceptent jusqu’à douze chiffres entiers et huit décimales. Les produits et divisions arrondissent au plus proche à huit décimales. Une valeur vide, une division par zéro ou un résultat hors limites donne une cellule vide. Le calcul n’accepte pas de références à une autre colonne calculée. Le serveur compare le texte et les champs attendus et vérifie les résultats dans la même sauvegarde. Un éditeur d’une copie liée peut modifier les données sous les droits des deux tableaux. La formule se modifie depuis le tableau d’origine.

Une copie, une version et une archive MonApp gardent la formule et ses résultats. T208 lit les résultats comme des nombres dans les données et archives. Si T208 modifie le texte ou les types d’une grille, la nouvelle version recharge ces valeurs et écarte les formules désormais périmées sur cette grille. [Formules de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables#multi-column-formulas)

Un brouillon qui ajoute, modifie ou retire une formule utilise la portée chiffrée v4 sur un tableau ordinaire et v5 avec la clé dédiée sur un tableau protégé. Les opérations suivantes encore en attente gardent la même portée pour préserver leur ordre. Un client d’avant les formules ne lit que les portées antérieures. Le client récent attend la capacité `tableRowFormulas` avant d’envoyer la formule et son suffixe. Les écritures d’un ancien client restent soumises aux comparaisons habituelles à la reprise.

Après obtention de la clé dédiée, une migration conserve les identifiants et la séquence des brouillons autorisés. Elle reclasse la formule et son suffixe en v5. Une preuve échue interrompt la reprise sans supprimer les enregistrements chiffrés. Le retrait des droits d’édition purge toutes les portées chiffrées correspondant à la portée révoquée sans ouvrir leurs clés.

### Relier les lignes d’une même grille

Dans **Dépendances entre les lignes**, un éditeur choisit une ligne et lui ajoute une ou plusieurs lignes préalables ou bloquées. Le lecteur voit les deux sens de la relation après l’enregistrement des cellules. Chaque ligne de données garde son identifiant lorsque ses valeurs changent ou que le membre filtre, trie et groupe sa vue. Dupliquer une ligne crée un nouvel identifiant. Retirer une ligne retire ses liens et une annulation restaure les mêmes identifiants. Le serveur refuse les cycles, doublons et extrémités absentes de la grille. Les dépendances portent sur une grille native. La hiérarchie parent-enfant et la synchronisation avec les outils tiers restent distinctes. [Dépendances de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables#relations-dependencies)

Le tableau d’origine permet de gérer les dépendances. Dans une copie synchronisée, les relations suivent la grille d’origine sous les conditions d’accès des deux tableaux. Une édition des cellules dans la copie conserve le graphe. Les copies indépendantes, captures manuelles ou automatiques et archives JSON de MonApp conservent le graphe avec leur propre contenu. Les exports de cellules conservent leurs formats.

Une vue personnelle enregistrée avant le premier typage reste applicable lorsque l’ajout des dépendances conserve ses colonnes dans le même ordre. La correspondance exige les identifiants de colonnes d’origine et la même base de vérification. Pour des en-têtes ambigus, la vue requiert les cellules exactes de son enregistrement.

Une génération antérieure lit les cellules et les types de colonnes. Si le serveur T212 enregistre la grille après un retour de version, le graphe courant est désactivé pour éviter de rattacher les dépendances à de mauvaises lignes. Les captures déjà créées depuis la nouvelle version conservent leurs relations et permettent de restaurer un exemplaire cohérent. Un retour suivi d’une reprise sans écriture sur la grille conserve le graphe courant.

Les brouillons liés aux dépendances et leur suffixe restent dans la portée chiffrée v6 ordinaire ou v7 avec la clé dédiée. Ils attendent la capacité `tableRowRelations` avant le rejeu. La migration des brouillons autorisés préserve leur ordre, y compris si un ancien client a ajouté une écriture dans une portée antérieure. Une preuve échue interrompt la reprise. La révocation de la portée d’édition purge les enregistrements concernés.

### Grouper les lignes d’une grille par colonne

Le membre choisit une colonne pour afficher les lignes visibles en groupes de valeurs. Un groupe rassemble les cellules vides. Il peut replier chaque groupe et repartir du tableau continu en supprimant le regroupement. Le filtre, le tri et les numéros de lignes continuent de désigner les données d’origine. Une action groupée ne touche que les lignes affichées dans les groupes ouverts. Les calculs de colonne suivent les lignes affichées. La vue conserve le regroupement de référence pendant la saisie et le recalcule après enregistrement. Un lecteur peut explorer les mêmes groupes dans sa propre vue. [Groupement des tables de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables)

### Masquer et réordonner les colonnes affichées

Un membre choisit quelles colonnes afficher et les place dans l’ordre qui l’aide à lire sa grille. Au moins une colonne reste visible. L’éditeur qui modifie une cellule conserve sa colonne d’origine. Les filtres, tris et groupes existants restent associés à leurs colonnes. Les données, le CSV et les autres membres gardent l’ordre canonique. Le lecteur utilise les mêmes réglages de vue et peut réafficher toutes les colonnes. [Affichage des champs de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables)

### Afficher les lignes d’une grille en Kanban

Dans les propriétés de la grille source et dans sa vue agrandie, le lecteur ou l’éditeur choisit la vue Kanban, une colonne Texte pour le regroupement et un champ pour les titres. Les lignes visibles suivent les filtres et le tri de la grille. Les colonnes correspondent aux valeurs du champ et restent disponibles comme destinations lorsqu’un filtre masque leurs lignes. Les réglages de présentation durent le temps d’ouverture de la grille.

Un éditeur choisit une destination sur une carte et confirme le déplacement au clavier ou au pointeur. Le déplacement modifie la cellule de regroupement dans le même brouillon. L’enregistrement suit les règles d’accès et de conflits de la grille. Une fois confirmé, le changement apparaît dans les deux présentations et préserve l’identité et les dépendances de la ligne. Les lecteurs peuvent changer la présentation, les champs, les filtres et le tri.

### Ajouter une carte depuis une colonne du Kanban

Un éditeur ajoute une carte au brouillon de la grille d’origine depuis une colonne Kanban existante, au clavier ou au pointeur. La nouvelle ligne reçoit la valeur exacte du groupe, y compris une valeur vide. Quand le champ de titre est distinct et modifiable, l’éditeur peut saisir sa valeur à l’ajout. Si le titre et le groupe utilisent le même champ, la carte reprend la valeur du groupe. Les champs calculés suivent leurs règles existantes.

Le filtre et le tri restent en place. Lorsque le filtre masque la nouvelle carte, un message signale que la ligne figure dans le brouillon. L’ajout, la sauvegarde, l’abandon et la reprise en cas de conflit suivent le parcours de la grille. Les lignes existantes conservent leurs identifiants et leurs dépendances. Les limites de la grille s’appliquent. L’ajout est réservé à l’éditeur de la grille d’origine. [Création depuis une colonne dans Miro](https://help.miro.com/hc/en-us/articles/29188841316114-Kanban#add-a-card)

### Modifier le titre d’une carte dans le Kanban

Un éditeur de la grille d’origine sélectionne **Modifier le titre** sur une carte au clavier ou au pointeur. Le champ reprend la valeur exacte de la cellule de titre, y compris les espaces et les sauts de ligne. Entrée ajoute le changement au brouillon, Maj+Entrée insère un saut de ligne et Échap retrouve le titre local. L’action est réservée à un champ de titre éditable et distinct du champ de regroupement.

La cellule suit la validation de son type, les calculs, l’enregistrement et le contrôle de version existants. Avant l’enregistrement, les autres membres consultent le titre publié. Le filtre et le tri du brouillon restent en place, de même que les identifiants, les groupes et les dépendances. Une édition concurrente des cellules de la même grille conserve le titre déjà placé dans le brouillon et empêche son enregistrement jusqu’au rechargement. Une saisie en cours suit sa carte si elle change de colonne et reste accessible quand un filtre masque la carte. Si le titre change, l’éditeur peut vérifier la nouvelle valeur avant de reprendre sa saisie. Si la ligne ou le champ de titre est remplacé, ou si le dernier champ de regroupement disparaît, la saisie peut être copiée ou annulée et sa validation est suspendue. Si la dernière carte disparaît, Échap rend le focus au message du Kanban vide.

### Ouvrir une grille en vue agrandie

Un membre ouvre la grille sélectionnée dans une vue élargie et retourne au canevas ou aux propriétés avec le clavier. Le même brouillon, les filtres et les réglages de colonnes accompagnent le changement de taille. Les lecteurs disposent de la vue agrandie et de leurs droits de consultation. L’enregistrement conserve les droits et la comparaison du contenu. Si la grille disparaît du tableau, la vue se ferme. [Vue agrandie des tables de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables)

Dans la vue agrandie, à partir de 360 pixels CSS de hauteur de fenêtre, un membre peut défiler dans les données et les réglages tout en gardant visibles les commandes d’enregistrement ou d’export auxquelles il a accès. Un champ atteint au clavier défile dans la partie centrale de la fenêtre. Le pied conserve la réponse à l’enregistrement et le bouton Fermer reste visible dans l’en-tête. Une fenêtre plus basse défile de haut en bas.

### Modifier les colonnes de données d’une grille

Un éditeur déplace une colonne avec son en-tête ou la supprime de toutes les lignes dans son brouillon. La grille garde au moins une colonne. L’enregistrement confirme les changements ensemble. La grille, les lecteurs et le CSV retrouvent le même ordre canonique après l’enregistrement. Un filtre ou un tri sur une colonne conservée suit celle-ci lors du déplacement local. [Champs des tables de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables)

### Relancer ou abandonner un import interrompu

Après une réponse interrompue, le membre peut rejouer la même tentative et retrouver son reçu si le lot est déjà publié. Il peut aussi abandonner la préparation depuis le dialogue et créer une nouvelle tentative. Le serveur vérifie le compte du brouillon et libère uniquement une préparation qui lui appartient. Un lot déjà publié et son reçu restent accessibles. Si le dialogue perd la confirmation de l’abandon, il garde l’identifiant de tentative pour permettre le rejeu.

### Coller une plage depuis un tableur

Un éditeur colle des cellules tabulées à partir de la cellule active. Le bloc suit l’ordre affiché des lignes et des colonnes. Les cellules masquées, repliées ou filtrées gardent leur contenu. Le collage garde les sauts de ligne des cellules citées et les cellules vides. Si le bloc dépasse la grille visible ou les limites du document, le dialogue signale le refus et conserve le brouillon. Le collage d’un texte dans une seule cellule conserve la saisie habituelle. Le lecteur reçoit le changement après la sauvegarde gardée.

### Donner une identité et un type aux colonnes

Un éditeur choisit Texte, Décimal ou Date pour une colonne et garde son libellé dans la première ligne. Les cellules datées utilisent le format AAAA-MM-JJ et les décimaux acceptent le point ou la virgule. La vérification laisse les cellules vides disponibles et conserve leurs valeurs littérales. Le champ garde son identité lors d’un déplacement. La sauvegarde compare le texte, les types et la génération de la grille. Deux changements de type concurrents avec le même texte produisent un refus de la tentative devenue périmée. Le lecteur voit le type publié. Une ancienne version du serveur retrouve les cellules avec leur texte de grille habituel. [Champs de table de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables)

### Reprendre un brouillon de grille typée

Une sauvegarde en attente d’acquittement et les opérations qui la suivent retrouvent leur ordre en rouvrant le même tableau avec la portée d’édition. Le journal chiffre ces données avec la clé du compte et conserve leurs identifiants. Après une confirmation perdue, le rejeu reprend la révision déjà acquittée. Une version antérieure peut reprendre les opérations au format historique qui précèdent cette sauvegarde. La version récente reprend les suivantes avec leur comparaison d’origine. La révocation de la portée retire les deux parties du journal.

### Retrouver les champs typés dans une copie du tableau

Le propriétaire duplique un tableau et retrouve les cellules et les champs actifs dans la copie. La copie a ses propres générations, droits et révisions. Une modification suivante de type dans la copie garde la grille d’origine intacte. Les champs suspendus restent absents de la copie.

### Archiver des grilles typées au format JSON

Un membre autorisé exporte le tableau connecté avec les cellules et les champs actifs de la même révision confirmée. Le fichier associe à chaque grille ses identifiants et ses types de colonnes. L’import vérifie chaque association et chaque cellule typée avant publication. Il conserve les identifiants de colonnes et crée les générations du nouveau tableau. Un fichier historique retrouve ses grilles de texte. Une tentative d’import répétée avec le même contenu canonique retrouve le reçu d’origine.

### Retrouver les types d’une grille dans une version nommée

Le propriétaire enregistre une version nommée avec les cellules et types actifs de la révision capturée. En sélectionnant une grille typée dans l’aperçu, il retrouve les en-têtes et types enregistrés. Une restauration crée une copie privée aux générations indépendantes, avec les identifiants de colonnes d’origine. Le quota de versions inclut les types enregistrés. Une version créée sans métadonnées de colonnes reste consultable et récupérable comme grille de texte.

### Attribuer une carte et ouvrir la notification

Un éditeur choisit un membre dans la colonne Responsable de la table des cartes. Le membre reçoit l’attribution dans son activité une fois la modification enregistrée. Le lien sélectionne la carte et la notification peut passer à l’état lu. Une auto-attribution, un retrait de responsable ou une modification ordinaire ne génère aucune attribution dans l’activité. Le rejeu du même envoi retrouve sa révision. Un membre qui perd l’accès au tableau perd l’accès aux notifications correspondantes. [Notifications de table de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables#table-notifications)

### Retrouver les types d’une grille dans une version automatique

La capture automatique garde les cellules et les champs actifs à sa révision. Le propriétaire consulte la grille dans l’aperçu et restaure une copie privée avec ses types enregistrés. Le quota de conservation compte la scène et les métadonnées. L’apurement d’une version automatique retire aussi les champs enregistrés de cette version. Une copie déjà restaurée reste disponible.

### Déléguer la lecture d’un tableau à un script

Le propriétaire crée un jeton de lecture valable 1 heure ou 24 heures pour le tableau ouvert. Le secret apparaît à la création et permet de lire les métadonnées du tableau et la projection d’un objet ou d’une page. Les lectures utilisent le jeton et les droits courants du propriétaire. La classification peut bloquer la délégation. Un propriétaire peut révoquer le jeton et retirer l’accès dès la prochaine requête. L’archivage et le transfert retirent aussi les jetons du tableau. [Périmètres API de référence](https://developers.miro.com/reference/scopes)

### Lire la méthode d’authentification d’une session

Dans les sessions du compte, un membre voit quelles sessions ont été ouvertes avec son mot de passe ou son identité d’organisation. Une session historique conserve son identifiant et ses dates, avec une indication si sa méthode n’a pas été enregistrée. La liaison d’une identité à un compte conserve la provenance de la session ouverte. Une nouvelle connexion crée sa propre provenance dans la même transaction que la session.

Un compte lié peut vérifier sa connexion depuis la bibliothèque. Le fournisseur authentifie de nouveau la même identité et signe l’heure d’authentification. Au retour, le navigateur confirme la session d’origine et reçoit un cookie renouvelé. Les onglets du même compte retrouvent les tableaux et leurs brouillons après contrôle de la session et du droit d’accès.

Le propriétaire peut demander un bilan de préparation SSO pour son organisation. Le bilan affiche l’état du fournisseur, la fraîcheur de sa propre vérification, les compteurs des accès concernés et la préparation du paquet de retour. Une réponse tardive reste associée à l’organisation qui a demandé le bilan.

### Régler les notifications d’attribution

Dans les préférences d’activité, un membre active ou désactive les notifications d’attribution des cartes. Le choix enregistré s’applique aux nouvelles attributions dans ses tableaux et se retrouve après reconnexion. Les responsables apparaissent sur les cartes dès l’enregistrement. Les autres types de notifications et les entrées historiques suivent leurs règles habituelles.

### Combiner des filtres de grille

Un membre ajoute plusieurs conditions locales et choisit de retenir les lignes qui satisfont toutes les conditions ou au moins une. Il peut comparer du texte, des décimaux exacts, des dates civiles et des cellules vides. Les conditions complètent la recherche de la grille. Elles suivent l’identité de la colonne en cas de déplacement. L’ordre de la grille enregistrée et les exports suivent la scène confirmée. [Filtres de table de référence](https://help.miro.com/hc/en-us/articles/22760922335506-Tables#filter-a-table)

## Exigences

- Le serveur applique les droits sur les API et la session temps réel. Une révocation prend effet sur les connexions ouvertes.
- L’éditeur permet au minimum de sélectionner, créer, déplacer, modifier et supprimer des notes et des formes. Il propose un panoramique et un zoom à position stable.
- Les formes proposent des variantes géométriques, un remplissage, un contour et une opacité. Les libellés prennent en charge l’alignement, la couleur, la taille, le gras et l’italique pour l’objet entier. Un ancien objet reste lisible avec les réglages par défaut et les choix sont conservés après rechargement.
- La présence reste éphémère. L’état durable est journalisé avec des identifiants uniques et un ordre monotone par tableau.
- Les contrôles ont des libellés, un focus visible et des variantes pour le mouvement réduit. Une liste d’objets donne accès à la sélection sans pointeur.
- Le premier incrément doit être qualifié à 120 éditeurs actifs sur un tableau à partir de 5 000 objets. Le compte rendu précise les navigateurs, le réseau, la durée et les seuils mesurés.

Le plan actif décrit les critères d’acceptation, les cas de refus et les objectifs de charge. La carte de parité fixe la portée des incréments suivants. [Critères](../../docs/plans/current.md) · [Parité](../../docs/project/feature-parity.md)

### Lire les dates d’une grille en chronologie

Ouvrir **Chronologie** dans l’éditeur de la grille d’origine, puis choisir un titre, une date de début et une date de fin facultative. Une date seule correspond à une journée. Les périodes suivent les échelles semaine, mois et trimestre. Les lignes visibles suivent le filtre et le tri du tableau. Les nouvelles dates confirmées mettent à jour les barres et conservent la période choisie par le lecteur. Les dates s’éditent depuis les cellules de la grille et suivent son contrôle de concurrence.

Dans **Modifier les dates**, l’éditeur choisit une ligne filtrée, y compris si elle est hors période ou sans dates. Il applique les valeurs au brouillon commun et enregistre les cellules avec les mêmes gardes que depuis la grille. Une période avec deux dates exige un début antérieur ou égal à la fin. Une date seule correspond à une journée, et deux dates effacées retirent la ligne de la période. Une modification distante demande une actualisation explicite. Lorsque la ligne d’origine n’est plus identifiable, l’éditeur choisit de nouveau la ligne. La fenêtre affichée reste en place pendant la saisie et l’enregistrement.

Dans une copie synchronisée, un membre disposant des droits d’édition sur les deux tableaux peut utiliser ce formulaire si la grille possède des identifiants stables de lignes et de colonnes et un champ Date. Les dates restent dans le brouillon de la copie jusqu’à **Enregistrer les cellules**. La confirmation enregistre les cellules ensemble sur le tableau d’origine. Un changement concurrent exige de reprendre les cellules actuelles avant une nouvelle modification. La copie actualise sa projection en conservant la période.

### Ajuster les dates par les extrémités d’une barre

Dans la chronologie d’une grille d’origine, un éditeur peut glisser l’extrémité visible d’une barre lorsque les deux dates et les deux champs Date sont confirmés. Le geste cible l’identifiant durable de la ligne lorsqu’il existe. Dans une grille plus ancienne, il exige la même révision confirmée de la grille et la même ligne du brouillon jusqu’au relâchement. Chaque geste change une seule borne par jours civils. Une poignée masquée par la période n’est pas manipulable. Le geste reste dans la période affichée. Le formulaire de dates reste accessible au clavier et couvre aussi les dates uniques et les copies liées.

L’aperçu reste local pendant le geste. Au relâchement, les dates valides rejoignent le même brouillon que les cellules. La publication exige **Enregistrer les cellules** et applique le contrôle de concurrence existant. Une borne qui dépasse l’autre, une annulation, un défilement qui déplace la chronologie, la perte de la capture ou un changement de la ligne, des champs, de la fenêtre ou du droit d’édition fait abandonner le geste. Les autres cellules, les lignes liées et la période restent en place. [Ajustement des dates de référence](https://help.miro.com/hc/en-us/articles/20185235301650-Timeline)

### Modifier les dépendances dans la chronologie

L’éditeur d’une grille d’origine sélectionne deux lignes datées de la période et du filtre affichés. Il peut les relier ou retirer leur lien dans le brouillon de la grille, puis enregistrer les cellules. Si une ligne a disparu ou a changé, l’éditeur la sélectionne à nouveau. Le contrôle des cycles porte sur toutes les dépendances de la grille, y compris celles qui passent par des lignes masquées. Les lecteurs voient les liens après l’enregistrement. La période et les dates restent celles de la vue courante.

### Retrouver la présentation d’une vue personnelle de grille

Une vue enregistrée sur cet appareil garde la présentation Grille, Kanban ou Chronologie et les filtres usuels. Le Kanban reprend les champs de regroupement et de titre. La chronologie reprend les champs de titre et de dates, l’absence explicite d’une date de fin, l’échelle et la période choisie. Une vue historique rouvre la grille. Un déplacement ou un renommage de colonne conserve les champs lorsqu’ils gardent leur identité. La suppression d’un champ requis ou un changement de type incompatible empêche d’appliquer la vue et laisse les réglages actuels en place. La vue reste chiffrée dans le stockage du compte. L’expiration de la preuve d’accès efface la présentation appliquée et les filtres projetés sur un tableau protégé.

### Exporter une grille d’origine en Excel

**Exporter en Excel** télécharge une feuille `Grille` dans un classeur `tableau.xlsx`. Comme le CSV, l’export suit l’ordre d’origine des lignes et colonnes et comprend le brouillon de l’éditeur lorsqu’il est présent. Les filtres et réglages d’affichage restent locaux. L’export utilise les droits courants de réplication et s’applique aux grilles d’origine. Les valeurs calculées sont écrites comme valeurs de cellule. Les textes, y compris les chaînes qui commencent par `=`, `+`, `-` ou `@`, sont écrits sans instructions à exécuter. Les décimaux qui dépassent la précision d’Excel et les dates antérieures à 1900 restent lisibles comme texte. Les autres décimaux et dates des colonnes typées deviennent des cellules numériques ou des dates Excel. L’import d’une feuille recadre les bords entièrement vides. [Cellules SpreadsheetML](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/b9d01770-b85b-4fb2-a387-f5811719a1af) · [Précision numérique d’Excel](https://learn.microsoft.com/en-us/troubleshoot/microsoft-365-apps/excel/floating-point-arithmetic-inaccurate-result)
