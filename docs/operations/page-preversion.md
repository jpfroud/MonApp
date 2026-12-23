Préversion pour essayer la nouvelle interface, proche de celle de Mural. **Elle n’est pas prête pour la production.** À essayer avec Chrome, Edge ou Firefox, sur un projet OpenShift de recette.

**[Guide : installer, essayer dans l’ordre, revenir en arrière](https://github.com/jpfroud/MonApp/releases/download/recette-canevif-63cd282/GUIDE-ESSAI-BASCULE.md)**

## Pourquoi mettre à jour

Les préversions `e45dd7c`, `21e63d8` et `856a63a` ont des **défauts de sécurité corrigés ici** : une personne connectée peut y ralentir le serveur pour tous, une image piégée peut ralentir les pages, et une image peut se montrer à tous pendant un mode privé. Mettre à jour dès que possible. En attendant, **pas de mode privé sensible, et pas de lien visiteur qui permet d’écrire**. Détail dans le guide.

## À savoir avant un atelier

- **Le texte de chacun se voit pendant qu’il l’écrit**, avec son nom, sauf en mode privé.
- **Le mode privé** couvre aussi textes, formes et dessins. Chaque personne valide une fenêtre d’explication avant de commencer.
- **Tout éditeur peut déverrouiller un objet**, sauf si le verrou est réservé aux animateurs.
- **Un document déposé est lisible par tous les membres du tableau.** Canevif ne cherche pas les virus.
- **Un visiteur dont le lien dit « Peut modifier » a presque les mêmes outils qu’un membre.** Si vous venez de `21e63d8` ou de `856a63a`, retirer avant la mise à jour les liens déjà donnés qui permettent d’écrire.

## Changements depuis e45dd7c

- **Partager** : une fenêtre plus courte, et un seul lien à copier.
- **Liaisons et formes** : bouts variés, courbe à tirer, cylindre, nuage et bulles.
- **Lire de loin** : les textes restent visibles quand on dézoome, puis deviennent des traits. Au-delà de quelques milliers d’objets, le tableau est un peu moins fluide.
- **Encre lisible** : le texte passe en blanc sur un papier foncé, aussi sur les objets déjà créés.
- **À plusieurs** : réactions en direct, vote annoncé à chacun, vues retenues par l’animateur.
- **Documents** en tuiles, avec la première page des PDF.
- **Dessin** en un seul objet, gomme précise. **Tourner** toute forme, image ou groupe.
- **Cartes mentales** au clavier et à la souris. **Planificateur** en colonnes. Lignes figées ou masquées dans un tableau.
- **Administration** : choisir qui reçoit les tableaux d’un membre retiré. Annuaire jusqu’à 2 000 groupes.
- **Venir de Mural** : outil d’import, **jamais essayé contre le vrai Mural**. Dessins à main levée et grilles non repris. Lire d’abord les conditions de Mural.

## Défauts connus

- **Page rechargée pendant une saisie** : le navigateur demande de confirmer ; si l’on confirme, le texte en cours de frappe est perdu.
- **Mode privé** : ce qu’on écrit dans une grille liée ou dans les sous-titres d’une vidéo, et une zone préparée que l’on révèle, restent visibles des autres. Ne pas s’en servir pendant la manche, et ne traiter aucun sujet sensible en mode privé. Correction prévue dans la préversion suivante.

Le guide donne la liste entière, ce qu’on peut faire en attendant, et ce qui n’est pas encore comme Mural.

## OpenShift

L’archive ZIP contient l’image Linux amd64 et les fichiers de déploiement. Depuis `e45dd7c`, `21e63d8` ou `856a63a`, aucune migration n’est demandée : conserver le volume, le nœud, l’adresse, les cookies et le SSO. **Terminer les votes et le mode privé avant la mise à jour, et avant un retour.** Pour revenir à `21e63d8` ou à `856a63a`, couper aussi les liens visiteurs : ces versions leur montrent le contenu des étapes masquées. Le guide dit comment. Aucune option désactivée n’est activée.

## Vérifications

- Parcours automatiques dans le navigateur, 2 245 par moteur. Chromium : 2 238 réussis, 4 échecs, 3 non joués. Firefox : 2 205, 6 et 34. WebKit, le moteur de Safari : 2 208, 4 et 33. La [passe](https://github.com/jpfroud/MonApp/actions/runs/51311650504) est donc rouge. Les échecs viennent de neuf parcours, tous rejoués : aucun ne montre de défaut dans les pages actives par défaut. Le guide donne le détail.
- La détection de secrets est rouge aussi, pour une fausse alerte connue : une suite de caractères inventée pour un essai. Aucune exception n’a été ajoutée. Les autres contrôles hors navigateur ont réussi.
- Image de ce paquet : passage depuis dix versions plus anciennes, retour à `e45dd7c`, à `21e63d8` et à `856a63a`, sauvegarde, essayés avec les vraies images.
- Une alerte de sécurité haute, CVE-2026-146838, sans correctif Debian : Canevif ne peut pas l’atteindre tant qu’aucune langue système n’est ajoutée à l’image. Cette image ne s’installe qu’avec l’accord écrit du propriétaire du projet, [ligne EXC-02 du registre](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md). Aucune autre alerte haute ou critique, aucun secret.
- Pas essayé : un vrai cluster OpenShift, un vrai Safari, un vrai téléphone, 120 personnes à la fois, l’import depuis le vrai Mural.

Commit 63cd2828e66f19837ff7677bcd6917651cb704ad
