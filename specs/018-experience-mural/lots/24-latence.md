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
- **I5 Personne d’autre.** Les gardes du serveur et du navigateur restent toutes en place. Un geste retenu, une annulation ou un rétablissement ne part pas si une autre personne a touché l’objet entre-temps.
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

Annuler un déplacement simple reste immédiat, même hors ligne. Pour une étape gardée (lot, verrou, grille, conversion, texte mis en forme), annuler et rétablir attendent aussi que plus rien ne soit en vol et que l’état reçu soit au moins aussi récent qu’elle : la réponse HTTP arrive avant le message du direct.

Une requête HTTP en vol (verrou, conversion, copie, recadrage…), ou une création qui va changer la sélection, fait attendre toute commande de sélection : `Verrouiller` puis `Suppr` ne supprime pas un objet dont le verrou est en route. Une commande retenue attend en plus que la connexion soit prête et que l’écran montre les écritures de la personne ; celles des autres ne comptent pas.

**P3 · Viser la bonne étape.** `historyOrder` numérote déjà chaque action. Depuis le dernier moment calme, la file retient les actions dans l’ordre de leurs demandes, avec les numéros qu’elles ont pris. À son tour, une annulation défait l’étape de la dernière action demandée avant elle et que rien n’a encore défaite. Si cette action n’a pas été enregistrée, l’annulation est abandonnée avec un message. Une étape née après l’appui n’est jamais touchée. Un `Ctrl+Y` retenu se lie de même à la dernière annulation.

- Une action qui lit, attend ou écrit plusieurs fois avant de prendre son numéro (niveau de verrou, copie de tableau, libellé, texte dont la couleur s’enregistre) se déclare dès la demande, puis donne son numéro. Elle compte pour une seule étape.
- La file n’incrémente pas `historyOrder` : les tests `historyOrder === order` gardent leur sens.
- Mode privé : la pile se choisit à l’appui ; défaire un post-it privé est local et immédiat.
- Tout est confirmé : l’annulation suit l’ordre de l’historique, comme aujourd’hui.

**P4 · Commandes de la sélection.** Supprimer, dupliquer, coller un style, verrouiller, organiser, vider, flèches, avec leurs entrées de menu et de palette. Chacune garde les identifiants vus à la demande. Les flèches vérifient toutes leurs cibles avant le premier envoi. Les répétitions d’une touche tenue s’additionnent en une écriture ; des appuis distincts restent des étapes distinctes.

**P5 · Gestes au pointeur.** À la frontière du canevas, et là seulement : un déplacement, un redimensionnement ou un dépôt est retenu si son objet attend un lot, ou si une commande est déjà retenue. Il part ensuite avec les valeurs du geste. Avant de l’envoyer, la file vérifie qu’aucune autre personne n’a touché ses objets depuis le geste ; sinon, abandon annoncé. Même abandon à chaque trou de révision et à chaque instantané différent, après une reconnexion par exemple : l’auteur des changements y est inconnu. Une garde datée n’est redatée qu’à cette même condition, et jamais pour l’ordre des plans. Une création d’objet seul ne touche à rien d’existant et part tout de suite, comme un texte dont l’objet est libre. Une zone tracée autour d’objets les modifie : elle attend.

**P6 · Barre d’objet.** `useWhenReady` confie ses commandes à la même file : sans cela, deux files ne respecteraient pas I1. L’ouverture d’un panneau ne retient personne. Une commande dont le panneau s’est refermé est abandonnée aussitôt, au lieu de bloquer 8 secondes. Chez un visiteur, la barre crée sa propre file.

**P7 · Boutons et menus.** « Annuler » est actif dès qu’une étape existe ou arrive ; « Rétablir », dès qu’une annulation est inscrite ou en route. Les lignes de menu retirées pendant une attente restent, et passent par la file.

