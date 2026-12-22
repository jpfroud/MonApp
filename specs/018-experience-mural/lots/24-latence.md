# Lot 24 · Aucune commande perdue quand le serveur répond lentement

**But.** Le résultat d’une suite de commandes est celui d’un réseau instantané, quel que soit le délai du serveur. Ce qui ne peut plus s’appliquer est abandonné avec un message, jamais en silence, jamais sur un autre objet.

**Pour reproduire.** `SLOW=250 scripts/agent/browser-suite.sh [nom…]` : chaque message du direct part 250 ms plus tard, dans l’ordre. Le retard est posé sur les serveurs du parcours (`scripts/agent/slow-live.mjs`), donc sans toucher à l’application ni aux tests, pour les trois moteurs et avec les parcours qui interceptent déjà le direct.

## Cause

Une écriture groupée ou gardée attend la réponse du serveur : son étape d’historique n’existe qu’après elle, car annuler demande la révision confirmée. Dans l’intervalle :

1. `performUndo` et `performRedo` (`src/App.tsx`) rendent la main sans rien dire ; les boutons se grisent puis se rallument à chaque enregistrement.
2. `enqueueOperations` refuse toute écriture sur un objet dont un lot attend : « Attendez la fin de la synchronisation… ». Un glisser, une flèche, une suppression sont perdus.
3. D’autres commandes se désactivent d’elles-mêmes parce que l’objet affiché n’est pas encore l’objet confirmé : verrouiller, organiser, convertir, déposer dans une grille.
4. Même la réponse traitée, l’écran a une image de retard : une commande lue dans cet intervalle part de l’ancien état.

À 5 ms de délai, personne ne le voit. À 250 ms, une personne rapide perd une commande sur deux.

## Invariants

- **I1 Ordre.** Les commandes d’une personne s’appliquent dans l’ordre où elle les a demandées. Une commande retenue retient les suivantes.
- **I2 Une à la fois.** Une commande retenue part quand la précédente est confirmée ou refusée et que l’écran montre cet état ; elle est recalculée à ce moment, jamais rejouée telle quelle.
- **I3 Cible.** Une commande vise la sélection vue au moment de la demande. Si la personne en choisit une autre avant qu’elle ne parte, elle est abandonnée. Seule exception : la sélection posée par la commande précédente elle-même (dupliquer deux fois de suite).
- **I4 Annuler ce qu’on a fait.** `Ctrl+Z` pressé pendant un enregistrement vise cet enregistrement. S’il est refusé par le serveur, rien n’est annulé à sa place. Une étape plus récente que la demande n’est jamais visée.
- **I5 Personne d’autre.** Les gardes du serveur et du navigateur restent toutes en place ; la file n’en contourne aucune et ne rafraîchit aucune observation périmée.
- **I6 Fin.** Au plus 8 secondes sans progrès, puis abandon annoncé, comme les réglages de la barre.
- **I7 Rien ne ralentit.** Sans attente, une commande part tout de suite, comme aujourd’hui.

## Plan

**P1 · Une seule file.** `src/command-queue.ts`, logique pure testée par `node --test` ; `src/use-command-queue.ts` la branche à React. Une instance par tableau ouvert, dans `BoardEditor`. La barre d’objet lui confie ses propres commandes (`useWhenReady`) au lieu de garder la sienne : sans cela, deux files ne pourraient pas respecter I1. Hors de `BoardEditor` (visiteur), la barre crée la sienne et ne change pas.

**P2 · La commande dit elle-même « pas encore ».** Plutôt que d’écrire à part, pour chaque commande, les conditions où elle peut partir :

- `request(commande)` : si rien n’attend, la commande s’essaie tout de suite ; sinon elle prend rang.
- Les endroits qui refusent aujourd’hui à cause d’une écriture en attente appellent `notYet(message)`. Pendant un essai, la file garde la commande en tête et la réessaie ; hors de la file, le message s’affiche comme avant.
- Règle : un refus « pas encore » précède tout effet. Une commande essayée deux fois n’agit qu’une fois.
- Un nouvel essai a lieu après un rendu, quand une écriture de la personne a abouti ou que l’écran a rattrapé l’état. Les messages des autres participants ne relancent ni ne bloquent rien.

**P3 · Annuler et rétablir.** La garde muette des deux fonctions devient `notYet`, de même que celles des étapes spéciales (ordre des plans, recadrage, protection). À la demande, on retient deux repères :

- `limit`, dernier numéro d’ordre attribué : une étape plus récente n’est jamais visée ;
- `newer`, dernier numéro déjà réglé, si une action de la personne est encore en vol : l’étape à annuler doit être plus récente. Sinon l’action a été refusée, et la demande est abandonnée au lieu d’annuler une étape plus ancienne.

Si une annulation retenue est abandonnée, les annulations et rétablissements demandés après elle le sont aussi, avec un seul message : ils comptaient sur elle.

**P4 · Commandes de la sélection** : supprimer, dupliquer, coller un style, verrouiller, organiser, flèches, et leurs entrées de menu et de palette. Chacune garde les identifiants vus à la demande. Une sélection posée par la commande précédente la suit ; toute autre la fait abandonner. Une flèche garde un écart, pas une position : les appuis d’une touche tenue s’additionnent en une seule écriture.

**P5 · Gestes au pointeur.** `enqueueOperations` retient l’écriture d’un geste au lieu de la refuser quand un lot attend sur les mêmes objets, ou quand une commande est déjà retenue. Une création passe tout de suite : elle ne touche aucun objet existant, et sa saisie ne doit pas attendre. Une garde datée (`observedRevision`) n’est redatée que si l’objet confirmé est, champ par champ, celui que la personne voyait ; sinon l’écriture est abandonnée.

**P6 · Boutons.** « Annuler » et « Rétablir » restent actifs pendant un enregistrement dès qu’il y a ou va y avoir une étape. Ils ne se grisent que s’il n’y a rien à annuler.

**P7 · Lot 04.** Son raccourci refusé quand l’écran est en retard passe par `notYet` ; pas de second mécanisme.

## Risques

| Risque | Réponse |
|---|---|
| Une commande essayée deux fois agit deux fois | Refus avant tout effet, vérifié à chaque endroit ; test unitaire et comptage des révisions dans les parcours |
| Annuler vise une autre action, ou celle d’un autre | `limit` et `newer` ; l’historique ne contient que les actions de la personne ; gardes du serveur inchangées ; parcours à deux comptes |
| Suppression appliquée à un autre objet | Identifiants comparés à la demande et au départ ; tout changement de sélection abandonne, sauf celui posé par la commande précédente |
| Attente sans fin | 8 secondes sans progrès, puis tout est abandonné et annoncé ; vidage au démontage |
| Tableau très actif : l’écran n’est jamais « à jour » | Seules les écritures de la personne comptent |
| Fonction périmée d’un ancien rendu | Le départ a lieu dans un effet, après rendu ; un compteur dit si l’historique affiché est le dernier |
| Objet qui revient à sa place puis repart pendant une attente | Moins d’un aller-retour, seulement si un lot attendait déjà sur lui ; à regarder à l’écran |
| Conflits avec les autres lots | Fichiers nouveaux ; dans `App.tsx` et `Canvas.tsx`, une ligne par endroit |

## Résultat

À remplir.

## Décisions prises en autonomie

- **Retard simulé côté serveur** plutôt que par `context.routeWebSocket` : une option unique, pour les trois moteurs, sans copie des parcours. Autre option : intercepter dans chaque contexte. Retour en arrière : supprimer `scripts/agent/slow-live.mjs` et l’option `SLOW`.
