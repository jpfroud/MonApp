# Déploiement continu de Canevif

Demande du responsable du 14 décembre 2026. Le mode habituel à une instance doit rester simple. En mode optionnel, deux binaires successifs peuvent ouvrir les mêmes données sur un disque local, sans fragmenter une salle ni imposer de reconnexion manuelle. L’ancienne instance doit pouvoir terminer les requêtes acceptées. L’entrée doit rester disponible pendant une mise à jour planifiée.

## Critères d’acceptation

1. Conserver les écritures concurrentes, leurs révisions et le rejeu par identifiant. Refuser les démarrages qui nécessitent une migration incompatible avant tout changement sur la base de production.
2. Sessions locales, invités et OIDC valides réutilisables, révocations respectées, callback déjà engagé transmissible sans rejouer un code.
3. Une seule salle active par tableau pendant le recouvrement. Vider les écritures puis demander une reconnexion, y compris si un reçu est encore attendu.
4. Conserver les fichiers Vite nommés par leur empreinte pour les onglets ouverts. Servir uniquement le HTML courant. Disponibilité vérifiée par une sonde distincte de la vie du processus.
5. Le démarrage d’une version refusée laisse le service initial accessible. Prévoir retour arrière et amorçage depuis la version 0acebfd. Ne pas imposer un service externe.