**P8 · Fin d’attente.** Abandon annoncé si l’accès, le mode privé, la présentation ou l’atelier ont changé depuis la demande ; `Suppr` aussi si une fenêtre s’est ouverte, car elle peut en ouvrir une. Hors ligne, rien n’est essayé. Le délai de 8 secondes repart à chaque départ et s’arrête quand l’onglet est masqué. Une commande retenue compte dans l’avertissement de fermeture.

**P9 · Lot 04.** Son raccourci refusé quand l’écran est en retard passe par la file, qui reprend aussi son rattrapage d’affichage ; pas de second mécanisme.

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

Seconde version : quatre défauts bloquants, fermés par des règles ajoutées sans refaire le plan, et deux mineurs.

| Constat | Réponse |
|---|---|
| Une action demandée avant l’appui peut prendre son numéro après lui : l’annulation la prenait pour une action ultérieure | P3 : elle se déclare à la demande |
| Mode privé : la pile était choisie au départ de la commande | P3 : choisie à l’appui |
| « Calme » trop étroit : `Ctrl+Z` puis `Ctrl+Y` sur un verrou, une grille ou une conversion restait muet | P2 : rien en vol, et un état aussi récent que l’étape |
| Après une reconnexion, l’instantané ne dit pas qui a modifié quoi | P5 : gestes retenus abandonnés |
| Un numéro déjà refusé ne doit pas être visé | P3 : le refus est transmis à la file |
| Des objets libres déplacés ensemble prennent un numéro chacun | P3 : défaits un par un, comme aujourd’hui |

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

## Mesure de départ

Suite Chromium entière à 250 ms, sans correction, à `7b23d29d` : 1 213 réussis, 61 échecs, 4 non applicables, 30 minutes. Le lot 02 en comptait 72 avec son propre retard, posé dans le navigateur.

- **Commandes perdues** : l’essentiel, soit annuler et rétablir, glisser, flèches, touches et lignes de menu.
- **Le parcours agit sur une page pas encore à jour.** Il lit le serveur, puis agit dans une page qui n’a pas reçu l’information : aucune application ne peut passer. `connection-labels:22`, `mind-map-branch-style:9`, `canvas-sticky-resize:121`, `auto-grid-next:248`.
- **À analyser** : `table-cells:280`, `canvas-sticky-appearance:139`, `sticky-palette:320`, `voting:363`, `organization-visitor-policy:37`, `visitor-tags-history:159`.

## Résultat

Livré le 23 décembre 2026.

**Ce que la personne voit de nouveau**

- `Ctrl+Z` et `Ctrl+Y` pressés pendant un enregistrement s'appliquent dans l'ordre, dès la réponse du serveur. Trois appuis rapides annulent trois étapes.
- Supprimer, dupliquer, coller un style, verrouiller, grouper, aligner et déplacer attendent leur tour au lieu d'être ignorés.
- Une commande devenue impossible est abandonnée avec un message. Un texte qui ne peut pas être enregistré est rendu à son auteur.
- Annuler et Rétablir ne clignotent plus. Les lignes d'un menu ouvert ne bougent plus quand le serveur répond.

### Contrôles

| Contrôle, sur le code livré | Résultat |
|---|---|
| Types, construction | Réussis |
| Suite produit complète | 2 662 réussis, 0 échec, 63 sans objet ici |
| Chromium sans retard, 15 fichiers : le lot, tableaux, images, copie avec Alt | 137 réussis, 0 échec |
| Chromium à 250 ms, 8 fichiers : le lot, tableaux, recadrage | 80 réussis, 0 échec |

Aux deux fusions précédentes, toujours sous Chromium : 748 réussis sur 749 sans retard, 219 sur 220 à 250 ms. Les deux échecs existent aussi sans ce lot :

- `shortcuts-panel:189`, sans retard : `Ctrl+C` sur un bloc de code copie « Sélection Canevif : 1 objet » au lieu du code (`src/clipboard-exchange.ts`) ;
- `grid-area-others:120`, à 250 ms.

Avant les quatre dernières fusions, Firefox et WebKit à 250 ms sur les quatre `slow-*` et `commands-after-move` : 97 réussis sur 98. L'échec venait du parcours `slow-shared`, corrigé puis rejoué cinq fois dans les trois moteurs, sans échec.

