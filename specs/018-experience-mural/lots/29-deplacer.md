# Lot 29 · Déplacer, dupliquer, aligner

**But.** Les gestes à la souris de Mural qui ne marchent pas, ou pas partout. Lignes « 29 » du [relevé](../../../docs/project/ecarts-mural.md). Après les lots 16 (tirer une sélection par le vide), 20 (glisser depuis la barre) et le point 2 du lot 33, sans lequel Ctrl+D refuse un tableau rangé dans une zone ; pas en même temps que 27, 38 et 41.

**Zone de l’interface.** Déplacement et zoom sur le tableau. **Ce qui se voit le plus** : aucun repère d’alignement n’apparaît, car ils sont éteints au départ.

**Référence publique.** [Repères d’alignement](https://support.mural.co/s/article/override-auto-alignment-lines) : actifs d’office, Ctrl les suspend. [Dupliquer](https://support.mural.co/s/article/duplicate-objects-within-and-between-murals) : Alt+glisser copie la sélection, même multiple. [Raccourcis](https://support.mural.co/s/article/keyboard-shortcuts) : Maj garde les proportions. [Note du 09/12/2025](https://www.mural.co/blog/product-release-notes-2025) : zoom centré sur la sélection.

1. **Repères d’alignement actifs d’office**, pour tout le monde. Le réglage reste, et Ctrl les suspend pendant le geste.
2. **Alt+glisser copie tout ce que Ctrl+D copie**, dans une zone ou non, seul, en groupe ou en sélection multiple, liaisons comprises. Alt+Maj+glisser copie une zone sans son contenu, aussi tirée par son intérieur. Si la copie est refusée, l’original ne bouge pas et un message le dit.
3. **« + » et « − » zooment autour de la sélection**, au clavier comme par les boutons ; autour du centre de la vue s’il n’y en a pas.
4. **Maj sur une poignée** garde les proportions pour tous les objets, qu’on l’appuie avant ou pendant le geste.
5. **Défiler au bord** : un objet, une liaison ou un cadre de sélection tiré à moins de 40 px du bord fait suivre la vue, plus vite à mesure qu’on s’approche.

**Dans le code.** Repères : `defaultGridPreferences` et `normalizePreferences` (`src/grid-settings.ts`), réglage enregistré sous `monapp.grid-preferences.v1` ; calcul et dessin existent (`alignmentForSelection`, `src/Canvas.tsx`, 6 360 ; `src/alignment-guides.ts`). Alt+glisser : `prepareObjectDragCopy` (`src/App.tsx`, 10 653) enlève la zone parente que `checkNoteDragSources` (`server/store.mjs`, 5 285) attend ; `isDragCopySource` (`server/note-drag.mjs`, 5) n’accepte que post-it, textes et deux formes ; Ctrl+D passe par une autre voie, sans ces limites. Zoom : `command('in')` (`src/Canvas.tsx`, 3 991). Maj : `selectedResizeTarget` (6 042). Aucune donnée nouvelle. Version longue : `git show c27b175b:specs/018-experience-mural/lots/29-deplacer.md`.

**Décisions prises en autonomie.**
- Les repères reviennent aussi chez ceux dont le réglage enregistré dit « non ». Écarté : garder ce réglage. Il vaut « non » sans que personne l’ait choisi, dès qu’un autre réglage de grille a été touché ; un nouveau nom de réglage règle le cas.
- Alt+glisser reprend la voie de Ctrl+D au lâcher. Écarté : étendre la règle du serveur. Une seule règle de copie, celle que complète le lot 33.
- Défiler au bord, sans page de Mural qui le dise. Écarté : attendre une preuve. Geste habituel de tout tableau blanc.

- « + » et « − » gardent en place le milieu de ce qu’on voit de la sélection ; si elle est hors de l’écran, le centre de la vue. Écarté : zoomer autour d’un point invisible, qui l’éloigne encore.
- Alt tire aussi une zone par son intérieur, et un objet verrouillé, comme Ctrl+D. Pour entourer des objets dans une zone, Maj ou Ctrl + glisser.
- Le défilement au bord attend 180 ms, et ne vaut que pour un bord dont le geste s’est d’abord éloigné : prendre un objet posé là ne bouge pas la vue.
- Une copie se fait au lâcher, avec ce que le plan masque alors. Si l’original a changé pendant le geste, rien n’est créé et un message le dit.
- Maj n’agit pas sur une zone en grille, dont seule la largeur se règle, ni sur une copie liée.

**Vérifier.** Repères : compte neuf, compte avec d’anciens réglages de grille, Ctrl pendant le geste, sélection multiple, 2 000 objets. Alt+glisser : un essai par type d’objet, dans une zone et hors zone, avec un objet verrouillé, puis annuler ; manche privée ; visiteur. Maj sur chaque type d’objet. Bord : souris, stylet, doigt, tableau borné. Tests existants du déplacement verts. Relecture par `enterprise-reviewer`.

**Résultat.** Les cinq points sont livrés, avec Maj+clic sur le fond d’une zone. Réglage des repères sous `monapp.grid-preferences.v2` ; l’ancien ne garde que le style et l’accrochage. Défilement : `src/edge-scroll.ts` et `scrollAtEdge` (`src/Canvas.tsx`). Copie : `duplicateObjects` et `prepareObjectDragCopy` (`src/App.tsx`), `prepareCopy` pour les visiteurs. Essais : `tests/browser/move-copy-align.spec.mjs`, `visitor-covers.spec.mjs`, `tests/product/edge-scroll.test.mjs`.

Contrôles du 23 décembre : types, suite produit (2 585 réussis, 63 ignorés), 104 fichiers de parcours sous Chromium, les huit fichiers les plus touchés sous Firefox et WebKit. Deux échecs déjà présents sans ce lot, en local sous Chromium : `comment-situations` (« une pastille suit son post-it ») et `prototype` (« dragging a prototype link »). Écrans regardés à 1440 et 390 px. Relecture par `enterprise-reviewer` : rien de bloquant, quatre points importants corrigés, dont un contenu masqué pendant le geste qui aurait été copié.

Dix fichiers de parcours vérifient au point près où un geste dépose un objet : ils éteignent les repères (`withoutGuides`, `tests/browser/support.mjs`). `move-copy-align` et `alignment-guides` les gardent.

**Écarts qui restent.**
- Une copie tirée avec Alt ne s’aimante pas aux repères.
- Défilement au bord : essayé à la souris, pas au doigt, au stylet ni sur un tableau borné.
- 2 000 objets : fluidité des repères non mesurée.
- La page n’envoie plus `op-batch-duplicate-notes` ; le serveur l’accepte toujours, et le paramètre `noteDrag` de `createObjects` peut être retiré.

## Reprise

Le lot est livré. Trois travaux confiés à la même session restent à faire, dans des commits à part :

1. **Fin du lot 33** : canevas borné centré sur le contenu, sélection d’un objet sorti ; voir « Reprise » de [33](33-zones.md). Non commencé. T39 reste ouverte.
2. **Point 5 du lot 28** : `docs/plans/pause/lot-28-clavier.patch`. Non commencé. T38 reste ouverte. `shortcuts-panel.spec.mjs` et `src/help/shortcuts.ts` ont encore changé ici (« glisser la zone »).
3. **`area-content`, « redimensionner un objet le fait entrer dans la zone »**, sous WebKit. Reproduit 3 fois sur 200 environ, avec 4 à 8 passes simultanées (`--repeat-each`), avant et après ce lot ; cause non trouvée.
   - Le premier redimensionnement part et son accusé arrive. Le clic suivant a lieu 3 ms après cet accusé, puis le second glisser.
   - Ce second glisser n’envoie aucune opération. Sept secondes plus tard, rien n’est sélectionné, le curseur est `default` et aucun message n’est affiché.
   - Écarté : l’accusé tardif. Retenu puis rendu avant le clic, après le clic, à l’appui ou pendant le glisser, l’essai passe sous Chromium et WebKit.
   - À regarder : où vont le clic et l’appui (canevas ou barre d’objet, qui se replace alors), et quel chemin de `onPointerDown` vide la sélection.
