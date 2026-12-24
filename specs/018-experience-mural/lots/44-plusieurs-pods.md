# Lot 44 · Plusieurs pods, ajoutés ou retirés sans couper personne

**But.** Ajouter ou retirer des pods pendant que les gens travaillent, pour une organisation de 45 000 personnes. Demande du propriétaire, 23 décembre 2026 : « Je ne peux pas anticiper le succès de l’application, mais l’État de Genève, c’est 45 000 personnes. Donc peut-être faut prévoir beaucoup plus que ce que j’annonce là. Et gérer le fait que le multipod puisse permettre de dimensionner en live. » Tâche T59.

**Cible, hypothèse à confirmer :** 45 000 comptes, 3 000 personnes connectées en même temps (environ une sur quinze), 500 tableaux ouverts, 120 éditeurs sur un même tableau, 200 000 tableaux. Un pod peut disparaître à tout moment sans perdre une modification confirmée.

## Point de départ, relevé dans le code le 24 décembre (`c90b1c3`)

- La base est un fichier SQLite sur un volume privé, un seul écrivain. Le modèle OpenShift fixe un réplica ; la bascule à deux versions impose le même nœud et le même volume. Aucun second pod ne peut donc partager la charge aujourd’hui.
- L’accès aux données est synchrone. 142 des 332 fichiers `.mjs` du serveur contiennent du SQL ; la suite d’essais lui fait préparer **1 611 requêtes distinctes**. Une base neuve contient 207 tables, 135 déclencheurs, 127 index et 2 vues, avant les contrats facultatifs.
- PostgreSQL 16 analyse 1 101 de ces requêtes sans autre changement que la forme des paramètres. 175 visent une table absente de l’essai (contrats facultatifs, tables internes de SQLite). **335 au moins sont à réécrire**, surtout pour le JSON. Être analysée ne prouve pas qu’une requête rend le même résultat.
- Déplacer un post-it fait 16 appels SQL, en créer un 21, ouvrir un tableau de 200 notes 24, déplacer 200 post-it ensemble 1 412.
- `server/live.mjs` et `server/index.mjs` appellent le stockage à 410 endroits. 213 des 573 fichiers d’essai du produit ouvrent SQLite ou le stockage directement, et 14 scripts emploient `node:sqlite`.
- En mémoire du processus : présence, laser, suivi, réactions, présentation, sous-groupes, manche privée, appels, connexions SSO en attente et limites de trafic.
- Clés aléatoires recréées à chaque démarrage, au moins huit : copies synchronisées, collage d’atelier, déplacement d’espace, regroupement de notes, dernier éditeur, commentaires et présence des visiteurs, classement du quiz. Un aperçu préparé sur un pod serait refusé par un autre.
- À côté de la base, sur le volume : la clé des liens visiteurs et les fichiers des versions précédentes de l’interface.
- Tâches de fond d’un seul processus : sessions, fichiers joints, imports, liens visiteurs, activités, intégrations, objets supprimés, versions, classement.

## Cadre fixé par le propriétaire, 23 décembre

« À toi de prévoir dans les descripteurs OpenShift un pod PostgreSQL, un déploiement dédié pour ça aussi. On peut peut-être garder ça pour la fin. Pas besoin de partir sur quelque chose de très long alors que les fonctionnalités sont les plus importantes à faire. Peut-être ça c’est en dernier qu’il faut le faire. »

La base est donc **PostgreSQL**, dans son propre pod, livrée avec les descripteurs du projet : aucun service extérieur à demander. Le lot passe **en dernier**, après tous les lots fonctionnels et la recette. L’étude ouverte le 23 décembre a été arrêtée à cette demande ; elle n’avait rien produit.

## Mise à jour sans coupure, exigence du propriétaire, 23 décembre

« Une exigence, c’est aussi de pouvoir déployer une nouvelle version de l’application sans downtime en utilisant le mécanisme d’OpenShift qui le permette. »

**Déjà livré, à essayer sur un vrai cluster :** le mode roulant de [rolling.md](../../../docs/operations/rolling.md) emploie `RollingUpdate` ; le nouveau pod prend la main avant l’arrêt de l’ancien. Ses limites : même nœud, même volume, un seul réplica ; première mise en place en `Recreate` ; appels et certaines animations perdus à la bascule ; tout changement de structure de la base demande une maintenance ; les onglets ouverts gardent l’ancienne page.

**À tenir par ce lot :**

- Toute mise à jour ordinaire passe par `RollingUpdate`, `maxUnavailable: 0`, sonde de disponibilité, arrêt propre et `PodDisruptionBudget`, sur des nœuds différents, sans fenêtre.
- Un changement de structure se fait en deux livraisons : ajouter, puis retirer quand plus aucun pod ancien ne tourne. Deux versions qui se suivent travaillent ensemble sur la même base, dans les deux sens.
- Vote, minuteur, présentation, mode privé et saisie en cours survivent à la bascule. Un appel se rétablit seul ou l’annonce.
- Un onglet ouvert apprend qu’une version est parue et propose de recharger au bon moment, sans perdre une saisie.
- Preuve : une mise à jour et un retour pendant que des personnes écrivent, sans requête refusée ni modification confirmée perdue. Relever la durée de reconnexion.

La mise à jour de PostgreSQL lui-même coupe tant qu’il n’a qu’un pod : le dire.

## Étape 1 : la décision

[ADR-0007](../../../docs/adr/0007-postgresql-et-plusieurs-pods.md), acceptée le 24 décembre ; la fiche disait 0005, numéro déjà pris. Recommandation : chaque tableau ouvert appartient à un pod par un bail, avec un petit canal pour les droits et les comptes. [Maquette et mode d’emploi](44-maquette/README.md). **La suite attend l’accord du propriétaire.**

## Tranches suivantes

SQLite reste la base en service jusqu’à la tranche 8. Les tables se référencent d’un domaine à l’autre : la base ne peut pas basculer par morceaux, seul le code avance par domaines.

| Tranche | Contenu | Preuve attendue |
|---|---|---|
| 1. Une seule porte | Toute ouverture de base passe par un module ; un essai refuse `node:sqlite` ailleurs. Aucun changement visible. | Suite actuelle verte |
| 2. Le dialecte, **point d’arrêt** | Schéma, déclencheurs et requêtes pour PostgreSQL. Les essais y passent par un pont synchrone, sans réécrire le serveur ; ce pont ne sert jamais en production. | Même suite sur les deux bases, en CI |
| 3. Reprise et retour | Copie SQLite vers PostgreSQL, puis l’inverse | Aller-retour sans différence, durée sur 2,1 Gio |
| 4. Moins d’appels | Regrouper geste, lot, ouverture et relecture des droits, encore sous SQLite | Plafond d’appels par geste tenu par un essai |
| 5. Corps à deux modes, par domaines | D’abord le contexte de transaction, puis les domaines dans l’ordre ci-dessous, une livraison chacun, encore sous SQLite | Suite verte sur les deux bases, et deux tableaux entrelacés sous PostgreSQL |
| 6. Plusieurs pods | Routes asynchrones, bail et cession, relais authentifié, canal, ateliers repris, tâches de fond | Épreuves de la maquette sur le vrai serveur |
| 7. OpenShift | PostgreSQL à part (volume, Service interne, Secret, règle réseau, image par empreinte, UID arbitraire), Canevif à plusieurs réplicas, `HorizontalPodAutoscaler`, `PodDisruptionBudget`, base externe possible, `compose.yaml` | Montée, descente, mise à jour, sauvegarde et restauration sur un cluster d’essai |
| 8. Bascule | Recette du propriétaire, puis retrait de SQLite une version plus tard | Accord écrit du propriétaire |

**Ordre des domaines de la tranche 5**, du plus isolé au plus risqué. Fichiers contenant du SQL, puis `prepare` écrits dans ces fichiers.

| Ordre | Domaine | Fichiers | `prepare` |
|---|---|---|---|
| 1 | Recherche, bibliothèque, modèles | 4 | 22 |
| 2 | Commentaires, conversation, notifications | 6 | 23 |
| 3 | Comptes, sessions, connexion | 10 | 49 |
| 4 | Espaces, administration, annuaire, accueil | 35 | 136 |
| 5 | Fichiers joints, images, versions, intégrations | 18 | 119 |
| 6 | Ateliers, votes, activités, présentation, appels | 23 | 163 |
| 7 | Visiteurs | 5 | 71 |
| 8 | Tableau et cœur commun (`store.mjs`, 9 473 lignes) | 44 | 343 |

