# Enchaîner les post-it sans compte

Un participant admis par un lien de contribution peut continuer une série sans repasser par la palette. Le comportement part du [geste décrit par Mural](https://learning.mural.co/lessons/add-create-and-customize-sticky-notes) et du contrat de saisie du membre.

## Acceptation

- VS1. L’éditeur riche d’un post-it modifiable propose **Suivant**. La touche **Tab** dans une note non vide produit le même résultat, où que soit le curseur, sauf dans une liste : elle y change le niveau, ou ne fait rien quand c’est impossible. Une répétition de touche ne doit pas créer un doublon. Le texte libre, les listes, la composition, la navigation dans une note vide et Maj+Tab gardent leur fonctionnement.
- VS2. Après confirmation du premier texte, le prochain post-it libre est aligné à droite en laissant 24 unités et en évitant les objets visibles déjà placés. La nouvelle note vide reçoit le focus, y compris au-delà du bord visible. Elle reprend largeur, hauteur, couleur de fond et forme ronde si autorisée. Ne transférer ni texte, ni lien, ni métadonnées, ni parent.
- VS3. L’échec d’enregistrement de la source laisse son brouillon récupérable et ne déclenche aucune création. Vérifier la connexion, la sélection, la génération de la source et le droit de modifier juste avant la création. Une lecture seule ou une grille verrouillée ne doit pas produire une nouvelle note.
- VS4. Une note suivante utilise le même circuit que le double-clic visiteur. Une contribution locale immédiatement saisie peut être suivie d’une autre, sans dépendance au compte d’un membre. L’historique garde des opérations indépendantes.

## Plan et contrôle

L’éditeur partagé gère Tab, la composition, le bouton, la validation de la source et le cadrage. Extraire la recherche de place existante du membre, garder les règles de grille et d’appartenance distinctes. Dans le client visiteur, relire la projection publique courante après validation et soumettre uniquement les champs de la commande de création existante. Aucune modification du serveur, des capacités, de la persistance ou du déploiement. Vérifier en HTTPS avec des données synthétiques, puis rejouer les parcours membres et visiteurs adjacents.

Les [scénarios visiteur](../../tests/browser/visitor-sticky-tab.spec.mjs) et les [scénarios membre](../../tests/browser/canvas-sticky-tab.spec.mjs) passent sur Chromium, Firefox et WebKit. En cas de changement de connexion ou de sélection pendant l’attente, la création automatique est abandonnée. Le texte confirmé et le mécanisme de reprise de la contribution restent disponibles.
