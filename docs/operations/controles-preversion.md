## Contrôles de ce paquet

**Parcours automatiques** : passe complète en cours, résultats à écrire avant la mise en ligne.

**Image du paquet**, construite depuis ce commit par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51562857361) :

- démarrage sans privilège et en lecture seule, comme sur OpenShift : réussi ;
- passage depuis `7d206f3`, `7fd81ed`, `63cd282`, `e45dd7c`, `21e63d8` et `856a63a`, puis retour, avec un vote ouvert ou terminé, un mode privé et ce que seule une version récente sait écrire : conforme aux tableaux de [retour](#revenir-à-la-version-davant), base relue à l’identique dans les deux sens ;
- interruption pendant une mise à jour roulante, de `7d206f3` ou de `7fd81ed` vers cette version, puis au retour : une demande refusée sur 4 856, en dix-sept remplacements, sans cause établie ni nouvelle occurrence ; aucun texte perdu. Mesuré avec un client d’essai qui se reconnecte vite, pas avec la page ;
- cinq personnes sur un même tableau, avec les moteurs de Chrome, de Firefox et de Safari : déplacements et frappe vus en direct, quarante gestes lancés ensemble tous enregistrés, même tableau pour tous après rechargement, redémarrage et retour à `7d206f3` ;
- visiteurs avec les réglages par défaut du modèle OpenShift, puis limités, puis coupés : conforme ;
- lien visiteur sous connexion obligatoire : parcours complet, avec un fournisseur d’identité imité ;
- IA imitée : vérification, création, compte rendu et question. Ni la clé ni un texte du tableau ne paraissent dans le journal ;
- sauvegarde : réussie ;
- commandes OpenShift de ce guide, jouées à la suite sur un vrai conteneur de chacune des six versions, mais avec `oc` et `skopeo` imités : réussies ;
- commandes PowerShell de ce guide, jouées dans PowerShell 7 sous Linux, pas sous Windows : réussies.

**Sécurité de l’image**, relevée avec la base des failles du 23 décembre 2026 : aucune alerte critique, une alerte haute, aucun secret. L’alerte haute, CVE-2026-146838, vise une fonction de la bibliothèque système (`libc6`) qui ne sert qu’avec une langue système particulière. L’image n’en contient aucune : **ne pas en ajouter**, ni à l’image, ni au déploiement. Debian la juge mineure et n’a pas de correctif pour cette version (page relue le 24 décembre 2026). Le propriétaire du projet l’a acceptée par écrit pour les préversions de recette, jusqu’au 21 janvier 2027 : ligne EXC-02 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md).

**Relecture de sécurité** des changements depuis `7d206f3`, 24 décembre 2026, par un agent : visiteurs, direct, écriture groupée dans la base, IA. Aucun défaut bloquant ni important dans le code. Un défaut mineur, un vote effacé qui partait encore vers l’IA, a été corrigé avant ce commit. Une relecture humaine reste à faire.

**Pas essayé** : Windows et Docker Desktop, un vrai modèle d’IA avec cette image, un vrai cluster OpenShift, un vrai Safari, un vrai téléphone, un vrai fournisseur d’identité, 120 personnes à la fois sur ce commit, des milliers de comptes, l’administration générale rejouée sur cette image, et l’import depuis le vrai Mural.
