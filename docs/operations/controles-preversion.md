## Contrôles de ce paquet

**Parcours automatiques dans le navigateur**, 2 245 par moteur ([passe publique du commit](https://github.com/jpfroud/MonApp/actions/runs/51311650504)) :

| Moteur | Réussis | Échecs | Non joués |
|---|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 238 | 4 | 3 |
| Firefox | 2 205 | 6 | 34 |
| WebKit, celui de Safari | 2 208 | 4 | 33 |

La passe est donc rouge. Ces échecs viennent de neuf parcours :

- quatre essais en retard sur le produit : une fois accordés, ils passent sur les trois moteurs (désignation d’un animateur, bouts d’une liaison, ajout et import au-dessus d’un tableau) ;
- deux pages où Firefox plante pendant l’analyse d’accessibilité. Sans l’outil d’analyse, les deux parcours passent. Ces pages appartiennent à l’administration à plusieurs, éteinte par défaut. La cause du plantage n’est pas trouvée ;
- un essai qui clique trop vite sur le titre d’une colonne de planificateur, que la barre du post-it posé recouvre un court instant : corrigé, il passe ;
- deux parcours trop longs pour la machine de la CI (styles de cellules d’une version sous Firefox, verrous sous WebKit) : rejoués seuls, ils passent.

**La détection de secrets de la CI est rouge**, pour une seule alerte : une suite de caractères inventée pour un essai, dans un ancien commit (`846f5af3`, `tests/browser/board-files.spec.mjs`). Ce n’est pas un secret. Aucune exception n’a été ajoutée : elle attend l’accord du propriétaire du projet. Tout l’historique jusqu’à ce commit a été relu avec le même outil, sans autre alerte.

**Image du paquet**, construite depuis ce commit par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51311676884) :

- démarrage sans privilège et en lecture seule, comme sur OpenShift : réussi ;
- passage depuis dix versions plus anciennes, dont `e45dd7c`, `21e63d8` et `856a63a`, avec les deux images reliées en même temps au même volume : réussi ;
- retour à `e45dd7c`, à `21e63d8` et à `856a63a`, avec un vote ouvert ou terminé, un mode privé, puis ce que seule la nouvelle version sait écrire (rotation, planificateur, tableau figé, silhouettes et liaisons, documents) : conforme aux tableaux de [retour](#revenir-à-la-version-davant), base relue à l’identique dans les deux sens ;
- sauvegarde : réussie ;
- commandes de ce guide, jouées à la suite sur un vrai conteneur de chacune des trois versions, mais avec `oc` et `skopeo` imités : réussies ;
- vu à l’écran : texte visible jusqu’à 5 % de zoom, encre blanche sur papier foncé, image collée pendant un mode privé invisible pour l’animateur, puis posée après la révélation.

**Sécurité de l’image**, relevée le 23 décembre 2026 : aucune alerte critique, une alerte haute, aucun secret. L’alerte haute, CVE-2026-146838, vise une fonction de la bibliothèque système (`libc6`) qui ne sert qu’avec une langue système particulière. L’image n’en contient aucune : **ne pas en ajouter**, ni à l’image, ni au déploiement. Debian la juge mineure et ne prévoit pas de correctif. **Cette image ne s’installe qu’avec l’accord écrit du propriétaire du projet**, à lire à la ligne EXC-02 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md).

**Pas essayé** : un vrai cluster OpenShift, un vrai Safari, un vrai téléphone, 120 personnes à la fois sur ce commit, des milliers de comptes, et l’import depuis le vrai Mural.
