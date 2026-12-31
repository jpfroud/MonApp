# Plan actif et passage de relais

## 31 décembre 2026 · La 1.0.10 est fusionnée, la 1.0.11 se prépare

**Où on en est.** La 1.0.10 ([lot 145](../../specs/018-experience-mural/lots/145-version-1-0-10.md)) est dans `main`, `0ffda09d`, gelée sur `fef085cb`. Elle n’est **pas encore en ligne** : la publication attend l’accord sur SQLite, plus bas. En ligne : la [1.0.9](https://github.com/jpfroud/canevif/releases/tag/v1.0.9).

**La 1.0.11**, sur `codex/canevif-suite-v3`, réunit les lots [146](../../specs/018-experience-mural/lots/146-bibliotheque-de-modeles.md), [147](../../specs/018-experience-mural/lots/147-venir-de-mural-seul.md) et [148](../../specs/018-experience-mural/lots/148-lettres-et-essais.md). Son gel et ses contrôles sont dans la fiche du lot 148.

## Ce qui attend une personne

| Sujet | Où |
|---|---|
| Relecture de la sécurité. Seuls des agents d’IA l’ont relue | [modèle de menaces](../security/threat-model.md) |
| Décisions A-139.1 et A-139.2, prises par délégation, à revoir par le propriétaire | [decisions.md](decisions.md) |
| Failles acceptées dans les images, jusqu’au 24 mars 2027 | EXC-06 à EXC-10 dans [controls.md](../security/controls.md) |
| **CVE-2026-159452 dans la bibliothèque SQLite de Node.js**, image de Canevif : accord à donner ou refuser. Aucune version stable de Node ne la corrige le 31 décembre | [EXC-10](../security/controls.md#exceptions), qui ne la couvre pas |
| Décisions A-145.1 à A-148.1, prises en autonomie | [decisions.md](decisions.md) |
| Reprise de Mural : un seul vrai export essayé, sans image, flèche ni objet tourné. En essayer d’autres | [lot 147](../../specs/018-experience-mural/lots/147-venir-de-mural-seul.md) |
| Relecture de l’anglais par une personne dont c’est la langue | [lot 69](../../specs/018-experience-mural/lots/69-langues.md) |

**Jamais essayé :** vrai OpenShift, vrai téléphone, vrai Safari, lecteur d’écran, vrai fournisseur d’identité, vrai modèle d’IA ; cette version sur un vrai Docker Desktop ; un fichier « PowerPoint modifiable » dans PowerPoint, ouvert seulement dans LibreOffice.

## Ce qui reste connu

- Les défauts et limites sont dans le [guide d’installation](../operations/installation.md#défauts-connus), et les restes du dernier lot dans sa [fiche](../../specs/018-experience-mural/lots/148-lettres-et-essais.md#reste).
- Dans une carte mentale, annuler un long texte puis pousser la sélection au même instant peut laisser des nœuds écartés. Sans perte ; pas corrigé. Trouvé par `scripts/agent/hasard.mjs`, graine 21033, 30 objets, plusieurs navigateurs à la fois.
- `pod-trials` a dépassé une fois sa limite d’attente, 10,9 s pour 10, dans la suite entière ; vert trois fois seul. À suivre.

## Reprendre

1. `scripts/agent/prepare.sh`, puis la [consigne commune](../engineering/cloud-sessions.md).
2. Lire les remarques du propriétaire. Chacune devient un défaut reproduit, ou une ligne dans la fiche du lot touché.
3. Une faiblesse encore ouverte dans la version en ligne ne s’écrit pas dans ce dépôt, qui est public : formule neutre, puis texte clair après la mise en ligne du correctif.

**Interdit sans son accord :** fusionner, publier, déployer, toucher à des données réelles, changer le schéma, activer une option éteinte, dépenser, accepter un risque à sa place.

Les plans précédents sont dans l’historique Git de ce fichier.
