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

## Classement invité de quiz

La lecture et l’inscription vérifient l’invitation, le cookie et la portée de participation. La publication contrôle la session exacte du propriétaire qui anime et revérifie l’invitation après avoir préparé les scores. La réponse ordinaire conserve son ETag après une publication invitée. Le contrôle synthétique ne retrouve aucun pseudonyme classé dans l’activité, son historique, les objets exportés ni les messages WebSocket. Les sept transitions de droits d’organisation testées ferment définitivement la cohorte, y compris le durcissement d’un registre SSO synthétique suivi d’un redémarrage. La participation à un autre tableau remplace la portée précédente et une copie dont l’invitation a expiré refuse lecture, inscription et réutilisation de l’ETag. [Tests HTTP et WebSocket](../../tests/product/activity-audience-runtime.test.mjs)

Le curseur authentifié impose un tag GCM de 16 octets dans le chiffrement et la lecture. La recette vérifie le refus d’une autre portée et la pagination sous les droits en vigueur. Semgrep ne relève aucune alerte sur les 349 sources analysées du candidat `1c84572`. Gitleaks ne relève aucun secret dans les diffs depuis la préversion privée. [Test du curseur](../../tests/product/activity-audience-ranking-store.test.mjs) · [Reçu du contrôle statique](../../.local/recette-classement-invite-fixe/assurance-source-1c84572/results/RECU-STATIQUE.json)

Une personne qui connaît les participants ou observe de très petits groupes peut rapprocher une ligne pseudonymisée de quelqu’un. Les responsables doivent valider la diffusion, la conservation et le traitement des retraits avant toute activation réelle. La recette sur la cible doit aussi vérifier le masquage des codes, portées, cookies et curseurs dans les journaux d’accès du proxy et du routeur. [Validations du classement invité](../../specs/008-classement-quiz-invite/checklists/requirements.md)

## Exceptions

| ID / contrôle | CVE ou risque | Justification + impact/exposition | Mitigation | Responsable | Approbateur et date | Expiration / revalidation |
|---|---|---|---|---|---|---|
| **EXC-01** · scan de l’image | CVE-2026-146838, élevée, `libc6 2.41-12+deb13u6` | Débordement à la conversion vers le jeu de caractères CP1255, employé par la seule langue `yi_US`. Aucun correctif Debian au 22 décembre 2026. Contrôle du 22 décembre 2026 sur l’image livrée : aucune langue installée, ni `LANG` ni `LC_*` dans l’image et les modèles OpenShift. Le module CP1255 est présent, sans langue pour l’activer. `856a63a` contient la même version. | Préversion de recette seulement, avec des données d’essai. Reconstruire dès que Debian publie le correctif ; n’installer aucune langue dans l’image. | Exploitation de la recette | Propriétaire du projet, 22 décembre 2026, pour la seule préversion `recette-canevif-f71e6d6`, image `sha256:6b92472c29d3029966e94cf67479d835955aa8e4bc4f709a7e7dc07d3615a23a` | 21 janvier 2027, ou le jour du correctif Debian s’il vient avant |

Les exceptions expirées bloquent la promotion jusqu'à réexamen. Un mécanisme automatique doit vérifier la date et la portée des exceptions dans les formats choisis par la stack ; ce modèle Markdown ne fait pas ce contrôle tout seul.

## Vote sur les objets

TM-047. Exécuté localement le 2026-12-22. [Tests du vote](../../tests/product/voting.test.mjs), [visiteurs](../../tests/product/voting-visitors.test.mjs), [export](../../tests/product/voting-csv.test.mjs) et [parcours](../../tests/browser/voting.spec.mjs) : droits par rôle, accès retiré, totaux et avertissement à 0, 1, 2 et 3 votants, nombre exact sous trois votants quand des objets sont supprimés, bulletins effacés à la clôture, aucun votant ni choix dans l’API, l’archive, les versions, le canal en direct et le journal, panne provoquée comprise. Pendant le vote, les bulletins restent liés au compte dans la base et ses sauvegardes : à couvrir par la politique d’exploitation ([ADR-0003](../adr/0003-votes-sur-les-objets.md)).

## Mode privé d’un tableau

TM-048. Exécuté localement le 2026-12-22. [Tests du mode privé](../../tests/product/private-mode.test.mjs), [de la manche](../../tests/product/private-workshop.test.mjs) et [parcours](../../tests/browser/private-workshop.spec.mjs) : messages réseau et réponses de l’API reçus par le propriétaire, un éditeur, un lecteur et un visiteur, historique, recherche, copie, archive, liste des tableaux et accueil, sans texte, style, identifiant ni auteur avant la révélation ; refus d’un post-it commun pendant la manche ; ordre de révélation et places alignées sur dix unités ; page d’un autre compte refusée en lecture et en écriture ; manche refusée pendant un vote ; quotas. Le test échoue si la suspension des curseurs est retirée. Pendant et après la manche, la base et ses sauvegardes gardent le compte de l’auteur : à couvrir par la politique d’exploitation.

## Icônes de la bibliothèque

TM-051. Exécuté localement le 2026-12-22. [Tests de la bibliothèque](../../tests/product/icon-library.test.mjs) et [de la couleur](../../tests/product/pictogram-color.test.mjs) : identifiant inconnu, dessin retouché, bloc de trop, octets cachés et SVG refusés ; une image qui gonfle à 4 Mo coûte moins de huit fois le contrôle d’une icône ; les 2 605 icônes reconnues et recolorées ; lecteur, image verrouillée et atelier sans images refusés. [Test de l’inventaire](../../tests/product/build-record-licenses.test.mjs) : la livraison échoue sans la notice de Lucide ou de Tabler.
