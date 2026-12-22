# Lot 22 · Lien avec niveaux d’accès

**But.** Un lien envoyé ouvre le tableau aux bonnes personnes, sans les inviter une par une. Lignes « 22 » du [relevé](../../../docs/project/ecarts-mural.md). Après le lot 14 ; avant le lot 26, qui touche la même fenêtre.

**Zone de l’interface.** Fenêtre « Partager ». **Ce qui se voit le plus** : la personne qui ouvre le lien reçoit une demande d’accès au lieu du tableau.

**Référence publique.** [Partager un lien](https://support.mural.co/s/article/share-a-link-to-your-mural) : un accès général (restreint, membres de l’espace, de l’entreprise, toute personne ayant un compte), en lecture ou en modification, gardé jusqu’au prochain changement ; les visiteurs à part. [Notes de 2025](https://www.mural.co/blog/product-release-notes-2025) : réglage visible dès l’ouverture de la fenêtre. [Classification](https://support.mural.co/s/article/Add-a-classification-label-to-your-mural) : avertissement si l’accès est trop large.

1. **Accès général** en tête de Partager : « Restreint », d’office ; « Membres de » suivi du nom de l’espace ; « Toute personne ayant un compte ». À côté, le rôle : voir, commenter ou modifier. Réglé par le propriétaire seul.
2. **Copier le lien** : un seul bouton, avec une phrase qui dit qui entrera. Changer le réglage ne change pas le lien.
3. **Ouvrir le lien.** Personne connectée et couverte : elle entre aussitôt et figure parmi les membres avec ce rôle ; un rôle plus fort reste. Sans compte : elle en crée un, puis entre. Non couverte : la demande d’accès d’aujourd’hui.
4. **Tableau d’un espace de travail** : « Toute personne ayant un compte » paraît éteint, avec la raison, car seuls ses membres y entrent (`canJoinBoard`). Tableau personnel : pas de choix « Membres ».
5. **Revenir à « Restreint »** ferme l’entrée ; les personnes déjà entrées restent, listées, chacune avec « Retirer ». La fenêtre le dit.
6. **Avertir** quand l’accès dépasse « Restreint » sur un tableau dont l’étiquette réserve la copie (`restrictReplication`), seule restriction qu’une étiquette porte.
7. **Lien visiteur** : section à part, inchangée, toujours désactivée par défaut.

**Données, sans table nouvelle.** Une ligne réservée de `board_invites`, au plus une par tableau, jeton `general:members:` ou `general:accounts:` suivi du tableau, échéance maximale. Essayé le 22 décembre 2026 sur une base jetable : la version actuelle et `856a63a` démarrent, un autre compte est refusé (404), le jeton réservé aussi (400, seuls 64 chiffres hexadécimaux passent), un vrai jeton marche encore, la ligne reste. Archiver, déplacer ou céder un tableau l’efface (`expireBoardInvites`) : retour à « Restreint », à garder et à annoncer.

**Dans le code.** `ShareDialog` (`src/App.tsx`, 18 308), `src/AccessRequests.tsx`, `case 'invite'` (`server/index.mjs`, 1 789). Modèle d’entrée : `redeemInvite` (`server/store.mjs`, 7 267), avec `canJoinBoard`, `requireOrganizationSso`, rôle plus fort gardé et journal. `inviteCount` (3 329) et `activeBoardInvites` (3 334, lu au déplacement) doivent ignorer cette ligne. Drapeau dans `snapshot`. Décision du serveur à chaque ouverture, dans une transaction ; même réponse pour un tableau absent et un accès refusé ; compte suspendu et nombre d’essais contrôlés.

**Décisions prises en autonomie.**
- « Restreint » par défaut, tableaux existants compris. Écarté : ouvrir d’office aux membres de l’espace. Rien ne s’ouvre sans un geste.
- La personne devient membre en ouvrant le lien. Écarté : un accès recalculé à chaque visite. L’accueil, les mentions et les notifications emploient déjà la liste des membres.
- Aucune personne extérieure dans un espace de travail. Écarté : l’ajouter comme invitée, à la façon de Mural. Ce serait un rôle nouveau : au propriétaire, à noter pour la recette.

**Vérifier.** En HTTPS, chaque niveau et chaque rôle avec : propriétaire, éditeur, commentateur, lecteur, membre, ancien membre, personne extérieure, compte suspendu, SSO exigé, visiteur, personne sans compte ; un refus testé côté serveur par cas. Rôle baissé pendant qu’on travaille, deux arrivées ensemble, tableau archivé, déplacé, cédé, dupliqué. Retour à la version précédente : le lien redevient restreint. 390 px, clavier. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer`, obligatoire.

**Résultat.** À remplir par la sous-session.
