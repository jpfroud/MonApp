# Lot 44, étape D1 · Bail des tableaux et canal entre pods

[Étape D](44-d-plusieurs-pods.md) · [ADR-0007](../../../docs/adr/0007-postgresql-et-plusieurs-pods.md)

**Rien ne change pour qui sert avec un seul pod.** Plusieurs pods restent refusés au démarrage tant que D3 à D6 ne sont pas livrés.

## Les garanties

1. **Un tableau n’est jamais à deux pods.** PostgreSQL tient le registre, à sa propre horloge.
2. **Qui a perdu un tableau n’y écrit plus**, même figé, isolé ou à l’heure décalée. Chaque transaction qui écrit fait vérifier le pod et le numéro du bail, sous ses verrous, sans aller-retour de plus.
3. **Prendre un tableau attend la fin de ce qui s’y écrit.** Le nouveau pod lit donc tout ce que l’ancien avait confirmé.
4. **Une annonce existe si et seulement si son changement est enregistré.** Elle arrive au moins une fois à chaque autre pod vivant.
5. **Les tâches de fond communes** ne tournent que sur un pod à la fois.

## Comment

- Un pod porte un bail de 5 s, renouvelé toutes les 1,5 s par un fil à part (`server/postgres/pod-heart.mjs`) : le fil principal dort souvent en attendant la base.
- Un tableau appartient à un pod sous un numéro qui ne revient jamais en arrière, tant que ce pod vit. Un seul renouvellement suffit donc pour tous ses tableaux.
- Le pod compte aussi son échéance lui-même, depuis l’envoi de sa demande, avec une horloge qui ne se règle pas : il s’arrête avant que PostgreSQL ne l’oublie.
- Un tableau que plus personne n’emploie se rend après 3 s.
- Un pod dont le fil principal reste muet 45 s perd ses tableaux et la tâche de fond. Attendre la base peut prendre 30 s : il faut donc plus.
- Une transaction qui écrit puis se tait est coupée par PostgreSQL en 2 s, avec ses verrous.

Tables ajoutées par l’étape `0002-pods` : `cv_pods`, `cv_leases`, `cv_news`, `cv_steps`. Rien n’est retiré : la version `c44e148f` sert encore la même base, vérifié.

## Réglages

| Variable | Rôle |
|---|---|
| `CANEVIF_POD_PORT` | Port interne, 4174. Absente : un seul pod, rien de tout ceci n’est chargé |
| `CANEVIF_POD_NAME`, `CANEVIF_POD_IP` | Nom et adresse du pod |
| `CANEVIF_KEYS` | Clés communes, obligatoires. Le réglage d’essai `CANEVIF_PODS_TRIAL` a disparu avec l’[étape D8](44-d8-epreuves.md) |

Un Canevif seul et des pods se refusent l’un l’autre sur une même base. Seize pods au plus.

## Interface pour D3, D4 et D7

`createCanevifServer` rend `pods`, vide quand un seul pod sert.

### `server/pods.mjs`

| Appel | Rend | Garantie |
|---|---|---|
| `await pods.enter(board)` | `{ held: true, leave }` | Le tableau est à ce pod tant que `leave()` n’est pas appelé, sauf perte (`onLost`) ; tout ce qui fut confirmé ailleurs se lit |
| | `{ held: false, owner: { name, address, port } }` | Ce pod-là doit répondre : D4 y relaie |
| | `{ held: false, unknown: true }` | Ce tableau n’existe pas |
| | `{ held: false }` | Personne ne le sait encore : redemander |
| `pods.guard(board, work)` | ce que rend `work` | Toute écriture de `work`, attentes comprises, exige que ce tableau soit à ce pod |
| `pods.hold(board)` | `leave` | Garde un moment de plus un tableau déjà tenu |
| `await pods.cede(board, podName)` | vrai ou faux | Vrai : l’autre pod l’a, sous un nouveau numéro. Faux : le tableau est libre. L’appelant a d’abord cessé d’écrire et fermé la salle |
| `pods.lease(board)`, `pods.number()`, `pods.alive()` | numéro ou `undefined`, vrai ou faux | Immédiat. À relire à chaque emploi, jamais à garder |
| `pods.onLost(boards => …)` | de quoi se désabonner | Ces tableaux ne sont plus ici, sans l’avoir voulu |
| `pods.onTaken(board => …)` | de quoi se désabonner | Appelé avant la réponse d’`enter` : ce tableau arrive sous un nouveau bail, tout ce qu’on gardait de lui en mémoire s’oublie |
| `pods.onGiven(board => …)` | de quoi se désabonner | Un autre pod vient de céder ce tableau ; il se rend après 3 s si personne n’entre |
| `pods.boards()`, `pods.tends()` | liste, vrai ou faux | Tableaux tenus ; ce pod fait les tâches de fond |
| `await pods.close()` | | Rend tout d’un coup. À appeler après `store.close()` |