Le classement suit le nom des fichiers : c’est un ordre de grandeur. `store.mjs` prépare en plus environ 110 requêtes depuis une liste.

**Comment convertir sans tout réécrire d’un coup.** Le corps d’une transaction devient un générateur qui demande ses lignes au lieu de les lire. Sous SQLite, il se joue d’un trait : rien ne s’intercale, et le code pas encore converti peut l’appeler tel quel. Sous PostgreSQL, le même corps attend chaque réponse. [Essai](44-maquette/deux-modes.mjs) : même état final sur les deux bases avec cent transactions entrelacées, 14 µs au lieu de 12 par transaction sous SQLite. Une fois SQLite retiré, la réécriture en `async` est mécanique.

On convertit donc d’abord ce que les autres appellent, et le cœur en dernier. Le contexte de transaction vient avant tout : `liftedLocks`, `writingActivityBatch`, `objectThreads` et `plannerWrites` sont aujourd’hui communs à tout le processus.

**Sort du reste, tranche 6.**

- Tâches de fond : un verrou PostgreSQL par tâche, un seul pod la fait ; celles d’un tableau reviennent à son pod.
- Connexions SSO en attente et limites de trafic : dans PostgreSQL. Sinon une connexion commencée sur un pod échoue sur l’autre, et chaque pod ajouté multiplie les essais de mot de passe permis.
- Clé des liens visiteurs et clés aléatoires : tirées d’un Secret commun, une par usage. Fichiers des anciennes interfaces : servis par tous les pods, sans volume partagé.
- Effets d’un tableau sur d’autres (copies synchronisées, classification, plafond des liens visiteurs) : ils parcourent les salles du seul processus. Les faire passer par le canal, avec rattrapage.
- Bascule SQLite de `server/rolling.mjs` : retirée avec SQLite.

## Garde-fous

Aucune migration de données réelles, aucun déploiement, aucun service payant. Une mesure faite dans la session ne vaut pas mesure sur l’OpenShift du propriétaire.

## Décisions prises en autonomie

| Choix | Écarté | Pourquoi | Revenir en arrière |
|---|---|---|---|
| Recommander le bail | Le canal, qui supporte mieux la perte d’un pod | L’atelier reste dans un seul processus ; base moins chargée | L’ADR n’est que proposée ; la maquette joue les deux |
| Une seule base à la fin | Garder SQLite pour les petites installations | Deux dialectes et deux suites d’essais à entretenir | Avant la tranche 8, SQLite est toujours là |
| Garder la maquette dans le dépôt jusqu’à la fin du lot | La laisser disparaître avec la session | Les mesures se rejouent | Supprimer `44-maquette/` |
| Traduire le SQL à la volée, par un traducteur et une bibliothèque de fonctions | Réécrire 335 requêtes à la main, ou tenir deux jeux de requêtes | Un seul SQL à entretenir tant que les deux bases vivent ; les écarts se corrigent au même endroit | Supprimer `server/postgres/` ; rien ne l’emploie |
| Contrôle PostgreSQL à part, hors de « CI Success », lancé quand la traduction ou le pont changent | Le rendre obligatoire, ou le jouer à chaque push | PostgreSQL n’est pas encore en service : les autres lots n’ont pas à payer pour lui. Seul `postgres-dialect.test.mjs`, rapide, reste dans la suite requise et signale un SQL intraduisible | Ajouter le job à `product.yml` |
| Une base PostgreSQL par fichier de base, recopiée d’un modèle | Un schéma PostgreSQL par fichier | Les noms restent inchangés, la copie prend moins de 0,1 s | Dans `tests/postgres/` seulement |
| Plein texte par mots normalisés et recherche de sous-chaîne | `tsvector` | Mêmes résultats que `fts5` ; un index trigramme reste possible | Dans `compatibility.sql` |
| Étape A : grouper sous le stockage, dans l’accès à PostgreSQL | Réécrire chaque geste en grandes requêtes | Les règles de droits et leur ordre restent où ils sont ; SQLite ne change pas | Retirer `transact` et `announced` du pont |
| Rejouer le travail quand une écriture envoyée en retard est refusée | Traduire le refus | Même refus, au même endroit, sans liste à tenir | – |
| Réparer au démarrage les reçus de réactions sans objet | Refuser la base | Elle est servie aujourd’hui ; le reçu ne sert plus | Retirer l’appel dans `store.mjs` |
| Appliquer les axes de `plan-eng-review` sans ses questions | Interroger le propriétaire à chaque choix | Consigne d’autonomie | Relancer la revue |
| B1 : un réglage unique, l’adresse dans `MONAPP_DB` | Une dizaine de variables | Un seul endroit dit quelle base sert ; un mot de passe y est refusé | `server/postgres/location.mjs` |
| B1 : classement `C` exigé | Le classement de l’installation | Même ordre des listes et mêmes majuscules que SQLite | `requireFitDatabase` |
| B1 : StatefulSet pour la base | Un Deployment, mot du propriétaire | Lui seul garantit qu’il n’y a jamais deux PostgreSQL sur un volume ; c’est bien un déploiement dédié | `render-postgres.mjs` |
| B1 : image `sclorg/postgresql-16-c9s`, figée par empreinte | L’image officielle `postgres` ; un opérateur | Faite pour un UID quelconque et la racine en lecture seule ; aucun opérateur à installer | L’option `--image` |
| B1 : un rendu à part, appliqué en dernier | Changer le modèle OpenShift | SQLite reste le défaut ; même usage que le SSO et l’IA | Ne pas l’appliquer |
| B1 : index de recherche refait au premier démarrage | Le recopier | SQLite ne rend pas le texte qu’il a reçu | – |
| C passe avant B2 ; SQLite reste la base par défaut jusqu’à la fin de C (décision du pilotage, 24 décembre) | Retirer SQLite d’abord | Le propriétaire essaie chaque préversion et garde ses données dans SQLite | Chaque push se livre sur les deux bases |
| C : des postes, plusieurs fils ayant chacun son stockage et sa connexion | Réécrire les 926 `prepare` en asynchrone, domaine par domaine | Les règles et leur ordre ne changent pas ; SQLite garde son chemin ; le gain arrive par les travaux chauds | `MONAPP_BOARD_DESKS=0` |
| C : le cœur du tableau et l’ouverture d’abord | L’ordre de la tranche 5, du plus isolé au plus risqué | Mesuré : ils portent l’accusé et l’ouverture ; les autres domaines ne pèsent rien dans la charge | – |
| C : avant d’écrire, le fil principal attend ce que les postes ont en cours | Verrouiller chaque lecture de droit | Un droit retiré s’enregistre avant ou après une écriture et sa publication, jamais entre | `settle` dans `board-desks.mjs` |
| C3 : une instruction relue à la main porte sa marque, `/* board … */`, à côté du code | Une liste de textes recopiés dans `footprint.mjs` | Elle suit l’instruction quand on la change, et la raison se lit au même endroit | `marked` dans `footprint.mjs` |
| C3 : une clé commune à tous les fils, tirée au démarrage | La ranger dans la base | Rien de secret n’est écrit ; D la tirera d’un Secret | `process-keys.mjs` |
| C : une page n’a qu’une seconde de travail en attente | Refuser au-delà d’un nombre fixe | Un gros planificateur prend une seconde sur PostgreSQL ; un nombre fixe bloquait tout le service | `writesAllowed` dans `live.mjs` |
| C : la même demande de création rend le même tableau, rangée avec les demandes d’import | Une table neuve | Aucun changement du schéma SQLite | `earlierBoard` dans `store.mjs` |
| C2 : une page garde deux écritures seules en file, pas plus | La seule borne d’une seconde, calculée sur les écritures passées | Une rafale lourde après des gestes légers retenait tout le service ; un tableau joue de toute façon ses écritures une à une | `waitingApart` dans `live.mjs` |
| C2 : trois déclencheurs sortent avant de lire le JSON | Un déclencheur récrit à la main, ou une étape `0002` | Une seule source, et `0001` se régénère tant qu’aucune base PostgreSQL n’est en service ; SQLite ne change pas | `idle` dans `dialect.mjs` |
| C2 : un verrou commun aux rangs et aux totaux du service | Un ordre fixe à respecter partout ; des séquences | Un verrou unique ne se croise pas ; les rangs restent sans trou, comme sous SQLite | `cv_tally` dans `compatibility.sql` |
| C2 : les arrivées simultanées d’un tableau se lisent ensemble, huit au plus | Garder leurs suppléments d’une fois à l’autre | Rien ne survit au travail : aucun droit périmé possible | `createOpenings` dans `live-opening.mjs` |
| B1 : JSON lu une fois par déclencheur, comparaison exacte en cas de doute | Récrire les déclencheurs à la main | Une seule source, le schéma SQLite | `cachedJson` dans `dialect.mjs` |

