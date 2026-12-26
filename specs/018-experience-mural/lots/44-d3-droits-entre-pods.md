# Lot 44, étape D3 · Droits entre pods

[Étape D](44-d-plusieurs-pods.md) · [Étape D1](44-d1-bail-et-canal.md) · [ADR-0007](../../../docs/adr/0007-postgresql-et-plusieurs-pods.md)

**La règle : quand la réponse à un retrait arrive, la personne ne lit et n’écrit plus rien, sur aucun pod.** Une annonce perdue ou un pod isolé retarde la réponse ; il ne laisse rien passer.

## Les garanties

1. **Toute écriture relit la personne sous ses verrous.** Session ouverte, compte ni suspendu ni arrêté par l’annuaire : PostgreSQL le vérifie dans la transaction même, sans aller-retour de plus. Rôle et appartenance s’y relisaient déjà. Vaut aussi avec un seul pod.
2. **Un retrait et une écriture ne se croisent jamais.** Une écriture prend le verrou commun en partage, un retrait le prend seul, et ces verrous valent pour tous les pods. L’un passe tout entier avant l’autre.
3. **Aucune route ne peut oublier d’annoncer.** L’annonce part de la table qui change, déclencheurs et cascades compris, dans la même transaction.
4. **La réponse à un retrait attend chaque pod en vie.** Il relit ses pages dans la base, ferme celles qui ne vont plus, puis confirme.
5. **Un pod qui ne confirme pas perd la parole avant que la réponse parte.** Son bail finit en 5 s ; sans bail, il n’envoie plus rien.
6. **Un avis arrive une fois**, sur le pod où la personne a une page ouverte.

## Comment

| Fichier | Rôle |
|---|---|
| `server/asker.mjs` | Pour qui l’on écrit. `auth.mjs` le dit pour une demande HTTP, `desk-work.mjs` pour un poste |
| `server/postgres/connection.mjs` | Vérifie la personne avec le bail ; joint l’annonce `rights` à l’écriture |
| `server/postgres/footprint.mjs` | `rightsTables` : ce qui donne ou retire un droit |
| `server/pod-rights.mjs` | Revue des pages, confirmation, réponse retenue, signaux aux personnes |
| `server/notifications.mjs` | Annonce `inbox`, dans la transaction de l’avis |

- **Un retrait porte un numéro**, un droit donné n’en a pas : seul le premier fait attendre.
- **Annonce perdue** : D1 relit en 2 s. Si elle manque encore, le pod qui répond la renvoie après 3 s.
- **Sans certitude après 60 s**, la réponse ne part pas : la connexion se ferme, et la page redemande.
- **Une lecture en route pendant un retrait** se revérifie avant de partir.
- **Une réponse partie vers un client lent** s’arrête si le droit n’est plus certain. La route déclare les tableaux qu’elle montre (`reads`, `asker.mjs`) ; ce qu’on ne sait pas rattacher à une personne, un jeton par exemple, se coupe à tout retrait.
- **Effacer ce qui est déjà échu n’est pas un retrait** : l’entrée d’un visiteur ou une connexion ne fait relire personne.
- **Une ouverture en cours pendant un retrait** se relit avant d’entrer dans la salle.
- Les annonces portent des identifiants seulement.
- Aucune étape de schéma, aucun réglage nouveau.

## Pour les étapes suivantes

- **D4** : `rights.serving(response, work)` entoure une demande dans le pod du tableau ; `asking(work)` suffit avec un seul pod. `live.pages()` rend chaque page avec le droit qu’elle croit avoir. Une page relayée se revoit sur le pod de sa salle.
- **D5, D6** : une route nouvelle qui lit un tableau hors de `/api/boards/:id` appelle `reads`. un droit gardé en mémoire doit apparaître dans `live.pages()` ou se relire dans `visitorLive.review()`. Un travail groupé pour plusieurs personnes se joue dans `unasked`.
- **Une table de droits nouvelle** s’ajoute à `rightsTables`, sinon `tests/product/rights-tables.test.mjs` échoue.

## Preuves

`tests/postgres/service/pod-rights.test.mjs` : deux serveurs complets sur la même base. `pod-races.test.mjs` : courses et interblocages. `tests/product/pod-rights.test.mjs` : la revue seule.

