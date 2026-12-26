# Lot 14 · Droits et animation

**But.** Combler quatre écarts avec Mural ([référence, section 9](../reference-mural.md#9-animation)) qui demandent de toucher aux droits ou aux données. Tâche T29. Après les lots 04, 06 et 07.

**Accord.** Le propriétaire a accepté le 22 décembre 2026 d’ajouter ces quatre points, donc une commande de droits, un rôle et des champs nouveaux. Cet accord ne couvre ni une migration de données réelles, ni un déploiement.

1. **Quitter un tableau.** Un participant retire son propre accès, depuis le menu ⋮ de l’accueil et le menu du titre, après confirmation. Dire ce qui arrive à ses objets, à ses favoris et à ses brouillons. Un propriétaire seul ne peut pas quitter son tableau. Un accès reçu par un salon ou un groupe d’annuaire ne se retire pas ainsi : l’expliquer.
2. **Plusieurs animateurs.** Le propriétaire donne et retire ce rôle à des membres. Lister dans le plan chaque commande aujourd’hui réservée au propriétaire (minuteur, verrous, outils, mode privé, vote, présentation, rassemblement) et dire laquelle s’ouvre. Partage, suppression et gestion des rôles restent au propriétaire. Un visiteur n’anime pas.
3. **Une case par outil.** Post-it, texte, tableaux et import se masquent aussi, chacun séparément. Le serveur refuse ce qui est masqué ; l’interface ne fait pas que le cacher.
4. **Son commun du minuteur.** L’animateur le choisit pour tous ; chacun peut couper le son sur son appareil.

**Méthode.** Écrire d’abord un plan court dans cette fiche : matrice des droits, champs facultatifs absents des tableaux existants, compatibilité pendant une bascule et après un retour à la préversion précédente, copies et sauvegardes. Le faire relire par `enterprise-reviewer` avant le code, puis relire le code par `enterprise-security-reviewer`. Un ADR pour le rôle d’animateur.

**Vérifier.** Tests négatifs pour chaque droit, côté serveur : lecteur, commentateur, éditeur, animateur, visiteur, ancien membre, droit retiré pendant l’action. Concurrence entre deux animateurs. Parcours à trois navigateurs, à 1440 et 390 px.

## Plan

Écrit avant le code le 22 décembre 2026. Rôle d’animateur : [ADR-0004](../../../docs/adr/0004-role-animateur.md).

**Ce que fait Mural**, relu le 22 décembre 2026 dans sa documentation publique (`designate-facilitators`, `manage-mural-members`, `custom-toolbar`, `use-the-timer-to-time-box-activities`, `facilitation-superpowers`) : le propriétaire seul désigne les animateurs, dans « Personnes », en cliquant une personne puis « peut animer » dans la liste des droits ; une étoile les signale ; un animateur garde tous les outils ; masquer un outil n’empêche pas de copier un objet déjà posé ; le son est choisi par l’animateur, « Aucun » compris, et tout le monde l’entend. Quitter un tableau n’y est pas décrit.

Relu le même jour pour la règle des commandes (`summon-collaborators-in-a-mural`, `highlight-content-with-the-laser-pointer`, `facilitation-superpowers`, `presentation-mode`, `hide-cursors-for-collaborators`) : rassembler, pointer au laser, lancer le mode privé et préparer le plan sont réservés aux animateurs, qui seuls ouvrent les « superpouvoirs » ; tout le monde peut présenter. Aucune limite de rôle n’est écrite pour suivre quelqu’un ou réagir.

### Matrice des droits

`=` : inchangé. **En gras** : ce que ce lot ouvre ou retire. Un visiteur et un ancien membre n’animent jamais.

Règle à appeler au serveur, pour ce lot et les suivants : `facilitation.canFacilitate(board, userId)` dans une transaction, avec le `board` rendu par `requireBoard*` ; `store.canFacilitate(boardId, userId)` ailleurs. `requireFacilitator` refuse directement, dans `server/store.mjs` et `server/live.mjs`. Dans la page : `facilitating`.

| Commande | Visiteur | Lecteur, commentateur | Éditeur | Animateur | Propriétaire |
|---|---|---|---|---|---|
| Minuteur : lancer, ajouter, pause, reprendre, arrêter | non | non | non | **oui** | oui |
| Minuteur : choisir le son commun (nouveau) | non | non | non | **oui** | oui |
| Minuteur : couper le son sur son appareil | oui | oui | oui | oui | oui |
| Outils des participants : régler | non | non | non | **oui** | oui |
| Outils masqués : créer quand même | non | non | non | **oui** | oui |
| Outils masqués : copier un objet présent, annuler une suppression | selon son lien | non | **oui** | oui | oui |
| Verrou d’animation : poser, lever, par lot | non | non | non | **oui** | oui |
| Verrou ordinaire | non | non | oui = | oui | oui |
| Vote sur les objets : lancer, supprimer | non | non | non | **oui** | oui |
| Vote sur les objets : terminer | non | non | si le réglage le permet = | **oui** | oui |
| Question à choix : lancer, fermer | non | non | non | **oui** | oui |
| Mode privé : lancer, régler, révéler toutes les notes | non | non | **non, retiré** | **oui** | oui |
| Mode privé : terminer la manche | non | non | si le réglage le permet = | **oui** | oui |
| Mode privé : lire le texte des autres avant la fin | non | non | non | **non** | non |
| Groupes d’atelier : ouvrir, répartir, fermer | non | non | non | **oui**, un seul meneur à la fois | oui ; il peut aussi fermer ceux d’un animateur |
| Rassembler : amener sur sa vue tout le monde, ou une personne | non | non | **non, retiré** | oui | oui |
| Prendre la main : retenir la vue du groupe (lot 08) | non | non | non | **oui** | oui |
| Masquer les curseurs des participants (lot 08) | non | non | non | **oui** | oui |
| Proposer sa vue, à tous ou à une personne | non | non | oui = | oui | oui |
| Pointeur laser | non | non | **non, retiré** | oui | oui |
| Plan de présentation : ajouter, retirer, déplacer, renommer, consignes, ordre des zones présentées | non | non | **non, retiré** | oui | oui |
| Présenter, activités, enregistrer l’écran | selon la commande = | = | oui = | oui | oui |
| Présentation commune : lancer | non | non | oui = ; **non** pendant que l’animation retient la vue du groupe | oui | oui |
| Suivre quelqu’un, réagir, voter, lire les résultats publiés et le plan | selon son lien | oui = | oui = | oui | oui |
| Menu « Animer » | non | **non, retiré** | **non, retiré** | oui | oui |
| Classement public d’un quiz, lien d’activité sans compte | non | non | non | non | oui = |
| Révélation préparée d’une zone, vue de départ, limites du canevas | non | non | non | non | oui = |
| Partager, inviter, changer ou retirer un droit, désigner un animateur, voir les adresses | non | non | non | non | oui = |
| Répondre à une demande d’accès, ouvrir ou fermer un lien visiteur | non | non | non | non | oui = |
| Changer de salon, dupliquer, lever une restriction de classification | non | non | non | non | oui = |
| Vue partagée d’une grille, présentation d’une copie liée | non | non | non | non | oui = |
| Renommer, versions, couverture, intégrations, archiver, transmettre | non | non | non | non | oui = |
| Quitter le tableau (nouveau) | sans objet | **oui** | **oui** | **oui** | non |

Les droits se vérifient dans la transaction de chaque commande. L’interface les reflète sans les remplacer.

Qui n’anime pas garde, dans le menu du titre, une entrée **« Atelier »** : résultats des votes, question à choix, activités, groupes d’atelier, présentation commune, enregistrement de l’écran. Le minuteur s’ouvre depuis l’horloge affichée.

### Où sont gardées les données

Aucune table, colonne, index ni déclencheur nouveau : le schéma reste identique octet pour octet, donc la bascule et le retour restent possibles sans migration.

- **Fiche d’animation du tableau** : une ligne close de `board_activities`, la table des animations, comme le vote de l’[ADR-0003](../../../docs/adr/0003-votes-sur-les-objets.md). Son champ JSON `settings` vaut `{ "voting": false, "facilitation": { … } }`. Son rang est négatif : elle n’est jamais l’activité la plus récente. Elle n’existe pas tant qu’aucun réglage nouveau n’est fait ; absente, tout se passe comme aujourd’hui.
- `facilitation.owner`, `facilitation.since` et `facilitation.members` : le propriétaire qui désigne, la dernière transmission du tableau connue à ce moment (`board_ownership_transfers`) et, pour chaque animateur, l’empreinte de sa portée d’écriture (`board_draft_scopes`). La désignation ne vaut que si la personne est encore éditrice avec cette même portée, et si le tableau n’a pas été transmis depuis. Un droit perdu puis rendu, même par l’image précédente, ne redonne donc jamais le rôle. 50 animateurs au plus.
- `facilitation.tools` : liste des outils masqués et version du réglage. Les trois colonnes existantes restent écrites ; chacune se ferme dès qu’un seul outil de son groupe est masqué (`images` pour les images et les icônes, `shapes` pour les formes et les cartes mentales, `drawing`). La version précédente se montre ainsi plus stricte, jamais plus permissive, sur ces outils. Si elle change ce réglage, sa version ne correspond plus : ses trois cases font foi et les autres outils réapparaissent.
- `facilitation.timerSound` : carillon, cloche, marimba ou aucun ; absent, le carillon.

Les déclencheurs `board_workshop_tools_guard` et `board_workshop_shape_tools_guard` ne connaissent que le propriétaire et ces trois colonnes. Pour une écriture permise au-delà, le serveur lève la limite le temps d’insérer la ligne, dans la même transaction, puis la rétablit, y compris en cas d’erreur. Ils restent la seconde barrière pour tous les autres ; ils ne couvrent ni les post-it, ni le texte, ni les tableaux, ni les visiteurs, que seul le contrôle du serveur arrête.

### Bascule, retour, copies

| Moment | Effet |
|---|---|
| Première mise en service | rien ne change tant qu’un réglage nouveau n’est pas fait |
| Page ouverte avec l’ancienne interface | elle garde ses trois cases ; un refus du serveur s’affiche |
| Interface nouvelle, serveur ancien | les commandes nouvelles restent masquées : le serveur les annonce dans `snapshot` |
| Retour à la préversion précédente | seul le propriétaire anime ; formes, images et dessin restent limités, par groupe entier ; les autres outils réapparaissent ; chacun retrouve son son ; les verrous posés restent, le propriétaire les lève |
| Retour à l’image `856a63a`, sans le vote sur les objets | comme ci-dessus, et la fiche paraît dans les activités sous le nom « Réglages de l’animation », close et sans réponse : dernière activité affichée si le tableau n’en a pas d’autre, sinon en fin d’historique. Ses réglages arrivent alors à la page de chaque membre : identifiants déjà connus, empreintes et outils masqués, aucun secret |
| Nouvelle mise en service ensuite | les animateurs restés éditeurs retrouvent leur rôle |
| Dupliquer, modèle, archive exportée, version | rien n’est repris, comme les membres et les outils aujourd’hui |
| Archiver, restaurer | les désignations sont effacées avec les accès |
| Transmettre la propriété | la nouvelle personne sort de la liste ; l’ancienne redevient simple éditrice ; les autres animateurs le restent |
| Sauvegarde de la base | la fiche y est comprise |

### 1. Quitter un tableau

`GET` et `DELETE /api/boards/:id/membership`. Même traitement qu’un retrait par le propriétaire, déclenché par la personne elle-même.

- **Retiré** : l’accès, le favori, les brouillons d’écriture, les notifications et le suivi des commentaires du tableau, les notes de présentation, les propositions déposées dans les documents, les post-it privés en attente, le rôle d’animateur. Une carte confiée à cette personne n’a plus de responsable. La confirmation le dit. **Gardé** : objets, commentaires, réactions et votes donnés, toujours à son nom.
- **Tableau gelé par la rétention** : partir reste possible. Le gel protège le tableau, ses fichiers et ses versions ; la personne pouvait déjà effacer elle-même ses post-it privés.
- **Avant de partir**, l’interface attend l’enregistrement de ses modifications ; hors ligne, elle le refuse.
- **Refus expliqués** : propriétaire (« transmettez ou archivez »), accès venant d’un salon ou d’un groupe d’annuaire, en tout ou en partie : rien n’est alors retiré.
- Entrées : menu ⋮ de l’accueil et dernier groupe du menu du titre, avec confirmation. Après le départ, retour à l’accueil.

### 2. Plusieurs animateurs

`PUT /api/boards/:id/facilitators/:userId`, propriétaire seul, vers un membre éditeur. Un lecteur ou un commentateur doit d’abord devenir éditeur. Chaque membre voit qui anime (étoile), sans adresse. La perte du rôle prend effet à la commande suivante et ferme les groupes d’atelier menés par cette personne ; minuteur, vote et verrous en place restent. Deux animateurs : les commandes gardent leurs versions et jetons actuels ; le second reçoit un refus et relit l’état. Une organisation garde trace de la désignation et du départ dans son journal.

### 3. Une case par outil

Onze cases, dans l’ordre de la barre : post-it, texte, formes et connecteurs, icônes, images, cartes mentales, tableaux et zones, dessin, autres contenus (carte, document, code, graphique), bibliothèque de contenu, importer.

- Le refus se fait à l’unique point d’écriture des objets (`writeOperation`), donc aussi pour les lots, les zones en grille et les conversions. Une conversion vers un type masqué est une création. Les écritures des visiteurs et les post-it privés passent par d’autres chemins : même contrôle, ajouté sur chacun.
- **Permis malgré tout** : remettre un objet supprimé ; doubler un objet présent ou supprimé depuis moins de trente minutes (comme dans Mural) ; révéler une manche privée. Dans les deux premiers cas, le serveur relit l’objet d’origine et exige le même outil et, pour une image ou une vidéo, le même fichier. La page nomme cet objet dans l’identifiant de la commande, `copy:<objet>:<uuid>` : une seule lecture par copie, quelle que soit la taille du tableau.
- **Copie liée** : elle suit l’outil de son original, pas celui de l’étiquette qui la porte.
- **Bibliothèque de contenu** (lot 19) : sa case retire la pose, et chaque objet posé suit aussi la case de son propre outil. Garder un contenu n’ajoute rien au tableau : cela reste permis. Annuler une pose, ou la rétablir, ne demande aucun outil. Deux limites sans gain pour personne : un contenu à cartes liées, rétabli sous de nouveaux identifiants, est refusé quand la case est retirée ; et le serveur accepte sans cette case un contenu posé sous les seuls identifiants d’objets supprimés, si l’outil de chacun reste proposé.
- **Importer** : le serveur refuse l’envoi de fichiers, la pose de leurs pages et les vidéos ; les pages d’un fichier ne dépendent que de cette case. Un fichier lu dans le navigateur (CSV, Excel, Word, Mermaid, Draw.io) donne des objets ordinaires : ils sont refusés si leur propre outil est masqué, sinon le serveur ne peut pas les distinguer d’objets posés à la main.
- **Refus** : l’interface donne la raison et rend le texte d’un post-it refusé.
- Un jeton d’API écrit au nom du propriétaire : il n’est pas limité.
- Un visiteur contributeur suit les mêmes limites pour ce que son lien lui permet de créer.

### 4. Son commun

Action `timer-sound` de `POST /workshop`. Le choix part avec l’état du minuteur à tous, visiteurs compris. « Couper le son sur cet appareil » est gardé dans le navigateur. L’ancien choix local ne sert plus que face à un serveur ancien.

### Relectures du plan

`enterprise-reviewer` et `enterprise-security-reviewer`, 22 décembre 2026, en lecture seule. Deux points bloquants, les deux premiers du tableau. Tous les constats ci-dessous sont corrigés dans le code, chacun avec son test :

| Constat | Correction |
|---|---|
| Remettre un objet supprimé permettait de créer n’importe quoi sous son identifiant | l’objet d’origine est relu ; même outil, même fichier |
| Un visiteur échappait aux limites, sauf pour le stylo | contrôle sur ses créations et ses liens |
| La recherche d’une copie parcourait tout le tableau | l’objet copié est nommé ; sur un tableau de 10 000 objets, une copie coûte autant qu’une création ordinaire |
| Le rôle survivait à un retrait direct (droit maintenu par un groupe) ou à deux transmissions faites par la version précédente | rôle effacé avec l’accès direct ; désignation liée à son propriétaire |
| Un animateur en retard arrêtait le minuteur ou la question d’un autre | jeton du minuteur et identifiant de la question, facultatifs pour une page ancienne |
| La version précédente rouvrait les images quand seules les icônes étaient masquées | colonne fermée dès qu’un outil du groupe est masqué |
| « Importer » dépendait aussi de « Images » et « Tableaux et zones » ; copies liées mal classées | outil d’origine transmis au contrôle |
| Un départ effaçait plus que la liste annoncée | liste et confirmation complétées |
| `POST /workshop` sans cadence ni contrôle du compte annoncé | 60 commandes par 10 s et par personne ; compte exact |
| Suppression d’un vote sans trace | inscrite au journal de l’organisation, sans son titre |

Point non suivi : un visiteur peut encore rétablir sa propre note effacée quand « Post-it » est masqué. C’est la règle des membres, et le serveur reprend le contenu de son propre journal, jamais celui du visiteur.

### Relectures du code

Mêmes relecteurs, 22 décembre 2026, en lecture seule. Aucun point bloquant ; onze constats importants, tous corrigés, chacun avec son essai :

| Constat | Correction |
|---|---|
| Une copie pouvait nommer un objet supprimé depuis longtemps | l’objet est présent, ou coupé depuis moins de trente minutes |
| Qui lançait une manche privée la conduisait encore après avoir perdu le rôle | la conduite suit le rôle, pas l’auteur |
| Doubler une grille était refusé quand « Tableaux et zones » était retiré ; annuler une conversion aussi | permis : le serveur vérifie lui-même l’opération d’origine |
| Une connexion ouverte avant une transmission gardait la conduite des groupes | le rôle est relu en base à chaque commande |
| Une désignation revenait si une version précédente transmettait le tableau puis le rendait | elle est liée à la dernière transmission |
| Un post-it portant un croquis passait par la case « Post-it » seule ; un losange pouvait se faire passer pour un nœud de carte mentale | chaque outil dont la création a besoin est contrôlé |
| « Vous avez quitté » s’affichait avant toute demande, et pour un tableau introuvable | annoncé après une demande envoyée et un refus précis |
| Une importation ou des post-it en série se fermaient, texte perdu, quand l’outil disparaissait ou que le réseau tombait | la fenêtre reste, avec la raison |
| Le texte d’un objet refusé n’était pas rendu pour tous les types ni avec le focus | rendu pour tout objet écrit, champ sélectionné |
| Le réglage des outils et les commandes refusées échappaient à la cadence | 60 par dix secondes, refus compris |
| Des commandes restaient proposées sans leur outil : croquis, liaison prolongée, regroupements, cartes du Kanban, maquettes | elles disparaissent avec lui |

Seconde passe de sécurité après ces corrections : aucun point bloquant ni important, huit points mineurs. Six sont corrigés ou couverts par un nouvel essai : conduite des groupes relue en base, rassemblement après un retrait, dessin copié avec un autre tracé, regroupement refusé sans le plan, fenêtre « Quitter » face à un serveur ancien ou à un accès retiré, ordre de présentation ouvert aux éditeurs. Un tenait à la rédaction de l’ADR sur la transmission du tableau. Le dernier est accepté et écrit dans l’ADR : une manche privée ouverte avant la mise à jour par un simple éditeur.

Troisième lecture de sécurité, limitée au suivi de vue, à l’ordre des zones et aux copies : rien de bloquant ni d’important, six points mineurs. Quatre sont corrigés, chacun avec son essai :

- un éditeur pouvait mettre fin à la vue retenue en lançant une présentation commune ;
- une simple proposition de suivi déplaçait d’office les pages restées sur l’ancienne version ;
- les curseurs restaient masqués quand la seule personne présente qui anime était sur une telle page ;
- la copie liée d’un post-it à croquis n’était contrôlée que sur « Post-it ».

Deux sont acceptés, avec leur raison dans les décisions : la zone écartée puis remise, et la forme d’un nœud changée après coup.

### Décisions prises en autonomie

| Choix | Autres options | Raison | Revenir en arrière |
|---|---|---|---|
| Rôle gardé dans une ligne JSON existante | table dédiée avec migration ; marque dans la portée d’écriture | aucune migration, retour possible sans geste d’exploitation ; changer la portée ferait perdre des modifications en cours | effacer la ligne : le propriétaire redevient seul animateur |
| Un animateur est d’abord éditeur | l’ouvrir aux lecteurs | il pose des verrous et écrit ; Mural le range au-dessus d’« éditer » | élargir le contrôle dans `server/facilitation.mjs` |
| Lancer et régler le mode privé, rassembler, laser et modifier le plan sont réservés aux animateurs (décision A-007 de la session parente) | les laisser à tout éditeur, comme avant ce lot | règle de l’aide de Mural ; le propriétaire demande la même fonction avec le même résultat. Un éditeur perd ces commandes tant que le propriétaire ne l’a pas désigné | annuler le commit `7e0a3db0`, ou un seul contrôle par commande |
| Le menu « Animer » disparaît pour qui n’anime pas ; « Atelier », dans le menu du titre, garde résultats, question, activités, groupes et présentation commune | tout laisser dans « Animer », avec des commandes grisées | comme Mural, sans fermer ce qui reste ouvert à tous | rendre « Animer » visible à tous dans `src/App.tsx` |
| Qui a lancé une manche privée ne la conduit plus s’il n’anime pas ; une manche ouverte avant la mise à jour par un simple éditeur se termine par le propriétaire ou un animateur | lui laisser sa manche | un rôle retiré doit s’arrêter à la commande suivante | rétablir l’auteur de la manche dans `moderator`, `server/private-workshop.mjs` |
| Un éditeur propose sa vue, à tous ou à une personne ; seul un animateur amène, retient la vue ou masque les curseurs. Le lot 08 a écrit ces commandes pour le propriétaire ; ce lot les ouvre à l’animateur | les garder au propriétaire | règle de l’aide de Mural | `requireAnimator` dans `server/follow-control.mjs` |
| L’ordre des zones présentées suit la règle du plan | le laisser aux éditeurs | écarter une zone change ce que la prochaine présentation montre ; un éditeur pouvait même la vider | contrôle dans `server/presentation-sequence.mjs`, `facilitating` de la fenêtre « Ordre de présentation » dans `src/App.tsx` |
| Une zone écartée de la présentation, supprimée puis remise par un éditeur, revient en dernier et visible | lui rendre son rang et son exclusion | règle déjà en place et testée ; une zone neuve, qu’un éditeur peut toujours poser, y entre de la même façon | comparer l’identifiant sans la génération dans `authoritativeOrder`, `server/presentation-sequence.mjs` |
| Changer la forme d’un objet déjà posé reste permis sans « Formes et connecteurs », nœud de carte mentale compris | le refuser | c’est un réglage de style ; seule la création suit les outils | contrôler `shape` dans `createdObject`, `server/workshop-tools.mjs` |
| Une zone liée montre tout son contenu, traits compris, même si « Dessiner » est retiré | relire chaque objet de la zone d’origine | elle suit en direct un autre tableau, où l’on peut dessiner après l’avoir liée : le contrôle ne tiendrait pas. La case « Tableaux et zones » la retire | contrôler le contenu dans `server/store.mjs`, création d’une copie liée |
| Au collage d’un texte, une forme dont l’outil est retiré garde sa place, grisée, avec sa raison | la faire disparaître | la fenêtre du lot 16 le fait déjà pour les formes que le texte dépasse | retirer `offeredPaste` dans `src/App.tsx` |
| Un croquis dans un post-it suit la case « Dessiner » ; les composants de maquette suivent « Formes et connecteurs » | les rattacher à « Post-it » et « Autres contenus » | c’est le même geste et le même objet que l’outil retiré | `creationTools` dans `server/participant-tools.mjs`, `wireframeChoices` dans `src/App.tsx` |
| Annuler une conversion et doubler une grille restent permis quand leur outil est retiré | les refuser comme une création | le serveur vérifie lui-même la preuve de l’opération d’origine ; rien de nouveau n’entre | retirer `verifiedRepeat` dans `server/store.mjs` |
| Copie à l’identique permise pour un outil masqué | tout refuser | c’est ce que fait Mural ; la copie n’ajoute aucun contenu nouveau | retirer l’exception dans `server/workshop-tools.mjs` |
| Onze cases au lieu des sept demandées par la fiche | garder « formes et cartes mentales » et « images et icônes » ensemble | « une case par outil », comme dans Mural | regrouper les cases dans `ToolsCard` |
| La bibliothèque de contenu a sa case ; garder un contenu reste permis quand elle est retirée | la rattacher à « Importer » ; fermer aussi l’enregistrement | c’est un outil de la barre, et l’enregistrement n’écrit rien sur le tableau | retirer `library` de `participantTools` et le contrôle de `server/scene-placement.mjs` |
| Copie déclarée par l’identifiant de la commande | un champ nouveau dans le protocole ; chercher un objet identique | passe par la file hors ligne, les lots et un serveur ancien sans rien changer | retirer `copyOperationId` : les copies d’un outil masqué redeviennent refusées |
| Le texte et le style d’une copie peuvent changer aussitôt | figer la copie | un participant modifie déjà tout objet présent ; copier un post-it puis l’écrire est donc possible malgré la case, comme dans Mural | exiger un contenu identique dans `repeatsObject` |
| Le propriétaire peut fermer les groupes ouverts par un animateur | attendre qu’il les ferme | il reste responsable du tableau | retirer `closesForOwner` dans `server/breakout-frames.mjs` |
| Une fenêtre de saisie ouverte (post-it en série, importation) reste ouverte si l’outil est retiré ou si le réseau tombe | la fermer | fermer perdait le texte écrit | conditions d’ouverture dans `src/App.tsx` |
| Le verrou d’animation reste un frein à l’archivage, même posé par un animateur | lever les verrous en archivant | règle existante ; le propriétaire peut tout lever d’un geste | lever les verrous dans l’archivage |
| Régler les outils ne laisse pas de trace au journal ; désigner, retirer, partir et supprimer un vote en laissent une, dans une organisation seulement | tout tracer | un réglage d’atelier change souvent ; un tableau personnel n’a pas de journal | ajouter un type dans `server/organization-audit.mjs` |
| Accès mixte (direct et salon) : départ refusé en entier | retirer la seule part directe | la personne croirait être partie et garderait l’accès | accepter le retrait partiel dans `membership` |
| Le texte d’un objet refusé revient dans une fenêtre, à copier | le perdre ; garder l’objet en local | un outil retiré pendant la saisie ne doit rien faire perdre | retirer `RefusedText` : le message seul reste |
| Le rôle se donne à trois endroits : avatar, volet « Personnes », « Partager » | un seul endroit | Mural le propose dans la liste des personnes ; les personnes hors ligne ne sont que dans « Partager » | retirer « Peut animer » de `PeoplePanel` ou du menu de l’avatar |
| Une forme copiée d’un autre tableau reste refusée quand « Formes et connecteurs » est retiré | la laisser entrer | elle n’est pas déjà sur ce tableau ; ce serait un outil de création | élargir le contrôle dans `server/workshop-tools.mjs` |

### Preuve de la bascule et du retour

`tests/product/facilitation-rollback.test.mjs`, joué face à l’image déployée `856a63a` et à la préversion `6f90e49d`. Il demande la version antérieure exacte et s’ignore sans elle ; la commande est en tête du fichier.

- Les deux versions se relaient sur la même base dans les deux sens, l’une démarrant pendant que l’autre sert encore. Le schéma reste identique octet pour octet.
- La recherche de `PREVIOUS` dans `.github/workflows` ne donne rien : comme les autres preuves de retour, ces essais ne tournent pas en CI. Ils se rejouent à la main avant une préversion.
- Au retour : le tableau s’ouvre, seul le propriétaire anime, images et icônes restent fermées, les post-it reviennent, le minuteur continue, la fiche reste intacte. `856a63a` la montre parmi les activités, close et vide ; `6f90e49d` non.
- À la nouvelle mise en service : les animateurs restés éditeurs retrouvent leur rôle ; une personne retirée puis réinvitée par l’ancienne version ne l’a pas ; un réglage d’outils changé entre-temps l’emporte ; après une propriété transmise par l’ancienne version, plus personne n’est animateur, même si elle revient ensuite à la première personne.

**Résultat.** Livré le 22 décembre 2026. Code : `server/facilitation.mjs`, `server/participant-tools.mjs`, `server/workshop-tools.mjs`, `src/facilitation/`, `src/LeaveBoardDialog.tsx`. Le schéma SQLite n’a pas changé.

- **Quitter un tableau** : « Quitter le tableau », dans le menu ⋮ de l’accueil et en bas du menu du titre. La confirmation dit ce qui est effacé et ce qui reste. Propriétaire, ou accès reçu par un salon ou un groupe : la raison du refus est expliquée.
- **Plusieurs animateurs** : le propriétaire coche « Peut animer » depuis l’avatar, « Personnes » ou « Partager ». Une étoile signale qui anime. Le rôle s’ouvre et se ferme en direct, sans recharger la page. Cela lève l’écart « Animation » du lot 06 : un animateur lance et supprime aussi un vote.
- **Une case par outil** : « Animer › Outils des participants », onze cases dans l’ordre de la barre, bibliothèque de contenu comprise. Un outil retiré quitte la barre, les menus, les raccourcis et les choix de collage ; un panneau ouvert se ferme et la page dit pourquoi. Le serveur refuse le reste ; un texte déjà écrit est rendu à son auteur. Dupliquer un objet présent reste possible, comme dans Mural.
- **Son commun** : « Le même pour tout le monde », choisi dans la carte du minuteur, qui s’entend aussi chez les visiteurs. Chacun peut « Couper le son sur cet appareil ». La carte et l’horloge du haut changent de seconde ensemble.
- **Menu « Animer »** : il n’apparaît que chez qui anime. Les autres trouvent les résultats, la question à choix et les activités dans le menu du titre, sous « Atelier ».

**À savoir pour le propriétaire.** À la mise en service, les éditeurs actuels perdent le mode privé, « Rassembler », le laser et la modification du plan tant qu’ils ne sont pas désignés (A-007). Présenter, réagir, voter et suivre quelqu’un ne changent pas.

**Contrôles**

| Contrôle | Résultat |
|---|---|
| Types, règles et construction | passent sur le code livré |
| Suite produit, sur `a5b7160f` | 2 315 essais : 2 254 réussis, aucun échec, 61 ignorés faute des versions antérieures exactes qu’ils demandent |
| Bascule et retour, versions exactes `856a63a` et `6f90e49d` | 2 essais sur 2 avec chacune, sur `3acdc46e` |
| Parcours du lot, 20 fichiers, trois moteurs, avant les dernières fusions | Chromium : 92 réussis. Firefox : 87 réussis, 5 ignorés. WebKit : 87 réussis, 5 ignorés. Aucun échec. Les 5 ignorés l’étaient avant ce lot : micro synthétique et deux doigts natifs n’existent que sous Chromium |
| Parcours touchés et voisins sous Chromium, après les dernières fusions | 27 fichiers : 266 réussis, 1 ignoré, 1 échec corrigé puis rejoué ; 9 fichiers croisés par la bibliothèque d’icônes : 129 réussis |
| Toute la suite navigateur sous Chromium, avant les dernières fusions | 375 fichiers : 1 320 réussis, 16 échecs, 4 ignorés. 5 échecs venaient de la nouvelle règle et sont adaptés ; les 11 autres échouaient déjà sans ce lot, et le lot 20 les a réparés depuis |
| Firefox et WebKit, sur `3acdc46e` | 20 fichiers, du lot et voisins : 224 réussis et 2 ignorés avec chacun, aucun échec |
| Parcours des animateurs, des outils retirés et de l’atelier, neuf processus à la fois | 156 passages sous Chromium, aucun échec ; un essai qui bousculait l’ordre du réseau est corrigé |
| Relectures : plan, code, puis complément de la bibliothèque et des icônes | rien de bloquant ni d’important ouvert ; les remarques mineures sont traitées ou écrites ici |
| Écrans regardés à 1440 et 390 px | menu « Animer », menu du titre et « Atelier », « Personnes », carte des onze outils, panneau fermé avec son outil, texte rendu, collage, minuteur réglé et lancé, « Quitter le tableau » |
| Essais nouveaux | 43 sur le serveur et les règles ; 12 parcours, dont sept avec trois personnes, chacune dans son navigateur (six à 1440 px, un à 390 px) |

Suite navigateur complète en CI, sur `9c5e23df` qui contient ce lot, relevée par l’intégration : Chromium 1 519 réussis, Firefox 1 495, WebKit 1 494 et un échec. C’était un défaut de l’essai de ce lot, qui simulait mal un réseau lent ; il est corrigé.

**Fichiers d’autres lots touchés au minimum** : suivi et « Personnes » (08), ordre des zones et présentation commune (09), visiteur (11), journal (15), collage (16), pose d’un contenu (19), panneau des raccourcis et guide de démarrage, et leurs essais.

**Écarts qui restent**

- **Copie puis réécriture** : « Post-it » retiré, un participant peut encore doubler un post-it présent et l’écrire, comme dans Mural.
- **Fichier lu dans le navigateur** (CSV, Excel, Word, Mermaid, Draw.io) : la page le refuse quand « Importer » est retiré ; le serveur ne distingue pas ces objets d’objets posés à la main et n’applique que la case de leur outil.
- **Zone liée** : elle montre tout son contenu, même d’un outil retiré.
- **Après un retour à `856a63a`** : la fiche d’animation paraît parmi les activités, close et vide.
- **Mode privé lancé pendant que quelqu’un écrit** : la note en cours reste commune ; prévu au lot 30.