## Résultat de l’étape 1

Mesures dans l’ADR. Limites :

- Quatre processeurs partagés entre pods, PostgreSQL et banc ; aucun réseau réel, le délai de 1 ms est simulé.
- La maquette n’a ni les règles du produit, ni ses déclencheurs, ni ses ateliers : elle compare deux organisations, elle ne donne pas la capacité de Canevif.
- Un pod tué refuse aussitôt les connexions. Un nœud perdu ne répond plus : compter alors la fin du bail, 4 à 5 s.
- Le refus d’un pod réveillé par le numéro du bail a été vu dans quatre essais sur cinq. Dans le dernier, ce pod n’avait plus rien à écrire et le banc l’a signalé.
- Le relais entre pods, sans authentification dans la maquette, reste à concevoir.
- La base est arrêtée net puis relancée sur le même disque ; la perte du disque n’est pas essayée.
- Le comptage a joué deux fois la suite produit : 3 383 réussis, 67 ignorés ; puis un échec, dans `private-heavy-reveal`, machine chargée et comptage actif.

## Résultat de la tranche 1

`server/database.mjs` est la seule porte. `tests/product/database-gate.test.mjs` refuse le module SQLite et tout `BEGIN`, `COMMIT` ou `ROLLBACK` ailleurs dans `server/` et `scripts/`. Deux exceptions nommées, parce que leur code s’exécute dans une autre image : `scripts/check-container.mjs` et `retour-general.mjs`. Un cas à part, le traducteur de la tranche 2, qui lit le mot « begin » sans rien exécuter. L’essai regarde le texte des fichiers `.mjs`, `.js`, `.ts` : un nom de module construit à l’exécution lui échapperait. Les essais du produit, eux, ouvrent encore SQLite directement.

Seule différence de comportement : si SQLite annule de lui-même la reprise des auteurs de notes, l’erreur d’origine remonte au lieu de « no transaction is active ».

Suite produit : 3 454 essais, 3 387 réussis, 67 ignorés comme avant, aucun échec. Bancs du lot 63, ancien et nouveau code en alternance, 120 personnes, 5 000 objets, phases raccourcies à 12 et 15 s :

| Mesure, p95 de confirmation en ms | Avant | Après |
|---|---|---|
| `load.mjs`, sans délai ajouté, trois passages | 26,4 ; 26,4 ; 26,7 | 27,1 ; 26,3 ; 26,9 |
| `load-session.mjs`, édition, deux passages | 56 ; 53 | 51 ; 61 |
| `load-session.mjs`, vote | 64 ; 68 | 54 ; 64 |
| `load-session.mjs`, présentation | 64 ; 82 | 63 ; 68 |

Aucune perte visible : l’écart entre deux passages du même code dépasse l’écart entre les deux codes. Phases `prive`, `suivi` et `coupure` non rejouées.

## Résultat de la tranche 2, point d’arrêt atteint

La suite produit tourne sur PostgreSQL 16 sans modifier le serveur, et la liste de ce qui diffère est tenue par le contrôle. SQLite reste seul et par défaut ; son schéma n’a pas changé. Rien en service n’importe la traduction ; `pg` n’est qu’une dépendance de développement.

**Comment la rejouer.** `tests/postgres/run.sh` démarre un PostgreSQL jetable, joue tous les essais et compare le résultat à [ecarts.mjs](../../../tests/postgres/ecarts.mjs). `run.sh tests/product/x.test.mjs` pour un seul. En CI : [postgres.yml](../../../.github/workflows/postgres.yml).

| | SQLite | PostgreSQL, par le pont |
|---|---|---|
| Essais | 3 481 | 3 451 comptés, un fichier coupé à 300 s puis rejoué vert (détail ci-dessous) |
| Réussis | 3 414 | 3 355 |
| Ignorés, comme avant | 67 | 66 |
| Écarts attendus | | 23 |
| Gros lots hors délai | | 7 |
| Durée, quatre processeurs | 8 min | 22 min |

Le passage complet a coupé `sticky-reaction-compensation-transition` : le pont recréait un schéma témoin instruction par instruction. Corrigé, ce fichier passe ; lui, `visitor-edit-limits` et les comparaisons directes ont été rejoués, pas la suite entière.

En CI, le contrôle tourne en six parts. `attachment-transcription` y attend environ 300 s avec Node 24.22.3, sur SQLite aussi et dans la CI requise ; avec 24.24.0, quelques secondes. Cause non cherchée, étrangère à la base.

**Ce qui diffère, nommé et motivé dans `ecarts.mjs`.** Rien n’est ignoré : chaque essai est joué, un échec sans la trace attendue ou hors de la liste fait échouer le contrôle, un essai de la liste qui passe aussi. Un essai écarté s’arrête à son premier échec : ce qui suit dans cet essai n’est pas prouvé sur PostgreSQL.

- 13 essais copient le fichier de la base ou en lisent les octets (journal WAL, empreinte, ancienne image) ; 2 autres échouent parce que `prepare-organization-sso.mjs` commence par cette copie. Propre à SQLite : la tranche 3 devra donner leur équivalent.
- 6 posent ce que seul SQLite sait faire : fonction JavaScript dans la base (2), `ignore_check_constraints` (2), `ON CONFLICT ROLLBACK` (1), `INSERT OR REPLACE` d’une ancienne version (1).
- 2 tiennent au pont : ancienne base migrée sur place, copie pendant qu’un autre processus sert.
- 7 gros lots dépassent leur délai, sur `area-batch`, `mind-map`, `one-person-load` et `visitor-edit-limits`. `slow` en nomme 11 : les autres passent ou non selon la charge.

**Ce que ce vert ne prouve pas.**

- La concurrence : un verrou unique met tous les écrivains à la file, comme SQLite, et `cv_next_id` n’est sûr que grâce à lui.
- L’abandon d’une transaction à la première erreur : le pont pose un point de reprise avant chaque instruction.
- L’ouverture d’un magasin neuf : son schéma et ses premières lectures, toujours les mêmes, se jouent sur un SQLite témoin puis se recopient. `EXPLAIN`, `sqlite_schema` et les `PRAGMA` répondent aussi depuis ce témoin ; `integrity_check` répond toujours « ok ».
- L’ordre des déclencheurs d’un même événement : alphabétique sous PostgreSQL. Aucun essai n’en a souffert.
- Une requête sans `ORDER BY` rend ses lignes dans un autre ordre.

**Différences connues de la traduction**, sans effet dans la suite : `json()` garde les espaces ; un caractère nul ou une moitié d’emoji dans un JSON se lit « � » ; un texte et un nombre écrits tous deux dans la requête se comparent (`'1' IN (1)`) ; une division entre nombres sortis d’un JSON ne s’arrondit pas ; `json_set` ne crée pas les niveaux intermédiaires ; `rowid`, `REPLACE` et la division d’une somme sont refusés.

**Coût mesuré.** Machine de quatre processeurs, PostgreSQL local sans durabilité ni réseau : un ordre de grandeur favorable.

| Une requête par clé, médiane (p95) | SQLite | PostgreSQL direct, `pg` | Par le pont |
|---|---|---|---|
| Lecture | 2 µs (4) | 55 µs (88) | 118 µs (194) |
| Insertion | 7 µs (18) | 71 µs (144) | 173 µs (548) |

Le nombre de requêtes pèse plus que leur durée : 600 objets ajoutés d’un geste dans une zone demandent **environ 11 500 allers-retours**, 19 par objet, points de reprise compris dans les mêmes allers-retours. 0,75 s sous SQLite, plus de 7,7 s par le pont, où l’essai échoue à son délai. Par calcul : environ 0,7 s de requêtes avec `pg` seul, et 11 s de plus avec 1 ms de réseau par appel.

