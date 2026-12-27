## Contrôles de cette version

**Parcours automatiques dans le navigateur** ([passe complète du commit](https://github.com/jpfroud/MonApp/actions/runs/52101799069), verte du premier coup) :

| Moteur | Réussis | Non joués |
|---|---|---|
| Chromium, celui de Chrome et d’Edge | 3 000 | 3 |
| Firefox | 2 961 | 42 |
| WebKit, celui de Safari | 2 963 | 40 |

- **Une première version candidate** a été écartée : quatre essais y échouaient, par leur propre faute. Corrigés ; l’application est la même.
- **Se perd encore**, comme dans la 1.0.1 : les traits d’un croquis pas enregistré quand le mode privé commence.
- **À plusieurs, réseau malmené** : une soixantaine de parties à quatre pages et deux pods, dont neuf sur ce code. Aucune écriture confirmée perdue ni doublée.

**Essais du serveur**, sur un vrai PostgreSQL : 3 976 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas.

**Scripts d’installation, sur un vrai Windows**, PowerShell 5.1 et 7, avec Docker et Kubernetes imités : ligne à coller, installation, mise à jour, retour, somme fausse refusée, processeur trop ancien, effacement de l’ancien nom : réussis.

**Image et ZIP de cette version**, construits par la [CI du dépôt](https://github.com/jpfroud/MonApp/actions/runs/52101820074), joués sous Linux, avec PowerShell 7 et un Kubernetes jetable qui imite celui de Docker Desktop. L’adresse de GitHub y est remplacée par un serveur local : la page n’existait pas encore.

| Essai, depuis le vrai ZIP de la 1.0.1 | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| `-MettreAJour` de la 1.0.1 | Réussi | Réussi | Réussi |
| Ligne à coller, retour, nouvelle mise à jour | Réussis | Réussis | Réussis |
| Tables comparées, à chaque passage | 211 identiques | 228 identiques | 228 identiques |
| Jetons et liens visiteurs d’avant | Marchent | Marchent | Marchent |
| Plus longue coupure pendant la mise à jour | Environ 15 secondes | 7 à 23 secondes | Aucune : 0,3 s d’attente au plus |

- **Clic droit**, avec la vraie image : la place qui figeait la 1.0.0 et six autres tirées au sort. Aucune page figée.
- **Page laissée ouverte pendant la mise à jour**, puis pendant le retour, entre les images de la 1.0.1 et de la 1.0.2 : elle revient seule, et les déplacements se voient chez l’autre personne.
- **Image** : démarrage sans privilège et en lecture seule ; sauvegarde rendue ; IA et connexion d’entreprise imitées ; HTTPS, lien visiteur et administration générale.
- **Failles**, base du 27 décembre 2026 : aucune critique, une haute, CVE-2026-146838, acceptée par le propriétaire du projet jusqu’au 24 mars 2027 ; aucune de Node.js 24.24.0 d’après OSV ; aucun secret. L’image de PostgreSQL ne fait pas partie du paquet ; elle est celle de la 1.0.1, avec ses 17 failles acceptées au [registre](https://github.com/jpfroud/MonApp/blob/0567ef757bcb1f1cb865c0908ca2ae0ea4ef575b/docs/security/controls.md).
- **Depuis la 1.0.0**, avec son vrai ZIP et Docker : `-MettreAJour`, retour et reprise réussis. Pas rejoué sur Kubernetes.
- **Depuis les versions d’avant la 1.0.0**, avec leurs vrais ZIP : `17b1daa` avec Docker, ligne à coller, retour et reprise ; `4b48470` avec Docker, un pod et plusieurs pods, retour, puis effacement de l’ancien nom, refusé sans l’accord exact, puis accepté.
- **Commandes OpenShift du guide**, avec `oc` et `skopeo` imités : réussies.
- **Pas rejoué sur cette image** : plusieurs pods à 120 personnes, avec des pannes provoquées. Fait sur une version précédente.
- **Relecture de sécurité** : par des agents, dans le code seulement. **Une relecture humaine reste à faire.**

**Jamais essayés** : cette version sur un vrai Docker Desktop, un vrai OpenShift, un vrai processeur trop ancien, un vrai Safari ou un vrai téléphone.
