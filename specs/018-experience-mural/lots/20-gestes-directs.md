# Lot 20 · Gestes directs

**But.** Écrire, poser et dessiner sans étape de trop, comme dans Mural. Quatre écarts vus à l’écran par l’audit du 22 décembre 2026, livrés un par un dans cet ordre.

**Zone du lot.** Clavier sur le canevas, glisser depuis la barre de gauche, barre du bas sur téléphone. Le reste appartient aux autres lots.

## Ce que dit l’aide publique de Mural

Pages de `https://support.mural.co/en/articles/` et du blog, lues le 22 décembre 2026, sans connexion.

| Geste | Source | Texte exact |
|---|---|---|
| Écrire dans une forme | `working-with-shapes`, 23 février 2026 | « You can immediately add text inside a shape — just click it and start typing. » |
| Écrire dans un texte | `add-text-to-your-canvas`, 9 juin 2026 | « To add text to your paragraph or heading, simply click the object and start typing. » |
| Annuler la frappe | [notes de version](https://www.mural.co/blog/product-release-notes-2025), 16 septembre 2025 | « Typing in a selected object no longer blocks undo from returning to its original state. » |
| Raccourcis d’une lettre | « Keyboard shortcuts (Windows) », 30 septembre 2026 | Seulement `D`, et `H`, `X`, `Z`, `C` maintenus |
| Nommer une zone neuve | `create-a-new-area`, 8 août 2023 | « Click or drag and drop a Freeform area or a Grid area onto your canvas. » puis « Type a name for the area. » |
| Renommer une zone | `Customize-an-area`, 12 mai 2026 | « To rename an area, double-click the title and enter a new name. » |
| Écrire dans un tableau | `Add-content-to-your-table`, 19 novembre 2025 | « Just click or double-click on a cell and start typing! » |
| Poser un tableau | `Add-a-table`, 22 octobre 2026 | « Click and drag the table onto your canvas. » |
| Glisser depuis la barre | notes de version, 28 mai 2025 | « You can now add content to your mural faster by dragging objects directly from the left visual thinking tool bar. » « Give it a try: add a sticky note from the tool bar, then drag another one out! » « This quick-add method remembers your last-used object. » |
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
- Rien d’inscriptible sélectionné, plusieurs objets, objet verrouillé, copie liée, objet d’une autre personne en mode privé, lecture seule : rien ne s’écrit, les raccourcis d’une lettre gardent leur effet.
- `Ctrl` et `Cmd` inchangés : copier, couper, coller, tout sélectionner, annuler, grouper. Flèches, `Suppr`, `Entrée`, `Échap`, `Espace` et `Tab` aussi.
- `C`, `H`, `X`, `Z` **maintenus** gardent leur geste, même avec une note sélectionnée.
- Une seule annulation efface toute la saisie ; l’objet revient à son texte d’avant.
- Au doigt, sélectionner un objet n’ouvre pas le clavier de l’écran.

**2. Zone ou tableau neuf.** Posé d’un clic, d’un glisser ou au clavier : le titre de la zone, libre ou en grille, est ouvert et remplacé par la frappe ; la première cellule du tableau reçoit la frappe. Échap referme sans rien changer.

**3. Glisser depuis la barre de gauche.** Glisser une icône pose, là où on lâche, le dernier objet utilisé avec cet outil. Un aperçu suit le pointeur. Échap, un lâcher hors du tableau ou la perte de la fenêtre n’ajoutent rien. Un simple clic ouvre toujours le panneau.

**4. Téléphone, 390 px.** Toucher « Post-it » ajoute la note, zoome dessus et ouvre le clavier. Dessin et photo sont dans la barre du bas, sans passer par « … ». Les couleurs restent accessibles.

## Plan court

1. `src/typing/` : un champ discret prend le curseur quand la souris sélectionne un objet inscriptible. Sans lui, les touches mortes et la saisie composée sont perdues : le canevas n’est pas un champ de texte. Ce champ est l’éditeur lui-même, invisible tant que rien n’est tapé. Branchement dans `Canvas.tsx`, aucun changement dans les commandes envoyées.
2. Ouvrir le titre ou la première cellule par le chemin existant (`nodeToEdit`, `openTableCell`).
3. Réutiliser `usePlacementDrag` et `PlacementPreview` sur les boutons de `BoardToolbar`.
4. Barre du téléphone : pose directe de la note, crayon et photo visibles.

Chaque point : un parcours navigateur par comportement, écrans à 1440 et 390 px, commit local.

**Essai préalable de la frappe** (vraies touches, clavier français, trois moteurs). Curseur sur le canevas, `^` puis `e` donne « e » : l’accent est perdu, et aucun moteur ne permet de le rattraper après coup. Curseur déjà dans un champ, tout est juste. Ce résultat impose le champ discret.

## Décisions prises en autonomie

| Choix | Autres options | Raison | Retour en arrière |
|---|---|---|---|
| La frappe complète le texte, curseur à la fin | Remplacer tout le texte | L’aide dit « add text ». Une touche par erreur ne détruit rien | `openTyping` dans `Canvas.tsx` : sélectionner au lieu de placer le curseur |
| Avec un objet inscriptible, chiffres et signes (`0 + - ? / ,`) s’écrivent aussi | Garder ces raccourcis | Une note commence souvent par un chiffre ou un signe | `isTypedKey` dans `src/typing/` |
| `C`, `H`, `X`, `Z` tapés s’écrivent, maintenus ils font leur geste | Les réserver toujours au geste | L’aide documente les deux | Même fichier |
| Une ligne ou un connecteur garde double-clic ou Entrée pour son texte | Écrire dès la première lettre | Page de l’aide non lue. Un connecteur neuf reste sélectionné : `C` doit pouvoir en tracer un autre | `writesOnType` dans `Canvas.tsx` |
| Une zone existante se renomme par double-clic ; un tableau choisi par sa bordure ne reçoit pas la frappe | Écrire dans le titre ou la première cellule | C’est ce que dit l’aide. Cliquer dans une zone la sélectionne : une lettre la renommerait par accident | Même fonction |
| Plusieurs objets, ou un objet hors de la vue : raccourcis inchangés | Écrire dans tous, ou recentrer | L’aide n’en parle pas ; on n’écrit que là où on voit | Même fonction |

## Résultat

À remplir.
