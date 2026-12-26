# Plan technique et revue des risques

Option réversible sur Linux, même nœud, même utilisateur et disque privé SQLite WAL. Pas de changement des rôles, des cookies ou des données métier. Les deux versions peuvent avoir une connexion SQLite, mais une seule doit accepter de nouvelles opérations de collaboration. Les droits, les regroupements et la présentation dépendent d’un processus en mémoire. Un partage aléatoire du trafic ne suffit donc pas.

Séquence envisagée pour la bascule

1. Vérifier le contrat physique sur une référence en mémoire, la configuration, les ressources et la lecture de la base. Garder les migrations hors du démarrage concurrent.
2. Identifier le processus actif dans une base de coordination locale distincte. Préparer une socket Unix privée. Fermer l’admission pendant le transfert, mettre les connexions en attente, vider les requêtes, vider les lots et déconnecter les sockets avec le code de redémarrage.
3. Transférer les flux OIDC éphémères sous enveloppe authentifiée liée au fournisseur. Aucune persistance du paquet. Le protocole 2 vérifie la configuration du candidat, dont la preuve de compatibilité OIDC, avant de drainer. Le destinataire explicitement validé devient le seul actif par mise à jour conditionnelle. En cas d’échec avant ce point restaurer l’ancien processus.
4. Relayer les nouvelles connexions de l’ancien point d’entrée vers la nouvelle instance jusqu’à retrait par l’orchestrateur. Conserver l’adresse réseau sans accepter d’en-tête supplémentaire depuis Internet. Borner les attentes, ne jamais répéter une requête HTTP déjà envoyée.

Aucun engagement de haute disponibilité en cas de perte du nœud ou du disque. Écarter les appels de groupe du premier périmètre. Revue indépendante et contrôle de sécurité avant toute qualification partagée. Les essais utilisent exclusivement des données synthétiques.
