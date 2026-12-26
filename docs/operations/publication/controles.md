## Contrôles de cette version

**Parcours automatiques dans le navigateur** ([passe complète du commit](https://github.com/jpfroud/MonApp/actions/runs/51951025403)) :

| Moteur | Réussis | Non joués |
|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 912 | 3 |
| Firefox | 2 874 | 41 |
| WebKit, celui de Safari | 2 876 | 39 |

**Un parcours a échoué une fois avant de passer** : sous WebKit, le moteur de Safari, une page s’est figée une vingtaine de secondes au moment d’enregistrer un tableau de cellules. 120 répétitions n’ont rien reproduit, et la cause n’est pas connue. Cette partie de la passe a été relancée une seule fois.

**Essais du serveur**, sur un vrai PostgreSQL : 3 909 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas.

**Scripts d’installation, sur un vrai Windows**, PowerShell 5.1 et 7, avec Docker et Kubernetes imités : ligne à coller, installation, mise à jour, retour, somme fausse refusée, processeur trop ancien, effacement de l’ancien nom : réussis.

**Image et ZIP de cette version**, construits par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51951045323), joués sous Linux, avec PowerShell 7 et un Kubernetes jetable qui imite celui de Docker Desktop. L’adresse de GitHub y est remplacée par un serveur local : la page n’existait pas encore.

| Essai, depuis le vrai ZIP de `17b1daa` | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| Ligne à coller, retour, nouvelle mise à jour : 228 tables comparées | Identiques | Identiques | Identiques |
| Jetons et liens visiteurs d’avant | Marchent | Marchent | Marchent |
| Plus longue attente pendant la mise à jour | Non mesurée ici | 21 à 97 s selon la charge | 8 à 10 s |
| `-MettreAJour` vers une fausse 1.0.1 | Réussi | Réussi, 20 à 66 s d’arrêt | Réussi, aucune demande refusée |

- **Depuis `4b48470`** : passage au nouveau nom, retour, effacement refusé sans l’accord exact, puis accepté, sans coupure à un comme à plusieurs pods. Avec `17b1daa` entre les deux, le retour y mène encore après l’effacement. Le même effacement par le script Linux.
- **Image** : démarrage sans privilège et en lecture seule ; sauvegarde rendue ; IA et connexion d’entreprise imitées ; commandes OpenShift de ce guide, avec `oc` et `skopeo` imités.
- **Failles**, base du 26 décembre 2026 : aucune critique, une haute, CVE-2026-146838, acceptée par le propriétaire du projet jusqu’au 24 mars 2027 ; aucune de Node.js 24.24.0 d’après OSV ; aucun secret. L’image de PostgreSQL ne fait pas partie du paquet : ses 17 failles acceptées sont au [registre](https://github.com/jpfroud/MonApp/blob/2521c7e5115111e9ec1c616823ca493fd100f34e/docs/security/controls.md).
- **Plusieurs pods à 120 personnes**, avec des pannes provoquées : essai fait sur une version précédente, pas rejoué sur cette image.
- **Relecture de sécurité** : par des agents, dans le code seulement. **Une relecture humaine reste à faire.**

**Jamais essayés** : cette version sur un vrai Docker Desktop, un vrai OpenShift, un vrai processeur trop ancien, un vrai Safari ou un vrai téléphone.