- **Vérifier le droit de lire avant `enter`** : sinon la réponse dirait à un inconnu que le tableau existe.
- **Un refus pour bail perdu** porte `board_lease_lost` ou `pod_lease_lost` (`isLeaseLost(error)`, dans `server/database.mjs`). Rien n’est écrit. La page redemande avec le même identifiant.
- Une écriture faite sur un poste vérifie toujours son tableau. **Une écriture du fil principal hors de `guard` ne vérifie que le pod** : D4 entoure ses demandes de `guard`.

### `server/pod-news.mjs`

| Appel | Garantie |
|---|---|
| `store.tellPods(kind, subject, detail)` | Dans la transaction du changement. Des identifiants seulement : ni contenu, ni nom, ni adresse, ni jeton |
| `pods.news.on(kind, ({ subject, detail }) => …)` | Lue dès l’enregistrement, sinon en 2 s. Au moins une fois, sans ordre garanti ; un pod ne reçoit pas les siennes |
| `pods.news.onMissed(() => …)` | Ce pod a pu en manquer : relire tout ce qu’il gardait en mémoire |

Au plus 40 caractères pour `kind`, 200 pour `subject`, 1 000 pour `detail` ; au-delà, `tellPods` lève une erreur avant d’écrire. Les annonces en retard se lisent par pages de 2 000, sans en perdre.

**Pour D3 : une annonce ne suffit pas à retirer un droit.** Elle arrive après la réponse. Le retrait doit se verrouiller dans l’écriture ; l’annonce sert à fermer les pages.

**Pour D7** : `ready()` répond non quand le pod a perdu son bail. Au plus seize réplicas, pods en surnombre d’une mise à jour compris.

## Preuves

`tests/postgres/service/pods.test.mjs` : deux processus sur la même base. `pods-live.test.mjs` : deux serveurs complets et deux pages qui écrivent.

| Épreuve | Résultat |
|---|---|
| Pod figé (SIGSTOP), puis réveillé | Il n’écrit plus ; les pages réécrivent ailleurs après environ 5 s |
| Pod isolé de la base | Il se tait avant la fin de son bail ; environ 4,5 s |
| Pod tué en pleine écriture | Aucune écriture confirmée perdue ; environ 4,8 s |
| PostgreSQL injoignable pour les deux | Aucun ne se croit maître ; au retour, un seul reprend, tout est là |
| Deux pods se disputent un tableau 15 s, coupures comprises | 2 850 écritures environ sous 25 baux ; chacune par le pod qui tenait le tableau, les numéros ne reculent jamais |
| Reprise pendant une écriture ouverte | Elle attend, puis lit cette écriture |
| Point de reprise annulé, lecture devenue écriture, transaction figée | Le bail se vérifie à chaque fois ; la transaction figée est coupée en 2 s |
| Fil principal bloqué | Tableau et tâches passent à l’autre pod ; rien ne s’écrit au réveil |
| Quatre tableaux retenus, cent mille annonces périmées | Un cinquième tableau s’ouvre en 0,8 s, aucun bail perdu |
| Personne sans droit : tableau ouvert ici, ailleurs, ou inexistant | Même réponse, 404 |
| Annonce | Lue en 0,1 à 0,3 s ; en 2 s sans signal ; annulée avec son changement, elle n’existe pas |