| Épreuve | Résultat |
|---|---|
| Retiré du tableau, passé en lecture seule, déconnexion, session fermée d’ailleurs, compte suspendu, arrêté par l’annuaire, désactivé dans son espace, tableau archivé | Un essai chacun : rien ne s’écrit ni ne se lit après la réponse |
| Lien visiteur retiré, visites coupées par l’administration générale | Visites fermées sur l’autre pod avant la réponse |
| Délai ajouté à la réponse, deux pods en vie | 19 à 96 ms |
| Pod isolé de la base, pod figé | Réponse après 4 s environ ; le pod ne livre plus rien au réveil |
| Annonce effacée de la base | Renvoyée ; la page se ferme avant la réponse |
| Retrait ouvert pendant que l’écriture attend, puis l’inverse | Refusée sans trace ; ou enregistrée tout entière avant le retrait |
| Retraits et écritures martelés sur deux pods | Aucun interblocage |
| Ouverture lue avant le retrait, finie après | 404, aucun contenu ; un retrait sur un autre tableau ne la gêne pas |
| Téléchargement de 20 Mo en route, adresse ordinaire ou encodée | Coupé pour la personne retirée, entier pour l’autre |
| Cent retraits en attente | Une question à la base toutes les 0,5 s |

**Ces essais échouent bien quand la garantie manque.** J’ai retiré tour à tour la vérification de la personne, l’attente de la réponse, la revue des pages, le silence sans bail, la relecture d’une ouverture, le renvoi de l’annonce et l’annonce des avis : au moins un essai a échoué chaque fois. Deux de ces retraits passaient d’abord inaperçus ; ils ont maintenant un essai qui ne dépend plus du hasard.

**Charge : pas de régression.** 120 éditeurs, 5 000 objets, 35 s, avant et après D3, ordre alterné, rien d’autre sur la machine. Un passage « avant », gêné par une vérification de types, est écarté.

| | Accusé, médiane | Accusé, 95e centile | Ouverture, 95e centile | Processeur |
|---|---|---|---|---|
| Un seul pod, avant (3) | 116 à 118 ms | 259 à 513 ms | 1,30 à 1,55 s | 26 à 27 % |
| Un seul pod, après (4) | 115 à 117 ms | 319 à 466 ms | 1,35 à 1,44 s | 25 à 28 % |
| Bail tenu, avant (3) | 119 à 123 ms | 438 à 566 ms | 1,34 à 1,58 s | 28 à 29 % |
| Bail tenu, après (3) | 117 à 122 ms | 395 à 636 ms | 1,44 à 1,47 s | 27 à 29 % |

Le banc demande 250 ms au 95e centile. **Aucun passage ne le tient ici, avant D3 compris** : l’écart vient de cette machine ou d’un changement antérieur, à départager par la CI.

**Contrôles de fin d’étape, le 2026-12-25.** Suite de 137 fichiers avant le premier push, puis 94 fichiers après la correction à un seul pod : les échecs dus à la charge de la machine passent rejoués seuls, `pod-visits` quatre fois sur quatre. `comment-follows` garde un cas propre à SQLite, attendu. Types, traductions et construction : bons. Douze parcours sous Chromium, Firefox et WebKit ; trois échecs WebKit sur machine chargée, 33 réussites sur 33 rejoués seuls. La suite complète revient à la CI.

## Avec le relais (D4)

- Une demande de tableau se joue sur le pod qui le tient : c’est lui qui relit les droits et retient la réponse. Le pod d’entrée ne fait que porter.
- Tableau tenu par un pod isolé : le retrait reçoit 503, la page redemande, et l’autre pod le fait à la fin du bail (4,1 s mesurées).
- Une page dont le droit est retiré se coupe net si des données l’attendent encore, au lieu de les recevoir d’abord.
- Le pod d’entrée répond des octets qu’il porte : à un retrait, il relit le droit de chaque personne pour qui il porte, et coupe avant de confirmer (`carried`, `pod-relay.mjs`). Une copie liée ou un jeton, qu’il ne sait pas vérifier, se coupe à tout retrait.
- Une page fermée avec une file pleine (cession, retard) reste suivie : le retrait suivant la coupe.
- Visites portées par le relais (D6) : à un retrait, le pod d’entrée relit chaque visite qu’il porte et coupe celles qui ont pris fin, elles seules.

## À un seul pod aussi

La huitième préversion laissait finir un envoi commencé avant le retrait : 30 s pour une page, sans limite pour un téléchargement. Rien d’écrit ensuite ne partait.

- **Page en direct** : le motif part, puis la liaison se coupe 1 s après au plus. Une page trop lente pour lire le motif demande au serveur ce qu’elle peut encore ouvrir, et l’affiche.
- **Réponse en route** (`server/lasting-answers.mjs`) : elle relit son droit chaque seconde et s’arrête s’il n’est plus là. Une réponse déjà partie ne coûte rien.
- **Visites** : chacune relit le droit qui montre sa réponse. Un lien ramené à la lecture arrête présentation, votes et commentaires, pas le tableau.

## Relectures

