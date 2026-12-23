# Lot 34 · Formes, liaisons et dessin

**But.** Un croquis se manipule comme un objet, tout objet tourne, et les liaisons se règlent comme dans Mural. Lignes « 34 » du [relevé](../../../docs/project/ecarts-mural.md). Points 1 à 3 après le lot 29 ; pas en même temps que le lot 27, qui touche aussi `DrawBar.tsx`.

**Zone de l’interface.** Outils Dessiner et Formes, barre des liaisons. **Ce qui se voit le plus** : chaque trait de crayon est un objet à part, qui ne s’agrandit pas.

**Référence publique.** [Dessiner](https://support.mural.co/s/article/draw-on-the-canvas) : le croquis terminé est un seul objet ; la gomme efface par petites touches ou par trait entier, avec une épaisseur ; le dernier pinceau revient. [Objets](https://support.mural.co/s/article/objects-in-mural) : tout objet tourne par un coin. [Formes](https://support.mural.co/s/article/working-with-shapes) : recherche par nom, bulles. [Liaisons](https://support.mural.co/s/article/Edit-and-manage-connectors) : libellé qu’on glisse le long du trait, bouts variés, quatre tracés et quatre styles.

1. **Croquis en un objet** : les traits tracés entre l’ouverture et la fermeture de l’outil forment un groupe qu’on déplace, agrandit, tourne, duplique, recolore et ajoute au plan d’un bloc. « Dissocier » rend les traits. Aucun cadre pendant le dessin.
2. **Gomme** : par touches, d’office, ou trait entier ; trois épaisseurs, cercle à la taille réelle sous le pointeur ; un passage, une annulation.
3. **Dernier pinceau** gardé après un rechargement : pointe, couleur, épaisseur. Un marqueur entre crayon et surligneur.
4. **Tourner** toute forme, icône, image, croquis et groupe, comme le carré, avec Maj par pas de 15°.
5. **Recherche de formes** par les mots courants, en français et en anglais, sans accent ni majuscule : rectangle, carré, cercle, rond, flèche, étoile, losange, bulle, cylindre, nuage. Les liaisons y répondent aussi. **Bulles** : ronde, carrée, pensée, à gauche et à droite.
6. **Liaisons** : libellé qu’on glisse le long du trait et qui y reste ; bouts aucun, flèche, triangle plein ou vide, cercle, losange, trait ; tirets espacés ; courbe qu’on déforme par une poignée ; bout blanc quand il est libre, bleu quand il est accroché.
7. **Ctrl+Alt+C** sans sélection pose une liaison au centre de la vue ; avec une sélection, il copie toujours le style.

**Contrat.** Les points 4 et 6 et les bulles écrivent des valeurs que la version précédente refuse : un seul drapeau de `snapshot` ; sans lui, ces choix sont absents. Aucune table. Le reste part sans attendre.

**Dans le code.** Croquis : même `groupId` à la fermeture de l’outil (`src/Canvas.tsx`, 7 328 à 7 389) ; `canResize` (1 639) exclut `pen`. Gomme : `ERASER_RADIUS` (121) et 4 638. Pinceau : `src/brush-settings.ts` (49 et 59). Rotation : `isShapeRotationTarget` (`server/shape-rotation.mjs`, 5), jamais un objet groupé ; `server/validation.mjs` (420 et 595), `server/store.mjs` (1 749). Recherche : `matchesSearch` (`src/board-shell/PanelSearch.tsx`, 27), synonymes dans `src/shape-options.ts`. Liaisons : `src/model.ts` (35 à 40), `server/validation.mjs` (1 023), `src/connection-line.ts`, `src/board-svg.ts`, `src/board-visio-export.ts`.

**Décisions prises en autonomie.**
- Croquis = groupe existant. Écarté : un nouveau type d’objet. Aucun contrat, exports et copie marchent déjà.
- Un dessin repris plus tard fait un second croquis. Écarté : le joindre au premier. Grouper les deux reste possible.
- Marqueur ajouté. Écarté : deux pointes. La référence interne le cite, l’aide ne nomme pas les pointes : à confirmer d’un regard par le propriétaire.
- Le groupe naît au deuxième trait, dans la même étape d’annulation, et non à la fermeture de l’outil. Rien ne se perd si la page se ferme ; un trait seul reste un objet ordinaire.
- Gomme par touches : le plus long morceau garde l’objet et ses commentaires, les autres sont des traits neufs. Le serveur compare la révision vue : deux gommes sur un même trait n’en doublent pas les restes. Écarté : effacer puis redessiner, qui perdait l’objet.
- Chez un visiteur, ce qui reste est redessiné et le trait d’origine supprimé : la liste fermée de ce qu’il peut modifier n’accepte pas la réécriture d’un tracé, et elle n’a pas changé. Seul ajout : son trait neuf peut entrer dans un groupe fait seulement de traits non verrouillés, sans quoi son croquis ne se grouperait pas.
- La gomme par touches demande le direct. Hors connexion, un avis le dit et rien ne s’efface ; « Trait entier » marche toujours.
- Rotation : un champ `turned` à côté de l’angle. Écarté : étendre `rotationActive`, car la version précédente refuserait toute modification de ces objets, même un déplacement. Pour revenir en arrière, retirer `drawingChoices` du `snapshot` : la page n’en propose plus.
- Un groupe tourne avec une opération par objet et une seule annulation, comme son agrandissement.

**Vérifier.** Croquis de 1, 10 et 200 traits : agrandir, tourner, dupliquer, exporter, plan, zone, verrou, manche privée ; annuler. Gomme au milieu, en boucle, sur dix traits, sur un trait verrouillé, à 25 et 400 % ; deux personnes gomment le même trait. Rotation à 15, 45, 90 et 200° : poignées, liaison accrochée, texte, repères, exports. Libellé : trois tracés, objets déplacés, liaison retournée. Page ancienne ouverte, puis retour. 390 px, clavier. Relecture par `enterprise-reviewer`.

**Résultat, première tranche.** Points 1, 2, 3 et 7, et la recherche du point 5. Restent hors tranche : tourner un croquis et l’ajouter au plan (point 1). Commande du direct `op-batch-stroke-cut`, annoncée par `strokeCuts` dans `snapshot` ; ni table, ni champ, ni dépendance. Essais : `tests/product/stroke-cut.test.mjs`, `tests/product/stroke-cut-live.test.mjs`, `tests/browser/sketch.spec.mjs`, `visitor-tools`, `eraser`, `canvas-context-menu`. Barre de dessin et réglages de la gomme regardés en 1440, 390 et 320 px. Relecture indépendante : huit constats importants, tous corrigés (trait perdu pendant une synchronisation, annulation qui emportait le travail d’un autre, historique bloqué, verrou, trait collé refusé au visiteur, groupes de plus de 200, zones fermées, essais serveur). Contrôles du 23 décembre, après fusion : suite produit 2825 réussis, 0 échec, 64 ignorés ; `sketch` et `shortcuts-panel` dans les trois moteurs ; `eraser`, `visitor-tools`, `drawing` et `canvas-context-menu` dans les trois moteurs avant la dernière fusion, sous Chromium après ; sept autres parcours sous Chromium. Un essai à deux personnes a en plus révélé un morceau doublé dans Firefox, corrigé.

**Résultat, deuxième tranche : tourner (point 4).** Toute forme, icône, image, trait, croquis et groupe tourne par l’extérieur d’un coin, avec Maj par pas de 15°, ou par le menu « Organiser », « Rotation… », qui sert aussi au clavier. Un trait et un bout libre de liaison tournent par leurs points. Une forme déjà tournée peut enfin entrer dans un groupe. Suivent l’angle : sélection, déplacement, redimensionnement, liaisons accrochées, export SVG et PNG, miniature, mini-carte.
- *Donnée.* `rotation` et `turned: true`, annoncés par `drawingChoices` dans `snapshot`. L’ancienne écriture `rotationActive` reste pour un rectangle, une ellipse, un post-it ou un texte seul. Aucune table, aucun changement du schéma.
- *Retour réel* essayé vers `21e63d8` et `e45dd7c`, sur la même base : objets lus, déplacés, réglés et supprimés, puis base rouverte par la nouvelle version. L’ancienne version les montre droits et refuse d’en créer une copie.
- *200 traits.* Un croquis de 200 traits tourne à 16,7 ms par image en médiane (33 ms au 95e centile, Chromium) ; ses 200 traits sont enregistrés en 3 s, et les 200 sortent en SVG.
- *Laissé.* Zones, tableaux, documents et cartes mentales ne tournent pas, ni une sélection qui en contient. Rien ne tourne sur un canevas borné ou pendant une manche privée, ni un post-it de grille. Une liaison s’accroche au cadre d’une forme non rectangulaire tournée, comme avant à 0°. Poignée au doigt non essayée sur un groupe.
- *Relecture indépendante* : un bloquant et quatre importants, corrigés (les deux écritures d’angle sur un même objet, objets d’une grille, verrou posé pendant le geste, « Grouper » sur un canevas borné, vignettes du plan). Reste : à la poignée, si le serveur refuse un seul objet d’un groupe, les autres ont déjà tourné ; la fenêtre d’angle, elle, est tout ou rien. Au-delà de 128 Kio, elle refuse un gros croquis, que la poignée accepte.
- *Contrôles du 23 décembre* : suite produit 2907 réussis, 3 échecs et 2 annulés pendant une passe chargée, tous réussis une fois rejoués seuls ; `selection-turn`, `sketch`, `shape-rotation` et `canvas-context-menu` dans les trois moteurs. `visitor-tools:779` a échoué une fois sous charge, puis réussi quatre fois sur quatre ; cause non établie.
- *Essais* : `tests/product/selection-turn.test.mjs`, `tests/browser/selection-turn.spec.mjs`.

**Reprise.** T52 reste ouverte.
1. *Format* : suivre celui de `turned`, une valeur de repli que l’ancienne version connaît et un champ en plus qu’elle ignore. Une valeur nouvelle dans `shape` ou `lineEndArrow` serait refusée à la copie et n’aurait pas de dessin. Ajouter chaque champ à `drawingChoiceFields` (`src/drawing-choices.ts`), aux validateurs, à `applyBoardObjectPatch`, `invertOperation`, `board-preview.mjs`, `live-board-embeds.mjs`, `scene-placement.mjs` et `visitor-edit-fields.mjs`.
2. *Liaisons* : bouts variés, tirets espacés, poignée de courbe, bouts blancs ou bleus. Le dessin est dans `src/connection-line.ts` (`heads`, `dash`), les commandes dans `src/object-bar/ConnectorControls.tsx`.
3. *Bulles, cylindre, nuage* : ajouter leurs mots dans `src/shape-words.ts` avec les formes.
4. *Croquis dans le plan* : `eligiblePin` (`server/presentation-outline.mjs`) refuse tout objet qui a un `groupId`.
5. *Non vérifié* : manche privée à la gomme.
6. *Limite connue* : si un membre raccourcit un trait à l’instant où un visiteur le coupe, le visiteur peut redessiner la partie effacée. Sa suppression ne compare que l’identité du trait, pas son tracé.