**Avis : la suite vaut son coût si plusieurs pods restent voulus, à condition de commencer par la tranche 4.** Le risque du dialecte est réduit à la liste ci-dessus : un seul SQL, un traducteur d’environ 1 000 lignes et 200 lignes de fonctions, aucune règle du produit réécrite. La résistance est ailleurs, dans le nombre d’appels et dans les transactions synchrones. Restent les tranches 3 à 8 : 145 fichiers et 926 `prepare` à rendre asynchrones, soit l’essentiel du travail. La tranche 4 profite aussi à SQLite et ne préjuge pas de l’accord ; si un gros lot n’y tombe pas à une ou deux requêtes par objet, s’arrêter là.

**Défaut du produit révélé, non corrigé.** `stickyReactionCompensationConsistent` (`server/sticky-reaction-compensation-schema.mjs`) donne le même alias `n` à deux tables : SQLite compare alors `n.board_id` et `n.created_revision` à elles-mêmes, et ce contrôle de démarrage est plus lâche qu’écrit. Le corriger peut refuser une base aujourd’hui acceptée : à décider à part.

### Chemin raccourci proposé

PostgreSQL est accepté, et aucune donnée de production n’est à protéger. On peut donc abandonner ce qui ne servait qu’à faire vivre deux bases : retour vers SQLite, corps à deux modes, livraison domaine par domaine sous SQLite, recette longue avant retrait.

| Étape | Contenu | Taille estimée | Preuve |
|---|---|---|---|
| A. Moins d’appels | Tranche 4 telle quelle, sur les gros lots d’abord | un lot | La liste `slow` vide |
| B. PostgreSQL en service, un seul pod | Schéma PostgreSQL figé dans un fichier et numéro de version, à la place de l’examen de `sqlite_schema` ; accès encore synchrone, repris du pont sans son témoin SQLite ; reprise à sens unique d’une base SQLite migrée ; sauvegarde et restauration ; `compose.yaml` et OpenShift. SQLite quitte le service, avec ses migrations, ses contrats de transition et les essais de fichier | deux lots | Suite obligatoire sur PostgreSQL seul ; base d’essai du propriétaire reprise et comparée ligne à ligne |
| C. Accès asynchrone | 145 fichiers, 926 `prepare`, directement en `async`, le contexte de transaction d’abord. Verrou unique retiré à la fin | cinq ou six lots, l’essentiel du coût | Essais de concurrence entre tableaux |
| D. Plusieurs pods | Tranches 6 et 7 : bail, relais, tâches de fond, montée et descente | trois lots | Épreuves de la maquette sur le vrai serveur |

Le nombre de lots est une estimation, pas une mesure. Deux réserves sur l’étape B : une requête bloque le serveur, comme aujourd’hui, mais plus longtemps, ce qui convient à une installation d’essai et non à 120 éditeurs ; et une base passée à PostgreSQL ne revient pas à SQLite, donc la copie SQLite d’origine se garde. Le traducteur reste jusqu’à la fin de C, où chaque requête s’écrit alors directement pour PostgreSQL.

**Recommandation : A, puis B, puis C et D.** B donne tôt un PostgreSQL réel à essayer, et supprime la seconde base avant le gros du travail.

## Résultat de l’étape A

**Principe.** Un appel est un aller-retour dont le serveur attend la réponse ; c’est lui qui coûte 1 ms, pas la requête. Trois fichiers de `server/postgres/`, inconnus de SQLite :

- `round-trips.mjs` : dans une transaction, les écritures attendent et partent avec la lecture suivante ou avec `COMMIT`. Une écriture refusée en retard annule tout et rejoue le travail, une instruction à la fois : le refus retrouve sa place et son message.
- `foresight.mjs` : apprend, par méthode du stockage, quelles lectures suivent et d’où viennent leurs valeurs ; l’appel suivant les demande ensemble. Un plan ne garde ni identifiant, ni texte, ni droit. Tant que le code n’a pas commencé à parcourir une liste, elle ne la demande pas : une personne refusée ne fait pas lire tout un lot.
- `footprint.mjs` : dit si une écriture a pu changer une lecture déjà faite. Dans le doute, elle se refait. Rien ne se garde d’une transaction ou d’un appel à l’autre.

Le reste est dans le produit : une lecture ou un contrôle par geste au lieu d’un par objet.

| Geste | Appels avant | Appels après |
|---|---|---|
| Créer, déplacer, colorer | 20, 15, 11 | 2 |
| Écrire | 19 | 4 |
| Supprimer, rétablir | 23, 26 | 3 |
| Relire ses droits | – | 3 |
| Ouvrir un tableau | 24 | 5 |
| Coller 200 objets | 3 208 | 3 |
| Grouper ou déplacer 200 | 1 409, 1 411 | 3 |
| Supprimer 200 | – | 5 |
| 32 personnes qui modifient à la fois | – | 3 |
| Zone autour de 599 objets | environ 11 500 | 10 |
| **Lecture d’un visiteur** | – | **6** |
| Présence | – | 0 |
| **Lecture HTTP d’un tableau** | – | **7** |
| **Commenter** | – | **8** |
| **Voter** | – | **11** |
| **Écriture d’un visiteur** | – | **15** |
| Visiteur : coller, déplacer, annuler 200 | jusqu’à 2 600 | 15, 15, 20 |

« – » : non mesuré avant. Les gestes en gras dépassent cinq appels. Commenter et voter relisent la session après la lecture de la demande, soit quatre appels ; un visiteur vérifie son lien dans une transaction à part, puis dans celle de l’écriture. Ces contrôles restent séparés : les réunir demanderait de les réécrire.

Ces nombres valent à partir du deuxième ou troisième geste du même genre après un démarrage. Le tout premier coûte davantage : une vingtaine d’appels pour un lot de 200.

`tests/product/database-calls.test.mjs` tient ces plafonds, sous SQLite, dans la suite obligatoire. `tests/product/round-trips.test.mjs` éprouve la couche. `tests/product/replayed-transactions.test.mjs` refuse chaque fin de transaction une fois : un travail rejoué ne doit rien compter deux fois.

**La charge de 120 éditeurs.** Banc du lot 63 : 120 éditeurs, 5 000 objets, 35 s, dont 30 personnes qui écrivent et 30 qui déplacent sans arrêt. Le rythme est de 240 modifications par seconde, et de 600 pendant quatre secondes.

| Mesure | SQLite avant | SQLite après | PostgreSQL à 1 ms, un appel par requête | PostgreSQL à 1 ms, étape A |
|---|---|---|---|---|
| Modifications enregistrées | 9 840 sur 9 840 | 9 840 sur 9 840 | 972 | **9 840 sur 9 840** |
| Personnes déconnectées | 0 | 0 | 120 | **0** |
| Accusé, p95 | 107 à 109 ms | 107 à 109 ms | 21,3 s | **2,9 et 4,5 s** |
| Frappe des autres, p95 | 246 à 272 ms | 248 à 264 ms | – | 0,6 et 1,6 s |
| Déplacement des autres, p95 | 182 à 184 ms | 182 à 183 ms | – | 0,3 et 0,6 s |
| Ouverture, p95 | 629 à 688 ms | 617 à 648 ms | 3,2 s | 1,6 et 1,9 s |

SQLite : trois passages alternés de chaque version, aucune régression. PostgreSQL : deux passages, sur la même machine de quatre cœurs que le serveur et les 120 clients.

**Le but est atteint pour les données, pas pour la vitesse.** Tout s’enregistre et personne n’est déconnecté, mais pendant la pointe l’accusé prend plusieurs secondes et le banc échoue sur son seuil de latence. Le réseau n’est plus en cause : une modification coûte environ 1 ms de déclencheurs dans PostgreSQL, et une seule connexion bloquante les enchaîne. Il faudra des déclencheurs allégés (étape B) et l’accès asynchrone (étape C).

Trois causes ne se voyaient pas geste par geste, seulement sous cette charge :

- chaque geste relisait son objet avant d’entrer dans l’envoi groupé. La transaction le vérifiait déjà ; elle seule le fait maintenant. Un objet qui ne se groupe pas arrête l’envoi, passe seul à sa place, puis les suivants repartent ;
- dans un envoi groupé, chaque geste relisait la révision que le précédent venait de changer. Session, accès, étendue et identité d’organisation restent vérifiés pour chacun ; 32 gestes coûtent 3 appels au lieu de 65 ;
- les aperçus de frappe et de déplacement interrogeaient la base objet par objet, dix fois par seconde. Une lecture vaut pour tous les objets d’un passage.

**Dans PostgreSQL même.** Les gros lots restants attendaient PostgreSQL, non le réseau. Trois causes, corrigées :

