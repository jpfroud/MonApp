# Lot 70 · Retours sur la septième préversion

**But.** Corriger ce que le propriétaire relève en essayant la préversion `c2e490e9`. Tâche T85. D’autres retours s’ajoutent ici à mesure qu’ils arrivent.

## Retour 1 · Ctrl+D pose la copie par-dessus l’original

Ses mots : « Voici la vidéo quand je fais CTRL-D pour dupliquer un ticket ou un objet dans Mural. Ça le met à côté, alors que sur Canvif, ça le superpose par-dessus, c’est moins bien fait. il faut faire pareil ».

**Dans Mural**, d’après sa vidéo : la copie se place à droite, à la même hauteur, à environ 24 unités. Elle devient la sélection ; le Ctrl+D suivant part d’elle et la rangée reste régulière. La vue ne bouge pas.

**Reproduit.** Toute copie se posait 28 unités plus bas et plus à droite, donc sur l’original. Seuls les tableaux allaient déjà à droite, à 28. Le nouvel essai, joué sur le code d’avant, échoue 22 fois sur 23 ; le 23e porte sur le collage, qui allait bien.

**Corrigé.** La copie se pose à droite de la boîte englobante de toute la sélection, à la même hauteur, à 24. Une seule règle, `server/copy-place.mjs`, sert à la page et au serveur.

| Chemin | Essai |
|---|---|
| Post-it, texte, forme, image, dessin, groupe, sélection multiple, post-it reliés, zone et contenu, carte mentale | deux copies de suite, puis deux annulations |
| Tableau seul (copie faite par le serveur) ou avec d’autres objets | idem |
| Connecteur ou trait seul | à droite, détaché |
| Zone en grille entière | à droite ; ses post-it s’y rangent comme avant |
| Objet tourné | compte pour la place qu’il prend à l’écran |
| Atelier, outil Formes retiré (copie faite par le serveur) | forme seule, groupe, sélection mêlée |
| Menu « Dupliquer », « Dupliquer la zone sans son contenu » | même place |
| Visiteur, à 1440 px et au téléphone | même place, une annulation |
| Téléphone, membre | deux copies restent à l’écran |

Le planificateur est une zone et suit la même règle ; aucun essai de placement ne lui est propre.

## Décisions prises en autonomie

