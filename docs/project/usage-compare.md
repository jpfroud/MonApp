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
