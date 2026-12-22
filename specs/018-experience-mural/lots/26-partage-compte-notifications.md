# Lot 26 · Inviter, être prévenu, régler son compte

**But.** Faire entrer quelqu’un dans un tableau sans chercher, et que chacun soit prévenu. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Après les lots 09, 11 et 14, qui touchent la même fenêtre.

**Zone.** `ShareDialog` et `InboxDialog` dans `src/App.tsx`, `server/access-requests.mjs`, `server/notifications.mjs`, `server/visitor-links.mjs`, menu du compte. En parallèle de tous les lots sauf 36, pour l’accueil.

**Référence publique.** [Inviter](https://support.mural.co/s/article/invite-collaborators-to-your-mural) : un nom ou une adresse, un rôle, envoyer. [Partager un lien](https://support.mural.co/s/article/share-a-link-to-your-mural) : le lien se recopie à chaque ouverture. [Lien visiteur](https://support.mural.co/s/article/visitor-link-expiration) : durée et mot de passe modifiables. [Demande d’accès](https://support.mural.co/s/article/Request-access-to-a-mural) et [notifications](https://support.mural.co/s/article/Use-the-Notification-Center) : la cloche les liste, par période. [Profil](https://support.mural.co/s/article/profile-pages).

**État vu**, en HTTPS, réglage de l’application livrée.

- « Donner accès par e-mail » disparaît, et le serveur répond 403 `invite_required`. Il reste un lien à usage unique, replié sous « Options avancées ». En HTTP, la section existe : les essais locaux ne montrent donc pas le défaut.
- Demande d’accès : la cloche reste vide. Il faut ouvrir Partager sur ce tableau précis pour la voir. La réponse n’est pas annoncée.
- Ajout à un tableau : aucune notification.
- Menu du compte : « Gérer mes sessions » et « Se déconnecter ». Ni nom, ni mot de passe.
- Lien visiteur : copiable une seule fois, juste après sa création.

## À livrer

1. **« Inviter » en tête de Partager**, dans toute installation : un champ nom ou adresse, un rôle, un bouton.
   - Tableau d’un espace de travail : le champ propose les membres de cet espace. En choisir un lui donne l’accès aussitôt.
   - Toute autre adresse : Canevif crée le lien d’invitation et propose « Copier » ou « Écrire un courriel », qui ouvre la messagerie de la personne avec le lien et une phrase déjà écrite. Une ligne dit que Canevif n’envoie rien lui-même.
   - Durée au choix : 24 h ou 7 jours. Ne jamais dire si l’adresse a déjà un compte.
2. **Invitations en attente** listées dessous, avec rôle et échéance, et « Annuler ».
3. **Cloche** : demandes d’accès reçues, avec « Accepter » et « Refuser » sur place ; réponse à ses propres demandes ; invitation acceptée. Un point sur le bouton Partager quand une demande attend.
4. **Lire la cloche** : heure, nom du tableau, groupes « Aujourd’hui », « 7 derniers jours », « Plus ancien ». Nouveauté visible en moins de cinq secondes, sur l’accueil aussi.
5. **Lien visiteur** : changer la durée ou la phrase secrète sans changer de lien. « Nouveau lien » annonce que l’ancien cessera de marcher.
6. **Profil** : l’avatar ouvre un panneau avec nom et mot de passe. Changer le mot de passe demande l’ancien et ferme les autres sessions. Le nouveau nom se voit aussitôt sur les tableaux ouverts.
7. **Étiquette de classification** : un clic dessus ouvre son réglage. Partager avertit quand l’accès est plus large que l’étiquette ne le recommande.
8. **Intégrer dans une page** : même réglage qu’aujourd’hui, ouvert aussi depuis Partager.

## Sécurité

- **Ne pas lever le refus `invite_required` tel quel.** Il est voulu et fixé par `tests/product/recovery.test.mjs` (74). Les adresses ne sont jamais vérifiées : qui s’inscrit avec celle d’un autre recevrait son accès.
- À la place, une commande qui prend l’identifiant d’un membre de l’espace du tableau. Le serveur vérifie l’appartenance, le droit de voir cette liste, la session et le SSO.
- Une demande acceptée depuis la cloche passe par la même commande qu’aujourd’hui.

## Où dans le code

- Refus : `server/index.mjs` (1 732 et 1 759), lié à `secureCookies`. Écran : `ShareDialog` (`src/App.tsx`, 18 308), section cachée par `directGrants` (18 451).
- Invitations : `case 'invite'` (`server/index.mjs`, 1 789) sait seulement créer. `board_invites` garde rôle et échéance : lister et supprimer sont possibles.
- Demandes : `board_access_requests` (`server/access-requests.mjs`, 5) les garde déjà. Les joindre à la lecture de `/api/notifications` (`server/index.mjs`, 1 258) évite une table. `notifications` exige un commentaire : ne rien y écrire.
- Compte : table `users` (`server/store.mjs`, 267), nom et mot de passe sans colonne nouvelle.
- `README.md` (55) annonce le partage par adresse sans dire qu’il disparaît en HTTPS : à corriger.

## En attente d’accord

- **Accès général** « tout l’espace de travail peut voir ou modifier », comme chez Mural : des droits nouveaux. Piste sans changement de schéma, non essayée : une ligne réservée de `board_invites`, limitée aux membres par `canJoinBoard`.
- **Photo, nom affiché, adresse** : colonnes nouvelles, et une adresse à vérifier par courriel.
- **Notification d’ajout à un tableau** : `notifications` n’accepte que quatre sortes, toutes liées à un commentaire.
- **Lien visiteur sans fin** : `docs/security/policy.md` à valider.
- **Envoi des invitations par Canevif** : service d’e-mail.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Passer par la messagerie de la personne | Attendre un service d’envoi | Le geste de Mural sans fournisseur, sans clé ni adresse gardée. |
| Le nom et le mot de passe d’abord | Tout le profil | Rien d’autre ne tient sans changer la base. |
| Le lien visiteur ne se recopie pas | Le garder lisible sur le serveur | Seule son empreinte est gardée : une fuite de la base ne donne aucun accès. |

## Vérifier

- Tout en HTTPS, avec un certificat jetable, comme l’application livrée ; puis en HTTP.
- Quatre comptes : propriétaire, membre, personne sans compte, visiteur. Inviter un membre, une adresse inconnue, une adresse déjà invitée, soi-même.
- Refus côté serveur : éditeur qui invite, membre d’un autre espace, invitation annulée puis employée, deux personnes sur le même lien, compte suspendu, session expirée.
- Demande d’accès : envoyée, acceptée depuis la cloche, refusée, expirée ; deux propriétaires successifs.
- Mot de passe : ancien faux, trop court, sessions fermées, compte SSO sans mot de passe.
- 390 px, clavier, écrans regardés. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer`.

**Résultat.** À remplir par la sous-session.
