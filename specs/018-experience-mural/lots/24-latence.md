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

**Provisoire.** Le code n'est pas livré : il est dans `docs/plans/pause/lot-24.patch`. Voir « Reprise » pour les contrôles passés et les échecs à trier.

### Scénarios existants modifiés

Tous vérifiaient l'ancien refus : `canvas-context-menu:493`, `canvas-selection-formatting:169`, `facilitator-lock-batches:468`, `text-resize:225`, `canvas-selection-drag:325`. `facilitator-lock-batches` « après deux rétablissements » est devenu plus strict. Le lot 02 comptait sept échecs dans `facilitator-lock-batches`, ma mesure de départ six (376, 396, 415, 507, 533, 573) : je ne sais pas lequel est le septième.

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
| Quatre scénarios modifiés. Aucun n’échouait à 250 ms : ils vérifiaient l’ancien refus | Les garder | Les points 1 et 2 de la demande changent ce comportement | Section Résultat |
| « Monter », « Descendre » et « Retirer de la zone », dans une grille, restent indisponibles pendant leur écriture | Les retenir aussi | Un parcours existant vérifie cette attente, visible sur le bouton | `moveGridNote` |
| Un texte saisi qui ne peut pas être enregistré revient dans la fenêtre « Texte non ajouté » du lot 14 | Un message de quelques secondes | Le texte serait perdu | `returnTypedText` |
| Un réglage de la barre qui inverse ce que l'écran montre (gras, titre, verrou) est abandonné si une autre personne vient de toucher l'objet | L'appliquer | Il ferait l'inverse de ce que la personne voulait | `toggles` dans `ObjectBar.tsx` |
| L'écart et la taille de plusieurs objets partent sans attendre, sauf en un seul lot | Tout retenir | Même comportement que sans retard | `confirmed` dans `src/Canvas.tsx` |
| Un objet posé là où était une zone dont le déplacement attend y reste ; posé là où elle s'affiche, il part avec elle | Adopter les deux | C'est ce que la personne voit | `known` dans `src/frame-layout.ts` |
| Le résultat d'une création n'est sélectionné que si la personne n'a rien choisi depuis | Toujours le sélectionner | Une commande suivante viserait un autre objet | `still`, `follow` |
| Une copie avec Alt demandée pendant un enregistrement se fait ensuite | La refuser, comme avant | Point 2 de la demande | `prepareObjectDragCopy` |
| Pas d'affichage anticipé pour les styles, duplications et vidages | Les afficher avant la réponse | Le serveur peut les refuser, et le lot serait bien plus large | `enqueueOperations` |
| « Rien à annuler » n'est jamais remplacé par une autre annulation ; une commande sans effet le dit | Rester muet | Point 3 de la demande | `unable`, `refused` |
| La file affiche aussitôt les changements de la personne elle-même, et attend de montrer ceux des autres | Garder le rattrapage du lot 04 à côté de la file | Un seul mécanisme, comme demandé | `catchUp` |

## Reprise

Pause du 23 décembre 2026, 1 h 50 UTC. **Le code de ce lot n'est pas sur la branche.**

### Où est le travail

- `docs/plans/pause/lot-24.patch` contient tout, fichiers nouveaux compris, sauf cette fiche. **Commit de base : `f8f30784`.** `git apply --check` y passe sur un arbre propre, et l'arbre obtenu est identique à mon commit local `95bbda75`.
- Il ne s'applique pas à la tête `4e6183b9` : la branche a changé les mêmes endroits de `src/App.tsx`, `src/Canvas.tsx` et `src/model.ts`. Cette fusion demandait plus que le temps de la pause.

### Fait

- La file de commandes, les gestes retenus, la barre et les menus, le texte rendu, l'option `SLOW` et `SLOW_HTTP`.
- Trois relectures indépendantes, leurs constats traités, sauf la flèche sur des objets verrouillés (voir « Limites connues »).
- Les cinq défauts signalés par l'intégration : `facilitator-lock-batches:507`, étiquette supprimée puis `Ctrl+Z`, « Copier le texte », « Vider le contenu » sont corrigés, avec un scénario. `frame-appearance:151` reste à confirmer sur plusieurs passages.

### Contrôles réellement passés