- le traducteur rend un `IF` par condition de déclencheur : `NULL AND …` y calculait toute la suite, vingt extractions JSON par écriture ;
- les requêtes partent avec un plan générique (`plan_cache_mode=force_generic_plan`) : un plan sur mesure calcule d’avance ces extractions. L’étape B doit garder ce réglage ;
- l’historique d’un visiteur cherche chaque ligne du journal par sa clé : sans statistiques, la jointure relisait tout le journal à chaque étape.

Déplacer un planificateur de 453 objets passe ainsi de 2,5 s à 0,6 s d’écriture, en trois appels. **C’est encore trop lent pour l’essai qui en demande trois par seconde : il reste seul dans la liste `slow`, qui en comptait onze.** Le raccourcir demande d’alléger les déclencheurs de `board_objects`, donc le schéma : à voir en étape B.

**`stickyReactionCompensationConsistent`.** Le contrôle dit maintenant ce qu’il a toujours vérifié, et une base acceptée le reste. L’écart qu’il ne voyait pas, un reçu dont la note a été remplacée, est compté par `endedStickyReactionReceipts` : le contrôle avant livraison le signale (`stickyReactionReceiptsEnded`), le démarrage retire ces reçus. Ils ne portent que l’annulation d’un effacement de réactions, valable trente minutes. Le schéma ne change pas.

## Résultat de l’étape B, première partie (B1)

**Changement au plan, décidé par le pilotage le 24 décembre.** SQLite reste la base par défaut et n’est pas retiré : la branche reste livrable et les préversions continuent. PostgreSQL devient une vraie base de service, choisie par `MONAPP_DB=postgres://…`. **Le retrait de SQLite est la partie B2, sur feu vert du pilotage.**

[Guide d’exploitation](../../../docs/operations/postgresql.md) : installer, sauvegarder, reprendre une base SQLite, changer le schéma.

**Ce qui existe.**

- **Schéma figé** dans `server/postgres/schema/`, numéroté, avec une empreinte par étape et neuf contrats facultatifs. `node scripts/postgres-schema.mjs` le compare à celui de SQLite ; la suite obligatoire échoue s’ils se séparent. Tant qu’aucune base n’est en service, `--write` le réécrit.
- **Écrivain unique exigé.** Un verrou PostgreSQL tenu par la liaison du service. Un second pod attend 32 s, puis s’arrête en nommant celui qui sert. Un service qui retrouve la base après qu’un autre l’a servie s’arrête aussi.
- **Refus certains** : une liste fermée de codes. Tout le reste est un doute. Une liaison perdue pendant `COMMIT` donne `database_link_lost` (503), n’est jamais rejouée, et la page redemande avec le même identifiant de geste.
- **Deux comptes.** Le service lit et écrit des lignes, rien d’autre, et refuse de démarrer avec un compte puissant. Le mot de passe se lit dans un fichier, la liaison est chiffrée et vérifiée.
- **Reprise d’une base SQLite**, à blanc puis réelle, dans une seule transaction, chaque valeur comparée. L’original n’est jamais ouvert. Essayée sur des bases synthétiques seulement : 200 605 lignes et 200 Mio de fichiers joints en 19 s, à blanc.
- **Compose et OpenShift** : PostgreSQL dans son propre pod et son propre volume, ou une base déjà fournie.

**Déclencheurs allégés.** Chaque déclencheur relisait le JSON de l’objet pour chaque condition ; il le lit maintenant une fois. Une modification (objet, puis opération), 2 000 objets, médiane : **1,46 ms avant, 0,59 à 0,73 ms après.**

**La charge de 120 éditeurs**, même banc et même machine que l’étape A, 5 000 objets, 35 s, réseau simulé à 1 ms. p95 en ms ; 9 840 modifications sur 9 840 et aucune personne déconnectée dans tous les passages.

| | Étape A | B1, par le pont, mêmes conditions | B1, vrai service, avec statistiques | SQLite, le même jour |
|---|---|---|---|---|
| Accusé | 2 900 et 4 500 | 1 361 et 1 665 | **638, puis 539** | 111 |
| Frappe des autres | 600 et 1 600 | 450 et 538 | 404 et 421 | 263 |
| Déplacement des autres | 300 et 600 | 240 et 287 | 261 et 259 | 185 |
| Ouverture | 1 600 et 1 900 | 1 696 et 1 715 | **2 547 et 2 472** | 645 |

**Le seuil du banc, 250 ms d’accusé, n’est toujours pas tenu**, et l’ouverture est plus lente qu’à l’étape A ; cause non cherchée. Le passage de 638 à 539 suit une correction du traducteur, avec un seul passage de chaque côté. PostgreSQL tournait sans durabilité (`fsync` coupé) : un disque réel ajoutera son temps à chaque confirmation. Le reste tient à la liaison unique et bloquante : étape C. Le planificateur de 453 objets déplacé trois fois par seconde reste trop lent, seul dans la liste `slow`.

**Éprouvé sur un vrai Kubernetes jetable**, dans la session (k3s, profil « restricted », UID 1000730000, certificat au nom du Service) : installation, TLS 1.3, autre pod refusé par la règle réseau, pod de la base supprimé puis reprise seule. Cet essai a révélé deux défauts qu’aucun essai de code ne montrait : `.dockerignore` écartait un fichier du schéma, et l’adresse courte de la base ne correspondait pas au certificat d’OpenShift. **Rien n’est essayé sur OpenShift même** : SCC, certificats de service et pilote de stockage restent à qualifier.

**Limites.**

- Un seul pod sert, et un seul PostgreSQL : sa mise à jour interrompt le service.
- Un geste qui attend la base arrête tout le processus, 90 s au plus depuis C1 si elle ne répond plus. La sonde de vie du rendu tolère ce délai.
- Une création HTTP sans identifiant de geste (un tableau neuf en a un depuis C1) peut se doubler si la réponse se perd et que la personne recommence. Le recensement route par route demandé par l’ADR reste à faire, avant l’étape D.
- Un SQLite vide, en mémoire, répond encore aux questions sur le schéma. Il ne contient jamais de ligne et part avec B2.
- `prepare-organization-sso.mjs`, `backup.mjs` et le mode roulant ne travaillent que sur SQLite et le disent. La connexion d’organisation **obligatoire** se prépare donc avant la reprise, pas sur une base PostgreSQL déjà en service.
- Un objet JSON dont seul l’ordre des clés change passe pour inchangé dans un déclencheur ; SQLite y voyait un changement.
- Aucune sauvegarde n’est planifiée : fréquence, durée et lieu reviennent au propriétaire.
- Suites : PostgreSQL, 3 486 essais, 3 391 réussis, 57 ignorés, 35 écarts attendus et un gros lot trop lent, connu ; plus deux fichiers tombés dans V8 par la faute du pont, corrigé et rejoués verts, et un fichier coupé à 180 s. SQLite, 3 612 essais, 3 544 réussis, 67 ignorés ; un échec, un nettoyage périodique compté dans un geste, corrigé dans l’essai et rejoué vert. Aucune des deux n’a été rejouée entière après les corrections de la relecture ; la CI s’en charge.
- CI : la suite entière tourne sur PostgreSQL à chaque changement du serveur, mais n’est pas encore obligatoire.

## Résultat de l’étape C, première partie (C1)

**Où partait le temps.** Une seule connexion, et tout le serveur endormi pendant chaque appel. À 120 éditeurs, l’accusé et l’ouverture venaient des écritures du tableau et de sa lecture à l’arrivée.

**Ce qui change sous PostgreSQL.**

- Le contexte de transaction : ce que les écritures de planificateur, les places de commentaires, les étapes masquées, le plan de présentation et les liens visiteurs gardaient pour tout le processus appartient à une transaction (`transactionState`).
- Des **postes** (`server/board-desks.mjs`), 2 à 4 selon les cœurs. Ils enregistrent les gestes, contrôles des aperçus et ouvertures. Un tableau a sa file ; un autre n’attend pas.
- Un verrou par tableau dans PostgreSQL. Une écriture qui sort de son tableau se rejoue seule, sous le verrou unique (`footprint.mjs`).
- Les droits et la session se relisent dans la transaction de l’écriture.
- Le numéro de révision s’écrit une fois par envoi groupé, sur les deux bases.

**Mesures**, 120 éditeurs, 5 000 objets, 20 s, 4 cœurs, 1 ms de réseau, écriture durable, 80 ms de réseau client comptés. Temps p95 en millisecondes.