L’aide publique de Mural dit seulement que la copie se pose « right to the side » ([leçon](https://learning.mural.co/lessons/duplicating-and-arranging-objects-in-a-mural), lue le 24 décembre 2026) et que les zones en grille s’adaptent à leurs post-it. Elle ne dit rien des cas suivants ; seul un essai dans Mural les trancherait.

- **Place de droite occupée** : la copie s’y pose quand même, sans pousser personne. Refaire Ctrl+D sur le même original pose donc la seconde copie exactement sur la première. Autre option : chercher la place libre suivante.
- **Dans une zone libre** : à droite si la copie y tient ; sinon dessous, dans la zone ; sinon elle sort par la droite et n’en fait plus partie. La zone ne grandit pas : elle ne le fait pour aucun autre objet (lot 67).
- **Dans une grille** : le rangement actuel reste. Quand rien ne range la copie (visiteur, grille verrouillée, serveur plus ancien), elle se pose à côté de la grille : une case plus loin, elle cacherait exactement le post-it voisin.
- **Canevas borné, ou zone d’un sous-groupe** : à droite, sinon dessous, sinon décalée de 24 vers l’intérieur, ce qui ne retombe pas sur la copie précédente.
- **Copie hors de la vue** : rien ne bouge tant qu’on en voit la moitié, ou 96 pixels. Sinon la vue glisse du strict nécessaire, à la même échelle.
- **Visiteur qui double une zone vide** : elle ne prend pas ce qui se trouve à droite, comme pour un membre.

Retour en arrière : `copyGap` et `copyShift` dans `server/copy-place.mjs`.

## Coller et Alt+glisser

Inchangés. Constaté : trois Ctrl+V de suite se rangent côte à côte, sans recouvrement ; un essai permanent le garde. En revanche, « Coller ici » choisi deux fois au même point pose la seconde copie exactement sur la première, qui ne se voit plus : le point visé est respecté tel quel. Non changé, la consigne étant de garder le collage actuel ; à trancher.

## Limites connues

- Un lot de plusieurs copies enrichies fait glisser la vue avant la confirmation du serveur, comme un collage. Si le serveur refuse, la vue reste où elle est.
- Zones imbriquées, outil Formes retiré : une copie qui sort de la zone intérieure n’est rattachée à aucune zone par le serveur ; la page, elle, la rattache à la zone extérieure.
- Tour privé et présentation : la copie n’y porte pas sa zone. À partir de la deuxième, la règle des zones ne joue plus.

## Résultat

Joué sur le code fusionné avec les lots 44, 71 et 72, le 24 décembre 2026.

- **Page et serveur** : suite produit complète en deux passes, la première ayant été coupée par son délai. Deux échecs dans cette première passe, machine chargée (`one-person-load`, `rolling-handover`) ; les deux fichiers passent rejoués seuls.
- **Chromium** : 64 fichiers, 588 essais passés, 1 ignoré, 2 échoués, corrigés depuis et rejoués. Ils rouvraient le même tableau en attendant la vue de départ, alors que le lot 72 rouvre là où on l’a quitté ; ils s’ouvrent maintenant comme une première visite.
- **Firefox et WebKit** : 6 fichiers chacun, dont `duplicate-beside` ; 92 passés sous Firefox, 91 sous WebKit. Un échec WebKit, `last-view` (retour d’un visiteur, lot 72), non reproduit en 3 reprises.
- **Écrans regardés**, 1440 et 390 px : rangée régulière, barre sur la dernière copie, copie visible au téléphone.
- **Relecture indépendante** : aucun défaut bloquant ; les quatre points importants sont corrigés, sauf la zone en tour privé notée plus haut.

**Essais changés parce que le comportement voulu change** (ils fixaient le décalage de 28) : `board`, `grid-history-together`, `grid-note-copies`, `table-cell-formats`, `table-copies`, `table-independent-duplicate`, `visitor-tools`, `workshop-tools` au navigateur ; `grid-area-clipboard`, `table-independent-duplicate`, `table-style`, `workshop-tools`, `mermaid-state` côté produit. Une partie de `workshop-tools` se joue à 1920 px, pour que le panneau des propriétés ne cache pas les copies.

Essais permanents ajoutés : `tests/browser/duplicate-beside.spec.mjs` et `tests/product/copy-place.test.mjs`.

## Retour 4 · Un clic sur un point de connexion crée la suite

Ses mots : « Dans Mural, un simple clic sur la partie connecteur crée directement le même type de ticket à côté. Il faut le même comportement, il ne faut pas poser la question. C’est uniquement si on drag and drop qu’on ouvre le choix. »

**Avant.** Le clic ouvrait un menu, et ne faisait rien si la place était prise. Un visiteur n’avait ni l’un ni l’autre.

**Maintenant**, comme dans sa vidéo :

| Geste | Effet |
|---|---|
| Survoler un point | aperçu pâle : la flèche et le même objet à son bout |
| Cliquer ou toucher | même objet, vide, même taille et même aspect, aligné, à 135 unités, relié ; il devient la sélection, prêt pour le clic suivant ou pour la frappe |
| Tirer dans le vide | panneau en trois colonnes : « Même objet », trois post-it, puis les formes, nom au survol ; le choix se pose au bout de la flèche et s’écrit aussitôt |
| Tirer sur un objet | les relie, comme avant |

Cela vaut pour les quatre côtés, pour tout objet qui a des points, pour un membre et pour un visiteur. Une annulation retire l’objet et sa flèche ; les rétablir garde la flèche attachée. Un nœud de carte mentale garde ses propres boutons.

**Décisions prises en autonomie** (l’aide publique de Mural n’en dit rien)

- **Contenu** : l’objet neuf est vide, sans étiquette ni lien. Une image, une vidéo ou un graphique garde le sien, sinon il ne montrerait rien ; un tableau garde ses lignes et ses colonnes, vides.
- **Place prise** : l’objet s’y pose quand même et ne pousse personne, comme pour Ctrl+D.
- **Bord d’un tableau fermé ou d’un sous-groupe** : il se rapproche, jusqu’à 24 unités. En deçà, un message le dit et rien n’est créé.
- **Post-it d’une grille** : la suite se pose hors de la grille.
- **Clic ou glisser** : 6 pixels d’écart à la souris, 12 au doigt.
- **Panneau** : « Garder libre » et la croix restent. Départ verrouillé ou en copie liée : pas de panneau, la flèche reste libre, comme avant.
- **Touche C tenue** : l’objet choisi ne s’ouvre pas à la saisie, la touche répétée s’y écrirait.

**Défaut trouvé en chemin, corrigé aussi pour Ctrl+D** : sur une machine chargée, la première lettre tapée sur un objet tout juste créé se perdait, car l’objet attendait l’image suivante pour être affiché.

**Limite.** Au clavier seul, il n’y a pas d’équivalent du clic sur un point.

**Essais changés parce que le comportement voulu change** : dans `connector-drop`, les deux essais du clic (menu à un pas, rien si la place est prise) et les libellés du premier choix, désormais « Même objet ».

Essais permanents ajoutés : `tests/browser/point-links.spec.mjs` et `tests/product/linked-object.test.mjs`.

**Joué le 24 décembre 2026.** `point-links` passe sur les trois moteurs (19 essais sous Chromium, 18 sous Firefox et WebKit : le défilement tactile n’est simulé que dans Chromium). `connector-drop`, `connector-while-writing` et `duplicate-beside` passent aussi sur les trois. 40 fichiers voisins sous Chromium, ces trois-là compris : 432 passés. 44 fichiers du côté produit : 267 passés, 7 ignorés. Écrans regardés à 1440 et 390 px. Relecture indépendante : aucun défaut bloquant, les cinq points relevés sont corrigés.

## Retour 5 · Les réactions disparaissent trop tôt au dézoom

Ses mots : « Les réactions sur les objets disparaissent trop tôt quand on dézoome, contrairement à Mural. »

**Cause.** Sous 55 %, ou sous 56 pixels de large, le tableau cessait de lire et de dessiner les réactions.

**Maintenant.** La pastille suit l’échelle du tableau et reste jusqu’à 30 %, y compris sur un grand tableau. Elle est blanche, bordée de bleu quand on a réagi, à cheval sur le bas du post-it à gauche. Survoler le post-it montre « Ajouter une réaction » à droite des pastilles, ou à leur place ; survoler une pastille nomme les personnes, à toute échelle où elle se voit.

**Décisions prises en autonomie**

- **Seuil** : 30 % d’échelle. Dans sa vidéo, la pastille est là à 31 % et absente à 26 %. S’y ajoute un post-it d’au moins 24 pixels de large.
- **Une pastille par réaction**, comme avant. Celles qui ne tiennent pas passent à la ligne ; avant, elles disparaissaient.
- **Étiquettes** : la pastille mord de 7 unités sur le post-it, les étiquettes s’arrêtent à 8.
- **Palette** : elle s’ouvre sous le bouton, pour ne pas cacher la note.
- **Visiteurs, présentation, réflexion privée, copies liées** : rien ne change, les réactions n’y sont pas montrées.

**Serveur** (`server/sticky-reactions.mjs`, `live.mjs`, `store.mjs`, sans changement de schéma). Une vue suit jusqu’à 480 post-it au lieu de 120, et dit à chacun ses propres réactions. Un serveur ou une page plus anciens gardent la limite de 120.

**Défaut trouvé et corrigé** : à chaque lecture, SQLite parcourait tout le tableau. Mesuré sur 2 000 post-it et 120 personnes qui regardent la même vue pendant une rafale de réactions ; ces personnes sont simulées dans le même processus que le serveur, ce qui le charge davantage :

| | Post-it suivis | Relecture, médiane | Temps occupé |
|---|---|---|---|
| Avant | 120 | 542 ms | 100 % |
| Après | 120 | 110 ms | 79 % |
| Après, relectures espacées | 480 | 35 ms | 44 % |

Au-delà de 120 post-it, une page relit au plus une fois par seconde pendant une rafale ; la première réaction arrive aussitôt.

**Limites.** Au-delà de 480 post-it à l’écran, les suivants n’ont pas de pastille. Vue de loin sur un grand tableau, une pastille à moitié recouverte se peint entière.

**Autres repères au dézoom.** Une première version de cette fiche disait que le nom des étiquettes et les titres de zone s’effaçaient plus tôt que le texte des post-it. C’était faux : ils suivent déjà sa règle, et s’écrivent encore à 22 %. Seuls leur survol et leur clic s’arrêtent plus tôt. Le nom du dernier éditeur s’efface sous 64 % ; la session parente a tranché : il reste ainsi. Essai permanent ajouté : `tests/browser/distant-labels.spec.mjs`.

**Essais changés parce que le comportement voulu change** : `note-reaction-hover` (nom et place du bouton, palette dessous) et la limite de 120 dans `tests/product/sticky-reactions.test.mjs`. Essai permanent ajouté : `tests/browser/reaction-pills.spec.mjs`.

**Joué le 24 décembre 2026.** `reaction-pills`, `note-reaction-hover` et `sticky-reactions` passent sur les trois moteurs, 21 essais chacun. Côté produit, `sticky-*` : 145 passés, 10 ignorés ; trois de ces fichiers joués aussi sur PostgreSQL, sans échec, avant le relèvement de la taille maximale du message. Écrans regardés de 31 à 100 %. Relecture indépendante : aucun défaut bloquant ; ses cinq points importants et le redessin partiel sont corrigés.

## Retour 3 · Le cadenas toujours visible

Ses mots : « Voici le comportement d'un mural quand on verrouille des tickets ou des objets. Il faut faire pareil. Actuellement, sur l'application, l'icône de verrouillage est toujours visible et peut gêner. »

| Mural, d’après sa vidéo | Canevif avant | Maintenant |
|---|---|---|
| Au repos, rien | cadenas gris sur chaque objet, voulu par le lot 40 | rien, pour les membres comme pour les visiteurs |
| Choisi : filet et cadenas blanc sur un carré noir arrondi, à cheval sur le coin | cadenas rond, décalé du coin | carré arrondi, sur le coin ; au bout du trait pour une ligne |
| Le cadre de sélection prend les objets verrouillés, cadenas visibles pendant le tracé | le cadre les laissait | il les prend s’il ne touche aucun objet libre ; filets et cadenas paraissent au fur et à mesure |
| Barre réduite au cadenas et à l’IA | cadenas et réactions, ou rangement | cadenas, choix du niveau et IA |
| Le cadenas de la barre libère tout | pareil | inchangé |
| Espacement : trait court et pointillé d’un objet à l’autre | long trait plein | pareil que Mural |

**Ce qui ne change pas.** Les deux niveaux de verrou et les droits. Tirer un objet verrouillé dit « Cet objet est verrouillé. » et propose de le déverrouiller. Le lecteur d’écran entend « Actions de la note verrouillée » et « Déverrouiller… ». `Ctrl+A` laisse toujours les objets verrouillés, `Ctrl+Maj+A` les prend.

**Décisions prises en autonomie**

- **Cadre mêlé** : si le cadre touche des objets libres, il laisse les verrouillés ; `Ctrl+Maj`+glisser prend tout, comme avant. Sinon, entourer des post-it posés sur un décor verrouillé prendrait le décor, et la sélection perdrait rangement, poignées et étiquettes. La vidéo ne montre qu’un cadre sur des objets tous verrouillés. À confirmer par le propriétaire.
- **Vidéo ou document verrouillé** : la barre garde aussi l’ouverture du fichier.
- **Les réactions d’un post-it verrouillé** passent de la barre au clic droit, rubrique Informations. Elles restent au survol.
- **Un visiteur** ne prend au cadre que ce qu’il peut modifier, comme avant : pour lui, tout le reste compte comme verrouillé, et la barre disparaîtrait.
- **De loin**, le cadenas d’un objet choisi rapetisse pour le laisser voir.

**À reprendre par qui tient le guide de préversion**, hors de ce lot : ses lignes 72 et 498 annoncent encore un cadenas visible au repos.

**Essais changés parce que le comportement voulu change** : `locked-objects` (le cadenas gris au repos devient l’absence de cadenas), `canvas-selection-spacing` (aspect du repère).

## Défaut · Maj+clic sur un tableau gardait le tableau seul

**Cause.** Au survol, des traits à tirer se posent sur le bord d’un tableau de cellules. Un clic sur eux choisissait le tableau seul, sans regarder `Maj` ni `Ctrl`. `area-in-place:44` clique sur ce bord : selon la vitesse, l’appui tombait sur le tableau ou sur le trait. Le défaut touchait tous les navigateurs.

**Correction** (`src/table-cells/TableTools.tsx`) : `Maj` ou `Ctrl`+clic y ajoute ou retire le tableau. Un essai permanent d’`area-in-place` attend que le trait soit sous la souris avant de cliquer.

**Joué le 24 décembre 2026 pour ces deux points.** Sur les trois moteurs : `locked-objects`, `canvas-select-locks`, `canvas-selection-spacing`, `area-in-place`, `table-cells`, `shortcuts-panel` et `distant-labels`. Sous Chromium, 97 suites voisines : 876 essais passés, 2 échecs. L’un fixait l’ancien aspect des repères d’espacement ; l’autre a disparu avec la règle du cadre mêlé. Les deux suites repassent ; les autres n’ont pas toutes été rejouées après cette règle. Relecture indépendante : aucun défaut bloquant ; ses deux points importants ont donné la règle du cadre mêlé.
