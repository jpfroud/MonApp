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
| Appliquer les axes de `plan-eng-review` sans ses questions | Interroger le propriétaire à chaque choix | Consigne d’autonomie | Relancer la revue |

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

## Relecture

Relecture indépendante : deux points bloquants sur l’ordre de la tranche 5 et l’état commun aux transactions, sept importants, un mineur. Tous repris, dans la maquette quand elle pouvait les éprouver : pod isolé de la base, onglets muets, compte suspendu, cession de tableaux. La maquette ainsi modifiée n’a pas été relue une seconde fois.

Tranches 1 et 2, relues ensemble avant la suite : aucun défaut de comportement en tranche 1 ; quatre points bloquants et cinq importants dans la traduction (valeurs JSON rendues en texte, `->`, heure à la milliseconde, déclencheurs créés mais jamais joués, déclencheurs temporaires, caractère nul), tous corrigés. Relecture de fin de tranche 2 : aucun bloquant, quatre importants. Corrigés : lectures servies par le témoin SQLite, écarts acceptés sans regarder leur cause, délais acceptés de même. Assumé : le contrôle PostgreSQL ne tourne pas quand seul le SQL du produit change. Ses points mineurs sont corrigés ou écrits ci-dessus ; ces dernières corrections n’ont pas été relues. La règle stricte sur les lectures a révélé deux vrais écarts, corrigés : une table renommée perdait son compteur, un identifiant écrit par la requête ne l’avançait pas.

## Reste à faire

- [x] Accord du propriétaire sur l’ADR-0007, 24 décembre. RPO et RTO restent des hypothèses.
- [x] Tranche 1.
- [x] Tranche 2, point d’arrêt atteint.
- [ ] Choix du chemin : raccourci proposé ci-dessus, ou tranches 3 à 8.
- [ ] Tranches 3 à 8.

## Reprise

État au 24 décembre : **tranche 2 finie, arrêt demandé ici.** Le pilotage choisit entre le chemin raccourci et les tranches 3 à 8 ; les deux commencent par la même étape.

1. Moins d’appels (étape A, ou tranche 4). Compter les appels par geste avec `CANEVIF_TRACE=1` sur le pont, puis regrouper lecture des objets, reçus, plein texte et génération d’index. Partir de l’essai « a crowded area » de `area-batch`.
2. Vider la liste `slow` de `ecarts.mjs` : c’en est la preuve.
3. Reprise des données : partir d’une base déjà migrée par SQLite, jamais migrer une ancienne base dans PostgreSQL.
4. Accès asynchrone : retirer le verrou unique et les points de reprise du pont, puis écrire des essais de concurrence. `cv_next_id` est à revoir à ce moment.

Déboguer un essai : `KEEP_POSTGRES=1 CANEVIF_TEST_POSTGRES=/dev/shm/x tests/postgres/run.sh <essai>`, puis `tests/postgres/stop.sh /dev/shm/x`.