| | Accusé | Ouverture | Frappe vue | Déplacement vu |
|---|---|---|---|---|
| PostgreSQL avant, écriture durable | 1 238 | 3 217 | 609 | 354 |
| PostgreSQL après, neuf passages | 163 à 523, médiane 265 | 1 773 à 2 242, médiane 2 002 | 303 à 319 | 177 à 180 |
| SQLite, même code, deux passages | 120 | 914 et 993 | – | – |

**Le but de 250 ms est approché, pas tenu** : trois passages sur neuf passent dessous. Juste avant les dernières corrections de relecture, neuf passages donnaient de 171 à 697, médiane 198 : le bruit d’un passage à l’autre dépasse l’écart entre les deux versions. L’ouverture reste à deux fois celle de SQLite. Sur un PostgreSQL encombré de 80 bases d’essai, l’accusé montait à 520–1 350 ms, dans les deux versions : mesurer sur un serveur neuf. Le disque de la session confirme en 0,07 ms ; un vrai disque ajoutera son temps.

**Coût des deux bases.** Le chemin SQLite n’a pas de poste et ne change presque pas. Le prix est surtout de rejouer deux suites ; rien ne justifie de devancer B2.

**Petits défauts de B1 corrigés** : un tableau créé ne se double plus si la réponse se perd ; un travail rejoué ne débite les compteurs qu’une fois.

**Limites.**

- Tout le reste du serveur écrit et lit encore par le fil principal, une demande à la fois. Une écriture hors du tableau attend les travaux en cours, une seconde de travail par page au plus, et renonce après 30 s. Si la base ne répond plus, le processus s’arrête en 90 s au plus, que la sonde de vie tolère.
- Une rafale arrivée d’un coup échappe à cette borne d’une seconde : seize déplacements d’un planificateur de 453 objets ont fait attendre la création d’un tableau 17 s.
- Supprimer un objet, déplacer un planificateur ou une grille restent sous le verrou unique. Un planificateur de 153 objets demande environ 0,8 s par déplacement : le plus gros point lent restant.
- Les crédits de relecture (étapes masquées, objets lourds) se comptent par poste, et non plus pour tout le serveur. Ils protègent le temps d’un fil, ce qu’ils font toujours.
- Un poste prend environ 100 Mo.
- Un seul pod sert, comme avant.
- `database-calls` a donné une fois 13 appels pour 12 dans une autre session. Rejoué 64 fois sous charge ici : « voter » reste à 11 et « 600 objets » à 10. Cause non trouvée, plafond inchangé.

**Preuves.** Suite SQLite après la dernière fusion : 3 595 réussis, 67 ignorés, trois essais de durée tombés sous charge et repassés seuls. `desks.test.mjs` : 20 essais, rejoués après cette fusion ; les autres essais PostgreSQL datent d’avant elle. Produit sur le vrai service, 105 fichiers : 385 réussis et 15 ignorés sans poste, les deux échecs de `recovery` étant propres au fichier SQLite ; avec les postes, `collaboration` et `line-styles` sont aussi tombés une fois sous charge, puis passés trois fois seuls. Suite entière sur PostgreSQL par le pont : 3 357 réussis, 35 écarts connus ; les délais dépassés pendant que les navigateurs tournaient sont repassés seuls, sauf `organization-audit-changes-runtime`, qui frôle ses 15 s avant comme après ce lot. Neuf parcours, trois moteurs : 81 essais chacun ; `typing-while-saving` est tombé deux fois sous WebKit en parallèle, puis passé trois fois seul. Ces parcours ont montré que la page importait la base et ne s’ouvrait plus : corrigé avant tout push, avec un essai qui l’interdit (`transaction-state.test.mjs`).

## Résultat de l’étape C, deuxième partie (C2)

**Le but est tenu sur cette machine** : accusé p95 sous 250 ms dans neuf passages sur neuf. SQLite reste la base par défaut ; son schéma ne change pas.

**Ce qui change sous PostgreSQL.**

- Passent par les postes, sous le verrou de leur seul tableau : lots, zones, grilles, planificateurs, mises en forme, suppressions et retours, réactions, commentaires, votes et minuteur. Les votes arrivés ensemble s’enregistrent d’un coup.
- Une rafale lourde n’attend plus dans la file commune. Une page y garde deux écritures seules ; le reste de ses messages attend chez elle.
- `board_workshop_tools_guard`, `board_workshop_shape_tools_guard` et `board_grid_area_require_update_permit` sortent sans lire le JSON quand leur condition est forcément fausse.
- Les arrivées simultanées d’un tableau partagent la lecture des objets et des suppléments. Session, accès et rôle se lisent pour chacun.
- La session et l’état du compte dans l’annuaire se lisent en un aller-retour au lieu de deux, à chaque demande.

**À la bascule**, pour les deux bases : avant de se vider, l’ancien serveur répond encore 250 ms avec `Connection: close`. Le relais rend ainsi presque toutes ses connexions avant leur fermeture. Le refus d’une demande sur 21 996 doit se raréfier ; une connexion restée au repos pendant ces 250 ms peut encore le provoquer. Non rejoué sur 74 bascules.

**Mesures**, même machine, neuf passages chacune, 120 éditeurs, 5 000 objets, 20 s, 1 ms de réseau, écriture durable. Temps p95 en millisecondes, médiane puis étendue.

| | Accusé | Ouverture | Frappe vue | Déplacement vu |
|---|---|---|---|---|
| C1 rejoué ici | 126 (117 à 133) | 1 610 (1 524 à 1 677) | 302 | 175 |
| C2 | 124 (115 à 202) | 1 285 (1 262 à 1 412) | 305 | 174 |
| SQLite, deux passages de 8 s | 109 | 597 | 278 | 184 |

C1 tenait déjà le but sur cette machine : les 163 à 523 ms relevés en C1 venaient surtout d’une machine plus chargée. C2 n’accélère donc pas l’accusé ; il retire les attentes derrière les autres et raccourcit l’ouverture d’un cinquième. **L’ouverture reste au double de SQLite** : une quinzaine d’allers-retours par personne sur les postes, un sur le fil principal. Un passage d’une version intermédiaire, le premier sur une base neuve, a donné 374 ms.

**Le planificateur de 454 objets est un essai** : 40 déplacements partent d’un coup ; trois au plus passent avant la création d’un tableau, deux avant une note du tableau voisin. Un déplacement prend encore 310 à 460 ms, surtout du calcul de Node.

**Preuves.**

- `desks.test.mjs`, 22 essais ; liaison, protection et reprise, 17 essais.
- Suite SQLite : 3 600 réussis, 67 ignorés ; `rolling-handover` a dépassé ses 30 s pendant que d’autres essais tournaient, puis passé deux fois seul, en 19,3 s contre 19,2 s avant ce lot.
- Produit sur le vrai service, postes compris : 394 réussis, 15 ignorés, les deux échecs de `recovery` étant propres au fichier SQLite.
- Huit parcours sous trois moteurs (commentaires, votes, planificateur, lots, réactions, minuteur, zones) : 134 réussis sur 135 ; un scénario de `canvas-comment-threads` a dépassé son délai sous WebKit, puis passé deux fois seul.
- Suite entière sur PostgreSQL par le pont : 3 611 réussis, 67 ignorés, 35 écarts connus et `one-person-load`, déjà dans la liste `slow`.

**Contrôle PostgreSQL rouge sur C1** (`organization-suspensions`, « database is locked ») : ni la charge seule, ni C1, mais le pont d’essai. Après un refus, le serveur envoie son `ROLLBACK` sans en attendre la réponse ; la connexion propre à l’essai n’attendait qu’1 ms un verrou en train de se rendre. Reproduit une fois sur 24 sous charge ; après correction (250 ms, dans le pont seulement), 60 rejeux sans échec. Rien n’a été ajouté aux écarts acceptés.

**Limites.**

- Restent sous le verrou unique, mais sur un poste : copies liées, avis et mentions, clôture d’un vote, anciens sondages, purge globale des copies d’objets supprimés.
- Restent sur le fil principal : commentaire posté pendant une présentation (il relit l’état de la salle), présentation, verrous d’animation, regroupements, conversions, écritures des visiteurs, lectures lourdes par HTTP.
- Suppressions et créations de texte de tous les tableaux se suivent, le temps d’une transaction chacune, à cause du verrou commun.
- La borne globale des copies d’objets supprimés peut se dépasser de quelques objets jusqu’à la suppression suivante.
- Une base PostgreSQL d’essai créée avant ce lot est refusée au démarrage : la recréer.