**Pas rejoué sur le code livré :** Firefox, WebKit et la suite navigateur entière, que la CI joue ; 800 ms ; les 72 scénarios d'origine un par un. **Pas relu par un tiers :** les conflits des cinq dernières fusions (`src/App.tsx`, `src/Canvas.tsx`, `src/frame-layout.ts`, `src/table-cells/TableCellLayer.tsx`).

### Scénarios existants modifiés

Tous vérifiaient l'ancien refus : `canvas-context-menu:493`, `canvas-selection-formatting:169`, `facilitator-lock-batches:468`, `text-resize:225`, `canvas-selection-drag:325`, `content-library:1151`. Ce dernier vérifie maintenant que le second `Ctrl+Z` attend, puis s'applique, et que deux rétablissements ramènent tout. `facilitator-lock-batches` « après deux rétablissements » est devenu plus strict. Le lot 02 comptait sept échecs dans `facilitator-lock-batches`, ma mesure de départ six (376, 396, 415, 507, 533, 573) : je ne sais pas lequel est le septième.

### Seconde tranche : constats de relecture et échecs à 250 ms

**Ce que la personne voit de nouveau**

- Un contenu de bibliothèque, un collage choisi, plusieurs images déposées ou une vidéo arrivent après les commandes déjà demandées. `Suppr` n'est plus abandonné.
- Un post-it écrit dans une zone qu'une autre personne vient de supprimer reste une seule fois sur le tableau, sans fenêtre « Texte non ajouté ».
- « Disposition en grille » attend que les objets de la zone soient enregistrés. Redemandée pendant l'attente, elle ne remet pas la zone en disposition libre.
- La page d'un PDF, un regroupement ou une vidéo qui arrive tard ne prend plus la place de ce que la personne a choisi depuis.
- « Remplacer » et « Tout remplacer » attendent la fin du remplacement en cours. Ils étaient ignorés sans un mot.
- « Mettre en forme la cellule » apparaît même si la cellule a été choisie avant l'arrivée des types de colonnes. Il fallait quitter la cellule et y revenir.

**Échecs à 250 ms.** Deux étaient des commandes perdues, corrigées dans le code : `search-panel:51` et `content-library:434`. Les autres parcours agissaient avant que leur page ait reçu l'information. Ils attendent maintenant ce que la page a reçu, sans assertion retirée : `followBoard` dans `tests/browser/support.mjs`, `undoReady`, `redoReady` ou l'élément visible.

| Contrôle de la seconde tranche | Résultat |
|---|---|
| Types, construction, suite produit, sur le code poussé | 2 758 réussis, 0 échec, 63 sans objet ici |
| Sur le code poussé : 12 fichiers sous Chromium, dont `slow-results` et `board-files`, puis 3 de plus | Réussis ; deux essais comparaient la vue publiée à l'identique, alors que le lot 27 y ajoute la taille de l'écran : adaptés |
| Sur le code poussé, Firefox et WebKit : `slow-results`, `table-rich-cell`, `auto-grid-next`, `auto-grid-create` | 23 réussis dans chaque moteur |
| Avant la dernière fusion, 22 fichiers sous les trois moteurs | Réussis, sauf `auto-grid-next`, même cause, corrigé puis rejoué |
| 250 ms, toutes les réponses retardées, 16 fichiers, avant les fusions | 134 réussis, 0 échec, 1 sans objet |
| 250 ms, 8 fichiers, avant la dernière fusion | 100 réussis ; `auto-grid-next` en échec pour la même cause, pas rejoué avec retard ensuite |
| Volet de recherche regardé à 1440 et 390 px | Le motif d'abandon était recouvert par « Texte remplacé. » : corrigé |

Chaque essai neuf de cette tranche échoue sans sa correction, sauf ceux ajoutés après la relecture (« une vidéo retenue », double demande de grille et de remplacement), pas rejoués sur l'ancien code. `content-library:820` échouait aussi sans retard, avant ce travail : corrigé.

