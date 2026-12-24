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
| Mode roulant sur un volume, remplacé par D | `server/rolling.mjs`, `openshift/render-rolling.mjs`, `docs/operations/rolling.md` ; garder `server/rolling-assets.mjs`, utile à D |
| Reprise depuis SQLite, sans objet depuis A-023 | `server/postgres/import.mjs`, `tests/postgres/service/import.test.mjs`, et la partie reprise de `docs/operations/postgresql.md` |
| Sauvegarde et outils qui copient le fichier | `scripts/backup.mjs`, `migrate-*.mjs`, `prepare-facilitator-lock-return.mjs`, `managed-release-preflight.mjs`, `container-storage.mjs` |
| SSO d’une organisation | `scripts/prepare-organization-sso.mjs` : à réécrire pour PostgreSQL, sinon l’activation du SSO disparaît |
| Schéma : les neuf contrats facultatifs entrent dans le socle | `server/postgres/frozen.mjs`, `schema/`, `scripts/postgres-schema.mjs` |
| OpenShift : le modèle reçoit PostgreSQL d’office | `openshift/monapp-template.json`, `openshift/render-postgres.mjs` |
| CI : la suite sur PostgreSQL devient obligatoire | `.github/workflows/product.yml`, `postgres.yml` |
| Documents | `runbook.md`, `capacite.md`, ADR-0002 |

**`node:sqlite` ne disparaît pas tout à fait.** Le SQL du produit s’écrit toujours comme pour SQLite et se traduit à la volée ; une base vide, en mémoire, répond sur la forme du schéma. Aucune donnée n’y entre. Tout récrire en SQL PostgreSQL serait un autre chantier, sans gain pour les personnes.

## Ordre et preuves

1. **Les essais d’abord.** 222 fichiers de `tests/product/` ouvrent eux-mêmes une base SQLite, 10 touchent le mode roulant. Ils passent déjà sur PostgreSQL par le pont `tests/postgres/sqlite.mjs` : garder ce pont, et le rendre ordinaire. Ne retirer que les essais dont le sujet disparaît, nommés dans `ecarts.mjs`, un par un et avec leur raison.
2. **Le service**, puis Compose et l’image. Preuve : `scripts/check-compose-postgres.sh`, arrêt et reprise, sauvegarde restaurée.
3. **Geler `0001-socle`** : contrats réunis, schéma régénéré une dernière fois. Ensuite, une étape de plus par changement. Une base PostgreSQL d’essai créée avant se recrée.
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
| Contrats posés après coup sur un fichier, désormais dans le socle | `facilitator-lock-v3-migration`, `facilitator-lock-v3-bridge`, `visitor-history-v13-transition`, `workspace-administration-transition`, `sticky-reaction-counter-transition`, `sticky-reaction-compensation-transition`, et la migration de `account-color-palette` |
| Reprise depuis SQLite, sans objet depuis A-023 | `tests/postgres/service/import.test.mjs` |

`rolling-assets` reste : l’étape D en a besoin.

## Décisions prises en autonomie

- **La préparation du SSO écrit dans la base en service arrêté**, au lieu de produire une copie candidate. Une copie de base PostgreSQL demanderait des droits que le service n’a pas. En échange : à blanc par défaut, sauvegarde demandée d’abord. Retour : restaurer la sauvegarde.
- **Les sauvegardes vont dans un volume, puis se copient sur le poste.** Un dossier du poste monté directement poserait des questions de droits sous Linux.
- **La restauration garde l’ancienne base** sous un autre nom. Elle prend de la place jusqu’à ce que l’exploitant la supprime.
