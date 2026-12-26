# Lot 44, étape B2 · Retirer SQLite

[Fiche du lot 44](44-plusieurs-pods.md). Feu vert du pilotage donné le 24 décembre 2026. **La huitième est figée (`52b40a9d`) ; le retrait est poussé (`c44e148f`), le schéma gelé, le script Windows récrit pour PostgreSQL.**

## Ce qui change pour le propriétaire, sous Windows

| Avant B2 | Après B2 |
|---|---|
| Un conteneur, lancé par `docker run` | Deux conteneurs qui restent, Canevif et PostgreSQL, et deux qui préparent puis s’arrêtent ; lancés par `docker compose up -d` |
| Une image à charger | Deux : celle de PostgreSQL vient de `quay.io`, donc d’Internet, sauf si l’archive de la préversion la contient |
| Un volume, `canevif-donnees` | Cinq nouveaux volumes : la base, les fichiers de l’application, trois petits pour les clés |
| Sauvegarde : `scripts/backup.mjs`, un fichier `.sqlite` | `pg_dump` dans le conteneur, un fichier à copier sur le PC |
| Port 4173, <http://localhost:4173> | Inchangé ; PostgreSQL n’est jamais joignable depuis le PC |

**Ses données ne sont pas reprises** ([A-023](../../../docs/interne/decisions.md), 24 décembre : « Pas besoin de reprendre les données. »). La nouvelle installation s’ouvre vide : il recrée son compte et ses tableaux. Un tableau à garder s’exporte avant depuis l’ancienne version, puis s’importe.

**Son ancien volume reste intact.** Rien ne l’efface jamais. `canevif.ps1 -Retour` relance l’ancienne version sur `canevif-donnees` : elle retrouve ses données d’avant, pas ce qui a été fait depuis.

**À prévoir pour Windows**, non essayé sur un vrai PC :

- `compose.postgres.yaml` monte quatre fichiers du dossier `openshift/postgres/`. L’archive doit les contenir. Leurs fins de ligne doivent rester celles de Linux : un clone Git sous Windows peut les changer et empêcher PostgreSQL de démarrer.
- L’IA et le SSO se lancent aujourd’hui par des options de `docker run`. Le guide devra les donner pour Compose (`compose.ai.yaml`, `compose.oidc.yaml`).
- La mémoire de PostgreSQL s’ajoute à celle de Canevif : à mesurer avant d’annoncer un minimum.

## Ce qui part, ce qui reste

| Sujet | Fichiers |
|---|---|
| Une seule base : `CANEVIF_DB` devient obligatoire, le fichier par défaut disparaît | `server/database.mjs`, `server/index.mjs`, `Dockerfile`, `compose.yaml` (reçoit PostgreSQL), `compose.postgres.yaml` (retiré), `scripts/dev.mjs`, `scripts/agent/serve.sh` |
| Mode roulant sur un volume, remplacé par D | `server/rolling.mjs`, `openshift/render-rolling.mjs`, `docs/operations/rolling.md`, `server/rolling-assets.mjs` (D le reprend dans l’historique au besoin) |
| Reprise depuis SQLite, sans objet depuis A-023 | `server/postgres/import.mjs`, `tests/postgres/service/import.test.mjs`, et la partie reprise de `docs/operations/postgresql.md` |
| Sauvegarde et outils qui copient le fichier | `scripts/backup.mjs`, `migrate-*.mjs`, `prepare-facilitator-lock-return.mjs`, `managed-release-preflight.mjs`, `container-storage.mjs` |
| SSO d’une organisation | `scripts/prepare-organization-sso.mjs` : à réécrire pour PostgreSQL, sinon l’activation du SSO disparaît |
| Schéma : le socle et les neuf contrats facultatifs se figent tels quels (décision ci-dessous) | `server/postgres/frozen.mjs`, `schema/`, `scripts/postgres-schema.mjs` |
| OpenShift : le modèle reçoit PostgreSQL d’office | `openshift/canevif-template.json`, `openshift/render-postgres.mjs` |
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

