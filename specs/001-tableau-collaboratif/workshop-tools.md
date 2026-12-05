# Outils proposés pendant l’atelier

Le propriétaire règle les outils du tableau dans **Atelier**. Il peut préparer les choix sans les appliquer, activer les restrictions pour une session, puis les lever en conservant les choix pour la prochaine session. Mural documente ce choix d’outils par l’animateur, avec l’exemple d’une session où les post-it restent proposés et les images sont retirées. [Barre d’outils personnalisée](https://support.mural.co/s/article/custom-toolbar) · [Introduction à l’animation](https://support.mural.co/s/article/introduction-to-facilitation)

## Acceptation

- Deux choix indépendants régissent l’ajout ou le remplacement d’images et la création de tracés au crayon ou au surligneur. Les éditeurs voient la barre, la palette et les raccourcis se mettre à jour. Un tracé encore en cours lors de l’activation est abandonné. Les images collées ou dupliquées et le rejeu de création d’un tracé passent par la même restriction de création.
- Le propriétaire conserve les outils déjà autorisés par son rôle. Les lecteurs et commentateurs ne gagnent aucun droit. Les visiteurs n’ont déjà ni l’ajout ou remplacement d’images, ni la création de tracés dans leur contrat de contribution. Les gestes de sélection, de déplacement et de suppression restent soumis à leurs droits habituels, y compris pour les objets existants. La gomme peut encore retirer un tracé existant.
- Une activation ou un retrait est transactionnel, versionné et visible sans recharger. Les opérations confirmées avant la modification restent. Le serveur compatible mémorise le refus par identifiant de commande. Pour demander l’action après le retrait, le membre refait le geste.
- Les choix, l’activation et le dernier numéro de version persistent au redémarrage. Avec un client ancien, les commandes visibles peuvent rester affichées mais le serveur refuse les écritures concernées. Après retour de serveur, le SQLite additionnel garde le refus pour les créations de tracés et les écritures d’image, avec une erreur générique de l’ancien serveur. La libération du réglage peut se faire depuis un serveur compatible. Une forme ordinaire reste une forme, y compris lorsqu’un ancien client la produit à l’aide du dessin assisté.
- Le réglage fait partie du tableau courant. Les archives de tableau, les copies dans un autre tableau et l’atelier privé ont leur propre cycle de vie. Activer ou arrêter une minuterie ne change pas la restriction.

## Raccord

Mémoriser le choix et la version par tableau, vérifier le propriétaire, le compte et le mandat d’édition avant la modification. Les écritures de scène consultent la restriction courante dans leur transaction, y compris dans un lot. Un déclencheur du journal SQLite protège le même périmètre sur un binaire historique. Un signal WebSocket négocié synchronise la barre des membres sans modifier les projections invitées.