**Ces essais échouent bien quand la garantie manque** : j’ai retiré tour à tour l’échéance, le numéro du bail et le contrôle après un point de reprise ; au moins un essai a échoué chaque fois.

### Coût d’écriture à 120 éditeurs

120 personnes sur un tableau de 5 000 objets, 35 s, aller-retour simulé de 80 ms, 1 ms par réponse de la base. Trois passages de chaque, alternés, 9 840 écritures toutes confirmées et retrouvées après redémarrage.

| | Avant (`3a5828c4`) | Après, un seul pod | Après, bail actif |
|---|---|---|---|
| Accusé, médiane | 102 à 104 ms | 101 à 102 ms | 102 à 104 ms |
| Accusé, 95e centile | 112 à 120 ms | 112 à 114 ms | 113 à 119 ms |
| Processeur du serveur | 16 à 18 % | 16 à 18 % | 16 à 18 % |
| Entrée des 120 à la fois, 95e centile | 0,88 à 1,0 s | 0,84 à 0,93 s | 1,1 à 1,3 s |

**Aucune régression à l’écriture.** Le bail ajoute environ 0,3 s quand 120 personnes entrent au même instant : le droit de lire se vérifie avant de prendre le tableau. Après ces mesures, le compteur d’écritures est passé d’un nombre écrit dans le texte à un paramètre, sans échange de plus.

## Relectures

Deux relectures indépendantes en lecture seule, code et sécurité, puis une seconde de chacune sur les corrections. Aucun constat bloquant ou critique.

- **Première relecture**, corrigé : pod mort-vivant après une réinscription à moitié réussie ; écriture sans contrôle après un point de reprise ; annonce annulée qui partait quand même ; réponse 503 ou 404 qui trahissait l’existence d’un tableau ; renouvellements déclenchés en série ; annonces et ménage sur la liaison du bail ; mémoire d’un tableau gardée après son passage ailleurs.
- **Seconde relecture**, corrigé : demande sans réponse si la base se tait pendant la perte du bail ; annonce perdue derrière une transaction lente et 2 000 autres ; compteur resté à l’ancien siège.
- Ces dernières corrections ont chacune leur essai. Elles n’ont pas eu de troisième relecture.

## Décisions prises en autonomie

- **Un bail par pod, un numéro par tableau**, plutôt qu’un bail de 5 s à renouveler pour chaque tableau : une ligne à écrire toutes les 1,5 s, quel que soit le nombre de tableaux.
- **Les étapes après le socle se rangent dans `cv_steps`**, et non dans `cv_schema` : la version précédente refuse toute étape inconnue de `cv_schema` et ne servirait plus la base.
- **L’étape `0002` est gelée dès ce commit** : les essais du paquet de préversion refusent une étape qui ne l’est pas. Tout changement passera par une étape de plus.
- **Un tableau ouvert ailleurs répond 503** en attendant le relais de D4. Qui n’a pas le droit de le lire reçoit 404, comme avant.

## Migration pendant le service

Demandée par le pilotage après le premier envoi, pour la mise à jour sans coupure de D7. La même commande `migrate`, sans option de plus :

- **Rien à poser, ou seulement des étapes de `additive`** (`server/postgres/frozen.mjs`) : toutes ou aucune, sans prendre les verrous du service ni avancer son numéro. Un pod qui revient d’une coupure pendant ce temps n’est pas écarté. Attente de verrou de 500 ms, reprise chaque seconde, une minute au plus. Les droits du compte de l’application sont remis en ordre, en ne touchant que les écarts.
- **Autre étape demandée** : service arrêté comme avant ; sinon refus, code 1, base intacte.
- **Une seule maintenance à la fois** : verrou consultatif 6. La seconde attend une minute, puis refuse.

