# Préparer les verrous d’atelier par type

## Intention

Le propriétaire prépare les consignes et les supports de son atelier sans figer les post-it à remplir. [Mural propose les familles dans les commandes d’animation](https://support.mural.co/s/article/lock-and-unlock-objects). Cette étape réutilise le [verrou ordinaire](selection-lock.md) déjà soumis aux droits de chaque objet.

## Critères

- **VF1** Le panneau **Atelier** du propriétaire permet de choisir les post-it, textes, rectangles et autres formes ou ellipses, sur une ou plusieurs familles. Les quantités sont lisibles avant de sélectionner. Le filtre ne propose que les objets autonomes visibles, confirmés et compatibles. Les groupes, objets dans un cadre, copies liées et objets masqués ne sont jamais détachés.
- **VF2** Préparer le lot sélectionne les objets sur le tableau sans écriture. La sélection seule reste possible pour un objet unique. Au-delà de la limite transactionnelle de 32, demander un filtre plus précis. Ne jamais tronquer la liste.
- **VF3** Le propriétaire peut verrouiller ou déverrouiller un lot préparé de 2 à 32 objets. Afficher le nombre de modifications attendues. Un autre choix, une modification de la sélection ou un changement du lot exige une nouvelle préparation. Aucun appui périmé ne doit agir sur un autre lot. L’annulation et le rétablissement retrouvent les états précédents. Le service conserve toutes les protections, notamment celle de l’animation.
- **VF4** Dans un tour privé, un sous-groupe ou une présentation, sur un serveur antérieur ou après perte du rôle, retirer la commande. Le panneau précise que les verrous sont ordinaires. Cette commande ne confère aucun droit supplémentaire.

## Plan

Intégrer un panneau replié dans le module de l’atelier. Construire le choix à l’ouverture pour éviter un calcul sur les autres écrans. La préparation garde les références confirmées des cibles et lance la sélection standard. Toute variation des références ou des identifiants invalide la préparation. L’action reprend le chemin transactionnel de la sélection et son historique. Pas d’ajout de contrat de stockage, de réseau ou de permissions. Le verrou d’animation sur un lot demeure hors de cet incrément.

## Tâches

- [x] VF1 et VF2 · Choix des types, aperçu et limite de lot.
- [x] VF3 et VF4 · Protéger la confirmation, l’historique et le retrait des droits.
- [x] VF1 à VF4 · Essais avec un deuxième membre, reprise de l’historique et lot trop grand sur trois moteurs.

Les [six scénarios](../../tests/browser/workshop-lock-families.spec.mjs) passent sur Chromium, Firefox et WebKit. La revue a conduit à conserver le focus dans le panneau après le remplacement d’un bouton et à comparer la liste du début de l’appui avec celle du relâchement. Les scénarios vérifient également le lot trop grand sur téléphone et le refus intégral en présence d’une protection d’animation.

La [vérification VF3](../../tests/browser/workshop-lock-families.spec.mjs) couvre aussi un post-it reçu du service entre l’appui et le relâchement sur **Verrouiller**, alors que le rafraîchissement du canevas attend encore la prochaine image. La confirmation relit la liste des objets synchronisés. Si le lot a changé, aucun verrou n’est envoyé et le nouveau nombre est proposé à la sélection.
