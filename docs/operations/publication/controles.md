## Contrôles de cette version

**Parcours automatiques dans le navigateur** ([passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/52771319046)), verte du premier coup, en vingt-sept parties.


| Moteur | Réussis | Non joués |
|---|---|---|
| Chromium, celui de Chrome et d’Edge | 3 901 | 3 |
| Firefox | 3 858 | 46 |
| WebKit, celui de Safari | 3 862 | 42 |

- **À plusieurs, réseau malmené** : 6 parties à plusieurs pages et deux pods, avec lenteurs, coupures et serveurs figés ou arrêtés, dont 3 où un pod est en 1.0.8. Aucune écriture perdue ni doublée. Jouées sur ce commit.
- **Gestes au hasard** : 12 parcours de 100 gestes, sur ce commit ; 11 sans écart. Le douzième montre un défaut présent aussi dans la 1.0.8, sans perte et non corrigé : dans une carte mentale, annuler un long texte qui avait écarté les nœuds voisins, puis pousser la sélection au même instant, les laisse écartés.

**Essais du serveur**, sur un vrai PostgreSQL : 4 524 réussis, dont un rejoué seul : à plusieurs pods, une écriture y a attendu 10,9 secondes pour 10 permises, l’ordinateur étant chargé par toute la suite ; rien de perdu, et trois passages seuls réussis. 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas.

**Scripts d’installation, sur un vrai Windows**, PowerShell 5.1 et 7, avec Docker et Kubernetes imités : réussis.

**Image et ZIP de ce commit**, bâtis deux fois, ici et par la [CI du dépôt](https://github.com/jpfroud/canevif/actions/runs/52783906048) : même contenu, sauf quatre fichiers de suivi de la construction et des droits de lecture. Joués sous Linux, avec PowerShell 7 et un Kubernetes jetable à trois nœuds, qui imite celui de Docker Desktop. L’adresse de GitHub y est remplacée par un serveur local : la page n’existait pas encore.

| Essai, avec les vrais ZIP | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| Depuis la 1.0.8 | Réussi, par `-MettreAJour` et par la ligne à coller | Réussi | Réussi |
| Depuis la 1.0.7, la 1.0.6 et la 1.0.5 | Réussi, par `-MettreAJour` | Pas joué | Pas joué |
| Depuis la 1.0.0 | Réussi, par `-MettreAJour` | Pas joué | Pas joué |
| Chaque fois : retour, puis nouvelle mise à jour | Réussis | Réussis | Réussis |
| Les 229 tables de la base, comparées à chaque passage | Pas comparées | Identiques | Pas comparées |
| Réglage des membres, après retour et nouvelle mise à jour | Pas joué | Gardé | Pas joué |
| Plus longue coupure | Pas mesurée | 9,9 secondes ; 11,4 s sans réponse au plus | Aucune : 0,2 s d’attente au plus |

- **Docker, jetons et liens visiteurs d’avant** : ils ouvrent encore après la mise à jour, puis après la version suivante.
- **Docker, PowerShell tué pendant la mise à jour** : à chacune des 21 commandes, la même commande relancée finit la mise à jour, données gardées.
- **Reconnexion** : aucune depuis la 1.0.4. Une fois depuis la 1.0.3 ou avant, en HTTPS.
- **Page d’une version, serveur de l’autre**, dans les deux sens avec la 1.0.8, page jamais rechargée : les gestes s’enregistrent et les deux pages montrent la même chose.
- **Image** : démarrage sans privilège et en lecture seule ; sauvegarde rendue ; installation neuve avec Docker, HTTPS, lien visiteur, IA imitée et administration générale ; script de mise à jour Linux.
- **Failles**, base du 29 décembre 2026 : aucune critique, une haute, CVE-2026-146838, acceptée par le propriétaire du projet jusqu’au 24 mars 2027 ; aucune de Node.js 24.24.0 d’après OSV, relu le 30 décembre ; aucun secret. L’image de PostgreSQL ne fait pas partie du paquet ; elle est celle de la 1.0.8, avec ses 19 failles hautes ou critiques, toutes acceptées au [registre](https://github.com/jpfroud/canevif/blob/d4cbfc239539060bbc8c7ff73f450a2c4a53910c/docs/security/controls.md) (EXC-07 à EXC-09).
- **120 personnes qui écrivent ensemble** : pas remesuré. Avec la 1.0.8, sur 5 000 objets : 95 % des écritures confirmées en 154 à 165 millisecondes.
- **Pas rejoué sur cette version** : la copie de 6 000 objets coupée net ; la ligne à coller avec Kubernetes ; la mise à jour depuis la 1.0.1 à la 1.0.4 et les versions d’avant la 1.0.0 ; une vraie mise à jour entière sous Windows.
- **Relecture de sécurité** : par des agents, dans le code seulement. **Une relecture humaine reste à faire.**

**Jamais essayés** : cette version sur un vrai Docker Desktop, un vrai OpenShift, un cluster de plusieurs vraies machines, un vrai processeur trop ancien, un vrai Safari ou un vrai téléphone.
