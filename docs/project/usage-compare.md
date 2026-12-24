# Canevif utilisé comme Mural : ce qui se remarque

Relecture à la main, le 23 décembre 2026, dans Chromium à 1440 × 900, avec un passage à 390 × 844. Tableaux locaux, comptes inventés, jusqu’à trois personnes à la fois. Mural n’a pas été ouvert : la référence est son aide publique et les relevés du propriétaire, résumés dans `specs/018-experience-mural/reference-mural.md`. Chaque ligne dit ce qui a été vu à l’écran, jamais ce qu’une fiche annonce.

## Ce qui se voit le plus

| Rang | Geste | Attendu dans Mural | Constaté dans Canevif | Suite |
|---|---|---|---|---|
| 1 | Présenter à plusieurs | La présentation suit le plan | « Présenter » suit le plan ; « Animer › Lancer une présentation commune » l’ignore et part de la première zone. Deux façons, deux ordres | Lot proposé A |
| 2 | Regarder quelqu’un déplacer un objet | Non documenté | L’objet saute à sa place au lâcher ; seul le curseur avance pendant le geste | Lot proposé C |
| 3 | Partager un lien visiteur | Expiration facultative | Le lien expire d’office après un jour. Changer son droit oblige à en créer un autre : l’adresse envoyée meurt et le visiteur présent est sorti, après un avertissement | Lot proposé B |
| 4 | Ajouter sans viser | Non documenté | « Ajouter 5 post-it », le post-it du téléphone et deux liens collés tombent au centre de la vue, sur ce qui s’y trouve | Lot proposé C |
| 5 | Coller un lien vidéo | YouTube et Vimeo se lisent sur place | Carte sans lecteur | Lot 23, après accord |
| 6 | Composer un plan | Ajouter depuis le volet | Volet vide sans bouton : clic droit, « Ajouter à », « Plan de présentation » ; le mot « repère » n’aide pas | Lot proposé A |
| 7 | Animer une présentation commune | Barre courte | Une douzaine de commandes, dont le quiz et le passage de main | Lot proposé A |
| 8 | Annuler dans « Tout révéler ? » ou « Terminer le vote ? » | Non documenté | Le bouton s’appelle « Continuer », ce qui se lit comme un accord | Lot 30 |
| 9 | Ouvrir Animer | Six entrées | Dix entrées | Animation |
| 10 | Clic droit sur un objet verrouillé | « Tout déverrouiller », supprimer, ranger dans une zone | Ni « Tout déverrouiller » ni « Supprimer » | Lot 40 |
| 11 | Créer son espace puis un tableau | Le tableau va dans l’espace | La colonne montre « Tous les espaces » et le tableau va dans « Tableaux personnels » | Lot 50 |
| 12 | Suivre le guide | Les étapes avancent | Il reste sur l’étape 1 cochée tant que l’on ne clique pas « Suivant » | Guide |

Panneaux, tailles du texte, émojis et « Changer de type » : lot 51. Modèles : lot 52. Tableau dynamique : lot 53. Menu et réglages du tableau : lot 49. Compte et espaces : lot 50.

## Corrigé pendant la relecture

- Dézoomer : textes écrits jusqu’à 15 %, puis un trait par ligne, plancher vers 6 %, crans de 83 %.
- Zones : une zone en grille prend les post-it qu’elle recouvre, posée, déplacée ou agrandie ; teinte et emplacement pendant le geste ; tailles et écartement relevés.
- Le guide de démarrage ne s’ouvre plus de lui-même pendant un minuteur.
- Un visiteur lisait « Dessiner (P) », un membre « Dessiner (D) » : D partout.

## Plus discret

