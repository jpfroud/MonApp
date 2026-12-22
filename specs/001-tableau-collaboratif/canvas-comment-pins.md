# Commenter et retrouver les fils sur le canevas

Les membres posent un commentaire sur un objet ou à un endroit libre du tableau, repèrent chaque fil ouvert et y répondent sur place. Le parcours reprend les repères documentés dans Mural. [Commentaires sur le canevas](https://www.mural.co/blog/product-release-notes) · [Commenter](https://support.mural.co/s/article/comment-and-tag-collaborators)

## Acceptation

- PC1. Chaque fil ouvert a sa pastille, avec les initiales de la première personne dont le texte reste et, dès une réponse, le nombre de messages. Un fil dont la racine a été supprimée garde sa pastille s’il contient encore des réponses visibles. Un fil résolu quitte le canevas et attend dans l’onglet **Résolus** du volet. Publications, résolutions, réouvertures et déplacements se voient en direct.
- PC2. La pastille garde sa taille à tous les zooms. Sur un objet, elle se tient à son bord et le suit au panoramique, au zoom et après un déplacement local ou distant ; plusieurs fils s’y empilent. À un point libre, sa pointe désigne ce point. Elle reste à l’écart des commandes visibles et des autres pastilles. Les objets masqués, repliés ou hors du champ libèrent l’emplacement.
- PC3. Cliquer, toucher ou utiliser Entrée ou Espace ouvre le fil sur une carte à côté de sa pastille, ou en bas de l’écran d’un téléphone : messages, réponse, coche pour résoudre, ⋮ pour modifier, supprimer, déplacer, copier le lien ou suivre. Échap, **Fermer** ou un clic ailleurs ferme la carte, garde le texte commencé en brouillon et rend le focus à la pastille visible ou au canevas. Une résolution distante pendant la lecture laisse la carte ouverte.
- PC4. Les quatre rôles membres lisent les fils. Un commentateur écrit, modifie, supprime, résout et déplace les siens. Un éditeur résout et déplace tous les fils. Le serveur vérifie chaque droit. Les visites, aperçus de version, présentations, sous-groupes, votes, tours privés et modes sans commandes gardent leurs vues dédiées, sans pastille.
- PC5. L’icône **Commentaire**, la touche C sans objet sélectionné, le clic droit et la tuile du panneau **Texte** posent un commentaire. L’outil marque l’objet visé, un clic ouvre la bulle de saisie, et la sélection revient. Entrée envoie, Maj+Entrée va à la ligne. C tenu avec un tracé relie toujours deux objets ; dans un post-it, une forme ou un texte sélectionné, la lettre s’écrit.
- PC6. Au survol ou au clavier, la pastille montre un aperçu : auteur, date, début du texte et nombre de réponses, soit ce que la carte montre déjà. Il reste ouvert sous le pointeur, laisse la molette au tableau, se ferme avec Échap et ne s’ouvre pas au toucher.
- PC7. **Fil précédent** et **Fil suivant**, sur la carte et dans le volet, suivent l’ordre du volet. La vue rejoint une pastille hors de l’écran et le clavier reste sur la flèche.
- PC8. Glisser une pastille déplace tout le fil vers un objet ou un point libre. ⋮ propose le même geste au clavier et au téléphone.
- PC9. Supprimer un objet laisse ses fils à leur place, réponses et fils résolus compris : la pastille ne bouge pas, et la carte, le volet et les textes commencés restent ouverts chez chacun. Annuler rattache les fils à l’objet, sauf ceux qu’une personne a déplacés entre-temps. Un nouveau commentaire en cours d’écriture se pose là où était sa pastille.

## Mise en œuvre

Former les pastilles depuis les fils déjà reçus dans la session membre, avec le même regroupement que le volet. Positionner les boutons, l’aperçu et la carte dans un calque du canevas au rythme du dessin et retirer les cibles hors champ de l’ordre de tabulation. Un point libre s’écrit dans la colonne `object_id` existante et sort du serveur en `position`. [Décisions et résultat](../018-experience-mural/lots/08-personnes-commentaires-recherche.md)

## Vérification

Sur Chromium, Firefox et WebKit : [pastilles](../../tests/browser/canvas-comment-pins.spec.mjs), [fils, déplacement, droits, mode privé et téléphone](../../tests/browser/canvas-comment-threads.spec.mjs), [mode commentaire et touche C](../../tests/browser/comment-mode.spec.mjs), [aperçu et fils voisins](../../tests/browser/comment-preview.spec.mjs), [objet supprimé pendant une réponse](../../tests/browser/comment-deleted-object.spec.mjs), [présentation commune, zone en grille et déplacement pendant une réponse](../../tests/browser/comment-situations.spec.mjs). Côté serveur : [places et compatibilité](../../tests/product/comment-places.test.mjs), [fils d’un objet supprimé](../../tests/product/comment-object-threads.test.mjs).
