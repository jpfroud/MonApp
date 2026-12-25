## Contrôles de ce paquet

**Parcours automatiques dans le navigateur**, 2 826 par moteur ([passe publique du commit](https://github.com/jpfroud/MonApp/actions/runs/51691819358), entièrement verte) :

| Moteur | Réussis | Échecs | Non joués |
|---|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 823 | 0 | 3 |
| Firefox | 2 787 | 0 | 39 |
| WebKit, celui de Safari | 2 789 | 0 | 37 |

**Essais du serveur** : 3 668 réussis, aucun échec, 68 non joués, faute de certificats ou d’outils dans cette suite.

**Image du paquet**, construite depuis ce commit par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51691852207) :

- démarrage sans privilège et en lecture seule, comme sur OpenShift : réussi ;
- passage depuis `c2e490e`, `7d206f3`, `7fd81ed`, `63cd282`, `e45dd7c`, `21e63d8` et `856a63a`, puis retour, avec un vote ouvert ou terminé, un mode privé et ce que seule une version récente sait écrire : 106 essais, conformes aux tableaux de [retour](#revenir-à-la-version-davant), base relue à l’identique dans les deux sens ;
- interruption pendant une mise à jour roulante, entre cette version et `c2e490e`, `7d206f3`, `7fd81ed` ou `63cd282`, dans les deux sens : aucune demande refusée sur 13 892, en 24 remplacements ; aucun texte perdu. Mesuré avec un client d’essai qui se reconnecte vite, pas avec la page ;
- séance à deux langues, une personne en français et l’autre en anglais, sur grand écran et en largeur de téléphone : écriture au même instant, zone, mode privé, vote, compte, visiteur. Aucun mot français dans les pages anglaises parcourues ;
- **PostgreSQL 16**, base vide : liaison chiffrée, second Canevif refusé, coupure, sauvegarde rendue, puis la même séance à deux langues, sans visiteur. Reprise d’une petite base SQLite inventée : mêmes compte et objets ;
- visiteurs avec les réglages par défaut du modèle OpenShift, puis limités, puis coupés : conforme ;
- lien visiteur sous connexion obligatoire : parcours complet, avec un fournisseur d’identité imité ;
- sauvegarde : réussie ;
- commandes OpenShift de ce guide, jouées à la suite sur un vrai conteneur de chacune des sept versions, mais avec `oc` et `skopeo` imités : réussies ;
- **`canevif.ps1`, avec le script et l’image de ce paquet**, dans PowerShell 7 sous Linux, pas sous Windows : installation neuve, mise à jour et retour avec `c2e490e` et `7d206f3`, avec et sans Caddy. Retour coupé ou en panne à chaque commande : 80 contrôles sur 80, toujours un Canevif qui marche ;
- les autres commandes PowerShell de ce guide, IA imitée et PostgreSQL compris, de la même façon : réussies.

**Sécurité de l’image**, relevée avec la base des failles du 24 décembre 2026 : aucune alerte critique, une alerte haute, aucun secret. L’alerte haute, CVE-2026-146838, vise une fonction de la bibliothèque système (`libc6`) qui ne sert qu’avec une langue système particulière. L’image n’en contient aucune : **ne pas en ajouter**, ni à l’image, ni au déploiement. L’anglais de Canevif n’en a pas besoin. Debian la juge mineure et n’a pas de correctif pour cette version (page relue le 24 décembre 2026). Le propriétaire du projet l’a acceptée par écrit pour les préversions de recette, jusqu’au 21 janvier 2027 : ligne EXC-02 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md). L’image de PostgreSQL ne fait pas partie du paquet et n’a pas été scannée ici.

**Relecture de sécurité** des changements depuis `c2e490e`, 24 décembre 2026, par deux agents, dans le code seulement, sans attaque jouée : serveur et exploitation, puis page. Aucun défaut bloquant ni important ; deux mineurs, notés pour la suite. Les deux dernières corrections, sur le laser et la vue suivie, sont venues après. Les dépendances n’ont pas été relues. Une relecture humaine reste à faire.

**Pas essayé** : Windows et Docker Desktop, un vrai modèle d’IA avec cette image, un vrai cluster OpenShift, avec ou sans PostgreSQL, une vraie base reprise vers PostgreSQL, un vrai Safari, un vrai téléphone, un vrai fournisseur d’identité, 120 personnes à la fois sur ce commit, des milliers de comptes, et l’import depuis le vrai Mural. L’anglais n’a pas été relu par une personne anglophone.