1. **Une seule porte.** `openDatabase` n’ouvre que PostgreSQL, `CANEVIF_DB` devient obligatoire. Partent `requireSqliteFile`, `copyDatabase` et les chemins de fichier de `store.mjs`, `board-desks.mjs`, `manage-accounts.mjs`, `visitor-link-key.mjs`. Le témoin en mémoire reste. Le pont d’essai détourne `postgres/connection.mjs` et `postgres/location.mjs` (`served-path.mjs`) ; il compare des adresses complètes, car Playwright les résout avant lui.
2. **Mode roulant.** Partent `server/rolling.mjs`, `rolling-assets.mjs`, `openshift/render-rolling.mjs`, `docs/operations/rolling.md`, `CANEVIF_ROLLING` et leurs essais.
3. **Outils.** Partent `backup.mjs`, les `migrate-*.mjs`, `prepare-facilitator-lock-return.mjs`, `managed-release-preflight.mjs`, `check-classification-rollback.mjs`, `postgres/import.mjs`, `postgres/copy.mjs` et le chemin SQLite de `prepare-organization-sso.mjs`. `check-container.mjs` prend la base de Compose, trois comptes système, une coupure brutale et les empreintes de l’image.
4. **Compose et OpenShift.** `compose.yaml` porte PostgreSQL, `compose.postgres.yaml` disparaît. Le modèle OpenShift met dans `CANEVIF_DB` une valeur qui fait refuser le démarrage : `render-postgres.mjs` devient le dernier rendu, obligatoire.
5. **Développement et navigateurs.** `tests/postgres/with.sh COMMANDE…` donne un PostgreSQL jetable à n’importe quelle commande (`browser-suite.sh`, `test:e2e`, `test:load`). `scripts/dev-database.sh` garde une base de développement pour `pnpm dev`.
6. **Essais.** Les contrats se posent par `tests/support/contracts.mjs`, une base se copie par `tests/support/copies.mjs`. Garder tout essai qui éprouve un droit ; `visitor-link-role` relit d’anciennes versions, donc `fetch-depth: 0` en CI. `CANEVIF_ROUND_TRIPS=replay` refuse lui-même chaque transaction groupée une fois, avec `rank: -1`.
7. **CI.** Suite PostgreSQL en six parties dans `unit-integration`, donc dans « CI Success » ; `postgres.yml` disparaît ; le paquet se lance sur une base neuve.
8. **Schéma.** `scripts/postgres-schema.mjs` part de `declareSchema`, exporté par `store.mjs`, qui initialise aussi la recherche : sans cela, `0001-socle` perd une ligne.
9. **Suites des relectures.** Voir « Relectures du retrait » : réparation, couverture, marques « board », lanceur qui nettoie ses bases.
10. **Recherche dans le JSON.** `pair()` de `server/postgres/dialect.mjs` : devant un paramètre texte, l’égalité s’écrit aussi avec `cv_json_text`, la forme que rangent les index. `CANEVIF_TEST_FOLDER` donne à chaque parcours navigateur un dossier, effacé ensuite.

## Relectures du retrait, 24 décembre

Trois relectures indépendantes : sécurité, code, puis les corrections elles-mêmes (aucun point bloquant, trois importants corrigés : accès gardés toujours refermés, déclencheur modifié reconnu, essai du ralentissement resserré). Aucun droit perdu, aucune option allumée. Un point bloquant, corrigé : deux méthodes manquaient au pont, donc `organization-sso-runtime.spec.mjs` ne pouvait pas aboutir. Corrigés aussi :

- **Réparer l’administration générale.** `manage-accounts.mjs administrator --repair` ne pouvait plus marcher : le service refuse la base avant, et son compte ne change pas le schéma. Remplacé par `manage.mjs repair`, avec le compte propriétaire, Canevif arrêté. Elle remet les protections du contrat, ferme ce qu’un compte suspendu avait gardé, le note au journal, et s’annule devant tout autre défaut.
- **Le contrat des réactions** se refuse sur une base où une réaction est restée après sa note : posé, il empêcherait le service de démarrer, et il ne s’enlève pas.
- **La couverture** redevient mesurée en CI (`COVERAGE=1`, `tests/postgres/coverage.mjs`), sans seuil. Suite complète : 98 % des lignes de `server/`.
- La commande `import`, déjà vide, partie ; codes morts retirés ; deux essais V13 rouvrent de nouveau une vraie copie ; refus du secret OIDC sans source ou avec deux ; preuves disparues retirées de `controls.md` et `threat-model.md`. **Le retour entre deux images PostgreSQL y est dit « non éprouvé ».**

**Ralentissement trouvé en rejouant la suite.** Couper ou recoller une zone quittait son tableau à cause de trois requêtes. Le geste se rejouait alors sous le verrou commun, une requête à la fois : 13 000 allers-retours pour trois gestes de 200 objets, pendant lesquels tous les autres tableaux attendaient environ 2 s. Corrigé, avec un essai qui échoue si une requête en sort de nouveau (`watchLeaving` du pont). Sortent encore de leur tableau, gestes courts : avis et mentions, votes, révélation d’une étape, journal d’un espace, copies liées. À reprendre en D.

