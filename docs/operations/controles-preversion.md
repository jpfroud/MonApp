## Contrôles de ce paquet

**Parcours automatiques dans le navigateur**, 1 551 par moteur ([passe publique du commit](https://github.com/jpfroud/MonApp/actions/runs/51203347184)) :

| Moteur | Réussis | Échecs | Non joués |
|---|---|---|---|
| Chromium, celui de Chrome et d’Edge | 1 546 | 1 | 4 |
| Firefox | FIREFOX | FIREFOX | FIREFOX |
| WebKit, celui de Safari | WEBKIT | WEBKIT | WEBKIT |

- L’échec de Chromium vient de l’essai lui-même : il clique trop tard quand la machine est lente, et Canevif réagit comme prévu. À cause de lui, le contrôle d’ensemble du commit reste rouge.
- Les autres contrôles ont réussi : règles de code, compilation, sécurité, contenu de livraison, conteneur Linux, et 2 254 tests du serveur et du produit. 61 tests, qui demandent un environnement particulier, n’ont pas été joués là. Ceux du retour vers les deux versions ont été joués à part : 14 sur 14 pour chacune.

**Image du paquet**, construite depuis ce commit par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51204641477) :

- démarrage sans privilège et en lecture seule, comme sur OpenShift : réussi ;
- passage depuis huit versions plus anciennes, dont `856a63a` et `f71e6d6`, avec les deux images reliées en même temps au même volume : réussi ;
- retour à `856a63a` et à `f71e6d6`, avec un vote ouvert ou terminé, un mode privé, puis tout ce que seule la nouvelle version sait écrire : conforme aux tableaux de [retour](#revenir-à-la-version-davant), base relue à l’identique dans les deux sens ;
- sauvegarde avec chacune des trois images : réussie ;
- commandes de ce guide, jouées à la suite sur un vrai conteneur `856a63a`, puis `f71e6d6`, mais avec `oc` et `skopeo` imités : réussies.

**Sécurité de l’image**, relevée le 23 décembre 2026 : aucune alerte critique, une alerte haute, aucun secret. L’alerte haute, CVE-2026-146838, vise une fonction de la bibliothèque système (`libc6`) qui ne sert qu’avec une langue système particulière. L’image n’en contient aucune : **ne pas en ajouter**, ni à l’image, ni au déploiement. Debian la juge mineure et ne prévoit pas de correctif. **Elle demande l’accord écrit du propriétaire du projet pour cette image précise** : demande EXC-02 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md).

**Pas essayé** : un vrai cluster OpenShift, un vrai Safari, un vrai téléphone, et 120 personnes à la fois sur ce commit.
