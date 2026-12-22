# Tâches · 018 Expérience du tableau au plus près de Mural

## Lots

Un lot est développé par une sous-session ([méthode](../../docs/engineering/cloud-sessions.md)). Une tâche n’est cochée qu’après son contrôle dans un navigateur : le code de T01 à T13 est écrit, ses parcours restent à rejouer (lot 02).

| Lot | Tâches | Après | Effort | État |
|---|---|---|---|---|
| [01 Zones](lots/01-zones.md) | T25 | | – | livré, écarts dans la fiche |
| [02 Parcours navigateur](lots/02-parcours-navigateur.md) | T27, T01 à T13 | | `high` | en cours |
| [03 Objets](lots/03-objets.md) | T26 | 01 | – | livré, écarts dans la fiche |
| [04 Préversion](lots/04-preversion.md) | T24 | 01, 02, 03 | `high` | en cours |
| [05 Animation](lots/05-animation.md) | T14 | 01 | – | livré, écarts dans la fiche |
| [06 Vote](lots/06-vote.md) | T15 | 05 | – | livré, écarts dans la fiche |
| [07 Mode privé](lots/07-mode-prive.md) | T16 | 06 | – | livré, écarts dans la fiche |
| [08 Personnes, commentaires, recherche](lots/08-personnes-commentaires-recherche.md) | T17, T18 | 03 | `medium` | en cours |
| [09 Plan, partage, versions](lots/09-plan-partage.md) | T18, T19 | 08 | `high` | en cours |
| [10 Accueil](lots/10-accueil.md) | T20 | | – | livré |
| [11 Visiteur](lots/11-visiteur.md) | T21 | 01, 03 | `high` | en cours |
| [13 Couleur des étiquettes](lots/13-couleur-etiquettes.md) | T28 | 04 | `medium` | en cours, accord du propriétaire pour un champ nouveau |
| [14 Droits et animation](lots/14-droits-animation.md) | T29 | 04, 06, 07 | `max` | en cours, accord du propriétaire pour des droits et champs nouveaux |
| [15 Administration](lots/15-administration.md) | T30 | 04 | `high` | en cours |
| [16 Collage et taille automatique](lots/16-collage.md) | T31 | 04, en premier | `high` | en cours |
| 17 Audit des écarts avec Mural | T32 | | `max` | en cours, écrit les fiches 19 et suivantes |
| 18 Administration avancée | T33 | 15 | `max` | fiche écrite par le lot 15 |
| [12 Clôture](lots/12-cloture.md) | T22 à T24 | tous | `max` | à faire, puis arrêt pour la recette du propriétaire |

## Tranche 1 · Coquille et gestes

- [ ] T01 Barre du titre : accueil, renommage sur place, menu du tableau, classification, annuler, rétablir, Actions
- [ ] T02 Barre d’actions : Animer, Plan, Présenter, Commentaires, Personnes, Partager, Aide, compte
- [ ] T03 Barre d’outils en deux blocs, « Plus d’outils », repli compact en bas
- [ ] T04 Panneaux d’outils : notes, texte, formes et connecteurs, icônes, images, carte mentale, tableaux et zones, bibliothèque, importer
- [ ] T05 Présence en bas au centre, navigation en bas à droite, mode concentration
- [ ] T06 Volets flottants, sans onglets ni ouverture automatique
- [ ] T07 Post-it carré jaune, `Échap` conserve le texte, `Tab` enchaîne
- [ ] T08 Navigation : cadre de sélection, déplacement, détection souris et pavé tactile
- [ ] T09 Apparence de la sélection et raccourcis de Mural
- [ ] T10 Mode dessin avec barre dédiée

## Tranche 2 · Objets

- [ ] T11 Barre d’objet par famille, une ligne, sous-panneaux
- [ ] T12 Sélection multiple : filtre, ranger, aligner, réglages communs
- [ ] T13 Menus contextuels courts avec sous-menus
- [x] T25 Zones : prendre, emporter, montrer, supprimer avec ou sans contenu
- [x] T26 Tableaux saisis en place, légendes d’image, étiquettes, bascule libre ou grille
- [x] T31 Fenêtre de collage illustrée, changer le collage, espacement à la souris, poignées de l’ensemble, taille automatique plafonnée
- [ ] T28 Une couleur par étiquette, commune au tableau
- [ ] T29 Quitter un tableau, plusieurs animateurs, une case par outil, son commun

## Tranche 3 · Collaboration

- [x] T14 Menu Animer, minuteur visible, outils visibles, verrouillage
- [x] T15 Session de vote sur les objets et page de résultats
- [x] T16 Mode privé sur le canevas
- [ ] T17 Personnes, suivi, rassemblement, curseurs
- [ ] T18 Commentaires, recherche, plan et présentation
- [ ] T19 Partage, historique des versions, informations

## Tranche 4 · Accueil et visiteur

- [x] T20 Accueil, salons, recherche, création
- [ ] T21 Visiteur dans la même coquille
- [ ] T30 Administration : navigation, vue d’ensemble, table des membres
- [ ] T32 Audit des écarts avec Mural et fiches des lots à ajouter, bibliothèque de contenu comprise
- [ ] T33 Plusieurs administrateurs, comptes désactivés, transfert des contenus, membres et invités

## Clôture

- [ ] T27 Parcours navigateur adaptés à la nouvelle interface
- [ ] T22 Suites produit et navigateurs, accessibilité, trois moteurs
- [ ] T23 Revue indépendante et revue de sécurité
- [ ] T24 Documentation, préversion et guide OpenShift
