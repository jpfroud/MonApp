# Intégration · CI et branche commune

**But.** Garder `codex/canevif-suite-v3` saine pendant que les lots y travaillent : suivre chaque passe de `MonApp product checks` sur la [PR nº 5](https://github.com/jpfroud/MonApp/pull/5), envoyer chaque échec au lot qui l’a introduit, corriger ceux qui n’ont pas de propriétaire. Aucune fonction nouvelle ici.

**Méthode.** `node scripts/agent/ci-report.mjs [passe] --causes`, une fois la passe terminée. Un échec constant se rejoue avec `BROWSERS=… scripts/agent/browser-suite.sh nom:ligne` ; s’il ne se reproduit pas, établir la cause en ralentissant les réponses, sans retirer ni affaiblir une vérification, sans attente fixe et sans reprise.

## État des suites

Passes complètes de la CI, scénarios réussis et échecs. 4 scénarios ignorés sous Chromium et 28 sous Firefox et WebKit, à chaque passe.

| Commit | Chromium | Firefox | WebKit |
|---|---|---|---|
| `6bb9bbaf` | 1 223 · 15 | 1 203 · 11 | 1 192 · 22 |
| `a74244a2` | 1 253 · 8 | 1 225 · 12 | 1 215 · 22 |
| `6fd6a68c` | 1 253 · 8 | 1 224 · 13 | 1 216 · 21 |
| `80a543b7` | 1 262 · 2 | 1 230 · 10 | 1 222 · 18 |

## Causes établies

- **Échecs visibles seulement en CI** : le conteneur possède la police Inter, que l’application demande en premier, et sa configuration (`/etc/fonts/conf.d/12-unhinted-grayscale.conf`) n’ajuste pas les lettres à la grille. La CI affiche DejaVu Sans, ajustée. Avec `scripts/agent/fonts.conf`, le conteneur rend le même verdict : sur `3ed298e8`, `zone-title-edit:7` échoue sous Chromium avec le même écart de 2 px, et 9 des 10 échecs de Firefox se reproduisent. Le dixième, `canvas-context-menu:790`, est intermittent en CI aussi.

- **Partie Firefox 2 annulée sur `42681b1f`** : le runner recevait les paquets d’Ubuntu à moins de 100 ko/s. L’installation a pris 761 s au lieu de 30 à 60, et les parcours ont été coupés à la trentième minute. Ni l’application ni un parcours n’est en cause.
- **`eraser:16`, Chromium, intermittent** : le test lisait la première vue annoncée, celle du canevas encore vide, déjà à 100 %. La gomme visait 56 px trop bas. Cause et correction transmises au lot 02 (`openAtStartView`).

## Décisions prises en autonomie

| Sujet | Choix | Autres options | Raison, retour en arrière |
|---|---|---|---|
| Trois moteurs en local | `BROWSERS` dans `browser-suite.sh`, Chromium seul par défaut | Toujours les trois ; un script à part | Un essai rapide reste rapide, et la même commande sert avant de pousser |
| Emplacement des moteurs | `~/.cache/ms-playwright`, installés au premier appel par le Playwright du projet | `/opt/pw-browsers` ; étape de `prepare.sh` | Playwright nettoie son dossier et pourrait retirer le Chromium préinstallé ; les conteneurs déjà préparés en profitent aussi |
| Rendu du texte | Celui de la CI pour tous les parcours joués ici | Garder celui du conteneur | Même verdict des deux côtés. Pour revenir : retirer `FONTCONFIG_FILE` de `scripts/agent/playwright.config.mjs` |
| Premier port | 7000 au lieu de 4400 | Choisir le port selon le nombre de parcours | La suite entière sous trois moteurs prend 1 100 ports et passait sur 5060, refusé par les navigateurs |
| File de la CI | `concurrency` par PR ; chaque passe de `main` ou lancée à la main garde son propre groupe | Un groupe par branche ; annuler la passe en cours | Sur `main`, aucun commit ne doit perdre sa passe. Pour revenir : retirer le bloc `concurrency` de `product.yml` |
| Durée d’une passe | 6 parties par navigateur au lieu de 3 : environ 23 minutes au lieu de 45, d’après les durées de `80a543b7` | Garder 3 parties ; allonger les délais des jobs | Une seule passe à la fois : sa durée est l’attente de chacun. Une partie Firefox prenait 22 des 30 minutes permises, et une installation lente l’a fait annuler. `ci-workflow.test.mjs` refuse une partie oubliée. Pour revenir : `shard` et `MONAPP_BROWSER_SHARD` dans `product.yml` |
| Relevé de CI | Script versionné, `scripts/agent/ci-report.mjs` | Le garder hors du dépôt | La session d’intégration suivante en aura besoin |
