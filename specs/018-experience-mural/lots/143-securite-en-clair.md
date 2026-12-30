# Lot 143 · T166 — Sécurité en clair et petits défauts (1.0.8)

**But.** Dire ce que les versions publiées laissaient faire, une fois le correctif en ligne ; corriger ce qui restait de petit. Aucun changement de schéma, aucune option allumée. Voisin : lot 142, la page.

## Textes

- [Faiblesses corrigées, en clair](../../../docs/security/corrigees.md) : seulement ce que la 1.0.6 et la 1.0.7 ferment. Chaque phrase a été vérifiée par un agent neuf dans le code des trois versions publiées ; il a corrigé plusieurs affirmations reçues : les invitations d’une personne retirée se fermaient déjà, les exports de zones choisies cachaient déjà les étapes, et le contenu masqué arrive toujours aux pages des membres.
- TM-059, 063, 097 et 099 remis à jour ; fiches 122 et 131, nouveautés de la 1.0.6 et de la 1.0.7.

## Corrections

| Point | Essai rouge sans le correctif |
|---|---|
| Mode privé, manche manquée (TM-067) : [détail](../../../docs/security/corrigees.md) | `late-private-writing`, `late-window-writing`, `open-drafts`, `missed-typing`, trois moteurs |
| Compte désactivé dans un espace à connexion obligatoire : l’association refusée dit de demander la réactivation. Ce motif, comme celui de l’autorisation à demander, ne s’affichait pas du tout | `oidc`, `identity-refusals`, trois moteurs |
| Autre compte entré pendant l’administration : l’accueil s’ouvre toujours sur « Accueil » | `administration`, page occupée, trois moteurs |
| Description demandée juste après un déplacement : l’annonce du déplacement la remplaçait | `spoken-board`, trois moteurs |
| Modèles : [détail](../../../docs/security/corrigees.md). Suspendu, un modèle garde sa place ; l’administration de l’espace peut le retirer sans en voir le nom ni le contenu ; le journal garde qui l’a retiré et de qui il venait. Avant, elle ne pouvait pas | `board-templates`, `templates` |
| Étiquette de liaison tapée quand le réseau tombe : elle se perdait | `late-window-writing` |

**Rencontre avec le lot 142**, relue par un agent neuf sur la tête réunie : aucun bloquant.

| Point | Essai rouge sans le correctif |
|---|---|
| « PowerPoint modifiable » : toutes les images s’ouvraient ensemble en mémoire, et « Annuler » ne les arrêtait pas. Elles se lisent l’une après l’autre | `pptx-pictures` |
| Deux objets posés au clavier en moins d’une demi-seconde : le second pouvait se poser sur le premier, enregistré mais pas encore affiché | `familiar-gestures`, WebKit |
| L’aide disait encore que poser un planificateur ouvre « Propriétés » | — |

**Bancs à graines neuves**, avec la vraie 1.0.7. Une graine rouge sur douze, 20033 : vider un post-it, changer son style, puis annuler deux fois ne rendait pas le texte. Défaut ancien, présent en 1.0.7 (5 rouges sur 6). Annuler un style écrit sa valeur ordinaire, que le serveur prenait pour un changement. Corrigé : 18 passages verts sur 18 (`sticky-clear`, `sticky-clear-look`). Au premier passage de cette graine, un autre écart, la hauteur d’un texte après annulation, n’est pas revenu en 30 passages ; cause non établie.

**Relecture.** Deux agents neufs, code et sécurité. Leurs constats sur ces corrections sont repris avec leurs essais ; une seconde relecture a suivi.

**Demande muette à un seul pod** : rien à corriger. Vue une fois, 73 s, quand la 1.0.5 s’arrêtait, cause fermée par la 1.0.6. Aucune des bascules suivantes entre la 1.0.6 et la 1.0.7, une quinzaine, n’a dépassé 11,5 s. Le guide le dit maintenant ainsi.

## Gel de la 1.0.8 sur `fd791c9b`

- **Passe `52706483774`** : 42 contrôles verts, Chromium 3 893, Firefox 3 850, WebKit 3 854. WebKit 4 sur 8 arrêté par la limite d’une heure, sans rouge, puis relancé une fois : machine plus lente de 23 %, de façon égale sur 476 essais. À la relance, 49 minutes.
- **Un rouge avant elle**, `canvas-context-menu:1072`, trois moteurs, `1eebf3d0` : l’essai attendait l’ancienne place d’un second trait, que le lot 142 écarte davantage. Place mise à jour.
- **Suite serveur** : 4 579 essais, cinq écarts attendus. `pod-relay` et `pod-trials` rouges une fois ensemble : même port pris par les deux, avec la 1.0.7 aussi ; verts seuls, chacun au moins deux fois.
- **Essais réels sur le ZIP de ce commit** : installation neuve ; Docker depuis la 1.0.7, 1.0.6, 1.0.5 et 1.0.0, et par la ligne à coller ; script Linux ; HTTPS ; un et plusieurs pods depuis la 1.0.7 ; 229 tables identiques ; PowerShell tué à chacune des 21 commandes. Tout réussit.
- **Image de la CI**, passe `52718751254` : même contenu que celle d’ici, sauf quatre fichiers de suivi. Contrôle de l’image et mise à jour Docker depuis la 1.0.7 rejoués avec elle.
- **Failles, 30 décembre** : EXC-06 pour Canevif ; 19 pour PostgreSQL, sous EXC-07 à EXC-09 ; aucune pour Node ni pour les dépendances.

## Pour la version suivante

- Une neuvième partie pour WebKit : la quatrième dure 49 minutes sur 60.
- Une image PostgreSQL plus récente existe, `9eb97b135de0` : à étudier avec les accords EXC-07 à EXC-09.
- Un port à chacun pour `pod-relay` et `pod-trials`.
