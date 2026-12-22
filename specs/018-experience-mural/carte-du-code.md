# Carte du code

Repères pour travailler sur la [spécification 018](spec.md) sans relire les gros fichiers. Chercher les noms avec `grep -n`, puis n’ouvrir que les passages utiles.

## Règles d’édition

- `src/App.tsx` (17 700 lignes), `src/Canvas.tsx` (7 900), `src/app.css`, `src/model.ts`, `src/canvas.css`, `src/board-svg.ts`, `src/connection-line.ts`, `src/sticky-appearance.ts`, `src/board-visio-export.ts` et `docs/plans/current.md` sont en **CRLF**, comme plusieurs fichiers de `server/`. `git ls-files --eol <fichier>` le dit ; `mixed` veut dire que les deux sont mélangés (`server/store.mjs`, `src/OrganizationActivityAudience.tsx`) : garder la fin de chaque ligne. Un diff qui touche tout le fichier est une erreur.
- TypeScript strict, `lib` ES2022 : pas de `findLast`. `node --test` charge les `.ts`, pas les `.tsx`. Un test qui charge un `.ts` aux imports sans extension reprend le motif `registerHooks` de `tests/product/line-end.test.mjs`.
- Textes de l’interface en français. L’utilisateur lit « zone », jamais « cadre » ; le type reste `frame` dans les données.

## Outils

| Besoin | Commande |
|---|---|
| Préparer un conteneur neuf | `scripts/agent/prepare.sh` |
| Types, construction | `pnpm check`, `pnpm build` (sert aussi de mise à jour au serveur d’essai) |
| Serveur d’essai | `scripts/agent/serve.sh restart` après une modification de `server/` |
| Regarder un écran | `scripts/agent/browser.mjs` : `start`, `board`, `seed`, `shot` |
| Suite produit | `scripts/agent/product-suite.sh` (environ 2 min) |
| Parcours navigateur | `MONAPP_TEST_PORT=43xx pnpm exec playwright test -c scripts/agent/playwright.config.mjs tests/browser/<fichier>` |

Mettre `/opt/node24/bin` en tête du `PATH`. Ne jamais lancer `playwright install` : Firefox et WebKit passent par l’image Docker Playwright. `seed` envoie les objets un par un et le tableau se cadre sur les premiers arrivés : le même essai donne plusieurs cadrages. Attendre 500 ms, puis ajuster la vue au contenu avant de viser un objet.

## Interface

**Coquille** · `src/board-shell/` : `BoardToolbar`, `ToolPanel`, `BoardTitle`, `BoardMenu`, `Popover`, `PresenceBar`, `NavigationBar`, `ShapesPanel`, `TablesPanel`, `ImagesPanel`, `IconsPanel`, `DrawBar`, `PlacementPreview`. Jetons CSS : `--shell-gap`, `--shell-bar`, `--tool-size`, `--bar-shadow`, `--selection`. Ces composants affichent seulement ; `BoardEditor` garde l’état et les commandes, et `VisitorBoard` doit pouvoir les reprendre.

**Volets flottants** · `src/board-panels/` : `BoardPanel` (cadre commun : titre, fermeture, Échap), ouvert par `setPanel` et fermé par `closeBoardPanel` de `src/App.tsx`. Personnes et suivi : `PeoplePanel`, `FollowBar` et `FollowFrame` (bandeaux et cadre de couleur), `follow-state.ts`, `use-followed-view.ts` (un geste immobilise le canevas, la vue suivie revient à sa fin) ; `requestFocus`, `sendFollowControl`, `viewIsHeld`, `panelPeople` dans `src/App.tsx` ; `viewLocked` de `src/Canvas.tsx` ignore tout déplacement qui ne vient pas de `followView`. Recherche : `SearchPanel` affiche, `search-filters.ts` calcule (familles et nombres, résultats, remplacement) ; `boardSearch`, `searchedScene`, `stepOutlineResult`, `selectOutlineResults`, `replaceMatchingText` dans `src/App.tsx`.

**Commentaires** · `src/board-panels/` : `use-board-comments.ts` (état partagé : fils, carte ouverte, brouillons, déplacement, `step`), `CommentPins` (pastilles, glisser, aperçu, place de la carte), `comment-pin-layout.ts` (calculs purs), `CommentPreview`, `CommentCard`, `CommentsPanel`, `CommentMessages` (messages, coche et ⋮ communs), `CommentForm`, `comment-threads.ts` (fils, ordre, places). `src/Canvas.tsx` : outil `comment` (`toggleCommentTool`, `placePaletteComment`, `aimComment`) et C tenu (`connectorKey`). `src/App.tsx` : `boardComments`, `commentTool`, `commentsOnCanvas`. Serveur : `server/comment-places.mjs` (point libre écrit dans `object_id`). Parcours : `tests/browser/comment-support.mjs`.