Preuves (`tests/postgres/service/schema-serving.test.mjs`) : la version `c44e148f` écrit sans une demande perdue pendant que `0002` se pose, deux migrations lancées ensemble ; mêmes droits qu’une installation à l’arrêt ; étape échouée, droits de trop repris, verrou occupé ; deux pods écrivent pendant qu’une étape suivante se pose.

**Colonne, règle et index sur une table existante.** Règles exactes : [changer le schéma](../../../docs/operations/postgresql.md#changer-le-schéma) ; principe dans l’ADR 0007.

- **Le danger trouvé** : chaque `*` partait tel quel à PostgreSQL. Une colonne de plus dans `boards` prenait la place du rôle lu juste après, et les requêtes déjà préparées échouaient. Le traducteur nomme désormais chaque colonne.
- **Les versions écrites avant** (`069c1543` et plus anciennes) ne le font pas. L’ajout est refusé pendant qu’elles servent. La marque `colonnes-nommees` les empêche ensuite de démarrer : plus de retour vers elles après la première colonne ajoutée.
- **Index et validation** s’achèvent après l’étape, hors de sa transaction. « Toutes ou aucune » vaut donc pour l’étape ; un achèvement coupé reprend au `migrate` suivant, et la nouvelle version ne démarre pas avant.
- **Preuves**, avec des étapes fictives : deux pods écrivent sans refus pendant l’ajout de trois colonnes, d’une règle, d’une clé et de deux index, puis redémarrent et lisent les mêmes rôles. Avec `*` remis, l’essai échoue. Les essais du service, rejoués avec une colonne de plus dans chaque table, donnent les mêmes résultats que sans : 15 échecs identiques, propres à ce mode d’essai.
- **Relecture de sécurité**, deux tours de plus : quatre constats importants corrigés avec leurs essais, le dernier sans nouveau tour.

Première partie. Relecture de sécurité indépendante : aucun bloquant ; trois constats importants et deux mineurs, corrigés puis relus ; la seconde passe a laissé trois mineurs, corrigés aussi.

## Contrôles

- Suite complète sur PostgreSQL, état fusionné avec D7 et le lot 77 : 3 682 essais, 3 619 réussis, 58 ignorés, 5 écarts attendus, aucun autre échec. Rejoués après les dernières corrections de relecture : les essais du service, ceux du schéma et du paquet de préversion.
- Parcours touchés (votes, commentaires, versions, reconnexion, quiz) sous Chromium, Firefox et WebKit : 79 réussis, aucun échec.
- Types, construction, recherche de secrets : bons.
- CI de `61554b3e` : un essai de `pods-live` a échoué. Cause très probable : deux essais créaient les comptes PostgreSQL au même instant. L’ancien script échoue 38 fois sur 40 dans ce cas, le nouveau jamais. Le rapport des essais nomme désormais l’essai fautif d’un groupe.

## Limites

- Les demandes HTTP d’un tableau ne vont pas encore à son pod (D4). Droits entre pods : D3. Ateliers : D5. Visiteurs et appels : D6.
- Un pod dont le fil principal se bloque garde ses tableaux jusqu’à 45 s : la sonde de vie de D7 peut l’arrêter plus tôt.
- Si seule la liaison du fil principal à la base ne revient pas, ce pod garde ses tableaux jusqu’à la sonde de vie.
- `guard` ne suit pas la file commune des écritures d’atelier (`activity-write-queue.mjs`) : elle réunit des gestes de plusieurs tableaux. D4 ou D5 doit les séparer par tableau.
- Pendant le service, seule une étape déclarée additive s’installe. La première colonne ajoutée demande que la version en service nomme déjà ses colonnes, donc une version au moins aussi récente que celle-ci.
- Pendant l’arrêt d’un pod, 28 s au plus, les tâches de fond qu’il tenait attendent.
- Les réactions déjà signalées d’un commentaire (`comment-places.mjs`) et les couvertures rétablies restent en mémoire dans chaque pod.
- Un ancien `migrate` lancé après coup rend au compte de l’application le droit d’écrire dans `cv_steps` ; la nouvelle version refuse alors de démarrer jusqu’à son propre `migrate`.
- Aucun essai sur un vrai cluster.