## Résultat de l’étape C, troisième partie (C3)

**Un export, une recherche ou une arrivée en nombre ne font plus attendre les autres.** SQLite reste la base par défaut ; son schéma ne change pas.

**Ce qui passe maintenant par les postes, sous PostgreSQL.**

- Lectures lourdes : tableau entier, versions, exports, recherche. Une à la fois par compte. L’accès se relit avant de répondre.
- Ouverture : la lecture propre à chacun se demande en un seul envoi.
- Écritures des visiteurs, notes, commentaires et votes ; plan et suite de présentation, notes de l’animateur, zones préparées ; verrous d’animation ; regroupements ; conversions ; recadrage.

**Mesures, priorité 1.** 120 éditeurs, 5 000 objets, temps p95.

| | Avant C3 | Après | SQLite |
|---|---|---|---|
| Ouverture | 1 503 à 1 659 ms | 896 à 1 117 ms | 685 à 787 ms |
| Accusé | 156 à 190 ms | 126 à 141 ms | – |

**Le voisin d’une lecture lourde.** Six tableaux de 4 900 objets, six personnes qui écrivent, deux passages chacun : `node tests/postgres/service/neighbours.mjs`.

| Pendant ce temps | Écriture d’un voisin, avant | Après |
|---|---|---|
| 3 personnes lisent des tableaux entiers en boucle | p50 85 à 107 ms, p95 122 à 147 | p50 9 à 10 ms, p95 20 à 28 |
| 12 personnes cherchent un mot présent partout | 13,6 à 14,8 **secondes** | p50 6 à 7 ms, p95 10 à 11 |

**200 personnes qui se connectent**, mot de passe, accueil et tableau, en 25 s, donc bien plus serrées que « quelques minutes » : écritures des tableaux ouverts p50 7 ms, p95 16, au pire 51, contre un p95 de 9 à 11 au calme. Le fil principal n’a jamais tardé de plus de 22 ms. L’entrée d’une personne prend 114 à 130 ms au p95. Comptes, espaces et administration restent donc sur le fil principal. Si les 200 arrivent en 6 s, le p95 des écritures monte à 167 à 202 ms. Limite existante : 500 connexions par adresse réseau en cinq minutes, à connaître si toute une entreprise sort par la même adresse.

**`board-ai:67` sous WebKit était un défaut du produit.** Une demande annulée n’atteignait pas toujours le modèle d’IA : WebKit oublie un signal issu d’`AbortSignal.any` quand il libère sa mémoire (0 annulation reçue sur 10 après un nettoyage, 10 sur 10 avec un contrôleur simple). Corrigé dans `src/abort-signals.ts` ; l’essai force maintenant ce nettoyage.

**`languages-canvas:119` sous WebKit, 390 px : un défaut du produit, à la souris seulement.** Deux menus à la fois, c’est normal : le menu et son sous-menu. Mais un autre sous-menu s’ouvrait seul : quand le premier se refermait sous une souris immobile, WebKit annonçait un survol de l’entrée du dessous. Au doigt, ce survol est ignoré depuis toujours : un téléphone n’est pas touché. Désormais seul un vrai mouvement de la souris ouvre un sous-menu (`src/BoardContextMenu.tsx`). Nouvel essai dans `canvas-context-menu.spec.mjs` ; sous WebKit, il échoue sur l’ancien code comme dans la CI.

**Défaut trouvé en route, déjà livré en `9f7e95ae`, sous PostgreSQL seulement** : les repères d’auteur de « dernier éditeur » se calculaient avec une clé propre à chaque fil, donc différaient d’un poste à l’autre. Tous les fils partagent maintenant une clé tirée au démarrage (`server/process-keys.mjs`).

**Preuves.**

- `desks.test.mjs`, 25 essais ; `reads.test.mjs`, 5. Produit sur le vrai service, postes compris : 393 réussis, 15 ignorés, aucun échec.
- Suite SQLite, avant les corrections de la relecture : 3 603 réussis, 67 ignorés ; `one-person-load` a échoué pendant que d’autres essais tournaient, puis passé seul. Après ces corrections, les domaines touchés : 687 réussis, 18 ignorés. Plafonds de `database-calls` inchangés.
- Treize parcours sous trois moteurs : 371 réussis sur 372, 6 ignorés ; une fenêtre de propriétés de `languages-canvas` a dépassé son délai sous WebKit, puis passé deux fois seule.
- Contrôle PostgreSQL de `9f7e95ae` rouge pour un seul essai, `one-person-load` : sur une machine lente, PostgreSQL ne rattrape pas assez vite pour que la limite serve. La lenteur était déjà dans la liste connue, mais son motif ne reconnaissait pas le texte du rapport ; corrigé.

**Vu, pas corrigé, hors du lot.** `area-in-place:44` est tombé deux fois en CI sous WebKit, et passe ici quatre fois sur quatre. La trace montre un défaut de la page : `Maj`+clic sur un tableau de cellules, trois objets déjà choisis, garde le tableau seul au lieu de l’ajouter. À chercher dans `src/Canvas.tsx`.

**Limites.**

- Restent sur le fil principal : duplication, restauration d’une version, document exporté par le serveur, bibliothèque et modèles, lecture faite pour l’IA, quiz et activités, lecture des visiteurs.
- Attendent encore les autres tableaux : une écriture liée à une copie dans un autre tableau, ou inscrite au journal d’un espace.
- Deux bornes de toute l’installation, zones préparées et notes d’animateur, se lisent sans attendre les autres tableaux : des écritures au même instant peuvent les dépasser de quelques-unes.
- La liste des tableaux de l’accueil ne se recontrôle pas à l’envoi : un accès retiré pendant ces quelques millisecondes peut encore y laisser un nom, déjà lisible au départ.
- Mesures faites sur une machine de développement partagée avec le banc. Celles du visiteur, du plan et des verrous se limitent aux essais : rien n’y attend le tableau voisin.

## Relecture

Étape A : deux passages de `enterprise-security-reviewer`, en lecture seule. Sous SQLite, seul en service, aucun droit ouvert trouvé. Le premier passage a relevé deux points bloquants avant PostgreSQL en production et cinq importants : écrivain unique supposé sans être exigé, rejeu après une liaison perdue, état en mémoire gardé d’un passage annulé, cache actif pendant le rejeu, lot entier lu avant le contrôle de droit. Corrigés, chacun avec un essai quand il s’éprouve sans PostgreSQL. Le second a trouvé un code réseau pris pour un refus certain, une prévision refusée redemandée à chaque appel, et trois restes en mémoire (place d’un commentaire, accès d’un groupe SCIM, quota d’un lien visiteur) ; corrigés aussi. **Ces dernières corrections n’ont pas été relues une troisième fois.** Jouer toute la suite avec chaque transaction rejouée a révélé un défaut de plus, corrigé : une révélation privée en plusieurs parts décalait ses post-its.

Reste mineur : après un rejeu, l’effacement du journal d’activité au-delà de 10 000 lignes attend une centaine d’écritures de plus ; la lecture ignore déjà ces lignes.

Relecture indépendante : deux points bloquants sur l’ordre de la tranche 5 et l’état commun aux transactions, sept importants, un mineur. Tous repris, dans la maquette quand elle pouvait les éprouver : pod isolé de la base, onglets muets, compte suspendu, cession de tableaux. La maquette ainsi modifiée n’a pas été relue une seconde fois.

Tranches 1 et 2, relues ensemble avant la suite : aucun défaut de comportement en tranche 1 ; quatre points bloquants et cinq importants dans la traduction (valeurs JSON rendues en texte, `->`, heure à la milliseconde, déclencheurs créés mais jamais joués, déclencheurs temporaires, caractère nul), tous corrigés. Relecture de fin de tranche 2 : aucun bloquant, quatre importants. Corrigés : lectures servies par le témoin SQLite, écarts acceptés sans regarder leur cause, délais acceptés de même. Assumé : le contrôle PostgreSQL ne tourne pas quand seul le SQL du produit change. Ses points mineurs sont corrigés ou écrits ci-dessus ; ces dernières corrections n’ont pas été relues. La règle stricte sur les lectures a révélé deux vrais écarts, corrigés : une table renommée perdait son compteur, un identifiant écrit par la requête ne l’avançait pas.

