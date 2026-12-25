## Contrôles de ce paquet

**Parcours automatiques dans le navigateur** ([passe publique du commit](https://github.com/jpfroud/MonApp/actions/runs/51772311495), entièrement verte) :

| Moteur | Réussis | Échecs | Non joués |
|---|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 856 | 0 | 3 |
| Firefox | 2 819 | 0 | 40 |
| WebKit, celui de Safari | 2 821 | 0 | 38 |

**Essais du serveur**, sur un vrai PostgreSQL : 3 773 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas. Aucun autre échec.

**Image et ZIP de ce paquet**, construits depuis ce commit par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51772373066) :

- démarrage sans privilège et en lecture seule, comme sur OpenShift ; liaison chiffrée avec PostgreSQL 16, second Canevif refusé, coupure, sauvegarde rendue : réussis ;
- **`canevif.ps1`**, dans PowerShell 7 sous Linux : installation neuve, depuis la vraie huitième, retour, reprise, mise à jour entre deux versions PostgreSQL. Une panne, puis une coupure de PowerShell, à chacune des 32 commandes Docker : une version complète sert toujours, ou la même commande termine. Toutes les commandes Docker de ce guide jouées dans l’ordre, avec une IA imitée ;
- **`canevif-kubernetes.ps1`**, de la même façon, sur un Kubernetes jetable qui imite celui de Docker Desktop : installation, mise à jour, deux retours, désinstallation et reprise. À un pod, le service s’est arrêté de 15 à 25 secondes à la mise à jour, 9 au plus à chaque retour. À deux pods, démonstration comprise, aucune demande refusée ;
- **plusieurs pods**, 120 personnes qui écrivent : pod ajouté, retiré, tué, figé ou coupé de la base, base arrêtée deux secondes, mise à jour et retour. 29 255 écritures confirmées, aucune perdue ni doublée. Aucune demande refusée pendant la mise à jour et le retour ; attente la plus longue, 22 secondes, quand un pod se fige ou perd l’accès à la base ;
- séance à deux langues, une personne en français et l’autre en anglais, avec les trois moteurs, sur grand écran et en largeur de téléphone : écriture au même instant, zone, mode privé, vote, visiteur ;
- visiteurs avec les réglages de la surcouche OpenShift, puis limités, puis coupés ; lien visiteur sous connexion obligatoire, avec un fournisseur d’identité imité : conformes ;
- commandes OpenShift de ce guide, avec `oc` et `skopeo` imités : réussies ;
- tout ce que contient le ZIP se lit et démarre sans le dépôt.

**Sécurité de l’image**, relevée avec la base des failles du 25 décembre 2026 : aucune alerte critique, une alerte haute, aucun secret. L’alerte haute, CVE-2026-146838, vise une fonction de la bibliothèque système (`libc6`) qui ne sert qu’avec une langue système particulière. L’image n’en contient aucune : **ne pas en ajouter**, ni à l’image, ni au déploiement. L’anglais de Canevif n’en a pas besoin. Debian la juge mineure et n’a pas de correctif pour cette version (page relue le 25 décembre 2026). Le propriétaire du projet l’a acceptée par écrit pour les préversions de recette, jusqu’au 21 janvier 2027 : ligne EXC-02 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md). L’image de PostgreSQL ne fait pas partie du paquet. Notre outil n’a pas de relevé pour son système, CentOS Stream 9 : **ses failles ne sont pas connues de nous**.

**Relecture de sécurité** des changements depuis `52b40a9`, par des agents, étape par étape et dans le code seulement : tout défaut bloquant ou important a été corrigé. Les dépendances n’ont pas été relues. Une relecture humaine reste à faire.
