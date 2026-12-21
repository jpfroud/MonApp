# Style d’une connexion depuis la sélection

## Acceptation

La barre contextuelle d’une ligne, flèche ou connexion native unique et déverrouillée propose les couleurs du trait et du texte, un sélecteur d’apparence et un sélecteur de format du libellé. Chaque palette donne accès aux 24 teintes standard, aux couleurs personnalisées et aux couleurs personnelles enregistrées lorsqu’elles sont disponibles. La palette du trait modifie uniquement le champ `stroke` et celle du texte uniquement `textColor`. Les couleurs héritées restent prises en charge.

L’apparence donne accès au trajet direct, orthogonal ou courbe, au trait continu, tirets ou pointillé, aux flèches aux deux extrémités et à l’épaisseur. Les boucles automatiques gardent leur géométrie dédiée. La barre propose aussi l’édition du libellé dans le canevas, la taille et les marques de gras ou d’italique. L’apparence reste disponible pour la modification d’un objet existant sous une restriction de création de formes. Les vues d’atelier privé, de sous-groupes et de présentation commune, les objets verrouillés et les copies liées n’ouvrent pas ces nouveaux contrôles. Les connexions de dépendance de carte suivent leur contrat spécialisé.

Les champs passent par les opérations ordinaires et suivent le journal, les contrôles de droits et les annulations existants. Un changement de sélection, de mandat, d’incarnation ou une opération de la sélection en attente empêche l’émission d’un nouvel ordre périmé. Le style n’écrit ni `fromId`, ni `toId`, ni points, ni coordonnées, ni `lineAnchors`. Un changement de trajet recalcule la géométrie visuelle depuis les attaches existantes.

Les panneaux sont exclusifs et accessibles au clavier, Échap restitue le focus et abandonne la saisie non validée. Les entrées au toucher restent accessibles dans une fenêtre de 390 pixels. La recette vérifie les patches, les valeurs confirmées dans la scène d’un autre membre et la restauration de chaque propriété après annulation. Elle vérifie aussi la lecture après réduction des droits et les limites de l’atelier.

## Écarts à réaliser

Les chemins sont actuellement dérivés des deux extrémités, du trajet et du traitement automatique des boucles et liaisons parallèles. Le déplacement arbitraire des coudes ou l’ajout de points intermédiaires éditables, leur suppression pour remettre le trajet à zéro et les sauts aux intersections restent à réaliser. Le modèle représente un libellé unique positionné automatiquement sur la liaison. Les libellés multiples, leur déplacement le long de la connexion, leur orientation relative à la ligne et leur export fidèle devront être traités ensemble. Les types d’embouts disponibles sont l’absence de flèche et la flèche. La projection SVG suit la mise en forme du libellé actuel, tandis que les sorties Visio doivent encore reprendre les nouveaux styles de libellé de façon homogène. Ces extensions concernent le modèle, la géométrie, l’historique, les exports et la compatibilité des versions. [Utilisation des connexions dans Miro](https://help.miro.com/hc/en-us/articles/360017730733-Connection-lines)

La commande visiteur existante conserve ses propres capacités et ses contrôles de génération. Le lot membre réutilise des champs du modèle déjà compris par les serveurs et clients historiques. Aucun schéma supplémentaire.
