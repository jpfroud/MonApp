# Lot 138 · T161 — Préparer la 1.0.6

**But.** Relire ensemble les lots réunis pour la 1.0.6, corriger, éprouver, puis geler avec la rigueur de la [1.0.5](132-version-1-0-5.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** En cours. Sur la branche : lots 122, 125, 133, 135 et 136.

**Règle d’arrêt.** Bloque un défaut nouveau par rapport à la 1.0.5, ou une perte par un geste ordinaire. Le reste va dans les limites connues.

## Relecture de l’ensemble

### Premier passage : lots 122, 125, 135 et 136, et leurs rencontres

Trois agents neufs en lecture seule, page et serveur, sécurité, puis lot 135 ; un quatrième sur les corrections.

| Corrigé | Déjà en 1.0.5 | Essai rouge sans le correctif |
|---|---|---|
| **Bloquant.** À plusieurs pods, l’étoile « favori » échouait sur tout tableau que ce pod ne tient pas | Non | `pod-relay` |
| Chaque export prenait le verrou d’écriture commun, même sans rien à inscrire au journal : le service pouvait attendre avec lui. Il lit d’abord ; s’il a écrit, les droits se relisent avant l’envoi | Non | `long-gestures` ; la relecture des droits est sans essai |
| Un visiteur supprime un texte puis annule : le fond et l’étape revenaient sans que les pages ouvertes l’apprennent | Non | `visitor-covers` |
| Un commentaire renvoyé seul après cinq secondes pouvait paraître sous un autre compte, connecté entre-temps dans un autre onglet | Non | `comment-account`, côté serveur |
| Lien visiteur protégé : le compte des essais se revoit juste avant chaque calcul | Non | `passphrase-tries` |
| Export JSON : la fenêtre ne disait plus qu’il contient les étapes masquées | Non | `hidden-step-exports` |

Laissé, sans perte :

- Ctrl+V puis Ctrl+X avant que l’objet collé soit choisi : l’objet part, mais le presse-papiers garde l’ancien. Ctrl+Z le rend. Lu, non reproduit.
- Mise à jour pod par pod : après une connexion d’entreprise finie sur un pod en 1.0.6, une page servie par la 1.0.5 ouvre l’accueil au lieu du tableau demandé.
- Une lecture lente dont le second essai est refusé s’arrête à 17 secondes.
- La 1.0.5 ne connaît pas la ligne « fichier téléchargé » du journal : pendant la mise à jour ou après un retour, dans un journal plein, elle la range avec les modifications et en efface d’autant. Elle ignore aussi `CANEVIF_AI_SPACES`.
- Modifier, déplacer ou résoudre un commentaire ne nomme pas le compte affiché. Déjà en 1.0.5.

## Rouges de CI, causes établies

| Rouge | Cause |
|---|---|
| `pod-relay`, 1012 au lieu de 1008 | L’essai. Une personne retirée du tableau : le pod qui porte sa page l’apprend aussi par la base et peut la couper (1012) avant que l’adieu du pod du tableau (1008) ne lui parvienne. Rejoué à coup sûr en retardant cet adieu de 40 ms. Relais inchangé depuis la 1.0.5. Dans les deux cas, plus rien n’arrive à la page et chaque pod refuse son retour ; l’essai vérifie maintenant ces deux points, qu’il ne regardait pas |

## Bancs à graines neuves

| Banc, lots 122, 125 et 136 (`724aca30`) | Graines | Résultat |
|---|---|---|
| Annuler sans cesse, avec pannes, deux pods | 16001 à 16003 | Sans défaut |
| Croquis | 16021 et 16022 | Sans défaut |
| Gestes au hasard, 0 et 30 objets | 16031 à 16033 | 16031 rouge, par moments ; la vraie 1.0.5 aussi. Coller un texte puis agir aussitôt : son annulation ou son rétablissement peut être refusé |

## Page d’une version, serveur de l’autre

- Vraie 1.0.5 (`1fe58579`) et tête (`724aca30`), lots 122, 125 et 136 : cinq parcours sur cinq, dans les deux sens. À rejouer sur l’ensemble.

## Décisions prises en autonomie

Aucune pour l’instant.

## Reste

- Une relecture humaine de la sécurité reste à faire.
