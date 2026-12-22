# Lot 34 · Formes, liaisons et dessin

**But.** Un croquis se manipule comme un objet, tout objet tourne, et les liaisons se règlent comme dans Mural. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente.

**Zone.** `src/shape-options.ts`, `src/brush-settings.ts`, `src/board-shell/DrawBar.tsx`, `src/connection-line.ts`, `src/connector-route.ts`, `src/object-bar/LineControls.tsx`, `server/shape-rotation.mjs`. En parallèle de tous les lots sauf 29, pour les points 1 à 3.

**Référence publique.** [Dessiner](https://support.mural.co/s/article/draw-on-the-canvas) : le croquis terminé est un seul objet qu’on déplace, tourne, agrandit, duplique et ajoute au plan ; la gomme efface par petites touches ou par trait entier, avec une épaisseur ; le dernier pinceau revient. [Objets](https://support.mural.co/s/article/objects-in-mural) : tout objet tourne par un coin. [Formes](https://support.mural.co/s/article/working-with-shapes) : recherche par nom, famille de bulles. [Liaisons](https://support.mural.co/s/article/Edit-and-manage-connectors) : libellé qu’on glisse le long du trait, bouts variés, quatre tracés et quatre styles.

**État vu**, 1440 px.

- Trois traits dessinés de suite : trois objets, sans poignée ni rotation. Un cadre bleu reste autour du dernier pendant qu’on dessine.
- 50 px gommés au milieu d’un trait de 400 px : tout le trait disparaît.
- Le carré tourne ; l’hexagone, le losange, l’icône, l’image et le trait, non.
- « rectangle » ne trouve que le rectangle arrondi, « circle » et « bulle » rien.
- Libellé d’une liaison : immobile. Bouts : avec ou sans flèche.

## À livrer

1. **Croquis en un objet.** Les traits tracés entre l’ouverture et la fermeture de l’outil forment un groupe. On le déplace, l’agrandit, le tourne, le duplique, le recolore et l’ajoute au plan d’un bloc. « Dissocier » rend les traits. Aucun cadre pendant le dessin.
2. **Gomme.** Deux modes : par touches, d’office, ou trait entier. Trois épaisseurs, cercle de la taille réelle sous le pointeur. Un passage de gomme, une annulation.
3. **Dernier pinceau** gardé après un rechargement : pointe, couleur, épaisseur. Ajouter un marqueur entre crayon et surligneur.
4. **Tourner** toute forme, icône, image, croquis et groupe, par le même geste que le carré, avec Maj par pas de 15°.
5. **Recherche de formes** par les mots courants, en français et en anglais : rectangle, carré, cercle, rond, ellipse, flèche, étoile, losange, bulle, cylindre, nuage. Sans accent ni majuscule. Les liaisons y répondent aussi.
6. **Bulles** : ronde, carrée, pensée, à gauche et à droite.
7. **Liaisons.** Le libellé se glisse le long du trait et y reste quand on déplace les objets. Bouts : aucun, flèche, triangle plein, triangle vide, cercle, losange, trait. Quatrième style : tirets espacés. Quatrième tracé : une courbe qu’on déforme par une poignée. Bout blanc quand il est libre, bleu quand il est accroché.

## Où dans le code

- Croquis : même `groupId` pour les traits, à la fermeture de l’outil (`src/Canvas.tsx`, 7 328 à 7 389). `canResize` (1 639) exclut `pen` : l’ouvrir en multipliant les points et l’épaisseur. Tourner un croquis recalcule ses points, sans champ nouveau.
- Gomme : `ERASER_RADIUS` (121) et 4 638. Couper le trait, remplacer par ses morceaux dans le même envoi.
- Pinceau : `src/brush-settings.ts` (49 et 59) garde couleur et épaisseur de chaque pointe, pas la pointe active.
- Rotation : `isShapeRotationTarget` (`server/shape-rotation.mjs`, 5) n’accepte que rectangle, ellipse, texte et post-it, jamais un objet groupé. Contrôles : `server/validation.mjs` (420 et 595), `server/store.mjs` (1 749).
- Recherche : `matchesSearch` (`src/board-shell/PanelSearch.tsx`, 27) ne lit que le nom affiché. Synonymes dans `src/shape-options.ts`, sur le modèle du lot 20.
- Bulles et liaisons : `ShapeKind`, `LineRoute`, `LinePattern`, `LineArrow` (`src/model.ts`, 35 à 40), `server/validation.mjs` (1 023), `server/connected-shape.mjs` (32), dessin dans le canevas, `src/board-svg.ts`, `src/board-visio-export.ts`.

**Contrat.** Les points 4, 6 et 7 écrivent des valeurs que la version précédente refuse. Un seul drapeau de `snapshot` pour les trois ; sans lui, ces choix sont absents. Aucune table. Les points 1, 2, 3 et 5 partent sans attendre.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Croquis = groupe existant | Un nouveau type d’objet | Aucun contrat, exports et copie marchent déjà, « Dissocier » reste possible. |
| Un dessin repris plus tard fait un second croquis | Le joindre au premier | L’aide parle du croquis terminé. Grouper les deux reste possible. |
| Gommer par touches d’office | Garder le trait entier | C’est le réglage de départ de Mural. |
| Marqueur ajouté | S’en tenir à deux pointes | La référence interne le cite ; l’aide ne nomme pas les pointes. À confirmer d’un regard par le propriétaire. |

## Vérifier

- Croquis de 1, 10 et 200 traits : agrandir, tourner, dupliquer, copier, exporter, plan, zone, verrou, manche privée ; annuler. Stylet avec pression.
- Gomme au milieu, au bout, en boucle, sur dix traits, sur un trait verrouillé ou privé, à 25 et 400 %. Deux personnes gomment le même trait.
- Rotation à 15, 45, 90 et 200° : poignées, sélection, liaison accrochée, texte, repères, recadrage, exports, lien et cadenas (lot 23).
- Libellé : trois tracés, objets déplacés, liaison retournée. Chaque bout à toutes les épaisseurs, dans tous les exports.
- Bascule avec une page ancienne ouverte, puis retour à la version précédente.
- 390 px, clavier, écrans regardés. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