**Barre d’objet** · `src/object-bar/` : `ObjectBar`, `BarGroup`, `BarAction`, `BarPanel`, `BarMenu`, `ChoiceList`, `useWhenReady` (une commande demandée pendant une écriture attend son tour ; à garder dans le composant du bouton et non dans son panneau, sinon la fermeture perd ce qui attend ; `dropped` reçoit une commande abandonnée), `TextControls`, `FontSizeControl`, `ColorControl`, `ColorPanel`, `WidthControl`, `PatternControl`, `RouteControl`, `EndControl`, `LockControl`, `ArrangeControl`, `FilterControl`, `ResizeControl`, `TypeControl`, `ShapeControl`, `TagPicker`, `AreaControls`, `ConnectorControls`, `ImageCaption` (légende, avec `src/image-caption.ts`). Bascule libre ou grille : `src/area-layout.ts` et `server/area-layout-command.mjs`. Étiquettes : `TagControl` (bouton et demandes), `TagPicker` (liste, création, menu ⋮), `src/board-tags.ts` (liste du tableau, modification envoyée), `src/sticky-tag-badge.ts` (puces du canevas et du SVG) ; dans `src/App.tsx`, `changeStickyTags`, `changeBoardTag`, `projectedBoardTags`.

**Accueil** · `BoardLibrary` dans `src/App.tsx` garde l’état (`place`, `go`), les commandes et les fenêtres ; `src/home/` affiche : `HomeShell`, `HomeSidebar`, `HomeSearch`, `SpaceMenu` (menu sous le nom de l’espace : inviter, gérer, changer, créer), `BoardTile`, `BoardPreview` avec `board-previews.ts` (image du contenu, en mémoire), `RoomsView`, `ContentResults`, `CreateDialogs`, `HomeHelp`. Quand la commande utilisée disparaît avec sa page, `HomeShell` donne le focus au titre de la nouvelle (`place`). `home-data.ts` : dates, filtres, récents. `workspace-api.ts` : organisations et salons. `src/WorkspaceLibrary.tsx` ne garde que les accès et réglages d’un salon. Un `spaceId` se nomme « salon » à l’écran, une organisation « espace de travail ». Parcours : `tests/browser/home-support.mjs`.

**Administration d’un espace** · `src/admin/`, chargé à la demande. `admin-place.ts` : rubriques et adresses (`#administration=<id>&rubrique=<nom>`, `useAdminAddress`) ; toute boîte qui enregistre appelle `useHeldAddress`, pour que « Précédent » ne la ferme pas au milieu. `AdminPage` assemble les rubriques ; `Kept` garde une saisie en cours pendant qu’une autre rubrique est ouverte ; `open` dit à un réglage de se relire quand la sienne revient. `AdminOverview`, `AdminMembers`, `MemberDialogs` (accès aux salons, retrait), `InviteDialog`, `AuditLog`, `AdminSidebar`. `audit-labels.ts` : libellé de chaque type d’action ; un test refuse un type du serveur sans libellé. `shared.tsx` : `useRead`, `useAction`, `SettingsBlock` (un réglage et son titre). Les réglages restent dans `src/Organization*.tsx` et `src/DirectoryGroups.tsx`. Une rubrique nouvelle s’ajoute à `adminSections`, un réglage à vérifier à la table `checks` d’`AdminOverview`. Parcours : `manageOrganization` et `openAdminSection` de `home-support.mjs`, `administration.spec.mjs`.

**Animation** · `src/facilitation/` : `FacilitationWindow` (petite fenêtre), `LiveTimer` (compte à rebours du haut), `TimerCard`, `timer-sound.ts` (choix local), `LockCard` avec `lock-plan.ts`, `ToolsCard`. `src/use-workshop.ts` lit et commande minuteur et vote ; `src/BoardWorkshop.tsx` ne garde que vote à options et activités. Mode privé : `use-private-mode.ts` (envoi, reprise, annulation), `PrivateNotes` (notes et contours, posés par `world` de `src/Canvas.tsx`), `PrivateBar` (état, textes à copier), `PrivateNotice` ; `enqueueOperations` de `src/App.tsx` change en note privée tout post-it créé pendant la manche, et `keepRefusedStickies` reprend ceux que le serveur a refusés, saisie en cours comprise. Dans `src/App.tsx` : `openFacilitationTool`, `changeBoardLocks`, `protectObjects`, `queueWorkshopTools`.

