# Déposer un post-it pendant une visite

Un invité autorisé à contribuer doit pouvoir choisir une couleur avant de déposer un post-it et commencer à écrire immédiatement. Le geste s’appuie sur la [palette des membres](../001-tableau-collaboratif/sticky-palette.md) et sur la [création de note décrite par Mural](https://support.mural.co/s/article/add-a-sticky-note).

## Critères et plan

- PV1. Dans une visite en écriture, **Post-it** ou la touche **N** sur le tableau ouvre la palette. Les huit couleurs de la sélection sont disponibles. La forme rectangulaire et la forme carrée utilisent les dimensions et la couleur déjà acceptées par la commande visiteur. Le format rond nécessite une extension du contrat et reste ouvert.
- PV2. Le glisser dépose la note sous le pointeur. Le clic, le toucher ou Entrée sur une couleur la placent au centre. Un clic sur le fond garde le comportement de création au point visé. La saisie s’ouvre pour une seule note. La taille initiale reprend le dernier redimensionnement confirmé pendant cette visite, sans transfert entre visites.
- PV3. Sur petit écran, la palette se place sous les commandes du haut. Elle ne masque pas les outils de navigation. Échap ferme la palette et rend le focus au canevas. Une interruption, un deuxième contact ou un relâchement sur les commandes annulent le glisser.
- PV4. La lecture seule et la suspension de l’écriture retirent la palette. L’identité de la connexion délimite le tracé et le dépôt, y compris si la connexion change avant le relâchement.
- PV5. Entre 360 et 412 pixels, les outils de contribution tiennent sur une ligne avec un sélecteur de forme natif illustré. Les actions d’un post-it, y compris le retrait, occupent une ligne à partir de 320 pixels.
- PV6. La création au-dessus d’une grille déverrouillée produit une note libre, sans insertion dans la grille. Une grille verrouillée refuse le dépôt avec un message et sans écriture.
- PV7. Un redimensionnement confirmé après l’ouverture de la palette met à jour les prochaines créations. Une forme choisie manuellement et un glisser déjà commencé restent sous le contrôle de l’invité.
- PV8. En cas de dépôt refusé, le message se ferme sans retirer la palette. À 360 et 390 pixels de large, la palette et le message sont visibles séparément.

## Réalisation

Réutiliser le composant de choix de couleur, la projection de la caméra et la taille confirmée de la visite. Conserver la validation existante dans la file de contribution et dans le serveur. Aucun nouveau droit, stockage ou type de message. Vérifier la révision, le contenu vu par le membre et la révocation avec un serveur HTTPS local et une base éphémère. Vérifier aussi que la palette des membres conserve les trois formats et les règles de grille.

- [x] PV1 et PV2 · Brancher les outils, l’aperçu et le composeur.
- [x] PV3 et PV4 · Exercer les contrôles clavier et tactile, la lecture et la révocation pendant un dépôt.
- [x] PV5 et PV6 · [Vérifier sur les trois moteurs](../../tests/browser/visitor-sticky-palette.spec.mjs) les barres, le format après confirmation de taille et les deux états de grille.
