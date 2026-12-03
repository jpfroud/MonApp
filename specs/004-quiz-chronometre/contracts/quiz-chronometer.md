# Contrat d’ouverture et de fin de collecte

## Ouverture autorisée

Le point existant POST /api/boards/{boardId}/presentation-quiz reçoit une commande open avec les identifiants de présentation, de cadre et d’étape déjà vérifiés. Les champs actuels id et activity conservent leur schéma. L’entier facultatif durationSeconds est un champ frère de activity. Omettre ce champ signifie **Sans limite**. Une valeur nulle, non numérique, fractionnaire ou hors de 15 à 120 est rejetée. Les démarrages ordinaires de /activities gardent leur schéma actuel.

Le compte épinglé, le contexte de présentation vivant, la portée du tableau et l’identité SSO sont revalidés au moment où la file exécute l’ouverture. Une demande identique du même animateur compare l’identifiant d’activité, les paramètres canoniques et la durée déjà attachée. En cas d’altération de la durée sous le même identifiant, la réponse suit le conflit existant. Une requête arrivée après un changement de cadre ou de session ne prolonge ni ne crée la manche.

## Projections autorisées

Une activité ouverte chronométrée peut inclure timing avec endsAt et serverNow, deux instants UTC en millisecondes. Les activités sans durée et les projections historiques gardent le schéma actuel. Le même bloc est disponible aux personnes dûment autorisées dans la présentation, l’atelier, la vue dédiée des membres et la participation invitée. Le contrôle de session précède la projection.

Le navigateur estime l’échéance à partir du temps restant indiqué par le serveur et de son horloge monotone à la réception. Les réponses suivantes peuvent rapprocher l’estimation d’une même manche. Le serveur décide de la recevabilité au moment du traitement. Une éventuelle latence sur le retour peut retarder l’affichage de zéro sans prolonger la collecte.

Le booléen active conserve la sémantique actuelle de clôture formelle. L’interface combine active et timing pour afficher la fin de la collecte, conserver la possibilité de clôture de l’animateur et empêcher une nouvelle inscription. L’expiration n’ajoute ni solution, ni réponse tierce, ni agrégat, ni information de classement. Le tableau, les archives et les messages WebSocket conservent leurs enveloppes actuelles.

## Réponse et inscription

Les réponses continuent à entrer par POST /api/boards/{boardId}/activities et POST /api/audience/round. Le chemin partagé relit l’activité et les droits dans la transaction. Un rejeu exact de la dernière réponse confirmée, sous les droits actuels, reste une lecture de la confirmation et ne modifie aucune ligne. Après ce cas, un bulletin nouveau ou modifié évalué à l’instant exact ou après l’échéance reçoit un conflit 409 avec un code stable de collecte expirée. Une clôture manuelle garde l’erreur actuelle.

L’inscription continue à utiliser join sur la route de classement. La garde de temps commune intervient avant toute insertion. Un membre déjà inscrit reste inscrit, et son rejeu exact dans le contexte encore autorisé conserve la réponse déjà acquise. Les rejets d’identité et de portée existants gardent la priorité sur la divulgation de l’état du quiz.

Aucune modification de session invitée, de quota, de clôture, de barème ou de publication du classement n’est nécessaire à ce contrat.

## Garde lorsque l’image antérieure est en service

Une garde BEFORE INSERT et une garde BEFORE UPDATE sur chaque table de réponses vérifient la manche chronométrée liée et son échéance. Une garde BEFORE INSERT sur les inscriptions vérifie la manche chronométrée encore ouverte de la même exécution. La contrainte existante d’une activité ouverte par tableau borne cette recherche. Seules les insertions et corrections tardives sont rejetées. Les calculs de score, la clôture, les suppressions de rétention et les autres activités suivent leurs voies actuelles.

Le refus natif annule l’écriture dans son savepoint. Le nouveau serveur traduit exclusivement ce refus en conflit métier et restitue la réponse durable lors de la lecture suivante. L’ancienne image peut émettre son erreur générique sans divulguer la condition. Les tests de compatibilité contrôlent le refus, la conservation de chaque bulletin et le succès de la transaction d’un autre participant autorisé.
