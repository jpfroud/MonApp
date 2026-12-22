# Lot 24 · Aucune commande perdue quand le serveur répond lentement

**But.** Le résultat d’une suite de commandes est celui d’un réseau instantané, quel que soit le délai du serveur. Ce qui ne peut plus s’appliquer est abandonné avec un message, jamais en silence, jamais sur un autre objet.

**Pour reproduire.** `SLOW=250 scripts/agent/browser-suite.sh [nom…]` : chaque message du direct part 250 ms plus tard, dans l’ordre. Le retard est posé sur les serveurs du parcours (`scripts/agent/slow-live.mjs`), donc sans toucher à l’application ni aux tests, pour les trois moteurs et avec les parcours qui interceptent déjà le direct.

## Cause

Une écriture groupée ou gardée attend la réponse du serveur : son étape d’historique n’existe qu’après elle, car annuler demande la révision confirmée. Dans l’intervalle :

1. `performUndo` et `performRedo` (`src/App.tsx`) rendent la main sans rien dire ; les boutons se grisent puis se rallument à chaque enregistrement.
2. `enqueueOperations` refuse un lot dès qu’un de ses objets est en attente, et une écriture simple si son objet attend un lot : « Attendez la fin de la synchronisation… ».
3. D’autres commandes se désactivent ou disparaissent parce que l’objet affiché n’est pas encore l’objet confirmé.
4. Même la réponse traitée, l’écran a une image de retard : une commande lue dans cet intervalle part de l’ancien état.

À 5 ms de délai, personne ne le voit. À 250 ms, une personne rapide perd une commande sur deux.

## Commandes perdues

Relevé dans le code, à `0c4c1d1d`. « Silence » : aucun message. « Retirée » : la ligne du menu disparaît.

| Commande | Pendant un enregistrement |
|---|---|
| Annuler, Rétablir | Silence ; boutons grisés |
| Supprimer, coller un style, grouper, aligner, premier et arrière-plan | Message |
| Flèches sur un groupe ou une zone | Message à chaque appui |
| Verrouiller : un objet, une sélection | Silence ; ligne retirée |
| « Seuls les animateurs » sur une sélection | Message, ou silence à la fin |
| Avancer, reculer d’un niveau ; vider un post-it | Silence ; ligne retirée |
| Dupliquer : tableaux, formes en atelier | Silence, puis message trompeur |
| Dupliquer, copier : textes mis en forme, croquis, grilles | Message |
| Glisser, redimensionner, déposer dans une zone | Message ; silence pour les grilles et plusieurs post-it |
| Tourner, dupliquer en glissant, gommer | Silence |
| Texte simple : titre de zone, carte | Message, et la saisie est perdue |
| Post-it suivant (Tab), forme reliée, lien tiré dans le vide | Silence |
| Réglages de la barre d’objet | Déjà retenus par `useWhenReady`, sauf une vingtaine sans `busy` |

Hors du lot, parce qu’un message le dit déjà et que la fenêtre reste ouverte pour recommencer : cartes, chronologie, table, remplacement de texte, récupération d’une version.

## Invariants

- **I1 Ordre.** Les commandes d’une personne s’appliquent dans l’ordre où elle les a demandées. Une commande retenue retient les suivantes.
- **I2 Une seule fois.** Une commande retenue n’est lancée que lorsque l’état la permet ; elle est calculée à ce moment, et jamais essayée deux fois.
- **I3 Cible.** Une commande vise la sélection vue au moment de la demande. Si la personne en choisit une autre avant qu’elle ne parte, elle est abandonnée. Seule exception : la sélection posée par la commande précédente elle-même (dupliquer deux fois de suite).
- **I4 Annuler ce qu’on a fait.** Chaque `Ctrl+Z` vise une action précise, connue dès l’appui. Si le serveur la refuse, rien n’est annulé à sa place. Une action faite après l’appui n’est jamais visée.
- **I5 Personne d’autre.** Les gardes du serveur et du navigateur restent toutes en place. Un geste retenu n’est pas envoyé si une autre personne a touché l’objet entre-temps.
- **I6 Fin.** Au plus 8 secondes sans progrès, puis abandon annoncé, comme les réglages de la barre.
- **I7 Rien ne ralentit.** Sans attente, une commande part tout de suite, comme aujourd’hui.

