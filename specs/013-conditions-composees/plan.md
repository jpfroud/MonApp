# Plan de réalisation · Conditions composées

**Branche** · `codex/canevif-conditions-composees` · **Socle** · `26d9215` · [Exigences](spec.md)

## Contrat et responsabilités

Le serveur Node valide la forme historique à trois clés. La forme enrichie ajoute exactement `andCheckboxId`, un identifiant distinct de `checkboxId`. Les deux destinations et la première case gardent leurs noms et leur ordre canonique. Le stockage SQLite garde la définition dans le champ JSON existant. Les formats existants de sauvegarde et de version gardent leur enveloppe. Les valeurs d’une lecture restent dans le lecteur React.

La capacité WebSocket `prototypeBranchAnd` est annoncée dans l’instantané et invalidée à la perte de la session. Pour créer un bouton composé dans une commande d’édition, chaque opération concernée porte `prototypeBranchVersion: 2`. Pour modifier sa navigation, la commande contient ce marqueur et les comparaisons existantes `expectedPrototypeTargetId`, `expectedPrototypeBranch` et `expectedPrototypeRevision`. Le serveur exige ce marqueur lorsque la règle actuelle ou proposée est composée, y compris lors de son retrait. Il applique les droits, la version confirmée et les contraintes de références dans la transaction existante. Le marqueur appartient à l’intention et au reçu. Il disparaît des opérations publiques et des données de l’objet. Les modifications ordinaires du bouton restent possibles. L’annulation et le rétablissement reconstruisent le marqueur à partir des états comparé et proposé. Le client garde le traitement existant des changements de navigation en cas de coupure.

Le lecteur projette les deux identités et leurs incarnations. Il vérifie la présence des deux cases dans la scène visible et intersecte ces références avec le dernier rendu disponible. La sélection des destinations se calcule dans le même chemin que les liens existants. L’inspecteur réutilise le sélecteur courant, expose une seconde case facultative sur les serveurs compatibles et exclut le même objet des deux choix.

Le presse-papiers porte les références des deux cases dans son ordre de dépendances, les remappe dans un espace d’identifiants neuf et retire le lien complet si une référence manque. Lorsqu’une création de sélection comprend une règle composée, le client utilise le lot atomique de créations validé par le serveur, avec sa portée et ses bornes existantes. Il attend la confirmation et présente un refus explicite si le lot ne peut pas être transmis entier. À la reconnexion, le lot en mémoire garde ses identifiants. Il attend la confirmation avant de sélectionner les objets créés. Après fermeture de la page, le tableau retrouve l’état confirmé par le serveur. Le lot composé n’entre pas dans le journal local historique, afin qu’un ancien client ne puisse pas le rejouer. Les imports natifs, exports, versions, restauration et duplication globale passent par les validateurs partagés. Les recherches inverses SQL incluent la seconde case.

## Risques et vérifications

| Risque | Protection | Preuve attendue |
|---|---|---|
| Ancien client qui compare un objet brut, puis envoie une règle historique | Marqueur explicite dans une transaction qui compare toute la règle | Test négatif de la commande ancienne et édition ordinaire acceptée |
| Objet supprimé, réintroduit ou caché pendant un rendu | Double référence incluant les incarnations et les autorisations de la scène | Cas lecteur et test déterministe de projection |
| Copie partiellement appliquée sur ancien serveur ou en cas de rupture | Capacité de session, ordre des dépendances et transaction de création | Cas invalide sans révision, perte d’acquittement, export et réimport |
| Rollback avec utilisateur, édition ou restauration de version | Volume restauré sur les deux versions, opérations autorisées distinctes | Vérification Linux sur deux images, lecture inerte côté ancien, définition intacte au retour |
| Coût de calcul sur un tableau volumineux | Deux contrôles au maximum, cache de visibilité existant, aucun rendu d’image au changement des valeurs | Test de convergence du lecteur et recette navigateur ciblée |

## Constitution et exploitation

La portée de sécurité reste celle du tableau. Les sélecteurs n’exposent que la scène déjà autorisée. Le serveur maîtrise les droits et la frontière JSON. Aucune migration, dépendance, route ni permission d’infrastructure nouvelle. La qualification de cette tranche n’est pas une qualification de l’objectif entreprise global à 120 éditeurs et sur OpenShift partagé. La revue indépendante, les tests produit et la recette des trois navigateurs précèdent l’intégration.

## Revue de conception indépendante

La revue GStack sur `26d9215` confirme le point d’autorité du patch simple, car le validateur de mises à jour groupées refuse déjà les champs de navigation. Un ancien éditeur peut renvoyer en comparaison la règle composée intacte alors que son nouveau brouillon perd la seconde case. Le cas négatif utilisera cette garde exacte. Le lot `op-batch-create` existant impose 200 objets et 512 Kio. Les quatre dépendances doivent précéder le bouton. L’ancienne image choisie doit déjà prendre en charge les conditions historiques à une case, ce qui distingue cette preuve de la recette initiale 012. Une version interne peut conserver une référence manquante inerte. La restauration isolée détache la règle dont une référence manque.
