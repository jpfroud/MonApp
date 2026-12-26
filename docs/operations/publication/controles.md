## Contrôles de cette version

**Parcours automatiques dans le navigateur** ([passe complète du commit](https://github.com/jpfroud/MonApp/actions/runs/51973055826)) :

| Moteur | Réussis | Non joués |
|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 913 | 3 |
| Firefox | 2 875 | 41 |
| WebKit, celui de Safari | 2 877 | 39 |

- **Un parcours a échoué une fois pendant la préparation** : sous WebKit, le moteur de Safari, une page s’est figée une vingtaine de secondes au moment d’enregistrer un tableau de cellules. C’était sur une version candidate précédente, au même code pour ce geste. 120 répétitions n’ont rien reproduit, et la cause n’est pas connue.
- **Un autre a échoué une fois sur cette version**, sous Firefox, et la partie échouée a été relancée une seule fois. Serveur chargé, un objet lâché par une autre personne peut reparaître un instant à sa place de départ, puis se poser au bon endroit. La cause est connue, rien ne se perd ; correction prévue pour la version suivante.
- **À savoir sur le mode privé** : un texte validé dans un objet commun juste avant la fin, sur une liaison lente, peut arriver après elle ; il est alors enregistré et visible de tous. Avant la fin, il est refusé. Correction prévue pour la version suivante.

**Essais du serveur**, sur un vrai PostgreSQL : 3 909 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas.

**Scripts d’installation, sur un vrai Windows**, PowerShell 5.1 et 7, avec Docker et Kubernetes imités : ligne à coller, installation, mise à jour, retour, somme fausse refusée, processeur trop ancien, effacement de l’ancien nom : réussis.

**Image et ZIP de cette version**, construits par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/51973078685), joués sous Linux, avec PowerShell 7 et un Kubernetes jetable qui imite celui de Docker Desktop. L’adresse de GitHub y est remplacée par un serveur local : la page n’existait pas encore.

| Essai, depuis le vrai ZIP de `17b1daa` | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| Ligne à coller, retour, nouvelle mise à jour : 228 tables comparées | Identiques | Identiques | Identiques |
| Jetons et liens visiteurs d’avant | Marchent | Marchent | Marchent |
| Plus longue attente pendant la mise à jour | Non mesurée ici | 21 à 97 s selon la charge | 8 à 16 s |
| `-MettreAJour` vers une fausse 1.0.1 | Réussi | Réussi, 20 à 66 s d’arrêt | Réussi, aucune demande refusée |

- **Depuis `4b48470`** : passage au nouveau nom, retour, effacement refusé sans l’accord exact, puis accepté, sans coupure à un comme à plusieurs pods. Avec `17b1daa` entre les deux, le retour y mène encore après l’effacement. Le même effacement par le script Linux.
- **Image** : démarrage sans privilège et en lecture seule ; sauvegarde rendue ; IA et connexion d’entreprise imitées ; commandes OpenShift de ce guide, avec `oc` et `skopeo` imités.
- **Failles**, base du 26 décembre 2026 : aucune critique, une haute, CVE-2026-146838, acceptée par le propriétaire du projet jusqu’au 24 mars 2027 ; aucune de Node.js 24.24.0 d’après OSV ; aucun secret. L’image de PostgreSQL ne fait pas partie du paquet : ses 17 failles acceptées sont au [registre](https://github.com/jpfroud/MonApp/blob/fac3cc08780580df36b6f51473d9143fcab9672f/docs/security/controls.md).
- **Plusieurs pods à 120 personnes**, avec des pannes provoquées : essai fait sur une version précédente, pas rejoué sur cette image.
- **Relecture de sécurité** : par des agents, dans le code seulement. **Une relecture humaine reste à faire.**

**Jamais essayés** : cette version sur un vrai Docker Desktop, un vrai OpenShift, un vrai processeur trop ancien, un vrai Safari ou un vrai téléphone.
