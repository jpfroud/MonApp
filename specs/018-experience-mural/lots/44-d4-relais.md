# Lot 44, étape D4 · Relais entre pods

[Étape D](44-d-plusieurs-pods.md) · [D1, bail et canal](44-d1-bail-et-canal.md) · [ADR-0007](../../../docs/adr/0007-postgresql-et-plusieurs-pods.md)

**Une page fonctionne sur n’importe quel pod.** Celui qui la reçoit porte sa liaison et ses demandes au pod qui tient le tableau. Quand un pod s’arrête, il cède ses tableaux et les pages reprennent seules. Avec un seul pod, aucun port ne s’ouvre et rien ne passe par le relais. Plusieurs pods restent refusés hors essai.

## Les garanties

1. **Le pod du tableau décide de tout.** Il vérifie qu’il tient le tableau, puis tous les droits, comme si la page était chez lui.
2. **Une écriture se fait une fois.** Le corps ne part qu’une fois le tableau reconnu là-bas. Si l’issue est incertaine, la page reçoit 503 et redemande avec le même identifiant.
3. **Pas de boucle.** Une demande relayée n’est jamais relayée de nouveau : le pod répond « ailleurs », et le premier cherche encore, 9 s au plus.
4. **Rien ne trahit un tableau.** La session et le droit de lire se vérifient avant toute attente et tout relais.
5. **Mêmes clés partout.** Au démarrage, un pod vérifie auprès de chaque pod en service, par le port interne, que chacun reconnaît la clé de l’autre. Sinon il refuse de démarrer et nomme le pod en cause. Rien de la clé ne va dans la base ni dans les journaux. La rotation de D2 passe pod par pod.
6. **Cession propre.** Les écritures reçues s’enregistrent, leurs accusés partent, puis la page se reconnecte (code 1012), sans message d’alarme.

## Comment

- **Port interne** `CANEVIF_POD_PORT` (4174), à l’adresse du pod seulement. TLS 1.2 avec une clé tirée de `CANEVIF_KEYS` (D2) : elle authentifie les deux pods, chiffre et empêche le rejeu. L’autre clé d’une rotation est acceptée aussi, pour en changer sans arrêt.
- **Demandes HTTP** : connexions gardées entre pods. **Liaison en direct** : une connexion par page, octets portés tels quels.
- **Surveillance** : le pod qui relaie sonde l’autre chaque seconde. Après 2 s de silence, PostgreSQL dit à qui est le tableau. Après 35 s, le chemin est tenu pour coupé.
- **Restent sur place** : l’aperçu et le favori d’un tableau, et tout ce qui n’est pas sous l’adresse d’un tableau.

| Limite | Valeur |
|---|---|
| Joindre un pod ; trouver le pod d’un tableau | 2 s ; 9 s |
| Demandes en cours vers un pod ; d’une même personne | 512 ; 64 |
| Pages transportées ; reçues | 4 096 ; 8 192 |
| Page qui n’avance plus (corps, réponse ou liaison) | 30 s |
| Savoir si les pods en service ont la même clé, avant de refuser | 60 s |
| Céder tous les tableaux à l’arrêt | 8 s, puis sans attendre les demandes ; 10 s environ en tout |

## Répartir les tableaux quand un pod s’ajoute

**C’est fait, parce que c’était simple.** Toutes les 10 s, un pod qui a au moins 100 pages et 25 % de plus qu’un autre lui cède un tableau : le plus grand qui ne renverse pas l’écart. Un tableau avec présentation, sous-groupes, manche privée, « faire suivre » ou appel ne bouge pas. Les nouveaux tableaux vont au pod qui reçoit la première page.

Un pod n’entre dans ce calcul qu’après avoir relayé au moins une page : c’est ce qui le fait connaître des autres.

## Seize pods suffisent-ils ?

**Oui jusqu’à 4 400 à 5 500 personnes connectées en même temps, non pour 45 000 à la fois.** C’est un calcul, pas une mesure ; D8 doit le vérifier.

