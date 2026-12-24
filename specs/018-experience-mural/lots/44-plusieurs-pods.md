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

[ADR-0007](../../../docs/adr/0007-postgresql-et-plusieurs-pods.md), proposée ; la fiche disait 0005, numéro déjà pris. Recommandation : chaque tableau ouvert appartient à un pod par un bail, avec un petit canal pour les droits et les comptes. [Maquette et mode d’emploi](44-maquette/README.md). **La suite attend l’accord du propriétaire.**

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

## Relecture

Relecture indépendante : deux points bloquants sur l’ordre de la tranche 5 et l’état commun aux transactions, sept importants, un mineur. Tous repris, dans la maquette quand elle pouvait les éprouver : pod isolé de la base, onglets muets, compte suspendu, cession de tableaux. La maquette ainsi modifiée n’a pas été relue une seconde fois.

## Reste à faire

- [ ] Accord du propriétaire sur l’ADR-0007, la fin de SQLite, le RPO et le RTO.
- [x] Tranche 1.
- [ ] Tranche 2, commencée : voir « Reprise ».
- [ ] Tranches 3 à 8.

## Reprise

État au 24 décembre, tranche 2 commencée. **Point d’arrêt pas encore atteint : aucun essai du produit n’a tourné sur PostgreSQL.**

**Fait.** `server/postgres/dialect.mjs` traduit le SQL écrit pour SQLite, sans changer le serveur ; `compatibility.sql` contient les fonctions appelées. Rien en service ne les emploie. Une construction inconnue est refusée.

- Schéma d’une base neuve, créé dans PostgreSQL 16 : 202 tables, 127 index, 2 vues, 135 déclencheurs, tous. À part : la recherche plein texte et ses tables internes.
- 1 392 requêtes sur 1 397 **préparées** par PostgreSQL. Les 5 autres tiennent à l’essai : commentaire aplati, ou même genre donné à tous les paramètres. 232 écartées : table absente, catalogue SQLite, plein texte. Être préparée ne prouve pas le même résultat.
- 145 expressions sur 150 rendent la même valeur sur les deux bases. Écarts connus : `json()` garde les espaces, `substr` au-delà du début avec une longueur, `round` d’un demi-centième, deux constantes `'10' = 10`, et une valeur JSON recopiée par un alias, refusée.

**Ensuite, dans l’ordre.**

1. Le pont synchrone, dans `tests/` seulement : imiter `DatabaseSync` (`exec`, `prepare`, `get`, `all`, `run`, `iterate`, `isTransaction`, `close`) au-dessus de `Atomics.wait` ([modèle](44-maquette/pont.mjs)), et remplacer `node:sqlite` au chargement (`module.registerHooks`) : les 213 fichiers d’essai restent tels quels. Un chemin de fichier devient un schéma PostgreSQL. Traduction gardée en mémoire par requête et par genres de paramètres.
2. `sqlite_schema` : une vraie table remplie à chaque `CREATE` avec le texte d’origine, pour que les contrôles de contrat passent sans changement. Puis les `PRAGMA`, `total_changes`, `cv_table_info` et `cv_foreign_key_list`, appelées par la traduction mais pas encore écrites.
3. Un point de reprise avant chaque instruction dans une transaction : PostgreSQL abandonne toute la transaction à la première erreur, SQLite non. À traiter autrement en tranche 5.
4. Traduire les erreurs (`errcode`, `UNIQUE constraint failed`, message de `RAISE`), que le serveur lit.
5. Plein texte (`fts5`, `MATCH`, `rowid`) : à écrire à part, avec `tsvector`.
6. Dépendance `pg`, verrouillée, et job CI avec un vrai PostgreSQL. La liste des essais propres au fichier SQLite (copie, WAL, retour à une ancienne image) reste nommée et motivée.

**À surveiller.** Base en UTF-8, classement `C`. Un déclencheur `AFTER` joue à la fin de l’instruction sous PostgreSQL, ligne par ligne sous SQLite. Le caractère U+0000 est refusé dans un texte. Une division entre nombres sortis d’un JSON ne s’arrondit pas. `value` de `json_each` ne distingue plus `"12"` de `12`.
