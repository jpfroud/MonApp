# Lot 87 · T102 — PostgreSQL 16.16, corrigé

**But.** L’image livrée, `sclorg/postgresql-16-c9s` du 2 décembre, contient PostgreSQL 16.15. Livrer la 16.16 sans rien perdre, avec un retour qui marche. Condition de la version 1.0.0.

## Ce que la 16.16 corrige

[postgresql.org](https://www.postgresql.org/support/security/16/) et OSV donnent la même liste : **43 failles touchent la 16.15, dont 32 hautes, aucune critique, sans doublon**. Toutes sont corrigées par la 16.16, publiée le 12 novembre 2026.

Seul Canevif joint la base, avec un compte qui lit et écrit des lignes, sans rien pouvoir créer. Exposition des 32 hautes, lue dans leurs descriptions, pas essayée :

| Il faut | Failles | Ici |
|---|---|---|
| Une extension ou un langage absent : plperl, pltcl, dblink | CVE-2026-116307, 116309, 116319, 116320, 116323, 116326, 120147, 14661 | Non atteignables : aucune n’est installée, et le compte ne peut pas les installer |
| Être administrateur ou propriétaire, créer des objets, une réplication ou une table distante | CVE-2026-116306, 116316, 116331, 116332, 116335, 116336, 120143, 120145, 120149, 120150, 120153, 18447, 6460, 6467 | Non atteignables avec le compte de Canevif |
| Écrire soi-même du SQL | CVE-2026-116304, 116315, 116317, 116328, 120139, 120141, 120148, 120151 | Seulement après une prise de contrôle de Canevif, qui lirait déjà toute la base. Le gain serait le système du conteneur, sans sortie réseau |
| Faire lire une archive piégée à `pg_restore` ou à `psql` | CVE-2026-116314, 116330 | **La seule voie directe : une personne qui restaure une sauvegarde venue d’ailleurs.** `psql` ne relit jamais d’archive `tar` ici |

Aucune ne s’atteint depuis un tableau ou un lien visiteur. Il fallait quand même corriger : ce sont des barrières de secours.

## La voie choisie

`quay.io/sclorg/postgresql-16-c10s`, du 23 décembre 2026, figée par empreinte : **même éditeur, même programme de démarrage, même compte 26, même dossier**, sur CentOS Stream 10.

| Voie | Données et volume | Tri des textes | Suivi | Verdict |
|---|---|---|---|---|
| Attendre la même image | Rien ne change | Rien ne change | CentOS Stream 9 n’a toujours que la 16.15 le 26 décembre, et l’image n’a plus été reconstruite depuis le 2 | Aucune date |
| Red Hat `rhel9/postgresql-16` | Identiques, même système | Identique | Du 24 décembre, 16.16, bien suivie | **Refusée sans compte Red Hat** : ni Docker Desktop, ni installation libre |
| **sclorg sur CentOS 10** | **Identiques** | glibc 2.34 → 2.39, ICU 67 → 74 : sans effet, voir plus bas | Reconstruite chaque semaine | **Retenue** |
| Officielle `postgres:16.16` | Autre compte (999), autre dossier, autres scripts : tout à refaire, et les fichiers changent de propriétaire | Debian : autre glibc aussi | Très bien suivie | Risque plus grand, sans gain |
| Une image à nous | Identiques | Selon la base | À reconstruire, publier et surveiller nous-mêmes, chaque semaine ; aucun paquet 16.16 pour CentOS 9 chez son éditeur | Charge permanente |

**Ce que CentOS 10 change :**

- **Un processeur x86-64-v3 est nécessaire** : Intel Core depuis 2013, AMD depuis 2015 ; des Pentium et Celeron vendus jusque vers 2020 n’y répondent pas, ni une machine virtuelle qui masque AVX2. Avec Docker, la mise à jour s’arrête avant que la nouvelle base ouvre les données, et le dit ; l’ancienne version, déjà arrêtée, est à relancer. Sur un cluster, le journal du pod montre `CPU does not support x86-64-v3` ; le guide donne une commande à lancer avant. Le refus de l’image est vérifié sur un processeur imité ; l’arrêt et la reprise de l’ancienne version, avec un autre refus au même endroit.
- **Elle n’a plus `openssl`.** L’image de Canevif fabrique maintenant les mots de passe et le certificat (`server/postgres/first-keys.mjs`), avec la bibliothèque qui fait déjà son HTTPS. Rien de plus à télécharger. Une installation en place garde ses clés.

## Les index de texte

Un index trié selon le système devient faux, sans bruit, quand les règles changent.

- La base est en classement « C », qui ne dépend de rien, et refuse de démarrer autrement. Aucun index, clé ou contrôle n’emploie un autre classement : `tests/postgres/tri.test.mjs` le garde.
- Le seul emploi d’ICU découpe les mots de la recherche. Comparé sur les 1 112 063 caractères : 5 515 diffèrent, tous ajoutés à Unicode après la version d’ICU de CentOS 9. Un mot qui en contient, écrit avant, peut ne se retrouver qu’après une modification du texte. Aucun contenu ne se perd.
- PostgreSQL avertirait à chaque connexion que ses règles ont changé : `comptes.sh` le note au démarrage. Après un retour, l’ancienne version peut l’écrire dans son journal, sans effet.
- La 16.16 demande de refaire les index sur des colonnes `bpchar`, et d’autres cas rares : Canevif n’en a pas.

## Essais

`scripts/agent/preversion-essais/changement-postgres.mjs` : dix personnes, dix tableaux de 200 notes en quinze écritures du monde, une empreinte par table, puis chaque index relu avec `amcheck` (ordre des clés et présence de chaque ligne). `17b1daab` → nouvelle → écrire → `17b1daab` → écrire → nouvelle.

| Installation | Tables comparées | Index relus, dont texte | Changement, retour |
|---|---|---|---|
| Docker Compose | 211, identiques | 805, dont 406 | 14 s, 14 s |
| kind 1.35, un pod | 228, identiques | 841, dont 422 | 23 s, 28 s |
| kind 1.35, plusieurs pods | 228, identiques | 841, dont 422 | 85 s, 88 s, un pod après l’autre ; Canevif a répondu 503 pendant 7 à 8 s, le temps que la base redémarre |

L’image de `17b1daab` a été reconstruite depuis son commit. **Avec les vrais ZIP publiés** et les scripts Windows, joués sous PowerShell 7 :

- `reste-ancien-nom.mjs`, dixième, puis onzième, puis cette version, puis retour et reprise, sur kind à un et à plusieurs pods : tableaux, jeton et lien visiteur gardés. Lancé ainsi, ses points sur l’effacement de l’ancien nom échouent : ils attendent que « retour » mène à la dixième, or il mène à la onzième.
- Le même sans la onzième, pour ces points-là, à un et à plusieurs pods : aucun échec.
- `script-windows.mjs … ancien-nom`, vrai Docker : aucun échec.

L’ancien programme des clés, ConfigMap `canevif-cles-script`, quitte le cluster après la mise à jour, sauf si un programme le cite encore.

**Autres contrôles joués ici**

- `check-compose-postgres.sh`, 22 points : installation neuve, liaison chiffrée, sauvegarde, restauration, IA et SSO.
- Sauvegarde de nuit réussie dans le cluster ; le certificat fabriqué par Canevif y est vérifié par PostgreSQL et par Node.
- Une première installation coupée au milieu se reprend, sans aucun privilège.
- `tests/kubernetes/api.sh` : le Job des clés joué deux fois dans un vrai cluster ; surcouches, clés, tri des textes et script Windows (Docker imité).
- La surveillance du lot 85 lit PostgreSQL 16.16 : aucune alerte haute ou critique d’après OSV.

## Failles hautes qui restent dans l’image

Trivy ne lit pas CentOS Stream. Grype, base du 26 décembre 2026, si, mais compare la numérotation de CentOS à celle de Red Hat. Chaque alerte haute a été confrontée à la version, puis au journal de modifications du paquet. **Restent 17 failles, dont une critique, sans correctif chez CentOS ce jour-là. Aucune n’est atteignable dans notre usage**, d’après leurs descriptions, le code lancé et les bibliothèques chargées par la base en service ; aucune attaque n’a été essayée.

| Paquet, failles | Chargé par PostgreSQL ? | Partie touchée | Atteignable |
|---|---|---|---|
| `pcre2` : CVE-2026-86145, 89161, 103111 | Oui, par `libselinux` | Expression régulière choisie par l’attaquant. PostgreSQL a son propre moteur pour les siennes | Non |
| `krb5-libs` : CVE-2026-137717, 144713, 144715 | Oui | Serveurs `krb5kdc` et `kadmind`, absents ; correspondance de comptes Kerberos, que `canevif.hba` n’emploie pas | Non |
| `libzstd` : CVE-2026-124851 | Oui | Décompression de données piégées, dont l’attaquant lit le résultat. Base, journal et sauvegardes n’emploient pas zstd | Non |
| `libcap` : CVE-2026-4878 | Oui | `cap_set_file()`, qui change les droits d’un programme : jamais appelée, aucun privilège, racine en lecture seule | Non |
| `sqlite-libs` : CVE-2026-154739, 154740 | Non | Recherche plein texte de SQLite ; seuls `rpm`, `dnf` et Python s’en servent | Non |
| `expat` : CVE-2026-76641 | Non | Lecture de XML ; seuls Python et `dbus-broker` s’en servent | Non |
| `cryptsetup-libs` : CVE-2026-154195, 154197 | Non | Ouverture d’un disque chiffré piégé | Non |
| `dbus` : CVE-2026-143951 | Non | Réponse forgée à un service système : aucun ne tourne | Non |
| `vim` : CVE-2026-154491 | Non | Complétion dans l’éditeur | Non |
| `pip`, archive jamais installée : CVE-2026-136440 et 144304, critique | Non | Réglages de `pip` ; autorités de certification de `pip` | Non |

**Les alertes écartées.** PostgreSQL : six visent les versions 17 ou 18, les autres sont corrigées par la 16.16, d’après postgresql.org. `curl`, `libevent` et d’autres : le journal du paquet cite le correctif. OpenSSL 3.5.10 est la version corrigée. `ca-certificates` a retiré l’autorité visée.

**Une règle à retenir.** `16.16-1.el10` et `16.16-1.el10_3` ont le même contenu ; `1.5.5-9.el10` et `1.5.5-9.el10_3.1`, non : le `.1` final est un correctif de plus, que CentOS n’a pas. Les confondre cacherait `libzstd`, `libcap` et `dbus`.

**Retirer ces paquets ?** Pas sans fabriquer, publier et surveiller notre propre image : ils font partie de celle de l’éditeur, qui n’a pas de variante réduite. PostgreSQL a besoin des quatre premiers. Racine en lecture seule, aucun privilège, aucune sortie réseau : les autres dorment.

### Accord proposé, pas donné

Brouillon pour le registre. **Rien n’est accepté tant que le propriétaire n’a pas répondu par écrit.**

| ID | Risque | Portée | Mitigation | Approbateur | Fin |
|---|---|---|---|---|---|
| **EXC-07, en attente d’accord** | Les 17 failles du tableau ci-dessus, et elles seules : 16 hautes, une critique (CVE-2026-144304) | `quay.io/sclorg/postgresql-16-c10s@sha256:def1cb88216122bcce23b276c45b826260cdd750c2670bf56555b0296f270d96` seulement ; une autre empreinte demande un nouveau relevé | Compte sans droits, racine en lecture seule, aucun privilège, aucune sortie réseau, seul Canevif joint la base. Prendre l’image reconstruite dès qu’un correctif y entre | En attente | À fixer par le propriétaire |

**Une image à nous ?** Techniquement simple, une étape qui retire `vim`, `pip`, `cryptsetup-libs`, `dbus`, `expat` et `sqlite-libs` avec Python et `dnf` qui les emploient : 9 failles sur 17 partiraient, la critique comprise. Resteraient les 8 des quatre paquets que PostgreSQL charge. Il faudrait la publier et la reconstruire à chaque correctif. Pas essayé.

## Relecture

Données et sécurité, indépendante, en lecture seule : aucun point bloquant, trois importants, corrigés sans nouvelle relecture (reprise d’une installation coupée, contrôle du tri contourné par une fonction, exigence du processeur absente du guide). Une relecture de sécurité par une personne reste à faire.

## Décisions prises en autonomie

| Décision | Autre option | Raison | Pour revenir |
|---|---|---|---|
| Image sclorg sur CentOS 10 | Les quatre voies du tableau | La seule corrigée, libre, et qui garde le volume tel quel | Reprendre l’ancienne empreinte et `cles.sh` |
| Canevif fabrique les clés | Une troisième image, `ubi9`, essayée d’abord | Elle ajoutait sept failles hautes sans correctif à faire accepter | Id. |
| Accepter d’office les règles de tri de l’image | Refaire tous les index à chaque changement | Aucun index n’en dépend, et un essai le garde | Retirer la fin de `comptes.sh` |

## Pas prouvé

- Un vrai Docker Desktop, un vrai OpenShift, un vrai processeur trop ancien.
- De grandes bases : l’essai compte 2 000 notes. Rien n’y dépend de la taille, puisque rien n’est copié.
- Les suites entières, laissées à la CI.
