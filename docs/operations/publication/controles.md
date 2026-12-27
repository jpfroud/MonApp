## Contrôles de cette version

**Parcours automatiques dans le navigateur** ([passe complète du commit](https://github.com/jpfroud/MonApp/actions/runs/52022971415), verte du premier coup) :

| Moteur | Réussis | Non joués |
|---|---|---|
| Chromium, celui de Chrome et d’Edge | 2 928 | 3 |
| Firefox | 2 890 | 41 |
| WebKit, celui de Safari | 2 892 | 39 |

- **Pendant la préparation**, sur une version candidate précédente, un parcours a échoué une fois sous WebKit, le moteur de Safari : un outil glissé depuis la barre, juste après une création, n’a rien posé. Rien ne se perd et le geste se refait. 89 répétitions n’ont rien reproduit, et la cause n’est pas établie. Aucun échec sur cette version.
- **La page figée une vingtaine de secondes**, vue une fois avant la 1.0.0 sous WebKit en enregistrant un tableau de cellules, n’a pas reparu. Sa cause n’est toujours pas connue.
- **Défauts connus chez les visiteurs**, déjà dans la 1.0.0 : les lettres tapées pendant une coupure de la liaison se perdent sans message ; dans une zone en grille, Tab après un post-it n’ouvre pas le suivant et la suite n’est pas écrite. Le guide dit quoi faire en attendant.

**Essais du serveur**, sur un vrai PostgreSQL : 3 926 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas.

**Scripts d’installation, sur un vrai Windows**, PowerShell 5.1 et 7, avec Docker et Kubernetes imités : ligne à coller, installation, mise à jour, retour, somme fausse refusée, processeur trop ancien, effacement de l’ancien nom : réussis.

**Image et ZIP de cette version**, construits par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/52026876145), joués sous Linux, avec PowerShell 7 et un Kubernetes jetable qui imite celui de Docker Desktop. L’adresse de GitHub y est remplacée par un serveur local : la page n’existait pas encore.

| Essai, depuis le vrai ZIP de la 1.0.0 | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| `-MettreAJour` de la 1.0.0 | Réussi | Réussi | Réussi |
| Ligne à coller, retour, nouvelle mise à jour | Réussis | Réussis | Réussis |
| 228 tables comparées, à chaque passage | Identiques | Identiques | Identiques |
| Jetons et liens visiteurs d’avant | Marchent | Marchent | Marchent |
| Plus longue coupure pendant la mise à jour | 18 à 20 s | 7 à 23 s | Aucune : 0,2 s d’attente au plus |

- **Le clic droit qui figeait la page**, avec les vraies images : la place qui fige la 1.0.0 à coup sûr, et six autres tirées au sort. Aucune page figée.
- **Page laissée ouverte pendant la mise à jour**, puis pendant le retour, entre les images de la 1.0.0 et de la 1.0.1 : elle revient seule, et les déplacements se voient chez l’autre personne.
- **Image** : démarrage sans privilège et en lecture seule ; sauvegarde rendue ; IA et connexion d’entreprise imitées ; HTTPS, lien visiteur et administration générale.
- **Failles**, base du 26 décembre 2026 : aucune critique, une haute, CVE-2026-146838, acceptée par le propriétaire du projet jusqu’au 24 mars 2027 ; aucune de Node.js 24.24.0 d’après OSV ; aucun secret. L’image de PostgreSQL ne fait pas partie du paquet ; elle est celle de la 1.0.0, avec ses 17 failles acceptées au [registre](https://github.com/jpfroud/MonApp/blob/65ec88536545314d09829bceb480919564674a07/docs/security/controls.md).
- **Depuis les versions d’avant la 1.0.0**, avec leurs vrais ZIP : `17b1daa` avec Docker, ligne à coller, retour et reprise ; `4b48470` avec Docker, un pod et plusieurs pods, retour, puis effacement de l’ancien nom, refusé sans l’accord exact, puis accepté.
- **Commandes OpenShift du guide**, avec `oc` et `skopeo` imités : réussies.
- **Pas rejoué sur cette image** : plusieurs pods à 120 personnes, avec des pannes provoquées. Fait sur une version précédente.
- **Relecture de sécurité** : par des agents, dans le code seulement. **Une relecture humaine reste à faire.**

**Jamais essayés** : cette version sur un vrai Docker Desktop, un vrai OpenShift, un vrai processeur trop ancien, un vrai Safari ou un vrai téléphone.