Relecture indépendante : deux constats importants (vidéo qui prenait la sélection ou se posait deux fois, disposition inversée par une double demande) et trois mineurs, tous corrigés. **Pas relu par un tiers :** ces corrections et les conflits des trois fusions suivantes, dont la pose des pages d'un PDF refaite par le lot 37. **Pas rejoué :** la suite navigateur entière, laissée à la CI, et 800 ms.

### Deux défauts ajoutés par la session parente

- **Une bascule faisait l'inverse de ce que le bouton annonçait** (`facilitator-lock:231`). L'appui figeait bien l'action, mais si le clic devait attendre, la file relançait celle du dernier affichage. Un verrou posé pendant l'appui était donc levé. Le clic garde maintenant le verrou vu à l'appui, et le serveur explique le refus. Même défaut corrigé sur Gras, les décorations, les listes et les titres : la commande est abandonnée avec un message.
- **Un tableau de plus de 8 Mo ne s'ouvrait plus, pour personne.** Le serveur coupe un client qui a plus de 8 Mo en attente, et comptait comme retard le contenu complet qu'il venait de lui envoyer. La page se reconnectait sans fin. Un contenu complet, un seul à la fois, ne compte plus tant qu'il part ; un client qui ne lit plus est toujours coupé (`tests/product/live-heavy-board.test.mjs`).

Une relecture de sécurité indépendante a trouvé trois défauts dans la première version : des contenus complets pouvaient s'empiler sans borne, un verrou posé par une autre personne pendant l'attente était encore levé, et la taille était comptée dans une autre unité que celle du tampon. Les trois sont corrigés, les deux premiers avec un essai ; ces reprises n'ont pas été relues.

En essayant ces reprises, un clic perdu est apparu : si le serveur confirmait un déplacement pendant l'appui sur « Verrouiller la sélection », le relâchement ne faisait rien et ne disait rien. L'état affiché au relâchement décide maintenant. Les autres boutons n'ont pas été examinés pour ce cas précis.

Contrôles de cette tranche, sans délai ajouté : `slow-results` et `facilitator-lock` sous trois navigateurs, 33 réussis chacun ; les fichiers voisins (`slow-commands`, `slow-menus`, `slow-shared`, `facilitator-lock-batches`, `canvas-selection-formatting`, `canvas-context-menu`) sous Chromium seulement, sans échec.

Essayé avec 50 images de 300 Ko, 15 Mo : le tableau s'ouvre en deux secondes environ et reste « En direct ». Sur un lien très lent, une autre limite demeure : sans réponse pendant 75 secondes, le serveur coupe. 15 Mo demandent donc au moins 1,6 Mbit/s.

### Limites connues

- Une commande partie avant que la page reçoive le changement d'une autre personne garde la règle d'avant : le dernier écrit l'emporte.
- Annuler une suppression rend l'objet tel que la personne le voyait. Un changement d'une autre personne, enregistré juste avant la suppression mais pas encore reçu, manque alors (`object-destination:145`).
- Une flèche sur des objets verrouillés, pendant qu'une autre commande attend, est retenue puis annoncée impossible, au lieu de déplacer la vue.
- Glisser un objet encore affiché comme verrouillé n'est pas retenu. Un redimensionnement au clavier retenu ne se voit pas avant son départ. L'objet visé par un bout de ligne n'est pas surveillé.
- Écrire juste après une duplication retenue ouvre l'original.
- Une ligne de tableau remplacée d'un coup par une autre, avec des cellules identiques ailleurs, reste ambiguë.
- `SLOW` ne retarde que ce qui va du serveur vers la page.

## Décisions prises en autonomie

Retour en arrière commun : `git revert` des commits « Lot 24 ». La dernière colonne dit où changer un seul choix.

