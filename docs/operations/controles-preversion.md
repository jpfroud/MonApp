## Contrôles de ce paquet

**Parcours automatiques dans le navigateur**, 2 705 par moteur ([passe publique du commit](https://github.com/jpfroud/MonApp/actions/runs/51601129923)) :

| Moteur | Réussis | Échecs | Non joués |
|---|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 702 | 0 | 3 |
| Firefox | 2 664 | 0 | 41 |
| WebKit, celui de Safari | 2 669 | 0 | 36 |

**Essais du serveur** : 3 592 réussis, aucun échec, 67 non joués, faute de certificats ou d’outils dans cette suite.

La passe est pourtant rouge, sans aucun essai en échec :

- **Deux travaux coupés par leur limite de temps.** L’un a perdu les trois derniers essais de Firefox, sur la saisie du titre d’une zone et du libellé d’une ligne ; ils ont réussi dans la passe suivante, sur le même code de Canevif. L’autre s’est arrêté après les essais du serveur, avant un essai de charge, qui a réussi lui aussi dans cette passe. Les limites sont relevées pour les passes suivantes ;
- **Détection de secrets, deux alertes.** Ce sont des mots de passe inventés, écrits dans deux essais, pour des bases créées puis effacées aussitôt. Ils n’ouvrent rien et ne sont pas dans l’image. Le code actuel n’en contient plus. Le propriétaire du projet a accepté ces deux fausses alertes, et elles seules, le 24 décembre 2026 : ligne EXC-04 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md).

**Image du paquet**, construite depuis ce commit par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51602200317) :

- démarrage sans privilège et en lecture seule, comme sur OpenShift : réussi ;
- passage depuis `c0af0de`, `7d206f3`, `7fd81ed`, `63cd282`, `e45dd7c`, `21e63d8` et `856a63a`, puis retour, avec un vote ouvert ou terminé, un mode privé et ce que seule une version récente sait écrire, grilles comprises : conforme aux tableaux de [retour](#revenir-à-la-version-davant), base relue à l’identique dans les deux sens ;
- interruption pendant une mise à jour roulante, entre cette version et `c0af0de`, `7d206f3`, `7fd81ed` ou `63cd282`, dans les deux sens : une demande refusée sur 21 996, en 74 remplacements ; cause trouvée ; aucun texte perdu. Mesuré avec un client d’essai qui se reconnecte vite, pas avec la page ;
- séance à deux langues, une personne en français et l’autre en anglais, sur grand écran et en largeur de téléphone : écriture au même instant, zone, mode privé, vote, compte, visiteur. Aucun mot français dans les pages anglaises parcourues ;
- **PostgreSQL 16**, base vide : liaison chiffrée, second Canevif refusé, coupure, sauvegarde rendue, puis la même séance à deux langues, sans visiteur. Reprise d’une petite base SQLite inventée : mêmes compte et objets ;
- visiteurs avec les réglages par défaut du modèle OpenShift, puis limités, puis coupés : conforme ;
- lien visiteur sous connexion obligatoire : parcours complet, avec un fournisseur d’identité imité ;
- sauvegarde : réussie ;
- douze personnes d’essai pendant huit secondes, puis redémarrage : aucune erreur, tout est gardé ;
- commandes OpenShift de ce guide, jouées à la suite sur un vrai conteneur de chacune des sept versions, mais avec `oc` et `skopeo` imités : réussies ;
- commandes PowerShell de ce guide, IA imitée et PostgreSQL compris, jouées dans PowerShell 7 sous Linux, pas sous Windows : réussies.

**Sécurité de l’image**, relevée avec la base des failles du 24 décembre 2026 : aucune alerte critique, une alerte haute, aucun secret. L’alerte haute, CVE-2026-146838, vise une fonction de la bibliothèque système (`libc6`) qui ne sert qu’avec une langue système particulière. L’image n’en contient aucune : **ne pas en ajouter**, ni à l’image, ni au déploiement. L’anglais de Canevif n’en a pas besoin. Debian la juge mineure et n’a pas de correctif pour cette version (page relue le 24 décembre 2026). Le propriétaire du projet l’a acceptée par écrit pour les préversions de recette, jusqu’au 21 janvier 2027 : ligne EXC-02 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md). L’image de PostgreSQL ne fait pas partie du paquet et n’a pas été scannée ici.

**Relecture de sécurité** des changements depuis `c0af0de`, 24 décembre 2026, par un agent : droits, visiteurs, zones, langues, PostgreSQL. Aucun défaut bloquant ni important. Huit défauts mineurs, notés pour la suite, dont cinq sur PostgreSQL. Une partie des changements, surtout des traductions, n’a été que survolée. Une relecture humaine reste à faire.

**Pas essayé** : Windows et Docker Desktop, un vrai modèle d’IA avec cette image, un vrai cluster OpenShift, avec ou sans PostgreSQL, une vraie base reprise vers PostgreSQL, un vrai Safari, un vrai téléphone, un vrai fournisseur d’identité, 120 personnes à la fois sur ce commit, des milliers de comptes, l’administration générale rejouée sur cette image, et l’import depuis le vrai Mural. L’anglais n’a pas été relu par une personne anglophone.
