# Repères du plan de présentation

Un membre habilité à organiser la séquence peut ajouter un post-it local autonome depuis son menu contextuel. Les repères suivent leur ordre d’ajout. Le membre qui lit le plan peut cadrer une note sans la modifier. Le retrait d’un repère conserve la note.

`GET /api/boards/:boardId/presentation-outline` renvoie `{ outline: { version, steps } }`. Une étape contient uniquement `{ id, generation }`. Le serveur ignore les étapes dont la cible n’est plus un post-it autonome visible de la même incarnation. Le client lit le libellé et la géométrie dans la scène déjà autorisée.

`PATCH /api/boards/:boardId/presentation-outline` accepte `{ action, objectId, observedRevision, expectedVersion, draftScope }`. L’action vaut `add` ou `remove`. La réponse reprend la forme du GET. La transaction compare la version du plan et la révision observée, puis vérifie la génération et l’éligibilité de la note. Une action répétée sur le même état conserve la version. Le tableau peut contenir jusqu’à 10 000 repères.

Les deux requêtes vérifient la session, le compte actif, les droits sur le tableau et l’éventuel accès SSO. Seuls les comptes qui peuvent modifier l’ordre des cadres peuvent modifier les repères. Si la classification réserve la réplication au propriétaire, les autres membres consultent le plan en lecture seule. La réflexion privée et les groupes d’atelier suspendent le plan. Les copies liées, les objets masqués et les notes intégrées à des groupes ou à des cadres sont exclus de ce parcours.

Avant le cadrage, le client relit le plan et compare l’incarnation du repère à celle qu’il affiche. Il réutilise la navigation locale du canevas et le cadrage courant. Les repères sont stockés indépendamment de la séquence des cadres, des exports PDF et PowerPoint et de la diffusion commune.

Le plan s’ouvre en liste. La vue **Tuiles** présente des miniatures avec le fond, les proportions, le contour, l’extrait du texte et le croquis des post-it déjà visibles dans la scène. Activer une tuile au clic ou au clavier déclenche la même vérification de cadrage qu’en liste. Le changement de vue est local. [Vues du plan dans Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline#navigate-the-outline)

## Acceptation

- Un éditeur ajoute un post-it, puis un lecteur voit le repère à la réouverture et cadre la note sans écriture sur le tableau.
- Retirer le repère conserve le post-it. Supprimer la note retire le repère visible. Une recréation avec le même identifiant exige un nouvel ajout.
- Un accès retiré, un compte différent, une session d’atelier, une copie liée ou une écriture périmée sont refusés avant toute mutation.
- Les cadres présentés et les sorties qui utilisent leur séquence conservent leur ordre. Une copie indépendante du tableau ouvre son propre plan.

[Ajout d’objets au plan dans Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline)
