## Contrôles de ce paquet

**Parcours automatiques dans le navigateur** ([passe publique du commit](https://github.com/jpfroud/MonApp/actions/runs/51856371375), entièrement verte) :

| Moteur | Réussis | Échecs | Non joués |
|---|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 909 | 0 | 3 |
| Firefox | 2 871 | 0 | 41 |
| WebKit, celui de Safari | 2 873 | 0 | 39 |

**Essais du serveur**, sur un vrai PostgreSQL : 3 819 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas. Aucun autre échec.

**Scripts d’installation et commande à coller, sur un vrai Windows** (Windows Server 2025, PowerShell 5.1 et 7), avec Docker et Kubernetes imités : installation, mise à jour, retour, passage depuis l’ancien nom, coupure et reprise, somme fausse refusée, `-MettreAJour` : réussis.

**Image et ZIP de ce paquet**, construits depuis ce commit par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51856417171) :

- démarrage sans privilège et en lecture seule, comme sur OpenShift ; liaison chiffrée avec PostgreSQL 16, second Canevif refusé, coupure, sauvegarde rendue : réussis ;
- **passage depuis le vrai ZIP de `4b48470`, à plusieurs pods**, par la commande à coller, dans PowerShell 7 sous Linux, sur un Kubernetes jetable qui imite celui de Docker Desktop. Une somme fausse est refusée et rien ne change. **Comptes, tableaux, jetons et liens visiteurs gardés.** Canevif s’est arrêté 100 secondes à la mise à jour, 80 au retour, 81 à la nouvelle mise à jour ; chacun se reconnecte. Désinstallation et reprise : mêmes données ;
- **`-MettreAJour` depuis cette version**, vers une fausse version suivante : « déjà à jour » d’abord, puis installée **sans aucune demande refusée** à plusieurs pods ;
- **les mêmes étapes à un pod** : données gardées ; arrêt de 55 secondes à la mise à jour, 40 au retour ;
- **les mêmes étapes avec Docker** : données, jetons et liens gardés. Installation neuve, et installation à côté de `52b40a9` avec retour. Toutes les commandes Docker de ce guide jouées dans l’ordre, avec une IA imitée ;
- séance à deux langues, une personne en français et l’autre en anglais, avec les trois moteurs, sur grand écran et en largeur de téléphone ;
- visiteurs avec les réglages de la surcouche OpenShift, puis limités, puis coupés ; lien visiteur sous connexion obligatoire, avec un fournisseur d’identité imité : conformes ;
- commandes OpenShift de ce guide, avec `oc` et `skopeo` imités : réussies ;
- tout ce que contient le ZIP se lit et se rend sans le dépôt.

Pour ces essais, l’adresse de GitHub est remplacée par un serveur local : cette page n’existait pas encore.

**Plusieurs pods à 120 personnes**, sur cette image : pod ajouté, retiré, tué, figé ou coupé de la base, base arrêtée deux secondes, puis mise à jour vers une fausse version suivante et retour. 37 236 écritures confirmées, **aucune perdue ni doublée**. Aucune demande refusée pendant les deux changements de version ; attente la plus longue, 21 secondes, quand un pod se fige ou perd l’accès à la base.

**Non rejoués**, réussis avec `aa058e7` : une panne ou une coupure de PowerShell à chaque commande Docker réelle. **Jamais essayés** : un vrai Windows avec Docker Desktop, la mise à jour sur un vrai OpenShift.

**Sécurité de l’image**, relevée avec la base des failles du 25 décembre 2026 : aucune alerte critique, une alerte haute, aucun secret. L’alerte haute, CVE-2026-146838, vise une fonction de la bibliothèque système (`libc6`) qui ne sert qu’avec une langue système particulière. L’image n’en contient aucune : **ne pas en ajouter**, ni à l’image, ni au déploiement. L’anglais de Canevif n’en a pas besoin. Debian la juge mineure et n’a pas de correctif pour cette version (page relue le 25 décembre 2026). Le propriétaire du projet l’a acceptée par écrit pour les préversions de recette, jusqu’au 21 janvier 2027 : ligne EXC-02 du [registre des contrôles](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/security/controls.md). L’image de PostgreSQL ne fait pas partie du paquet. Notre outil n’a pas de relevé pour son système, CentOS Stream 9 : **ses failles ne sont pas connues de nous**.

**Relecture de sécurité** des changements depuis `4b48470`, par un agent et dans le code seulement : rien de bloquant ni d’important. Deux points mineurs notés pour la suite :

- **un texte de la couleur du fond**, invisible sur le tableau, se copie depuis le PDF exporté ;
- **si une mise à jour Kubernetes échoue** juste après qu’un nouveau pod a répondu un instant, ce qui y aurait été écrit reste dans les nouveaux volumes, sans que le script le dise.

Une relecture humaine reste à faire.
