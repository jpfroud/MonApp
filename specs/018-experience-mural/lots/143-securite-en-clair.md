# Lot 143 · T166 — Sécurité en clair et petits défauts (1.0.8)

**But.** Dire ce que les versions publiées laissaient faire, une fois le correctif en ligne ; corriger ce qui restait de petit. Aucun changement de schéma, aucune option allumée. Voisin : lot 142, la page.

## Textes

- [Faiblesses corrigées, en clair](../../../docs/security/corrigees.md) : seulement ce que la 1.0.6 et la 1.0.7 ferment. Chaque phrase a été vérifiée par un agent neuf dans le code des trois versions publiées ; il a corrigé plusieurs affirmations reçues : les invitations d’une personne retirée se fermaient déjà, les exports de zones choisies cachaient déjà les étapes, et le contenu masqué arrive toujours aux pages des membres.
- TM-059, 063, 097 et 099 remis à jour ; fiches 122 et 131, nouveautés de la 1.0.6 et de la 1.0.7.

## Corrections

| Point | Essai rouge sans le correctif |
|---|---|
| Champ resté ouvert pendant une manche anonyme manquée (TM-067) : contrôles renforcés | `late-private-writing`, trois moteurs |
| Compte désactivé dans un espace à connexion obligatoire : l’association refusée dit de demander la réactivation. Ce motif, comme celui de l’autorisation à demander, ne s’affichait pas du tout | `oidc`, `identity-refusals`, trois moteurs |
| Autre compte entré pendant l’administration : l’accueil s’ouvre toujours sur « Accueil » | `administration`, page occupée, trois moteurs |
| Description demandée juste après un déplacement : l’annonce du déplacement la remplaçait | `spoken-board`, trois moteurs |
| Modèles : contrôle renforcé. Suspendu, un modèle garde sa place ; l’administration de l’espace peut le retirer, sans nom, sans auteur et sans contenu. Avant, elle ne pouvait pas | `board-templates`, `templates` |
| Textes en attente dans les fenêtres : une même règle pour tous les champs | `late-window-writing`, `open-drafts`, trois moteurs |
| Étiquette de liaison tapée quand le réseau tombe : elle se perdait | `late-window-writing` |

**Relecture.** Deux agents neufs, code et sécurité. Leurs constats sur ces corrections sont repris avec leurs essais ; une seconde relecture a suivi.

**Demande muette à un seul pod** : rien à corriger. Vue une fois, 73 s, quand la 1.0.5 s’arrêtait, cause fermée par la 1.0.6. Aucune des bascules suivantes entre la 1.0.6 et la 1.0.7, une quinzaine, n’a dépassé 11,5 s. Le guide le dit maintenant ainsi.
