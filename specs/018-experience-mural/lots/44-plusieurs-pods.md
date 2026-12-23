# Lot 44 · Plusieurs pods, ajoutés ou retirés sans couper personne

**But.** Ajouter ou retirer des pods pendant que les gens travaillent, pour une organisation de 45 000 personnes. Demande du propriétaire, 23 décembre 2026 : « Je ne peux pas anticiper le succès de l’application, mais l’État de Genève, c’est 45 000 personnes. Donc peut-être faut prévoir beaucoup plus que ce que j’annonce là. Et gérer le fait que le multipod puisse permettre de dimensionner en live. » Tâche T59.

**Cible, hypothèse à confirmer :** 45 000 comptes, 3 000 personnes connectées en même temps (environ une sur quinze), 500 tableaux ouverts, 120 éditeurs sur un même tableau, 200 000 tableaux. Un pod peut disparaître à tout moment sans perdre une modification confirmée.

## Point de départ, relevé dans le code le 23 décembre

- La base est un fichier SQLite sur un volume privé, un seul écrivain. Le modèle OpenShift fixe un réplica ; la bascule à deux versions impose le même nœud et le même volume. Aucun second pod ne peut donc partager la charge aujourd’hui.
- L’accès aux données est synchrone : 113 fichiers du serveur sur 238 contiennent du SQL, 767 requêtes préparées, 184 tables, 146 déclencheurs, 530 usages de fonctions JSON de SQLite.
- Le direct d’un tableau (présence, laser, minuteur, réactions, file des opérations) vit en mémoire dans `server/live.mjs`.
- Des tâches de fond supposent un seul processus : versions automatiques, purge, classement, annuaire.

## Tranche 1 · Étude et maquette, sans toucher à l’application

1. **Comparer trois voies**, sur preuves :
   - **A. PostgreSQL**, plus un canal entre pods (LISTEN/NOTIFY ou Redis), tout pod pouvant servir tout tableau ;
   - **B. Répartition par tableau** : chaque tableau ouvert appartient à un seul pod à la fois, par un bail ; les autres pods lui relaient les connexions ; données communes dans PostgreSQL ;
   - **C. SQLite conservé**, pods sans état devant un seul écrivain.
   Pour chacune : ce qu’on gagne, le plafond, ce qui se passe quand un pod meurt au milieu d’un geste, ce que l’exploitation doit fournir, l’effort en fichiers touchés, le retour en arrière.
2. **Mesurer le plafond d’un seul pod**, avec le lot 43 : à quel nombre de personnes la voie la plus simple cesse de suffire.
3. **Maquette** de la voie recommandée, dans `experiments/` ou un dossier à part : ouvrir un tableau sur deux pods, écrire à 120, en ajouter un troisième, en tuer un ; aucune opération confirmée perdue, ordre des révisions conservé, droit retiré appliqué partout en moins d’une seconde. PostgreSQL jetable, installé dans la session.
4. **Écrire l’ADR 0005 proposé** et le plan de passage : ordre des tranches, comment garder SQLite pour une petite installation ou l’abandonner, reprise des données existantes, sauvegarde, droits du compte de base, secrets, ce que les essais actuels couvrent. Relecture par `enterprise-reviewer` puis `enterprise-security-reviewer`.

## Tranche 2 · Réalisation

Après les lots fonctionnels et l’accord humain sur l’ADR : `AGENTS.md` demande un plan et une validation explicites pour un changement de stockage. Elle touche une centaine de fichiers : la mener pendant que six lots écrivent dans les mêmes ferait perdre du travail à tous. D’ici là, tout code nouveau garde ses requêtes dans son module, sans état durable en mémoire du processus.

## Garde-fous

Aucune migration de données réelles, aucun déploiement, aucun service payant. Une mesure faite dans la session ne vaut pas mesure sur l’OpenShift du propriétaire.

## Décisions prises en autonomie

## Reste à faire