**Second ralentissement, trouvé par les parcours navigateur, présent dans le code poussé.** Aucune recherche par une valeur JSON (enfants d’une zone, groupe, carte liée) ne se servait entièrement de son index : PostgreSQL relisait tous les objets rangés du tableau. Insérer un dessin dans une zone de 589 notes prenait 7,5 s. Corrigé dans la branche locale ; `drawio-page-insert` passe trois fois sur trois.

**La limite d’une seule personne ne protégeait plus une base lente.** `one-person-load` échouait selon la vitesse de la machine. La cause était dans `server/live.mjs`, présente aussi avec SQLite : le crédit d’écriture se renouvelait par seconde d’horloge, y compris pendant les écritures de cette personne. Plus la base peinait, moins la limite servait. Le temps passé sur ses propres écritures ne compte plus. `tests/postgres/service/pace.test.mjs` ralentit la base exprès : trois déplacements acceptés, les cinq suivants refusés ; sans la correction, les huit passent. `ecarts.mjs` n’accepte plus aucun dépassement de délai.

**58 essais « version précédente » restent ignorés** faute d’une ancienne version fournie à la main. Une version d’avant PostgreSQL ne partage plus de base avec celle-ci : ils ne serviront qu’entre versions PostgreSQL.

**Défaut trouvé, présent dans le code poussé.** Avec PostgreSQL, un contrat V13, V3 ou de réactions et le classement du quiz éteint, le service refuse de démarrer. Le témoin contient toujours les tables du classement : `store.mjs` doit les attendre dès qu’elles existent. L’essai `tests/postgres/service/contracts.test.mjs` démarre chaque contrat, classement allumé et éteint. Rien à craindre avec SQLite.

