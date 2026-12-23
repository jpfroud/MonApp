## Contrôles de ce paquet

**Séance d’usage à deux personnes**, 23 décembre 2026, code `ac1b78ed`, Chromium, 1440 px, et 390 px pour l’accueil, le tableau et le visiteur : écriture, surlignage, déplacement en direct et abandon, panneaux, tableau dynamique et vue Colonnes, post-it changé en ligne, liaison vers une cellule, plan, présentation suivie et passage de main, verrou, menu, réglages, journal, historique, page Personnes, invitation par liste, compte, lien visiteur dont le droit change. Aucune erreur de page. Défauts restants : ceux du guide.

**Parcours automatiques dans le navigateur**, 2 444 par moteur ([passe publique du commit](https://github.com/jpfroud/MonApp/actions/runs/51389815759)) :

| Moteur | Réussis | Échecs | Non joués |
|---|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 437 | 4 | 3 |
| Firefox | 2 398 | 9 | 37 |
| WebKit, celui de Safari | 2 405 | 4 | 35 |

La passe est donc rouge. Ces échecs viennent de neuf parcours, et aucun ne montre un défaut du produit :

- quatre essais en retard sur le produit, rouges sur les trois moteurs : la couleur propre à chaque branche d’une carte mentale (deux essais), et les commandes d’un tableau rangées dans « Tableau » au clic droit sur une cellule (deux essais). Accordés après ce commit, ils passent sur les trois moteurs ;
- quatre parcours où Firefox plante, tous après une analyse d’accessibilité de la page : administration générale, administration à plusieurs, fichiers des invités, couleurs d’un espace. Sans l’outil d’analyse, les quatre fichiers passent cinq fois de suite. La cause du plantage n’est pas trouvée ;
- un essai qui demandait l’adresse d’une copie pendant que la page l’ouvrait déjà (styles de cellules d’une version, Firefox) : corrigé.

**Essais du serveur** : 3 270 réussis, aucun échec, 67 non joués, faute de certificats ou d’outils dans cette suite.

**La détection de secrets de la CI est rouge**, pour une seule alerte : une suite de caractères inventée pour un essai, dans un ancien commit (`846f5af3`). Ce n’est pas un secret. Aucune exception n’a été ajoutée : elle attend l’accord du propriétaire du projet.

**Image du paquet**, construite depuis ce commit par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51390101627) :

- démarrage sans privilège et en lecture seule, comme sur OpenShift : réussi ;
- passage depuis `63cd282`, `e45dd7c`, `21e63d8` et `856a63a`, avec les deux images reliées en même temps au même volume : réussi ;
- retour à ces quatre versions, avec un vote ouvert ou terminé, un mode privé, puis ce que seule la nouvelle version sait écrire : conforme aux tableaux de [retour](#revenir-à-la-version-davant), base relue à l’identique dans les deux sens ;
- interruption pendant une mise à jour roulante, de `63cd282` vers cette version puis au retour : aucun refus sur près de 300 demandes dans chaque sens, liaison en direct coupée une ou deux fois par personne, moins d’une seconde à chaque fois, aucun texte perdu. Mesuré avec un client d’essai qui se reconnecte vite, pas avec la page ;
- administration générale : sans son contrat, avec, compte suspendu, retour à `63cd282`, base abîmée puis réparée : conforme au guide ;
- lien visiteur sous connexion obligatoire : parcours complet, avec les commandes du guide et un fournisseur d’identité imité ;
- mode privé : les trois fuites de `63cd282` ne se produisent plus ;
- sauvegarde : réussie ;
- commandes de ce guide, jouées à la suite sur un vrai conteneur de chacune des quatre versions, mais avec `oc` et `skopeo` imités : réussies ;
- vu à l’écran : icône posée sous `63cd282`, floue une fois agrandie, nette ici ; à 390 px, ligne figée et carte mentale.

**Sécurité de l’image**, relevée le 23 décembre 2026 : aucune alerte critique, une alerte haute, aucun secret. L’alerte haute, CVE-2026-146838, vise une fonction de la bibliothèque système (`libc6`) qui ne sert qu’avec une langue système particulière. L’image n’en contient aucune : **ne pas en ajouter**, ni à l’image, ni au déploiement. Debian la juge mineure et ne prévoit pas de correctif. Le propriétaire du projet l’a acceptée par écrit pour les préversions de recette, jusqu’au 21 janvier 2027 : ligne EXC-02 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md).

**Pas essayé** : un vrai cluster OpenShift, un vrai Safari, un vrai téléphone, un vrai fournisseur d’identité, 120 personnes à la fois sur ce commit, des milliers de comptes, et l’import depuis le vrai Mural.