## Plan

**P1 · Une file, qui attend au lieu d’essayer.** `src/command-queue.ts`, logique pure testée par `node --test` ; `src/use-command-queue.ts` la branche à React. Une instance par tableau ouvert. Chaque commande dit quand elle est possible, d’après l’état partagé et non d’après un composant qui peut disparaître. La file ne lance que la commande de tête, une seule fois. `enqueueOperations` ne change pas de contrat : il écrit ou il refuse. Les écritures internes (verrous en plusieurs étapes, reprises) ne passent jamais par la file.

**P2 · Trois degrés d’attente.**

| Degré | Condition | Commandes |
|---|---|---|
| Libre | Aucun lot en attente sur les objets visés | Écritures simples, qui s’empilent déjà sans perte |
| Confirmé | Aucune écriture en attente sur les objets visés | Lots, verrous, styles, textes mis en forme |
| Calme | Aucune action de la personne en vol, ni par le direct ni par HTTP | Annuler, rétablir ; niveaux et vidage : aucune écriture du tout |

Une requête HTTP en vol (verrou, conversion, copie, recadrage…), ou une création qui va changer la sélection, fait attendre toute commande de sélection : `Verrouiller` puis `Suppr` ne supprime pas un objet dont le verrou est en route. Une commande retenue attend en plus que la connexion soit prête et que l’écran montre les écritures de la personne ; celles des autres ne comptent pas.

**P3 · Viser la bonne étape.** `historyOrder` numérote déjà chaque action. À l’appui sur `Ctrl+Z`, la file associe l’annulation à la dernière action pas encore visée par une annulation retenue : une commande retenue avant elle, sinon une action en vol (numéros attribués depuis le dernier moment calme et absents de l’historique), sinon une étape déjà inscrite. À son tour, l’annulation vérifie que l’étape du sommet est bien celle-là ; sinon elle est abandonnée avec un message. Les étapes nées après l’appui, d’une création ou d’un texte qui n’attendent pas, sont sautées. Un `Ctrl+Y` retenu se lie de même à l’annulation qui le précède. `historyOrder` n’est pas incrémenté par la file : les tests `historyOrder === order` gardent leur sens. Un verrou en plusieurs étapes compte pour une seule action, numérotée à sa fin.

**P4 · Commandes de la sélection.** Supprimer, dupliquer, coller un style, verrouiller, organiser, vider, flèches, avec leurs entrées de menu et de palette. Chacune garde les identifiants vus à la demande. Les flèches vérifient toutes leurs cibles avant le premier envoi. Les répétitions d’une touche tenue s’additionnent en une écriture ; des appuis distincts restent des étapes distinctes.

**P5 · Gestes au pointeur.** À la frontière du canevas, et là seulement : un déplacement, un redimensionnement ou un dépôt est retenu si son objet attend un lot, ou si une commande est déjà retenue. Il part ensuite avec les valeurs du geste. Avant de l’envoyer, la file vérifie qu’aucune autre personne n’a touché ses objets depuis le geste ; sinon, abandon annoncé. Une garde datée n’est redatée qu’à cette même condition, et jamais pour l’ordre des plans. Une création d’objet seul ne touche à rien d’existant et part tout de suite, comme un texte dont l’objet est libre. Une zone tracée autour d’objets les modifie : elle attend.

**P6 · Barre d’objet.** `useWhenReady` confie ses commandes à la même file : sans cela, deux files ne respecteraient pas I1. L’ouverture d’un panneau ne retient personne. Une commande dont le panneau s’est refermé est abandonnée aussitôt, au lieu de bloquer 8 secondes. Chez un visiteur, la barre crée sa propre file.

