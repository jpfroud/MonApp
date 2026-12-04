# Arbitrages de conception

## Séparer les autorités du tableau

Les visiteurs Mural peuvent consulter ou modifier un seul tableau selon le partage et la politique applicables. Un visiteur n’invite pas d’autres collaborateurs. Canevif reprend ce périmètre fonctionnel. [Référence](https://support.mural.co/s/article/introduction-to-collaborator-types)

Le socket membre appelle `auth.readSession` et reçoit les capacités d’un compte. Le journal des opérations des membres impose une clé étrangère vers `users`. Un compte technique par invité élargirait les surfaces autorisées et l’attribution au propriétaire fausserait l’historique. Choisir une session visiteur distincte et une famille d’autorisations de tableau explicites. Le journal visiteur s’ajoute à celui des membres, avec une seule révision de tableau par commit. [Socket membre](../../server/live.mjs) · [Stockage](../../server/store.mjs)

## Partager les règles de scène

Réutiliser les validations de géométrie, de génération, de verrou et les écritures de scène existantes, en séparant la persistance de la mutation et son attribution. La contribution par jeton de note montre la gestion du rejeu et l’autorisation dans une transaction. Sa portée, son format et son attribution actuels restent propres à cette intégration. Le parcours humain doit gérer un double-clic avec une note initiale vide, la saisie et le déplacement avec un identifiant stable. [Jetons de note](../../server/board-note-grants.mjs)

La lecture visiteur récupère actuellement un instantané conditionnel toutes les dix secondes. Pour la contribution, un canal de projection HTTPS/WSS informe immédiatement le navigateur même pendant le travail d’un autre éditeur. Le premier transport peut pousser une invalidation de révision bornée avec rattrapage conditionnel. Les deltas projetés et la recette de charge décident de la qualification de l’atelier mixte. Les écritures et les diffusions utilisent le même commit durable. [Lecture visiteur](../../src/VisitorBoard.tsx)

## Reprendre la politique d’organisation sans partager sa portée

La politique des activités déjà en place montre comment versionner l’autorisation, tenir compte du placement, de la classification héritée et du SSO et invalider les droits lorsqu’ils changent. La politique de contribution possède son propre réglage et ses propres sessions. Une organisation n’autorise pas implicitement l’accès au tableau lorsqu’elle autorise l’accès à une activité. [Audience d’activité](../../server/organization-activity-audience.mjs)
