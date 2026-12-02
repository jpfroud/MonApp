# Plan technique

Réutiliser le formulaire et le transport HTTP des activités. Le même quiz garde les réponses, la version de bulletin, la correction et la clôture existantes. L’ouverture classée utilise une entrée interne du module des activités appelée depuis la transaction du classement. Un identifiant de quiz déjà connu ne peut devenir une manche. L’identifiant d’une manche reste réservé même si la politique existante détruit l’activité active, ce qui rend la préparation impropre à publier et permet un abandon explicite. L’accès invité reste sur sa route séparée.

La vue transporte l’UUID de présentation, le cadre et l’étape attendus. Le serveur lit l’état de projection en mémoire, vérifie l’animateur, puis compare le cadre à une génération racine et non omise dans SQLite. Le module du classement passe par les contrôles de session, de compte, de rôle et de SSO existants avant de projeter des données. La projection masquée, l’interlude et l’atelier privé ne donnent aucun accès à la route. Le rôle d’éditeur autorise la modération, indépendamment du contrôle de navigation. Un redémarrage conserve le classement et demande une nouvelle présentation commune.

SQLite ajoute trois tables liées au tableau. Une contrainte d’unicité impose une seule préparation par tableau. Lier une manche et ouvrir le quiz dans un même point atomique. Calculer à la publication par agrégat SQLite sur les 20 manches maximum, en ignorant les identités non inscrites et les manches étrangères. Figer les positions, rangs et scores, puis utiliser un index de position et une page de 25. Pour garder la réponse bornée même aux ex æquo, la page avance par position, sans modifier le rang. Les lignes publiées évitent les agrégations répétées. Aucune table existante n’est modifiée. Les clés étrangères suivent la suppression physique du tableau.

Le panneau d’atelier réutilise le formulaire de quiz et les contrôles d’activité existants. La présentation lit seulement le cadre courant et conserve les interactions du panneau au clavier. Une rotation de cadre ou de session démonte la vue et annule les requêtes. Les messages réseau et le calcul ne modifient ni la scène ni la collaboration du canevas.

## GSTACK REVIEW REPORT

| Review | Status | Findings |
| --- | --- | --- |
| plan-eng-review | Revue de conception exécutée | Réutilisation des bulletins. La route exige le contexte courant de projection. Les écritures classées passent par la même file et les mêmes savepoints que les activités. Les relectures des résultats sont indexées. |
| Choix du lot | Confirmé | Comptes membres, barème fixe, opt-in. Une manche supprimée est gardée comme conflit jusqu’à l’abandon et ne peut pas être remplacée sous le même identifiant. |
| Sécurité et compatibilité | À vérifier sur le diff | Vérifier les projections, SSO, les web sockets, le retour de l’ancienne version et les contraintes SQL. |
