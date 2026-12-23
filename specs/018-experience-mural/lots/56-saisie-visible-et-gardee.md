# Lot 56 · Saisie d’un visiteur visible, saisie gardée au rechargement

**But.** Fermer les deux premiers écarts de la [comparaison d’usage](../../../docs/project/usage-compare.md). Tâche T71. Suite des lots 42 et 55.

1. **Visiteur.** Un visiteur qui peut écrire est vu en train d’écrire, comme un membre. Mêmes gardes que ses modifications : contribution ouverte, mode privé, zone masquée, verrou. Limites de débit propres aux visiteurs. Un visiteur en lecture seule n’émet rien.
2. **Rechargement.** Recharger, fermer l’onglet par erreur ou perdre la page pendant une saisie ne perd plus le texte. Au retour, la saisie est retrouvée sur le même objet. Si l’objet a changé ou disparu entre-temps, le texte est proposé à la copie, sans écraser celui des autres.
   - Rien n’est gardé pendant un mode privé, ni pour un autre compte sur le même poste ; effacé à la validation, à l’abandon et à la déconnexion ; durée courte.

**Hors du lot.** Schéma SQLite, travail hors connexion.

**Essais.** Deux personnes et un visiteur, trois moteurs ; mode privé ; droit retiré pendant la saisie ; changement de compte ; débit de 120 personnes estimé. Relecture de sécurité obligatoire.
