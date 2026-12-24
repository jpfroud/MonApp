## Contrôles de ce paquet

**Parcours automatiques dans le navigateur**, 2 540 par moteur ([passe publique du commit](https://github.com/jpfroud/MonApp/actions/runs/51501400060)) :

| Moteur | Réussis | Échecs | Non joués |
|---|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 537 | 0 | 3 |
| Firefox | 2 502 | 0 | 38 |
| WebKit, celui de Safari | 2 503 | 1 | 36 |

**Essais du serveur** : 3 385 réussis, 1 échec, 67 non joués, faute de certificats ou d’outils dans cette suite.

La passe est donc rouge. Aucun de ses échecs ne montre un défaut du produit :

- **WebKit, verrou de onze types d’objets** : l’essai cliquait pile sur la séparation entre deux lignes d’un tableau. Au survol, une poignée de redimensionnement y paraît, et l’outil d’essai refuse alors de cliquer. À la main, le clic choisit bien le tableau. L’essai vise maintenant une ligne. Corrigé après ce commit, sans toucher au produit ;
- **serveur, droit retiré pendant une révélation** : l’essai supposait que le retrait arrivait avant la fin de la révélation. Il provoque maintenant cet ordre, et passe 18 fois sur 18 sur une machine chargée. Corrigé après ce commit, sans toucher au produit ;
- **détection de secrets** : une seule alerte, une suite de caractères inventée pour un essai, dans un ancien commit (`846f5af3`). Ce n’est pas un secret. Aucune exception n’a été ajoutée : elle attend l’accord du propriétaire du projet.

**Image du paquet**, construite depuis ce commit par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51501490196) :

- démarrage sans privilège et en lecture seule, comme sur OpenShift : réussi ;
- passage depuis `7fd81ed`, `63cd282`, `e45dd7c`, `21e63d8` et `856a63a`, avec les deux images reliées en même temps au même volume, puis retour : réussi ;
- retour à ces cinq versions, avec un vote ouvert ou terminé, un mode privé, puis ce que seule la nouvelle version sait écrire : conforme aux tableaux de [retour](#revenir-à-la-version-davant), base relue à l’identique dans les deux sens ;
- manche privée pleine d’images laissée ouverte, et révélation coupée au milieu, puis retour à `7fd81ed` et à `63cd282` : aucun contenu privé montré, reprise sans perte ni doublon ;
- interruption pendant une mise à jour roulante, de `7fd81ed` ou de `63cd282` vers cette version, puis au retour : aucun refus sur près de 300 demandes dans chaque sens, liaison en direct coupée une ou deux fois par personne, moins d’une seconde à chaque fois, aucun texte perdu. Mesuré avec un client d’essai qui se reconnecte vite, pas avec la page ;
- administration générale : sans son contrat, avec, compte suspendu, retour à `63cd282`, base abîmée puis réparée : conforme au guide. Son retour à `7fd81ed` n’a pas été joué ;
- lien visiteur sous connexion obligatoire : parcours complet, avec un fournisseur d’identité imité ;
- sauvegarde : réussie ;
- commandes de ce guide, jouées à la suite sur un vrai conteneur de chacune des cinq versions, mais avec `oc` et `skopeo` imités : réussies.

**Sécurité de l’image**, relevée avec la base des failles du 23 décembre 2026 : aucune alerte critique, une alerte haute, aucun secret. L’alerte haute, CVE-2026-146838, vise une fonction de la bibliothèque système (`libc6`) qui ne sert qu’avec une langue système particulière. L’image n’en contient aucune : **ne pas en ajouter**, ni à l’image, ni au déploiement. Debian la juge mineure et n’a pas de correctif pour cette version (page relue le 24 décembre 2026). Le propriétaire du projet l’a acceptée par écrit pour les préversions de recette, jusqu’au 21 janvier 2027 : ligne EXC-02 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md).

**Relecture de sécurité** des changements depuis `7fd81ed`, 24 décembre 2026, par des agents : visiteurs et direct, mode privé, verrous, sessions, invitations. Les défauts importants trouvés ont été corrigés avant ce commit. Les dernières corrections, sur les révélations demandées ensemble, sont couvertes par des essais mais n’ont pas été relues par un second regard. Une relecture humaine reste à faire.

**Pas essayé** : un vrai cluster OpenShift, un vrai Safari, un vrai téléphone, un vrai fournisseur d’identité, 120 personnes à la fois sur ce commit, des milliers de comptes, et l’import depuis le vrai Mural.
