# Rapport de bootstrap et de reprise — Canevif

Socle AI Production Starter 0.2.1 avec Codex. Le bootstrap a été effectué en profil Production. Le profil Entreprise a été adopté le 2026-11-29. Le commit source `3ec0a93a75e05482ac4a1721c2381d37b755d699` correspondait à `main` sur GitHub lors de la récupération. [ADR-0001](../adr/0001-profil-entreprise.md) · [Kit checks](https://github.com/jpfroud/ai-production-starter/actions/runs/46180179836)

| Contrôle | Version / preuve | État |
|---|---|---|
| Agent et prérequis | Codex CLI 0.171.0-alpha.13.2, Python 3.12.14 (fourni par Codex), Node.js 24.22.3, Git portable 2.56.1 et Bash 5.3.15, Bun 1.4.5, uv 0.13.10 | Diagnostic réussi avec les outils portables sous Windows |
| GStack et routage FR | v1.104.2.0, commit `778934c098f5d5c5e33931ed9c9ecee1807f9fe7`. Le registre confirme une installation Codex de périmètre projet et 77 liens de sections valides. Le catalogue local de Codex expose `office-hours`, `review` et `qa`. | Installation validée. Les trois prompts français de cadrage, bug et revue sont restés sous le seuil de routage lors du test à sec. Choisir le skill manuellement |
| Navigateur GStack | `gstack-browser-ensure --check --quiet` a démarré le navigateur et validé une page synthétique avec Node et Chromium 158.0.8127.18 | Réussi |
| Hooks natifs de Codex | Intégration GStack expérimentale. Les hooks GStack fournis utilisent Bash, alors que Codex natif sous Windows lance les hooks via `cmd.exe`. | Routage consultatif sous Windows. La décision D-006 consigne la directive de réalisation en autonomie après présentation de cette limite. [Décisions](../project/decisions.md) |
| Spec Kit et constitution | v1.4.5, commit `6ba8beefff8d6408cadd62038e92d459093e33a8`. Intégration Codex et scripts PowerShell, événements désactivés. `specify integration status` valide les fichiers gérés. Codex découvre les neuf skills. | Constitution Entreprise 2.0.0 rédigée avec le workflow installé. Ratification à confirmer |
| Permissions et confidentialité | Télémétrie GStack, apprentissages interprojets, revues via une CLI externe et vérification automatique de version désactivés | Valeurs locales vérifiées |
| Validation locale du starter | Structure valide, 6 tests du lanceur, 12 tests du projet et test autonome du hook Claude réussis sous Windows. Contrôles du projet répétés après intégration de Spec Kit, avec une copie des fichiers destinés au dépôt pour les tests Python. | Réussi |
| CI produit et règles distantes | La recette locale et le workflow Canevif ont été ajoutés après le bootstrap. Le workflow inclut le contrôle `CI Success`. | Exécution hébergée et protections distantes à vérifier. [Recette produit](product-recipe.md) |

Les exécutables portables Bun, uv, Specify et Git Bash sont installés sous `%LOCALAPPDATA%\Programs\MonAppBootstrap`. L’installation ajoute Bun, uv et Specify au PATH utilisateur et déclare Git Bash via `GSTACK_GIT_BASH`. Les processus déjà lancés peuvent nécessiter un redémarrage pour hériter de ces valeurs.

L’initialisation de Spec Kit a été répétée sur une copie des 52 fichiers existants. Leurs empreintes étaient identiques avant et après. Seuls les nouveaux fichiers Spec Kit ont été importés. Le test autonome du hook Claude couvre son format de sortie et la confidentialité du prompt.

GStack a retiré `investigate` dans cette version. Le diagnostic et la reproduction des bugs restent décrits dans `AGENTS.md` et le flux d’ingénierie. Le registre reconnaît aussi une copie de rendu interne non enregistrée. Le checkout et les fichiers générés par GStack sont locaux et exclus de Git. Consulter la documentation de mise à jour avant de relancer `setup` dans ce checkout.

[GStack v1.104.2.0](https://github.com/garrytan/gstack/releases/tag/v1.104.2.0) · [Limite des hooks sous Windows](https://github.com/garrytan/gstack/blob/v1.104.2.0/docs/skill-routing-and-contracts.md#codex) · [Spec Kit v1.4.5](https://github.com/github/spec-kit/releases/tag/v1.4.5)

## Changement d’agent du 22 décembre 2026

L’agent actif passe de Codex à Claude Code 2.1.354, dans un conteneur Linux avec Node.js 24. Le profil Entreprise et les règles communes ne changent pas.

| Contrôle | Preuve | État |
|---|---|---|
| GStack v1.104.2.0 en mode équipe | Installation globale, contrôle `.claude/hooks/check-gstack.cjs` exécuté avant chaque skill | Réussi |
| Garde GStack contre les commandes destructrices | L’environnement hébergé fixe `GSTACK_DESTRUCTIVE_GUARD=off` | Non active ; les permissions de Claude Code restent appliquées |
| Spec Kit 1.4.5 | Intégration `claude` ajoutée à côté de `codex`, scripts Bash, neuf skills `speckit-*` | Réussi |
| Contrôles du socle | `tests/starter` 12 sur 12, `scripts/preflight.py` | Réussi |
| Référence produit avant modification | `cb1fb38` : `pnpm check`, `pnpm build`, 1 843 tests produit réussis, 58 ignorés, aucun échec | Réussi |

## Recette au cours de la reprise

Le gel `f2cecfe7` a passé 590 tests Node et neuf variantes sur Chromium, Firefox et WebKit. La recette locale du paquet `e4111a2a` a vérifié TLS 1.3, la sauvegarde et le retour à `251f1257`. Le paquet récent a repris 341 objets après l’interruption d’une préparation ayant déjà persisté 256 objets. [Recette produit](product-recipe.md) · [Paquet local](../../.local/preuve-livraison-abandon-import/e4111a2a-package.json) · [Reprise après coupure](../../.local/recette-import-paquets-sauvegarde-reprise-f2cecfe7.log)

La reprise technique suit T009 pour la charge de rendu et l’installation partagée, et T169 pour la qualification des imports volumineux. Les commandes locales et les limites de leur preuve sont recensées dans le plan et la recette. [Tâches](../../specs/001-tableau-collaboratif/tasks.md) · [Plan](../plans/current.md) · [Démarrage](../../README.md)
