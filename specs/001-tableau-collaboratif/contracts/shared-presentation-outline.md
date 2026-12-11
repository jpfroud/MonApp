# Cadrer un post-it pendant une présentation commune

## Parcours prévu

Un animateur lance la présentation commune avec les cadres disponibles. Depuis **Ouvrir le canevas**, il ouvre les repères du plan et choisit **Présenter ce post-it**. Les participants qui ont rejoint la session et dont le client sait traiter la commande cadrent la note dans leur propre vue. L’animateur peut choisir un autre repère ou revenir au cadre courant. Les participants peuvent quitter la présentation ou reprendre leur propre navigation sur le canevas.

Ce parcours dépend du plan de présentation livré par `9c27013`. Il conserve la séquence des cadres comme point de départ de la session et comme source des exports. Le repère sert au cadrage dans l’interlude du canevas. Une session composée uniquement de post-it relève d’une étape ultérieure. [Ajout d’objets au plan dans Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline) · [Suivi volontaire dans Mural](https://support.mural.co/s/article/follow-collaborators)

## Transport et contrôle

- Le client annonce `presentationOutlineFocus=1` avec un compte épinglé, en plus de la capacité du plan. Le serveur annonce sa prise en charge dans l’instantané. Le contrôle apparaît dans l’onglet de l’animateur après confirmation des deux capacités.
- La commande `shared-presentation-outline-focus` contient exactement `type`, `id`, `step`, `draftScope`, `objectId` et `generation`. Elle passe par la limite et les validations du canal de présentation existant. `generation` suit le format des incarnations du plan, y compris les valeurs anciennes signées.
- Le serveur confirme le compte, la session, le SSO, les droits actuels de l’animateur, son onglet de pilotage et le pas de la présentation. Le contrôle est réservé au canevas d’une session active hors atelier privé et hors groupes. En classification restrictive, seul le propriétaire peut déclencher le cadrage commun. Le voile suit la règle actuelle de la présentation.
- Le serveur vérifie dans la même lecture que le repère figure encore dans le plan du tableau, qu’il désigne la génération active et qu’il s’agit d’un post-it autonome, natif et visible. Il refuse les références liées, supprimées, déplacées hors des limites communes ou réutilisées. Il vérifie l’enveloppe visuelle tournée quand la note est orientée.
- Le serveur diffuse d’abord les opérations confirmées du tableau. Pour les clients compatibles dont les droits sont toujours valides, l’état `shared-presentation` du canevas contient une cible facultative `outlineTarget: { id, generation, sourceRevision }` et son pas. Le message transporte des références et une révision. Le client lit la géométrie et le contenu depuis la scène déjà autorisée.
- Les clients historiques reçoivent le même état du canevas que pendant un interlude ordinaire. `frameId`, `index`, `count` et l’ordre des cadres gardent leur sens. Le serveur précédent ignore la capacité et le client masque la commande. La destination n’ajoute ni écriture de scène, ni export, ni événement persistant.

## Cycle de vie du cadrage

À la réception, le client vérifie la session, le pas et la révision confirmée indiquée par le serveur. Il lie l’identité de l’objet confirmée au moment de la réception à la demande de cadrage différée. Il applique chaque demande au plus une fois et abandonne si l’objet, le pas, la session, l’accès ou la vue changent avant l’application. Un client sans scène correspondante reste au canevas, puis peut reprendre depuis un état courant attesté à nouveau. Une nouvelle demande volontaire de l’animateur avance d’un pas. Le rejeu d’un ancien pas reçoit l’état courant.

Le serveur vérifie à nouveau les droits de l’hôte et le repère avant de publier une cible ou de l’envoyer à un client qui rejoint la session. Si le repère est retiré, si la note sort des critères, ou si le passage de main est accepté, il efface la cible. Un retour aux cadres, une révocation ou une suspension d’atelier suit le cycle de vie normal de la présentation et écarte toute consigne en attente. L’ancien hôte perd la capacité de cadrer dès l’acceptation du passage de main.

Les opérations confirmées sur la note et les changements du plan, des limites, des droits ou de la classification déclenchent la relecture pertinente. Les clients compatibles écartent une consigne invalidée même si elle était déjà en attente de rendu. Le texte et le croquis restent pilotés par la scène du tableau. L’affichage de la note et le recentrage ne publient aucun commentaire, quiz, lien ni donnée de source externe.

## Critères d’acceptation

| Cas | Résultat observable |
| --- | --- |
| Animateur et lecteur compatibles, client historique dans la même session | L’hôte choisit le post-it et le lecteur qui suit voit son enveloppe tournée au centre du canevas. L’onglet historique reste dans l’interlude ordinaire. Un membre qui n’a pas rejoint garde sa vue. Aucun objet du tableau ne change. |
| Arrivée tardive et retour aux cadres | Le membre qui rejoint reçoit la cible actuelle seulement si elle est encore valide. Le retour aux cadres retrouve le cadre courant et retire la commande de cadrage. |
| Compte ou onglet incorrect, pas périmé, hôte rétrogradé | Le serveur refuse la commande et ne modifie pas la cible. Les droits retirés empêchent l’émission comme la réception. |
| Atelier privé, groupe, voile ou classification restrictive | Aucun nouveau cadrage inaccessible ne part. Le voile et l’interlude gardent leur comportement existant. |
| Retrait du repère, déplacement hors limites, masquage, passage à un groupe ou une autre forme | La cible active disparaît. Une vue qui attendait la scène ne se recentre pas plus tard. |
| Suppression puis recréation avec le même identifiant | Le repère et les messages en attente de la première génération ne cadrent jamais le nouvel objet. |
| Handoff compatible ou historique | L’offre n’altère pas la vue avant acceptation. Une fois acceptée, la cible est effacée et seul le nouvel animateur peut en choisir une, si sa version et ses droits le permettent. |
| Texte et croquis et référence liée | Le post-it natif reprend ses styles et son croquis habituels. Une copie liée est refusée dans la commande même avec un accès à son original. Le message WS ne contient aucun contenu de note. |
| Sorties et comportement historique | La séquence, les commentaires et quiz de cadres, les archives, le PDF et le PowerPoint passent leurs tests existants. |

## Vérification de l’interlude

- `tests/browser/shared-presentation-outline-focus.spec.mjs` vérifie le cadrage d’une note tournée dans l’interlude avec un animateur, un lecteur qui suit et un lecteur qui choisit de rejoindre après l’invitation. Le retour au cadre et la révision de scène sont contrôlés sur Chromium, Firefox et WebKit.
- `tests/product/shared-presentation-outline-focus.test.mjs` vérifie l’étape, l’incarnation, la compatibilité historique, l’arrivée tardive et l’invalidation après changement des limites, masquage, passage de main ou retrait du plan.
- Le plan commun s’ouvre depuis l’interlude d’une présentation démarrée sur un cadre. Le cadrage demeure une consigne de caméra à durée de vie limitée à la présentation. Le plan local et la séquence des cadres continuent à servir leurs usages propres.