- Un visiteur en lecture seule et l’animateur ne se voient pas : la présence est réservée au lien « Peut modifier » (choix du lot 11).
- Le PDF exporté est net, mais son texte ne se cherche ni ne se copie.
- Un post-it déplacé reste sous ceux qu’il recouvre.
- La fin d’un vote arrive chez l’autre personne après plus d’une seconde.
- Les barres de vote et de mode privé tiennent sur deux lignes ; l’avertissement « À un ou deux votants… » revient partout.
- Un commentaire envoyé par Entrée ferme sa carte : la frappe suivante part aux outils.
- Une zone libre a un contour gris pâle, une zone en grille un contour sarcelle.
- La barre d’un post-it rangé dans un tableau cache la rangée du dessus.
- « Disposition en grille » laisse dehors, et réduit la zone à 80 px, si les post-it posés dessus ne lui sont pas rattachés. Vu seulement sur des objets créés par l’API : dessiner, déplacer, coller et ajouter les rattachent.
- À l’arrivée, « Rejoindre avec un lien » et « Plus tard » se voient plus que le bouton principal.

## Écarts de poids 1

**Comblés, vus à l’écran** : 1 à 13, 16, 17, 19 à 43. Réserves : le 39 pour la présentation commune (rang 1 ci-dessus), le 41 pour la lecture seule.

**En partie** : 15 (vidéo sans lecteur), 18 (l’invitation donne un lien à envoyer soi-même, aucun courriel ne part).

**Pas jugés** : 14, émojis, en cours au lot 51 ; 44, adresse vérifiée et compte Google, hors du produit.

## Écarts de poids 2, par sondage

Onze gestes essayés sur 127 lignes. **Comblés** : Alt+glisser dans une zone, zoom autour de la sélection, « Télécharger » au clic droit, réaction au survol, gomme par petites touches, plusieurs traits en un seul dessin, demande en toutes lettres dans Actions, collage de texte mis en forme avec choix de la forme, écran de demande d’accès (demande non envoyée), objet déposé dans une cellule. **Reste** : le menu d’un objet verrouillé (rang 10).

## Quatre parcours sans aide

1. **Première arrivée** : du compte au premier post-it sans hésiter ; le nom de l’espace et l’endroit du tableau surprennent (rang 11).
2. **Idéation à deux** : fluide ; l’objet qui saute au lâcher est la seule vraie différence sentie (rang 2).
3. **Animation** : mode privé et minuteur clairs ; le plan, puis les deux présentations, font hésiter (rangs 1, 6, 7).
4. **Visiteur, puis export** : lien en deux gestes, entrée sans compte, post-it reçu aussitôt. PNG et PDF fidèles au tableau. Le changement de droit coupe la visite (rang 3).

## Lots proposés, non commencés

- **A. Une seule présentation.** La présentation commune suit le plan quand il existe ; bouton d’ajout dans le volet vide ; barre réduite à l’essentiel, le reste dans un menu ; « étape » au lieu de « repère ».
- **B. Lien visiteur durable.** Expiration au choix, avec « jamais » ; droit modifiable sans changer d’adresse ni sortir les visiteurs quand il s’élargit. Touche aux accès : revue de sécurité, et accord du propriétaire sur « jamais ».
- **C. Le direct et la place libre.** Voir l’objet bouger pendant le geste d’une autre personne ; poser ce qui n’est pas visé à côté du contenu, jamais dessus.

## Pas vu

Vrai téléphone et tablette, appel audio et vidéo, courriel, lecteur d’écran, réseau lent, et 116 lignes de poids 2. Les écrans de cette relecture ont été regardés sous Chromium ; Firefox et WebKit seulement pour les corrections.

## Seconde partie : après les lots 13 à 55

Même jour, même méthode, sur le tableau tel qu’il est après ces lots : deux personnes, puis un visiteur, à 1440 et à 390 px, sous Chromium. Mural n’a pas été ouvert. « Vu » : regardé à l’écran pendant cette relecture. « Lu » : trouvé dans le code et ses essais, sans l’avoir regardé.

### Ce qui trahit encore la différence, dans l’ordre

