# Ce qu’une instance supporte

Mesures du 23 décembre 2026. **Elles ne valent pas mesure sur l’OpenShift du propriétaire** : conteneur de session, 4 processeurs Intel Xeon à 2,30 GHz, 16 Gio, Node 24.24, disque local dont `fsync` prend 0,16 ms (médiane). Le serveur, le poste de mesure et la base partagent cette machine. Aucun réseau ni routeur entre eux.

> Mesuré sur SQLite, que Canevif n’emploie plus. Sur PostgreSQL, une confirmation à 120 éditeurs prend 0,1 à 0,2 s ([détail](postgresql.md)) ; les personnes connectées en même temps sont [remesurées plus bas](#un-pod-sur-postgresql), le reste est à mesurer.

## Rejouer

`tests/postgres/with.sh bash` ouvre un terminal avec un PostgreSQL jetable, où `/tmp/organisation` désigne une base :

```bash
node scripts/organization-fixture.mjs --database /tmp/organisation --accounts 45000 --boards 200000
node scripts/load-organization.mjs --database /tmp/organisation --repeats 6
node scripts/load-organization-live.mjs --database /tmp/organisation --people 1000,2000,4000
```

La base est inventée. Les mesures y ajoutent des sessions et des écritures : ne jamais viser une base réelle. Une vraie base garde beaucoup plus d’écritures par tableau ; celle-ci n’en garde qu’une, avec huit notes par tableau.

## Lectures, avant correction

Durée médiane, puis pire attente d’une autre personne au même moment. Le serveur n’a qu’un fil : une lecture lente retarde tout le monde.

| Lecture | 5 000 comptes, 20 000 tableaux | 45 000 comptes, 200 000 tableaux |
|---|---|---|
| Accueil, liste des tableaux (compte le plus chargé) | 5 ms · 6 ms | 5 ms · 5 ms |
| Ouvrir un tableau de huit notes | 3 ms · 4 ms | 3 ms · 4 ms |
| Partager, choisir une personne | 2 ms · 4 ms | 2 ms · 3 ms |
| Administration, membres d’un espace | 4 ms · 4 ms | 5 ms · 7 ms |
| **Recherche, mot courant** | 23 à 48 ms · 49 ms | **426 à 581 ms · 749 ms** |
| **Recherche, début de mot** | 23 à 46 ms · 48 ms | **321 à 611 ms · 631 ms** |
| Recherche, mot absent | 2 ms · 2 ms | 1 à 3 ms · 3 ms |
| **Annuaire, première page de 100 comptes** | 8 ms · 8 ms | **119 ms · 122 ms** |
| **Annuaire, dernière page** | 11 ms · 11 ms | **188 ms · 214 ms** |
| **Annuaire, retrouver une adresse** | 8 ms · 6 ms | **135 ms · 142 ms** |

Démarrage : 0,2 s et 0,7 s. Base : 283 Mio et 2,1 Gio.

### Après correction, même machine, même base

| Lecture | 5 000 comptes | 45 000 comptes |
|---|---|---|
| Recherche, mot courant | 5 à 6 ms · 7 ms | 20 à 32 ms · 32 ms |
| Recherche, deux mots courants | 5 à 6 ms · 6 ms | 24 à 34 ms · 36 ms |
| Annuaire, première et dernière page | 3 ms · 4 ms | 6 à 8 ms · 9 ms |
| Annuaire, retrouver une adresse | 1 ms · 2 ms | 1 ms · 1 ms |

La recherche filtre d’abord sur les documents de la personne. Un compte qui aurait accès à 180 000 textes, cas extrême, attend 0,12 s au lieu de 0,04 s.

## Annuaire et connexions du matin

Base de 45 000 comptes, limites de trafic actives. « Autres » : attente p95, puis maximale, d’une autre personne pendant l’étape.

| Étape | Rythme | Autres |
|---|---|---|
| Import de 2 000 comptes, huit demandes à la fois | 1 000 comptes/s | 12 ms · 36 ms |
| Relance complète des mêmes comptes | 4 600/s | 5 ms · 12 ms |
| 100 groupes de 60 personnes, huit demandes à la fois | 280/s | **135 ms · 191 ms** |
| Groupe de 2 000 personnes, une demande à la fois | 18/s | 57 ms · 62 ms |
| 500 connexions SSO avec l’accueil, vingt à la fois | 114/s | 62 ms · 85 ms |

Les 500 connexions prévues en cinq minutes tiennent donc largement. Le fournisseur d’essai signe dans le processus du serveur : un vrai fournisseur le décharge, mais ajoute son propre délai.

**Limite de trafic.** Une adresse réseau peut commencer 510 connexions SSO en cinq minutes (60 auparavant). Le mot de passe local garde ses limites : 500 essais par adresse réseau et 12 par compte. L’association d’un compte local au SSO reste à 60. Derrière le routeur OpenShift, sans `TRUSTED_PROXY_IPS`, toute l’organisation compte pour une seule adresse : régler ce paramètre. Au plus 1 024 connexions peuvent attendre le fournisseur en même temps, pour toute l’installation : une adresse seule ne peut pas remplir ces places, deux adresses hostiles le peuvent en deux fenêtres.

## Personnes connectées en même temps

Tableaux différents, cinq personnes par tableau, base de 45 000 comptes, 12 s par palier. « Confirmation » : délai entre l’envoi d’un geste et sa confirmation durable (p95).

| Profil | Personnes | Écritures/s | Confirmation p95 | Autre lecture p95 | Processeur | Mémoire |
|---|---|---|---|---|---|---|
| Ordinaire | 1 000 | 200 | 14 ms | 12 ms | 0,42 | 214 Mio |
| Ordinaire | 2 000 | 400 | 126 ms | 416 ms | 0,78 | 289 Mio |
| Ordinaire | 4 000 | 800 | 161 ms | 707 ms | 0,91 | 354 Mio |
| Ordinaire | 6 000 | 1 200 demandées | **4 429 ms** | 15 170 ms | 0,86 | 446 Mio |
| Soutenu | 250 | 500 | 12 ms | 10 ms | 0,58 | 195 Mio |
| Soutenu | 500 | 1 000 | 185 ms | 413 ms | 0,86 | 206 Mio |
| Soutenu | 1 000 | 2 000 demandées | **5 938 ms** | 14 542 ms | 0,87 | 264 Mio |

- **Ordinaire**, hypothèse à confirmer : une écriture toutes les cinq secondes et deux positions de curseur par seconde, par personne connectée.
- **Soutenu** : deux écritures et dix positions par seconde sans pause, le rythme de `scripts/load.mjs`.

Une instance sature vers **1 000 écritures par seconde**, toutes personnes confondues. Au profil ordinaire, elle est à l’aise à 1 000 personnes connectées ; les autres lectures attendent déjà 0,4 s à 2 000 ; elle s’effondre entre 4 000 et 6 000. Un seul fil est occupé : un deuxième processeur n’y change presque rien. Un disque plus lent abaisse ce plafond.

**Au-delà de 1 000 à 2 000 personnes connectées en même temps, une seule instance ne suffit plus**, selon l’usage ordinaire supposé ici. Ce qu’il faut alors relève du [service à plusieurs pods](../../specs/018-experience-mural/lots/44-plusieurs-pods.md). Avant de retenir un chiffre pour l’OpenShift, rejouer ces mesures sur son stockage : le temps d’écriture du disque compte autant que le processeur.

## Un pod sur PostgreSQL

Mesuré le 25 décembre 2026 : un seul Canevif avec trois postes, profil « ordinaire », quatre cœurs partagés entre Canevif, PostgreSQL et le banc. Une passe courte par palier : des ordres de grandeur, pas une capacité garantie.

| Personnes | Confirmation p95 | Autre lecture p95 | Processeur | Mémoire |
|---|---|---|---|---|
| 500 | 18 ms | 13 ms | 0,43 | 324 Mio |
| 750 | 25 ms | 20 ms | 0,53 | 384 Mio |
| 1 000 | 128 ms | 101 ms | 0,60 | 446 Mio |
| 1 500 | **2 264 ms** | 10 654 ms | 0,56 | 452 Mio, 98 demandes sans réponse |

Un pod est à l’aise jusqu’à 750 personnes environ et sature entre 1 000 et 1 500. **Débordé, il ne consomme pas plus** : il attend sa base. C’est pourquoi l’ajout de pods se déclenche à 0,4 cœur, et non à une part élevée d’un cœur. [Dimensionnement](plusieurs-pods.md#dimensionnement-en-service)

## Plusieurs pods sur PostgreSQL

Mesuré le 25 décembre 2026, avec 3 000 comptes, 6 000 tableaux, cinq personnes par tableau et le même profil « ordinaire ». **Quatre cœurs portent tout** : les pods, PostgreSQL et le banc. Une passe de 12 s par palier : des ordres de grandeur.

| Pods | Personnes | Écritures/s | Confirmation médiane · p95 | Autre lecture p95 | Cœurs pris sur 4 |
|---|---|---|---|---|---|
| 1 | 750 | 150 | 11 · 32 ms | 25 ms | 1,2 |
| 1 | 1 000 | 200 | 16 à 199 · 115 à 454 ms | 82 à 1 613 ms | 1,3 |
| 1 | 1 500 | 300 demandées | **1 449 · 4 161 ms** | 13 117 ms, 381 écritures sans réponse | 1,3 |
| 2 | 1 000 | 200 | 23 · 82 ms | 27 ms | 2,3 |
| 2 | 1 500 | 300 | 253 · 850 ms | 141 ms | 2,4 |
| 4 | 1 000 | 200 | 13 · 50 ms | 21 ms | 2,7 |
| 4 | 1 500 | 300 | 29 · 141 ms | 32 ms | 3,3 |
| 4 | 2 000 | 400 | 90 · 379 ms | 84 ms | **3,7** |
| 8 | 1 000 | 200 | 9 · 29 ms | 11 ms | 2,9 |
| 8 | 2 000 | 400 | 163 · 474 ms | 185 ms | **4,0** |

**Ce qui est mesuré.**

- Compter **500 personnes à l’aise par pod**, 750 au plus. À 1 000 sur un seul pod, le résultat change d’une passe à l’autre.
- À 1 500 personnes, un pod s’effondre ; deux enregistrent tout, avec lenteur ; quatre suivent. À 4 et 8 pods, c’est cette machine qui manque de cœurs, pas Canevif : 8 pods ne font pas mieux que 4 à 2 000 personnes.
- PostgreSQL prend environ 0,45 cœur à 200 écritures par seconde et 0,6 à 300, soit 2 ms par écriture. Le disque d’essai est en mémoire : un vrai disque est plus lent.
- Quand un pod est nettement plus chargé, il cède un tableau toutes les 10 s : ses pages se reconnectent et renvoient ce qui attendait. Le banc compte ces fermetures ; il a vu jusqu’à 35 pages sur 2 000, sans reconnexion de sa part.

**Ce qui est extrapolé, jamais mesuré.** 11 pods, le plus que l’on puisse servir aujourd’hui en gardant de quoi mettre à jour, porteraient environ **5 500 personnes en même temps**, soit 1 100 écritures par seconde. Il faudrait à peu près onze fois 0,6 cœur pour Canevif et deux à trois cœurs pour PostgreSQL, sur un disque qui suit. Pour 45 000 personnes, cela suffit si une sur huit est connectée au même moment. **À vérifier sur le cluster**, avec de vrais usages.

### Combien de pods

Le schéma en admet 64. **Canevif s’arrête à 16**, mise à jour comprise, tant que l’exploitation ne règle pas `CANEVIF_PODS_MAX` : 5 restent libres pour une mise à jour, donc 11 servent au plus, 10 dans le réglage fourni. Les épreuves et mesures vont jusqu’à 8 pods complets ; à 20, seules l’entrée des pods, leur bail et une écriture ont été essayés.

| Pods | Connexions à PostgreSQL au pire | Demandes à vide |
|---|---|---|
| 16 | 256, 250 réglées pour 15 pods au plus ensemble | environ 75 petites demandes par seconde |
| 32 | 512 | environ 150 |
| 64 | 1 024 : un regroupeur de connexions devient nécessaire | environ 290 |

À vide, un pod fait 4,5 à 5,5 petites demandes par seconde, mesuré à 4 puis à 20 pods : un pod de plus ne fait pas travailler les autres. **Ce sont les connexions qui limitent**, puis PostgreSQL lui-même, seul à écrire. [Relever la limite](plusieurs-pods.md#servir-plus-de-11-pods).
