## Contrôles de ce paquet

**Parcours automatiques dans le navigateur** ([passe publique du commit](https://github.com/jpfroud/MonApp/actions/runs/51836627732), entièrement verte) :

| Moteur | Réussis | Échecs | Non joués |
|---|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 895 | 0 | 3 |
| Firefox | 2 857 | 0 | 41 |
| WebKit, celui de Safari | 2 859 | 0 | 39 |

**Essais du serveur**, sur un vrai PostgreSQL : 3 803 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas. Aucun autre échec.

**Image et ZIP de ce paquet**, construits depuis ce commit par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51836815813) :

- démarrage sans privilège et en lecture seule, comme sur OpenShift ; liaison chiffrée avec PostgreSQL 16, second Canevif refusé, coupure, sauvegarde rendue : réussis ;
- **`canevif-kubernetes.ps1` à plusieurs pods**, dans PowerShell 7 sous Linux, sur un Kubernetes jetable qui imite celui de Docker Desktop, depuis le vrai ZIP de `aa058e7` : mise à jour, retour, nouvelle mise à jour, désinstallation et reprise. **Données gardées, aucune demande refusée**, 0,4 seconde d’attente au plus ;
- **le même script à un pod**, avec les mêmes étapes : données gardées ; le service s’est arrêté 9 secondes à la mise à jour, 7 au retour ;
- **`canevif.ps1`** (Docker), dans le même PowerShell : depuis `aa058e7`, mise à jour, retour et reprise, données gardées ; installation neuve, et installation à côté de `52b40a9` avec retour. Toutes les commandes Docker de ce guide jouées dans l’ordre, avec une IA imitée ;
- séance à deux langues, une personne en français et l’autre en anglais, avec les trois moteurs, sur grand écran et en largeur de téléphone : écriture au même instant, zone, mode privé, vote dont les voix restent, visiteur ;
- visiteurs avec les réglages de la surcouche OpenShift, puis limités, puis coupés ; lien visiteur sous connexion obligatoire, avec un fournisseur d’identité imité : conformes ;
- commandes OpenShift de ce guide, avec `oc` et `skopeo` imités : réussies ;
- tout ce que contient le ZIP se lit et se rend sans le dépôt.

**Plusieurs pods à 120 personnes**, sur l’image de `f280b33`, dont ce paquet ne diffère que par l’interface : la question posée avant de terminer un vote, son aide, et une flèche pressée juste après un déverrouillage ; le serveur est le même : pod ajouté, retiré, tué, figé ou coupé de la base, base arrêtée deux secondes, retour à `aa058e7`, puis mise à jour. 25 353 écritures confirmées, aucune perdue ni doublée. Aucune demande refusée pendant les deux changements de version ; attente la plus longue, 23 secondes, quand un pod se fige ou perd l’accès à la base.

**Non rejoués**, réussis avec `aa058e7`, dont les scripts et les déploiements n’ont pas changé : une panne ou une coupure de PowerShell à chaque commande Docker, l’ajout automatique d’un pod sous la charge. **Jamais essayés** : un vrai Windows avec Docker Desktop, la mise à jour sur un vrai OpenShift.

**Sécurité de l’image**, relevée avec la base des failles du 25 décembre 2026 : aucune alerte critique, une alerte haute, aucun secret. L’alerte haute, CVE-2026-146838, vise une fonction de la bibliothèque système (`libc6`) qui ne sert qu’avec une langue système particulière. L’image n’en contient aucune : **ne pas en ajouter**, ni à l’image, ni au déploiement. L’anglais de Canevif n’en a pas besoin. Debian la juge mineure et n’a pas de correctif pour cette version (page relue le 25 décembre 2026). Le propriétaire du projet l’a acceptée par écrit pour les préversions de recette, jusqu’au 21 janvier 2027 : ligne EXC-02 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md). L’image de PostgreSQL ne fait pas partie du paquet. Notre outil n’a pas de relevé pour son système, CentOS Stream 9 : **ses failles ne sont pas connues de nous**.

**Relecture de sécurité** des changements depuis `aa058e7`, par un agent et dans le code seulement : rien de bloquant ni d’important. Un défaut mineur corrigé dans ce paquet, trois points mineurs notés pour la suite. Une relecture humaine reste à faire.
