## Contrôles de ce paquet

**Parcours automatiques dans le navigateur**, 2 053 par moteur ([passe publique du commit](https://github.com/jpfroud/MonApp/actions/runs/51266299275)) :

| Moteur | Réussis | Échecs | Non joués |
|---|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 017 | 33 | 3 |
| Firefox | 1 988 | 32 | 33 |
| WebKit, celui de Safari | 1 988 | 33 | 32 |

Le contrôle d’ensemble du commit est donc rouge. Chaque échec a été expliqué :

- **31 par moteur viennent d’essais en retard sur le produit.** Pour 29, la page envoie maintenant la taille de l’écran avec la vue, et l’essai ne s’y attendait pas. Pour les deux autres, le message et la taille d’une zone ont changé au téléphone. Ces essais s’arrêtaient là, sans jouer la suite. Corrigés puis rejoués à part sur ce commit, avec les trois moteurs, ils passent. Sous Firefox, l’un d’eux échoue encore de temps en temps : il lit un envoi trop tôt.
- **Un, sur les trois moteurs**, choisit un objet avant qu’il soit affiché.
- **Un, sous WebKit**, lit la couleur d’une image animée au mauvais moment. Rejoué quatre fois : réussi.
- **Un, sous Chromium, est un défaut mineur de Canevif** : le verrou posé au même instant par deux personnes, décrit dans les [défauts connus](#défauts-connus).

Les autres contrôles ont réussi : règles de code, compilation, sécurité, contenu de livraison, conteneur Linux, et 2 730 tests du serveur et du produit. 63 tests, qui demandent un environnement particulier, n’ont pas été joués là.

**Image du paquet**, construite depuis ce commit par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51266714900) :

- démarrage sans privilège et en lecture seule, comme sur OpenShift : réussi ;
- passage depuis neuf versions plus anciennes, dont `21e63d8` et `856a63a`, avec les deux images reliées en même temps au même volume : réussi ;
- retour à `21e63d8` et à `856a63a`, avec un vote ouvert ou terminé, un mode privé, puis tout ce que seule la nouvelle version sait écrire : conforme aux tableaux de [retour](#revenir-à-la-version-davant), base relue à l’identique dans les deux sens ;
- sauvegarde : réussie ;
- commandes de ce guide, jouées à la suite sur un vrai conteneur `21e63d8`, puis `856a63a`, mais avec `oc` et `skopeo` imités : réussies.

**Sécurité de l’image**, relevée le 23 décembre 2026 : aucune alerte critique, une alerte haute, aucun secret. L’alerte haute, CVE-2026-146838, vise une fonction de la bibliothèque système (`libc6`) qui ne sert qu’avec une langue système particulière. L’image n’en contient aucune : **ne pas en ajouter**, ni à l’image, ni au déploiement. Debian la juge mineure et ne prévoit pas de correctif. **Cette image ne s’installe qu’avec l’accord écrit du propriétaire du projet**, à lire à la ligne EXC-02 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md).

**Pas essayé** : un vrai cluster OpenShift, un vrai Safari, un vrai téléphone, 120 personnes à la fois sur ce commit, et des milliers de comptes.
