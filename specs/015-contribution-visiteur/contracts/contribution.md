# Contrat de contribution visiteur

## Émission et admission

Le propriétaire choisit le rôle à la création. La lecture seule reste le défaut compatible. Le mode de contribution demande un déploiement autorisé et un tableau éligible. Un changement de droit crée un nouveau lien après retrait de l’ancien. La phrase secrète est facultative et le jeton est protégé dans les deux modes. Le rôle apparaît dans les réponses propriétaire et visiteur quand il a été établi par le serveur. Le marqueur d’interface éventuel du fragment ne confère aucun droit.

Le pilote personnel utilise `MONAPP_VISITOR_CONTRIBUTION=1` en plus des réglages HTTPS des liens visiteurs. Le serveur lit la valeur à son démarrage et annonce la capacité au propriétaire du tableau personnel éligible. Pour revenir à un binaire historique, retirer durablement les liens de contribution à fermer avant le changement d’image et contrôler leur refus après retour au candidat. Une suspension de configuration seule masque l’admission sans supprimer les enregistrements.

Les mutations desservies sous `/api/visitors/` exigent l’origine canonique, le cookie visiteur sécurisé et un unique `X-MonApp-Visit` correspondant à la session. Le canal WSS de projection vérifie la même portée avant sa première lecture et à chaque reprise. Il vérifie l’origine à l’ouverture. Aucun jeton brut ne figure dans les paramètres de l’URL, les trames de présence, le journal ou les reçus.

La première trame après ouverture du canal de contribution identifie le lien. Le message `ready` donne un repère de continuité opaque pour cette session seulement. Le client l’épingle dans `X-MonApp-Visit-Scope` pour ses écritures. En cas de changement de repère, il écarte les intentions de la session précédente. L’onglet garde l’identifiant du lien en mémoire d’historique pour que le rechargement relise le même tableau.

## Commandes de scène

Chaque commande recevable du premier incrément contient un identifiant d’opération, le type d’action et les champs explicitement prévus. La création insère un post-it vierge ou avec son premier texte et conserve son identifiant sur tout le parcours. La mise à jour compare l’identifiant, l’incarnation et les champs attendus pour le texte ou la position. Les limites géométriques et textuelles existantes restent applicables. La commande ne confère pas d’action sur un objet verrouillé ou lié, un brouillon privé, un tableau différent ou une fonction réservée au compte membre.

Le snapshot de contribution indique la génération des post-it autonomes éligibles, y compris les générations négatives des imports. Il indique si leur texte peut être modifié. Une note enrichie peut être déplacée avec sa mise en forme conservée. Le navigateur capture l’incarnation au début du geste, y compris pendant une création locale en attente, puis l’utilise pour la commande.

Dans la transaction, revérifier la session, l’échéance, le lien, le droit, la portée, la politique et les invariants de l’objet avant de lire un reçu ou de muter la scène. L’objet, la révision, le reçu et l’attribution se confirment ensemble. Un rejeu identique valide retourne la révision initiale et ne génère ni révision ni diffusion supplémentaire. Un contenu différent sous le même identifiant et une perte d’accès sont refusés. Les notifications sortent après le commit et les projections ne contiennent que les changements visibles par leur audience.

## Reconnexion et retrait

Le navigateur reprend à partir d’un instantané autorisé en cas de perte de révision. Une commande non confirmée n’est jamais renvoyée depuis une autre session ou après révocation. Le serveur retire les connexions affectées lors des changements de droit et refuse immédiatement leurs nouvelles demandes. L’ouverture du canal après fermeture n’obtient aucun état. Une échéance affichée localement ne sert pas de preuve du droit.

Si le reçu est perdu, le canevas montre les derniers objets confirmés. Un rejeu explicite conserve la commande et son identifiant. Le journal visiteur et le journal membre suivent la même révision de tableau. Le flux délégué conserve l’ordre et la projection restreinte des deux journaux.
