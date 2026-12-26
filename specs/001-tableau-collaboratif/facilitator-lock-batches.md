# Protéger la sélection pour l’animation

Le propriétaire prépare plusieurs supports sans qu’un éditeur puisse les déverrouiller par erreur. Le [parcours de Mural](https://support.mural.co/s/article/lock-and-unlock-objects) associe sélection, familles et protection réservée à l’animation. Canevif garde les droits du verrou individuel et les limites des [familles de l’atelier](workshop-lock-families.md).

## Choix et critères d’acceptation

- **VA1** Pour 2 à 32 objets compatibles, le propriétaire ouvre **Verrou d’animation** par la barre, le clic droit ou Ctrl/⌘+Maj+S sur le canevas. Le volet **Atelier** offre la même commande après préparation par type. Conserver les gestes ordinaires et ceux d’un objet seul. Sans capacité négociée, en tour privé, présentation, sous-groupe, lecture seule ou si une seule cible est incompatible, retirer la commande. Seulement post-it, textes et ellipses visibles confirmés, autonomes hors groupe, cadre, branche de carte mentale, attributs de prototype et copie liée, dans les limites du tableau. Sur le schéma V2, les rectangles conservent le verrou ordinaire. La future version accepte aussi les rectangles autonomes lorsque le serveur négocie la capacité distincte de pose V3 après activation explicite du nouveau schéma. Ne jamais tronquer.
- **VA2** Afficher la boîte **Verrou d’animation** avec le décompte des objets libres, ordinaires et protégés. Boutons **Protéger (N)** pour les libres, **Retirer la protection (N)** pour les protégés, visibles si N est positif. Préserver les verrous ordinaires dans les deux sens. Annuler ne modifie rien. Chaque action porte sur tous les objets du mode indiqué. Pour ne modifier qu’une partie des protections, resélectionner les objets visés. Aucun ajout à l’historique ordinaire.
- **VA3** Vérifier les références de la sélection et des familles pendant les appuis et à la confirmation. Comparer les générations, modes, jetons et mutations depuis la révision observée, même annulées. Refuser toute action périmée ou partielle. Valider à nouveau compte, session, SSO, propriétaire effectif, portée, visibilité et contexte à l’écriture. Ne publier que les opérations après validation de la transaction.
- **VA4** Le reçu de la commande exacte peut être retrouvé après une réponse perdue ou un redémarrage. Vérifier l’identité de la demande, sans réappliquer les changements. Sans confirmation, proposer **Reprendre la confirmation**, y compris après reconnexion dans le même onglet et la même portée. Un rechargement volontaire de la page ou une fermeture explicite supprime la demande en mémoire. Les droits, la sélection ou la connexion peuvent changer sans qu’une nouvelle demande soit créée à la place de l’ancienne.

## Plan technique et revue

Le serveur négocie `facilitatorLockBatches=1` et renvoie `facilitatorLockBatches: true` dans le même instantané que les autres capacités. Exiger une session de membre et `X-Canevif-Account`. Le contrat V2 conserve son schéma et ses reçus. Le contrat futur V3 reprend les mêmes droits avec une capacité et une route distinctes `?facilitator=3`, activées uniquement après migration explicite. Appliquer le contrôle du contexte en direct de la sélection, la politique du verrou d’animation v2, et la vérification des mutations des cibles, y compris des visiteurs.

- `POST /api/boards/:id/object-lock?facilitator=1` avec `{draftScope,observedRevision,objectIds}` renvoie `{preview:{open,ordinary,facilitator,version}}`. Les trois nombres sont des entiers dont la somme est la taille du lot. Version opaque SHA-256 hexadécimale liée au tableau, au compte, à la portée, à la sélection dans l’ordre et à ses états. Aucun jeton dans la réponse.
- `PUT` à la même adresse avec le même corps complété par `{requestId,version,mode}` où le mode vaut `facilitator` ou `open`. Revalider avant toute écriture dans une transaction immédiate, refuser une commande sans effet. Mémoriser l’empreinte et le nombre sur la première opération pour rejouer uniquement la demande identique. Renvoyer `{receipt:{requestId,changed,firstRevision,lastRevision}}`. Aucune empreinte ni jeton dans la diffusion. Respecter les précautions du guide d’exploitation pour tout retour à une version antérieure aux verrous v2.
- Les erreurs définitives demandent une nouvelle lecture. Une incertitude de transport autorise de reprendre exactement la même demande, même si les changements sont arrivés entre-temps. Un nouveau propriétaire ne reprend jamais le reçu précédent.

## Tâches

- [x] VA1 et VA2 · Ouvrir depuis la sélection et les familles, présenter le choix et préserver les autres verrous.
- [x] VA3 et VA4 · Aperçu serveur, écriture atomique et reprise idempotente.
- [x] VA1 à VA4 · Vérifications ciblées du service et des gestes, revue indépendante et revue des droits.

Les six scénarios du service et les dix scénarios de gestes couvrent notamment le refus avant toute écriture, le changement de cible pendant l’appui, la réponse perdue et la reconnexion du même onglet. La revue a conduit à conserver la demande pendant la reconnexion et à expliquer la portée de chaque action sur une sélection mixte.

L'extension aux rectangles et formes géométriques natives est livrable seulement après la publication et la qualification de l'image de repli V3 suivies de l'activation explicite du contrat SQLite. Le [plan de transition V3](facilitator-lock-v3-transition.md) décrit le paquet de reconnaissance, les garde-fous et le chemin de retour à qualifier avant d'élargir ces critères.
