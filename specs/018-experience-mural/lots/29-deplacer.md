# Lot 29 · Déplacer, dupliquer, aligner

**But.** Les gestes à la souris de Mural qui ne marchent pas, ou pas partout. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. À lancer juste après le lot 21.

**Zone.** Appui, déplacement et duplication dans `src/Canvas.tsx`, `src/grid-settings.ts`, `src/board-shell/BoardToolbar.tsx`, `server/note-drag.mjs`. En parallèle de tous les lots sauf 21, 24 et 28.

**Référence publique.** [Notes de 2025](https://www.mural.co/blog/product-release-notes-2025) : sélection ou groupe tiré par le vide (07/10 et 16/12), objet tiré depuis la barre de gauche (28/05), zoom centré sur la sélection (09/12). [Repères d’alignement](https://support.mural.co/s/article/override-auto-alignment-lines) : actifs d’office, Ctrl les suspend. [Dupliquer](https://support.mural.co/s/article/duplicate-objects-within-and-between-murals) : Alt+glisser copie la sélection, même multiple. [Raccourcis](https://support.mural.co/s/article/keyboard-shortcuts) : Maj garde les proportions.

**État vu**, 1440 px.

- Deux post-it sélectionnés, ou groupés : tirer entre les deux désélectionne et trace un cadre ; rien ne bouge.
- Tirer « Post-it » de la barre vers le tableau ne crée rien.
- Un post-it lâché à 3 px de l’alignement de son voisin y reste, sans aucune ligne. Le réglage se trouve dans le menu du titre, Affichage, Apparence.
- Alt+glisser un objet rangé dans une zone : toujours refusé, « La sélection a changé ». Groupe, notes reliées, étoile, losange : rien. Zone, image, tableau, dessin, ligne : l’original part, sans copie. Ctrl+D copie tout.
- Objet sélectionné en haut à droite, trois appuis sur « + » : il sort de l’écran.
- Maj tenue avant d’appuyer sur la poignée d’un post-it : la note se déplace au lieu de grandir.

## À livrer

1. **Tirer par le vide.** Un appui dans le vide, à l’intérieur du cadre d’une sélection de plusieurs objets ou d’un groupe, déplace l’ensemble. Il passe avant la zone placée dessous. Sans mouvement, le clic désélectionne comme aujourd’hui. Repères, accrochage à la grille, Alt et Maj suivent le déplacement ordinaire. Objets verrouillés : immobiles.
2. **Glisser depuis la barre.** Post-it, Texte, Formes, Icônes, Tableaux et zones, Carte mentale : tirer le bouton pose le dernier choix du panneau, là où on lâche, avec le même aperçu que depuis le panneau. Au premier usage : post-it carré jaune, titre, rectangle, ampoule, zone libre, carte à un nœud. Un clic simple ouvre toujours le panneau.
3. **Repères d’alignement actifs d’office**, pour tout le monde. Le réglage reste, et Ctrl les suspend pendant le geste.
4. **Alt+glisser copie tout ce que Ctrl+D copie**, dans une zone ou non, seul, en groupe ou en sélection multiple, liaisons comprises. Si la copie est refusée, l’original ne bouge pas et un message le dit.
5. **« + » et « − » zooment autour de la sélection**, au clavier comme par les boutons ; autour du centre de la vue s’il n’y en a pas.
6. **Maj sur une poignée** garde les proportions pour tous les objets, qu’on l’appuie avant ou pendant le geste.
7. **Défiler au bord.** Un objet, une liaison ou un cadre de sélection tiré à moins de 40 px du bord : la vue suit, plus vite à mesure qu’on s’approche. Aujourd’hui elle ne bouge pas.

## Où dans le code

- Tirer par le vide : branche sans cible de l’appui (`src/Canvas.tsx`, 6 797), avant `areaAt`. `prepareMove(…, { background: true })` existe déjà pour les zones.
- Barre : `usePlacementDrag` (`src/use-placement-drag.ts`) sert à tous les panneaux ; `ToolButton` (`src/board-shell/BoardToolbar.tsx`, 20) n’a qu’un `onClick`. Le dernier choix de chaque panneau remonte dans `src/App.tsx`.
- Repères : `defaultGridPreferences` et `normalizePreferences` (`src/grid-settings.ts`), réglage enregistré sous `monapp.grid-preferences.v1`. Calcul et dessin existent : `alignmentForSelection` (`src/Canvas.tsx`, 6 360), `src/alignment-guides.ts`.
- Alt+glisser : `prepareObjectDragCopy` (`src/App.tsx`, 10 653) enlève la zone parente, que `checkNoteDragSources` (`server/store.mjs`, 5 285) attend. `isDragCopySource` (`server/note-drag.mjs`, 5) n’accepte que post-it, textes et deux formes. Ctrl+D passe par une autre voie, sans ces limites : l’utiliser au lâcher évite de toucher au serveur.
- Zoom : `command('in')` et le calcul du centre (`src/Canvas.tsx`, 3 991). Maj : `selectedResizeTarget` (6 042).

Aucune donnée nouvelle.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Les repères reviennent aussi chez ceux dont le réglage enregistré dit « non » | Garder leur réglage | Il vaut « non » sans que personne l’ait choisi, dès qu’un autre réglage de grille a été touché. Un nouveau nom de réglage règle le cas. |
| Le clic sans mouvement dans le vide désélectionne | Garder la sélection | Comportement actuel, et moyen habituel de sortir d’une sélection. |
| Premier choix de chaque bouton fixé ci-dessus | Ouvrir le panneau tant que rien n’a été choisi | Un geste qui marche dès la première fois. |
| Défiler au bord, sans page de Mural qui le dise | Attendre une preuve | Geste habituel de tout tableau blanc ; l’aide de Mural n’en parle pas. |
| Alt+glisser reprend la voie de Ctrl+D | Étendre la règle du serveur | Une seule règle de copie, déjà complète et testée. |

## Vérifier

- Tirer par le vide : deux notes, un groupe, une sélection dans une zone, une sélection qui contient un objet verrouillé, une zone en grille ; à la souris, au stylet, au doigt. Clic simple au même endroit.
- Glisser chacun des six boutons, lâcher hors du canevas, Échap pendant le glisser, outil masqué par l’animation, 390 px.
- Repères : compte neuf, compte avec d’anciens réglages de grille, Ctrl pendant le geste, sélection multiple, 2 000 objets.
- Alt+glisser : un essai par type d’objet, dans une zone et hors zone, avec un objet verrouillé, puis annuler ; Alt+Maj sur une zone ; manche privée ; visiteur.
- Tests existants du déplacement et des panneaux verts. Écrans regardés. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
