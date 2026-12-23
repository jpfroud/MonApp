Préversion pour essayer la nouvelle interface, proche de celle de Mural. **Elle n’est pas prête pour la production.** À essayer avec Chrome, Edge ou Firefox, sur un projet OpenShift de recette.

**[Guide : installer, essayer dans l’ordre, revenir en arrière](https://github.com/jpfroud/MonApp/releases/download/recette-canevif-e45dd7c/GUIDE-ESSAI-BASCULE.md)**

## À savoir avant un atelier

- **Un visiteur dont le lien dit « Peut modifier » a presque les mêmes outils qu’un membre** : il modifie et supprime tout objet non verrouillé. Avant la mise à jour, retirer les liens déjà donnés qui permettent d’écrire.
- **Le menu « Animer » est réservé au propriétaire du tableau et aux animateurs qu’il désigne** : **Personnes**, son nom, **Peut animer**.

## Changements depuis 21e63d8

- **Visiteurs** : même écran que les membres, nom et animal au choix, travail en direct.
- **Liens** collés transformés en cartes. **Accueil et salons** : déplacer, renommer, quitter, chercher.
- **Zones, grilles et tableaux de cellules** : supprimer et dupliquer dans une grille, tailles à la souris, mise en forme par cellule.
- **Déplacer** avec des repères, copier avec `Alt`. **Coller et déposer** plusieurs images, des GIF, du texte mis en forme.
- **Partage** : accès pour les membres de l’espace, invitation par nom, demandes d’accès. Aucun courriel n’est envoyé.
- **Exports** dans une seule fenêtre. **Versions** en chronologie, avec récupération d’objets choisis.
- **Réseau lent** : une commande attend son tour au lieu d’être refusée.
- **Mode privé** : le texte écrit après le lancement reste à son auteur. **À deux dans le même post-it** : les deux textes sont réunis.

## Défauts connus

- **Page rechargée pendant une saisie** : le texte en cours de frappe est perdu.
- **Pages d’un PDF posées sur le tableau** : `Ctrl+Z` ne les retire pas.

Le guide donne la liste entière, ce qu’on peut faire en attendant, et ce qui n’est pas encore comme Mural.

## OpenShift

L’archive ZIP contient l’image Linux amd64 et les fichiers de déploiement. Depuis `21e63d8` ou `856a63a`, aucune migration n’est demandée : conserver le volume, le nœud, l’adresse, les cookies et le SSO. **Terminer les votes et le mode privé avant la mise à jour, et avant un retour.** Au retour, couper aussi les liens visiteurs : l’ancienne version leur montre le contenu des étapes masquées. Le guide dit comment. Aucune option désactivée n’est activée.

## Vérifications

- Parcours automatiques dans le navigateur, 2 053 par moteur. Chromium : 2 017 réussis, 33 échecs, 3 non joués. Firefox : 1 988, 32 et 33. WebKit, le moteur de Safari : 1 988, 33 et 32. Le contrôle d’ensemble de la [passe](https://github.com/jpfroud/MonApp/actions/runs/51266299275) est donc rouge. Presque tous ces échecs viennent d’essais en retard sur le produit : corrigés à part, ils passent. Un seul est un défaut de Canevif, mineur, décrit dans le guide. Tous les contrôles hors navigateur ont réussi.
- Image de ce paquet : passage depuis neuf versions plus anciennes, retour à `21e63d8` et à `856a63a`, sauvegarde, essayés avec les vraies images.
- Une alerte de sécurité haute, CVE-2026-146838, sans correctif Debian : Canevif ne peut pas l’atteindre tant qu’aucune langue système n’est ajoutée à l’image. Cette image ne s’installe qu’avec l’accord écrit du propriétaire du projet, [ligne EXC-02 du registre](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md). Aucune autre alerte haute ou critique, aucun secret.
- Pas essayé : un vrai cluster OpenShift, un vrai Safari, un vrai téléphone, 120 personnes à la fois.

Commit e45dd7c3e8224572fea8ce839939f68b66d2d37d
