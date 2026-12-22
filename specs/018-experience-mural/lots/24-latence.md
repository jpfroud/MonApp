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

À compléter après l’inventaire et la mesure de base.

## Résultat

À remplir.

## Décisions prises en autonomie

- **Retard simulé côté serveur** plutôt que par `context.routeWebSocket` : une option unique, pour les trois moteurs, sans copie des parcours. Autre option : intercepter dans chaque contexte. Retour en arrière : supprimer `scripts/agent/slow-live.mjs` et l’option `SLOW`.