1. **Le texte d’un visiteur n’apparaît qu’à la fin de sa saisie.** Les autres voient une note vide pendant qu’il écrit. Un membre, lui, se voit écrire en direct (limite du lot 42).
2. **Recharger la page pendant une saisie perd ce qui n’est pas validé.** Vu : quatre secondes après la frappe, la note revient à son ancien texte (ligne 173).
3. **Trois modèles seulement.** La fenêtre est bonne, mais elle paraît vide.
4. **Carte mentale.** Le clic pose le nœud au centre au lieu de le mettre sous le pointeur ; pas de texte d’attente sélectionné ; une seule couleur de branche, pas de flèche au bout. Le style des branches existe, éteint par défaut.
5. **Clic droit dans une cellule de tableau.** Vingt-six entrées sur toute la hauteur de l’écran ; dans Mural, une poignée. « Coller » n’y est pas.
6. **Saisie dans un tableau dynamique.** Pas de petite barre gras, italique, code, lien au-dessus de la cellule.
7. **Accueil.** Pas de dossiers dans un salon, pas de suppression définitive ; un éditeur ne peut ni dupliquer le tableau d’une autre personne ni voir les versions. Attend l’accord du propriétaire.
8. **Vidéos, Figma, GIF, photos.** Un lien donne une carte sans lecteur. Écarté pour l’instant par le propriétaire, comme les services à relier.
9. **Vote.** Sa barre tient sur deux lignes et répète « À un ou deux votants… » ; il arrive chez l’autre personne après plus d’une seconde.
10. **Réglages avancés du partage.** Une longue page au lieu de trois onglets.

Vus par la session de la quatrième préversion, non rejoués ici : un post-it ancien glissé sur un tableau passe derrière lui (correction en cours là-bas) ; Entrée dans une cellule dynamique ajoute une ligne de texte ; menu des espaces, « Personnel » affiché alors que « Tous les espaces » est coché ; un tableau s’appelle « Grille » dans le journal ; la couleur d’un visiteur change entre l’accueil et le tableau ; à 390 px, la case à cocher de Personnes touche l’avatar.

### Corrigé pendant cette partie

- Un modèle ou un contenu de la bibliothèque plus grand que la vue se montre en entier. Avant, « Bilan d’équipe » débordait sur un tableau neuf ; au téléphone, on n’en voyait qu’un morceau.
- Les titres des zones des trois modèles sont dans la zone, en taille 28.
- La fenêtre « Ajouter à la bibliothèque » montre l’aperçu de ce que l’on garde.
- Un contenu plus grand qu’une zone se pose à côté d’elle au lieu de la cacher.
- Tableau dynamique : icônes de l’en-tête à la hauteur du titre.
- À l’arrivée, « Rejoindre avec un lien » et « Plus tard » ne passent plus avant le bouton principal.

### Les huit parcours

| Parcours | À l’écran |
|---|---|
| Premier usage | Du compte au premier post-it sans hésiter, aux deux tailles |
| Atelier d’idées | Fluide à deux ; seul le visiteur écrit sans être vu (rang 1) |
| Organiser | Ranger, regrouper, aligner, thèmes de couleurs : tenu |
| Présenter | Une seule façon, barre courte. Il faut penser à « Faire suivre » |
| Partager | Fenêtre courte claire, réglages avancés longs (rang 10) |
| Tableau dynamique | Départ, en-têtes et vues tenus ; menu trop long (rangs 5 et 6) |
| Modèles | Pose corrigée ; choix trop mince (rang 3) |
| Bibliothèque | Tenu, aperçu compris |

### Écarts de poids 2

Le relevé en compte 117 (lignes 141 à 418) ; les 127 de la première partie comprenaient des lignes de résumé.

- **Comblés, vus (43)** : 141 à 144, 161, 163 à 167, 172, 200, 204 à 208, 254, 256, 258 et 259, 262 à 266, 282, 285, 287, 311 à 313, 317 à 319, 365, 371, 394, 396, 414 à 416, 418.
- **Comblés, lus seulement (45)** : 170, 197, 201, 203, 233 à 239, 255, 257, 260 et 261, 283 et 284, 304 à 308, 310, 314 à 316, 320 à 323, 348 à 351, 355 et 356, 358, 364, 369 et 370, 395, 397 et 398, 413, 417. La 239 n’a qu’une preuve mince.
- **En partie (21)**, dont vus : 162, 168, 171, 199, 202.
- **Absents (8)** : 173, vu ; 198, 211, 360 et 361, 363, 367 et 368, lus.

