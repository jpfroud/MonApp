# Plan actif et passage de relais

## 30 décembre 2026 · La 1.0.9 est en ligne

**Où on en est.** La [1.0.9](https://github.com/jpfroud/canevif/releases/tag/v1.0.9) est publiée depuis le 30 décembre, 18 h 07 UTC, sur le commit `d4cbfc23` ; `main` est à `cd51c53d`. Elle vient du [lot 144](../../specs/018-experience-mural/lots/144-apres-1-0-8.md). Aucune version suivante n’est commencée, et aucun lot n’est ouvert. Le [tableau des lots](../../specs/018-experience-mural/tasks.md) dit ce qui est livré, lot par lot ; les [nouveautés](../../CHANGELOG.md), ce que chaque version change.

La branche de travail reste `codex/canevif-suite-v3`. Après la 1.0.9, elle ne porte que des textes : [faiblesses corrigées](../security/corrigees.md), et ce plan.

## Ce qui attend une personne

| Sujet | Où |
|---|---|
| Relecture de la sécurité. Seuls des agents d’IA l’ont relue | [modèle de menaces](../security/threat-model.md) |
| Décisions A-139.1 et A-139.2, prises par délégation, à revoir par le propriétaire | [decisions.md](decisions.md) |
| Failles acceptées dans les images, jusqu’au 24 mars 2027 | EXC-06 à EXC-09 dans [controls.md](../security/controls.md) |
| Relecture de l’anglais par une personne dont c’est la langue | [lot 69](../../specs/018-experience-mural/lots/69-langues.md) |

**Jamais essayé :** vrai OpenShift, vrai téléphone, vrai Safari, lecteur d’écran, vrai fournisseur d’identité, vrai modèle d’IA ; cette version sur un vrai Docker Desktop ; un fichier « PowerPoint modifiable » dans PowerPoint, ouvert seulement dans LibreOffice.

## Ce qui reste connu

- Les défauts et limites sont dans le [guide d’installation](../operations/installation.md#défauts-connus), et les restes du dernier lot dans sa [fiche](../../specs/018-experience-mural/lots/144-apres-1-0-8.md#reste).
- Dans une carte mentale, annuler un long texte puis pousser la sélection au même instant peut laisser des nœuds écartés. Sans perte ; pas corrigé. Trouvé par `scripts/agent/hasard.mjs`, graine 21033, 30 objets, plusieurs navigateurs à la fois.
- `pod-trials` a dépassé une fois sa limite d’attente, 10,9 s pour 10, dans la suite entière ; vert trois fois seul. À suivre.

## Reprendre

1. `scripts/agent/prepare.sh`, puis la [consigne commune](../engineering/cloud-sessions.md).
2. Lire les remarques du propriétaire. Chacune devient un défaut reproduit, ou une ligne dans la fiche du lot touché.
3. Une faiblesse encore ouverte dans la version en ligne ne s’écrit pas dans ce dépôt, qui est public : formule neutre, puis texte clair après la mise en ligne du correctif.

**Interdit sans son accord :** fusionner, publier, déployer, toucher à des données réelles, changer le schéma, activer une option éteinte, dépenser, accepter un risque à sa place.

Les plans précédents sont dans l’historique Git de ce fichier.