| Étape du calcul | Valeur |
|---|---|
| Un pod seul, [mesuré](../../../docs/operations/capacite.md#un-pod-sur-postgresql) | à l’aise à 750 personnes, saturé avant 1 500 |
| Avec le transport des pages des autres | 400 à 500 personnes par pod |
| Pods utiles sur 16, les autres servant pendant une mise à jour | 11 |
| Capacité | 4 400 à 5 500 personnes, soit 10 à 12 % de 45 000 |

- Si la pointe dépasse 12 % des comptes, il faut relever le plafond. Pour 45 000 personnes à la fois, il faudrait 90 pods ou plus, et PostgreSQL, qui reste seul, limiterait avant.
- **Ma recommandation** : garder 16, mesurer la pointe réelle, décider ensuite.
- Ajouter des pods sert plus de tableaux, jamais un tableau plus grand.

## Preuves

`tests/postgres/service/pod-relay.test.mjs` : serveurs complets, processus séparés, même base. `tests/product/pod-relay.test.mjs` : le relais seul.

| Épreuve | Résultat |
|---|---|
| 120 éditeurs sur deux pods, celui du tableau s’arrête | Trois passages au calme : 819 à 1 527 accusés, aucun perdu ni en double ; attente en plus 111 à 128 ms en médiane, 334 ms au pire |
| Arrêt pendant que dix pages écrivent, commentaires compris | Aucune demande refusée, aucun commentaire en double ; silence le plus long 0,3 s ; pod sorti en 1,1 s |
| Pod figé ; isolé de la base ; tué | Reprise en 4,5 à 5,6 s ; 4,2 à 4,6 s ; 4,5 à 5 s |
| Port interne : sans clé, autre clé, en clair, rejeu | Refusé |
| Avec la clé, tableau tenu ailleurs, provenance absente ou fausse | Refusé |
| Lecture qui annonce un corps, pour décaler la demande suivante | Chacun reçoit sa réponse |
| Réponse perdue juste après l’envoi d’une écriture | Faite une seule fois |
| Deux demandes bloquées par une personne à sa limite | Les autres passent ; les places se libèrent |
| Tableau archivé, rétabli depuis chaque pod | Bon ; 404 pour qui n’a pas de droit |
| Clé différente ; nouvelle clé sans l’avoir fait relire d’abord | Le pod refuse de démarrer et le dit |
| Rotation en trois passages, pod par pod | Chaque pod démarre |
| Pod en service muet | Le nouveau attend, puis refuse en le nommant |
| Pod ajouté à côté d’un pod chargé | Il reçoit des tableaux pendant qu’on y écrit |

**Trois de ces essais échouent bien quand la protection manque**, vérifié en la retirant : corps joint à une lecture, écriture refaite (9 fois au lieu d’une), connexion réutilisée.

### Le coût du relais

120 éditeurs, 80 écritures par seconde, deux passages, toutes les écritures confirmées retrouvées.

| | Tous sur le pod du tableau | Moitié relayée | Tous relayés |
|---|---|---|---|
| Accusé, médiane | 12 à 16 ms | 13 à 15 ms | 14 à 15 ms |
| Accusé, 95e centile | 17 à 21 ms | 18 à 21 ms | 21 à 22 ms |
| Entrée, 95e centile | 13 à 16 ms | 24 ms | 24 à 26 ms |
| Processeur, pod du tableau | 0,26 à 0,36 cœur | 0,34 à 0,37 | 0,34 à 0,35 |
| Processeur, pod qui relaie | 0,01 à 0,07 | 0,15 à 0,17 | 0,31 |

**Le relais ajoute 1 à 4 ms.** Porter 120 pages très actives coûte 0,3 cœur au pod qui les relaie.

## Relectures

Deux relectures indépendantes en lecture seule, code et sécurité, une seconde de chacune sur les corrections, puis une troisième de sécurité. Tout constat bloquant, critique ou important est corrigé et relu.

- **Corrigé** : lecture avec un corps, qui aurait pu mêler les demandes de deux personnes ; tableau archivé impossible à rétablir ; page admise pendant une cession ; arrêt sans échéance commune ; places prises par une seule personne ; écriture sans corps refaite ; droit de lire gardé en mémoire sans contrôle.
- **Trouvé en route** : les connexions entre pods ne se gardaient pas, chaque demande refaisait sa poignée de main.
- Une relecture de plus sur la vérification des clés et la fusion avec D2 : un pod muet passait pour avoir la même clé. Corrigé et essayé, pas relu une fois de plus.

## Contrôles

- **Avant la fusion avec D2** : suite complète sur PostgreSQL, 3 689 essais, 3 626 réussis, 58 ignorés, 5 écarts attendus. Reconnexion, frappe à plusieurs, accidents et brouillons sous Chromium, Firefox et WebKit : 114 réussis, aucun échec. Construction et textes : bons.
- **Après la fusion** : essais de service, clés, visiteurs, SSO et comptes, 378 réussis sur 381, 3 ignorés ; `desks`, coupé une fois sur une machine trop chargée, repasse. Relais et pods sur le code final : 67 réussis. Types : bons. **La suite complète n’a pas été rejouée ici après la fusion** : la CI le fait.

## Ce qui reste

### Pour D5, ateliers

- Présentation, sous-groupes, manche privée et « faire suivre » vivent en mémoire : ils se perdent à la cession, comme à un redémarrage. Un tableau qui en porte un n’est jamais cédé par choix, seulement à l’arrêt du pod.
- La décision se lit dans `live.rooms.movable(board)` : à élargir quand ces états seront repris.

### Pour D6, visiteurs, appels, effets entre tableaux

- **Refusé avec plusieurs pods** : routes des visiteurs et du public d’une activité, et leur liaison en direct (503 `visits_unavailable`) ; quitter une visite et échanger un lien restent permis. Les appels de groupe font refuser le démarrage.
- **Un appel entre personnes** se termine à la cession.
- **Copies liées, classification, et tout ce qui écrit dans un second tableau** : si celui-ci est tenu ailleurs, PostgreSQL refuse l’écriture ; rien n’est écrit à moitié, mais la demande échoue.
- **Archivage en lot** : levé en D6 ; seuls des sous-groupes en cours empêchent de rendre un tableau ouvert sur un autre pod.
- **Indications envoyées par une route hors d’un tableau** (notifications, salons) : elles ne touchent que les pages de ce pod, sauf ce que D3 annonce.

## Limites

- Aucun essai sur un vrai cluster. La règle réseau qui réserve le port 4174 aux pods est à D7.
- Un pod d’entrée figé laisse muettes les pages qu’il transporte, jusqu’à ce que la page ou la Route coupe.
- Un réseau coupé entre deux pods, alors que tous deux joignent la base, dure jusqu’à 35 s pour les pages déjà transportées.
- Deux pods aux clés différentes qui démarrent ensemble peuvent se refuser l’un l’autre, le bon compris ; Kubernetes relance le bon.
- Le chiffrement choisi, ChaCha20, n’est pas dans la liste FIPS. À revoir si l’État l’exige.
- Un corps ou une réponse qui n’avance pas du tout pendant 30 s est coupé, seulement par le relais. Un octet toutes les 29 s garde une place : huit comptes complices peuvent encore remplir les 512.
- Une personne connectée qui connaît déjà l’adresse d’un tableau peut deviner qu’il est ouvert sur un autre pod, par les adresses faites pour demander l’accès. Aucun contenu ne sort.
- L’ouverture d’une page pendant une cession est refusée dans `live.mjs` ; l’essai de cette règle passe par un pod simulé, pas par une vraie page.

## Décisions prises en autonomie

- **Clé commune plutôt que certificats** : rien à émettre ni à renouveler.
- **Octets portés sans être lus** : aucune règle du tableau n’est écrite deux fois.
- **503 plutôt que de refaire** quand l’issue d’une écriture est inconnue.
- **Une fermeture 1012 affiche « Connexion… »** et la page réessaie en 100 à 400 ms. C’est le seul changement visible avec un seul pod, quand sa base vient de se couper.
- **Un pod qui n’est plus sûr de son bail ferme ses pages** au lieu de sauter des envois : elles repartent d’un état complet.
