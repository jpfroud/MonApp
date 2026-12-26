# Apparence d’une sélection de post-it

La personnalisation des post-it et le changement de format d’une sélection sont décrits dans [la personnalisation Mural](https://support.mural.co/s/article/Customize-sticky-notes) et le [parcours de conversion de réponses](https://support.mural.co/s/article/convert-google-forms-responses-to-mural-sticky-notes).

## Critères d’acceptation

- AS1. Une sélection complète de deux à 200 post-it éditables affiche les commandes de bordure et d’apparence dans sa barre. Le contrôle reflète les valeurs communes et mixtes. Un rectangle, un carré ou un rond peut être appliqué en un geste, ainsi que l’un des préréglages de taille. Les dimensions propres à chaque format sont conservées dans les limites du geste. L’activation de bordure sur une sélection mixte l’applique à tous les post-it et la désactivation suivante la retire de tous.
- AS2. Les notes gérées par une grille peuvent recevoir une bordure et un changement de silhouette qui conserve leurs dimensions. Les préréglages de taille libre sont indisponibles lorsque la sélection contient une note de grille. Le texte, les marques enrichies, les réactions et les relations restent intacts. Le préréglage personnel de création reste celui du dernier redimensionnement individuel confirmé.
- AS3. Annuler et rétablir restituent les styles et dimensions propres à chaque note. Les commandes groupées sont refusées en entier si les cibles ne sont plus les mêmes, si une note change, est verrouillée, liée, invisible, hors limites ou si les droits ne permettent plus l’écriture. Les modes protégés suivent les restrictions des autres mises en forme collectives. Une action reste atomique et le rejeu de reçu reste exact.
- AS4. Le serveur historique continue les commandes d’apparence individuelle. Le client n’envoie le format groupé que si le snapshot WebSocket annonce `stickyAppearanceBatches`. Après une bascule vers une version antérieure, une action collective incompatible est explicitement interrompue sans fragmentation ni perte silencieuse.

## Plan technique

Réutiliser le témoin d’apparence `expectedFrameLayout.stickyAppearance` existant, avec les dimensions, le contour, l’épaisseur et une révision d’observation commune. Étendre uniquement la validation des lots `op-batch` atomiques. Chaque lot change une seule famille de propriétés (bordure, silhouette avec dimensions éventuelles, ou dimensions), et chaque membre utilise le même témoin de famille. La validation transactionnelle existante de session, classification, groupes, incarnation, copie liée, grille, position et valeur d’apparence s’applique à tous les membres. Les reçus couvrent l’empreinte du lot entier. Les lecteurs historiques reçoivent les opérations ordinaires et les nouveaux contrôles ne nécessitent aucune migration.

Le composant d’apparence existant sert pour une ou plusieurs notes. La sélection multiple conserve ses commandes de format habituelles. L’indicateur de bordure et les boutons de format reflètent leur état réel. Le contrôle conserve le focus pendant le reçu et ne dépend pas du panneau de droite.

## Recette

- [x] AS1 et AS2 · clic, clavier, sélection à états mixtes, grille et conservation des dimensions de création.
- [x] AS3 et AS4 · validations et reçus, atomicité, droits, annulation et coexistence avec la version précédente.
- [x] Produit · témoins d’incarnation et de style, verrou, limites, grille, richesse du texte, repli et rejeu.
- [x] Navigateur · trois moteurs et régressions des commandes individuelles.

Les 26 contrôles produit ciblés passent, dont la version historique exacte `6133d67`, la reprise des reçus, le conflit sur le second objet et le refus transactionnel de redimensionner une note de grille. Trois témoins historiques d’autres familles restent conditionnels. Les 12 nouveaux cas navigateur passent sur les trois moteurs. Le premier parcours WebKit a reproduit la perte du focus après un clic sur un préréglage. La correction donne le focus au contrôle activé et permet à Échap de fermer le panneau sans perdre la sélection. Après correction, 33 parcours collectifs, individuels et d’apparence de zone passent. Les douze parcours du redimensionnement à la souris ont aussi réussi. La revue indépendante confirme le bornage du protocole, le CAS, le rollback du lot, les contrôles de droits et la conservation du focus. La qualification du prochain paquet reste à terminer avant publication.
