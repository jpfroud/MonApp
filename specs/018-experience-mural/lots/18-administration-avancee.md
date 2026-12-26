# Lot 18 · Administration avancée

**But.** Donner à l’administration d’un espace de travail ce que Mural offre et qui manque encore : plusieurs administrateurs, comptes désactivés puis réactivés, contenus transmis au départ d’une personne, membres et invités, plusieurs espaces. L’audit des écarts (lot 17) y a ajouté le mot de passe perdu, les fichiers et les couleurs de l’entreprise. Ses relectures y ont ajouté deux défauts existants, points 11 et 12. Tâche T33. Après le lot 15 ; relire aussi le lot 14, qui fait évoluer les droits et le stockage.

**Accord.** Décision A-004 du [registre](../../../docs/interne/decisions.md) : développer ces points dans un lot séparé, donc retirable. Cet accord ne couvre ni une migration de données réelles, ni l’activation d’un stockage nouveau sur une installation, ni un déploiement.

**Référence.** [Section 14](../reference-mural.md#14-administration-dun-espace-de-travail) et les pages citées, à relire. Ne jamais se connecter à Mural.

## Point de départ, vérifié dans le code

- Un espace a **un seul propriétaire** : `organization_members.role` vaut `owner` ou `member`, avec un index unique sur le propriétaire (`server/organizations.mjs`).
- Le propriétaire crée les salons et donne les accès, mais **n’ouvre pas d’office les tableaux** des salons : sans rôle, le serveur répond 404.
- Un membre ne voit que ses salons et ne lit pas la liste des membres.
- Retirer une personne est refusé (409 `organization_board_owner`) tant qu’elle possède un tableau actif dans l’espace.
- Seul l’annuaire suspend un compte (`scim_directory_users.active`). Sa suspension coupe **tous** les tableaux du compte, personnels compris.
- L’adresse d’un compte par mot de passe **n’est pas vérifiée** : ne jamais en déduire un droit.
- Canevif n’envoie pas d’e-mail : tout passe par un lien à copier ou une notification dans l’application.
- Le lot 15 a posé la page, la table des membres, `server/organization-overview.mjs` et les parcours à étendre.

## 1. Transmettre les contenus au départ · sans donnée nouvelle

- **Mural** : « retirer » demande d’abord qui reçoit les contenus, soi-même ou quelqu’un d’autre, puis confirme « retirer et transmettre ».
- **Choix recommandé** : la boîte « Retirer … de l’espace ? » remplace son message de blocage par ce choix, « Devenir propriétaire de ses tableaux » coché d’avance. Tout se fait dans une transaction : tous les tableaux, archives récupérables comprises, puis le retrait ; ou rien. La boîte donne un nombre, jamais un titre, et dit que la personne choisie pourra ouvrir ces tableaux.
- **Droits touchés** : droit nouveau et sensible. L’administration change le propriétaire d’un tableau qu’elle ne peut pas ouvrir. À faire valider par le propriétaire du produit.
- **Une commande à part**, pas une extension de `transferOwnership` (`server/store.mjs`). Celle-ci exige que l’auteur possède le tableau et que la personne choisie y ait déjà accès, refuse les archives et laisse l’ancien propriétaire éditeur. Garder un de ses effets : invitations, liens visiteurs et activités du tableau sont révoqués. La boîte le dit.
- **Données** : aucune nouvelle. **Piège** : `board_archive_dates.owner_id` doit suivre `boards.owner_id`, sinon l’archive disparaît pour tout le monde (`server/board-archive.mjs`, `server/board-retention.mjs`). Écrire une ligne par tableau dans `board_ownership_transfers`, dont `server/board-version-capture.mjs` dépend, et une dans le journal, avec trois personnes distinctes : qui administre, l’ancien propriétaire, le nouveau.
- **Pas de notification** : les tables actuelles n’en portent que pour un commentaire ou une carte. Les tableaux apparaissent sur l’accueil de la personne choisie ; celle qui administre la prévient.
- **À trancher dans le plan** : préparations privées, qui bloquent un transfert ordinaire (`frame_stage_transfer_blocked`) alors que la personne n’est plus là : les effacer, en le disant dans la boîte. Tour de mode privé ouvert : le laisser ouvert, le nouveau propriétaire peut le clore. Archive conservée : transmise avec sa conservation. Archive au délai dépassé : laissée à la purge.
- **Refus à tester** : simple membre, personne extérieure, visiteur ; personne choisie hors de l’espace, désactivée, invitée, ou celle qui part ; retrait du propriétaire de l’espace ; tableau créé ou transmis entre l’ouverture de la boîte et la confirmation (409, puis relecture) ; deux retraits simultanés ; preuve d’identité absente. Les tableaux personnels et ceux des autres espaces ne bougent pas.
- **À prouver** : 200 tableaux et archives, avec un échec au milieu : rien ne change. Après un succès : 404 partout pour l’ancien propriétaire, chaque archive restaurable par le nouveau.

## 2. Quitter un espace · au lot 36

La commande est au lot 36. Elle dépend du point 1 : un membre ne lit pas la liste des autres, donc ses tableaux reviennent au propriétaire de l’espace, et la confirmation le dit. Un administrateur peut partir (point 5), le propriétaire non.

## 3. Voir et administrer plusieurs espaces · sans donnée nouvelle

- **Mural** : une page liste ses espaces, avec « gérer » ou « quitter ». L’offre Enterprise ajoute un tableau de bord commun.
- **Choix recommandé** : « Voir mes espaces » dans le menu sous le nom de l’espace ouvre une page avec le nom, mon rôle, et pour ceux que j’administre le nombre de membres et de tableaux. Dans la colonne de l’administration, le nom de l’espace ouvre le même menu et garde la rubrique en changeant d’espace.
- **À écarter** : un niveau « entreprise » au-dessus des espaces. Il demanderait un droit sur tous les espaces et une donnée de plus, alors que chacun est isolé aujourd’hui.
- **Droits et données** : rien de nouveau, les lectures du lot 15 suffisent.
- **Refus à tester** : aucun nombre pour un espace que je n’administre pas ; aucun nom d’espace dont je ne suis pas membre ; preuve d’identité absente dans l’un d’eux sans vider la liste des autres.

## 4. Révoquer une invitation en attente · sans donnée nouvelle

- **Mural** : un onglet liste les invitations par adresse, avec « révoquer ».
- **Choix recommandé** : un onglet « Invitations » dans Membres, avec la date d’expiration et « Révoquer ». Un lien n’est conservé que sous forme d’empreinte : montrer un identifiant dérivé, jamais l’empreinte ni le lien.
- **Auteur et date** : la table ne les a pas, et le journal ne dit pas de quelle invitation il parle. Écrire l’identifiant dérivé dans `subject_id` à la création, à l’utilisation et à la révocation. Une invitation plus ancienne s’affiche sans auteur.
- **Droits touchés** : ceux de qui administre l’espace.
- **Refus à tester** : lecture ou révocation par un membre ; lien révoqué puis ouvert (404 `organization_invite_unavailable`) ; révocation et utilisation simultanées, une seule gagne ; double révocation sans erreur ; identifiant d’un autre espace (404).

## 5. Plusieurs administrateurs · donnée nouvelle

- **Mural** : une case dans les autorisations. Seul un administrateur en nomme un autre, et la retire de même.
- **Choix recommandé** : garder un propriétaire unique et ajouter le rôle « Administrateur », choisi avec le crayon de la table. Il a la page Administration, nomme et retire d’autres administrateurs, mais ni ne retire ni ne rétrograde le propriétaire. Restent au propriétaire : lever une conservation, ouvrir l’espace aux visiteurs, transmettre l’espace.
- **Pourquoi pas plusieurs propriétaires** : les anciennes versions du serveur comptent sur un seul propriétaire (index unique `organization_owner`). Cet index en garantit **au plus** un ; qu’il en reste un est une règle à écrire dans la transaction.
- **Aucun accès aux contenus, à construire** : aujourd’hui, rien n’empêche qui administre de se donner un rôle dans un salon (`changeSpaceMember`, `server/organizations.mjs`). Pour un administrateur, refuser tout ce qui l’avantage lui-même (403) : rôle dans un salon, groupe dont il fait partie, contenus transmis. Il le demande à un autre administrateur, et le journal garde les deux noms.
- **Données** : table `organization_admins (organization_id, user_id, granted_by, granted_at)`, liée à `organization_members` et effacée avec elle. Ne pas modifier la table existante. Un administrateur retiré puis réinvité revient simple membre.
- **Droits touchés** : une seule fonction, « cette personne administre cet espace », remplace chaque test du rôle `owner`, et un test statique refuse d’en écrire un autre. Matrice complète avant de coder. Inventaire :
  - serveur : `requireOrganization(…, true)`, `requireOrganizationOwnerWithSso`, `requireOwnedSpaceWithSso`, `requireSpace(…, true)`, `isOwner`, `requireAuditOwner` et cinq tests directs de `server/organizations.mjs` (`requireSpace`, `requireBoardSpace`, `listSpaces`, `boardPlacement`, `boardMoveDestinations`) ;
  - à garder au propriétaire : compte des espaces possédés (20 au plus) et protection de sa ligne au retrait ;
  - écran : `ownsOrganization`, `lostSettings`, l’en-tête d’un salon et la page (`src/App.tsx`), `SpaceMenu.tsx`, `HomeSidebar.tsx`, `CreateDialogs.tsx`, `workspace-api.ts`, `AdminMembers.tsx`.
- **Deux personnes administrent en même temps** : les rôles dans un salon et les invitations n’ont pas de version. Envoyer le rôle affiché (`expectedRole`), et répondre 409 s’il a changé. L’en-tête `X-Canevif-Account`, facultatif au lot 15 pour quatre écritures, devient obligatoire.
- **Transmettre l’espace** : commande nouvelle, rien ne change le propriétaire aujourd’hui. **Piège** : sous connexion obligatoire par fournisseur d’identité, un propriétaire suspendu ou non lié **empêche toute l’installation de redémarrer** (`server/organization-sso-runtime.mjs`). Vérifier dans la transaction que la personne est active, liée et sous la limite de 20 espaces, sinon 409. Demander son accord.
- **Données et classification** montre le nom de tableaux conservés ou archivés que l’on ne peut pas ouvrir. Écrire cette exception dans la matrice, ou masquer le nom à un administrateur.
- **Refus à tester** : un membre se nomme lui-même ; un administrateur touche au propriétaire ou s’avantage ; droit retiré pendant une action ou page ouverte (403, la page se ferme) ; administrateur suspendu par l’annuaire ; preuve d’identité absente ; redémarrage réussi après une transmission sous connexion obligatoire.
- **Journal** : nomination, retrait, transmission de l’espace. Déclarer chaque type nouveau : un type inconnu annule toute la transaction, et un test refuse un type sans libellé.

## 6. Désactiver puis réactiver un compte · donnée nouvelle

- **Mural** : la personne perd l’accès à cet espace, garde ses contenus, reste dans la liste, inactive. Elle demande sa réactivation ; tout revient comme avant.
- **Choix recommandé** : « Désactiver » et « Réactiver » dans ⋮ et pour plusieurs lignes cochées (50 au plus). Statut « Désactivé » et filtre dans la table. La personne voit encore l’espace dans son menu, marqué désactivé, avec « Demander la réactivation », et rien d’autre : ni salon, ni tableau, ni nom. Les demandes arrivent dans un onglet, avec « Réactiver » et « Refuser ».
- **Portée** : cet espace seulement. Les tableaux personnels et les autres espaces restent ouverts, à la différence de la suspension par l’annuaire.
- **Données** : table `organization_member_suspensions (organization_id, user_id, suspended_by, suspended_at, access)`. Désactiver **retire les accès des tables existantes** (espace, salons, tableaux) et les garde dans `access` pour les rendre. Une version plus ancienne du serveur voit alors une personne retirée, pas une personne active. Une seconde table garde une demande de réactivation par personne.
- **Piège, l’invitation** : un lien encore valable rend l’accès à une personne désactivée (`redeemInvite`), aussi avec une image plus ancienne. Recommandé : un déclencheur SQL refuse d’ajouter à l’espace une personne désactivée. Il vit dans la base, donc protège quelle que soit l’image. Le serveur courant ajoute un message dédié (403).
- **Point faible à traiter dans le plan** : les tableaux que la personne possède. Leur propriétaire reste inscrit dans `boards.owner_id` et `board_members`, donc une version plus ancienne les lui ouvrirait encore.
- **Réactiver** ne rend que les accès dont la source existe encore : un salon supprimé ou un groupe quitté ne revient pas. Montrer la liste avant de confirmer. Garder le type membre ou invité, ne jamais rendre le rôle d’administrateur. Notes privées, demandes, favoris et clés locales ne reviennent pas : la confirmation de la désactivation le dit.
- **Deux suspensions indépendantes** : une réactivation par l’annuaire ne lève pas celle de l’espace, ni l’inverse.
- **Droits touchés** : la suspension de l’annuaire est testée dans une quinzaine de fichiers du serveur, et des déclencheurs SQL révoquent jetons et intégrations. Écrire une expression commune, l’appliquer partout, et un test qui échoue si un accès l’oublie. Les tableaux ouverts se ferment tout de suite, comme après un retrait. Les liens visiteurs, jetons et intégrations créés par la personne sont révoqués, et la confirmation le dit.
- **Refus à tester** : se désactiver soi-même, désactiver le propriétaire ; compte géré par l’annuaire (commande absente et refus du serveur) ; lecture, écriture, image, export, recherche, notification et connexion en direct d’une personne désactivée ; écriture envoyée hors ligne avant la désactivation ; lien d’invitation ouvert avec le code courant, l’image précédente et la connexion obligatoire ; demande répétée ou envoyée par une personne active, retirée ou extérieure ; réactivation sans rouvrir les liens révoqués.

## 7. Distinguer membres et invités · donnée nouvelle

- **Mural** : le domaine de l’adresse décide. Un invité n’a que les salons où il est invité ; ⋮ le convertit en membre.
- **Choix recommandé** : la personne qui invite choisit « membre » ou « invité ». Le domaine ne fait que préremplir ce choix : l’adresse n’étant pas vérifiée, un droit tiré du domaine s’obtiendrait en s’inscrivant avec une adresse inventée. Badge « Invité », filtre, « Convertir en membre » et « Convertir en invité ».
- **Ce qu’un invité ne fait pas** : créer, dupliquer ou recevoir un tableau, inviter, créer un lien visiteur ou un jeton de lecture, lire l’adresse des autres, devenir administrateur. Aujourd’hui, un éditeur de salon fait tout cela, sauf le dernier point. **Refuser par défaut**, puis permettre commande par commande : une commande oubliée reste ainsi fermée.
- **Données** : tables `organization_guests (organization_id, user_id, invited_by, joined_at)` et `organization_guest_invites (token_hash)`, car l’invitation doit porter son type.
- **Conversions** : un administrateur perd d’abord son rôle. Une personne qui possède des tableaux de l’espace les transmet d’abord (point 1). Un invité qui ouvre un lien de membre reste invité.
- **Refus à tester** : chaque action ci-dessus par l’interface et par l’API ; type changé dans le lien ; invité converti pendant une action ; ancienne invitation, qui reste une invitation de membre.
- **À laisser de côté** : dernier accès et désactivation après inactivité. Ils demandent d’enregistrer l’activité de chaque personne, une donnée personnelle dont le propriétaire doit décider.

## 8. Mot de passe perdu ou à changer · sans donnée nouvelle

- **Mural** : « mot de passe oublié » envoie un lien par e-mail. Une personne connectée le change depuis son profil. Avec Google ou Microsoft, c’est leur affaire.
- **Aujourd’hui** : ni l’un ni l’autre. Rien n’écrit `users.password_hash` après la création du compte.
- **Choix recommandé** :
  1. « Changer le mot de passe » dans « Mon compte », avec le mot de passe actuel. Les autres sessions du compte se ferment.
  2. Pour un mot de passe perdu, une commande d’exploitation lancée sur le serveur. Elle écrit un mot de passe provisoire, l’affiche une fois et ferme toutes les sessions. La page de connexion dit à qui s’adresser.
  3. Plus tard, l’envoi par e-mail, quand le propriétaire aura choisi un service.
- **À corriger au passage** : « Fermer les autres sessions » ne dit pas au serveur quel compte est à l’écran. Un onglet resté sur l’ancien compte fermerait les sessions du nouveau. Ajouter l’en-tête `X-Canevif-Account`, et refuser s’il désigne un autre compte.
- **À écarter** : un lien créé par l’administrateur d’un espace. Le compte vaut pour toute l’installation : en ouvrant lui-même ce lien, il lirait les tableaux personnels de la personne et ceux de ses autres espaces.
- **Refus à tester** : mot de passe actuel faux, avec la limite d’essais de la connexion ; compte géré par l’annuaire ou créé par un fournisseur d’identité ; ancienne session, connexion en direct et écriture hors ligne après le changement ; même réponse sur la page de connexion, que l’adresse existe ou non.

## 9. Restreindre les fichiers · donnée nouvelle

- **Mural** : un administrateur limite le téléchargement par les personnes extérieures : tout bloquer, bloquer certains types, n’en permettre que certains. La même règle vaut pour la suppression. Une autre case interdit à ses membres d’envoyer des fichiers dans les espaces d’autres entreprises.
- **Aujourd’hui** : l’envoi n’accepte que PDF, PNG, JPEG, WebP, TXT, CSV, WebM et MP4 (`server/board-attachments.mjs`). Un niveau de classification peut déjà réserver les pièces jointes au propriétaire du tableau.
- **Choix recommandé** : le premier réglage, dans « Partage et visiteurs », pour les visiteurs et les invités du point 7. Écarter le second : ici, un espace ne décide pas de ce qui se passe dans un autre.
- **Données** : une règle par espace, avec un numéro de version comme les autres réglages.
- **Refus à tester** : adresse directe du fichier, export, copie hors ligne et version antérieure qui contiennent un fichier bloqué ; règle durcie pendant un téléchargement ; type déguisé par son nom.

## 10. Couleurs de l’entreprise · donnée nouvelle

- **Mural**, offre Enterprise, janvier 2026 : les administrateurs ajoutent des couleurs et des thèmes, que chacun trouve dans le sélecteur de couleur. Depuis mai 2026, ils en choisissent l’ordre par glisser-déposer.
- **Aujourd’hui** : 24 couleurs personnelles par compte (`server/account-color-palette.mjs`).
- **Choix recommandé** : une rubrique « Couleurs » dans l’administration, et une ligne « Couleurs de l’espace » dans tous les sélecteurs, avant les couleurs personnelles. Un tableau montre celles de son espace ; un tableau personnel n’en montre pas.
- **Données** : une palette par espace, sur le modèle de la palette personnelle, numéro de révision compris.
- **Droits touchés** : écriture par qui administre l’espace, lecture par toute personne qui peut écrire dans le tableau.
- **Refus à tester** : écriture par un membre ; révision dépassée ; valeur qui n’est pas une couleur ; palette d’un autre espace lue depuis un tableau.

## 11. Un journal que personne ne peut vider · défaut existant

- **Aujourd’hui** : le journal garde 10 000 actions par espace, toutes ensemble. Un éditeur qui modifie en boucle les informations d’un tableau (`board.details_changed`) en chasse les retraits et les changements de rôle.
- **Choix recommandé** : deux réserves de 10 000 actions, l’une pour les accès et l’administration, l’autre pour les contenus. Écarté : regrouper les actions répétées, car il suffit d’alterner entre deux tableaux.
- **Piège** : la lecture des changements par programme (`changes`, `server/organization-audit.mjs`) compte sur une suite sans trou. Un trou doit répondre 409 `audit_checkpoint_changed`, jamais une suite incomplète.
- **À tester** : 20 000 modifications de contenu après un retrait ; le retrait est toujours là, à l’écran et dans le CSV.

## 12. Noms trompeurs · défaut existant

- **Aujourd’hui** : un nom de personne, d’espace, de salon ou de tableau accepte des caractères de contrôle et de sens d’écriture, qui peuvent faire lire autre chose que ce qui est écrit (`requiredText`, `server/validation.mjs`). Le lot 15 isole les noms dans l’administration, sans les corriger.
- **Choix recommandé** : refuser à l’écriture, partout, les caractères de contrôle, U+202A à U+202E et U+2066 à U+2069. La règle des descriptions (`unsafeDescriptionControls`) ne couvre pas les derniers. Les noms déjà enregistrés restent lisibles.
- **À tester** : inscription, invitation, annuaire, import, renommage ; noms arabes et hébreux ordinaires acceptés.

## Ordre conseillé

Trop pour une seule session. Trois, dans cet ordre :

1. **Sans donnée nouvelle** : points 1, 4, 8, 11, 12 et 3. Livrables un par un, et utiles tout de suite.
2. **Stockage, puis points 5 et 6.**
3. **Points 7, 9 et 10.** Le moins urgent, puisque chaque salon est déjà privé.

## Stockage et bascule

- En mode roulant, le serveur compare le schéma exact au démarrage : une table de plus bloque la bascule. Regrouper les tables des points 5, 6, 7, 9 et 10 dans **un seul contrat facultatif**, désactivé par défaut, sur le modèle du mécanisme retenu par le lot 14.
- **Ne pas copier la palette personnelle sur un point** : en mode classique, elle installe sa table au premier démarrage (`docs/operations/rolling.md`). L’accord A-004 l’exclut ici. Activation explicite dans les deux modes. À tester : un démarrage classique sans l’option laisse le schéma inchangé.
- Sans ce contrat, le serveur ne l’annonce pas et l’interface masque les commandes. Jamais de commande visible qui échoue.
- **Retour en arrière** : en mode classique, une image plus ancienne **démarre et ignore les tables qu’elle ne connaît pas** (`server/store.mjs` n’y compare le schéma que si l’un de quatre contrats connus est présent). Chaque donnée doit donc échouer du bon côté : un administrateur redevient simple membre, une personne désactivée reste sans accès. Un invité, lui, redevient membre : l’écrire dans le guide d’exploitation, avec les tableaux possédés du point 6. Le vérifier avec l’image précédente, pas seulement avec le code courant.
- **Retour en avant** : si l’image précédente a rendu un accès à une personne encore inscrite comme désactivée, la désactivation gagne et l’accès est retiré au démarrage.
- La sauvegarde et la restauration emportent ces tables.

## Méthode

Écrire le plan et la matrice des droits dans cette fiche, avec un ADR pour les rôles. Relecture par `enterprise-reviewer` avant le code, puis par `enterprise-security-reviewer` sur le code. Une tranche par point, dans ses propres fichiers.

**Vérifier.** Pour chaque commande, côté serveur et par l’adresse : propriétaire, administrateur, membre, invité, personne désactivée, ancien membre, personne extérieure, visiteur, compte changé dans un autre onglet. 200 tableaux transmis en une fois. Image précédente sur les données nouvelles. Trois navigateurs, 1440 et 390 px, comparés aux pages citées.

**Hors sujet.** Facturation, tableau de bord d’entreprise, envoi d’e-mails, vérification des domaines, statistiques par personne.

**Résultat.** À remplir par la sous-session.

## Ajout du 23 décembre 2026 : une organisation en SSO, relevé par le lot 43

- **Inscription par mot de passe** : elle reste ouverte à côté du SSO. Un réglage d’installation la ferme, sans changer le comportement par défaut ; le guide OpenShift le recommande avec le SSO. Le compte de secours local continue d’entrer.
- **Suspendre un compte né avant l’import de l’annuaire** : l’annuaire refuse aujourd’hui de le reprendre. Prévoir un rattachement décidé par un administrateur, sur l’identité SSO vérifiée, jamais sur la seule adresse ; ou, à défaut, une suspension depuis l’administration.
- **Journal** : un gros import fait sortir les anciennes suspensions des 10 000 événements gardés. Les événements de sécurité ne doivent pas être chassés par les créations.

## Plan de la première session, 23 décembre 2026 : sans donnée nouvelle

Déjà livré par d’autres lots : changer son mot de passe en fermant les autres sessions (26, point 8.1) ; quitter un espace, ses tableaux allant au propriétaire (36, point 2) ; annuaire sans plafond (43). Aucune table, colonne ni index de plus.

### Matrice des droits, écrite avant le code

« Oui » suppose une session valable, l’en-tête `X-Canevif-Account` du compte affiché et, si l’espace l’exige, une preuve d’identité récente (403 `organization_sso_required` sinon). « Extérieur » : compte qui n’est pas dans l’espace, ancien membre compris. Un visiteur ou une personne sans session reçoit 401 partout.

| Commande | Propriétaire de l’espace | Membre | Extérieur | Exploitant, sur le serveur |
|---|---|---|---|---|
| Créer un compte par mot de passe, réglage fermé | 403 | 403 | 403 | commande du compte de secours |
| Se connecter par mot de passe, réglage fermé | oui | oui | oui | sans objet |
| Rattacher à l’annuaire un compte né avant lui | non | non | non | oui, sur l’identité SSO enregistrée |
| Écrire un mot de passe provisoire | non | non | non | oui |
| Aperçu du retrait, retrait avec transmission | oui, sauf lui-même | 403 | 404 | sans objet |
| Recevoir les contenus | oui | oui, si actif et dans l’espace | 409 | sans objet |
| Lister, révoquer une invitation | oui | 403 | 404 | sans objet |
| Lire le journal, le CSV, les changements | oui | 403 | 404 | sans objet |
| Nombres d’un espace dans « Mes espaces » | oui | aucun nombre | absent de la liste | sans objet |
| Fermer ses autres sessions | son compte | son compte | son compte | sans objet |

### Choix de réalisation

- **Inscription** : `CANEVIF_PASSWORD_REGISTRATION=0` ferme `POST /api/auth/register` avant toute lecture de l’adresse : la réponse ne dit donc plus si elle est prise. Toute valeur autre que `0` ou `1` bloque le démarrage. La connexion par mot de passe reste ouverte : c’est l’entrée du compte de secours.
- **Compte antérieur à l’annuaire** : une commande d’exploitation, `server/manage-accounts.mjs directory`, liste les comptes déjà liés à l’émetteur OIDC de l’annuaire, puis les y rattache sur confirmation. Ce lien vient d’un jeton vérifié, jamais d’une adresse. Un compte qui garde un mot de passe local n’est jamais pris dans un rattachement général, pour ne pas fermer le compte de secours.
- **Transmission** : deux temps, aperçu puis confirmation avec un reçu, comme un départ volontaire. Le reçu couvre la liste exacte des tableaux : un tableau créé entre-temps donne 409. Les préparations privées sont effacées, et la boîte le dit.
- **Invitations** : identifiant dérivé de l’empreinte par un second hachage, au format UUID, écrit dans `subject_id` du journal.
- **Journal** : trois réserves au lieu de deux. Un membre peut répéter à volonté les partages de ses propres tableaux ; rangés avec l’administration, ils chasseraient les retraits. Donc : administration de l’espace, partage des tableaux, contenus, 10 000 actions chacune. Le journal d’annuaire en a deux : suspensions et réactivations, puis créations et noms.
- **Noms** : refus à l’écriture dans une règle commune aux noms ; un nom reçu du fournisseur d’identité est nettoyé au lieu d’être refusé, pour ne pas bloquer une connexion.

## Résultat de la première session, 23 décembre 2026

Livrés et poussés, sans table, colonne ni index de plus : les points **1**, **3**, **4**, **8**, **11**, **12** et l’ajout du 23 décembre. Le point 2 vient du lot 36.

| Point | Ce qui est livré | Preuve |
|---|---|---|
| Ajout du 23 décembre, 8 | Inscription refermable ; comptes SSO antérieurs à l’annuaire rattachables ; mot de passe provisoire, sur le serveur | `account-administration`, `sessions`, `openshift-oidc` ; `closed-registration` |
| 1 | « Retirer et transmettre » : à soi ou à un autre membre actif, archives récupérables comprises, tout ou rien | `member-handover` : 200 tableaux avec panne au dernier ; `administration` |
| 4 | Onglet « Invitations » : auteur, date, expiration, « Révoquer » | `organization-invites`, `admin-invitations` |
| 11 | Quatre réserves de 10 000 actions dans le journal d’un espace ; deux dans ceux de l’annuaire et des groupes | `organization-audit-export` : 20 000 modifications, puis 20 000 partages, après un retrait |
| 12 | Contrôles et inversions du sens de lecture refusés dans tout nom écrit | `misleading-names` |
| 3 | « Voir mes espaces » ; le nom de l’espace ouvre le même menu dans l’administration, rubrique gardée | `my-spaces` |

### Décisions prises en autonomie

- **À montrer au propriétaire à la recette : la transmission au retrait.** Elle donne à la personne choisie l’accès à des tableaux que le propriétaire de l’espace ne pouvait pas ouvrir. Il choisit « Moi » par défaut, voit un nombre et jamais un titre. Les préparations privées et les notes privées non révélées de la personne retirée sont effacées, la boîte le dit.
- Quatre réserves au lieu de deux : un membre peut répéter les partages de ses propres tableaux, et le motif d’une classification ne doit partir ni avec eux, ni avec les contenus.
- L’effacement du journal va par paquets de 100 : une réserve pleine demande quelques millisecondes à compter. La lecture ignore tout de suite ce qui dépasse.
- Une invitation utilisée garde la personne pour sujet dans le journal, comme avant : la remplacer par l’identifiant du lien casserait le filtre « Objet » et les lectures par programme. Le journal ne dit donc pas quel lien a servi.
- Révoquer une invitation déjà utilisée répond 404 : la personne est peut-être entrée. Révoquer deux fois ne se plaint pas.
- La commande des comptes est dans `server/`, déjà empaqueté. Un compte qui garde un mot de passe local n’est rattaché à l’annuaire que s’il est désigné ; de même pour le propriétaire d’un espace.
- Une personne qui modifie sans cesse ses tableaux ferait échouer chaque confirmation de son retrait. Après un premier refus, la boîte relit et prévient ; la confirmation suivante vaut pour tout ce que la personne possède à cet instant.
- L’ancien retrait sans destinataire est aussi refusé quand il reste une archive récupérable.
- Les marques U+200E, U+200F et U+061C restent admises dans un nom de personne : l’arabe et l’hébreu s’en servent.

### Relecture

`enterprise-security-reviewer`, en lecture seule, sur tout le lot : aucun bloquant, quatre importants, dix mineurs. Les quatre importants sont corrigés, chacun avec un essai de refus : retrait empêché par la personne retirée, classification chassée du journal, archives laissées sans propriétaire, rattachement général d’un propriétaire d’espace. Corrigés aussi : compte affiché exigé pour les invitations, erreur de base pendant le contrôle des sessions, séparateurs de ligne dans un nom OIDC, `api-lecture.md`. Retrait de quelqu’un qui a 5 000 archives : 0,9 s.

### Limites

- Après un mot de passe provisoire, une page de tableau déjà ouverte peut encore écrire jusqu’au contrôle suivant, 25 s au plus.
- Une copie faite sans nouveau nom reprend un nom trompeur d’avant la règle.
- Le transfert de propriété est rangé avec le partage : des partages répétés peuvent le chasser du journal ; le retrait lui-même reste.
- La table des menaces n’a pas encore de ligne pour la transmission et le rattachement : à valider par une personne.
- Un paquet antérieur ramène chaque journal à 10 000 actions à sa première écriture : exporter le CSV avant un retour arrière.
- Le CSV du journal ne nomme pas l’ancien propriétaire d’un tableau transmis ; l’écran et la lecture par programme le font.
- La lecture par programme repart d’une nouvelle fenêtre dès qu’une réserve a perdu une action.
- Changer d’espace dans l’administration abandonne un réglage non enregistré, comme le retour à l’accueil.
- `scripts/check-compose-oidc.mjs` demande Docker : non joué ici.

### Reprise

Restent les points **5, 6, 7, 9, 10**, qui demandent tous une donnée nouvelle, donc l’accord de la session parente sur le schéma. Suivre « Ordre conseillé » et « Stockage et bascule ». Pour le point 5, les commandes à ouvrir aux administrateurs passent toutes par `requireOrganizationWithSso(…, true)` et `requireOrganizationOwnerWithSso`. Pour le point 7, `handOver` choisit l’héritier parmi les membres actifs : en exclure les invités.

Contrôles de la session : suite produit complète, puis les fichiers corrigés rejoués seuls ; `administration`, `my-spaces`, `admin-invitations`, `home`, `workspace` sous trois moteurs. Le parcours d’`administration` a planté une fois sous le Firefox du conteneur, pendant l’analyse axe, y compris sur la version d’avant le lot ; il passe à la dernière exécution.

## Deuxième session, 23 décembre 2026 : stockage et point 5

Accord de la session parente, pour le développement seulement : un contrat facultatif unique, additif, éteint par défaut. Rien n’a été activé sur une base réelle. Décision d’architecture : [ADR-0005](../../../docs/adr/0005-administrateurs-espace.md). Activation et retour : [guide](../../../docs/operations/administration-avancee.md).

### Matrice des droits du point 5

« Oui » suppose le contrat actif, une session valable, le compte affiché en en-tête et, si l’espace l’exige, une preuve d’identité récente. Sans le contrat : 404 pour tous sur les commandes nouvelles, et 403 pour un membre sur les anciennes. Sans session : 401.

| Commande | Propriétaire | Administrateur | Membre | Extérieur |
|---|---|---|---|---|
| Lire les rubriques de l’administration | oui | oui | 403 | 404 |
| Nommer ou retirer un administrateur | oui | oui, se retirer aussi | 403 | 404 |
| Changer le rôle du propriétaire, le retirer | 403 | 403 | 403 | 404 |
| Inviter, révoquer, créer ou renommer un salon | oui | oui | 403 | 404 |
| Donner un rôle dans un salon | oui, à soi aussi | oui, sauf à soi (403) | 403 | 404 |
| Donner un salon à un groupe d’annuaire | oui | oui, sauf s’il en fait partie (403) | 403 | 404 |
| Retirer un membre et transmettre ses contenus | oui, à soi aussi | oui, sauf à soi (403) | 403 | 404 |
| Supprimer un salon en déplaçant ses tableaux | oui | oui, sauf vers un salon qui les lui ouvrirait, archives comprises (403) | 403 | 404 |
| Publier la classification | oui | oui, sans lever une restriction de copie (403) | 403 | 404 |
| Poser une conservation | oui | oui | 403 | 404 |
| Lever une conservation | oui | 403 | 403 | 404 |
| Nom d’un tableau conservé qu’il n’ouvre pas | visible | masqué | 403 | 404 |
| Liens visiteurs, invitations aux activités | oui | lecture ; écriture 403 | 403 | 404 |
| Proposer de céder l’espace | oui | 403 | 403 | 404 |
| Voir la proposition | la sienne | si elle le vise | si elle le vise | 404 |
| Accepter | sans objet | si elle le vise, sinon 409 | si elle le vise, sinon 409 | 404 |
| Ouvrir le tableau d’un autre | selon ses accès | selon ses accès | selon ses accès | 404 |

### Ce qui est livré

- **Stockage.** `server/workspace-administration-schema.mjs` : les tables des points 5, 6, 7, 9 et 10, et quatre déclencheurs. Commande explicite avec sauvegarde. Démarrage classique ou roulant : rien n’est installé.
- **Point 5.** Nommer et retirer depuis la table des membres ; proposer l’espace, accepter, refuser ou annuler ; administration ouverte aux administrateurs ; libellés du journal.

| Preuve | Essai |
|---|---|
| `21e63d8` et `e45dd7c` ouvrent une base avec et sans le contrat ; retour en arrière, puis en avant | `workspace-administration-transition` |
| Sauvegarde et restauration ; contrat partiel ou modifié refusé ; ordres d’installation avec V3 et V13 | le même |
| Bascule roulante : deux serveurs réels, activation pendant que le premier sert | le même |
| Refus par rôle, compte changé, rôle affiché périmé, accord de la personne choisie | `organization-administrators` |
| Connexion obligatoire : preuve exigée, personne non liée ou suspendue refusée, redémarrage après la cession | le même |
| Parcours à trois comptes, 1440 et 390 px, analyse axe | `administrators.spec` |

La CI ne prenait que le dernier commit : ces essais, et deux plus anciens, s’y seraient déclarés ignorés. Le job des essais produit prend maintenant l’historique.

### Décisions prises en autonomie

- Vingt administrateurs au plus, en plus du propriétaire ; vingt et un après une cession, car l’ancien propriétaire le devient toujours.
- Une proposition vaut sept jours. Elle n’est montrée qu’aux deux personnes concernées, et l’administrateur n’en est pas averti.
- L’en-tête `X-Canevif-Account` et le rôle affiché ne sont obligatoires que si le contrat est actif : sans lui, le comportement d’avant ne change pas.
- Une invitation d’invité aura sa propre table, sans ligne parmi les invitations ordinaires. Sinon une image antérieure ferait entrer un membre.
- La base elle-même empêche d’être à la fois invité et administrateur.
- Le journal passe à cinq réserves : nominations, cession et retraits ont la leur, qu’un administrateur ne peut pas vider en renommant des salons.

### Relecture

La matrice a été **écrite après le code**, contrairement à la consigne ; les refus avaient été listés au point 5 et essayés. La relecture préalable par `enterprise-reviewer` n’a pas été faite. `enterprise-security-reviewer`, en lecture seule, sur le code : aucun bloquant, cinq importants. Trois sont corrigés, avec un essai : invitation d’invité sous une image antérieure, restriction de copie levée par un administrateur, journal vidé. Deux restent, dans les limites. Ces corrections n’ont pas été relues à leur tour.

Seconde lecture des quatre corrections de la première session : **retrait empêché** et **archives sans propriétaire** tiennent. **Rattachement général** tient au moment de la commande. **Classification chassée du journal** tient en partie, voir les limites.

### Limites

- **À montrer au propriétaire.** Un administrateur peut inviter un second compte à lui et lui donner un accès. Le journal le montre, rien ne l’empêche.
- **Connexion obligatoire.** Un propriétaire suspendu par l’annuaire empêchait l’installation de redémarrer. Corrigé à la troisième session.
- Un éditeur qui alterne deux niveaux plus de 10 000 fois chasse du journal les motifs des autres classifications.
- Une archive dont le délai de restauration est dépassé garde pour propriétaire une personne partie.
- Un administrateur peut retirer le propriétaire d’un salon ; celui-ci peut s’y remettre.
- Une page d’administration ouverte se ferme à son retour au premier plan, pas à l’instant du retrait. Le serveur refuse aussitôt.
- L’essai statique du droit d’administrer ne lit ni `store.mjs`, ni `index.mjs`, ni le SQL.
- Connexion obligatoire et annuaire : essayés avec des services simulés, pas avec un fournisseur réel.

### Reprise écrite à la fin de la deuxième session

Restaient, dans l’ordre, **6, 7, 9 et 10**. Leurs tables existent déjà : ne pas toucher au contrat. S’il faut le changer, le faire avant toute activation, sinon il faudra un second contrat.

**Point 6, conception retenue.** Désactiver retire l’appartenance : la cascade emporte salons, accès et administration, et l’essentiel est gardé dans `access` pour être rendu. Pour un tableau possédé, garder `boards.owner_id` et retirer aussi la ligne `owner` de `board_members`, car c’est elle qui donne l’accès : une image antérieure reste fermée. Exclure le propriétaire, soi-même et un compte de l’annuaire. Ne jamais rendre le rôle d’administrateur. Dans `redeemInvite`, traduire l’erreur `canevif_member_suspended` en 403 clair, avec la demande de réactivation. Les déclencheurs existants révoquent déjà les liens visiteurs.

**Point 7.** L’héritier d’un retrait ne peut pas être un invité. Compter les deux sortes d’invitations dans la limite de 50.

**Contrôles de la session**, sur la branche fusionnée. Suite produit : 2 804 réussis, aucun échec, 64 ignorés car ils demandent un réglage ou une ancienne version fournis à part ; les essais de ce lot n’en font pas partie. L’essai de cession sous connexion obligatoire a été ajouté ensuite et joué avec les essais du journal. `administrators`, `administration`, `my-spaces`, `admin-invitations`, `home`, `workspace`, `organization-retention` et `home-departures` sous trois moteurs ; douze autres parcours d’organisation sous Chromium seul.

**Un échec demeure** : « the administration works on a phone… » (`administration.spec`) plante le Firefox du conteneur pendant l’analyse axe. Il a réussi une fois, puis échoué à chaque reprise, et de même quatre fois sur quatre sur la version d’avant ce travail. Il passe sous Chromium et WebKit. À revoir dans la CI.

## Troisième session, 23 décembre 2026 : démarrage sous SSO et point 6

### Démarrage sous connexion obligatoire

Un propriétaire suspendu par l’annuaire, non lié au fournisseur ou absent n’arrête plus l’installation. Son espace reste fermé à tous, même avec une preuve fraîche, et rouvre sans relance quand la cause disparaît. Une ligne par espace dans le journal du serveur ; voir le [guide](../../../docs/operations/runbook.md#un-espace-fermé-au-démarrage). Une configuration ou une base invalide arrête toujours le démarrage. Essais : `organization-sso-closed`, `organization-sso-runtime`, `prepare-organization-sso`. L’ancien essai qui exigeait le refus de démarrer a été réécrit, puisque la règle change.

Décisions et limites :

- **À valider par le propriétaire.** Une suspension prononcée pendant le service ne ferme l’espace qu’à la relance suivante. Fermer aussitôt couperait toute une équipe sur un simple départ.
- Si le propriétaire est parti pour de bon, il faut le réactiver le temps de céder l’espace, ce qui demande le contrat d’administration. Aucune commande d’exploitation ne change le propriétaire.
- L’écran d’un membre lui propose toujours de vérifier son identité, ce qui ne suffit pas à rouvrir l’espace.
- Refermé après une réouverture, l’espace garde ses connexions en direct jusqu’à la fin de leur preuve ; les écritures sont refusées aussitôt. Ni réouverture ni refermeture ne s’écrivent dans le journal du serveur.
- Non essayés sur un espace fermé, seulement relus : connexion en direct, liens visiteurs, jetons de lecture, activités externes.

### Matrice des droits du point 6, écrite avant le code

« Oui » suppose le contrat actif, une session valable, le compte affiché en en-tête et, si l’espace l’exige, une preuve d’identité récente. Sans le contrat : 404 pour tous. Sans session : 401. « Désactivé » : personne désactivée dans cet espace.

| Commande | Propriétaire | Administrateur | Membre | Désactivé | Extérieur |
|---|---|---|---|---|---|
| Lister les personnes désactivées et leurs demandes | oui | oui | 403 | 404 | 404 |
| Désactiver un membre ou un administrateur, 50 au plus, tout ou rien | oui | oui | 403 | 404 | 404 |
| Se désactiver soi-même | 403 | 403 | 403 | 404 | 404 |
| Désactiver le propriétaire de l’espace | 403 | 403 | 403 | 404 | 404 |
| Désactiver un compte géré par l’annuaire | 409 | 409 | 403 | 404 | 404 |
| Voir ce qu’une réactivation rend, réactiver, refuser une demande | oui | oui | 403 | 404 | 404 |
| Voir l’espace dans son menu, marqué désactivé | sans objet | sans objet | sans objet | oui, son nom seul | non |
| Demander sa réactivation | 409 | 409 | 409 | oui, une à la fois | 404 |
| Entrer avec un lien d’invitation | déjà membre | déjà membre | déjà membre | 403, lien gardé | oui |
| Entrer par l’accès général d’un tableau de l’espace | selon le réglage | selon le réglage | selon le réglage | 404 | 404 |
| Lire, écrire, exporter, chercher un tableau de l’espace, même le sien | selon ses accès | selon ses accès | selon ses accès | 404 | 404 |
| Ses tableaux personnels et ses autres espaces | inchangés | inchangés | inchangés | inchangés | inchangés |

Une désactivation ne rend jamais le rôle d’administrateur, et ne transmet aucun tableau : la personne en reste propriétaire, sans pouvoir l’ouvrir.

### Point 6 livré

- **Serveur** : `server/organization-suspensions.mjs`. Neuf essais dans `organization-suspensions.test.mjs`, un sous connexion obligatoire dans `organization-sso-closed.test.mjs`.
- **Écran** : `src/admin/Suspensions.tsx` et `src/home/SuspendedSpaces.tsx`. « Désactiver » est dans ⋮ et pour les lignes cochées. Parcours `organization-suspensions` sous trois moteurs, écrans regardés à 1440 et 390 px.
- **Défaut ancien corrigé au passage** : une adresse longue élargissait les boîtes de l’administration à 390 px et coupait leur bouton.

Décisions prises en autonomie :

- Un onglet « Désactivés » remplace le statut et le filtre prévus dans la table. Il réunit les personnes et leurs demandes, celles qui attendent une réponse d’abord.
- Une ligne cochée puis cachée par un filtre n’est pas désactivée avec les autres.
- Après un refus, la personne attend sept jours avant de redemander.

Limites :

- Pour retirer pour de bon une personne désactivée, il faut d’abord la réactiver.
- Les invitations créées par un administrateur désactivé restent valables.
- Ce que seul le propriétaire d’un tableau peut faire attend sa réactivation.
- Sous une image antérieure, la personne désactivée peut recevoir un avis de demande d’accès pour un tableau qu’elle possède, sans pouvoir l’ouvrir.

- La réactivation rouvre l’accès général des tableaux possédés, ce que la boîte dit. Elle n’annonce pas les droits d’un groupe d’annuaire auquel la personne aurait été rattachée entre-temps.
- Le propriétaire désactivé d’un tableau reçoit encore un signal vide quand un membre demande à y accéder : ni nom, ni identifiant.
- Non essayé : une image antérieure pourrait ranger les lignes de désactivation avec les contenus, et les effacer si cette réserve est pleine.

Relecture par `enterprise-security-reviewer` : aucun bloquant, aucune voie d’accès restante trouvée. Deux points importants corrigés : un accès direct effacé par la restauration d’un tableau revenait avec la personne ; des retraits en boucle chassaient les cessions du journal. Retirer une personne désactivée répond maintenant 409 au lieu d’un faux succès.

### Relecture des trois corrections de la deuxième session

L’ancienne invitation d’invité tient. Deux défauts importants, corrigés avec un essai chacun :

- **Restriction de copie.** Un administrateur pouvait la lever en changeant les règles de détection ou l’ordre des niveaux. Avec le contrat actif, la classification automatique ne la lève plus ; le propriétaire du tableau garde la main.
- **Journal.** Nommer et retirer un administrateur en boucle chassait les retraits et les cessions. Cessions, retraits et nominations ont chacun leur réserve. Retraits, nominations et désactivations sont limités à 500 par personne et 2 000 par espace et par 24 heures ; le propriétaire échappe au second plafond. Ces limites valent aussi pour un départ volontaire, et sans le contrat pour les retraits.

Mineurs, laissés : la classification automatique garde un niveau restreint même quand elle devrait monter vers un niveau supérieur sans restriction, ou quand le texte détecté a été corrigé, jusqu’au choix du propriétaire du tableau ; un administrateur peut choisir un niveau par défaut sans restriction ; un brouillon préparé par un administrateur et publié par le propriétaire peut lever une restriction.

### Contrôles de la troisième session

Sur la branche fusionnée : `tsc` et `vite build` ; 268 essais serveur des fichiers touchés et voisins, aucun échec, 1 ignoré ; `organization-suspensions`, `administrators` et `my-spaces` sous trois moteurs. Avant la fusion : `administration`, `admin-invitations`, `home`, `workspace` et `home-departures` sous trois moteurs, avec le seul échec déjà connu, l’analyse axe qui plante le Firefox du conteneur. Suite produit entière : laissée à la CI.

Les corrections issues de la relecture n’ont pas été relues à leur tour.

### Reprise

Restent, dans l’ordre, **7, 9 et 10**. Leurs tables existent déjà : ne pas toucher au contrat. Écrire la matrice des droits avant le code.

- **Point 7, invités.** Ne jamais écrire une invitation d’invité dans `organization_invites` : une image antérieure en ferait un membre. Refuser par défaut. L’héritier d’un retrait ne peut pas être un invité. Compter les deux sortes d’invitations dans la limite de 50. La désactivation garde et rend déjà le type invité (`access.guest`) : l’essayer dès que les invités existent.
- **Point 9, fichiers.** Rien de commencé.
- **Point 10, couleurs.** S’accorder d’abord avec la session du lot 40, qui tient les sélecteurs de couleur. Aucun échange n’a eu lieu.

## Quatrième session, 23 décembre 2026

### Propriétaire parti pour de bon : matrice des droits, écrite avant le code

Une commande lancée sur le serveur, avec le compte de service. Aucune route, aucun bouton.

| Geste | Exploitant, sur le serveur | Propriétaire, administrateur, membre, invité, extérieur, visiteur |
|---|---|---|
| Voir le propriétaire et les personnes qui peuvent recevoir l’espace | oui, sans rien écrire | aucune commande |
| Confier l’espace à un membre ou un administrateur actif | oui, en nommant l’ancien et le nouveau propriétaire et en attestant le départ | aucune commande |
| Le confier à une personne extérieure, désactivée, suspendue par l’annuaire ou invitée | refusé | aucune commande |
| Le confier à qui possède déjà 20 espaces, ou n’est pas lié au fournisseur d’une connexion obligatoire | refusé | aucune commande |
| Lire la trace | par la base | propriétaire et administrateurs, dans le journal |

L’ancien propriétaire devient simple membre, sans administration, et garde ses tableaux : c’est le retrait qui les transmet ensuite.

### Matrice des droits du point 7, écrite avant le code

Mêmes conditions que pour le point 6. Sans le contrat : 404 pour convertir ou inviter un invité. « Invité » : personne entrée par une invitation d’invité, ou convertie.

| Commande | Propriétaire | Administrateur | Membre | Invité | Extérieur |
|---|---|---|---|---|---|
| Créer une invitation d’invité, la voir, la révoquer | oui | oui | 403 | 403 | 404 |
| Convertir un membre ou un administrateur en invité | oui | oui, sauf soi (403) | 403 | 403 | 404 |
| Convertir un compte de l’annuaire, ou une personne qui possède un tableau de l’espace | 409 | 409 | 403 | 403 | 404 |
| Convertir un invité en membre | oui | oui | 403 | 403 | 404 |
| Nommer un invité administrateur, lui proposer l’espace, lui transmettre des tableaux | 409 | 409 | 403 | 403 | 404 |
| Voir ses salons, en sortir, quitter l’espace | selon son rôle | selon son rôle | selon son rôle | oui | 404 |
| Lire, commenter, écrire dans un tableau | selon ses accès | selon ses accès | selon ses accès | selon ses accès | 404 |
| Entrer dans un tableau par l’accès général de l’espace | oui | oui | oui | 404 | 404 |
| Demander l’accès à un tableau | oui | oui | oui | oui, son propriétaire décide | 404 |
| Créer, dupliquer, ranger, restaurer ou recevoir un tableau dans l’espace | selon ses accès | selon ses accès | selon ses accès | 403 | 404 |
| Inviter, partager, créer un lien visiteur, une page intégrée ou un jeton de lecture | propriétaire du tableau | propriétaire du tableau | propriétaire du tableau | 403 | 404 |
| Télécharger l’archive réimportable d’un tableau | selon ses accès | selon ses accès | selon ses accès | 403 | 404 |
| Changer le niveau de classification, poser une copie liée (ajouté après la relecture) | selon ses accès | selon ses accès | selon ses accès | 403 | 404 |
| Copier un contenu, le garder dans sa bibliothèque (ajouté après la relecture) | selon ses accès | selon ses accès | selon ses accès | oui, sauf restriction de copie | 404 |

Deux barrières indépendantes. Un invité ne devient jamais propriétaire d’un tableau de l’espace : c’est vérifié dans la transaction qui l’écrirait. Et chaque adresse d’un tableau est refusée à un invité, sauf celles d’une liste ; un essai échoue si une adresse nouvelle n’est rangée ni d’un côté ni de l’autre.

### Livré

- **Propriétaire parti pour de bon** : `node server/manage-accounts.mjs owner`, avec ou sans le contrat. [Guide](../../../docs/operations/administration-avancee.md#remplacer-un-propriétaire-parti-pour-de-bon). Essai `organization-ownership-recovery`, espace fermé sous connexion obligatoire compris.
- **Point 7, invités** : invitation « Membre » ou « Invité », conversion dans les deux sens, filtre, onglet Invitations, journal. `server/organization-guests.mjs` tient la liste de ce qu’un invité peut demander. Essai `organization-guests`, côté serveur et navigateur ; écrans regardés à 1440 et 390 px.
- **Plafond du journal** : défaut trouvé en relisant la troisième session, corrigé. Un administrateur malveillant pouvait remplir le plafond commun, ce qui bloquait les autres et les départs volontaires. Chacun garde maintenant 50 gestes, et partir n’est plus refusé.

### Décisions prises en autonomie

- **À valider par le propriétaire.** L’ancien propriétaire reste simple membre au lieu d’être retiré d’office : la commande ne touche à aucun tableau.
- Le journal écrit « exploitation » comme auteur, sur deux lignes : l’ancien propriétaire, puis le nouveau. Il ne dit pas qui a lancé la commande.
- Pas de sauvegarde imposée : la commande se défait en échangeant les deux personnes.
- L’invitation ne préremplit pas le type : c’est un lien à copier, sans adresse, donc sans domaine à lire.
- Un invité ne change pas la classification et ne pose pas de copie liée, même s’il écrit dans le tableau. Il peut copier un contenu : l’empêcher seulement dans la bibliothèque ne protégerait rien.
- Quitter puis revenir : cinq départs par jour et par personne, puis attendre le lendemain. Ces règles de plafond valent aussi sans le contrat, car les retraits y étaient déjà comptés.

### Relectures

`enterprise-security-reviewer`, deux fois, en lecture seule.

- Les quatre corrections de la troisième session : restriction de copie, accès direct effacé et retrait d’une personne désactivée tiennent ; le plafond du journal avait le défaut ci-dessus.
- Cette session : aucun bloquant, deux importants corrigés. Un invité pouvait distinguer un tableau fermé d’un tableau inexistant ; après un passage par une image antérieure, un invité devenu propriétaire d’un tableau pouvait y approuver un accès. Corrigés aussi : conversion pendant une requête, compte invité pris par l’annuaire, rôle inexact dans le journal. Ces corrections n’ont pas été relues à leur tour.

### Limites

- Les deux gestes refusés à un invité éditeur, classification et copie liée, restent visibles à l’écran : le serveur répond par une phrase claire.
- Un essai du plafond dans la durée manque : à 2 000 gestes par jour, la réserve des retraits se renouvelle en cinq jours. De nombreux comptes complices pourraient aussi la vider par des départs.
- L’essai de la restriction de copie passe par une option injectée : aucun essai ne couvre son branchement réel dans `server/store.mjs`.
- L’aperçu de la classification automatique annonce des baisses de niveau qui seront refusées.
- Des propositions de cession répétées par le propriétaire peuvent chasser les plus anciennes du journal.
- Le contrôle de connexion obligatoire ne compte pas les invitations d’invité en attente.
- Passage par l’image `43a657c5` avec des invités : lu dans le code, pas essayé. De même pour une conversion pendant une requête et pour une page ouverte pendant une conversion.

### Contrôles

Sur la branche fusionnée, Node 24 : `pnpm check`, `pnpm build` ; 380 essais serveur des fichiers touchés et voisins, aucun échec, 6 ignorés ; `organization-guests`, `organization-suspensions`, `administrators`, `admin-invitations`, `home` et `workspace` sous trois moteurs. Avant la fusion : `administration`, `my-spaces` et `home-departures` sous trois moteurs, avec le seul échec déjà connu, l’analyse axe qui plante le Firefox du conteneur. Suite produit entière : laissée à la CI.

### Reprise

Restent **9, puis 10**. Leurs tables existent déjà : ne pas toucher au contrat. Écrire la matrice des droits avant le code.

- **Point 9, fichiers.** Rien de commencé. `organization_file_policies` porte `mode` (`all`, `none`, `except`, `only`), `kinds` et `revision`. La règle vise les visiteurs et les invités ; `organizations.isBoardGuest` les reconnaît. Voies à fermer : `attachments`, `attachment-pages`, `attachment-previews`, `attachment-transcripts`, `document-export`, lecture des visiteurs, versions, pages intégrées. L’archive est déjà refusée à un invité.
- **Point 10, couleurs.** Accord obtenu du lot 40 (`session_01MM9mMYBKpeJ9ogPHGUBaYW`) : **attendre son push**, qui ajoute l’opacité, puis poser la ligne « Couleurs de l’espace » dans `src/object-bar/ColorPanel.tsx`, juste avant le bloc `color-panel__own`, en passant par `choose`, qui remet l’opacité. Ne passent pas par ce panneau : `src/StickyPalette.tsx`, `src/SelectionColorSwatches.tsx`, `src/board-shell/DrawBar.tsx`, `src/board-shell/IconsPanel.tsx` et quatre champs du volet Propriétés. `ColorPanel` sert aussi aux visiteurs : la matrice dit que seules les personnes qui écrivent dans le tableau lisent la palette ; décider pour un visiteur qui contribue.

## Cinquième session, 23 décembre 2026

### Matrice des droits du point 9, écrite avant le code

Sans le contrat : 404 sur le réglage, et aucun fichier n’est restreint. La règle est lue dans la transaction qui rend le fichier.

| Commande | Propriétaire | Administrateur | Membre | Invité | Extérieur |
|---|---|---|---|---|---|
| Lire le réglage | oui | oui | 403 | 403 | 404 |
| Bloquer davantage de types | oui | oui | 403 | 403 | 404 |
| Autoriser un type bloqué | oui | 403 | 403 | 403 | 404 |

Sur un tableau de l’espace, pour un fichier d’un type bloqué :

| Voie | Propriétaire, administrateur, membre | Invité | Visiteur par lien, page intégrée |
|---|---|---|---|
| Nom, type et taille dans la liste | selon ses accès | oui, marqué « bloqué » | jamais |
| Télécharger, lire, `HEAD` | selon ses accès | 403 | jamais |
| Vignette, la lire ou la poser | selon ses accès | 403 | jamais |
| Pages d’un PDF, les extraire | selon ses accès | 403 | jamais |
| Sous-titres et transcription d’une vidéo | selon ses accès | 403 | jamais |
| Retirer ou rétablir | selon ses accès | 403 | jamais |
| Ajouter un fichier | selon ses accès | selon ses accès | jamais |

- « Jamais » : ces voies ne portent aucun fichier aujourd’hui, avec ou sans règle. Un essai le garde vrai.
- Versions, parcours, copies liées, bibliothèque personnelle et export du tableau perdent déjà le lien vers le fichier. Ce qui est posé sur le tableau, pages extraites comprises, est du contenu : la classification le protège, pas cette règle.
- La règle vaut aussi pour les fichiers que l’invité a lui-même ajoutés : un membre converti ne garde pas ses anciens fichiers.
- Le type jugé est celui que le serveur a vérifié dans le contenu à l’envoi, jamais le nom.

### Livré

- « Fichiers ouverts aux invités », dans Partage et visiteurs : tous, aucun, tous sauf certains types, certains types seulement. Un tableau déjà ouvert suit le changement sans être rechargé.
- Un invité ne voit plus la classification comme modifiable ni « Insérer une copie liée » ; le serveur refusait déjà les deux.
- Retour vers `43a657c5` essayé avec des invités : cette image les prend pour des membres tant qu’elle sert, puis ils redeviennent invités.

### Décisions prises en autonomie

- Un administrateur ferme des types, seul le propriétaire en rouvre. Il peut toutefois convertir un invité en membre, ce que le journal garde. À confirmer par le propriétaire.
- L’ajout d’un fichier reste permis à l’invité, même d’un type qu’il ne pourra pas relire.
- Le bouton « Placer X sur le tableau » s’annonce « Placer sur le tableau X » : son nom doit commencer par le texte affiché.

### Relecture de sécurité

Aucun bloquant, trois importants corrigés, chacun avec son essai :

1. Une vidéo renommée en `.m4a`, ou un PDF précédé d’autre chose et renommé en `.txt`, changeait de famille : refusés à l’envoi.
2. La page d’exploitation disait « tout continue » pour l’image qui connaît les invités sans connaître cette règle : elle leur rouvre les fichiers.
3. Un invité resté propriétaire d’un tableau à cause d’une image antérieure gardait ses partages : lien d’invitation, lien visiteur, jeton de lecture et audience sont refusés tant qu’il est invité.

Corrections de la session précédente : un tableau fermé et un tableau inexistant donnent la même réponse ; un invité propriétaire n’approuve aucun accès. Les deux tiennent, le point 3 complétant la seconde.

### Limites

- Une couverture de tableau prise sur un PDF en montre la première page à un invité.
- Une archive ZIP peut contenir n’importe quel document : la fermer aussi.
- Un texte dont le début contient l’en-tête d’un PDF est refusé, même sans le contrat.
- Un fichier envoyé avant ces contrôles garde le type reçu à l’envoi.
- Un invité suspendu peut être rattaché par l’annuaire ; un compte géré, pas encore dans l’espace, peut utiliser un lien d’invité. Aucun des deux n’y gagne de droit.
- L’import d’une archive native ne relit pas le rôle d’invité dans sa transaction.

### Matrice des droits du point 10, écrite avant le code

Sans le contrat : 404 sur les deux adresses, et aucun sélecteur ne change.

| Commande | Propriétaire | Administrateur | Membre | Invité | Extérieur, sans compte |
|---|---|---|---|---|---|
| Lire la palette dans l’administration | oui | oui | 403 | 403 | 404, 401 |
| Ajouter, modifier, retirer, ranger | oui | oui | 403 | 403 | 404, 401 |

| Depuis un tableau | Écrit dans le tableau, invité compris | Lit seulement | Aucun accès | Visiteur par lien, même contributeur |
|---|---|---|---|---|
| Lire les couleurs de l’espace du tableau | oui | 403 | 404 | jamais |

- L’adresse du tableau ne nomme pas d’espace : le serveur prend celui du tableau, dans la même transaction. Un tableau personnel rend une palette vide.
- La connexion d’organisation exigée par le tableau l’est aussi pour ses couleurs.
- La réponse au tableau porte les couleurs seules, sans révision ni auteur.
- Un visiteur ne les reçoit pas : son lien ouvre un tableau, pas les réglages de l’espace. Les couleurs déjà posées restent visibles.

### Livré, point 10

- Rubrique « Couleurs » de l’administration : jusqu’à 24 couleurs, ajoutées, modifiées, retirées et rangées en les glissant ou avec ↑ et ↓, puis enregistrées en une fois.
- « Couleurs de l’espace » avant « Mes couleurs » dans le sélecteur commun et la palette des post-it ; aussi dans l’outil Dessiner et le panneau Icônes. Les quatre champs natifs du volet Propriétés les proposent dans le sélecteur du navigateur.
- Elles sont relues à chaque ouverture : une couleur ajoutée arrive sans recharger le tableau. Un tableau personnel n’en montre pas et ne les demande pas.

### Décisions prises en autonomie, point 10

- Un visiteur par lien ne reçoit pas les couleurs, même s’il contribue.
- Les couleurs n’ont pas de nom : la table prévue n’en garde pas, et le code hexadécimal les annonce.
- Un administrateur dispose des mêmes droits que le propriétaire sur les couleurs : rien ici ne donne un accès.

### Limites, point 10

- Les thèmes de Mural, jeux de couleurs nommés, ne sont pas repris.
- Dans le volet Propriétés, l’affichage des couleurs proposées dépend du navigateur.
- Le champ « Taille du texte » de la barre d’objet porte `aria-expanded`, refusé par axe sur un champ numérique. Défaut antérieur à ce point, laissé au lot 40.
- Une ligne au journal par enregistrement, sans plafond : comme le renommage d’un salon, elle use la réserve des gestes d’administration.
- Après un déplacement sur un serveur sans ce contrat, une seule demande de couleurs reçoit 404.

### Relecture de sécurité, point 10

Aucun bloquant, trois importants corrigés avec leur essai :

1. « Réessayer » effaçait les couleurs non enregistrées après une panne : la saisie reste.
2. Un tableau personnel déplacé dans un salon, sans rechargement, ne montrait pas les couleurs.
3. Fichiers : un son renommé en `.mp4` passait pour une vidéo. Refusé. Un `.mp4` qui ne contient que du son l’est donc aussi : le renommer en `.m4a`.

Corrigés aussi : une teinte en cours de réglage quand la liste change ailleurs, une demande inutile pour un lecteur, la table de retour en arrière.

Notés, non corrigés :

- Un WebM sans image reste rangé parmi les vidéos ; un `.m4a` à images de chapitres est refusé.
- Un MP3 suivi d’un PDF, ou un en-tête de PDF sans numéro de version, garde sa famille déclarée.
- L’essai des partages d’un invité propriétaire ne couvre pas l’audience d’une activité ni le retour au statut de membre.

### Contrôles de la cinquième session

- `pnpm check` et `pnpm build` passent après fusion. Essais serveur des fichiers touchés : passent. Suites entières laissées à la CI.
- Parcours des fichiers et des couleurs sous Chromium et WebKit : passent. Sous Firefox, l’analyse axe fait tomber la page du conteneur ; les mêmes parcours sans cette analyse passent. À confirmer par la CI.
- Écrans regardés à 1440 et 390 px : réglage des fichiers, liste d’un invité, rubrique Couleurs, sélecteur, palette des post-it, outil Dessiner. Pas de capture du panneau Icônes ni du volet Propriétés avec ces couleurs.
- Aucune table modifiée, contrat éteint par défaut. Rien n’est déployé.
