# Lot 20 · Gestes directs

**But.** Écrire, poser et dessiner sans étape de trop, comme dans Mural. Quatre écarts vus à l’écran par l’audit du 22 décembre 2026, livrés un par un dans cet ordre, puis trois ajouts du même audit : tableau neuf vide, curseur là où l’on clique, Tab après une note déjà écrite.

**Zone du lot.** Clavier sur le canevas, glisser depuis la barre de gauche, barre du bas sur téléphone. Le reste appartient aux autres lots.

## Ce que dit l’aide publique de Mural

Pages de `https://support.mural.co/en/articles/` et du blog, lues le 22 décembre 2026, sans connexion.

| Geste | Source | Texte exact |
|---|---|---|
| Écrire dans une forme | `working-with-shapes`, 23 février 2026 | « You can immediately add text inside a shape — just click it and start typing. » |
| Écrire dans un texte | `add-text-to-your-canvas`, 9 juin 2026 | « To add text to your paragraph or heading, simply click the object and start typing. » |
| Annuler la frappe | [notes de version](https://www.mural.co/blog/product-release-notes-2025), septembre 2025 | « Typing in a selected object no longer blocks undo from returning to its original state. » |
| Raccourcis d’une lettre | « Keyboard shortcuts (Windows) », 30 septembre 2026 | Seulement `D`, et `H`, `X`, `Z`, `C` maintenus |
| `+` et `-` | notes de version, décembre 2025 | « Pressing “+” or “–” now zooms in and out even without CMD/CTRL. And if you have something selected on the canvas, zooming will now center on that selection » |
| Placer le curseur | notes de version, juillet 2025 | « 1 click: Place the cursor exactly where you click. 2 clicks: Select a word. 3 clicks: Select all the text » |
| Enchaîner les post-its | `add-a-sticky-note`, 30 mai 2024 | « You can also double-click on an existing sticky note and hit the Tab key on your keyboard to add as many sticky notes as you want in a row. » |
| Tab dans une liste | `Update-text-formatting`, 9 juin 2026 | « To create a nested list, press Tab. » |
| Nommer une zone neuve | `create-a-new-area`, 8 août 2023 | « Click or drag and drop a Freeform area or a Grid area onto your canvas. » puis « Type a name for the area. » |
| Renommer une zone | `Customize-an-area`, 12 mai 2026 | « To rename an area, double-click the title and enter a new name. » |
| Écrire dans un tableau | `Add-content-to-your-table`, 19 novembre 2025 | « Just click or double-click on a cell and start typing! » |
| Poser un tableau | `Add-a-table`, 22 octobre 2026 | « Click and drag the table onto your canvas. » « Quickly add a customized table directly to your canvas. » Rien sur le contenu d’un tableau neuf ni sur sa première cellule |
| Glisser depuis la barre | notes de version, mai 2025 | « You can now add content to your mural faster by dragging objects directly from the left visual thinking tool bar. » « Give it a try: add a sticky note from the tool bar, then drag another one out! » « This quick-add method remembers your last-used object. » |
| Post-it au téléphone | `Using-Mural-on-a-mobile-device`, 7 février 2025 | « simply tap the sticky note icon at the bottom of the screen. » « The screen zooms in on the newly added sticky note and opens your keyboard. Tap away to add your thoughts! » |
| Dessin au téléphone | même page | « Tap the pencil icon in the bottom right corner of the screen. » « Tap Done when you’re done drawing. » |
| Photo au téléphone | même page | « Tap the camera icon in the bottom right corner of the screen. » « Tap Photo Library to select from existing photos. (Or, tap Take Photo to open your phone’s camera.) » |

La [référence](../reference-mural.md) dit la même chose : section 2 (« On clique ou on glisse une tuile », « Le titre d’une zone se tape tout de suite »), section 3 (tableau), section 13 (téléphone).

**Ce que l’aide ne dit pas.** Si la frappe remplace ou complète un texte existant ; plusieurs objets sélectionnés ; le curseur juste après la pose d’un tableau ; l’aperçu et Échap pendant un glisser. La page des connecteurs n’a pas pu être lue (réponse 401) : le texte d’une ligne n’est donc pas confirmé. Ces points sont tranchés plus bas.

## État vu avant le lot

- Une note sélectionnée : taper « note » choisit tour à tour Post-it, Formes, Texte, puis la gomme. Rien ne s’écrit.
- Zone neuve : son titre ne reçoit pas la frappe. Tableau neuf : aucune cellule n’est ouverte.
- Glisser une icône de la barre de gauche ne crée rien. Glisser une tuile d’un panneau fonctionne déjà, avec un aperçu.
- 390 px : « Post-it » ouvre les couleurs ; « Dessiner » et « Importer » sont sous « … » ; « Images » ouvre un panneau, pas l’appareil photo.

## Critères d’acceptation

**1. Taper sur un objet sélectionné.**

- Une note, une forme, un texte, une carte ou un nœud, seul sélectionné : le premier caractère ouvre la saisie et s’écrit à la fin du texte, une seule fois. Même chose pour une forme juste posée.
- `N`, `é`, `@`, `^` puis `e`, `¨` puis `i`, frappe rapide et saisie composée donnent le même texte que dans un champ ordinaire, sous Chromium, Firefox et WebKit.
- Rien d’inscriptible sélectionné, plusieurs objets, objet verrouillé, copie liée, objet d’une autre personne en mode privé, lecture seule : rien ne s’écrit, les raccourcis d’une lettre gardent leur effet. Un texte resté ouvert, faute de réponse du serveur, ne bloque pas ces raccourcis.
- Taper pendant que la note précédente s’enregistre, même sans pause : la frappe s’écrit dans l’objet choisi dès la réponse, entière et dans l’ordre. S’il n’est plus choisi, un message le dit. Deux exceptions figurent dans les limites : une espace ou un signe de zoom en tête sur un objet choisi, et l’accent d’une touche morte.
- `Ctrl` et `Cmd` inchangés : copier, couper, coller, tout sélectionner, annuler, grouper. Flèches, `Suppr`, `Entrée`, `Échap`, `Espace` et `Tab` aussi.
- `C`, `H`, `X`, `Z` **maintenus** gardent leur geste, même avec une note sélectionnée.
- Une seule annulation efface toute la saisie ; l’objet revient à son texte d’avant.
- Au doigt, sélectionner un objet n’ouvre pas le clavier de l’écran.

**2. Zone ou tableau neuf.** Posé d’un clic, d’un glisser ou au clavier : le titre de la zone, libre ou en grille, est ouvert et remplacé par la frappe ; la première cellule du tableau reçoit la frappe. Échap referme sans rien changer. Annuler, sans avoir rien écrit, retire la zone ou le tableau.

**3. Glisser depuis la barre de gauche.** Glisser une icône pose, là où on lâche, le dernier objet utilisé avec cet outil. Un aperçu suit le pointeur. Échap, un lâcher hors du tableau ou la perte de la fenêtre n’ajoutent rien. Un simple clic ouvre toujours le panneau.

**4. Téléphone, 390 px.** Toucher « Post-it » ajoute la note, zoome dessus et ouvre le clavier. Dessin et photo sont dans la barre du bas, sans passer par « … ». Les couleurs restent accessibles.

**5. Curseur là où l’on clique.** À la souris, le premier clic choisit l’objet. Le suivant, sur une ligne de texte, y place le curseur. Deux clics prennent le mot, trois tout le texte. Vaut pour une note, un texte, un rectangle ou une ellipse, même tournés. Glisser par le texte déplace toujours l’objet. Verrou, lecture seule, objet privé d’une autre personne : rien ne s’ouvre.

**6. Tab.** Dans une note qui a du texte, Tab l’enregistre et ouvre la suivante, du même style, où que soit le curseur et même si un mot est choisi. Une note vide n’en ajoute pas. Dans une liste, Tab change le niveau ; quand c’est impossible (première puce, troisième niveau), il ne fait rien et la frappe continue au même endroit. Échap puis Tab entre dans la barre de la note. Ce qui est tapé avant que la note suivante s’ouvre s’y écrit.

## Plan court

1. `src/typing/use-typing-field.ts` : un champ discret prend le curseur quand la souris sélectionne un objet inscriptible. Sans lui, les touches mortes et la saisie composée sont perdues : le canevas n’est pas un champ de texte. Ce champ est l’éditeur lui-même, invisible tant que rien n’est tapé. Branchement dans `Canvas.tsx`, aucun changement dans les commandes envoyées.
2. Ouvrir le titre ou la première cellule par le chemin existant (`nodeToEdit`, `openNewTable`).
3. Réutiliser `usePlacementDrag` et `PlacementPreview` sur les boutons de `BoardToolbar` ; ce que pose chaque outil est décrit dans `src/board-shell/quick-place.tsx`.
4. Barre du téléphone : pose directe de la note (`writeSticky`, `src/typing/use-close-up.ts`), crayon et photo visibles.

5. `src/typing/clicked-text.ts` : passage visé par un, deux ou trois clics. `Canvas.tsx` lui donne la position dans le texte peint.
6. Tab : une condition en moins dans l’éditeur.
7. Fenêtre « Raccourcis clavier » : la frappe directe, Tab, Échap et le zoom y figurent.

Chaque point : un parcours navigateur par comportement, écrans à 1440 et 390 px, commit local.

**Essai préalable de la frappe** (vraies touches, clavier français, trois moteurs). Curseur sur le canevas, `^` puis `e` donne « e » : l’accent est perdu, et aucun moteur ne permet de le rattraper après coup. Curseur déjà dans un champ, tout est juste. Ce résultat impose le champ discret.

## Décisions prises en autonomie

| Choix | Autres options | Raison | Retour en arrière |
|---|---|---|---|
| La frappe complète le texte, curseur à la fin | Remplacer tout le texte | L’aide dit « add text ». Une touche par erreur ne détruit rien | `beginEditing(objet, { typed: true })` dans `Canvas.tsx` : sélectionner au lieu de placer le curseur |
| Avec un objet inscriptible, chiffres et signes (`0 ? / , =`) s’écrivent aussi ; `+` et `-` gardent le zoom | Garder tous ces raccourcis, ou tout écrire | Une note commence souvent par un chiffre. L’aide dit que `+` et `-` zooment même avec un objet sélectionné. Zoomer autour de lui revient au lot 29 | `isTypedKey` dans `src/typing/typed-keys.ts` |
| Un tableau neuf naît vide, trois lignes et trois colonnes | Garder l’en-tête d’exemple « Nom, Statut, Responsable » | La frappe devait d’abord effacer un exemple. Les tableaux déjà posés ne changent pas | `blankTable` dans `Canvas.tsx` |
| Un clic à côté des lignes n’ouvre rien ; un double-clic à côté place le curseur à la fin | Tout sélectionner, comme avant | Rien ne s’efface par erreur, et la note reste facile à déplacer | `clickedLabel` dans `Canvas.tsx` |
| Entrée, le menu et la création choisissent toujours tout le texte ; titre de zone, connecteur et carte aussi, au double-clic | Placer le curseur partout | L’aide ne parle que du clic dans le texte ; un titre se remplace le plus souvent en entier | Même fonction |
| Ctrl+F depuis un texte ou une cellule ouverts ouvre la recherche du tableau, et garde ce qui est écrit | Laisser la recherche du navigateur | Elle ne trouve rien sur un canevas, et davantage d’objets s’ouvrent maintenant dès la pose | `searchesFromBoardText` dans `src/typing/typed-keys.ts` |
| Au doigt et au stylet, deux touchers ouvrent la saisie, un seul choisit | Ouvrir au deuxième toucher simple | Le clavier de l’écran ne doit pas surgir pendant qu’on déplace une note | `caretPress` dans `Canvas.tsx` |
| Tab ajoute la note suivante depuis n’importe où dans le texte | Garder la fin du texte seulement | C’est le geste de l’aide, et le double-clic choisit maintenant un mot. Les specs 001 et 015 sont mises d’accord | Une condition dans l’éditeur de `Canvas.tsx` |
| Dans une liste, Tab ne quitte jamais le texte ; Échap en sort. À la première puce d’un nœud de carte mentale, Tab ajoute toujours un enfant ; une cellule de tableau garde Tab pour ses boutons | Laisser Tab aller à la barre, ou à la note suivante | La suite de la frappe tombait sur un bouton ou dans une autre note. Demandé par l’audit, oublié à la première livraison | Une condition dans l’éditeur de `Canvas.tsx` |
| Annuler, dans un texte ouvert où rien n’a changé, revient sur le geste d’avant : la zone, la note ou le tableau à peine posé disparaît | Laisser Annuler au champ, sans effet visible | Tracer une zone puis Ctrl+Z l’annulait avant ce lot : il fallait le garder | `editorChanged` dans `Canvas.tsx`, `undo` dans `TableCellLayer.tsx` |
| Annuler après un gras, une liste ou un collage, sans rien avoir tapé, rend le texte tel qu’à l’ouverture. Un gras choisi pour la frappe à venir s’ôte d’abord | Revenir geste par geste | Le champ du navigateur ne connaît pas la mise en forme. Un historique complet dans le texte touche au lot 24 | `undoing` dans `Canvas.tsx` |
| La frappe attend la fin de l’enregistrement précédent, puis s’écrit d’un bloc | La refuser par un message, ou ouvrir deux textes à la fois | Une note mise en forme n’est libérée qu’à la réponse du serveur. Avec 150 ms de réseau, « note » tapé après un clic se perdait entièrement | `keep` et `release` dans `src/typing/use-typing-field.ts` |
| Échap, Tab, Maj+Tab et Entrée tapés pendant cette attente sont rejoués à leur place : la suite va dans la même note, la suivante ou une nouvelle branche. Quand Tab ou Maj+Tab n’ont rien à faire, la suite reste dans le texte ouvert | Les ignorer | On enchaîne sans regarder si le serveur a répondu | `replayedKeys` dans `src/typing/use-typing-field.ts` |
| Un texte se ferme et le suivant s’ouvre dans le même affichage ; dans une grille, la frappe attend que la note soit confirmée | Laisser deux affichages successifs | En tapant sans pause pendant la réponse du serveur, le début se perdait le plus souvent, et dans une grille les lettres retournaient dans la note précédente | `openAtOnce` et les deux `flushSync` de fin d’enregistrement dans `Canvas.tsx` |
| Une frappe toute effacée pendant l’attente garde la main sur Retour arrière ; l’objet choisi reste fermé | Rendre la touche au tableau | Un Retour arrière de trop aurait supprimé la note choisie, alors que rien ne se voit encore à l’écran | `keep` dans `src/typing/use-typing-field.ts` |
| Une branche de carte mentale demandée par Tab n’est pas créée si l’on est parti ailleurs avant la réponse du serveur | La créer sans l’ouvrir | Elle prenait le curseur au champ de recherche, ou la frappe à l’objet choisi entre-temps | `addBranch` dans `Canvas.tsx` |
| Une carte neuve s’ouvre par son titre, remplacé par la frappe | La laisser seulement choisie | La frappe s’ajoutait à l’exemple : « CarteBudget » | `placePanelObject('card', …)` dans `App.tsx` |
| Poser une zone en grille, même autour d’une seule note choisie, ou une note dans une grille retire la sélection précédente | L’attendre | Leur texte s’ouvre à la réponse du serveur : la frappe allait à l’objet choisi avant | `createGridArea` dans `App.tsx`, `createStickyOnCanvas` dans `Canvas.tsx` |
| Parcourir les objets au clavier (Tab, ou Alt avec une flèche, Origine, Fin ou H) rend le curseur au tableau | Garder le champ discret | Un lecteur d’écran annoncerait ce champ à chaque pas | `browsesByKey` dans `src/typing/typed-keys.ts` |
| Un objet retiré, par `Suppr` ou « Annuler », ne reçoit plus la frappe, même si le serveur n’a pas encore répondu | Attendre la réponse | La lettre suivante s’écrivait dans l’objet en train de disparaître, au lieu de choisir l’outil | `awaitsRemoval` dans `App.tsx` |
| `C`, `H`, `X`, `Z` tapés s’écrivent ; tenus une demi-seconde, ou tenus en appuyant sur le tableau, ils font leur geste | Les réserver toujours au geste | L’aide documente les deux. Le délai seul décide : un clavier vif répète une lettre à peine appuyée | `holdDelay` dans `src/typing/use-typing-field.ts` |
| Une ligne ou un connecteur garde double-clic ou Entrée pour son texte | Écrire dès la première lettre | Page de l’aide non lue. Un connecteur neuf reste sélectionné : `C` doit pouvoir en tracer un autre | `writesOnType` dans `Canvas.tsx` |
| Une zone existante se renomme par double-clic ; un tableau choisi par sa bordure ne reçoit pas la frappe | Écrire dans le titre ou la première cellule | C’est ce que dit l’aide. Cliquer dans une zone la sélectionne : une lettre la renommerait par accident | Même fonction |
| Une icône glissée avant tout choix pose un sourire ; « Images » sans image déjà posée ouvre son panneau | Ne rien faire | Un outil qui se glisse doit toujours répondre. L’aide ne dit que « last-used object » | `toolDrags` dans `App.tsx` |
| Dessiner et Importer ne se glissent pas | Activer le crayon là où on lâche | Ce ne sont pas des objets | Même endroit |
| Le dernier objet choisi se retient le temps de la visite | Le garder d’une visite à l’autre | L’aide n’en dit pas plus ; rien à stocker | `lastChoices` dans `App.tsx` |
| Pendant un glisser, la barre de l’objet sélectionné s’efface | La laisser | Elle empêchait de lâcher à cet endroit | Une règle de `board-shell.css` |
| Barre du bas : la note se pose dès que les outils passent en bas (839 px et moins) | Seulement au doigt, ou sous 600 px | Une seule règle par disposition. Une tablette en paysage garde les panneaux | `stickyTool` dans `App.tsx` |
| Terminer la note rend la vue d’avant, sauf si elle a bougé entre-temps | Rester sur la note | On retrouve le tableau pour la suite ; l’aide ne dit que l’approche | `use-close-up.ts` |
| Couleurs et formats du post-it au téléphone : appui long, ou « Plus d’outils » | Les retirer du téléphone | Rien ne se perd ; l’entrée du menu sert au clavier et aux lecteurs d’écran | `stickyTool`, `moreToolGroups` |
| Ordre au téléphone : Post-it, Dessiner, Photo, Texte, Formes, puis le reste sous « … » ; cibles de 44 px | Garder l’ordre du grand écran | Les trois gestes de l’aide restent visibles dès 320 px | `creationTools` dans `App.tsx` |
| Plusieurs objets, ou un objet hors de la vue : raccourcis inchangés | Écrire dans tous, ou recentrer | L’aide n’en parle pas ; on n’écrit que là où on voit | Même fonction |

## Limites connues

- L’accent d’une touche morte se perd sur la première lettre dans trois cas : objet choisi au clavier, tablette tactile avec clavier physique, curseur resté sur un bouton de la barre. Dès la deuxième lettre, tout est juste.
- Pendant qu’un enregistrement se termine, l’accent d’une touche morte se perd à chaque fois : « fête » devient « fete ». Les lettres accentuées qui ont leur propre touche sont justes.
- Pendant un tour privé, sa propre note déjà posée est un élément à part, sans champ discret : l’accent d’une touche morte s’y perd aussi sur la première lettre.
- Une copie liée, venue d’un autre tableau, ne reçoit pas la frappe. Une carte synchronisée la reçoit, et change aussi son original.
- Une zone en grille est confirmée par le serveur. Une lettre tapée avant que son titre s’ouvre garde son effet de raccourci ; elle ne va plus à l’objet choisi avant.
- Au téléphone, une note posée dans une zone en grille ou pendant un tour privé s’ouvre sans zoom. Dans une grille, ou si l’on touche « Post-it » pendant un enregistrement, le clavier peut demander un toucher de plus : à essayer sur un vrai téléphone.
- Dans un texte où l’on a aussi tapé, Annuler reste celui du navigateur : il efface la frappe, pas le gras. C’était déjà le cas ; à voir avec le lot 24.
- Pendant la même attente, deux Tab de suite n’en font qu’un, et Retour arrière n’efface pas ce qui précède un Tab ou un Échap déjà tapé.
- Autre objet choisi pendant un enregistrement : une espace, « + » ou « - » en tête de la frappe n’est pas gardé, car ces touches commandent la vue. Après Tab, elles s’écrivent, et « - » suivi d’une espace commence une liste.

## Reste à faire, hors de ce lot

- **Texte visible des autres pendant la frappe.** Mural enregistre au fil de la frappe (notes de version, avril 2025 : « Text in table cells and widgets will now auto-save »). Ici, le texte part à la fin de la saisie. Cela touche l’historique, le mode privé et la charge à 120 personnes : lot à part, après le lot 24.
- **Zoom centré sur la sélection** avec `+` et `-` : lot 29.
- **Premier clic sur un tableau** : il choisit tout le tableau, pas une cellule (notes de version, décembre 2025) : lot 31.
- **Au téléphone, lot 27** : une zone neuve est plus large que l’écran (560 px pour 390). Son titre reçoit la frappe, mais le début du nom est hors de la vue. Les commandes du haut font 40 px, celles du bas 44.

## Résultat

Livré les 22 et 23 décembre 2026. Points 1 à 4 et tableau neuf vide : `01ecd06c`. Curseur, Tab et annulation : `5c22715e`. Tab dans une liste : `1c9660f0`. Frappe pendant un enregistrement et corrections des quatre relectures : `69444e8d`, `e4f54fb3`, `7d3b425b`, `af969b5f`, `77cfe12d`, `b5fa4096`, `e5c9f6c2`, `4639e30f` et `cecf9db0`. Rien ne change côté serveur ni dans les tableaux existants.

| Point | Ce qu’on voit |
|---|---|
| Frappe directe | Une note, une forme, un texte, une carte ou un nœud est choisi : la première lettre s’écrit à la fin de son texte, accents et majuscules compris. Sinon, `N`, `T` et les autres choisissent un outil, comme avant. |
| Zone et tableau neufs | Le titre de la zone est ouvert et la frappe le remplace. Le tableau naît vide, sa première cellule ouverte ; Tab passe à la suivante. |
| Glisser depuis la barre | Post-it, Texte, Formes, Icônes, Images, Carte mentale et Tableaux se glissent. L’aperçu suit le pointeur ; l’objet posé reçoit aussitôt la frappe. |
| Téléphone | Toucher « Post-it » pose la note, s’en approche et ouvre le clavier. « Dessiner » et « Photo » sont dans la barre du bas. Pour leur faire place, « Icônes », « Images », « Carte mentale » et « Tableaux et zones » passent sous « Plus d’outils ». |
| Curseur | Un clic dans le texte d’un objet déjà choisi y place le curseur ; deux prennent le mot, trois tout le texte. |
| Tab | Dans une note écrite, Tab ouvre la suivante, autant de fois que voulu. Dans une liste, il change le niveau ou ne fait rien. |
| Réseau lent | Taper aussitôt après un clic, Tab ou Échap : la frappe attend, puis s’écrit en entier, même sans pause (deux exceptions dans les limites). Si elle n’a plus où aller, un message le dit. |
| Raccourcis clavier | La liste montre ces gestes. |

### Essais d’autres lots adaptés

La lettre d’un outil s’écrit maintenant dans la note choisie, et un deuxième clic sur son texte place le curseur. Les essais qui comptaient sur l’ancien comportement ont été adaptés ; ce qu’ils vérifient n’a pas changé.

- **Lettre d’un outil après une sélection** : `armTool` (`tests/browser/support.mjs`) désélectionne d’abord.
- **Focus rendu au tableau** : `expectBoardFocused` accepte le canevas ou le champ discret.
- **Nouveau choix d’une note déjà choisie** : clic dans sa marge, pas sur son texte.
- **Barre du téléphone** : les couleurs du post-it et « Icônes » s’ouvrent depuis « Plus d’outils » (`sticky-palette`, `board-options`, `pictogram-picker`).

### Contrôles

| Contrôle | Commit | Résultat |
|---|---|---|
| Parcours du lot et voisins, Chromium, Firefox et WebKit | `aeeedb00` | 21 fichiers, 553 réussis, aucun échec, 5 ignorés d’avance |
| Suite produit complète | `aeeedb00` | 2 444 essais, 2 381 réussis, aucun échec, 63 ignorés d’avance |
| Suite navigateur complète, Chromium | `5cdf88ec` | 403 fichiers, 1 674 réussis, 1 échec, 4 ignorés d’avance |
| La même, avec la dernière correction | `aeeedb00` | arrêtée par la pause du quota : 216 fichiers finis sur 411, 891 réussis, aucun échec, 2 ignorés d’avance |
| `pnpm check` et construction | `aeeedb00` | passés |
| Zone, zone en grille et tableau neufs, au doigt, 390 px | `aeeedb00` | la frappe s’écrit aussitôt dans les trois |

Les essais ignorés le sont dans toutes les séries : ils demandent un ancien serveur à comparer, ou le toucher simulé propre à Chromium.

L’échec sur `5cdf88ec` est `table-copies:97`, d’un autre lot. D’après le code, « Annuler » sur une zone entière recharge le tableau, et ce rechargement ferme le menu que l’essai vient d’ouvrir. Pas encore rejoué.

**Relectures indépendantes** (`enterprise-reviewer`, lecture seule) : quatre. Les défauts trouvés sont corrigés, chacun avec un essai vu en échec avant la correction, sauf deux points légers corrigés sans essai : l’ordre de deux messages et l’arrêt d’un minuteur quand le tableau se ferme. La dernière correction, `cecf9db0`, a ses essais mais n’a pas été relue à son tour. Deux points restent : l’accent d’une touche morte pendant un enregistrement, et, après deux `Ctrl+B` de suite sans frappe, un premier Annuler sans effet visible.

**Pas essayé** : vrai téléphone, stylet, lecteur d’écran, clavier Mac.

## Reprise

Pause du quota, 23 décembre 2026. Aucun correctif en attente : tout le code du lot est sur la branche.

- **Fait** : les quatre points, les trois ajouts, les corrections des quatre relectures, cette fiche.
- **Reste** : rejouer les parcours du lot et la suite Chromium complète sur la branche à jour. Les lots 11 (tableau visiteur) et 33 (zones) sont arrivés après les contrôles ci-dessus ; la fusion a passé `pnpm check` et la construction, pas les essais.
- **Prochaine action** : `pnpm build`, puis `BROWSERS=all JOBS=4 PORT_BASE=9400 scripts/agent/browser-suite.sh type-on-selection list-tab typing-after-removal typing-burst typing-while-saving undo-open-text new-area-table-typing caret-on-click drag-from-toolbar phone-bottom-bar board-dock-add sticky-palette canvas-sticky-tab canvas-sticky-sequence-input canvas-rich-text participant-tools visitor-sticky-tab visitor-tools visitor-phone table-copies`, puis `scripts/agent/product-suite.sh` et `scripts/agent/browser-suite.sh`. Sans échec venu de ce lot, il est terminé.
