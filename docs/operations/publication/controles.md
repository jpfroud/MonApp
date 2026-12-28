## Contrôles de cette version

**Parcours automatiques dans le navigateur** ([passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/52205603294), verte du premier coup) :

| Moteur | Réussis | Non joués |
|---|---|---|
| Chromium, celui de Chrome et d’Edge | 3 084 | 3 |
| Firefox | 3 044 | 43 |
| WebKit, celui de Safari | 3 046 | 41 |

- **À plusieurs, réseau malmené** : 24 parties à trois pages et deux pods sur les derniers états du code, dont 6 où l’on annule et rétablit sans cesse. Aucune écriture confirmée perdue ni doublée. Avant elles, la lenteur du banc était mal imitée : les parties plus anciennes ne prouvent que la tenue aux coupures et aux serveurs figés.

**Essais du serveur**, sur un vrai PostgreSQL : 4 001 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas.

**Scripts d’installation, sur un vrai Windows**, PowerShell 5.1 et 7, avec Docker et Kubernetes imités : ligne à coller, installation, mise à jour, retour, somme fausse refusée, processeur trop ancien, effacement de l’ancien nom : réussis.

**Image et ZIP de cette version**, construits par la [CI du dépôt](https://github.com/jpfroud/canevif/actions/runs/52212424642), joués sous Linux, avec PowerShell 7 et un Kubernetes jetable qui imite celui de Docker Desktop. L’adresse de GitHub y est remplacée par un serveur local, ancien nom du dépôt et redirection compris : la page n’existait pas encore.

| Essai, depuis le vrai ZIP de la 1.0.2 | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| `-MettreAJour` de la 1.0.2 | Réussi | Réussi | Réussi |
| Ligne à coller, retour, nouvelle mise à jour | Réussis | Réussis | Réussis |
| Tables comparées, à chaque passage | 211 identiques | 228 identiques | 228 identiques |
| Jetons et liens visiteurs d’avant | Marchent | Marchent | Marchent |
| Plus longue coupure pendant la mise à jour | Environ 15 secondes | 7 à 25 secondes | Aucune : 0,2 s d’attente au plus |

- **Renommage du dépôt** : les versions 1.0.0 à 1.0.2 cherchent encore `jpfroud/MonApp`. Avant la mise en ligne de la 1.0.3, seule la redirection du téléchargement avait été vue. Depuis, [sur un vrai Windows](https://github.com/jpfroud/canevif/actions/runs/52250633130), PowerShell 5.1 et 7, le script de la 1.0.3 réglé sur l’ancien nom a lu la liste des versions (GitHub répond 301) et téléchargé les sommes. **Une mise à jour entière depuis une 1.0.2 installée sous Windows n’a pas été jouée.**
- **Clic droit**, avec la vraie image : la place qui figeait la 1.0.0 et six autres tirées au sort. Aucune page figée.
- **Page laissée ouverte pendant la mise à jour**, puis pendant le retour, entre les images de la 1.0.2 et de la 1.0.3 : elle revient seule, et les déplacements se voient chez l’autre personne.
- **Image** : démarrage sans privilège et en lecture seule ; sauvegarde rendue ; IA et connexion d’entreprise imitées ; HTTPS, lien visiteur et administration générale ; installation neuve avec Docker.
- **Failles**, base du 27 décembre 2026 : aucune critique, une haute, CVE-2026-146838, acceptée par le propriétaire du projet jusqu’au 24 mars 2027 ; aucune de Node.js 24.24.0 d’après OSV ; aucun secret. L’image de PostgreSQL ne fait pas partie du paquet ; elle est celle de la 1.0.2, avec ses 18 failles acceptées au [registre](https://github.com/jpfroud/canevif/blob/46bd670ccdc3c13b269df05910bb5246afe964d1/docs/security/controls.md).
- **Depuis la 1.0.0**, avec son vrai ZIP et Docker : `-MettreAJour`, retour et reprise réussis. Pas rejoué sur Kubernetes.
- **Commandes OpenShift du guide**, avec `oc` et `skopeo` imités : réussies.
- **Pas rejoué sur cette image** : la mise à jour depuis la 1.0.1 et depuis les versions d’avant la 1.0.0 ; plusieurs pods à 120 personnes, avec des pannes provoquées. Faits sur la 1.0.2 ou avant.
- **Suivi des réponses du serveur**, nouveau : pas essayé derrière un vrai routeur OpenShift, ni sur une liaison de moins de 11 Ko/s environ, où une grosse lecture pourrait être coupée.
- **Relecture de sécurité** : par des agents, dans le code seulement. **Une relecture humaine reste à faire.**

**Jamais essayés** : cette version sur un vrai Docker Desktop, un vrai OpenShift, un vrai processeur trop ancien, un vrai Safari ou un vrai téléphone.
