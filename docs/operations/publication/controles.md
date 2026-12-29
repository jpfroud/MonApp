## Contrôles de cette version

**Parcours automatiques dans le navigateur** ([passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/52414734045), verte au premier essai) :

| Moteur | Réussis | Non joués |
|---|---|---|
| Chromium, celui de Chrome et d’Edge | 3 492 | 3 |
| Firefox | 3 449 | 46 |
| WebKit, celui de Safari | 3 453 | 42 |

- **À plusieurs, réseau malmené**, sur un état du code un peu plus ancien : 13 parties à plusieurs pages et deux pods, avec lenteurs, coupures et serveurs figés ou arrêtés, dont 3 où un pod est en 1.0.4. Aucune écriture perdue ni doublée.
- **Gestes au hasard**, sur le même état : 12 parcours de 60 gestes. Un écart, le même qu’en 1.0.4 : « Annuler » ne rend pas la hauteur d’un texte importé avec une hauteur impossible.

**Essais du serveur**, sur un vrai PostgreSQL : 4 191 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas.

**Scripts d’installation, sur un vrai Windows**, PowerShell 5.1 et 7, avec Docker et Kubernetes imités : réussis.

**Image et ZIP de ce commit**, bâtis deux fois, ici et par la [CI du dépôt](https://github.com/jpfroud/canevif/actions/runs/52427783753) : même contenu, sauf quatre fichiers de suivi de la construction. Joués sous Linux, avec PowerShell 7 et un Kubernetes jetable à trois nœuds, qui imite celui de Docker Desktop. L’adresse de GitHub y est remplacée par un serveur local : la page n’existait pas encore.

| Essai, avec les vrais ZIP | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| Depuis la 1.0.4 : `-MettreAJour`, et ligne à coller avec Docker | Réussi | Réussi | Réussi |
| Depuis la 1.0.3 et la 1.0.0 : `-MettreAJour`, sur un état un peu plus ancien du code | Réussi | Réussi | Réussi |
| Chaque fois : retour, nouvelle mise à jour, puis version suivante | Réussis | Réussis | Réussis |
| Copie de 6 000 objets coupée net, puis retour ; Docker et un pod sur un état un peu plus ancien du code | Réussi | Réussi | Réussi |
| Comptes, tableaux, jetons et liens visiteurs d’avant | Gardés | Gardés | Gardés |
| Plus longue coupure | Pas mesurée | 8 secondes | Aucune : 0,3 s d’attente au plus |

- **Coupure à un pod** : 7 à 8 secondes, mesurées par une demande neuve deux fois par seconde. Une demande partie à l’instant de l’arrêt peut rester sans réponse plus longtemps : 39 à 72 secondes dans trois essais. La vraie 1.0.4 fait de même, 134 secondes une fois sur huit redémarrages. Cause non établie ; le cluster simulé est soupçonné.
- **Reconnexion** : aucune depuis la 1.0.4. Une fois depuis la 1.0.3, en HTTPS.
- **Page d’une version, serveur de l’autre**, dans les deux sens, et deux pods de versions différentes : ce qui est fait pendant l’arrêt s’enregistre, série privée de 60 post-it comprise. Fait sur un état un peu plus ancien du code.
- **Image** : démarrage sans privilège et en lecture seule ; sauvegarde rendue ; installation neuve avec Docker, HTTPS, lien visiteur, IA imitée et administration générale.
- **Failles**, base du 28 décembre 2026 : aucune critique, une haute, CVE-2026-146838, acceptée par le propriétaire du projet jusqu’au 24 mars 2027 ; aucune de Node.js 24.24.0 d’après OSV ; aucun secret. L’image de PostgreSQL ne fait pas partie du paquet ; elle est celle de la 1.0.4, avec ses 18 failles acceptées au [registre](https://github.com/jpfroud/canevif/blob/1fe58579aa3d0f75423d3117e6f232dccaa339e1/docs/security/controls.md).
- **120 personnes qui écrivent ensemble** sur 5 000 objets, sur un seul serveur de quatre cœurs, sur un état un peu plus ancien du code : 95 % des écritures confirmées en 139 millisecondes, 140 avec la 1.0.4 sur la même machine.
- **Pas rejoué sur cette image** : la ligne à coller avec Kubernetes ; la mise à jour depuis la 1.0.2, la 1.0.1 et les versions d’avant la 1.0.0 ; les commandes OpenShift du guide ; une vraie mise à jour entière sous Windows.
- **Relecture de sécurité** : par des agents, dans le code seulement. **Une relecture humaine reste à faire.**

**Jamais essayés** : cette version sur un vrai Docker Desktop, un vrai OpenShift, un cluster de plusieurs vraies machines, un vrai processeur trop ancien, un vrai Safari ou un vrai téléphone.
