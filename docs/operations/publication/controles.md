## Contrôles de cette version

**Parcours automatiques dans le navigateur** ([passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/52303374607), verte au second essai) :

| Moteur | Réussis | Non joués |
|---|---|---|
| Chromium, celui de Chrome et d’Edge | 3 200 | 3 |
| Firefox | 3 160 | 43 |
| WebKit, celui de Safari | 3 162 | 41 |

- **Le rouge du premier essai**, sous WebKit : une case décochée avec Espace, puis un texte tapé aussitôt. La page a cru la cellule changée par quelqu’un d’autre, et a gardé le texte dans le champ. Rejoué sur la 1.0.3 : même défaut, aussi souvent. Il est dans les défauts connus. Seul ce lot a été relancé, sur le même commit, sans rien y changer.
- **À plusieurs, réseau malmené**, sur ce commit : 23 parties à deux ou quatre pages et deux pods, avec lenteurs, coupures et serveurs figés ou arrêtés, dont 3 où un pod est en 1.0.3. Aucune écriture perdue ni doublée. **Les parties d’avant ont trouvé cinq défauts**, corrigés, avec un essai pour chacun ; leurs graines sont rejouées ici.
- **Gestes au hasard**, sur ce commit : 15 parcours de 80 gestes. Un écart, le même qu’en 1.0.3 : « Annuler » ne rend pas la hauteur d’un texte importé avec une hauteur impossible.

**Essais du serveur**, sur un vrai PostgreSQL : 4 080 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas.

**Scripts d’installation, sur un vrai Windows**, PowerShell 5.1 et 7, avec Docker et Kubernetes imités : ligne à coller, installation, mise à jour, retour, somme fausse refusée, processeur trop ancien, effacement de l’ancien nom : réussis.

**Image et ZIP de cette version**, construits par la [CI du dépôt](https://github.com/jpfroud/canevif/actions/runs/52313389692), joués sous Linux, avec PowerShell 7 et un Kubernetes jetable qui imite celui de Docker Desktop. L’adresse de GitHub y est remplacée par un serveur local : la page n’existait pas encore.

| Essai, avec les vrais ZIP | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| Depuis la 1.0.3 : `-MettreAJour`, et ligne à coller | Réussis | Réussis | Réussis |
| Depuis la 1.0.2 : `-MettreAJour` | Réussi | Réussi | Réussi |
| Depuis la 1.0.2 : ligne à coller | Réussi | Pas rejoué | Pas rejoué |
| Depuis la 1.0.0 : `-MettreAJour` | Réussi | Réussi | Pas rejoué |
| Chaque fois : retour, nouvelle mise à jour, puis version suivante | Réussis | Réussis | Réussis |
| Comptes, tableaux, jetons et liens visiteurs d’avant | Gardés | Gardés | Gardés |
| Plus longue coupure | 21 à 24 secondes | 7 à 28 secondes | Aucune : 0,3 s d’attente au plus |

- **Chacun se reconnecte une fois en HTTPS** : vu dans tous ces essais, avec Docker comme avec Kubernetes. À plusieurs pods, une seule fois ici ; deux sont possibles. Les scripts d’essai se reconnectent maintenant comme une personne, et comptent ces reconnexions. Deux premiers essais à plusieurs pods avaient échoué sur ce seul point : le script se croyait encore connecté. Corrigé, puis rejoués.
- **Page laissée ouverte pendant la mise à jour**, puis pendant le retour, entre les images de la 1.0.3 et de la 1.0.4 : elle demande de se reconnecter, puis reprend sans être rechargée. Les déplacements se voient chez l’autre personne.
- **Page d’une version, serveur de l’autre**, dans les deux sens, et deux pods de versions différentes : ce qui est fait pendant l’arrêt s’enregistre, série privée de 60 post-it comprise. Fait sur un état un peu plus ancien du code.
- **Clic droit**, avec la vraie image : la place qui figeait la 1.0.0 et d’autres tirées au sort. Aucune page figée.
- **Image** : démarrage sans privilège et en lecture seule ; sauvegarde rendue ; installation neuve avec Docker, HTTPS, lien visiteur, IA imitée et administration générale.
- **Failles**, base du 28 décembre 2026 : aucune critique, une haute, CVE-2026-146838, acceptée par le propriétaire du projet jusqu’au 24 mars 2027 ; aucune de Node.js 24.24.0 d’après OSV ; aucun secret. L’image de PostgreSQL ne fait pas partie du paquet ; elle est celle de la 1.0.3, avec ses 18 failles acceptées au [registre](https://github.com/jpfroud/canevif/blob/314df6d0131a8d0e63ef72b161cf83aa1b09d454/docs/security/controls.md).
- **120 personnes qui écrivent ensemble**, sur un seul serveur de quatre cœurs, sur un état un peu plus ancien du code : 66 172 et 66 415 modifications, aucune perdue. Délai médian de 1,5 à 3 secondes, comme avec la 1.0.3 sur la même machine.
- **110 visiteurs qui écrivent tous**, avec 20 membres sur 1 000 objets : arrêts du serveur jusqu’à 390 millisecondes, contre 1 396 avec la 1.0.3.
- **Une vraie 1.0.3 en ligne, sur un vrai Windows** : [la ligne à coller](https://github.com/jpfroud/canevif/actions/runs/52250633130) télécharge, vérifie et décompresse, PowerShell 5.1 et 7. **Une mise à jour entière sous Windows n’a pas été jouée.**
- **Pas rejoué sur cette image** : la mise à jour depuis la 1.0.1 et depuis les versions d’avant la 1.0.0 ; depuis la 1.0.0 à plusieurs pods ; les commandes OpenShift du guide ; plusieurs pods à 120 personnes avec des pannes provoquées.
- **Relecture de sécurité** : par des agents, dans le code seulement. La toute dernière correction, sur l’envoi des textes et le départ de la page, n’a pas été relue. **Une relecture humaine reste à faire.**

**Jamais essayés** : cette version sur un vrai Docker Desktop, un vrai OpenShift, un vrai processeur trop ancien, un vrai Safari ou un vrai téléphone.
