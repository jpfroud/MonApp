# Lot 65 · Une invitation survit à la connexion d’entreprise

**But.** Une personne invitée ouvre son lien, se connecte avec le SSO de l’organisation et arrive à l’invitation, sans revenir chercher le lien dans son courriel. C’est la plus grosse gêne d’entrée relevée au [lot 61](61-recette-a-plusieurs.md), pour une organisation « en mode sso avec des centaines / milliers d’utilisateurs ». Tâche T80.

1. **Tableau, espace, salon** : après la connexion, la page revient à l’écran de l’invitation, avec son nom et son rôle. La personne confirme ; rien n’est accepté tout seul.
2. **Même chose** après un mot de passe, une création de compte, une session expirée et la connexion automatique.
3. **Annuler** la connexion, fermer l’onglet, se déconnecter ou se connecter avec un autre compte : l’invitation ne se rejoue pas à l’insu de la personne.
4. **Message clair** si l’adresse du compte n’est pas celle de l’invitation, si elle a expiré ou déjà servi.

**Règle gardée** ([installation SSO](../../../docs/operations/sso-installation.md)) : le lien et son jeton ne passent jamais par le fournisseur d’identité, ni dans l’adresse de retour, ni dans `state`, ni dans un journal, ni dans un en-tête `Referer`. Ils restent dans l’onglet qui a ouvert le lien, pour une durée courte, et s’effacent dès qu’ils ont servi. Voir d’abord ce que fait déjà `src/sharing/board-sign-in.ts`.

**Droits inchangés** : l’adresse, la durée, l’usage unique et la règle SSO de l’espace sont toujours vérifiés par le serveur à l’acceptation. Aucun changement de schéma. Relecture par `enterprise-security-reviewer`. Mettre à jour le guide SSO, étape 4.

## Résultat

Livré. Ouvrir un lien sans session, se connecter, arriver sur **Votre invitation** : nom, rôle, compte utilisé, puis **Rejoindre**, **Pas maintenant** ou **Utiliser un autre compte**. Vrai pour un tableau et un espace, après le SSO, l’association d’un compte, un mot de passe, une création de compte et une session finie. Un salon n’a pas de lien propre : on y entre par l’espace.

- **Règle gardée** : le jeton reste dans le stockage de l’onglet, six minutes au plus, lu et effacé une seule fois au retour. Les essais relisent toutes les requêtes du navigateur et tout ce que reçoit le fournisseur imité : adresses, `state`, en-têtes, `Referer`.
- **Rien d’accepté tout seul** : une marque sans jeton suit la page de l’historique. Recharger, revenir en arrière, coller un second lien ou changer de compte redemande l’accord. Une arrivée ordinaire oublie l’invitation gardée.
- **Messages** : lien expiré ou déjà utilisé ; compte étranger à l’espace du tableau ; compte remplacé dans un autre onglet ; session finie.
- **Serveur** : lecture seule `POST /api/invites/preview` et `/api/organization-invites/preview`, règle SSO avant le nom, compte affiché exigé. L’acceptation refuse aussi un compte affiché qui n’est plus l’actif (`invitation_account_changed`). Aucun changement de schéma.

- **Ajout du pilotage** : réinviter une adresse dont l’invitation a servi le redit. Depuis le lot 61, la liste relue à l’arrivée de la personne effaçait cette invitation, et le message avec elle. L’essai avait raison ; le produit est corrigé, et une invitation annulée ne passe pas pour utilisée (`board-sharing-secure`).

**Contrôles.** Parcours à deux personnes avec le fournisseur imité, `invitation-after-sign-in`, `identity-invitation*` et `oidc-automatic`, sous les trois moteurs ; `invitation-preview`, `oidc` et `organization-guests` côté serveur ; écrans regardés à 1440 et 390 px. Relecture de sécurité par un agent : rien de bloquant ; un défaut important corrigé avec son essai (« Précédent » rejouait une invitation annulée sous un autre compte) et des essais serveur ajoutés. Une relecture humaine reste à faire.

**Limites.**

- Le serveur ne connaît pas l’adresse invitée : il ne peut pas dire qu’elle diffère de celle du compte. L’écran montre donc le compte avant l’accord. La vérifier demanderait un changement de schéma.
- Le lien reste dans l’historique du navigateur après usage, comme avant ; il ne sert qu’une fois et n’accepte plus rien sans clic.
- Rouvrir un onglet fermé peut rendre son stockage : l’invitation n’y est reprise qu’au retour du fournisseur, dans les six minutes.
- Le porteur d’un lien valable apprend que le tableau est réservé à un espace, sans son nom.

## Décisions prises en autonomie

- **Un lien ouvert dans une session déjà active entre directement**, comme avant et comme dans Mural ; l’accord n’est demandé qu’après une connexion. Autre option : le demander toujours. Retour en arrière : marquer toute invitation à l’ouverture.
- **Ouvrir une invitation ne lance pas la connexion automatique** : la personne voit pourquoi elle se connecte, et un compte à mot de passe n’est pas envoyé chez le fournisseur. Autre option : rediriger aussitôt. Un clic de plus, sans perdre l’invitation.

- **Reprendre l’invitation dans le même onglet**, choix de la session parente, 23 décembre 2026, plutôt que garder « rouvrir le lien » : la règle de sécurité écrite porte sur la transmission au fournisseur, qui reste interdite. Retour en arrière : retirer la reprise ; le lien d’origine marche toujours.
