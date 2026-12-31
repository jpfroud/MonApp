## Contrôles de cette version

**Parcours automatiques dans le navigateur** ([passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/53018559787)), verte. Deux travaux ont échoué une fois, puis réussi sur le même commit, sans aucun changement :

- **Un visiteur guidé après une coupure**, Firefox : il est resté guidé alors que l’animateur libérait les vues. Cause non établie ; rejoué cinq fois à part, réussi.
- **Une longue file d’écritures, serveur figé**, WebKit : défaut de l’essai, qui dure trop sur une machine lente.

| Moteur | Réussis | Non joués |
|---|---|---|
| Chromium, celui de Chrome et d’Edge | 3 955 | 3 |
| Firefox | 3 912 | 46 |
| WebKit, celui de Safari | 3 916 | 42 |

**Essais du serveur**, sur un vrai PostgreSQL, dans la même passe : 4 588 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas.

**Scripts d’installation, sur un vrai Windows**, PowerShell 5.1 et 7, avec Docker et Kubernetes imités : réussis, un autre programme tenant les fichiers à peine écrits.

**Reprise d’un tableau de Mural** : un seul vrai export essayé, sans image, flèche ni objet tourné, sous Chromium. Tous ses textes sont visibles, à leur place. Le reste vient de PDF inventés, dont des fichiers faits pour figer la page.

**Modèles** : les 118 s’ouvrent, changent de titre et s’exportent sous les trois moteurs, dans les deux langues. L’anglais n’a pas été relu par une personne dont c’est la langue.

**Image et ZIP de ce commit** : image bâtie par la [CI du dépôt](https://github.com/jpfroud/canevif/actions/runs/53020692345). Joués sous Linux, avec PowerShell 7 et un Kubernetes jetable à trois nœuds, qui imite celui de Docker Desktop. L’adresse de GitHub y est remplacée par un serveur local : la page n’existait pas encore.

| Essai, avec les vrais ZIP | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| Depuis la 1.0.10 et la 1.0.9 | Réussi, par `-MettreAJour` et par la ligne à coller | Réussi, par la ligne à coller | Réussi, par la ligne à coller |
| Retour, puis nouvelle mise à jour | Réussis | Réussis | Réussis |
| Plus longue attente sans réponse, mise à jour et retour | Pas mesurée | 10 à 17 secondes | 0,2 seconde, aucune demande refusée |

- **À un pod**, le passage vers une version suivante inventée a laissé jusqu’à 71 secondes sans réponse, une fois ; 47 secondes l’autre fois.
- **Jetons et liens visiteurs d’avant** : ils ouvrent encore après la mise à jour, puis après la version suivante.
- **Reconnexion** : aucune depuis la 1.0.4. Une fois depuis la 1.0.3 ou avant, en HTTPS.
- **Image** : démarrage sans privilège et en lecture seule ; sauvegarde rendue ; installation neuve avec Docker ; script de mise à jour Linux.
- **Failles**, base du 31 décembre 2026 : aucune critique, une haute, CVE-2026-146838, acceptée par le propriétaire du projet jusqu’au 24 mars 2027 ; aucune de Node.js 24.24.0 d’après OSV ; aucun secret. OSV ne signale pas CVE-2026-159452 pour Node.js, dont la bibliothèque SQLite est pourtant concernée : le propriétaire l’accepte (EXC-11). L’image de PostgreSQL ne fait pas partie du paquet ; elle est celle de la 1.0.10, avec 20 failles hautes ou critiques, toutes acceptées au [registre](https://github.com/jpfroud/canevif/blob/38c98ceca596a583e8ea04de9acdbc701e7f6522/docs/security/controls.md) (EXC-07 à EXC-10).
- **Pas rejoué sur cette version** : mise à jour depuis la 1.0.8 et les versions d’avant ; les 229 tables comparées ; réseau malmené au-delà de ce que joue la CI, gestes au hasard, pages et serveurs de deux versions ; 120 personnes qui écrivent ensemble ; PowerShell tué à chaque commande de la mise à jour ; HTTPS et lien visiteur en installation neuve ; une vraie mise à jour entière sous Windows. Le schéma de la base et les échanges entre pages sont ceux de la 1.0.9.
- **Relecture de sécurité** : par des agents, dans le code seulement. **Une relecture humaine reste à faire.**

**Jamais essayés** : cette version sur un vrai Docker Desktop, un vrai OpenShift, un cluster de plusieurs vraies machines, un vrai processeur trop ancien, un vrai Safari ou un vrai téléphone.
