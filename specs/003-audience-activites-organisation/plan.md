# Plan technique

La politique est une entrée SQLite par organisation avec activation explicite et version monotone. Son édition passe par une route dédiée de propriétaire avec compte identifié, session vivante et contrôle SSO. Une désactivation retire les invitations de cette organisation dans la même transaction. L’événement d’audit contient seulement le sujet et l’action nécessaires.

Chaque invitation d’organisation reçoit un enregistrement associé à son identifiant, la session de l’émetteur, l’organisation, l’espace, la version de politique et les versions utilisées pour déléguer des données sous classification. Le garde utilise l’éligibilité de la classification et son plancher existant. Le registre SSO est relu sans modifier son schéma ni ajouter de déclencheur sur ses tables. Une entrée active interdit l’exposition aux invités. Une apparition inattendue du registre en cours de processus suspend cette fonctionnalité pour l’organisation jusqu’au démarrage validé. Les codes personnels utilisent leurs chemins existants.

Dans la transaction de lecture ou d’écriture, le serveur revalide les métadonnées et le droit du propriétaire quand l’invitation appartient à l’organisation. Le code, le cookie `__Host-canevif_activity` et l’en-tête de portée continuent à délimiter strictement l’audience. L’invité reçoit la projection existante de l’activité. Les autres routes gardent leur accès membre. Le changement de rattachement d’un tableau retire la capacité et ses sessions. La perte d’une session émettrice rend la liaison invalide. Un nouveau code peut être émis lorsque les ancres sont de nouveau compatibles.

La vue organisation ajoute une carte repliable avec l’état et le choix explicite. Le tableau réutilise le contrôle d’invitation et sa page mobile. Le panneau affiche l’état de l’autorisation. Lorsqu’il est ouvert, il relit périodiquement les invitations d’organisation et efface un code qui ne correspond plus à la réponse serveur. Les notifications ne transportent aucun code.

## GSTACK REVIEW REPORT

| Revue | Décision |
| --- | --- |
| Plan d’ingénierie | Réutiliser le flux d’admission et la projection existants. Limiter les données additives au réglage et aux ancres de l’invitation. |
| SSO et classification | Réutiliser le contrat de délégation et laisser le registre SSO compatible avec le préparateur d’exploitation. Refus avant la projection et y compris avant HTTP 304. |
| Retour et charge | Contrôler le retour à l’ancien binaire sur le même SQLite. Relever le coût des résolutions supplémentaires avec 120 lectures avant qualification. |
