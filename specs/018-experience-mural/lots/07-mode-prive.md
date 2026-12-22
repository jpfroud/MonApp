# Lot 07 · Mode privé sur le canevas

**But.** [Référence, section 9, Mode privé](../reference-mural.md#9-animation). Tâche T16. Après le lot 06.

**Choix technique** ([plan](../plan.md), choix 6) : garder la manche privée de `server/private-workshop.mjs`. Chacun écrit sa note sur son propre canevas ; les autres ne reçoivent qu’un contour, jamais le texte. Le style tient dans le champ `text` par une enveloppe compacte introduite par un caractère de contrôle que l’utilisateur ne peut pas saisir ; texte simple quand le style est celui par défaut. Aucun changement de schéma.

**Repères.** 200 notes par manche, 20 par auteur, 1 000 caractères. La révélation publie des post-it 188 × 160 : les aligner sur le carré 160 (`server/private-workshop.mjs`, `server/frame-stages.mjs`, `server/board-note-grants.mjs`).

**À vérifier d’abord.** Aucun navigateur ne doit recevoir le texte d’un autre avant la révélation : test sur les messages réseau, pas sur l’écran.

**Résultat.** À remplir par la sous-session.
