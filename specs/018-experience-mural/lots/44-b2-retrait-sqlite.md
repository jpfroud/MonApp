# Lot 44, étape B2 · Retirer SQLite

[Fiche du lot 44](44-plusieurs-pods.md). Feu vert du pilotage donné le 24 décembre 2026. **Tant que la huitième préversion n’est pas figée, rien ne change la base par défaut, ne retire SQLite ni un outil.** Point 1 fait et poussé ; le retrait se prépare à part.

## Ce qui change pour le propriétaire, sous Windows

| Aujourd’hui | Après B2 |
|---|---|
| Un conteneur, lancé par `docker run` | Deux conteneurs qui restent, Canevif et PostgreSQL, et deux qui préparent puis s’arrêtent ; lancés par `docker compose up -d` |
| Une image à charger | Deux : celle de PostgreSQL vient de `quay.io`, donc d’Internet, sauf si l’archive de la préversion la contient |
| Un volume, `canevif-donnees` | Cinq nouveaux volumes : la base, les fichiers de l’application, trois petits pour les clés |
| Sauvegarde : `scripts/backup.mjs`, un fichier `.sqlite` | `pg_dump` dans le conteneur, un fichier à copier sur le PC |
| Port 4173, <http://localhost:4173> | Inchangé ; PostgreSQL n’est jamais joignable depuis le PC |

**Ses données ne sont pas reprises** ([A-023](../../../docs/project/decisions.md), 24 décembre : « Pas besoin de reprendre les données. »). La nouvelle installation s’ouvre vide : il recrée son compte et ses tableaux. Un tableau à garder s’exporte avant depuis l’ancienne version, puis s’importe.

**Son ancien volume reste intact.** Le guide ne l’efface jamais. Pour revenir en arrière, arrêter la nouvelle installation, puis relancer l’ancienne image sur `canevif-donnees` : elle retrouve ses données d’avant, pas ce qui a été fait depuis.

**À prévoir pour Windows**, non essayé sur un vrai PC :

- `compose.postgres.yaml` monte quatre fichiers du dossier `openshift/postgres/`. L’archive doit les contenir. Leurs fins de ligne doivent rester celles de Linux : un clone Git sous Windows peut les changer et empêcher PostgreSQL de démarrer.
- L’IA et le SSO se lancent aujourd’hui par des options de `docker run`. Le guide devra les donner pour Compose (`compose.ai.yaml`, `compose.oidc.yaml`).
- La mémoire de PostgreSQL s’ajoute à celle de Canevif : à mesurer avant d’annoncer un minimum.

## Ce qui part, ce qui reste

| Sujet | Fichiers |
|---|---|
| Une seule base : `MONAPP_DB` devient obligatoire, le fichier par défaut disparaît | `server/database.mjs`, `server/index.mjs`, `Dockerfile`, `compose.yaml` (reçoit PostgreSQL), `compose.postgres.yaml` (retiré), `scripts/dev.mjs`, `scripts/agent/serve.sh` |
| Mode roulant sur un volume, remplacé par D | `server/rolling.mjs`, `openshift/render-rolling.mjs`, `docs/operations/rolling.md`, `server/rolling-assets.mjs` (D le reprend dans l’historique au besoin) |
| Reprise depuis SQLite, sans objet depuis A-023 | `server/postgres/import.mjs`, `tests/postgres/service/import.test.mjs`, et la partie reprise de `docs/operations/postgresql.md` |
| Sauvegarde et outils qui copient le fichier | `scripts/backup.mjs`, `migrate-*.mjs`, `prepare-facilitator-lock-return.mjs`, `managed-release-preflight.mjs`, `container-storage.mjs` |
| SSO d’une organisation | `scripts/prepare-organization-sso.mjs` : à réécrire pour PostgreSQL, sinon l’activation du SSO disparaît |
| Schéma : le socle et les neuf contrats facultatifs se figent tels quels (décision ci-dessous) | `server/postgres/frozen.mjs`, `schema/`, `scripts/postgres-schema.mjs` |
| OpenShift : le modèle reçoit PostgreSQL d’office | `openshift/monapp-template.json`, `openshift/render-postgres.mjs` |
| CI : la suite sur PostgreSQL devient obligatoire | `.github/workflows/product.yml`, `postgres.yml` |
| Documents | `runbook.md`, `capacite.md`, ADR-0002 |

**`node:sqlite` ne disparaît pas tout à fait.** Le SQL du produit s’écrit toujours comme pour SQLite et se traduit à la volée ; une base vide, en mémoire, répond sur la forme du schéma. Aucune donnée n’y entre. Tout récrire en SQL PostgreSQL serait un autre chantier, sans gain pour les personnes.

## Ordre et preuves

