# Lot 18 · Administration avancée

**But.** Donner à l’administration d’un espace de travail ce que Mural offre et qui manque encore : plusieurs administrateurs, comptes désactivés puis réactivés, contenus transmis au départ d’une personne, membres et invités, plusieurs espaces. L’audit des écarts (lot 17) y a ajouté le mot de passe perdu, les fichiers et les couleurs de l’entreprise. Tâche T33. Après le lot 15 ; relire aussi le lot 14, qui fait évoluer les droits et le stockage.

**Accord.** Décision A-004 du [registre](../../../docs/project/decisions.md) : développer ces points dans un lot séparé, donc retirable. Cet accord ne couvre ni une migration de données réelles, ni l’activation d’un stockage nouveau sur une installation, ni un déploiement.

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
- **Données** : aucune nouvelle. Étendre `transferOwnership` (`server/store.mjs`), avec sa ligne dans `board_ownership_transfers`, dont `server/board-version-capture.mjs` dépend. Journal : une ligne par tableau, avec la personne qui administre comme auteur. La personne qui reçoit est notifiée.
- **À trancher dans le plan** : un transfert ordinaire est refusé tant que des préparations privées existent (`frame_stage_transfer_blocked`), or la personne n’est plus là pour les effacer. Recommandé : les effacer, en le disant dans la boîte.
- **Refus à tester** : simple membre, personne extérieure, visiteur ; personne choisie hors de l’espace, désactivée, invitée, ou celle qui part ; retrait du propriétaire de l’espace ; tableau créé ou transmis entre l’ouverture de la boîte et la confirmation (409, puis relecture) ; deux retraits simultanés ; preuve d’identité absente. Les tableaux personnels et ceux des autres espaces ne bougent pas.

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
- **Choix recommandé** : un onglet « Invitations » dans Membres, avec la date d’expiration et « Révoquer ». Un lien n’est conservé que sous forme d’empreinte : montrer un identifiant dérivé, jamais l’empreinte ni le lien. Auteur et date de création sont dans le journal, pas dans la table.
- **Droits touchés** : ceux de qui administre l’espace.
- **Refus à tester** : lecture ou révocation par un membre ; lien révoqué puis ouvert (404 `organization_invite_unavailable`) ; révocation et utilisation simultanées, une seule gagne ; double révocation sans erreur.

## 5. Plusieurs administrateurs · donnée nouvelle

- **Mural** : une case dans les autorisations. Seul un administrateur en nomme un autre, et la retire de même.
- **Choix recommandé** : garder un propriétaire unique et ajouter le rôle « Administrateur », choisi avec le crayon de la table. Il a toute la page Administration, nomme et retire d’autres administrateurs, mais ni ne retire ni ne rétrograde le propriétaire. Le propriétaire peut transmettre l’espace à un administrateur, ce qui lui permet de partir.
- **Pourquoi pas plusieurs propriétaires** : l’index unique protège des anciennes versions du serveur, et garantit qu’il reste toujours quelqu’un.
- **Données** : table `organization_admins (organization_id, user_id, granted_by, granted_at)`, liée à `organization_members` et effacée avec elle. Ne pas modifier la table existante.
- **Droits touchés** : une seule fonction, « cette personne administre cet espace », remplace chaque test du rôle `owner` : `requireOrganization(…, true)`, `requireOrganizationOwnerWithSso`, `requireSpace(…, true)`, `isOwner`. Dresser la matrice complète avant de coder. **Aucun accès aux contenus** : comme le propriétaire, un administrateur n’ouvre que les tableaux où il a un rôle.
- **Refus à tester** : un membre se nomme lui-même ; un administrateur touche au propriétaire ; droit retiré pendant une action ou page ouverte (403, la page se ferme) ; deux administrateurs changent le même réglage (conflits de version existants) ; administrateur suspendu par l’annuaire ; preuve d’identité absente ; titre d’un tableau privé visible nulle part.
- **Journal** : nomination, retrait, transmission de l’espace.

## 6. Désactiver puis réactiver un compte · donnée nouvelle

- **Mural** : la personne perd l’accès à cet espace, garde ses contenus, reste dans la liste, inactive. Elle demande sa réactivation ; tout revient comme avant.
- **Choix recommandé** : « Désactiver » et « Réactiver » dans ⋮ et pour plusieurs lignes cochées (50 au plus). Statut « Désactivé » et filtre dans la table. La personne voit encore l’espace dans son menu, marqué désactivé, avec « Demander la réactivation », et rien d’autre : ni salon, ni tableau, ni nom. Les demandes arrivent dans un onglet, avec « Réactiver » et « Refuser ».
- **Portée** : cet espace seulement. Les tableaux personnels et les autres espaces restent ouverts, à la différence de la suspension par l’annuaire.
- **Données** : table `organization_member_suspensions (organization_id, user_id, suspended_by, suspended_at, access)`. Désactiver **retire les accès des tables existantes** (espace, salons, tableaux) et les garde dans `access` pour les rendre. Une version plus ancienne du serveur voit alors une personne retirée, pas une personne active. Une seconde table garde une demande de réactivation par personne.
- **Point faible à traiter dans le plan** : les tableaux que la personne possède. Leur propriétaire reste inscrit dans `boards.owner_id` et `board_members`, donc une version plus ancienne les lui ouvrirait encore.
- **Droits touchés** : la suspension de l’annuaire est testée dans une quinzaine de fichiers du serveur, et des déclencheurs SQL révoquent jetons et intégrations. Écrire une expression commune, l’appliquer partout, et un test qui échoue si un accès l’oublie. Les tableaux ouverts se ferment tout de suite, comme après un retrait. Les liens visiteurs, jetons et intégrations créés par la personne sont révoqués, et la confirmation le dit.
- **Refus à tester** : se désactiver soi-même, désactiver le propriétaire ; compte géré par l’annuaire (commande absente et refus du serveur) ; lecture, écriture, image, export, recherche, notification et connexion en direct d’une personne désactivée ; écriture envoyée hors ligne avant la désactivation ; demande répétée ou envoyée par une personne active, retirée ou extérieure ; réactivation qui rend exactement les accès d’avant, sans rouvrir les liens révoqués.

