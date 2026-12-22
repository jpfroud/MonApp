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
| `3ed298e8` | 1 262 · 3 | 1 231 · 10 | 1 221 · 20 |
| `42681b1f` | 1 263 · 4 | 812 · 10, partie 2 annulée | 1 223 · 20 |

## Causes établies

- **Échecs visibles seulement en CI** : le conteneur possède la police Inter, que l’application demande en premier, et sa configuration (`/etc/fonts/conf.d/12-unhinted-grayscale.conf`) n’ajuste pas les lettres à la grille. La CI affiche DejaVu Sans, ajustée. Avec `scripts/agent/fonts.conf`, le conteneur s’en rapproche : sur `3ed298e8`, `zone-title-edit:7` échoue sous Chromium avec le même écart de 2 px, et 9 des 10 échecs de Firefox se reproduisent. Le dixième, `canvas-context-menu:790`, est intermittent en CI aussi.
- **Parties annulées par une installation lente** : `azure.archive.ubuntu.com`, premier miroir des runners, descend parfois à une centaine de ko/s, alors que les autres téléchargements y restent rapides. Sur `42681b1f`, la partie Firefox 2 a mis 761 s à installer ses paquets, au lieu de 17 à 60, et ses parcours ont été coupés à la trentième minute. Sur les 27 parties de `3ed298e8`, `42681b1f` et `f6971f29`, quatre ont mis plus de trois minutes à s’installer, dont une plus de trente ; les deux journaux déjà lisibles donnent la même cause. Ni l’application ni un parcours n’est en cause. WebKit demande 221 Mo, soit 40 minutes à ce débit : le téléchargement est maintenant borné (voir les décisions).
- **`eraser:16`, Chromium, intermittent** : le test lisait la première vue annoncée, celle du canevas encore vide, déjà à 100 %. La gomme visait 56 px trop bas. Cause et correction transmises au lot 02 (`openAtStartView`).
- **`touch-editor-qualification:299`, WebKit, vu une fois** : la barre d’outils recompte ses boutons après le redimensionnement, et le test lit leur position une seule fois. Cause d’après le code, pas reproduite ; transmise au lot 04.

- **`zone-title-edit:10` et `:44`, Firefox et WebKit, nouveaux sur `7b23d29d`** : le contrôle de police attendait des guillemets que seul Chromium ajoute. Correction essayée sous les trois moteurs et transmise au lot 04.
- **`table-independent-duplicate:299`, Firefox, vu une fois** : la trace montre que le test compte les messages envoyés 8 ms après le relâchement, avant que Firefox ne les signale. Correction essayée et transmise au lot 04. 133 autres lignes des parcours comptent ainsi ; seules celles qui échouent sont à reprendre.

`f6971f29` ne change que la documentation : sa passe rejoue le code de `42681b1f`. `eraser:16`, `facilitator-lock-batches:507` et `sticky-tag-manager:7` y passent sous Chromium : ils sont donc intermittents.

**Pour le lot « latence »** (commande refusée ou ignorée tant que la réponse précédente n’est pas traitée) :

- `facilitator-lock-batches:507` : la page refuse le niveau de verrou suivant, et le dit. Depuis `7b23d29d`, le parcours attend que « Annuler » soit disponible ; l’application, elle, n’a pas changé.
- `frame-appearance:151` : l’annulation ne rend pas la couleur de l’autre membre. Vu en CI seulement ; `7b23d29d` retient les réglages demandés trop tôt dans la barre d’objet. À confirmer sur plusieurs passes.

## Décisions prises en autonomie

| Sujet | Choix | Autres options | Raison, retour en arrière |
|---|---|---|---|
| Trois moteurs en local | `BROWSERS` dans `browser-suite.sh`, Chromium seul par défaut | Toujours les trois ; un script à part | Un essai rapide reste rapide, et la même commande sert avant de pousser |
| Emplacement des moteurs | `~/.cache/ms-playwright`, installés au premier appel par le Playwright du projet | `/opt/pw-browsers` ; étape de `prepare.sh` | Playwright nettoie son dossier et pourrait retirer le Chromium préinstallé ; les conteneurs déjà préparés en profitent aussi |
| Rendu du texte | Celui de la CI pour tous les parcours joués ici | Garder celui du conteneur | Les écarts de rendu de la CI apparaissent ici aussi. Le Chromium du conteneur reste d’une révision voisine (1243 au lieu de 1254). Pour revenir : retirer `FONTCONFIG_FILE` de `scripts/agent/playwright.config.mjs` |
| Premier port | 7000 au lieu de 4400 | Choisir le port selon le nombre de parcours | La suite entière sous trois moteurs prend 1 100 ports et passait sur 5060, refusé par les navigateurs |
| File de la CI | `concurrency` par PR, ajoutée au dégel ; chaque passe de `main` ou lancée à la main garde son propre groupe | Un groupe par branche ; annuler la passe en cours | Sur `main`, aucun commit ne doit perdre sa passe, et les préversions candidates (`codex/canevif-essai-…`) n’attendent personne. Pour revenir : retirer le bloc `concurrency` de `product.yml` |
| Durée d’une passe | 6 parties par navigateur au lieu de 3 : environ 23 minutes au lieu de 45, d’après les durées de `80a543b7` | Garder 3 parties ; allonger les délais des jobs | Une seule passe à la fois : sa durée est l’attente de chacun. Une partie Firefox prenait 22 des 30 minutes permises, et une installation lente l’a fait annuler. `ci-workflow.test.mjs` refuse une partie oubliée. Pour revenir : `shard` et `MONAPP_BROWSER_SHARD` dans `product.yml` |
| Miroir Ubuntu lent | Télécharger les paquets en deux minutes au plus, puis passer au miroir suivant | Cache des paquets ; image Docker de Playwright ; délais plus longs | Aucune dépendance nouvelle, et le rendu du texte ne change pas. Éprouvé ici contre un miroir bridé à 90 ko/s : listes lentes, paquets lents, miroir rapide. Pas encore observé en CI. Pour revenir : retirer l’étape « Bibliothèques du navigateur » de `product.yml` |
| Relevé de CI | Script versionné, `scripts/agent/ci-report.mjs` | Le garder hors du dépôt | La session d’intégration suivante en aura besoin |

**À valider par le propriétaire à la recette** : les trois changements de la CI, file par PR, six parties et miroir de secours. Aucun contrôle n’est retiré et `CI Success` garde ses exigences. La file et le miroir de secours ne se prouvent qu’en CI, avec deux pushs pendant une passe et un miroir lent.
