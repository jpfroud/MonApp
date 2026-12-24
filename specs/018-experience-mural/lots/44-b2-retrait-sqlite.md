# Lot 44, étape B2 · Retirer SQLite

[Fiche du lot 44](44-plusieurs-pods.md). Rien n’est commencé. Il faut le feu vert du pilotage. Une session, deux si les essais résistent.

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
