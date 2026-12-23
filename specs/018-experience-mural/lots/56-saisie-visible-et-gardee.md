# Lot 56 · Saisie d’un visiteur visible, saisie gardée au rechargement

**But.** Fermer les deux premiers écarts de la [comparaison d’usage](../../../docs/project/usage-compare.md). Tâche T71. Suite des lots 42 et 55.

1. **Visiteur.** Un visiteur qui peut écrire est vu en train d’écrire, comme un membre. Mêmes gardes que ses modifications : contribution ouverte, mode privé, zone masquée, verrou. Limites de débit propres aux visiteurs. Un visiteur en lecture seule n’émet rien.
2. **Rechargement.** Recharger, fermer l’onglet par erreur ou perdre la page pendant une saisie ne perd plus le texte. Au retour, la saisie est retrouvée sur le même objet. Si l’objet a changé ou disparu entre-temps, le texte est proposé à la copie, sans écraser celui des autres.
   - Rien n’est gardé pendant un mode privé, ni pour un autre compte sur le même poste ; effacé à la validation, à l’abandon et à la déconnexion ; durée courte.

**Hors du lot.** Schéma SQLite, travail hors connexion.

**Essais.** Deux personnes et un visiteur, trois moteurs ; mode privé ; droit retiré pendant la saisie ; changement de compte ; débit de 120 personnes estimé. Relecture de sécurité obligatoire.

**Résultat, point 1 (23 décembre 2026).**
- Un visiteur qui peut écrire est vu en train d’écrire par les membres et les autres visiteurs : texte, contour, nom et animal. Les cellules aussi.
- Rien ne part en lecture seule, pendant un mode privé, sous une étape masquée, sur un objet verrouillé, ni là où il ne pourrait pas enregistrer. Lien retiré ou page fermée : le texte s’efface aussitôt.

**Dans le code.** `showTyping` et `publishTypingRules` (`server/visitor-presence.mjs`) reçoivent la frappe, au débit de `paceVisitorTyping` ; `receiveVisitorTyping` (`server/live.mjs`) la confie à la même mémoire que celle des membres ; `writesText` (`server/visitor-board-edits.mjs`) dit si ce visiteur pourrait enregistrer. Page : `src/visitor/use-visitor-presence.ts`. Aucun changement de schéma.

**Décisions prises en autonomie, point 1.**
- La frappe d’un visiteur passe par les gardes des membres, avec en plus celles de ses modifications. Écarté : une seconde voie, qui aurait pu diverger.
- Une page de visiteur restée sur la version précédente n’envoie rien et continue de lire.
- Qui masque son curseur ne montre pas sa frappe, comme un membre.

**Mesure, point 1.** Serveur et clients dans le même processus : 50 visiteurs écrivent dans des cellules d’un tableau de 61 836 caractères, 100 pages reçoivent, plus un membre. Une page de la bibliothèque répond en 5,4 ms (p95), 18 ms au pire ; 26 % d’un cœur, 5,9 Mo/s, aucune déconnexion. À 120 personnes dont 60 visiteurs qui écrivent, plafond du tableau, l’estimation est d’environ 8,5 Mo/s et 40 % d’un cœur. C’est une estimation, sans réseau simulé ni relais.

**Limites, point 1.**
- Au-delà d’environ 1 000 octets, le texte d’un visiteur ne se voit qu’à l’enregistrement : sa liaison refuse les messages plus longs.
- Deux visiteurs seuls, sans membre présent, ne se voient pas écrire.
- Un refus de fond, comme un lien ajouté au texte, s’applique au plus tard un quart de seconde après. Mode privé, étape masquée, verrou et suppression s’appliquent dès l’envoi suivant.
