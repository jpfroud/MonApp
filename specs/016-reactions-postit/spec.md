# Réactions sur les post-it

## Parcours

Une personne ouvre les réactions d’un post-it depuis les actions de l’objet. Elle voit les émojis et leurs compteurs. Elle peut ajouter sa réaction ou retirer celle qu’elle a posée si son rôle permet de commenter. Les autres membres qui consultent les réactions du même post-it voient la mise à jour sans recharger le tableau.

La lecture est réservée aux membres actifs autorisés à voir le tableau. Les lecteurs voient les compteurs, y compris dans un tableau dont la copie est restreinte. Les propriétaires, éditeurs et commentateurs voient aussi leurs propres choix et peuvent les modifier. Les visiteurs sans compte, les projections, les exports, les copies et les relectures ne reçoivent pas cette donnée. L’atelier privé suspend l’accès aux réactions. Une réaction est signée : tout membre du tableau, lecteur compris, peut lire qui a réagi. Les noms ne partent qu’à la demande, sans identifiant ni adresse, et jamais pendant un atelier privé.

Le panneau accessible affiche les compteurs du post-it sélectionné. Depuis sa barre d’actions, le bouton **Réactions du post-it** ouvre une palette compacte d’émojis et de compteurs ancrée près du bouton avec ses choix personnels signalés. La palette n’obscurcit pas le tableau. Elle se ferme avec Échap, son bouton de fermeture, un clic extérieur ou la disparition du déclencheur et rend le focus au déclencheur ou au canevas. Le pointeur, le clavier et le toucher utilisent la même mutation. Le clic droit conserve le panneau détaillé avec les noms des émojis. Le canevas reprend les émojis et les totaux des notes visibles lorsqu’ils restent lisibles au zoom courant. Un post-it sans réaction garde son aspect habituel. [Réactions sur un post-it dans Mural](https://support.mural.co/s/article/React-to-a-sticky-note)

Un clic bref sur un émoji déjà affiché ajoute ou retire la réaction du compte courant. Au clavier, le bouton **Réactions du post-it** ouvre le panneau, où Entrée ou Espace produit la même bascule. Un glissement depuis l’émoji laisse la réaction intacte. La sélection, le déplacement de la note et le double-clic dans le canevas gardent leurs gestes habituels. Le serveur lit l’état personnel et le bascule dans la même transaction, après contrôle de l’incarnation du post-it. Si la confirmation est inconnue, le panneau permet de consulter à nouveau l’état.

Survoler un émoji peint sur le canevas ouvre une bulle avec les noms : « Vous, Ana et 3 autres personnes ». Le survol ne change aucune réaction. La bulle reste quand le pointeur passe dessus et se ferme avec Échap. Au clavier et au toucher, la palette et le panneau écrivent les noms sous les émojis. Tant que personne n’a réagi, ils annoncent que les membres verront les noms. [Survol des réactions dans Mural](https://support.mural.co/s/article/React-to-a-sticky-note)

## Acceptation

1. Deux comptes peuvent ajouter le même émoji à un post-it. Chaque compte compte au plus une fois par émoji. Répéter une requête qui fixe la même présence renvoie le même état.
2. Retirer sa réaction décrémente le compteur visible en direct et préserve celle de l’autre compte. Recharger le tableau ou redémarrer le serveur conserve l’état.
3. Le lecteur voit les mêmes totaux et reçoit un refus en écriture. Une session hors tableau ou une requête au mauvais compte est refusée. Une réaction est indépendante d’une réaction de salle.
4. Déplacer, redimensionner ou verrouiller un post-it conserve ses réactions. Supprimer le post-it met fin aux réactions de cette incarnation. Le rétablir ou créer un autre post-it avec le même identifiant ne récupère pas les réactions. Une commande adressée à l’ancienne incarnation échoue.
5. Un client ancien continue sans recevoir les nouveaux messages. Le serveur historique ignore la table additionnelle et les écritures anciennes continuent à nettoyer les réactions d’une incarnation supprimée. Les clients capables demandent explicitement le format de notification en direct.
6. La palette de la sélection affiche six choix pour le compte autorisé, avec les noms sous les émojis, un accès tactile, un libellé accessible et le même compteur que le panneau détaillé. Elle reste dans la fenêtre et se ferme lorsque la note quitte la sélection, la zone visible ou le contexte autorisé. Un lecteur qui consulte les compteurs ne dispose d'aucune commande d'écriture. Les gestes de déplacement et d’édition restent accessibles hors de la palette.
7. Un membre qui survole une réaction lit les noms sans ajouter la sienne. Un lecteur lit les mêmes noms, sans commande d’écriture. Une personne hors du tableau, un autre compte et un visiteur n’en reçoivent aucun. Pendant un atelier privé, le serveur refuse la lecture et la bulle disparaît.

## Mise en œuvre

- Deux méthodes HTTP authentifiées sur le post-it sélectionné retournent les totaux et ses propres choix ; la lecture ajoute au plus vingt noms par émoji si le client les demande et si le serveur annonce `stickyReactionNames`. Le compte est épinglé, la lecture est bornée à une note et la mutation fixe explicitement la présence et vérifie l’incarnation du post-it.
- SQLite déduplique par tableau, post-it, incarnation, compte et émoji, avec un plafond de 8 192 réactions par post-it. Une notification WebSocket négociée invalide les lectures ouvertes après confirmation de l’écriture. Elle ne contient ni compte, ni émoji, ni compteur. Le client relit seulement le post-it concerné.
- Vérifier le flux produit avec deux comptes, les refus d’accès, la persistance et la suppression. Vérifier le rendu et le chemin de retrait dans Chromium. La revue GStack porte sur l’autorité du serveur, l’incarnation et la compatibilité des sockets avant intégration.