## 7. Distinguer membres et invités · donnée nouvelle

- **Mural** : le domaine de l’adresse décide. Un invité n’a que les salons où il est invité ; ⋮ le convertit en membre.
- **Choix recommandé** : la personne qui invite choisit « membre » ou « invité ». Le domaine ne fait que préremplir ce choix : l’adresse n’étant pas vérifiée, un droit tiré du domaine s’obtiendrait en s’inscrivant avec une adresse inventée. Badge « Invité », filtre, « Convertir en membre » et « Convertir en invité ».
- **Ce qu’un invité ne fait pas** : inviter dans un tableau, créer un lien visiteur, recevoir un tableau transmis, devenir administrateur. Ses salons fonctionnent comme aujourd’hui.
- **Données** : tables `organization_guests (organization_id, user_id, invited_by, joined_at)` et `organization_guest_invites (token_hash)`, car l’invitation doit porter son type.
- **Refus à tester** : chacune des quatre actions ci-dessus par l’interface et par l’API ; type changé dans le lien ; invité converti pendant une action ; ancienne invitation, qui reste une invitation de membre.
- **À laisser de côté** : dernier accès et désactivation après inactivité. Ils demandent d’enregistrer l’activité de chaque personne, une donnée personnelle dont le propriétaire doit décider.

## 8. Mot de passe perdu ou à changer · sans donnée nouvelle

- **Mural** : « mot de passe oublié » envoie un lien par e-mail. Une personne connectée le change depuis son profil. Avec Google ou Microsoft, c’est leur affaire.
- **Aujourd’hui** : ni l’un ni l’autre. Rien n’écrit `users.password_hash` après la création du compte.
- **Choix recommandé** :
  1. « Changer le mot de passe » dans « Mon compte », avec le mot de passe actuel. Les autres sessions du compte se ferment.
  2. Pour un mot de passe perdu, une commande d’exploitation lancée sur le serveur. Elle écrit un mot de passe provisoire, l’affiche une fois et ferme toutes les sessions. La page de connexion dit à qui s’adresser.
  3. Plus tard, l’envoi par e-mail, quand le propriétaire aura choisi un service.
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

## Ordre conseillé

Trop pour une seule session. Trois, dans cet ordre :

1. **Sans donnée nouvelle** : points 1, 4, 8 et 3. Livrables un par un, et utiles tout de suite.
2. **Stockage, puis points 5 et 6.**
3. **Points 7, 9 et 10.** Le moins urgent, puisque chaque salon est déjà privé.

## Stockage et bascule

- En mode roulant, le serveur compare le schéma exact au démarrage : une table de plus bloque la bascule. Regrouper les tables des points 5, 6, 7, 9 et 10 dans **un seul contrat facultatif**, désactivé par défaut, sur le modèle de la palette personnelle (`docs/operations/rolling.md`) et du mécanisme retenu par le lot 14.
- Sans ce contrat, le serveur ne l’annonce pas et l’interface masque les commandes. Jamais de commande visible qui échoue.
- **Retour en arrière, le piège du lot** : en mode classique, une image plus ancienne **démarre et ignore les tables qu’elle ne connaît pas** (`server/store.mjs` n’y compare le schéma que si l’un de quatre contrats connus est présent). Chaque donnée doit donc échouer du bon côté : un administrateur redevient simple membre, une personne désactivée reste sans accès. Un invité, lui, redevient membre : l’écrire dans le guide d’exploitation, avec les tableaux possédés du point 6. Le vérifier avec l’image précédente, pas seulement avec le code courant.
- La sauvegarde et la restauration emportent ces tables.

## Méthode

Écrire le plan et la matrice des droits dans cette fiche, avec un ADR pour les rôles. Relecture par `enterprise-reviewer` avant le code, puis par `enterprise-security-reviewer` sur le code. Une tranche par point, dans ses propres fichiers.

**Vérifier.** Pour chaque commande, côté serveur et par l’adresse : propriétaire, administrateur, membre, invité, personne désactivée, ancien membre, personne extérieure, visiteur, compte changé dans un autre onglet. 200 tableaux transmis en une fois. Image précédente sur les données nouvelles. Trois navigateurs, 1440 et 390 px, comparés aux pages citées.

**Hors sujet.** Facturation, tableau de bord d’entreprise, envoi d’e-mails, vérification des domaines, statistiques par personne.

**Résultat.** À remplir par la sous-session.
