# Lot 143 · T166 — Sécurité en clair et petits défauts (1.0.8)

**But.** Dire ce que les versions publiées laissaient faire, une fois le correctif en ligne ; corriger ce qui restait de petit. Aucun changement de schéma, aucune option allumée. Voisin : lot 142, la page.

## Textes

- [Faiblesses corrigées, en clair](../../../docs/security/corrigees.md) : seulement ce que la 1.0.6 et la 1.0.7 ferment. Chaque phrase a été vérifiée par un agent neuf dans le code des trois versions publiées ; il a corrigé plusieurs affirmations reçues : les invitations d’une personne retirée se fermaient déjà, les exports de zones choisies cachaient déjà les étapes, et le contenu masqué arrive toujours aux pages des membres.
- TM-059, 063, 097 et 099 remis à jour ; fiches 122 et 131, nouveautés de la 1.0.6 et de la 1.0.7.

## Corrections

| Point | Essai rouge sans le correctif |
|---|---|
| Champ resté ouvert pendant une manche anonyme manquée (TM-067) : le texte revient à son auteur. Mis en forme, il reste dans son champ avec l’explication ; l’enregistrer de nouveau est un choix | `late-private-writing`, trois sortes de texte, trois moteurs |
| Compte désactivé dans un espace à connexion obligatoire : l’association refusée dit de demander la réactivation | `oidc` |
| Autre compte entré pendant l’administration : l’accueil s’ouvrait par moments sur « Salons ». Un effet prévu par la page d’avant passait après la mise à l’écart du compte | `administration`, page occupée, trois moteurs |
| Description demandée juste après un déplacement : l’annonce du déplacement la remplaçait | `spoken-board`, trois moteurs |
| Modèles : contrôle renforcé | `board-templates` |

**Demande muette à un seul pod** : rien à corriger. Vue une fois, 73 s, quand la 1.0.5 s’arrêtait, cause fermée par la 1.0.6. Aucune des bascules suivantes entre la 1.0.6 et la 1.0.7, une quinzaine, n’a dépassé 11,5 s. Le guide le dit maintenant ainsi.

## Reste

- Page rechargée avec un champ ouvert, puis manche anonyme manquée : le texte gardé sur l’appareil se rouvre dans son champ, et c’est la personne qui l’enregistre.
