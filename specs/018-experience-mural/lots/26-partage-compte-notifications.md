# Lot 26 · Inviter, être prévenu, régler son compte

**But.** Faire entrer quelqu’un sans chercher, et que chacun soit prévenu. Lignes « 26 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). Après les lots 09, 11, 14 et 22, qui touchent la même fenêtre ; pas en même temps que le lot 36.

**Zone de l’interface.** « Partager », cloche, menu du compte. **Ce qui se voit le plus** : en HTTPS, donc dans l’application livrée, « Donner accès par e-mail » disparaît ; il reste un lien à usage unique, replié sous « Options avancées ».

**Référence publique.** [Inviter](https://support.mural.co/s/article/invite-collaborators-to-your-mural) : un nom ou une adresse, un rôle, envoyer. [Lien visiteur](https://support.mural.co/s/article/visitor-link-expiration) : durée et mot de passe modifiables. [Demande d’accès](https://support.mural.co/s/article/Request-access-to-a-mural), [cloche](https://support.mural.co/s/article/Use-the-Notification-Center), [profil](https://support.mural.co/s/article/profile-pages).

1. **« Inviter » en tête de Partager.** Un champ, un rôle, un bouton. Il propose les membres de l’espace, qui entrent aussitôt. Pour toute autre adresse, Canevif crée le lien d’invitation (24 h ou 7 jours) et propose « Copier » ou « Écrire un courriel » : la messagerie de la personne s’ouvre avec le lien et quelques lignes à compléter. Canevif dit qu’il n’envoie rien et ne dit jamais si l’adresse a un compte.
2. **Invitations en attente**, avec rôle, échéance et « Annuler ».
3. **Cloche** : demandes d’accès reçues, « Accepter » et « Refuser » sur place, point sur le bouton Partager. Sa propre demande acceptée est annoncée. Heure, nom du tableau, groupes « Aujourd’hui », « 7 derniers jours », « Plus ancien » ; une nouveauté se voit en moins de cinq secondes, accueil compris.
4. **Lien visiteur** : changer la durée ou la phrase secrète sans changer de lien ; « Nouveau lien » prévient que l’ancien cessera.
5. **Profil** : l’avatar ouvre un panneau où l’on change son nom. Le mot de passe s’y change aussi : point 8 du lot 18 ; le faire ici s’il n’est pas encore livré, avec l’ancien mot de passe et la fermeture des autres sessions.
6. **Étiquette de classification** : un clic ouvre son réglage. **Intégrer dans une page** : ouvert aussi depuis Partager, libellé recouvert corrigé, lien vers le tableau sous le cadre.

**En attente d’une donnée nouvelle ou d’un accord.** Une case de notification par type, « ajouté à un tableau », « invitation acceptée » : `notifications` n’accepte que quatre sortes, toutes liées à un commentaire. Photo, nom affiché, adresse : colonnes nouvelles. Envoi des courriels par Canevif : un service extérieur.

**Dans le code.** Ne pas lever le refus `invite_required` (`server/index.mjs`, 1 732 et 1 759 ; fixé par `tests/product/recovery.test.mjs`, 74) : les adresses ne sont jamais vérifiées, qui s’inscrit avec celle d’un autre recevrait son accès. À la place, une commande qui prend l’identifiant d’un membre de l’espace. `ShareDialog` (`src/App.tsx`, 18 308 ; section cachée en 18 451). Demandes : `server/access-requests.mjs`, à joindre à `/api/notifications` ; pendant 24 h, une ligne `decided` et l’accès au tableau suffisent à dire « acceptée ». Compte : table `users` (`server/store.mjs`, 267). `README.md` (55) à corriger. Version longue : `git show c27b175b:specs/018-experience-mural/lots/26-partage-compte-notifications.md`.

**Décisions prises en autonomie.**
- Passer par la messagerie de la personne. Écarté : attendre un service d’envoi. Le geste de Mural, sans fournisseur ni clé.
- Le lien visiteur ne se recopie pas. Écarté : le garder lisible sur le serveur. Seule son empreinte est gardée : une fuite de la base ne donne aucun accès.
- Une demande refusée n’est pas annoncée. Écarté : l’annoncer, ce qui demande une donnée nouvelle.
- Adresse inconnue en HTTPS : une invitation, jamais un accès direct. Écarté : lever `invite_required`, protection gardée.
- La recherche rend le nom et une adresse masquée ; une adresse saisie ne désigne que son compte exact. Écarté : montrer les adresses, que tout propriétaire d’un tableau aurait pu relever.
- L’adresse et le lien d’une invitation ne vivent que dans l’onglet ; le serveur connaît le rôle et l’échéance. Écarté : les garder, donnée nouvelle.
- La phrase du lien visiteur s’ajoute et se change sur la même adresse ; l’enlever demande un nouveau lien. Écarté : l’enlever sur place, le lien est lié à sa protection.
- Prolonger un lien ne prolonge pas les visites ouvertes : le visiteur rouvre la même adresse.
- Une demande acceptée avec un droit plus faible n’est pas annoncée ; « vu » se retient par navigateur. Écarté : une colonne nouvelle.
- Accueil : la cloche se relit toutes les 4 s, contre 30 s sur un tableau, déjà prévenu en direct.
- « Archives d’un membre retiré » : rien changé. Les remettre au propriétaire de l’espace lui ouvrirait des tableaux privés. La fenêtre de retrait dit déjà que seule cette personne peut les restaurer, si elle revient sous 90 jours.

**Vérifier.** Tout en HTTPS, certificat jetable, puis en HTTP. Propriétaire, membre, personne sans compte, visiteur : inviter un membre, une adresse inconnue, soi-même. Refus côté serveur : éditeur qui invite, membre d’un autre espace, invitation annulée puis employée, deux personnes sur le même lien, compte suspendu. Mot de passe : ancien faux, trop court, compte SSO. 390 px, clavier. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer`.

**Résultat.** Livré le 23 décembre 2026. Serveur : `server/board-invitees.mjs`, `server/account-profile.mjs`. Interface : `src/sharing/`, `src/account/`. Aucun changement du schéma SQLite.

- **Contrôles, sur la branche fusionnée.** `pnpm check`, `pnpm build`. Suite produit : 2 612 réussis, 63 ignorés, 0 échec. Dix fichiers navigateur touchés ou voisins du partage, de la cloche, de la classification et de l’intégration, verts sous Chromium, Firefox et WebKit ; accès général, sessions du compte, accueil et groupes sous Chromium seul. HTTPS avec certificat jetable et HTTP. Écrans regardés à 1440 et 390 px.
- **Trouvé par ces essais et corrigé** : confirmation perdue après la dernière demande traitée dans la cloche ; point de « Partager » invisible, vert sur vert ; capacité du lien visiteur en cours qui ne s’affichait plus.
- **Relecture de sécurité** (`enterprise-security-reviewer`) : aucun bloquant, trois points importants, corrigés avec leurs essais : lien prolongé et rempli par des visites échues ; Entrée qui ajoutait un membre dont l’adresse contenait celle saisie ; adresses de l’espace relevables par recherche. Recherches et changements de nom limités en fréquence. Les corrections n’ont pas été relues une seconde fois.
- **Noté sans corriger.** Un nom accepte des caractères invisibles, comme à l’inscription. Un jeton de lecture d’API survit au changement de mot de passe jusqu’à son échéance. La demande d’un compte suspendu peut être acceptée : le droit n’agit qu’à sa réactivation. Le code d’intégration contient l’adresse du tableau.
- **Non essayé.** Coupure du direct d’une autre session au changement de mot de passe, et connexion lancée pendant ce changement (lues, sans essai) ; cloche avec un SSO d’organisation réel.
- **Au propriétaire** : service d’envoi de courriels ; notifications « ajouté à un tableau » et par type ; photo, nom affiché, adresse vérifiée ; sort des archives d’un membre retiré.
