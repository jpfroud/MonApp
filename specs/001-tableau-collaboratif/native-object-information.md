# Informations du texte et des formes

L’action **Informations de l’objet** complète le menu contextuel des textes et des formes natives visibles. Un membre éditeur, lecteur ou commentateur peut consulter le type, le libellé et le dernier éditeur confirmé, comme pour le post-it. Échap revient au canevas. Une modification confirmée actualise la fiche; une conversion, une suppression, un changement de session ou un atelier protégé ferme la fiche. Un objet lié, masqué, hors limites ou inéligible ne propose pas l’action. Conserver l’anonymat et afficher « Attribution indisponible » s’il n’existe pas de preuve autorisée.

La connexion négocie une capacité distincte `nativeObjectInformation=1`. Le GET membre `/api/boards/:boardId/note-last-editors/:objectId?observedRevision=…&objects=1` répond par une portée `native-object-information-v1`, le type natif, son libellé et l’attribution confirmée. L’ancien parcours post-it conserve son contrat. Les vérifications serveur reprennent la session, le compte épinglé, le SSO, les limites visibles du tableau, l’incarnation et les ateliers. La preuve utilise une lecture ciblée de l’objet par sa clé, sans renvoyer les autres auteurs. Aucune migration SQLite.

## Vérification

- Membre et lecteur, texte et forme, clavier et clic droit, actualisation après écriture distante, fermeture après conversion ou suppression.
- Refus de session, lecture hors limites et contexte atelier; preuve anonyme, restauration et ancienne version sans capacité.
