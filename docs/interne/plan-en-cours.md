# Plan actif et passage de relais

## 1 January 2027 · 1.0.12 is ready to publish

**State.** 1.0.12 is frozen on `224fe07a`. Full CI of this commit is green, its image is built by GitHub and checked, `publiee` names it. Batches [149](../../specs/018-experience-mural/lots/149-english-programs.md) and [150](../../specs/018-experience-mural/lots/150-english-documentation.md): English wherever only one language is possible. Merging and pressing the button are not done here.

**Two freezes were dropped.** `35c25466` did not wait for batch 150. `97880d44` was red: six test files wrote their data without giving a language, and now received English.

**Not replayed**: load with 120 people, random gestures, pages and servers of two versions, a real Docker Desktop with this version, a security review by a person, English read by a native speaker.

## 31 décembre 2026 · La 1.0.11 est en ligne

**Où on en est.** La [1.0.11](https://github.com/jpfroud/canevif/releases/tag/v1.0.11) est publiée depuis le 31 décembre, 22 h 30 UTC, sur le commit `38c98cec` ; `main` est à `e2bb8a6d`. Elle réunit les lots [146](../../specs/018-experience-mural/lots/146-bibliotheque-de-modeles.md), [147](../../specs/018-experience-mural/lots/147-venir-de-mural-seul.md) et [148](../../specs/018-experience-mural/lots/148-lettres-et-essais.md). La [1.0.10](https://github.com/jpfroud/canevif/releases/tag/v1.0.10) l’a précédée le même jour ([lot 145](../../specs/018-experience-mural/lots/145-version-1-0-10.md)). Aucune version suivante n’est commencée, et aucun lot n’est ouvert.

La branche de travail reste `codex/canevif-suite-v3`. Après la 1.0.11, elle ne porte que ce plan et un essai corrigé, `typed-on-removed`.

## Ce qui attend une personne

| Sujet | Où |
|---|---|
| Relecture de la sécurité. Seuls des agents d’IA l’ont relue | [modèle de menaces](../security/threat-model.md) |
| Décisions A-139.1 et A-139.2, prises par délégation, à revoir par le propriétaire | [decisions.md](decisions.md) |
| Failles acceptées dans les images, jusqu’au 24 mars 2027 | EXC-06 à EXC-11 dans [controls.md](../security/controls.md) |
| Prendre la première version stable de Node 24 avec SQLite 3.55.0 ou plus | [EXC-11](../security/controls.md#exceptions) |
| Décisions A-145.1 à A-148.1, prises en autonomie | [decisions.md](decisions.md) |
| Reprise de Mural : un seul vrai export essayé, sans image, flèche ni objet tourné. En essayer d’autres | [lot 147](../../specs/018-experience-mural/lots/147-venir-de-mural-seul.md) |
| Relecture de l’anglais par une personne dont c’est la langue | [lot 69](../../specs/018-experience-mural/lots/69-langues.md) |

**Jamais essayé :** vrai OpenShift, vrai téléphone, vrai Safari, lecteur d’écran, vrai fournisseur d’identité, vrai modèle d’IA ; cette version sur un vrai Docker Desktop ; un fichier « PowerPoint modifiable » dans PowerPoint, ouvert seulement dans LibreOffice.

## Ce qui reste connu

- Les défauts et limites sont dans le [guide d’installation](../operations/installation.md#known-defects), et les restes du dernier lot dans sa [fiche](../../specs/018-experience-mural/lots/148-lettres-et-essais.md#reste).
- Dans une carte mentale, annuler un long texte puis pousser la sélection au même instant peut laisser des nœuds écartés. Sans perte ; pas corrigé. Trouvé par `scripts/agent/hasard.mjs`, graine 21033, 30 objets, plusieurs navigateurs à la fois.
- **`visitor-presence:211`**, Firefox, une fois en CI : après une coupure, un visiteur reste guidé alors que l’animateur libère les vues. Cause non établie, code identique à la 1.0.9.
- **`stalled-server:126`**, WebKit : l’essai garde le serveur figé trop longtemps sur une machine lente. Borner la durée, pas seulement le rythme.
- **`private-workshop:790`**, WebKit, figé une fois : cause non établie. L’essai nomme maintenant l’étape où il s’arrête.
- **WebKit en CI** : une partie a dépassé les 60 minutes permises ; parts refaites le 1er janvier 2027, 36 minutes d’essais au plus. Les relever de nouveau quand des essais s’ajoutent.
- **Kubernetes à un pod** : 71 et 47 secondes sans réponse vers une version suivante inventée, contre 40 au gel de la 1.0.10. À remesurer.
- **`pod-trials`** : essai corrigé dans la 1.0.11 pour une commande perdue avec sa liaison. Sa limite de 10 secondes a aussi été dépassée une fois, machine chargée.

## Reprendre

1. `scripts/agent/prepare.sh`, puis la [consigne commune](../engineering/cloud-sessions.md).
2. Lire les remarques du propriétaire. Chacune devient un défaut reproduit, ou une ligne dans la fiche du lot touché.
3. Une faiblesse encore ouverte dans la version en ligne ne s’écrit pas dans ce dépôt, qui est public : formule neutre, puis texte clair après la mise en ligne du correctif.

**Interdit sans son accord :** fusionner, publier, déployer, toucher à des données réelles, changer le schéma, activer une option éteinte, dépenser, accepter un risque à sa place.

Les plans précédents sont dans l’historique Git de ce fichier.
