## Contrôles de cette version

**Parcours automatiques dans le navigateur** ([passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/52535227202), verte au premier essai) :

| Moteur | Réussis | Non joués |
|---|---|---|
| Chromium, celui de Chrome et d’Edge | 3 817 | 3 |
| Firefox | 3 774 | 46 |
| WebKit, celui de Safari | 3 778 | 42 |

- **À plusieurs, réseau malmené**, sur un état du code un peu plus ancien : 11 parties à plusieurs pages et deux pods, avec lenteurs, coupures et serveurs figés ou arrêtés, dont 6 où un pod est en 1.0.5. Aucune écriture perdue ni doublée.
- **Gestes au hasard**, sur le même état : 20 parcours de 100 gestes, sans écart.

**Essais du serveur**, sur un vrai PostgreSQL : 4 466 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas.

**Scripts d’installation, sur un vrai Windows**, PowerShell 5.1 et 7, avec Docker et Kubernetes imités : réussis.

**Image et ZIP de ce commit**, bâtis deux fois, ici et par la [CI du dépôt](https://github.com/jpfroud/canevif/actions/runs/52545378989) : même contenu, sauf quatre fichiers de suivi de la construction. Joués sous Linux, avec PowerShell 7 et un Kubernetes jetable à trois nœuds, qui imite celui de Docker Desktop. L’adresse de GitHub y est remplacée par un serveur local : la page n’existait pas encore.

| Essai, avec les vrais ZIP | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| Depuis la 1.0.5 | Réussi, par `-MettreAJour` et par la ligne à coller | Pas joué | Réussi |
| Depuis la 1.0.4 | Réussi, par `-MettreAJour` | Réussi, sur un état un peu plus ancien du code | Pas joué |
| Depuis la 1.0.0 | Réussi, par `-MettreAJour` | Réussi | Pas joué |
| Chaque fois : retour, puis nouvelle mise à jour | Réussis | Réussis | Réussis |
| Copie de 6 000 objets coupée net, cinq fois, puis retour | Pas joué | Copie entière ou absente | Copie entière ou absente |
| Les 229 tables de la base, comparées à chaque passage | Pas comparées | Identiques | Identiques |
| Réglage neuf des membres, après retour et nouvelle mise à jour | Pas joué | Gardé | Gardé |
| Plus longue coupure | Pas mesurée | 9,5 secondes | Aucune : 0,1 s d’attente au plus |

- **Docker, jetons et liens visiteurs d’avant** : ils ouvrent encore après la mise à jour, puis après la version suivante.
- **Docker, PowerShell tué pendant la mise à jour** : à chacune des 21 commandes, la même commande relancée finit la mise à jour, données gardées. Le fichier est celui de la 1.0.5, au numéro de version près.
- **Reconnexion** : aucune depuis la 1.0.4. Une fois depuis la 1.0.3 ou avant, en HTTPS.
- **Page d’une version, serveur de l’autre**, dans les deux sens, page jamais rechargée : les gestes s’enregistrent et les deux pages montrent la même chose.
- **Image** : démarrage sans privilège et en lecture seule ; sauvegarde rendue ; installation neuve avec Docker, HTTPS, lien visiteur, IA imitée et administration générale ; script de mise à jour Linux ; commandes OpenShift du guide, avec un cluster imité.
- **Failles**, base du 29 décembre 2026 : aucune critique, une haute, CVE-2026-146838, acceptée par le propriétaire du projet jusqu’au 24 mars 2027 ; aucune de Node.js 24.24.0 d’après OSV ; aucun secret. L’image de PostgreSQL ne fait pas partie du paquet ; elle est celle de la 1.0.5, la plus récente de son éditeur, avec ses 18 failles acceptées au [registre](https://github.com/jpfroud/canevif/blob/678fa2ee54f794a65148c0d009845370fd91c9f1/docs/security/controls.md) et une de plus, publiée le 27 décembre 2026 dans `vim`, CVE-2026-160591, acceptée elle aussi par le propriétaire du projet ([EXC-09](https://github.com/jpfroud/canevif/blob/main/docs/security/controls.md#exceptions)).
- **120 personnes qui écrivent ensemble** sur 5 000 objets, sur un seul serveur de quatre cœurs, sur un état un peu plus ancien du code, trois mesures par version en alternance : 95 % des écritures confirmées en 156 à 181 millisecondes, 169 à 199 avec la 1.0.5 sur la même machine.
- **Pas rejoué sur cette image** : la ligne à coller avec Kubernetes ; la mise à jour depuis la 1.0.1, la 1.0.2, la 1.0.3 et les versions d’avant la 1.0.0 ; une vraie mise à jour entière sous Windows.
- **Relecture de sécurité** : par des agents, dans le code seulement. **Une relecture humaine reste à faire.**

**Jamais essayés** : cette version sur un vrai Docker Desktop, un vrai OpenShift, un cluster de plusieurs vraies machines, un vrai processeur trop ancien, un vrai Safari ou un vrai téléphone.
