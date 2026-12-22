# Lot 08 · Personnes, suivi, commentaires, recherche

**But.** [Référence, section 10](../reference-mural.md#10-personnes-commentaires-recherche-plan). Tâches T17 et la moitié de T18.

- Volet Personnes : en ligne, hors ligne, fiche avec rôle. Menus des avatars en bas : suivre, être suivi, rassembler, réactions, curseurs, masquer les curseurs des participants. Bandeaux de suivi et cadre de couleur.
- Volet Commentaires : ouverts et résolus, précédent et suivant, retour à l’objet.
- Recherche : résultats comptés, ‹ ›, remplacement, filtres par type, couleur, étiquette et dernier éditeur, autres objets estompés.
- Les fonctions existent déjà en grande partie (`ParticipantsDialog`, `CommentsPanel`, `PresenceBar`) : garder les données et refaire la présentation dans les volets flottants.

## Relevé des pages publiques, 22 décembre 2026

- **Suivre** : un clic sur l’avatar d’une personne, en bas, la suit ; le survol ouvre un menu qui le propose aussi. Message en bas avec « arrêter ». Faire défiler le canevas arrête le suivi.
- **Être suivi** : depuis son propre avatar. Les autres voient une proposition, qu’ils acceptent ou ferment. La personne suivie voit la liste de ceux qui la suivent, avec « libérer ».
- **Rassembler** : animateurs seulement, depuis son avatar. Chacun voit aussitôt la même vue et peut la quitter. « Prendre la main » les y retient ; « libérer » les rend à leur navigation.
- **Curseurs** : partager le sien, afficher ceux des autres, et pour les animateurs seulement, masquer pour tous ceux des non-animateurs.
- **Commentaire** : clic droit sur un objet ou sur le canevas, ou glissé depuis le panneau Texte. Mention avec @, envoi par Entrée. Il se déplace vers un autre endroit ou un autre objet. Dans le volet : onglet des résolus, flèches précédent et suivant en haut, clic qui amène la vue et ouvre une réponse, coche pour résoudre à côté du nom, ⋮ pour modifier ou supprimer. Un commentaire résolu quitte le canevas.
- **Rechercher** : champ en haut, ‹ › en haut ou flèches du clavier ; filtres par type, couleur, étiquette, dernier éditeur, le nombre d’objets sous chaque choix ; les autres objets s’estompent. Ce qui vient d’un mode privé anonyme n’a pas d’auteur.
- Non décrit : le contenu exact du volet Personnes, les bandeaux au pixel près, le téléphone, « remplacer ».

## Plan

**Cadre commun.** `src/board-panels/BoardPanel.tsx` : titre, fermeture, Échap, mêmes classes qu’avant. Un seul volet à la fois.

**A. Personnes et suivi** (`PeoplePanel`, `PresenceBar`, `FollowBar`, `server/follow-control.mjs`)

- Volet : « En ligne » (soi d’abord), « Hors ligne », recherche au-delà de sept personnes. Un clic déplie la fiche : rôle en toutes lettres, suivre, amener ici. Aucune activité par personne : ni saisie, ni nombre de notes, ni dernière action.
- Messages : `focus-request` reçoit `mode` (`ask`, `gather`) ; `follow-release`, `follow-hold`, `cursor-policy` ; réponses `followers`, `follow-hold`, `cursor-policy`, `follow-ended` avec sa raison. Négociés par `followControls`. Rien n’est écrit en base : l’état vit avec la salle.
- Droits : demander à être suivi, éditeurs, comme aujourd’hui ; rassembler, retenir, masquer les curseurs, `canAnimate(role)`, propriétaire seul tant que le lot 14 n’ouvre pas le rôle ; libérer, la personne suivie. Le serveur vérifie tout et n’envoie plus les curseurs masqués.
- Une vue retenue est rendue dès que l’animateur part, libère, perd sa connexion vingt secondes, reste dix minutes sans un geste, ou qu’un mode privé, un vote, une présentation ou des groupes commencent. Un mode privé et un vote arrêtent aussi les suivis ordinaires, et n’en laissent pas commencer.

**B. Commentaires** (`CommentsPanel`, `CommentCard`, `server/comment-places.mjs`)

- Un commentaire se pose sur un objet ou à un point libre. Le point tient dans `comments.object_id`, sous la forme `canvas-point_<x>_<y>` ; aucun changement de schéma. L’API l’expose en `position` et laisse `objectId` vide. L’image `856a63a` montre ce commentaire dans son volet, sans place, et sait y répondre. Négocié par `commentPlaces`.
- Supprimer un objet laisse ses fils au point où leur pastille était dessinée, suivi de l’identifiant de l’objet : annuler les lui rend. Sur la page, la pastille, la carte ouverte et les textes commencés ne bougent pas.
- Déplacer un fil : son auteur ou un éditeur, avec la version attendue ; les réponses suivent.
- Bulle sur le canevas avec les initiales ; un clic ouvre le fil sur place, avec réponse, coche et ⋮.
- Mode commentaire : icône après Texte ou touche C. Aperçu du fil au survol et au clavier. Fil précédent et suivant sur la carte, dans l’ordre du volet.

**C. Recherche** (`SearchPanel`)

- Les familles de filtres se voient dès l’ouverture, chaque choix avec son nombre ; un second clic l’enlève. ‹ › et le compteur juste sous le champ. La liste des objets reste en dessous pour le clavier et le lecteur d’écran.
- Aucun nouveau calcul d’auteur : le filtre « dernière modification par » garde la lecture existante et son silence sur les manches anonymes.

## Décisions prises en autonomie

| Choix | Autres options | Raison | Pour revenir en arrière |
|---|---|---|---|
| Un clic sur l’avatar d’une autre personne la suit ; le survol, le clic droit, un appui long ou ↑ ouvrent ses options | Garder le clic qui ouvre un menu | C’est le geste de Mural | `activatePerson` dans `PresenceBar.tsx` : ne plus appeler `toggleFollow` |
| « Demander à être suivi » reste ouvert aux éditeurs ; « Rassembler », « Prendre la main » et « Masquer les curseurs » sont réservés à la personne qui anime | Laisser les éditeurs rassembler, comme avant | Règle de Mural ; un éditeur propose, il n’impose plus sa vue | `canAnimate` dans `server/follow-control.mjs`, seul endroit à changer pour le lot 14 |
| « Prendre la main » retient vraiment la vue, sans bouton pour en sortir : ni l’avatar, ni le volet, ni « Présenter », ni un diagramme n’en font sortir ; modifier reste possible, et un geste en cours fige la vue jusqu’à sa fin | Ajouter « Reprendre ma vue » | Mural n’offre pas de sortie. Une retenue oubliée tombe seule : vingt secondes après une connexion coupée, dix minutes après le dernier geste de la personne qui guide | Ajouter un bouton à `FollowBar` : le serveur accepte déjà qu’on cesse de suivre pendant une retenue |
| Une personne qui écrit ou qui a une fenêtre ouverte reçoit une proposition au lieu d’être déplacée | Déplacer tout le monde | Ne jamais faire perdre une saisie ; règle déjà en place | Condition `editing` du message `focus-request` dans `App.tsx` |
| Un mode privé ou un vote arrête tous les suivis, et rien ne reprend avant sa fin | Garder le suivi d’une personne à l’autre pendant un vote | Une vue suivie dirait ce que regarde une personne qui réfléchit ou qui vote | `pausedBy` dans `server/follow-control.mjs` et `pauseFollowing` dans `server/live.mjs` |
| Le masquage des curseurs vit avec la salle et tombe trente secondes après le départ de la dernière personne qui anime | L’enregistrer avec le tableau | Aucun changement de schéma ; personne ne reste masqué sans personne pour lever le réglage | `cursorPolicyGrace` dans `server/follow-control.mjs` |
| Le laser reste visible quand les curseurs sont masqués | Le masquer aussi | Montrer au laser est un geste voulu | `cursorHidden` à tester aussi pour les traits de laser |
| Le volet Personnes montre nom, rôle et présence, jamais une adresse ni une activité | Montrer l’adresse aux propriétaires | Mural n’en dit rien ; les accès détaillés sont dans « Partager » | `panelPeople` dans `App.tsx` |
| Le survol d’une réaction de post-it nomme les personnes à tout membre du tableau | Garder les seuls compteurs, comme le voulait la spec 016 | Mural le montre. Les noms ne partent qu’à la demande, jamais pendant un mode privé, et la palette prévient avant de réagir | `MONAPP_STICKY_REACTION_NAMES=0` ferme l’annonce et la lecture, sans changer le code |
| Un post-it révélé sans auteur garde ses nombres, sans aucun nom | Nommer comme ailleurs | Dans un petit groupe, la seule personne absente des réactions serait celle qui a écrit | `anonymousNote` dans `server/sticky-reactions.mjs` |
| Une personne partie, suspendue ou devenue lectrice est comptée, pas nommée | Nommer tous ceux qui ont réagi | Elle ne pourrait plus retirer sa réaction | Jointure `board_members` de la requête `names`, même fichier |
| Les visiteurs ne sont ni rassemblés ni comptés ici | Les inclure | Leur canal est à part et son option reste fermée | Lot 11 |
| Une pastille par fil, au bord droit de son objet ; plusieurs fils s’y empilent | Une pastille par objet, comme avant ; la pastille au point exact du clic sur l’objet | Chaque fil se lit et se déplace seul. Un point propre à l’objet demanderait une colonne | `layoutCommentPins` dans `src/board-panels/comment-pin-layout.ts` |
| Le vide d’une zone est un point libre : le fil ne suit pas la zone | Attacher le fil à la zone | Le clic désigne un endroit, pas la zone entière ; un clic sur le bord ou le titre de la zone l’y attache | `aimComment` dans `src/Canvas.tsx` |
| C bref, sans tracé ni sélection, passe au mode commentaire ; C tenu avec un tracé relie toujours | Retirer la liaison tenue ; décider selon la durée de l’appui | Mural réserve C au commentaire, l’application avait déjà la liaison. Seule l’absence de tracé compte, sans seuil de temps | `toggleCommentTool` dans `src/Canvas.tsx` |
| Avec un objet sélectionné, C n’entre pas en mode commentaire, pour un commentateur aussi ; l’icône reste possible | Commenter aussitôt l’objet sélectionné | Dans un post-it, une forme ou un texte, la lettre s’écrit (lot 20) | Condition `selectedIds.length` de `toggleCommentTool` et du raccourci de `src/App.tsx` |
| L’outil rend la sélection dès que la bulle s’ouvre | Rester en mode commentaire | Même règle que les autres outils de création | Effet qui suit `useBoardComments` dans `src/App.tsx` |
| Entrée envoie un commentaire, Maj+Entrée va à la ligne ; Échap ferme et garde le texte en brouillon | Envoyer avec un bouton seulement | Geste de Mural, sans perte de saisie | `sendWithEnter` dans `src/board-panels/CommentForm.tsx` |
| L’aperçu d’un fil s’ouvre après un quart de seconde de survol, ou aussitôt au clavier ; un clic dessus ouvre le fil | Garder l’infobulle du navigateur ; ouvrir la carte au survol | Note de version Mural du 3 décembre 2026. Traverser une pastille n’affiche rien | `previewDelay` dans `src/board-panels/CommentPins.tsx` |
| Depuis le volet et la carte, les touches seules sont retenues ; Annuler, Copier et Rechercher agissent sur le tableau. Un champ garde son propre Annuler | Tout retenir | Même règle que le volet Personnes | `blockShortcuts` dans `src/App.tsx`, `data-block-canvas-shortcuts` dans `CommentCard.tsx` |
| Au toucher, une pastille se tient un instant avant de se glisser et ⋮ propose « Déplacer » | Glisser aussitôt | Un balayage ne doit pas déplacer un fil | `touchHold` dans `src/board-panels/CommentPins.tsx` |
| Un objet supprimé laisse ses fils à leur place, réponses et fils résolus compris ; annuler les lui rend, sauf ceux qu’une personne a déplacés entre-temps | Supprimer les fils avec l’objet ; les garder sans place, comme avant | Les pages publiques de Mural ne disent rien de ce cas ; une discussion ne disparaît pas avec un post-it | Retirer l’appel `objectThreads.leave` de `server/store.mjs` |
| Déplacer un fil n’entre pas dans l’historique d’annulation | L’y ajouter | L’historique ne porte que les objets du tableau ; le fil se replace d’un glisser | Aucune donnée à reprendre |

## Résultat

| Tranche | État | Preuves |
|---|---|---|
| A. Personnes, suivi, rassemblement, curseurs (T17) | livrée | `people-follow` (8 parcours à deux ou trois comptes), `board:723`, `canvas-remote-presence`, `tests/product/follow-control.test.mjs` |
| Noms au survol d’une réaction de post-it | livrée | `sticky-reactions` sous les trois moteurs, `sticky-reactions.test.mjs`, `sticky-reaction-names-access.test.mjs` |
| B. Commentaires (moitié de T18) | livrée | `canvas-comment-threads` (9 parcours), `comment-mode` (6), `comment-preview` (3), `comment-deleted-object` (3), `comment-situations` (3), `canvas-comment-pins`, `comment-follows`, `comment-revisions` ; `tests/product/comment-places.test.mjs` (dont la lecture par l’image `856a63a`), `comment-object-threads.test.mjs`, `comment-threads.test.mjs` |
| C. Recherche et remplacement (moitié de T18) | en cours | |

**Défauts trouvés en chemin et corrigés** : un clic pendant qu’une vue guidée bougeait déplaçait l’objet pour tout le monde ; un diagramme ouvert laissait le curseur figé chez les autres ; un éditeur qui rechargeait pendant une retenue n’était pas rassemblé ; une proposition reçue au retour de la connexion disparaissait ; un éditeur guidé pouvait mettre fin à la retenue en lançant une présentation commune.

**À valider par le propriétaire à la recette**

- « Prendre la main » n’offre aucune sortie aux personnes guidées, comme Mural.
- Un éditeur ne peut plus rassembler les autres : il propose sa vue, et seule la personne qui anime rassemble.
- Les réactions déjà posées sur un post-it l’ont été sans que les noms soient visibles. Elles deviennent signées à la mise en service ; la base ne garde pas leur date, elles ne peuvent donc pas être traitées à part. Une page ouverte avant la mise à jour ne prévient pas que les réactions sont signées.
- Mural ne décrit pas le contenu de son volet Personnes. Celui-ci montre nom, rôle et présence.
- La pastille d’un objet se tient à son bord, et non à l’endroit cliqué ; un fil posé dans le vide d’une zone ne suit pas la zone.

**Mesuré** : sur le post-it le plus chargé que le serveur accepte (8 192 réactions de 1 366 personnes), les noms d’une réaction se lisent en 5 ms, ceux des six en 13 ms (médianes, conteneur de développement chargé). La réponse reste sous 3 Ko : vingt noms au plus par réaction.

**Reste**

- Les visiteurs ne sont ni rassemblés ni comptés (lot 11).
- Ouvrir ces commandes aux animateurs qui ne sont pas propriétaires (lot 14, `canAnimate`).
- L’inscription accepte dans un nom des caractères qui inversent le sens d’écriture (`server/auth.mjs`). Les noms des réactions sont isolés à l’affichage ; le refus à l’inscription revient au lot 15.
