# Transition de schéma pour la palette personnelle

> **Historique, avant PostgreSQL.** Les commandes et les essais de transition cités ici n’existent plus. Un contrat s’installe comme le dit le [guide PostgreSQL](../../docs/operations/postgresql.md).

Le paquet `55ff74e` exige un schéma physique identique à sa référence. Ajouter une table en sa présence invalide sa disponibilité. Le stockage de compte utilise une table indépendante dans la même base. La sauvegarde et la restauration conservent leur archive SQLite monofichier et la clé étrangère garde le cycle de vie du compte.

## Étape 1 — paquet de transition

Le [paquet de transition `recette-canevif-f547f00`](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-f547f00) est publié au commit `f547f001079ed48c8b7f0c2e21394a6d760f8fac`. Il constitue la version de repli compatible avec le schéma étendu après activation de la palette personnelle.

- Construire deux références SQLite privées à partir du schéma normal et des options actives. La seconde ajoute exclusivement `account_color_palettes` avec sa définition exacte dans [`server/account-color-palette-schema.mjs`](../../server/account-color-palette-schema.mjs). Admettre au démarrage roulant l'une ou l'autre, toujours en WAL et `user_version = 0`.
- Au démarrage, ne créer aucune table supplémentaire sur un volume existant ou neuf avec le paquet de transition. Aucune API de palette personnelle n'est ouverte à cette étape. Les choix de couleur actuels restent utilisables. Le paquet historique et le paquet de transition s'échangent les écritures et peuvent encore revenir l'un à l'autre sur la base historique.
- Si un processus est déjà ouvert sur le schéma historique, le seul changement de schéma admis est un incrément unique de `schema_version` qui aboutit exactement à la seconde référence. Toute autre modification ou suppression de cette table après admission invalide les transactions soumises à la garde et la disponibilité. La vérification s'effectue dans la transaction avant l'écriture. La référence est liée aux options de l'instance comme auparavant.

## Étape 2 — migration et service

- Avant d'activer la migration, qualifier et déployer le paquet de transition, puis vérifier le retrait effectif des processus de `55ff74e` et de toute version antérieure qui exige l'ancien schéma. Attendre la fin de la bascule et la sortie des réplicas. Faire une sauvegarde vérifiée du volume. Ce contrôle opérateur reste obligatoire. La présence d'un paquet compatible sur un volume ne prouve pas à elle seule le retrait des processus historiques.
- La commande de migration crée exclusivement la table prévue dans une transaction et vérifie l'ancienne définition, la nouvelle définition et l'intégrité de la base. Ne jamais lancer cette DDL au démarrage roulant. La recette du volume partagé sous Docker reste à effectuer sur l’image retenue pour la préversion.
- Après migration, la version de repli roulante est le paquet de transition. `55ff74e` refuse correctement l'ouverture du schéma étendu. Ne pas supprimer la table pour revenir à ce paquet historique. Tant que la migration n'a pas été appliquée, le retour direct à `55ff74e` continue de fonctionner.
- Une fois la table présente, la nouvelle API `GET /api/account/color-palette` renvoie `{ colors: string[], revision: number }`, avec `[]` et `0` pour un compte sans palette. `PUT` reçoit ces champs, vérifie la révision de manière atomique, retourne la nouvelle révision et refuse avec HTTP 409 un concurrent obsolète. La liste contient au plus 24 teintes distinctes `#rrggbb` minuscules. Les entrées invalides sont refusées. Les deux opérations exigent la session active et l'en-tête `X-Canevif-Account` égal au compte authentifié. La table est privée au compte et le service ne modifie aucun objet du tableau. Sur une version sans service ou base non migrée, le client doit conserver le sélecteur courant et ne pas annoncer un enregistrement inexistant.

### Démarrage standard et commande explicite

Une instance classique installe la table additive sur une base neuve ou historique lors de son démarrage normal. Sauvegarder la base précédente et vérifier le retrait des anciens processus avant un tel changement de version. Une instance roulante reconnaît un volume historique sans le modifier. Son API de palette répond 404 jusqu'à l'activation effectuée par la commande de migration. La commande exige la confirmation explicite du retrait des versions historiques, un fichier SQLite existant en WAL et un nouveau chemin de sauvegarde. Elle refuse les écarts de schéma ou d'intégrité et publie la sauvegarde SQLite vérifiée avant d'exécuter la seule DDL prévue. Elle peut être relancée après une migration réussie sans changement supplémentaire. Les écritures ordinaires confirmées pendant la préparation de la sauvegarde restent dans la base active.

```sh
node scripts/migrate-account-color-palette.mjs --db "$CANEVIF_DB" --backup /var/lib/canevif/canevif-avant-palette.sqlite --legacy-drained
```

L'option `--legacy-drained` atteste une vérification opérationnelle. La commande ne détecte pas automatiquement les anciens processus du cluster. Le retour après migration se fait sur une image de transition compatible avec la table. Le service de palette peut être temporairement indisponible pendant ce retour et les données de palette restent stockées dans la base.

## Vérifications

Les scénarios de [`rolling-database.test.mjs`](../../tests/product/rolling-database.test.mjs) couvrent les démarrages sans DDL, l'admission de la table exacte, les opérations de tableau après la transition, le redémarrage du paquet de transition, la sauvegarde et la restauration avec la table additionnelle et les refus des autres schémas. Le témoin historique utilise les sources exactes de `55ff74e` sur un volume synthétique partagé, puis ferme tous ses processus avant la création expérimentale de la table. La [recette HTTP](../../tests/product/account-color-palette.test.mjs) confirme la palette par compte, les refus, la mise à jour concurrente, le redémarrage, la sauvegarde, le refus de schéma inconnu et la migration additive en présence d’une variante de schéma SSO et classement. La [recette OIDC](../../tests/product/oidc-automatic.test.mjs) retrouve la même palette après reconnexion avec le même sujet sur le schéma étendu. La [recette invité](../../tests/product/visitor-links.test.mjs) refuse le cookie visiteur seul même si le compte membre est indiqué.
