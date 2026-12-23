Préversion pour essayer la nouvelle interface, proche de celle de Mural. **Elle n’est pas prête pour la production.** À essayer avec Chrome, Edge ou Firefox, sur un projet OpenShift de recette.

**[Guide : installer, essayer dans l’ordre, revenir en arrière](https://github.com/jpfroud/MonApp/releases/download/recette-canevif-21e63d8/GUIDE-ESSAI-BASCULE.md)**

## À savoir avant un atelier

**Le menu « Animer » est réservé au propriétaire du tableau et aux animateurs qu’il désigne.** Un éditeur non désigné ne peut plus lancer le mode privé, rassembler les participants, utiliser le laser ni modifier le plan. Pour désigner quelqu’un : **Personnes**, son nom, **Peut animer**.

## Changements depuis f71e6d6

- **Écrire directement** sur un objet choisi, avec le curseur là où l’on clique.
- **Coller du texte** en plusieurs post-it, en tableau ou en paragraphes.
- **Étiquettes** en couleur. **Icônes** : 2 605, avec une recherche en français. **Bibliothèque** d’objets à réutiliser.
- **Animation** : plusieurs animateurs, onze outils à masquer un par un, un son de minuteur commun.
- **Personnes, recherche, accueil, administration** refaits. Guide de démarrage et vue d’ensemble.
- **Export** PDF et PowerPoint de tout le tableau, même hors des zones.

## Défauts connus

- **Mode privé** lancé pendant qu’une personne écrit : sa note reste commune, et tous peuvent la lire. Attendre que chacun ait fini d’écrire.
- **Deux personnes dans le même post-it** : la dernière qui termine efface le texte de l’autre, sans message.
- **Page rechargée pendant une saisie** : le texte en cours de frappe est perdu.
- **Tableau de salon dupliqué, rétabli ou rouvert depuis une version** : il quitte son salon.

Le guide donne la liste entière, ce qu’on peut faire en attendant, et ce qui n’est pas encore comme Mural.

## OpenShift

L’archive ZIP contient l’image Linux amd64 et les fichiers de déploiement. Depuis `f71e6d6` ou `856a63a`, aucune migration n’est demandée : conserver le volume, le nœud, l’adresse, les cookies et le SSO. **Terminer les votes et le mode privé avant la mise à jour, et avant un retour.** Aucune option désactivée n’est activée.

## Vérifications

- Parcours automatiques dans le navigateur, 1 551 par moteur. Chromium : 1 546 réussis, 1 échec, 4 non joués. Firefox et WebKit, le moteur de Safari : 1 523 réussis chacun, 0 échec, 28 non joués. L’échec vient de l’essai lui-même ; à cause de lui, le contrôle d’ensemble de la [passe](https://github.com/jpfroud/MonApp/actions/runs/51203347184) reste rouge. Tous ses contrôles hors navigateur ont réussi.
- Image de ce paquet : passage depuis huit versions plus anciennes, retour à `f71e6d6` et à `856a63a`, sauvegarde, essayés avec les vraies images.
- Une alerte de sécurité haute, CVE-2026-146838, sans correctif Debian : Canevif ne peut pas l’atteindre tant qu’aucune langue système n’est ajoutée à l’image. Cette image ne s’installe qu’avec l’accord écrit du propriétaire du projet, [ligne EXC-02 du registre](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md). Aucune autre alerte haute ou critique, aucun secret.
- Pas essayé : un vrai cluster OpenShift, un vrai Safari, un vrai téléphone.

Commit 21e63d8ad7b00ed14f2b970b1d739d987cff4315
