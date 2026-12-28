# Lot 130 · T159 — Téléphone, clavier et lecteur d’écran : la fin

**But.** Terminer la liste laissée par le [lot 117](117-acces.md), d’après les rapports complets des enquêtes H et K. Version 1.0.6. Tout a été repris sur `173ab63d`.

## Corrigés

Chaque essai est rouge sur `173ab63d` et vert après, sauf mention.

| Points | Ce qui change | Essai |
|---|---|---|
| H29 | Ajouter, supprimer, déplacer, grouper, annuler, rétablir et tout sélectionner se disent. La connexion ne se dit que quand elle tombe, puis revient | `spoken-board`, `spoken-steps` |
| H83, H106, K40 | Un connecteur dit ce qu’il relie, un tableau dynamique son titre ; `Alt+D` finit par le dernier éditeur, jamais en mode privé | `spoken-board` |
| H46, H47 | Un visiteur parcourt les objets avec `Alt` et les flèches, et les entend. Ses raccourcis d’ordre sans crochets sont annoncés | `spoken-board` (H46) |
| H4, H5, H6, H8, H30 | Raccourcis avec Option sur Mac, claviers AZERTY et suisse, AltGr annoncé par Firefox | `spoken-board` pour Mac, touches émulées |
| H7 | `Ctrl+Alt+0` d’un clavier AZERTY : le pavé numérique marche, et c’est annoncé | sans essai |
| H71, H72 | « Précédent » prévient pendant toute saisie ; « Mes tableaux » part au premier clic, une fois le texte enregistré | `leaving-while-saving` |
| H11, H18, H19, H58, H62, H79 | Paume pendant un croquis, glisser depuis un objet verrouillé ou une branche, guide, modèles, tuiles qui défilent | `finger-rest` |
| H20, H21, H120 | Tourner l’appareil pendant une saisie garde l’éditeur, le plan ouvert et la vue d’avant | `turned-while-writing` |
| K33 | Dès 744 px de large et 600 px de haut, l’écran d’un ordinateur | `narrow-and-dark` |
| H31, H75 | Contour de sélection, crayon, ligne et connecteur clairs sur un fond foncé | `narrow-and-dark` |
| H22, H32, H76, H86, H117 | Dessiner, versions, document posé, « Réagir » et éditeur de document sur un écran étroit | `narrow-and-dark` |
| H33, H84 | Pourcentages et angles à l’anglaise en anglais | `narrow-and-dark` |
| H39, H77 | Import de Mural à 320 px, résultats de vote entre 761 et 900 px | `mural-import`, `voting` |
| H43, H51, H54, H64, H65, H87 | Titre de « Tableau introuvable », bord du champ de commentaire, phrase à zéro objet, clavier rendu, mot japonais validé (émulé) | `narrow-and-dark` |
| H85 | Accords au singulier et au pluriel | sans essai : textes seuls |
| X tenu sous Firefox | La souris immobile était crue partie : le champ de texte s’ouvrait un instant sous elle | `unasked-close`, remis avec X, 30 fois sur 30 |

## Non traités

- **H107**, le canevas sans rôle : l’enquête demande un vrai lecteur d’écran avant tout changement. Rien n’a été modifié.
- **H85**, « autres ont reçu » : la phrase n’existe plus.
- **H86** : la barre de présentation sur deux rangées à 320 px reste ainsi. La cible « Attribuer » du Kanban est portée à 24 px, sans essai.
- **H75** : la liaison neuve d’une carte mentale garde sa couleur sur un fond foncé.
- Les annonces de H29 ne couvrent pas les gestes d’un visiteur.

