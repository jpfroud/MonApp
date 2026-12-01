# Registre des contrôles de MonApp

Statuts : À définir / Configuré / Exécuté (résultat daté) / Bloquant vérifié / Hors périmètre justifié. Un contrôle configuré n'est pas une preuve. Remplir les références vers la CI, rapports, ADR, tests et version de l'artefact.

| ID | Objectif | Outil / périmètre | Preuve / date / commit | Statut | Responsable |
|---|---|---|---|---|---|
| SEC-01 | Inventaire des dépendances et SCA | `pnpm audit --audit-level high`, inventaire CycloneDX des dépendances d’exécution | 2026-11-29, aucune vulnérabilité connue signalée. Le job security reprend la commande au seuil élevé. | Exécuté localement le 2026-11-29. Contrôle configuré en CI | Projet |
| SEC-02 | Analyse statique de sécurité | Semgrep, règles JavaScript et TypeScript sur `server/` et `src/` | 2026-11-29, voir la [recette](../quality/product-recipe.md). Semgrep 1.187.0 est configuré en CI. | Exécuté localement le 2026-11-29. Contrôle configuré en CI | Projet |
| SEC-03 | Détection de secrets | Gitleaks 8.30.1, copie des fichiers destinés au dépôt | 2026-11-29, aucune fuite détectée sur le périmètre scanné. Le job security vérifie l’historique Git. | Exécuté localement le 2026-11-29. Contrôle configuré en CI | Projet |
| SEC-04 | Authentification et refus d’autorisation | Intégration HTTP et WebSocket, ouverture de liens | [Tests de collaboration](../../tests/product/collaboration.test.mjs) · [Recette navigateur](../../tests/browser/board.spec.mjs) | Exécuté localement | Projet |
| SEC-05 | SBOM, intégrité, provenance et système d’exploitation | CycloneDX et SHA-256 pour le build local. Le paquet Windows vérifie son manifeste. Provenance hébergée et scan du runtime Linux à qualifier | `.local/build-record/` · [Recette du paquet](../quality/product-recipe.md#lecture-dune-grille-synchronisée) | SBOM et empreintes générés localement | Projet |
| SEC-06 | DAST sur une préproduction autorisée | Périmètre à définir sur l’installation partagée | [Runbook](../operations/runbook.md) | À définir | Exploitant à désigner |
| SEC-07 | Frontières architecturales | Vérification des droits par compte, organisation, espace et tableau au niveau des API et du protocole. Qualification des frontières sur l’installation partagée à poursuivre | [Modèle de menaces](threat-model.md) · [Architecture](../architecture/overview.md) · [Recette des droits](../quality/product-recipe.md) | Vérifications locales exécutées dans leur périmètre | Projet |
| SEC-08 | Scan régulier des versions en service | Fréquence et responsabilité liées à l’hébergement | [Runbook](../operations/runbook.md) | À définir | Exploitant à désigner |
| SEC-09 | Restrictions des agents, CI et secrets | CI à permissions minimales, actions épinglées. Protection de branche et egress à vérifier sur l’installation | [CI](../../.github/workflows/product.yml) | CI configurée. Exécution hébergée et protection effective à vérifier | Projet |
| SEC-10 | Restauration et incident | Sauvegarde restaurée dans un test isolé et dans le paquet local. Exercice d’incident partagé à préparer | [Test de reprise](../../tests/product/recovery.test.mjs) · [Dernière recette](../quality/product-recipe.md#lecture-dune-grille-synchronisée) · [Runbook](../operations/runbook.md) | Restauration exécutée localement | Projet |

## Exceptions (aucune approuvée)

| ID / contrôle | CVE ou risque | Justification + impact/exposition | Mitigation | Responsable | Approbateur et date | Expiration / revalidation |
|---|---|---|---|---|---|---|

Les exceptions expirées bloquent la promotion jusqu'à réexamen. Un mécanisme automatique doit vérifier la date et la portée des exceptions dans les formats choisis par la stack ; ce modèle Markdown ne fait pas ce contrôle tout seul.
