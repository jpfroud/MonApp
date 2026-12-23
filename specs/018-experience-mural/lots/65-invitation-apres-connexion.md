# Lot 65 · Une invitation survit à la connexion d’entreprise

**But.** Une personne invitée ouvre son lien, se connecte avec le SSO de l’organisation et arrive à l’invitation, sans revenir chercher le lien dans son courriel. C’est la plus grosse gêne d’entrée relevée au [lot 61](61-recette-a-plusieurs.md), pour une organisation « en mode sso avec des centaines / milliers d’utilisateurs ». Tâche T80.

1. **Tableau, espace, salon** : après la connexion, la page revient à l’écran de l’invitation, avec son nom et son rôle. La personne confirme ; rien n’est accepté tout seul.
2. **Même chose** après un mot de passe, une création de compte, une session expirée et la connexion automatique.
3. **Annuler** la connexion, fermer l’onglet, se déconnecter ou se connecter avec un autre compte : l’invitation ne se rejoue pas à l’insu de la personne.
4. **Message clair** si l’adresse du compte n’est pas celle de l’invitation, si elle a expiré ou déjà servi.

**Règle gardée** ([installation SSO](../../../docs/operations/sso-installation.md)) : le lien et son jeton ne passent jamais par le fournisseur d’identité, ni dans l’adresse de retour, ni dans `state`, ni dans un journal, ni dans un en-tête `Referer`. Ils restent dans l’onglet qui a ouvert le lien, pour une durée courte, et s’effacent dès qu’ils ont servi. Voir d’abord ce que fait déjà `src/sharing/board-sign-in.ts`.

**Droits inchangés** : l’adresse, la durée, l’usage unique et la règle SSO de l’espace sont toujours vérifiés par le serveur à l’acceptation. Aucun changement de schéma. Relecture par `enterprise-security-reviewer`. Mettre à jour le guide SSO, étape 4.

## Résultat

## Décisions prises en autonomie

- **Reprendre l’invitation dans le même onglet**, choix de la session parente, 23 décembre 2026, plutôt que garder « rouvrir le lien » : la règle de sécurité écrite porte sur la transmission au fournisseur, qui reste interdite. Retour en arrière : retirer la reprise ; le lien d’origine marche toujours.
