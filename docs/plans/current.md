# Plan actif et passage de relais

## 26 décembre 2026 · Développement terminé, recette à faire

**Où on en est.** L’[expérience Mural](../../specs/018-experience-mural/spec.md) est développée. Le [tableau des lots](../../specs/018-experience-mural/tasks.md) dit ce qui est livré, lot par lot. Derniers livrés : 77 à 82, dans la onzième préversion, puis [83](../../specs/018-experience-mural/lots/83-passage-sans-perte.md), sur la branche. Tout est sur `codex/canevif-suite-v3`, PR nº 5, ouverte et non fusionnée. Rien n’est en production.

**Consigne du propriétaire, 23 décembre au soir :** « Là je vais plus faire de recette, à toi de tester et continuer ». Rendus depuis : les lots [60](../../specs/018-experience-mural/lots/60-recette-tableau.md) à [63](../../specs/018-experience-mural/lots/63-tenue-en-charge.md) ont joué la recette à sa place et corrigé, puis le [lot 44](../../specs/018-experience-mural/lots/44-plusieurs-pods.md) et les lots 64 à 83. Les options éteintes, les limites et les risques listés dans la [recette](../quality/recette-proprietaire.md) attendent toujours sa décision : aucun n’est accepté à sa place.

## Ce qui reste

| Sujet | État | Où |
|---|---|---|
| Onzième préversion, `d26589d4` | Contrôlée le 25 décembre, passe `51856371375` verte, proposée par le bouton ; le propriétaire la publie. Ses retours passent en premier. Elle contient les lots 77 à 82 | [lot 04](../../specs/018-experience-mural/lots/04-preversion.md), [guide](../operations/guide-preversion.md) |
| Passage à la onzième qui échoue, Kubernetes seulement | Dans la onzième, ce qui s’écrit pendant que la nouvelle version sert un instant, puis tombe, reste dans les nouveaux volumes sans que le script le dise. Corrigé sur la branche ; **à décider : publier la onzième ainsi, ou une nouvelle préversion avec la correction** | [lot 83](../../specs/018-experience-mural/lots/83-passage-sans-perte.md) |
| IA compatible OpenAI | Livrée dans `c0af0de1`. Aucun modèle d’entreprise essayé ; risque TM-080 à accepter par le propriétaire | [lot 68](../../specs/018-experience-mural/lots/68-ia.md) |
| Anglais | Livré dans `c2e490e9`. Jamais relu par une personne anglophone | [lot 69](../../specs/018-experience-mural/lots/69-langues.md) |
| Correctif Debian de CVE-2026-146838 | Acceptée par écrit pour les préversions de recette, jusqu’au 21 janvier 2027 | EXC-02 dans [controls.md](../security/controls.md) |
| PostgreSQL et plusieurs pods | Étapes A à D finies, D1 à D8 comprises. Éprouvé à 120 personnes sur un Kubernetes jetable ; reste la recette sur l’OpenShift du propriétaire | [lot 44](../../specs/018-experience-mural/lots/44-plusieurs-pods.md), [épreuves](../../specs/018-experience-mural/lots/44-d8-epreuves.md) |
| Intégrations | Non prioritaires, dit le propriétaire | [feature-parity.md](../project/feature-parity.md) |
| Charge à 120 éditeurs | Une heure sans perte sur une machine d’essai ; à refaire sur l’OpenShift du propriétaire | [lot 63](../../specs/018-experience-mural/lots/63-tenue-en-charge.md) |

**Jamais essayé :** vrai OpenShift, téléphone, Safari, lecteur d’écran, vrai Mural, vrai fournisseur d’identité. Liste complète dans la recette.

## Reprendre

1. `scripts/agent/prepare.sh`, puis la [consigne commune](../engineering/cloud-sessions.md).
2. Lire les remarques du propriétaire. Chacune devient un défaut reproduit, ou une ligne dans la fiche du lot touché.
3. Relever la CI du dernier commit de la PR nº 5 avant toute livraison.

**Interdit sans son accord :** fusionner, déployer, toucher à des données réelles, activer une option éteinte (réactions V2, `sqlite-v3`, administration à plusieurs, administration générale), dépenser, accepter un risque à sa place.

Les plans précédents sont dans l’historique Git de ce fichier. Les décisions sont dans [decisions.md](../project/decisions.md).