1. **Les essais d’abord.** 222 fichiers de `tests/product/` ouvrent eux-mêmes une base SQLite, 10 touchent le mode roulant. Ils passent déjà sur PostgreSQL par le pont `tests/postgres/sqlite.mjs` : garder ce pont, et le rendre ordinaire. Ne retirer que les essais dont le sujet disparaît, nommés dans `ecarts.mjs`, un par un et avec leur raison.
2. **Le service**, puis Compose et l’image. Preuve : `scripts/check-compose-postgres.sh`, arrêt et reprise, sauvegarde restaurée.
3. **Geler `0001-socle`** et les neuf contrats, tels quels. Ensuite, une étape de plus par changement. Une base PostgreSQL d’essai déjà créée se garde.
4. **Le guide Windows**, suivi à la lettre sur un vrai PC par le propriétaire.

**Points d’arrêt.** Un essai de droits ou de confidentialité qui ne passe qu’avec SQLite arrête l’étape. La suite sur PostgreSQL doit tenir dans la durée de la CI : aujourd’hui six parties.

## Point 1, fait le 24 décembre

Sans effet sur l’installation actuelle, qui reste sur SQLite.

- **SSO obligatoire sur PostgreSQL.** `scripts/prepare-organization-sso.mjs --database …` joue à blanc, `--apply` enregistre. Mêmes contrôles que pour SQLite, plus : service en marche, compte puissant, déclencheur étranger et contrat absent refusés. [Essais](../../../tests/postgres/service/organization-sso.test.mjs), [guide](../../../docs/operations/sso-installation.md#sur-postgresql).
- **Sauvegarde et restauration** par deux scripts montés dans le conteneur PostgreSQL, sans redirection : PowerShell abîmerait l’archive. Archive relue, restauration dans une base neuve puis échange des noms. [Guide](../../../docs/operations/postgresql.md#sauvegarder-et-restaurer).
- **Compose avec IA et SSO ensemble**, jusqu’au SSO obligatoire préparé puis servi : `scripts/check-compose-postgres.sh <image>`, 20 contrôles, joués par la CI. Ni serveur d’IA ni fournisseur d’identité réels.
- **Mémoire** : environ 510 Mio au repos et 980 au plus haut pour vingt personnes, contre 90 et 280 avec SQLite. Mesure courte, en lecture ; tableau dans le guide.
- **Durée en CI** de la suite PostgreSQL, passe du 24 décembre à 19 h 30 UTC : six parties, de 3 min 23 à 8 min 15. Elle tient.
- **Windows** : `.gitattributes` garde les fins de ligne de Linux aux fichiers montés dans les conteneurs. Le lot 72 lance aujourd’hui `docker run` ; sa surcharge `compose.https.yaml` se pose déjà sur les deux fichiers Compose.

### Le pont d’essai devient ordinaire

`pnpm test:postgres` joue la suite sur PostgreSQL, et la CI la joue aussi quand un essai ou un script change. Les plafonds d’allers-retours se mesurent désormais sur les vrais appels à PostgreSQL. **Les écarts passent de 35 à 19, et aucun ne porte plus sur un droit ou une confidentialité** : ceux qui en éprouvaient un ont leur équivalent sur PostgreSQL (pièces jointes après restauration, copie privée d’une version, garde des présentations, échéance d’un quiz, politique SSO abîmée, droit retiré pendant un geste).

### Essais dont le sujet disparaît

Les 19 écarts de `tests/postgres/ecarts.mjs`, un par un avec leur motif, plus ces fichiers, qui passent sur PostgreSQL mais n’éprouvent que ce qui part. Chaque fichier se relit avant d’être retiré : un essai qui porte aussi sur un droit se garde, sans son outil SQLite.

| Raison | Fichiers de `tests/product/` |
|---|---|
| Deux versions sur un même volume, remplacé par l’étape D | `rolling-database`, `rolling-handover`, `rolling-mixed-releases`, `openshift-rolling`, `facilitation-rollback` |
| Retour à une ancienne image sur le même fichier | `board-in-space-rollback`, `last-editor-transition`, et le passage « ancienne version » de `application-administration`, `connector-cells`, `large-tables`, `object-conversion`, `object-holds`, `private-contents`, `space-openings-transition` |
| Outils qui contrôlent ou récrivent un fichier SQLite | `managed-release-preflight`, `facilitator-lock-rollback`, `classification-rollback`, `container-storage`, `prepare-organization-sso` (remplacé) |
| Contrats posés après coup sur un fichier par un script, désormais posés par `manage.mjs migrate --contract` | `facilitator-lock-v3-migration`, `facilitator-lock-v3-bridge`, `visitor-history-v13-transition`, `workspace-administration-transition`, `sticky-reaction-counter-transition`, `sticky-reaction-compensation-transition`, et la migration de `account-color-palette` |
| Reprise depuis SQLite, sans objet depuis A-023 | `tests/postgres/service/import.test.mjs` |

`rolling-assets` et `rolling-oidc` partent aussi ; le retour SSO à usage unique et son expiration restent éprouvés par `oidc` et `oidc-automatic`.

## Décisions prises en autonomie

- **La préparation du SSO écrit dans la base en service arrêté**, au lieu de produire une copie candidate. Une copie de base PostgreSQL demanderait des droits que le service n’a pas. En échange : à blanc par défaut, sauvegarde demandée d’abord. Retour : restaurer la sauvegarde.
- **Les sauvegardes vont dans un volume, puis se copient sur le poste.** Un dossier du poste monté directement poserait des questions de droits sous Linux.
- **La restauration garde l’ancienne base** sous un autre nom. Elle prend de la place jusqu’à ce que l’exploitant la supprime.
- **Les neuf contrats restent facultatifs, hors du socle.** Leur seule présence active leur fonction : les fondre dans le socle allumerait la V2 des réactions, l’historique V13 et le verrou V3, que rien n’autorise. Accord de la session de pilotage le 24 décembre, avec une exigence : l’administration générale s’active par une commande. Chacun s’installe par `manage.mjs migrate --contract <nom>`, qui remplace les scripts `migrate-*.mjs`.

## Refaire le retrait

Le retrait est écrit dans une branche locale, `b2-retrait-local`, non poussée avant la huitième préversion figée. Si elle se perd, la refaire dans cet ordre.

1. **Une seule porte.** `openDatabase` n’ouvre que PostgreSQL, `MONAPP_DB` devient obligatoire. Partent `requireSqliteFile`, `copyDatabase` et les chemins de fichier de `store.mjs`, `board-desks.mjs`, `manage-accounts.mjs`, `visitor-link-key.mjs`. Le témoin en mémoire reste. Le pont d’essai détourne `postgres/connection.mjs` et `postgres/location.mjs` (`served-path.mjs`) ; il compare des adresses complètes, car Playwright les résout avant lui.
2. **Mode roulant.** Partent `server/rolling.mjs`, `rolling-assets.mjs`, `openshift/render-rolling.mjs`, `docs/operations/rolling.md`, `MONAPP_ROLLING` et leurs essais.
3. **Outils.** Partent `backup.mjs`, les `migrate-*.mjs`, `prepare-facilitator-lock-return.mjs`, `managed-release-preflight.mjs`, `check-classification-rollback.mjs`, `postgres/import.mjs`, `postgres/copy.mjs` et le chemin SQLite de `prepare-organization-sso.mjs`. `check-container.mjs` prend la base de Compose, trois comptes système, une coupure brutale et les empreintes de l’image.
4. **Compose et OpenShift.** `compose.yaml` porte PostgreSQL, `compose.postgres.yaml` disparaît. Le modèle OpenShift met dans `MONAPP_DB` une valeur qui fait refuser le démarrage : `render-postgres.mjs` devient le dernier rendu, obligatoire.
5. **Développement et navigateurs.** `tests/postgres/with.sh COMMANDE…` donne un PostgreSQL jetable à n’importe quelle commande (`browser-suite.sh`, `test:e2e`, `test:load`). `scripts/dev-database.sh` garde une base de développement pour `pnpm dev`.
6. **Essais.** Les contrats se posent par `tests/support/contracts.mjs`, une base se copie par `tests/support/copies.mjs`. Garder tout essai qui éprouve un droit ; `visitor-link-role` relit d’anciennes versions, donc `fetch-depth: 0` en CI. `CANEVIF_ROUND_TRIPS=replay` refuse lui-même chaque transaction groupée une fois, avec `rank: -1`.
7. **CI.** Suite PostgreSQL en six parties dans `unit-integration`, donc dans « CI Success » ; `postgres.yml` disparaît ; le paquet se lance sur une base neuve.
8. **Schéma.** `scripts/postgres-schema.mjs` part de `declareSchema`, exporté par `store.mjs`, qui initialise aussi la recherche : sans cela, `0001-socle` perd une ligne.

**Défaut trouvé, présent dans le code poussé.** Avec PostgreSQL, un contrat V13, V3 ou de réactions et le classement du quiz éteint, le service refuse de démarrer. Le témoin contient toujours les tables du classement : `store.mjs` doit les attendre dès qu’elles existent. L’essai `tests/postgres/service/contracts.test.mjs` démarre chaque contrat, classement allumé et éteint. Rien à craindre avec SQLite.

**Après la huitième seulement :** `canevif.ps1`, `script-windows.mjs`, `guide-windows.mjs`, `guide.sh`, `image.sh`, `banc.mjs` et les retours de `preversion-essais/`, car ils servent encore à la huitième. Le lot 72 relit `canevif.ps1` ; `-Retour` vers une version SQLite ne rend pas les données d’aujourd’hui et doit le dire avant d’agir.

**Preuves de la branche locale, 24 décembre.** Suite du produit : 3 584 essais, 3 520 réussis, 57 ignorés faute d’une ancienne version fournie à la main, 7 échecs : cinq écarts nommés, une cadence connue (`one-person-load`), un délai dépassé sous charge qui passe trois fois sur trois seul. Aucun essai de droits ne passe qu’avec SQLite. Image : `check-container.mjs`, `check-compose-postgres.sh` (22 contrôles) et HTTPS avec visiteurs et administration générale réussis.
