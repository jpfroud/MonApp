# Chercher, déposer et colorer des pictogrammes

> Le [lot 21](../018-experience-mural/lots/21-icones.md) a remplacé la liste de 81 icônes (PI1) par une bibliothèque classée par catégories. PI2 à PI5 restent vrais. Le plan d’intégration est celui d’origine : la bibliothèque se charge maintenant à l’ouverture du panneau, jamais à la sélection d’une image.

## Parcours et critères

La [référence Mural](https://support.mural.co/s/article/add-icons) décrit la recherche, le clic ou le dépôt d’une icône et le choix de sa couleur. Un membre éditeur veut signaler une idée ou un risque sur le tableau sans choisir de fichier externe.

- **PI1** Ouvrir **Ajouter → Pictogrammes** ou chercher **Pictogrammes** avec **Ctrl + K** donne le focus à la recherche. Sur écran tactile la palette reçoit le focus pour garder les choix visibles avant d’ouvrir le clavier. Retrouver les 81 icônes par pages, voir le résultat d’une recherche en français ou en anglais et pouvoir la vider. Échap ferme la palette et rend la main au canevas. Une recherche infructueuse ne crée rien. Suppr, Retour arrière, copier, couper et coller ne modifient pas la sélection située derrière la palette.
- **PI2** Un clic, un toucher ou la touche Entrée place l’icône au centre. Un glisser la place sous le pointeur avec aperçu à l’échelle de la vue. La grille et les limites sont respectées. L’annulation, la perte de focus, un second contact ou la perte de droits ne créent rien.
- **PI3** La sélection d’une icône intacte propose des couleurs contrastées et un choix personnalisé. Une nouvelle couleur garde l’emplacement, les dimensions et la description accessible. Deux annulations et deux rétablissements retrouvent les couleurs successives. Recharger retrouve le même objet. Une image ordinaire ne reçoit pas la commande.
- **PI4** Les restrictions sur les images, les verrous, la présentation et la lecture seule restent prioritaires. Une autre édition de l’image ne doit pas être écrasée par une ancienne commande, y compris si elle arrive entre l’appui et le relâchement sur une pastille. Les liens sans compte gardent le périmètre de la visite.

## Plan d’intégration

Charger le [catalogue](pictograms-catalog.md) à l’ouverture ou à la sélection d’un PNG compatible. Réutiliser la palette d’outils, le suivi du pointeur des notes et du texte, le repère du canevas et le chemin standard de création d’image. Le dessin initial mesure 72 unités. La description est le libellé de l’icône. Reconnaître le PNG complet avant de proposer [la commande de couleur](pictogram-color.md). L’image reste un PNG autonome après recadrage ou remplacement et la commande disparaît si son contenu ne correspond plus au catalogue.

## Tâches

- [x] PI1 et PI2 · Recherche, choix des couleurs, clic et dépôt au pointeur.
- [x] PI3 et PI4 · Sélection, reconnaissance, annulations et refus d’une écriture obsolète.
- [x] PI1 à PI4 · Parcours ciblés sur ordinateur et petit écran, vérification de la compatibilité des images.

Les [parcours en navigateur](../../tests/browser/pictogram-picker.spec.mjs) couvrent les trois moteurs, le téléphone, les annulations successives, la perte de droits, l’image remplacée et le choix d’un autre éditeur pendant un appui. Les [contrôles du catalogue](../../tests/browser/pictograms-catalog.spec.mjs) vérifient également les pixels et l’export. La revue a conduit à retirer les contrôles périmés et à isoler les commandes de suppression et de presse-papiers dans les palettes.

## Propriétés et cadres

- [x] PI5 · Lors des changements de couleur, maintenir une seule commande **Modifier le cadre parent** pour le pictogramme. Changer de sélection retire les commandes de l’ancienne image. Pour un élément imbriqué dont la barre couvrirait le bord supérieur du cadre parent, proposer la barre sous l’élément si l’espace le permet. Le [glisser de cadre parent](../../tests/browser/frame-hierarchy.spec.mjs) doit déplacer le contenu et le cadre ensemble.