| Choix | Autre option | Raison | Où le changer |
|---|---|---|---|
| Retard posé sur les serveurs d’essai : `SLOW`, et `SLOW_HTTP` pour les réponses | Intercepter le direct dans chaque navigateur | Une option unique pour les trois moteurs, sans toucher aux parcours | `scripts/agent/slow-live.mjs` |
| Attendre que l’état permette la commande | L’essayer, puis réessayer si elle est refusée | Une flèche pouvait agir deux fois | `src/command-queue.ts` |
| Une annulation retenue vise l’action faite avant elle ; si celle-ci est refusée, rien d’autre n’est annulé | Défaire la dernière étape au moment du départ | Plus simple, mais capable de défaire une autre action | `#aim` |
| Touche tenue : un déplacement, une étape. Appuis distincts : autant d’étapes | Tout réunir | Même résultat que sans attente | `joins` |
| Huit secondes sans progrès | Huit secondes en tout | Cinq commandes d’une seconde aboutissent | `commandPatience` |
| Annuler et Rétablir gardent leur aspect et prennent l’appui, mais se disent indisponibles (`aria-disabled`) le temps d’un enregistrement | Aucun signe | Le lecteur d’écran sait qu’il faut attendre ; les parcours savent quand une écriture est confirmée | `historyAwaited` |
| Un geste retenu reste dessiné là où la personne l’a laissé | Ramener l’objet à sa place, puis le déplacer | Pas de saut à l’écran | `whenWritable` dans `src/Canvas.tsx` |
| Une autre personne a touché l’objet pendant l’attente : geste, verrou, vidage et niveau abandonnés, avec un message | Rejouer par-dessus | Ne jamais écraser son travail | `untouchedRule` |
| Un second onglet du même compte compte comme soi-même | Le traiter comme une autre personne | Le serveur attribue l’écriture au compte | `ForeignChanges` |
| « Déplacer la note » démarre tout de suite, seule l’écriture attend | Retenir l’ouverture du mode | La personne choisit la place pendant l’attente | `startNotePlacement` |
| Les lignes de menu et les boutons de la barre restent en place pendant un enregistrement | Les retirer, comme avant | Rien ne bouge sous le pointeur, et la commande est tenue | `selectionRule` |
| La cellule de tableau ouverte suit sa ligne quand le tableau change de forme | La fermer | Le texte saisi restait sinon sur une autre ligne | `TableCellLayer.tsx` |
| Les cellules ajoutées par Ctrl+clic suivent aussi leurs lignes ; une copie de ligne ou un collage garde la cellule choisie d’avance | Garder les adresses d’avant | `Suppr` viderait ou retirerait autre chose | `awaited` dans `TableCellLayer.tsx` |
| Une zone agrandie, renvoyée sans les objets que l’animation retient, garde son rang | Lui donner un nouveau numéro | Un `Ctrl+Z` pressé entre-temps n’annulerait rien | `enqueueAtomic` |
| Six scénarios modifiés. Ils vérifiaient l’ancien refus | Les garder | Les points 1 et 2 de la demande changent ce comportement | Section Résultat |
| « Monter », « Descendre » et « Retirer de la zone », dans une grille, restent indisponibles pendant leur écriture | Les retenir aussi | Un parcours existant vérifie cette attente, visible sur le bouton | `moveGridNote` |
| Un texte saisi qui ne peut pas être enregistré revient dans la fenêtre « Texte non ajouté » du lot 14 | Un message de quelques secondes | Le texte serait perdu | `returnTypedText` |
| Un réglage de la barre qui inverse ce que l'écran montre (gras, titre, verrou) est abandonné si une autre personne vient de toucher l'objet | L'appliquer | Il ferait l'inverse de ce que la personne voulait | `toggles` dans `ObjectBar.tsx` |
| L'écart et la taille de plusieurs objets partent sans attendre, sauf en un seul lot | Tout retenir | Même comportement que sans retard | `confirmed` dans `src/Canvas.tsx` |
| Un objet posé là où était une zone dont le déplacement attend y reste ; posé là où elle s'affiche, il part avec elle | Adopter les deux | C'est ce que la personne voit | `known` dans `src/frame-layout.ts` |
| Le résultat d'une création n'est sélectionné que si la personne n'a rien choisi depuis | Toujours le sélectionner | Une commande suivante viserait un autre objet | `still`, `follow` |
| Une copie avec Alt demandée pendant un enregistrement se fait ensuite, sauf si une autre personne touche l’original. Sans rien en route, tout changement l’arrête, même depuis un autre onglet du même compte | La refuser pendant un enregistrement, comme le lot 29 | Point 2 de la demande | `prepareObjectDragCopy` |
| Pas d'affichage anticipé pour les styles, duplications et vidages | Les afficher avant la réponse | Le serveur peut les refuser, et le lot serait bien plus large | `enqueueOperations` |
| « Rien à annuler » n'est jamais remplacé par une autre annulation ; une commande sans effet le dit | Rester muet | Point 3 de la demande | `unable`, `refused` |
| Un second `Ctrl+Z` pendant le retrait d'un contenu de la bibliothèque est retenu, puis défait l'étape d'avant | L'ignorer, comme le lot 19 | Point 1 de la demande | `content-library:1151` |
| Le retrait d'un contenu n'attend pas dans la file ses propres changements : il les attend, le dit et propose de réessayer | L'attente muette de la file | Le message du lot 19 est plus clair | `historyReady` |
| Échap ou un clic dans le vide compte comme un choix, même si rien n'était sélectionné | Sélectionner le résultat à son arrivée | La touche suivante viserait un objet que la personne ne regarde pas | `chooseNothing` |
| Une étape « Zone seule » est rejouée même si une autre personne a déplacé son contenu | L'abandonner | Le lot 09 suit déjà les objets là où ils sont | `stepOvertaken` |
| Les Étiquettes restent dans le menu pendant un enregistrement | Les retirer, comme avant | Le menu sautait d'une ligne sous le pointeur ; le volet attend déjà son tour | `contextActions` |
| La file affiche aussitôt les changements de la personne elle-même, et attend de montrer ceux des autres | Garder le rattrapage du lot 04 à côté de la file | Un seul mécanisme, comme demandé | `catchUp` |
| Un collage choisi puis abandonné après une attente revient dans sa fenêtre, avec le motif, sauf si l'accès ou le mode du tableau a changé | Un simple message | Le contenu collé serait à recopier | `applyExternalPaste` |
| Le bouton de disposition demande « grille » ou « libre », et ne fait rien si c'est déjà le cas | Inverser l'état du moment | Deux demandes, ou celle d'une autre personne, se défaisaient | `changeAreaLayout` |
| « Tout remplacer » retenu est abandonné si la recherche ou le texte de remplacement change entre-temps | L'appliquer avec les nouvelles valeurs | La personne n'a pas demandé ce remplacement-là | `replaceSettled` |
| La fenêtre des fichiers se ferme dès « Placer », même si la vidéo attend | La fermer à la pose | Un second clic posait une seconde vidéo | `onPlaceFile` |
| Une bascule retenue garde ce que la personne voyait à l'appui | La recalculer au départ | Elle ferait l'inverse du bouton | `seenLock`, `pressed` dans `ObjectBar.tsx` |
| Le contenu complet ne compte pas dans le retard d'un client | Relever la limite de 8 Mo | Une limite plus haute déplace le défaut et protège moins la mémoire du serveur | `lagging` dans `server/live.mjs` |

## Reprise

La demande est livrée. Restent, sans bloquer :

1. `object-destination:145` (« Limites connues ») : pendant qu'une suppression attend sa réponse, reporter dans son annulation le changement reçu d'une autre personne.
2. Les 42 fichiers des 72 scénarios à 800 ms, jamais rejoués.
3. La relecture des conflits des cinq fusions de la première tranche, dans l'ordre des fichiers cités sous « Contrôles ».

Suppression et historique sont touchés : une validation humaine reste requise avant la fusion de la PR.

### Pour le lot 13

Les étiquettes rapides refusent encore pendant un enregistrement, avec « Attendez l'enregistrement en cours, puis réessayez. ».