Étape A, troisième passage, sur les regroupements nés de la charge : aucun accès ouvert ; deux défauts mineurs, corrigés avec un essai chacun mais non relus ensuite : une page ancienne se jugeait sur un tableau dont une écriture attendait encore ; un déplacement en pause faisait relire ses objets.

Étape B1, avec le code de l’étape A dans `server/postgres/` : un passage de `enterprise-security-reviewer`, aucun point bloquant, quatre importants, six mineurs. Corrigés : le démarrage ne lisait que l’étiquette du schéma, pas les déclencheurs réels ; coupé d’un seul côté, le service se croyait évincé ; la sonde de vie tuait un service qui attendait la base ; une reprise interrompue laissait une copie de la base ; un arrêt de PostgreSQL passait pour une erreur quelconque ; comptes puissants par rôle hérité ; essais PostgreSQL absents des PR extérieures ; droits du fichier de sauvegarde. Reste la création HTTP doublée, notée dans les limites. **Ces corrections n’ont pas été relues**, ni `foresight.mjs`, ni les neuf contrats facultatifs un à un. Le délai de 25 s après la perte d’un nœud suit la documentation de PostgreSQL et de Linux ; il n’est pas mesuré.

Étape C1 : un passage de `enterprise-security-reviewer` sur les postes, un second sur les corrections de B1 jamais relues. Rien de critique, aucune fuite entre tableaux, aucune lecture de droit périmée trouvée. Corrigés, avec un essai chacun sauf mention : files sans borne et postes sains tués après 60 s ; ouvertures en cours non comptées ; crédit des gestes en cascade compté après coup ; `/api/ready` qui faisait attendre tout le service ; session non relue avant une écriture seule ; figeage d’un tableau effacé par une page ancienne ; poste jamais rouvert si la base refuse ; aperçu parti sous un ancien verdict (sans essai). Pour B1 : rôles PostgreSQL trop larges acceptés par héritage ; règles `CHECK`, unicité et colonnes obligatoires effacées sans refus ; contrat sans son étiquette ; schéma changé pendant une coupure ; sonde de vie trop courte ; reconnexion refusée en silence (sans essai) ; reprise interrompue pendant l’enregistrement (sans essai) ; droits d’une sauvegarde qui en remplace une autre (documentation). Un troisième passage a relu ces corrections : huit défauts réglés, et cinq restes ou nouveaux, aucun critique. Quatre sont corrigés : une page gardait un curseur accumulé et se faisait couper à la reprise (essai) ; ses dernières écritures se perdaient si elle se fermait aussitôt (essai) ; une publication en erreur pouvait bloquer une page (sans essai) ; la fin d’un geste se jetait avant son début (sans essai). Le cinquième, l’attente du fil principal, a reçu une borne de 30 s (essai), mais la file d’un tableau n’est toujours bornée que par page et par compte. Soupçon non mesuré : 40 ouvertures d’un gros tableau par un seul compte peuvent occuper tous les postes. **Ces dernières corrections n’ont pas été relues.** Assumé : après une bascule vers une réplique en retard, le numéro de service ne dit pas que des écritures ont disparu.

Étape C2 : un passage de `enterprise-security-reviewer` sur le lot et sur les dernières corrections de C1 jamais relues, aucun point bloquant, rien à redire sur ces corrections ni sur les droits. Un important : deux tableaux qui suppriment et rétablissent à la fois pouvaient se bloquer jusqu’à ce que PostgreSQL annule l’un d’eux ; corrigé, avec un essai qui échoue sur le code d’avant. Un mineur : une écriture enregistrée après le départ de son auteur se publiait dans une salle abandonnée ; corrigé, sans essai. Un second passage sur ces corrections, les arrivées groupées et la lecture de session : un défaut, une arrivée en échec privait les suivantes de réponse ; corrigé, avec un essai. **Cette dernière correction n’a pas été relue** en C2 ; elle l’a été en C3.

Étape C3 : un passage de `enterprise-security-reviewer` sur le lot, sur les dernières corrections de C2 et sur celle du pont d’essai. Rien de bloquant ; rien à redire sur ces dernières corrections. Un important : les demandes HTTP d’une personne s’empilaient sans limite et pouvaient retenir un tableau, puis tout le service ; 32 au plus attendent maintenant par personne ou par visite, ensuite c’est un refus temporaire (essai). Cinq mineurs. Corrigés : titres écrits en français pour une page en anglais, et plan de mots-clés recalculé sur le poste (essai) ; plafond d’objets d’un visiteur dépassé par des annulations simultanées (sans essai) ; tableau de la visite cherché trop tôt (sans essai) ; droits d’éditer, de copier et mode privé non relus avant l’envoi d’une lecture (essai pour le droit d’éditer). Non retenu : un mode privé qui commence pendant une lecture ; elle montre l’instant d’avant, où rien n’était privé. Une marque posée sur une écriture ne dispense plus du contrôle de ses déclencheurs. Assumé : une personne étrangère au tableau peut encore occuper ces 32 places avec des demandes refusées. **Ces corrections n’ont pas été relues.**

## Reste à faire

- [x] Accord du propriétaire sur l’ADR-0007, 24 décembre. RPO et RTO restent des hypothèses.
- [x] Tranche 1.
- [x] Tranche 2, point d’arrêt atteint.
- [x] Choix du chemin : raccourci proposé ci-dessus, dont le pilotage a lancé l’étape A.
- [x] Étape A : moins d’appels. La latence à 120 éditeurs sous PostgreSQL reste à atteindre en B et C.
- [x] Étape B1 : PostgreSQL en service par réglage, un seul pod, SQLite toujours par défaut.
- [ ] Étape B2 : retrait de SQLite, sur feu vert du pilotage. [Fiche](44-b2-retrait-sqlite.md).
- [x] Étape C1 : postes, une file par tableau, gestes et ouverture.
- [x] Étape C2 : gestes du tableau, commentaires, votes et minuteur sur les postes ; ouverture raccourcie.
- [x] Étape C3 : lectures lourdes, ouverture, visiteurs, présentation, verrous, regroupements, conversions.
- [ ] Étape D : [plan en huit lots](44-d-plusieurs-pods.md).

**Conditions à remplir avant les étapes suivantes.**

- B : conditions remplies en B1 : refus certains, documents de sécurité, déclencheurs allégés et charge rejouée.
- C : remplies en C1 pour les travaux des postes, dans un seul processus. Pour D, entre deux pods, une lecture de droit devra se verrouiller ou passer par le canal : `settle` n’attend que les postes de son processus.

## Reprise

État au 24 décembre : **étape C finie.** SQLite reste la base par défaut.

**La suite, dans cet ordre** : [B2, retrait de SQLite](44-b2-retrait-sqlite.md), puis [D, plusieurs pods](44-d-plusieurs-pods.md). Aucune des deux n’est commencée.

**Ajouter un travail aux postes.** L’écrire dans `desk-work.mjs` ; il ne doit rien lire d’une salle. Une demande HTTP passe par `board-requests.mjs`, une lecture par `board-reads.mjs`. Si l’analyse croit une instruction hors du tableau, elle se rejoue sous le verrou unique : juste, mais lente. La relire avec ses déclencheurs et ses cascades, puis écrire après son premier mot `/* board ?0 */` (rang du paramètre) ou `/* board :boardId */`.

Essais des postes : `tests/postgres/service/desks.test.mjs`. Essais du produit sur le vrai service : `tests/postgres/served.sh` ; `MONAPP_BOARD_DESKS=0` les rejoue sans poste.

Éprouver le service : `tests/postgres/run.sh tests/postgres/service/link.test.mjs` (coupures), `import.test.mjs` (reprise), `protection.test.mjs` (TLS, sauvegarde). Charge : `node tests/postgres/service/load.mjs`. Compose de bout en bout : `scripts/check-compose-postgres.sh <image>`.

Comparer chaque lecture resservie à une lecture fraîche : `CANEVIF_ROUND_TRIPS=verify NODE_OPTIONS=--import=file://$PWD/tests/product/database-calls.mjs node --test <essai>`. Avec `replay`, chaque transaction se joue deux fois. `database-calls.test.mjs` échoue par construction dans ces deux modes. Ancien pont, une instruction par appel : `CANEVIF_ONE_BY_ONE=1`. Réseau simulé : `CANEVIF_TEST_DELAY=1`.

Déboguer un essai : `KEEP_POSTGRES=1 CANEVIF_TEST_POSTGRES=/dev/shm/x tests/postgres/run.sh <essai>`, puis `tests/postgres/stop.sh /dev/shm/x`.
