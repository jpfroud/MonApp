# Mise en forme des nœuds de carte mentale

La [documentation Mural des cartes mentales](https://support.mural.co/s/article/About-mind-maps) décrit la modification de la taille, de la police, du style, du fond et du contour depuis le nœud sélectionné. Les commandes Canevif s'appuient sur les mêmes contrôles de format que les autres objets.

## Critères d'acceptation

- CM1. Un membre éditeur peut changer le fond et le contour d'un nœud racine ou enfant depuis sa barre. Les 24 couleurs, la couleur personnalisée et la palette personnelle existante sont disponibles. Chaque couleur modifie uniquement le champ concerné. Le panneau de contour et opacité reste disponible pour l'épaisseur et l'opacité.
- CM2. La barre propose A−, la saisie directe et A+ avec une taille initiale affichée de 17 si le champ est absent. La taille explicite est bornée de 8 à 128. Les contrôles existants de style, d'alignement et de format du texte restent accessibles. Chaque mutation peut être annulée et rétablie indépendamment, avec conservation du rendu initial et des relations entre les nœuds.
- CM3. Les propriétés regroupent les mêmes options d'apparence que les formes. Les commandes de création, de repli et de position des nœuds restent disponibles. La lecture et les objets verrouillés n'exposent pas de commande modifiable. L'historique et la scène utilisent les propriétés de forme existantes, sans changement de schéma ni de relations de carte mentale.

## Plan de sélection multiple à valider

Une sélection composée exclusivement de nœuds de carte mentale permettrait de régler le fond, le contour et la typographie de tous les nœuds. La documentation de référence décrit la sélection individuelle de plusieurs nœuds, indépendamment des connecteurs. Les connecteurs dérivés de Canevif restent hors sélection modifiable.

1. Construire une sélection de 2 à 200 nœuds distincts à partir de la scène confirmée, sans cible cachée, liée, verrouillée, hors limites, ou dont le groupe est incomplet. Capturer l'identifiant du parent, la révision d'observation, la géométrie et la valeur exacte (y compris absence) du champ de style ciblé. Afficher l'état mixte lorsque plusieurs valeurs diffèrent.
2. Négocier une capacité spécifique de lot via l'instantané. Étendre la commande atomique et sa validation par un témoin dédié `mindMapStyle` avec un seul champ autorisé par lot (fond, contour, taille ou style de texte). Le serveur vérifie dans la transaction la portée, la session, l'incarnation, la composition de la sélection, la relation parentale et la préimage de chaque valeur avant d'écrire. Les contrôles des ateliers et des groupes non indépendants s'appliquent comme pour les lots de post-it.
3. Le réglage absolu propose une même valeur à tous les nœuds. Pour A−/A+, appliquer un pas borné de deux unités à la valeur effective de chaque nœud, puis transmettre les valeurs absolues calculées. Le journal enregistre l'empreinte du lot complet et les préimages. Chaque acquittement est rejouable uniquement avec la même commande. L'annulation inverse les valeurs en conservant le témoin d'incarnation et compare les valeurs confirmées du lot. Le contrat explicite de restauration des champs optionnels doit être accepté par les anciens lecteurs de scène.
4. Tester le rejet complet d'un lot périmé, le retrait de droit, le nœud remplacé, le groupe incomplet, une relation modifiée, les préimages mixtes, le passage par une ancienne version (aucun fractionnement en mises à jour individuelles) et la conservation des données après retour roulant. Les modifications de texte enrichi multilabel nécessitent leur propre comparatif de formats et doivent rester dans un lot distinct.

Cette extension du protocole est encore à réaliser. Le lot actuel conserve les opérations individuelles historiques de forme et leur annulation du rendu effectif quand une valeur d'origine est implicite.

## Recette du lot individuel

- 39 tests navigateur réussis sur Chromium, Firefox et WebKit (Windows), dont la palette tactile à 390 pixels, les modifications et leur historique, la révocation pendant une saisie personnalisée, le lecteur, le nœud verrouillé et le maintien des relations au rechargement. Les parcours existants de déplacement et de repli des branches, de contour des formes et de taille de texte des post-it sont inclus.
- 10 tests produit réussis sur les relations des cartes mentales, la géométrie des formes et les tailles de texte. Vérification TypeScript et construction Vite réussies.