| En partie | Ce qui manque |
|---|---|
| 145 | Vidéo d’aide et assistance ; documentation pour un visiteur |
| 162 | Six réactions fixes, sans ✅ |
| 168 | L’animateur déplace et supprime sans déverrouiller depuis le lot 62, zones et groupes compris ; une grille verrouillée ne se supprime toujours pas ; ajout au plan un par un |
| 169 | Deux niveaux pour tous les types depuis le lot 62, sauf ce qui est déjà dans une zone ou un groupe |
| 171 | Aucune poignée commune si la sélection contient une zone ou un objet verrouillé |
| 199 | Zones, tableaux, documents, cartes de tâche et nœuds ne tournent pas |
| 202 | Le SVG devient une image de 1 400 px, floue de très près |
| 209, 210 | Pages extraites des PDF seulement ; image d’un autre onglet selon ce que le navigateur transmet |
| 286 | Style des branches éteint par défaut, sans flèche au bout |
| 309 | Images et tableaux sont privés aussi ; les autres membres voient un contour neutre, pas les visiteurs. Cartes, zones, documents et fichiers attendent la fin |
| 352, 353 | Aucun courriel ; refus d’accès et ajout à un tableau non annoncés |
| 354 | « Toute personne ayant un compte » éteint par défaut |
| 357 | Un an au plus ; retirer la phrase secrète demande un nouveau lien |
| 359 | PNG de 8 192 points au plus, contre 14 000 |
| 362, 366 | Réglages de salon incomplets ; pas de salon favori |
| 372, 373, 399 | Journal limité aux objets ; pas de lien « mot de passe oublié » ; pas de nom propre au tableau |

Absents : contenu web vivant (198), GIF et photos (211), dupliquer le tableau d’une autre personne (360), dossiers (361), inviter dans un salon par adresse, lien ou fichier (363), suppression définitive (367), versions pour les éditeurs (368).

### Les trois vidéos, point par point

**Première vidéo (section 15).** Tenu : menu du titre, réglages, frise des versions, Actions, Animer, compte et espaces. Lu seulement : neige, son du minuteur à écouter, avatars des visiteurs, « sélection seulement », zone posée de très loin, mise en forme des consignes. En partie : partage (rang 10) ; compte, sans intégrations ni applications.

**Deuxième vidéo (section 16)**

| Point | État |
|---|---|
| Modèles | En partie : fenêtre, recherche, favoris et rayons ; trois modèles |
| Post-it, Texte | Tenu |
| Formes | Tenu ; symboles d’infrastructure neutres, sans les familles Amazon, Azure et Google |
| Icônes | Tenu |
| Images | En partie : émojis complets, ni GIF ni photos |
| Carte mentale | En partie (rang 4) |
| Tableaux et zones, zone et grille | Tenu ; le resserrement de la grille est lu |
| Changer de type, taille affichée, plusieurs objets | Tenu |
| Commentaire | Pastille vue ; menu résolu, non lu, lien et Maj+C lus |
| Cadrer le contenu | Tenu : le mot n’apparaît que si rien n’est à l’écran |
| IA | Sur la sélection : résumer, regrouper, corriger, réécrire, raccourcir, traduire, titrer. Sur le tableau : créer, compte rendu, questions. Avec un LLM interne branché par l’exploitation ([lot 68](../../specs/018-experience-mural/lots/68-ia.md)) |

**Troisième vidéo (section 17)**

| Point | État |
|---|---|
| Tableau dynamique, départ | Tenu |
| Tableau dynamique, usage | En partie : menu trop long, pas de barre de mise en forme (rangs 5 et 6) |
| Post-it déposés | Lu |
| Tableau simple, dessin, bibliothèque | Tenu |
| Importer | En partie : fichiers seulement, services écartés |
| Son avatar, réactions | Tenu |
| Mode concentration, clic droit sur le fond | Tenu, revu à l’écran |

### Pas vu

Vrai téléphone et tablette, lecteur d’écran, réseau lent, courriel, compte d’une autre organisation. Une zone d’un tableau ancien garde son petit titre au-dessus du cadre.
