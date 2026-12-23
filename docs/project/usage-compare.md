# Canevif utilisé comme Mural : ce qui se remarque

Relecture à la main, dans Chromium à 1440 × 900, sur un tableau local, deux comptes ouverts en même temps. Mural n’a pas été ouvert : la référence est son aide publique, résumée dans `specs/018-experience-mural/reference-mural.md`. Chaque ligne dit ce qui a été vu à l’écran, jamais ce qu’une fiche annonce. **Relecture en cours** : la liste de ce qui reste à voir est en bas.

## Ce qui se voit le plus

| Rang | Geste | Attendu dans Mural | Constaté dans Canevif | Zone |
|---|---|---|---|---|
| 1 | Dézoomer | Texte écrit jusqu’à 15 %, puis un trait par ligne, plancher vers 6 % ; un cran garde 83 % du zoom (mesuré) | Textes disparus dès 29 %, plancher à 12 %, un cran gardait 78 %. **Corrigé** | `src/Canvas.tsx`, `src/distant-text.ts` |
| 2 | Regarder quelqu’un déplacer un objet | Non documenté | L’objet saute à sa place au lâcher ; seul le curseur avance pendant le geste | Direct |
| 3 | Cliquer une cellule puis écrire | « Just click or double-click on a cell and start typing! » (*Add content to your table*) ; le premier clic choisit tout le tableau (note du 9 décembre 2025) | La frappe part aux raccourcis : « t » crée un texte par-dessus, « note » ouvre le dessin | Lots 38 et 39 |
| 4 | Coller un lien | Carte du lien | Carte présente, mais une vidéo YouTube n’a pas de lecteur ; deux collages se posent l’un sur l’autre au centre de la vue | Liens |
| 5 | Annuler dans « Tout révéler ? » ou « Terminer le vote ? » | Non documenté | Le bouton s’appelle « Continuer », ce qui se lit comme un accord | Vote ; lot 30 |
| 6 | Composer un plan | Ajouter depuis le volet | Volet vide sans bouton : il faut le clic droit, « Ajouter à », « Plan de présentation » ; le mot « repère » n’aide pas | Présentation |
| 7 | Ouvrir Partager | Ordre non documenté | « Accès général » passe avant l’invitation et voisine avec « Toute autre personne avec le lien », de sens proche | Lot 18 |
| 8 | Ouvrir Animer | Six entrées | Dix entrées | Animation |
| 9 | Créer son espace puis un tableau | Le tableau va dans l’espace | La colonne montre « Tous les espaces » et le tableau va dans « Tableaux personnels » | Accueil |
| 10 | Suivre le guide | Les étapes avancent | Il reste sur l’étape 1 cochée tant que l’on ne clique pas « Suivant » | Guide |

## Plus discret

- Un post-it déplacé reste sous ceux qu’il recouvre.
- La fin d’un vote arrive chez l’autre personne après plus d’une seconde.
- Les barres de vote et de mode privé tiennent sur deux lignes ; l’avertissement « À un ou deux votants… » revient partout.
- Un commentaire envoyé par Entrée ferme sa carte : la frappe suivante part aux outils.
- Une zone libre a un contour gris pâle, une zone en grille un contour sarcelle. Un post-it jaune vire au gris en entrant dans une zone.
- À l’arrivée, « Rejoindre avec un lien » et « Plus tard » se voient plus que le bouton principal.
- « Emojis » n’a pas d’accent ; les icônes s’annoncent « pictogrammes » et proposent un recadrage.

## Écarts de poids 1

Comblés, vus à l’écran : 1 à 11, 13, 16, 17, 19 à 24, 26 à 34, 37, 38. Le rang 1 garde la réserve du tableau, ligne 3 ci-dessus.

En partie : 15 (lien vidéo sans lecteur), 18 (l’invitation donne un lien à envoyer soi-même, aucun courriel ne part).

Pas encore vus : 12, 14, 25, 35, 36, 39 à 44. Restent aussi à jouer la présentation, la relecture par un visiteur, l’export, et les écarts de poids 2.