Relecture de sécurité indépendante en lecture seule, puis deux passages sur les corrections. Les constats bloquants et importants sont corrigés, avec les essais ci-dessus.

- **Première** : téléchargement lent sur un pod isolé ; adresse encodée ; annonces ordinaires qui gênaient les ouvertures ; un tableau en erreur qui retenait tous les retraits ; attente sans délai.
- **Deuxième** : retraits de l’annuaire sans attente ; adresse non normalisée ; liste lue pendant un retrait ; copies liées ; ménage pris pour un retrait ; retrait pendant l’arrêt.
- **Troisième** : retour de connexion OIDC coupé à tort ; archive groupée refaite pour rien. Corrigés, avec un essai chacun.
- **Quatrième**, sur le branchement avec D4 : octets en file d’une page fermée ; octets gardés par le pod d’entrée ; échéance de la preuve d’identité et liste des personnes à l’ouverture. Corrigés ; chaque protection retirée fait échouer un essai, sauf les deux dernières, relues sans essai propre.
- **Cinquième et sixième**, sur ces corrections : pod d’entrée figé, page qui demande elle-même la fin, lecture coupée pour rien. Corrigés, relus, plus rien d’important. 
- **Septième**, sur le raccord avec les visites de D6 : la file d’une visite qui ferme elle-même, ou fermée par la relance d’un poste, partait encore. Corrigé avec un essai.
- **Huitième et neuvième**, sur le retrait à un seul pod : une réponse à un client déjà parti restait suivie pour toujours ; copies liées, présentation, votes et commentaires des visites échappaient à la coupure ; une question à la base par visite ; un lien ramené à la lecture laissait partir les commentaires. Corrigés, avec un essai chacun.

## Décisions prises en autonomie

- **Attendre la confirmation des pods**, plutôt que relire chaque droit à chaque envoi. L’autre choix coûterait une lecture par personne et par message : 120 éditeurs, plusieurs fois par seconde. Pour revenir : retirer `serving` d’`index.mjs`.
- **Annoncer depuis la table**, plutôt que depuis chaque route. Une route oubliée serait un droit gardé, sans rien qui le montre. Certaines écritures s’annoncent donc pour rien : la revue ne trouve alors rien à faire.
- **Répondre plus tard, plutôt que répondre « en cours »**, si un pod ne répond pas : 5 s au plus dans le cas courant. Qui retire un droit doit pouvoir croire la réponse.
- **Vérifier la personne même avec un seul pod** : c’est le même code partout, et cela ferme une course où la session finissait entre sa lecture et l’écriture.
- **À un seul pod, couper toute page fermée après 1 s, quel que soit le motif.** Une page en retard se reconnecte plus tôt au lieu de vider d’abord sa file. Pour revenir : la limiter au code 1008 dans `disconnect`.
- **Un compte arrêté pendant sa propre demande reçoit 401**, comme une session finie.

## Limites

- Les octets déjà remis au réseau quand la page se ferme arrivent encore. Ils datent d’avant la réponse. Un pod figé peut les livrer à son réveil.
- Les commandes d’exploitation (`manage-accounts.mjs`) n’annoncent rien. Les écritures sont refusées aussitôt ; les pages ouvertes se ferment au contrôle régulier des sessions.
- Un nouveau nom de compte n’apparaît sur les autres pods qu’à la prochaine ouverture.
- Avec la connexion d’organisation, la revue relit chaque page une à une.
- La réponse à une écriture, déjà partie du pod du tableau quand le retrait arrive, peut encore passer par le pod d’entrée : quelques millisecondes, le temps du trajet. La couper ferait perdre sa réponse à une personne qui quitte elle-même un tableau.
- Un pod isolé de la base coupe toutes les pages, y compris celles qu’il ne fait que porter.
- À un seul pod, une liste (tableaux, recherche, bibliothèque, modèles, archives) ou la réponse à une écriture ne relit que la session. Un jeton `/api/v1`, un contenu intégré ou la réponse à un participant n’y est pas relu en route.
- À un seul pod, une base muette ne coupe personne tant qu’elle se tait.
- Une session remplacée pendant un export (nouvelle connexion, preuve d’identité) arrête cet export : il se relance.
- Un lien visiteur ramené à la lecture ne coupe pas une lecture du tableau déjà en route. Présentation, votes et commentaires s’arrêtent.
- À plusieurs pods, une réponse lente sans compte connu (contenu intégré, jeton `/api/v1`, participant) ou sans tableau déclaré se coupe à tout retrait : la page redemande.
- Un rôle abaissé, de l’édition à la lecture, ne coupe pas un envoi déjà en route : la personne garde le droit de lire.
- Demandes d’un tableau relayées à son pod : D4. Appels et visites : D6. Aucun essai sur un vrai cluster.