**Vote sur les objets** · `server/voting.mjs` (seul à lire ces sessions) et `server/voting-objects.mjs` (règles communes : objets votables, limites). Dans `src/facilitation/` : `use-voting.ts` (état, relecture, envoi des bulletins), `voting-api.ts`, `VotingSetup`, `VotingBar`, `VotingResults`, `voting-text.ts` (CSV, rangs, avertissement à un ou deux votants). `src/Canvas.tsx` : `pressVote`, `positionVoteMarks`. `src/App.tsx` : `voting`, `voteMarks`, `votingPrivately` (curseur, laser et vue suspendus) ; visiteurs dans `src/VisitorBoard.tsx`.

**`src/App.tsx`** · composition des barres : `stickyControls`, `textControls`, `shapeControls`, `branchControls` (nœud de carte mentale), `connectorControls`, `drawingControls`, `imageControls`, `noteGroupControls`, `mixedGroupControls`, `selectionControls`, `barControls`. Menus : `contextActions`, `canvasContextActions`, `menuItem`, `menuFolder`, rendus par `src/BoardContextMenu.tsx`. Animer et panneaux : `facilitateActions`, `openWorkshop`, `openPeople`, `toggleToolPanel`, `moreToolGroups`. Écritures : `enqueueOperations`, `atomicBatchMessage`, `dispatchPending`, `invertOperation`, `HistoryEntry`. Drapeaux du serveur : `SyncState` et la lecture du message `snapshot`.

**`src/Canvas.tsx`** · `onPointerDown`, `onPointerMove`, `finishPointer`, `hitTest`, `areaAt`, `mappedObjects`, `prepareMove`, `prepareFrameMove`, `moveSelection`, `dropFrameSelection`, `dropFrameObject`, `resizedGeometry`, `positionSelectionToolbar`, `drawScene`. La saisie reste un `<textarea>` invisible (`canvas-text-editor`) ; le curseur et la sélection sont peints par `paintTextCaret`.

**Modules utiles** · `src/frame-layout.ts` (zones), `src/selection-marks.ts` (poignées, points de connexion, cadenas), `src/line-end.ts`, `src/connector-route.ts`, `src/canvas-object-style.ts` (`orderObjects`, valeurs par défaut), `src/board-rich-text-canvas.ts`, `src/text-resize.ts`, `src/color-grid.ts`, `src/shape-options.ts`, `src/workshop-sections.ts`, `src/use-compact-board.ts`.

## Serveur

