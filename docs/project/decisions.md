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
| A-007 | Commandes d’animation | Mode privé, rassembler, laser et modification du plan réservés aux animateurs, contrôlés par le serveur. Présenter reste ouvert à tous (lot 14) | Les laisser à tous les éditeurs, comme avant | Règle de l’aide de Mural. Une règle par commande, donc modifiable séparément |
| A-008 | Publication d’une préversion | Publier dès que Chromium et les jobs hors navigateur sont verts. Échecs Firefox et Safari, et défauts connus, écrits dans le guide | Attendre les trois moteurs verts | Le propriétaire attend une version à essayer. Les trois moteurs restent exigés à la clôture |
| A-009 | Durée de la CI | Parcours en six parties par moteur, une seule passe à la fois par PR | Garder trois parties | Résultat plus tôt ; mêmes scénarios, aucun retiré |
| A-010 | Commentaires | Posables partout sur le tableau, et plus seulement sur un objet (lots 08 et 14) | Seulement sur un objet | Comme dans Mural |
| A-011 | Icônes et images | Icônes libres livrées avec l’application (lot 21). Pas de recherche d’images sur Internet | Brancher un service d’images | Il faudrait un service extérieur, une clé et l’envoi des recherches à un tiers : au propriétaire de choisir |
| A-012 | Adresse collée | Affichée en carte, sans aller chercher le titre ni l’image de la page (lot 23) | Lire la page distante | Aucune sortie réseau par défaut depuis le serveur |
| A-013 | Texte des autres pendant la frappe | Lot à part (42), sauf la perte de texte à deux, corrigée en premier | L’ajouter au lot 20 | Touche à l’historique, au mode privé et à la charge avec 120 personnes |
| A-014 | Ordre des lots restants | D’abord ce qui fait perdre ou montrer du contenu, ensuite ce qui se voit le plus | L’ordre des numéros | Le quota est la vraie limite |
| A-015 | Lien pour « toute personne ayant un compte » | Développé, mais livré éteint (lot 22) | L’ouvrir d’emblée | L’inscription est libre : quiconque reçoit le lien pourrait créer un compte et entrer. Au propriétaire de l’allumer |
| A-016 | Taille visée pour une organisation en SSO | 5 000 comptes au total, 200 membres au plus par espace (précision du propriétaire, 23 décembre), 500 connectés, 120 éditeurs sur un tableau, 20 000 tableaux (lot 43) ; une seule instance, limite mesurée | Passer tout de suite à plusieurs instances et PostgreSQL | Le propriétaire annonce des centaines à des milliers de personnes. Mesurer avant de changer l’architecture ; chiffres à confirmer par lui |
| A-017 | Plusieurs pods, dimensionnés à chaud (demande du propriétaire, 23 décembre ; repère : 45 000 personnes) | PostgreSQL dans un pod dédié des descripteurs OpenShift, réalisé en dernier : décision du propriétaire, 23 décembre (lot 44). Placé après sa recette par la session parente | Le faire avant la recette | 113 fichiers du serveur contiennent du SQL propre à SQLite : les fonctions passent d’abord. L’ADR 0005 reste à valider |
| A-018 | Venir de Mural (demande du propriétaire, 23 décembre) | Par l’API de Mural, avec l’accès de l’organisation, dans un outil à part (lot 45) | Lire la base de Mural | Service hébergé : aucune copie de base n’est proposée publiquement. Aucun appel à Mural pendant le développement (article 2.5 de ses conditions) |
