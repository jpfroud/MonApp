# Plan actif et passage de relais

## 23 décembre 2026 · Développement terminé, recette à faire

**Où on en est.** L’[expérience Mural](../../specs/018-experience-mural/spec.md) est développée. Le [tableau des lots](../../specs/018-experience-mural/tasks.md) dit ce qui est livré, lot par lot. Derniers livrés : [56](../../specs/018-experience-mural/lots/56-saisie-visible-et-gardee.md), saisie d’un visiteur en direct et saisie gardée au rechargement ; [57](../../specs/018-experience-mural/lots/57-carte-mentale-et-cellules.md), carte mentale, cellules et barre de vote ; [58](../../specs/018-experience-mural/lots/58-administration-generale.md), administration générale, éteinte. Tout est sur `codex/canevif-suite-v3`, PR nº 5, ouverte et non fusionnée. Rien n’est en production.

**Consigne du propriétaire, 23 décembre au soir :** « Là je vais plus faire de recette, à toi de tester et continuer ». Les lots [60](../../specs/018-experience-mural/lots/60-recette-tableau.md) à [63](../../specs/018-experience-mural/lots/63-tenue-en-charge.md) jouent la recette à sa place et corrigent ; le [lot 44](../../specs/018-experience-mural/lots/44-plusieurs-pods.md) suit. Les options éteintes, les limites et les risques listés dans la [recette](../quality/recette-proprietaire.md) attendent toujours sa décision : aucun n’est accepté à sa place.

## Ce qui reste

| Sujet | État | Où |
|---|---|---|
| Quatrième préversion et guide OpenShift | En cours, session à part | [lot 04](../../specs/018-experience-mural/lots/04-preversion.md), [guide](../operations/guide-preversion.md) |
| Connecteurs façonnés à la main | En cours, préversion suivante | lot 59 |
| Correctif Debian de CVE-2026-146838 | Acceptée par écrit pour les préversions de recette, jusqu’au 21 janvier 2027 | EXC-02 dans [controls.md](../security/controls.md) |
| PostgreSQL et plusieurs pods | Après la recette | [lot 44](../../specs/018-experience-mural/lots/44-plusieurs-pods.md) |
| Intégrations | Non prioritaires, dit le propriétaire | [feature-parity.md](../project/feature-parity.md) |
| Qualification longue, charge à 120 éditeurs | Après la recette | [release-checklist.md](../quality/release-checklist.md) |

**Jamais essayé :** vrai OpenShift, téléphone, Safari, lecteur d’écran, vrai Mural, vrai fournisseur d’identité. Liste complète dans la recette.

## Reprendre

1. `scripts/agent/prepare.sh`, puis la [consigne commune](../engineering/cloud-sessions.md).
2. Lire les remarques du propriétaire. Chacune devient un défaut reproduit, ou une ligne dans la fiche du lot touché.
3. Relever la CI du dernier commit de la PR nº 5 avant toute livraison.

**Interdit sans son accord :** fusionner, déployer, toucher à des données réelles, activer une option éteinte (réactions V2, visiteurs V13, `sqlite-v3`, administration à plusieurs, administration générale), dépenser, accepter un risque à sa place.

Les plans précédents sont dans l’historique Git de ce fichier. Les décisions sont dans [decisions.md](../project/decisions.md).
