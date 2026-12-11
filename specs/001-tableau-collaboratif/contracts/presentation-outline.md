# Repères du plan de présentation

Un membre habilité à organiser la séquence peut ajouter un post-it local autonome depuis son menu contextuel. Le Plan ajoute les nouveaux repères à la fin. Il permet ensuite de les réordonner depuis sa vue Liste. Le membre qui lit le plan peut cadrer une note sans la modifier. Le retrait d’un repère conserve la note.

`GET /api/boards/:boardId/presentation-outline` renvoie `{ outline: { version, steps } }`. Une étape contient uniquement `{ id, generation }`. Le serveur ignore les étapes dont la cible n’est plus un post-it autonome visible de la même incarnation. Le client lit le libellé et la géométrie dans la scène déjà autorisée.

`PATCH /api/boards/:boardId/presentation-outline` accepte `{ action, objectId, observedRevision, expectedVersion, draftScope }` pour `add` ou `remove`. L’action `move` ajoute `anchorId`, un autre repère du plan, et `side`, qui vaut `before` ou `after`. La réponse reprend la forme du GET. La transaction compare la version du plan et la révision observée, puis vérifie la génération et l’éligibilité de chaque repère concerné. Le déplacement conserve l’ordre relatif des autres repères. Une demande qui laisse le repère à sa place conserve la version. Le tableau peut contenir jusqu’à 10 000 repères.

Les deux requêtes vérifient la session, le compte actif, les droits sur le tableau et l’éventuel accès SSO. Seuls les comptes qui peuvent modifier l’ordre des cadres peuvent modifier les repères. Si la classification réserve la réplication au propriétaire, les autres membres consultent le plan en lecture seule. La réflexion privée et les groupes d’atelier suspendent le plan. Les copies liées, les objets masqués et les notes intégrées à des groupes ou à des cadres sont exclus de ce parcours.

Avant le cadrage, le client relit le plan et compare l’incarnation du repère à celle qu’il affiche. Il réutilise la navigation locale du canevas et le cadrage courant. Les repères sont stockés indépendamment de la séquence des cadres, des exports PDF et PowerPoint et de la diffusion commune.

Le plan s’ouvre en liste. La vue **Tuiles** présente des miniatures avec le fond, les proportions, le contour, l’extrait du texte et le croquis des post-it déjà visibles dans la scène. Activer une tuile au clic ou au clavier déclenche la même vérification de cadrage qu’en liste. Le changement de vue est local. [Vues du plan dans Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline#navigate-the-outline)

Les éditeurs qui ont négocié `presentationOutlineOrder=1` disposent de **Monter** et **Descendre** en vue Liste. Le déplacement confirmé apparaît dans les deux vues, et le Plan annonce le résultat. Un refus de concurrence recharge l’ordre courant pour que l’éditeur puisse réévaluer son geste. L’éditeur peut inverser un déplacement avec l’autre bouton. Les déplacements modifient seulement l’ordre des repères du Plan et n’inscrivent aucune opération dans l’historique de scène. [Réorganiser les étapes dans Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline#navigate-the-outline)

## Acceptation

- Un éditeur ajoute un post-it, puis un lecteur voit le repère à la réouverture et cadre la note sans écriture sur le tableau.
- Retirer le repère conserve le post-it. Supprimer la note retire le repère visible. Une recréation avec le même identifiant exige un nouvel ajout.
- Un accès retiré, un compte différent, une session d’atelier, une copie liée ou une écriture périmée sont refusés avant toute mutation.
- Les cadres présentés et les sorties qui utilisent leur séquence conservent leur ordre. Une copie indépendante du tableau ouvre son propre plan.
- Deux sessions d’un même membre ne peuvent confirmer deux déplacements fondés sur la même version. L’ajout, le retrait ou le masquage d’un repère après lecture exige une nouvelle lecture. L’ordre confirmé subsiste après redémarrage et se reflète dans les deux vues avec les mêmes droits.

[Ajout d’objets au plan dans Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline)
