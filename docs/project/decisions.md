# Questions et décisions

| ID | Sujet | Statut (ouvert/proposé/validé/rejeté) | Options / preuve | Décision / justification | Validateur / date |
|---|---|---|---|---|---|
| D-001 | Périmètre et premier incrément | Validé | Directive de réalisation en autonomie et recette complète après présentation du premier parcours | Réaliser le tableau collaboratif en premier et garder l’inventaire de parité comme cap | Directive de l’utilisateur, 2026-11-29 |
| D-002 | Stack et architecture de la version locale | Validé | ADR-0002 et vérifications de rendu et de synchronisation | React, Canvas 2D, Node.js et SQLite WAL en mono-instance. Hébergement partagé à qualifier | Réalisation en autonomie, 2026-11-29 |
| D-003 | Politique de confidentialité et accès IA | Ouvert | À valider par le responsable | — | — |
| D-004 | Stratégie de versions des outils agentiques | Ouvert | Auto-update stable ou mises à jour contrôlées | — | — |
| D-005 | Plateforme CI et promotion des versions | Ouvert | GitHub/GitLab/autre | — | — |
| D-006 | Utilisation de Codex avec GStack en mode consultatif | Validé | Directive explicite de poursuivre en autonomie après communication du mode consultatif sous Windows | Appliquer les revues GStack et conserver la preuve autonome de la recette et de la CI | Directive de l’utilisateur, 2026-11-29 |

Les décisions techniques structurantes deviennent un ADR. Ne jamais remplir le validateur au nom de l'utilisateur.

## Décisions prises en autonomie, à relire à la recette

Consigne du propriétaire, 22 décembre 2026 : prendre le choix recommandé et le tracer. Aucune ligne ci-dessous n’est validée par lui. Les choix propres à un lot sont d’abord dans sa fiche, sous le même titre.

| ID | Sujet | Choix retenu | Autres options | Raison, retour en arrière |
|---|---|---|---|---|
| A-001 | « Un vrai clone de Mural » | Mêmes fonctions, mêmes gestes, mêmes emplacements et mêmes résultats. Nom, logo, icônes, dessins et textes restent originaux | Reproduire aussi l’apparence exacte | Le propriétaire a demandé au départ une interface originale ; les visuels et la marque de Mural ne nous appartiennent pas |
| A-002 | Portée de l’autonomie | Elle couvre le développement et les préversions. Fusion de la PR, déploiement, données réelles, options désactivées par défaut et dépenses restent au propriétaire | Tout inclure | Gestes difficiles à annuler, réservés par ses consignes précédentes |
| A-003 | Tous les lots en même temps | Neuf sessions de plus ; elles poussent après le choix du commit de la préversion | Attendre la préversion pour les ouvrir | Gain de temps sans déstabiliser la préversion |
| A-004 | Administration | Développer aussi plusieurs administrateurs, la désactivation des comptes et le transfert des contenus (lot 18) | Seulement les lister | Mural les offre. Lot séparé, donc retirable |
| A-005 | Bibliothèque de contenu | La construire sans service extérieur payant ni clé, selon la fiche du lot 17 | Attendre un choix du propriétaire | Aucune dépense, aucun envoi de données à un tiers |
| A-006 | Écarts avec Mural | Audit complet dès maintenant, puis lots supplémentaires avant la clôture | Le faire au lot 12 | Les écarts visibles se corrigent avant la recette |
