# Cadrer un repère pendant une présentation commune

## Parcours prévu

Un animateur lance la présentation commune avec les cadres disponibles. Depuis **Ouvrir le canevas**, il ouvre le Plan et choisit **Présenter** sur un post-it ou un paragraphe épinglé. Les participants qui ont rejoint la session et dont le client accepte ce type de cadrage centrent l’objet dans leur propre vue. L’animateur peut choisir un autre repère ou revenir au cadre courant. Les participants peuvent quitter la présentation ou reprendre leur navigation sur le canevas.

Ce parcours dépend du plan de présentation livré par `9c27013`. Il conserve la séquence des cadres comme point de départ de la session et comme source des exports. Le repère sert au cadrage dans l’interlude du canevas. Une session composée uniquement de post-it relève d’une étape ultérieure. [Ajout d’objets au plan dans Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline) · [Suivi volontaire dans Mural](https://support.mural.co/s/article/follow-collaborators)

## Transport et contrôle

- Le client annonce `presentationOutlineFocus=1` avec un compte épinglé, en plus de la capacité du plan. Le serveur annonce sa prise en charge dans l’instantané. Le contrôle apparaît dans l’onglet de l’animateur après confirmation des deux capacités.
- Le cadrage des paragraphes exige en plus `presentationOutlineParagraphs=1` et `presentationOutlineParagraphFocus=1`. Le serveur confirme ces capacités dans l’instantané. Sans elles, le Plan de l’interlude affiche les seuls post-it. Le Plan local continue de suivre sa propre négociation.
- La commande `shared-presentation-outline-focus` vise un post-it. La commande `shared-presentation-outline-paragraph-focus` vise un paragraphe. Chacune contient exactement `type`, `id`, `step`, `draftScope`, `objectId` et `generation`. Elles utilisent la limite et les validations du canal de présentation existant. `generation` suit le format des incarnations du plan, y compris les valeurs signées.
- Le serveur confirme le compte, la session, le SSO, les droits actuels de l’animateur, son onglet de pilotage et le pas de la présentation. Le contrôle est réservé au canevas d’une session active hors atelier privé et hors groupes. En classification restrictive, seul le propriétaire peut déclencher le cadrage commun. Le voile suit la règle actuelle de la présentation.
- Le serveur vérifie dans la même lecture que le repère figure encore dans le Plan du tableau et qu’il désigne le type demandé, la génération active et un objet autonome, natif et visible. Il refuse les références liées, supprimées, déplacées hors des limites communes ou réutilisées. Il vérifie l’enveloppe visuelle tournée quand l’objet est orienté.
- Le serveur diffuse d’abord les opérations confirmées du tableau. Pour les clients compatibles dont les droits sont toujours valides, l’état `shared-presentation` contient la cible facultative `outlineTarget: { id, generation, sourceRevision }` et son pas. Une preuve de paragraphe ajoute uniquement `kind: 'text'`. Le client lit la géométrie et le contenu depuis la scène déjà autorisée.
- Les clients historiques reçoivent l’état de l’interlude sans la preuve qu’ils ne savent pas appliquer, avec le même pas. `frameId`, `index`, `count` et l’ordre des cadres gardent leur sens. Le serveur précédent ignore la capacité paragraphe. Aucun cadrage n’ajoute d’écriture de scène, d’export ou d’événement persistant.

## Cycle de vie du cadrage

À la réception, le client vérifie la session, le pas et la révision confirmée indiquée par le serveur. Il lie l’identité de l’objet confirmée au moment de la réception à la demande de cadrage différée. Il applique chaque demande au plus une fois et abandonne si l’objet, le pas, la session, l’accès ou la vue changent avant l’application. Un client sans scène correspondante reste au canevas, puis peut reprendre depuis un état courant attesté à nouveau. Une nouvelle demande volontaire de l’animateur avance d’un pas. Le rejeu d’un ancien pas reçoit l’état courant.

Le serveur vérifie à nouveau les droits de l’hôte et le repère avant de publier une cible ou de l’envoyer à un client qui rejoint la session. Si le repère est retiré, si l’objet sort des critères, ou si le passage de main est accepté, il efface la cible. Un retour aux cadres, une révocation ou une suspension d’atelier suit le cycle de vie normal de la présentation et écarte tout cadrage en attente. L’ancien hôte perd la capacité de cadrer dès l’acceptation du passage de main.

Les opérations confirmées sur la note et les changements du plan, des limites, des droits ou de la classification déclenchent la relecture pertinente. Les clients compatibles écartent une consigne invalidée même si elle était déjà en attente de rendu. Le texte et le croquis restent pilotés par la scène du tableau. L’affichage de la note et le recentrage ne publient aucun commentaire, quiz, lien ni donnée de source externe.

## Critères d’acceptation

| Cas | Résultat observable |
| --- | --- |
| Animateur et lecteur compatibles, client historique dans la même session | L’hôte choisit le post-it et le lecteur qui suit voit son enveloppe tournée au centre du canevas. L’onglet historique reste dans l’interlude ordinaire. Un membre qui n’a pas rejoint garde sa vue. Aucun objet du tableau ne change. |
| Cadrage de paragraphe avec un lecteur qui ne connaît que les post-it | Le lecteur compatible voit le paragraphe cadré. L’ancien client continue l’interlude au même pas et garde sa caméra. Tous retrouvent le cadre courant lorsque l’animateur revient aux cadres. |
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
- Le même fichier vérifie le paragraphe avec un lecteur compatible et un lecteur dont le client connaît le cadrage des post-it. Pour l’essai sur le vrai client précédent, `CANEVIF_PARAGRAPH_FOCUS_PREVIOUS_DIST` désigne le dossier `dist` construit à `4642c50`.
- `tests/product/shared-presentation-outline-focus.test.mjs` vérifie l’étape, l’incarnation, le type, la compatibilité historique, l’arrivée tardive et l’invalidation après changement des limites, masquage, passage de main ou retrait du plan. Le témoin paragraphe vérifie aussi la révocation d’un lecteur.
- Le plan commun s’ouvre depuis l’interlude d’une présentation démarrée sur un cadre. Le cadrage demeure une consigne de caméra à durée de vie limitée à la présentation. Le plan local et la séquence des cadres continuent à servir leurs usages propres.

## Extension aux zones épinglées

Le même geste **Présenter** doit cadrer une zone du Plan pendant l’interlude. La caméra montre le cadre complet, sans ouvrir de page ni faire naviguer un membre qui n’a pas rejoint la session. Le zoom dépend de la taille de l’écran de chaque participant. Aucun changement de métadonnée, de rôle, de persistance, d’export ou de séquence.

- **CP1** Annoncer et négocier `presentationOutlineFrameFocus=1` avec le compte, le Plan, ses paragraphes, ses cadres et le cadrage des paragraphes. La commande `shared-presentation-outline-frame-focus` a les six mêmes clés que le cadrage de paragraphe. Exposer seulement à ces clients la cible avec `kind: 'frame'`. Sans la capacité, conserver l’interlude et le pas courant sans cadrage de zone. L’animateur n’envoie la commande que si le serveur confirme la capacité.
- **CP2** Réutiliser la vérification du repère épinglé à la génération active, de la révision, du type, des limites, des droits et des conditions d’atelier. Refuser grilles, zones imbriquées, objets liés ou masqués, types incompatibles et zones sans dimensions. Invalider comme les autres cibles lors du retrait, de la disparition, de la modification des accès ou de la fin de l’interlude. Le message ne contient ni enfants ni géométrie.
- **CP3** Montrer à l’animateur les zones admissibles dans les deux vues du Plan. Le lecteur qui a rejoint reste libre de quitter. Vérifier la révision et l’objet reçu, ne pas appliquer un cadrage périmé, préserver le cadre de départ au retour.
- **CP4** Vérifier les cas positifs et négatifs du service, les participants compatibles, les participants historiques, le retour aux cadres et l’absence d’écriture de scène. Revoir séparément les vérifications de droits et de compatibilité.

### Tâches de l’extension

- [x] CP1 et CP2 · Protocole, service et contrôles de génération.
- [x] CP3 · Plan de l’animateur et cadrage des participants.
- [x] CP4 · Revue indépendante et contrôles ciblés.

## Présenter un cadre sous voile

L’animateur prépare l’arrivée d’une étape de la session en choisissant l’œil **Présenter [nom du cadre] sous voile** dans la liste du Plan de l’interlude. L’action **Présenter sous voile** reste accessible dans les menus des repères, y compris en vue tuiles. Le cadre visé est un cadre racine épinglé, déjà présent dans la séquence de cette session. Les personnes qui suivent la présentation passent au cadre sous le voile existant. L’animateur choisit **Révéler la projection** quand le groupe est prêt. La liste précise la portée de la commande sur les personnes qui suivent la présentation commune. La préparation privée d’objets hors de la scène passe par le mode de préparation privée du cadre. La dissimulation progressive en vue ordinaire fait l’objet du [contrat à réaliser](outline-visibility.md). [Révéler des étapes chez Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline)

- **CV1** L’onglet hôte propose l’action quand le serveur annonce sa capacité. L’action vise la génération du cadre épinglé, dans la séquence active, au pas courant. Les contrôles existants de session, d’onglet hôte, de SSO, de portée, de classification et de compatibilité du voile s’appliquent.
- **CV2** La sélection du cadre et son voile sont publiés dans le même pas. La présentation passe en mode cadres. Les commentaires de projection et le cadrage d’interlude cèdent la place au voile. En cas de refus, chacun conserve la vue courante. Une génération remplacée exige une nouvelle action de l’animateur.
- **CV3** Le mécanisme de révélation et le passage de main réutilisent l’état de présentation courant. Une arrivée tardive suit les règles existantes du voile. Les utilisateurs qui n’ont pas rejoint la session conservent leur vue de tableau. Les autres vues et les exports continuent d’appliquer leurs autorisations existantes.

### Plan de réalisation

Ajouter une commande hôte dédiée au-dessus des contrôles du repère de cadre, de la séquence et du voile. La négocier via une capacité serveur. Réutiliser le message de réception de présentation et son pas. La base et le format du tableau continuent à servir les deux versions de l’application.

Vérifier le refus d’une cible de génération différente et la compatibilité serveur précédente avant l’intégration de l’interface. Vérifier ensuite l’action dans le Plan, la projection voilée au premier état reçu, la révélation et la conservation de la scène sur Chromium, Firefox et WebKit.