- **Schéma figé.** `server/store.mjs` compare le schéma SQLite exact : une table, une colonne ou un index de plus bloque la bascule. Les données nouvelles vont dans des champs JSON existants que l’image `856a63a` sait relire. Tout autre choix passe par un contrat optionnel (`docs/operations/rolling.md`) et une validation humaine.
- **Un comportement nouveau se négocie** par un drapeau du message `snapshot` (`server/live.mjs`), lu dans `src/App.tsx`. Présents : `connectorDropLines`, `lineEndRelease`, `areaBatches`, `areaRemovals`, `areaGrids`, `areaLayouts`, `boardTags`. Sans drapeau, l’interface garde l’ancien comportement ou masque la commande.
- **Étiquettes du tableau** : `server/board-tag-rules.mjs` (règles communes) et `server/board-tags.mjs`. Liste et couleurs dans la ligne `:tags` de `board_objects`, marquée supprimée ; une purge des objets supprimés doit l’épargner. Le champ `boardTags` d’une opération de post-it la modifie, la première seulement dans un lot.
- **Poser ou retirer une étiquette sur le serveur** : un seul chemin, l’opération `update` du post-it avec `patch.tags`, `expectedTags` et, pour la liste du tableau, `boardTags`. Un futur rangement par colonnes (lot 39) la construit côté serveur, sans passer par la fenêtre.
- **Bulle de survol du canevas** : `src/CanvasHint.tsx`, alimentée par `hintAt` dans `src/Canvas.tsx`. Aujourd’hui les étiquettes ; une réaction ou un état s’y ajoute en rendant sa clé, sa place et son contenu.
- **`lastEditor`** dans `GET /api/boards` : auteur de la dernière révision, calculé, jamais stocké. Absent après un nouveau nom, une écriture de visiteur ou une manche anonyme.
- **Administration** : `server/organization-overview.mjs` lit les nombres, les réglages à vérifier et les membres avec leurs salons, pour le seul propriétaire (`requireOrganizationOwnerWithSso`, session courante, en-tête `X-MonApp-Account`). Le propriétaire d’un espace n’a pas d’accès d’office aux tableaux des salons : ne jamais y renvoyer un titre.
- **Miniatures** : `GET /api/boards/:id/preview`, mêmes droits que l’ouverture. `server/board-preview.mjs` ne laisse passer que les champs de dessin d’une liste fermée : **un champ nouveau qui change le dessin d’un objet doit y être ajouté**, sinon la miniature l’ignore. Les couleurs des étiquettes qu’elle montre partent à côté, dans `tagColors`. Résultat gardé par révision ; format compact partagé dans `server/board-preview-format.mjs`. Un serveur plus ancien répond 404 `not_found` et le navigateur relit le tableau comme avant.
- **Tableaux** : couleurs et fusions de cellules codées dans `points` (`src/table-style.ts`, décrit en tête de fichier) ; saisie en place dans `src/table-cells/`, commandes dans `src/object-bar/TableControls.tsx`, `changeTable` et `writeTableCells` dans `src/App.tsx`.
- **Zones** : `server/area-batch.mjs`, `server/frame-hierarchy.mjs` (600 objets, 12 niveaux), `applyAreaBatch`, `areaAround`, `areaHolds`, `managedByGrid`, `followVisitorArea` dans `server/store.mjs`.
- **Modification simple** d’une ligne : `fromId` et `toId` acceptent `null` pour détacher. Les points 3 et 4 de `points` portent les côtés de départ et d’arrivée, `(0,0)` pour automatique.
- **`frameParentId`** ne change qu’avec `expectedFrameLayout`. Un lot atomique ordinaire tient 200 opérations, un lot de zone 600.
- **Texte enrichi** : l’opération `op-rich-text` ne porte que `text`. **Lots de post-it** : une seule famille de réglage par lot.
- **Verrou d’animation** : contrat `sqlite-v2`, limité aux post-it, textes et ellipses posés sur le tableau. Les rectangles demandent la migration facultative `sqlite-v3`, désactivée.
- **Animation** : `server/workshop.mjs` (minuteur, propriétaire seulement), `server/activities.mjs` (sondages et activités), `server/private-workshop.mjs` (manche privée : 200 notes, 20 par auteur, 1 000 caractères), `server/private-note-style.mjs` (style en tête du texte). Pendant une manche, `server/live.mjs` suspend curseurs, vues, lasers et suivi, et `server/store.mjs` refuse un nouveau post-it commun (`sticky_private_workshop`). La place montrée aux autres est alignée sur dix unités (`coarse`). Vote et manche s’excluent dans les deux sens (`voting_private_round`, `private_voting_open`).
- **Suivi de vue** : `server/follow-control.mjs` (proposer, rassembler, retenir, libérer, masquer les curseurs ; `canAnimate` dit qui en a le droit), branché dans `server/live.mjs` et négocié par `followControls`. L’état vit avec la salle, jamais en base. `pauseFollowing` arrête tous les suivis au début d’une manche privée ou d’un vote. La retenue suit l’onglet qui guide.
- **Réactions d’un post-it** : `server/sticky-reactions.mjs` (nombres, et noms à la demande avec `names`, coupés par `MONAPP_STICKY_REACTION_NAMES=0`) ; côté navigateur `src/StickyNoteReactions.tsx` (palette et panneau), `src/StickyReactionNames.tsx` (bulle des noms) et `src/sticky-reaction-names.ts` (phrase). Un post-it révélé sans auteur n’a jamais de noms.
- **Visiteurs** : `server/visitor-links.mjs`, `server/visitor-note-history.mjs`, `server/visitor-note-operations.mjs`, côté navigateur `src/VisitorBoard.tsx` et `src/use-visitor-notes.ts`.

## Décisions en vigueur

- Clic sur un outil : ouvre son panneau sans quitter la sélection. Placer un objet ferme le panneau et lance la saisie. `N` et `T` arment l’outil et montrent le même panneau.
- Un seul volet flottant à droite, jamais ouvert tout seul, sans rétrécir le canevas.
- Post-it par défaut : carré jaune 160 × 160. La dernière taille créée est gardée, ainsi que la couleur et la forme des notes voisines : demande du propriétaire.
- Pas de poignée de rotation à la souris ; elle n’apparaît qu’au toucher.
- La même barre d’objet reste en place pendant la saisie. Les choix de verrou s’appliquent tout de suite.
- Un lien `#object=<id>` centre et sélectionne sans ouvrir les propriétés.

## Limites pendant une bascule

L’image `856a63a` refuse de modifier un objet pivoté rangé dans une zone, et de déplacer ou remplir une zone de plus de 200 objets. Elle peut refuser à un visiteur un post-it rectangulaire au nouveau rapport 5/3. À reporter dans le guide de la préversion.
