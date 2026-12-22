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

**Vérifier.** Croquis de 1, 10 et 200 traits : agrandir, tourner, dupliquer, exporter, plan, zone, verrou, manche privée ; annuler. Gomme au milieu, en boucle, sur dix traits, sur un trait verrouillé, à 25 et 400 % ; deux personnes gomment le même trait. Rotation à 15, 45, 90 et 200° : poignées, liaison accrochée, texte, repères, exports. Libellé : trois tracés, objets déplacés, liaison retournée. Page ancienne ouverte, puis retour. 390 px, clavier. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