- Code du correctif : contrôle des types, construction, 42 tests de la file ; Chromium à 250 ms, 98 scénarios sur 98 dans 11 fichiers (`canvas-shape-proportions`, `sticky-clear`, `canvas-text-background-exports`, `object-bar-creation`, `facilitator-lock`, `workshop-lock-families`, `canvas-sticky-double-click` et les quatre `slow-*`).
- `3dad4675`, trois commits plus tôt : suite Chromium entière à 250 ms, 1 659 réussis, 29 échecs, 4 non applicables.
- Avant la fusion (`0997d446` ou plus tôt) : scénarios du lot dans les trois moteurs à 0 et 250 ms ; suite produit, 1 978 réussis, 0 échec, 58 non applicables.
- **Pas rejoué depuis la fusion :** Firefox et WebKit, 800 ms, suite produit entière, suite entière sans retard.

### Les 29 échecs à 250 ms

| Scénarios | Ce que j'en sais |
|---|---|
| `canvas-shape-proportions:19`, `sticky-clear:132`, `canvas-text-background-exports:68` | Corrigés dans le correctif. Ma fusion avait retiré le rattrapage d'affichage du lot 04 ; ils échouaient même sans retard. |
| `table-copies:97`, `external-board-paste:498` | Tracés. Le parcours lit le serveur, puis clique sur un objet que la page ne montre pas encore. Réussis avec `SLOW_HTTP=250`. |
| `object-destination:145` | Tracé. Une autre page supprime l'objet avant d'avoir reçu le retrait du lien ; son annulation ramène le lien. Réussi avec `SLOW_HTTP=250`, mais la limite est réelle. |
| `content-library:228`, `:282`, `:352`, `:415`, `:441`, `:646`, `search-panel:51`, `participant-tools:53`, `board-facilitators:391`, `replication-exports:43`, `tag-colors-network:147`, `:321` | Réussis avec `SLOW_HTTP=250`. Cause supposée : la même que ci-dessus. Pas tracés un par un. |
| `auto-grid-next:248`, `canvas-rich-text-shape-copy:27`, `canvas-sticky-resize:121`, `connection-labels:22`, `mind-map-branch-style:9` | Même cause, analysée avant la fusion. Réussis avec `SLOW_HTTP=250`. Les deux premiers font partie des 72. |
| `sticky-selection-text-size:227` | Réussi seul à 250 ms. Instable sous charge, à confirmer. |
| `tag-colors-network:92` | **À analyser.** Échoue aussi avec `SLOW_HTTP=250` : sans connexion, le bouton « Client » manque. |
| `facilitator-v3-placement:50`, `voting:374`, `workshop-tools:454` | Pas rejoués depuis la fusion. Avant, ils passaient avec `SLOW_HTTP=250`. |
| `visitor-tags-history:206` | Pas rejoué. Avant la fusion, il échouait même avec `SLOW_HTTP=250` : le double clic d'un visiteur juste après une annulation est ignoré (`src/VisitorBoard.tsx`, lot 11). |

En plus de ces 29, `content-library:937` échoue avec `SLOW_HTTP=250` seulement (réponses attendues 201, 200, 200). À analyser.

### Prochaine action exacte

1. `git worktree add --detach ../fusion-lot24 f8f30784`, y appliquer le correctif, enregistrer, puis `git merge origin/codex/canevif-suite-v3`. Résoudre les trois fichiers en gardant les deux intentions. Lire d'abord `ab5fd5c5` (« Zones : annulations qui suivent les autres, et textes mis en forme qui reviennent ») : il touche l'historique.
2. Types, tests unitaires, construction, puis `slow-commands slow-gestures slow-menus slow-shared` à 0 et 250 ms.
3. Analyser `tag-colors-network:92` et `content-library:937`, rejouer les quatre scénarios non rejoués et `frame-appearance:151`. Pour `object-destination:145`, idée : pendant qu'une suppression attend sa réponse, reporter dans son annulation le changement reçu d'une autre personne.
4. Faire relire les deux derniers commits, que personne d'autre n'a lus : zone retenue (`known`, `covers`), texte refusé rendu, affichage immédiat par la file (`catchUp`).
5. Contrôles finaux : les 42 fichiers des 72 scénarios à 0, 250 et 800 ms et avec `SLOW_HTTP`, suite entière à 0 et 250 ms, scénarios du lot sous Firefox et WebKit, suite produit. Puis pousser, en supprimant le correctif dans le même commit.

Suppression et historique sont touchés : une validation humaine reste requise avant la fusion de la PR.

### Pour d'autres lots

- Lot 11 : `visitor-tags-history:206`, ci-dessus.
- Lot 13 : les étiquettes rapides refusent encore pendant un enregistrement, avec « Attendez l'enregistrement en cours, puis réessayez. ».

### À corriger dans cette fiche à la livraison

I5 vaut aussi pour annuler et rétablir. P6 : `VisitorBoard` n'utilise pas la barre de l'objet. P9 : le rattrapage du lot 04 est repris par la file.
