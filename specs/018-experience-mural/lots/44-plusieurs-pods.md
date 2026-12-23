# Lot 44 · Plusieurs pods, ajoutés ou retirés sans couper personne

**But.** Ajouter ou retirer des pods pendant que les gens travaillent, pour une organisation de 45 000 personnes. Demande du propriétaire, 23 décembre 2026 : « Je ne peux pas anticiper le succès de l’application, mais l’État de Genève, c’est 45 000 personnes. Donc peut-être faut prévoir beaucoup plus que ce que j’annonce là. Et gérer le fait que le multipod puisse permettre de dimensionner en live. » Tâche T59.

**Cible, hypothèse à confirmer :** 45 000 comptes, 3 000 personnes connectées en même temps (environ une sur quinze), 500 tableaux ouverts, 120 éditeurs sur un même tableau, 200 000 tableaux. Un pod peut disparaître à tout moment sans perdre une modification confirmée.

## Point de départ, relevé dans le code le 23 décembre

- La base est un fichier SQLite sur un volume privé, un seul écrivain. Le modèle OpenShift fixe un réplica ; la bascule à deux versions impose le même nœud et le même volume. Aucun second pod ne peut donc partager la charge aujourd’hui.
- L’accès aux données est synchrone : 113 fichiers du serveur sur 238 contiennent du SQL, 767 requêtes préparées, 184 tables, 146 déclencheurs, 530 usages de fonctions JSON de SQLite.
- Le direct d’un tableau (présence, laser, minuteur, réactions, file des opérations) vit en mémoire dans `server/live.mjs`.
- Des tâches de fond supposent un seul processus : versions automatiques, purge, classement, annuaire.

## Cadre fixé par le propriétaire, 23 décembre

« À toi de prévoir dans les descripteurs OpenShift un pod PostgreSQL, un déploiement dédié pour ça aussi. On peut peut-être garder ça pour la fin. Pas besoin de partir sur quelque chose de très long alors que les fonctionnalités sont les plus importantes à faire. Peut-être ça c’est en dernier qu’il faut le faire. »

La base est donc **PostgreSQL**, dans son propre pod, livrée avec les descripteurs du projet : aucun service extérieur à demander. Le lot passe **en dernier**, après tous les lots fonctionnels et la recette. L’étude ouverte le 23 décembre a été arrêtée à cette demande ; elle n’avait rien produit.

## Mise à jour sans coupure, exigence du propriétaire, 23 décembre

« Une exigence, c’est aussi de pouvoir déployer une nouvelle version de l’application sans downtime en utilisant le mécanisme d’OpenShift qui le permette. »

**Déjà livré, à essayer sur un vrai cluster :** le mode roulant de [rolling.md](../../../docs/operations/rolling.md) emploie `RollingUpdate` ; le nouveau pod prend la main avant l’arrêt de l’ancien. Ses limites : même nœud, même volume, un seul réplica ; première mise en place en `Recreate` ; appels et certaines animations perdus à la bascule ; tout changement de structure de la base demande une maintenance ; les onglets ouverts gardent l’ancienne page.

**À tenir par ce lot :**

- Toute mise à jour ordinaire passe par `RollingUpdate`, `maxUnavailable: 0`, sonde de disponibilité, arrêt propre et `PodDisruptionBudget`, sur des nœuds différents, sans fenêtre.
- Un changement de structure se fait en deux livraisons : ajouter, puis retirer quand plus aucun pod ancien ne tourne. Deux versions qui se suivent travaillent ensemble sur la même base, dans les deux sens.
- Vote, minuteur, présentation, mode privé et saisie en cours survivent à la bascule. Un appel se rétablit seul ou l’annonce.
- Un onglet ouvert apprend qu’une version est parue et propose de recharger au bon moment, sans perdre une saisie.
- Preuve : une mise à jour et un retour pendant que des personnes écrivent, sans requête refusée ni modification confirmée perdue. Relever la durée de reconnexion.

La mise à jour de PostgreSQL lui-même coupe tant qu’il n’a qu’un pod : le dire.

## À faire, le moment venu

1. **ADR 0005, court** : PostgreSQL ; soit tout pod sert tout tableau avec un canal entre pods, soit chaque tableau ouvert appartient à un pod par un bail. Choisir sur une maquette : 120 éditeurs, un pod ajouté, un pod tué, aucune opération confirmée perdue, droit retiré appliqué partout. Plan de reprise et de sauvegarde. Le propriétaire valide avant la suite.
2. **Passage du stockage** par domaines, en tranches livrables, avec les essais existants comme filet ; outil de reprise d’une base SQLite vers PostgreSQL, essayé sur une copie de données d’essai.
3. **Descripteurs OpenShift** : PostgreSQL à part (StatefulSet ou Deployment à un réplica, volume, Service interne, Secret fourni par l’exploitation, sonde, ressources, règle réseau qui n’admet que Canevif, image fixée par son empreinte et compatible avec un UID arbitraire) ; Canevif à plusieurs réplicas, mise à jour progressive, montée et descente automatiques (HorizontalPodAutoscaler), arrêt propre qui rend ses tableaux. Sauvegarde et restauration essayées. Garder la possibilité d’un PostgreSQL externe par simple configuration.
4. **Dire la limite** : un seul pod PostgreSQL reste un point de coupure. Une base redondante est un choix d’exploitation, à documenter sans le construire.

D’ici là, tout code nouveau garde ses requêtes dans son module, sans état durable en mémoire du processus.

## Garde-fous

Aucune migration de données réelles, aucun déploiement, aucun service payant. Une mesure faite dans la session ne vaut pas mesure sur l’OpenShift du propriétaire.

## Décisions prises en autonomie

## Reste à faire