**Après la huitième :** le script Windows et les outils d’essai, [ci-dessous](#windows-et-outils-25-décembre).

**Preuves de la branche locale, 25 décembre, huitième préversion en préparation comprise.**

- Suite du produit : 3 630 essais, 3 567 réussis, 58 ignorés, 5 échecs : les cinq écarts nommés, rien d’autre. Aucun essai de droits ne passe qu’avec SQLite.
- Parcours navigateur : 547 fichiers joués sur PostgreSQL. La mémoire s’est épuisée en fin de passe ; les 63 fichiers restants ou en échec, rejoués sur la version suivante, passent tous une fois l’index corrigé. La passe entière n’a pas été rejouée d’un trait après cette correction : la CI le fera.
- Image neuve : `check-container.mjs`, `check-compose-postgres.sh` (22 contrôles) et `https-postgres.sh` verts. `test:load` vert : aucune erreur, aucune déconnexion, données retrouvées après redémarrage.
- Non essayé : un vrai cluster OpenShift, Windows, et le retour entre deux images PostgreSQL.

## Windows et outils, 25 décembre

**`scripts/windows/canevif.ps1` s’appuie sur Docker Compose**, projet `canevif-app`, avec les mêmes commandes qu’avant, plus `-Sauvegarder` et `-Oui`.

- **Première installation après SQLite** : le script annonce la base vide, dit où restent les anciennes données et attend `OUI`. L’ancien conteneur est arrêté, ni renommé ni modifié.
- **`-Retour` vers SQLite** : il prévient que le travail d’aujourd’hui n’y sera pas, et attend `OUI`. La même commande ramène à PostgreSQL. Il ne rouvre ni réseau ni inscription sans `-Rouvrir`.
- **Entre deux versions PostgreSQL** : une copie vérifiée sort sur le PC, puis la nouvelle version démarre. Si elle échoue, celle d’avant repart ; si le schéma a déjà avancé, la copie remplace la base, et l’autre reste à côté sous un nom affiché. Une fois la nouvelle version en service, plus rien ne se défait.
- **Après une coupure**, la même commande reprend. L’état tient dans `%LOCALAPPDATA%\Canevif`, avec les fichiers Compose et les réglages : Docker n’a plus besoin du dossier du ZIP pour redémarrer, mais les commandes, si.
- **Réglages gardés** : adresse, port, réseau, inscription, IA, autres variables `CANEVIF_…` posées à la main.

**Deux défauts trouvés dans le ZIP**, déjà présents dans la huitième : `render-ai.mjs` et `render-postgres.mjs` n’y démarraient pas, faute de `server/phrase.mjs` et `server/postgres/location.mjs`. `preversion.sh` les ajoute, et s’arrête maintenant si un rendu ne se charge pas.

**Le guide a deux versions** : `guide-preversion.md` reste celui de la huitième, que le bouton publie ; `guide-preversion-suivante.md` décrit l’installation sur PostgreSQL et accompagne le dernier état du développement.

**Outils retirés** : les treize `retour-*.mjs` et `bascule-mesuree.mjs`. Ils faisaient servir un même fichier SQLite par deux versions, ou éprouvaient le mode roulant. **Outils portés** : `banc.mjs`, `visiteur-sso.mjs`, `postgres.mjs`, `image.sh`, `guide.sh`, `guide-windows.mjs`, `script-windows.mjs`.

**Décisions prises en autonomie**

- **Un nouveau nom de projet, `canevif-app`** : `canevif-postgres` était l’essai à part de la huitième, avec ses propres données.
- **Sur OpenShift, le guide demande un projet neuf** : l’ancienne installation n’est alors pas touchée.
- **Les copies vont dans `%LOCALAPPDATA%\Canevif\copies`**, plus dans le dossier courant, souvent synchronisé.
- **Une base neuve ne s’ouvre qu’à ce PC**, même si l’ancienne version était ouverte au réseau : quelqu’un pourrait y créer, avant elle, le compte de la personne qui administre.

**Deux relectures indépendantes, 25 décembre**, sécurité du script Windows et code. Aucun volume effacé, aucun droit perdu. Corrigés, avec leur essai :

- *Script Windows.* Une copie d’avant la mise à jour pouvait remplacer une base où la nouvelle version servait déjà ; après une coupure, la bonne copie était oubliée ; un retour rouvrait l’inscription sans `-Rouvrir` ; reprendre PostgreSQL pouvait rouvrir le réseau. Aussi : base inconnue copiée avant d’être touchée, état écrit pour de bon sur le disque, une seule commande à la fois.
- *Limite d’une personne.* Son horloge s’arrête maintenant pendant ses propres écritures. Avant, un pointeur en mouvement pendant une écriture lente la bloquait ensuite plusieurs secondes de trop.
- *Gel du schéma.* La suite relit l’historique Git : une empreinte enregistrée ne peut plus changer. Le paquet d’une préversion se refuse si une étape n’est pas gelée.
- *Bouton.* Il refuse de publier une version PostgreSQL avec le guide de la huitième.

**Troisième relecture, script Windows seul.** Corrigés, avec leur essai, sauf mention contraire :

- Une copie notée par un essai interrompu pouvait remplacer la base sans question, si la nouvelle version servait déjà.
- Après une coupure, une relance aussitôt refusée laissait Canevif arrêté.
- Depuis l’ancienne version, un essai raté laissait la base de réserve illisible.
- Fichier d’état perdu : l’installation en place se retrouve par Docker, réglages compris.
- `-Retour -AvantPostgreSQL` rouvre l’ancienne installation après plusieurs mises à jour.
- Fichier d’état perdu, encore : l’étiquette suivie pouvait nommer un dossier déjà rangé ; le script suit maintenant celle de PostgreSQL.
- Sans essai propre : réglages non repris de nouveau listés, conteneur étranger nommé `canevif-https` refusé, clé de l’IA introuvable signalée avant tout arrêt, image de la version d’avant vérifiée avant un retour.

**Essais du script sur `b30cc064` et cette dernière correction** : installation neuve 19, guide 28, panne à chaque commande 36, coupure à chaque commande 36, coupure pendant chaque commande de la remise en place 13, mise à jour et retour depuis la huitième 28. Aucun échec. Ils tournent dans PowerShell 7 sous Linux, avec un vrai Docker, à la main. En CI, `tests/windows/canevif.mjs` joue les décisions du script sous Windows, avec PowerShell 5.1 et 7, et un Docker imité.

**Entre deux vraies versions PostgreSQL**, de `57209e52` (socle seul) à `069c1543` (étapes `0002-pods` et `0003-secrets-et-limites`) : mise à jour, retour avec les données d’aujourd’hui, nouvelle mise à jour. Rejouer avec `script-windows.mjs <nouvelle> versions <ancienne>`.

**Reste connu.** Si une nouvelle version répond, mais que Docker la dit en échec après quatre minutes, ce qu’on y a écrit part avec la base mise de côté, dont le nom s’affiche. La limite vaut par connexion, pas par compte, comme avant ce lot. Une liste JSON comparée à un texte ne répond pas comme SQLite ; aucune requête ne le fait. Docker Desktop sous Windows n’a jamais été essayé.
