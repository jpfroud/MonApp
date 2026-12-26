# Lot 56 · Saisie d’un visiteur visible, saisie gardée au rechargement

**But.** Fermer les deux premiers écarts de la [comparaison d’usage](https://github.com/jpfroud/MonApp/blob/544bd85a2301d912e1625ef48988d746d773a5f0/docs/project/usage-compare.md). Tâche T71. Suite des lots 42 et 55.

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

**Résultat, point 2 (23 décembre 2026).**
- Recharger, fermer l’onglet ou perdre la page pendant une saisie ne perd plus le texte : au retour sur le tableau, dans les deux heures, le champ se rouvre avec ce qui était tapé.
- Objet changé, disparu ou devenu impossible à écrire, ou mode privé en cours : le texte se propose à la copie, sans rien écraser.
- Un onglet voisin ouvert sur le même tableau ne prend pas la saisie en cours.

**Dans le code.** `src/typing/kept-typing.ts` chiffre et garde le texte dans le navigateur (base `canevif-typing`), avec un verrou par page ouverte ; `use-resumed-typing.ts` le rend ; `resumeText` (`src/Canvas.tsx`) rouvre le champ. Rien ne passe par le serveur.

**Décisions prises en autonomie, point 2.**
- Durée : deux heures. La clé est celle des brouillons, rendue par le serveur au seul compte connecté.
- Un objet où l’on a écrit pendant une manche n’est plus gardé tant que son champ n’a pas été fermé hors d’elle : la règle de la frappe en direct.
- La question du navigateur avant de quitter reste.
- La saisie d’une cellule se propose à la copie, sans rouvrir la cellule : une ligne insérée entre-temps aurait déplacé sa place.

**Limites, point 2.**
- Membres seulement : un visiteur n’a pas de clé de compte. Sa page demande avant de se fermer.
- Pas sur un tableau protégé par la connexion d’une organisation.
- Une mise en forme non validée, seule, ne se garde pas. Un arrêt brutal peut perdre le dernier quart de seconde.

**Relecture.** Une relecture par `enterprise-security-reviewer` : aucun constat bloquant, deux importants et des mineurs, tous corrigés. Les corrections n’ont pas été relues à leur tour.

**Contrôles.** Types et construction réussis. Suite produit sur le code fusionné : 3 320 essais, 3 253 réussis, 0 échec, 67 sans objet ici. Point 1 : `typing-previews`, `visitor-presence`, `visitor-text` et `visitor-together`, 42 parcours réussis sous chacun des trois moteurs. Point 2 : `kept-typing`, `typing-previews`, `typing-together` et `private-workshop`, 60 réussis sous chacun. Dix-huit fichiers voisins sous Chromium : 152 réussis, 2 échecs dans `table-formula-sso`, présents aussi sur la branche sans ce lot (`881bc407`) et signalés à la session parente. Écrans regardés à 1440 et 390 px.