**P7 · Boutons et menus.** « Annuler » est actif dès qu’une étape existe ou arrive ; « Rétablir », dès qu’une annulation est inscrite ou en route. Les lignes de menu retirées pendant une attente restent, et passent par la file.

**P8 · Fin d’attente.** Abandon annoncé si l’accès, le mode privé, la présentation ou l’atelier ont changé depuis la demande ; `Suppr` aussi si une fenêtre s’est ouverte, car elle peut en ouvrir une. Hors ligne, rien n’est essayé. Le délai de 8 secondes repart à chaque départ et s’arrête quand l’onglet est masqué. Une commande retenue compte dans l’avertissement de fermeture.

**P9 · Lot 04.** Son raccourci refusé quand l’écran est en retard passe par la file ; pas de second mécanisme.

## Relecture du plan

Première version relue par `enterprise-reviewer` : à ne pas coder en l’état. Le mécanisme « essayer, refuser, réessayer » est abandonné. Seize constats, tous repris :

| Constat | Réponse |
|---|---|
| 1, 2. Les repères `limit` et `newer` perdaient le second `Ctrl+Z`, ou annulaient une autre action | P3 : chaque annulation vise une action précise |
| 3, 4. Retenir dans `enqueueOperations` bloquait les verrous, et répondre « écrit » sans écrire cassait les appelants | P1 et P5 : contrat inchangé, attente à la frontière du canevas |
| 5. Une flèche pouvait agir deux fois | P1 : aucun second essai ; P4 : cibles vérifiées d’abord |
| 6, 7. Refus tardifs, et commandes qui ne refusent rien | P2 : attendre l’issue des actions en vol, HTTP compris |
| 8, 9. Écraser l’écriture d’un autre, redater une garde | P5 : aucun autre auteur depuis le geste, sinon abandon |
| 10. Conditions qui mêlent attente et refus définitif | P2 : l’attente se juge avant, le refus définitif garde son message |
| 11. Une création n’est pas neutre | P5 : objet seul uniquement ; un `Ctrl+Y` ainsi privé de sa pile est annoncé |
| 12, 13. Hors ligne, onglet masqué, fermeture, contexte changé | P8 |
| 14. Commande d’un panneau refermé | P6 |
| 15. 8 secondes, plus court que certaines requêtes | Conservé : c’est la règle demandée. L’action en vol garde ses propres messages |
| 16. Seul le direct était retardé | `SLOW_HTTP` retarde aussi les réponses HTTP, à part pour ne pas changer la mesure de départ |

## Risques

| Risque | Réponse |
|---|---|
| Annuler vise une autre action, ou celle d’un autre | P3 ; l’historique ne contient que les actions de la personne ; gardes du serveur inchangées ; essai au hasard de suites d’actions, réponses lentes et refus comparés à un réseau instantané ; parcours à deux comptes |
| Suppression appliquée à un autre objet | Identifiants comparés à la demande et au départ ; tout changement de sélection abandonne, sauf celui posé par la commande précédente |
| Attente sans fin | 8 secondes sans progrès, puis tout est abandonné et annoncé ; vidage au démontage |
| Tableau très actif : l’écran n’est jamais « à jour » | Seules les écritures de la personne comptent |
| Fonction périmée d’un ancien rendu | La file appelle toujours la fonction du dernier rendu, et seulement si ce rendu contient les écritures et l’historique de la personne |
| Objet glissé qui revient à sa place avant de repartir | Seulement si un lot attendait déjà sur lui ; à regarder à l’écran |
| Conflits avec les autres lots | Fichiers nouveaux ; dans `App.tsx` et `Canvas.tsx`, une ligne par endroit |

## Résultat

À remplir.

## Décisions prises en autonomie

- **Retard simulé côté serveur** plutôt que par `context.routeWebSocket` : une option unique, pour les trois moteurs, sans copie des parcours. Autre option : intercepter dans chaque contexte. Retour en arrière : supprimer `scripts/agent/slow-live.mjs` et l’option `SLOW`.
