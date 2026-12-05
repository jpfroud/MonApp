# Réactions visibles sur le canevas

Le canevas membre affiche les émojis et compteurs confirmés des post-it visibles à une taille lisible. Le panneau existant garde le détail et l’ajout ou le retrait. Le même résumé est disponible au clavier pour la note sélectionnée.

Le canevas transmet une sélection bornée de 120 identifiants visibles et une révision déjà confirmée au transport WebSocket négocié. Le serveur lit les totaux de cette sélection dans une transaction qui revalide le compte, le tableau et le SSO. Il n’inscrit aucune donnée dans la scène et ne renvoie ni nom, ni identifiant d’auteur, ni choix personnel. Il retrouve le post-it actif à la révision du tableau et refuse la lecture pendant un tour privé. Après commit, un signal sans compteurs est envoyé aux abonnements qui incluent la note modifiée. Les requêtes rapprochées sont regroupées. Le navigateur efface les résultats qui appartiennent à une autre connexion, à un contexte fermé ou à une incarnation supprimée.

La recette utilise une paire de comptes, les parcours existants du panneau et le vrai rendu Canvas. Elle vérifie les mises à jour sans rechargement, l’accès lecteur, les cas négatifs du flux et la compatibilité avec le client historique.

La bascule directe est annoncée dans l’instantané négocié. Le canvas utilise les emprises réellement peintes pour identifier l’émoji et transmet la révision affichée. Le panneau clavier utilise la même mutation lorsque le serveur l’annonce. Sur une installation antérieure, le panneau conserve sa commande historique de fixation de la présence. La mutation directe ne se rejoue pas automatiquement. La réponse contient uniquement l’état de la réaction du compte courant et les totaux continuent à suivre le flux d’agrégats.
