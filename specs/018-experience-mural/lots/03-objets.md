# Lot 03 · Tableaux, images, étiquettes et finitions

**But.** Compléter les barres d’objet selon la [référence, sections 3 à 7](../reference-mural.md#3-barre-dobjet). Après le lot 01.

1. **Tableau.** Saisie directe dans la cellule au clic ou au double-clic, Tab et flèches entre cellules, choix de plusieurs cellules avec `Maj`. Un clic sur la bordure choisit le tableau. Barre : couleur et épaisseur des bordures, fond du tableau, d’une ligne, d’une colonne ou de cellules, texte. Aujourd’hui la barre n’a que déplacer et verrouiller, et le double-clic ouvre les propriétés. Fusion de cellules si le format le permet sans changement de schéma ; sinon l’inscrire comme écart.
2. **Image.** Afficher, masquer et modifier une légende depuis la barre et le clic droit.
3. **Zone.** Passer de libre à grille et inversement depuis la barre. Vérifier ce que le serveur permet (`gridArea`) avant de concevoir le geste.
4. **Étiquettes.** Icône et couleur par étiquette, liste avec ✓ et modifier ou supprimer.
5. **Couleurs.** `StickyColorControl` (volet Propriétés, cellules de tableau) doit reprendre `ColorPanel` ; `boardColorName` reprendre `gridColorName` ; une couleur translucide choisie pour le fond d’un texte est ignorée sans message.
6. **Finitions.** Surlignage grisâtre d’un texte sélectionné sur post-it jaune ; décalage du titre de zone entre peinture et saisie ; doublon des aides de marques dans `BoardRichTextToolbar.tsx` ; anciens styles restants dans `src/canvas.css` et `src/app.css` ; `ShortcutsDialog` par catégorie ; « Palette de commandes » → « Actions (Ctrl+/) » avec recherche et catégories.
7. **Jamais regardé à l’écran**, à vérifier et corriger : fenêtre « Raccorder une extrémité », angle pendant la rotation, points de connexion désactivés, image sans cadre, rendu SVG, niveaux de verrou d’un groupe, étiquettes d’une et de plusieurs notes, volet de lien, formes pivotées et saisie au toucher, boutons d’un nœud de carte mentale, poignée de déplacement de plusieurs objets, droits de lecture et de commentaire, sous-menus, débordement sur faible hauteur.

8. **Suites du lot 01** ([écarts](01-zones.md#résultat)). Supprimer « Zone et son contenu » au-delà de 200 objets en un seul lot atomique, comme le déplacement (600), sans suppression partielle possible. Une zone en grille posée dans une zone libre la suit. Redimensionner un objet met à jour sa zone. Remplacer « cadre » par « zone » dans tous les textes affichés, messages du serveur compris. Ajouter les parcours manquants : forme reliée créée dans une zone, geste avec `Ctrl`, collage enrichi. Si le serveur l’interdit sans changement de schéma, l’inscrire comme écart.

## Résultat

**Lot non terminé.** Livrés : le point 1 et une partie du point 8. Les points 2 à 7 ne sont pas commencés.

**Fait, point 1.** Fonctions pures dans `src/table-style.ts`, saisie dans `src/table-cells/`, barre dans `src/object-bar/TableControls.tsx`, dessin commun au tableau et au SVG (`layoutTable`).

- Saisie en place, `Tab` et flèches entre cellules, plage avec `Maj`, bordure pour choisir le tableau. Un texte refusé par une colonne typée revient dans sa cellule.
- Barre : bordures, fond du tableau, d’une ligne, d’une colonne ou de cellules, insertion et retrait de lignes et de colonnes, fusion.
- Couleurs et fusions sont écrites dans le champ `points` existant du tableau, sans changement de schéma.
- La saisie suit sa cellule quand une autre personne insère une ligne ou une colonne. Une cellule de formule ou cachée par une fusion refuse la saisie.

**Fait, point 8.** « Zone et son contenu » supprime jusqu’à 600 objets en un lot atomique (drapeau `areaRemovals`). Redimensionner un objet met à jour sa zone. Parcours du dépôt avec `Ctrl` ajouté.

**Contrôles passés.** `pnpm check`, `pnpm build`, suite produit : 1 956 tests, 1 898 réussis, 0 échec, 58 ignorés (déjà avant le lot). Parcours : `table-cells` (6), `area-content` (12), `table-notes` (2). Relecture indépendante : deux constats bloquants corrigés, cinq importants corrigés, deux laissés ci-dessous ; les corrections n’ont pas été relues.

**Parcours rouges, à l’identique sans ce lot.** 34 fichiers de tableaux et d’import Excel : 11 réussis, 59 échecs, 1 incomplet. Les mêmes 59 échouent sur `d288038`, surtout parce qu’ils cherchent « Données du tableau » dans un volet qui ne s’ouvre plus seul. Leur adaptation revient au lot 02 ; ils ne prouvent donc rien sur les données de tableau après ce lot. `canvas-context-menu` : 3 réussis et 11 échecs avant l’intégration du lot 02, non comparé ni rejoué.

**Écarts des tableaux.**

- La mise en forme du texte porte sur tout le tableau, pas sur une cellule. Une cellule enrichie se modifie encore dans les propriétés. Aucun post-it ne se pose dans une cellule.
- Une copie liée d’un tableau ne reprend ni les couleurs ni les fusions de sa source.
- Avec des colonnes typées, ou quand le style est conservé depuis les propriétés, une commande peut demander deux annulations.
- Le choix des couleurs et des épaisseurs ne se parcourt pas aux flèches.

**Écarts des zones.**

- Annuler la suppression d’une zone dont le contenu dépasse environ 512 Kio rend les objets un par un ; un refus au milieu laisse un retour partiel, et l’étape a déjà quitté l’historique.
- Le redimensionnement par la taille du texte, celui d’un groupe et celui d’un objet pivoté ne changent pas la zone.
- `applyAreaBatch` contrôle l’atelier privé avant de reconnaître un envoi répété : une répétition peut être refusée au lieu d’être confirmée.
- Une zone en grille ne suit pas la zone libre où elle est posée. Le serveur et l’image `856a63a` exigent qu’elle n’ait pas de parent ; le changer empêcherait le retour à cette image.

**Contrôle de la session parente (`6b740a0`).** `table-cells`, `area-content` et `table-notes` : 19 réussis, 1 échec. Le scénario « une colonne de dates garde sa règle » a échoué une fois sur 16 : la cellule B3 se rouvre vide au lieu de rendre « bientôt ».

**À traiter en premier.**

- Trouver la cause de cet échec intermittent (le texte refusé ne doit jamais se perdre, même si la réponse du serveur croise un autre rendu), la corriger et la couvrir par un test déterministe. Allonger une attente ne suffit pas.
- Zone en grille posée dans une zone libre : essayer de l’emporter par sa position, dans le même lot atomique, sans lui donner de parent. C’est déjà la règle des objets non rattachés au début du geste (lot 01, point 2), et le retour à `856a63a` resterait possible.
- Copie liée d’un tableau : reprendre couleurs et fusions de la source, si le format le permet.
- Faire relire les corrections de la relecture précédente avec le diff de la suite.

**Reste à faire, dans l’ordre conseillé.**

1. Point 8 : « cadre » → « zone » dans les textes affichés et les messages du serveur (environ 237 lignes candidates dans `src` et `server`, tests à aligner avec le lot 02) ; parcours de la forme reliée créée dans une zone et du collage enrichi.
2. Points 2 à 6, tels qu’écrits plus haut.
3. Point 7 : rien n’a été regardé à l’écran.
