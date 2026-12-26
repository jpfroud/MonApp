# 018 · Expérience du tableau au plus près de Mural

Demande du responsable du 22 décembre 2026 : l’expérience actuelle est trop différente de Mural. Mural devient l’étalon de chaque geste, menu et emplacement d’outil. Une façon de faire qui s’en écarte sans raison est un défaut, même si la fonction existe déjà ailleurs dans l’application. Miro complète le périmètre quand Mural n’a pas d’équivalent. Les modèles restent hors périmètre.

L’identité reste originale : logo, icônes, couleurs, illustrations et textes de Canevif. Aucun visuel ni texte de Mural n’est repris ; seuls l’organisation, les gestes et les raccourcis documentés publiquement servent de référence.

## Référence

Centre d’aide public de Mural lu le 22 décembre 2026 (articles à jour jusqu’en novembre 2026) : [canevas et navigation](https://support.mural.co/s/article/introduction-to-the-canvas-and-navigation), [navigation dans un tableau](https://support.mural.co/s/article/navigate-your-mural-and-canvas), [raccourcis](https://support.mural.co/s/article/keyboard-shortcuts), [post-it](https://support.mural.co/s/article/add-a-sticky-note), [personnalisation des post-it](https://support.mural.co/s/article/customize-sticky-notes), [formes](https://support.mural.co/s/article/working-with-shapes), [zones](https://support.mural.co/s/article/about-areas), [rangement et alignement](https://support.mural.co/s/article/arrange-align-and-distribute-content), [verrouillage](https://support.mural.co/s/article/lock-and-unlock-objects), [sessions de vote](https://support.mural.co/s/article/voting-sessions), [mode privé](https://support.mural.co/s/article/private-mode), [minuteur](https://support.mural.co/s/article/use-the-timer-to-time-box-activities), [plan](https://support.mural.co/s/article/about-mural-outlines), [recherche](https://support.mural.co/s/article/find-content-in-a-mural), [tableau de bord](https://support.mural.co/s/article/introduction-to-the-mural-dashboard).

## Écarts constatés et comportement attendu

### E1 · Coquille du tableau

Constat : bandeau blanc pleine largeur, seconde barre d’actions à droite, outils en deux ensembles, bouton de recherche isolé, clavier en bas à gauche, volet droit accolé qui réduit le canevas et porte des onglets « Vues du tableau ».

Attendu :

1. Le canevas occupe tout l’écran. Les commandes flottent au-dessus, sans jamais redimensionner ni décaler la vue.
2. En haut à gauche, une barre blanche : accueil, titre renommable sur place, chevron du menu du tableau, classification, annuler, rétablir, Actions (éclair, `Ctrl+/`).
3. En haut à droite, une barre blanche : Animer, Plan, Présenter, Commentaires, Personnes, Partager, Aide, avatar.
4. À gauche, une barre sombre verticale en deux blocs : Sélection et Main, puis Notes, Texte, Formes et connecteurs, Icônes, Images, Carte mentale, Tableaux et zones, Dessin, Bibliothèque de contenus, Importer. Quand la hauteur manque, les derniers outils passent dans « Plus d’outils ».
5. Chaque outil ouvre un panneau blanc à côté de la barre, avec un titre, une phrase d’aide et une fermeture. Un clic place au centre de la vue, un glisser place à l’endroit choisi.
6. En bas au centre : réactions, participants, inviter. En bas à droite : tout afficher, mini-carte, zoom, mode concentration.
7. Les volets (plan, commentaires, personnes, recherche) sont des cartes flottantes à droite. Un seul est ouvert à la fois, aucun ne s’ouvre seul à l’arrivée.
8. Le menu du tableau reprend l’ordre de Mural : rechercher, créer, dupliquer, favoris, télécharger, informations, options, navigation, activité, versions, supprimer.

### E2 · Gestes, saisie et raccourcis

Constat : post-it vert de 190 × 160, sélection verte, texte perdu avec `Échap`, raccourcis partiels.

Attendu :

1. Double-clic sur le fond : post-it carré jaune en saisie immédiate. `Échap` conserve le texte et garde l’objet sélectionné. `Tab` en fin de saisie enchaîne un post-it de même style à droite.
2. Glisser sur le fond sélectionne par cadre. `Espace` maintenu, clic du milieu ou outil Main déplace la vue. Une option rétablit « clic gauche et glisser pour déplacer la vue ».
3. Molette à la souris : zoom sous le pointeur. Pavé tactile : déplacement, pincement pour zoomer. Détection automatique par défaut.
4. Sélection bleue, poignées blanches aux coins et sur les côtés, points de connexion, dimensions pendant le redimensionnement.
5. Raccourcis Windows et Mac de Mural, listés dans l’aide.

### E3 · Barre d’objet et menus contextuels

Constat : une vingtaine de commandes dans une barre sur plusieurs lignes et environ vingt-huit entrées au clic droit.

Attendu :

1. Barre blanche sur une ligne au-dessus de l’objet, dans l’ordre de Mural pour chaque famille : déplacer, verrou avec choix, taille, police, gras, lien, alignement, bordure, couleur, étiquettes, réaction, changer de type, redimensionner.
2. Clic droit court : informations, copier le lien, ajouter du contenu, organiser, verrou, modifier le texte, dupliquer, copier, télécharger, ajouter à, supprimer. Les commandes secondaires sont dans des sous-menus.
3. Sélection multiple : filtrer par type, ranger, aligner, puis les réglages communs.

### E4 · Animation, partage et volets

Constat : le vote est un sondage à options dans un volet ; le mode privé demande de saisir les notes dans un formulaire ; minuteur, verrous et outils visibles sont empilés dans le volet Atelier.

Attendu :

1. Menu Animer : minuteur, mode privé, vote, pointeur laser, outils visibles, verrouillage, puis activités et groupes propres à Canevif.
2. Session de vote : nom, nombre de voix, qui peut clore, familles d’objets, tout le canevas ou une zone. Un clic sur l’objet ajoute une voix, `Maj` + clic la retire. Bandeau avec les voix restantes, puis page de résultats exportable en CSV.
3. Mode privé : chacun écrit directement sur le canevas ; les autres voient l’emplacement sans le contenu ni l’auteur. La fin révèle tout, avec ou sans nom selon le réglage.
4. Minuteur visible en haut, réglable en cliquant sur le décompte : ajouter du temps, son, pause, arrêt.
5. Partage dans une fenêtre unique : inviter, accès par lien, visiteurs, copier le lien.
6. Commentaires : onglets Ouverts et Résolus, précédent et suivant, retour à l’emplacement.
7. Recherche : résultats numérotés, précédent et suivant, remplacer, filtres par type, couleur et étiquette.

### E5 · Accueil

Constat : grand titre, filtres et cartes sans navigation latérale.

Attendu : barre du haut avec recherche centrale, aide, notifications et avatar ; colonne de gauche avec Nouveau tableau, Accueil, Récents, Favoris, espace de travail, Tableaux et Salons ; tuiles avec aperçu, titre, date et menu ; page des salons.

### E6 · Visiteur sans compte

Constat : écran et barre d’outils propres aux visiteurs.

Attendu : même coquille et mêmes gestes que les membres, avec les seules commandes autorisées.

## Retours de recette du propriétaire, toujours valables

Donnés sur les versions précédentes, à titre d’exemples ; la vérification doit couvrir le reste d’elle-même.

- Déplacement sans clignotement. Double-clic sur le fond : un post-it. Molette : zoom.
- Texte centré qui remplit le post-it. Poignées et curseurs de redimensionnement clairs.
- La taille du dernier objet créé est reprise pour le suivant.
- Clic droit riche. Barre directe : couleur, taille automatique ou manuelle, police, gras, italique, soulignement, listes, lien, verrou, déplacement.
- Volet droit compact, outils faciles à atteindre.
- Invités sans compte, connexion unique OIDC générique et mise à jour sans interruption doivent continuer de fonctionner.

## Fonctions propres à Canevif

Appels, enregistrement, Kanban, chronologie, prototypes, cartes, documents, code, graphiques et importations restent disponibles. Elles se rangent dans les panneaux d’outils, le menu du tableau et la palette Actions, sans occuper la barre principale.

## Contraintes conservées

- Droits vérifiés côté serveur, conflits et reprises inchangés, aucune perte de texte.
- Mise à jour continue avec deux versions successives sur les mêmes données.
- Navigation complète au clavier, noms accessibles, contraste, mouvement réduit.
- Écrans compacts et tactiles utilisables sans défilement horizontal.
- Aucune activation de la compensation V2, de V13 ni du style de branche.

## Critères d’acceptation

1. À 1440 × 900 et 1920 × 1080, l’écran du tableau place les commandes comme en E1 ; aucune barre pleine largeur, aucun redimensionnement du canevas à l’ouverture d’un volet.
2. Un utilisateur de Mural crée, écrit, déplace, relie, colore, verrouille, groupe, aligne et duplique sans chercher : même geste, même emplacement, même raccourci.
3. `Échap` pendant une saisie ne perd jamais de texte, y compris hors ligne et en cas de conflit.
4. Une session de vote et un mode privé se jouent entièrement sur le canevas avec au moins deux comptes et un visiteur ; un participant ne reçoit jamais le contenu privé des autres.
5. L’accueil, le partage, l’animation et les commentaires suivent le parcours de Mural décrit en E4 et E5.
6. Les parcours critiques passent dans Chromium, Firefox et WebKit ; les commandes de E1 à E3 sont utilisables au clavier et annoncées.
7. Les tests qui décrivaient l’ancienne disposition sont réécrits pour la nouvelle, sans retirer de vérification de données, de droits ni de concurrence.
