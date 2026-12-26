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

**Lot livré.** La fin du point 7 a été faite avec le [lot 04](04-preversion.md) (dernière section).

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
- Avec des colonnes typées, ou quand le style est conservé depuis les propriétés, une commande peut demander deux annulations.
- Le choix des couleurs et des épaisseurs ne se parcourt pas aux flèches.

**Écarts des zones.**

- Annuler la suppression d’une zone dont le contenu dépasse environ 512 Kio rend les objets un par un ; un refus au milieu laisse un retour partiel, et l’étape a déjà quitté l’historique.
- Le redimensionnement par la taille du texte, celui d’un groupe et celui d’un objet pivoté ne changent pas la zone.

**Contrôle de la session parente (`6b740a0`).** `table-cells`, `area-content` et `table-notes` : 19 réussis, 1 échec. Le scénario « une colonne de dates garde sa règle » a échoué une fois sur 16 : la cellule B3 se rouvre vide au lieu de rendre « bientôt ».

**Suite du lot : « À traiter en premier », fait.**

- Le texte refusé tardivement revient toujours dans sa cellule : le nettoyage de la saisie passait après sa remise. Échec reproduit, corrigé, couvert par un parcours déterministe.
- Une zone en grille suit la zone libre où elle est posée, par sa position et dans le même lot, sans parent (drapeau `areaGrids`). Elle reste en place si elle, ou un de ses post-it, est verrouillée ou liée. Un lot de zone répété est reconnu avant tout contrôle.
- La copie liée d’un tableau reprend couleurs et fusions.

**Suite du lot : points 2 à 8.**

- **Point 2.** Légende et description d’une image depuis la barre et le clic droit, légende masquable. Elle utilise `text`, `imageAlt` et `textColor` : aucun champ nouveau (`src/image-caption.ts`).
- **Point 3.** « Disposition de la zone » dans la barre : libre ou en grille, sur place, avec le même identifiant, le même titre et le même style (`server/area-layout-command.mjs`, `src/area-layout.ts`, route `area-layouts`, drapeau `areaLayouts`).
- **Point 4.** Étiquettes : icône facultative placée dans le libellé, ✓, renommage et suppression sur tout le tableau en une action annulable (`src/object-bar/TagPicker.tsx`).
- **Point 5.** Le volet Propriétés et le texte des cellules utilisent `ColorPanel` et `gridColorName`. Plus aucune palette ne propose de couleur translucide.
- **Point 6.** Sélection bleutée sur post-it jaune, titre de zone en place pendant sa saisie, marques de texte et styles en double retirés, raccourcis par catégorie, « Actions (Ctrl+/) » par catégorie avec recherche.
- **Point 7, en partie.** Regardés : groupe avec un verrou, étiquettes d’une note, volet de lien, menu contextuel et sous-menu, faible hauteur, lecture seule, légende, grille, palettes.
- **Point 8.** « Cadre » → « zone » dans les textes affichés et les messages du serveur, « cadre de sélection » gardé. Parcours ajoutés : forme reliée et collage enrichi dans une zone.

**Écarts de la suite.**

- Étiquettes : pas de couleur par étiquette, faute de champ où la ranger ; des pastilles de couleur figurent parmi les icônes. Limites gardées : 8 étiquettes de 32 caractères par note (20 de 25 chez Mural). Au-delà de 200 post-it, ou si l’un d’eux est verrouillé ou lié, la modification sur tout le tableau est refusée avec un message.
- La grille ne range que des post-it droits et hors groupe ; sinon la bascule est refusée avec un message. Une zone mise en grille quitte sa zone parente, et l’annulation l’y remet.
- `Ctrl+Z` pressé avant la réponse du serveur à un changement de grille n’annule pas ce changement (déjà vrai pour les grilles).
- Un tableau placé dans une **zone** liée ne reprend toujours ni couleurs ni fusions : il faudrait une nouvelle version de projection.
- La légende se pose sur le bas de l’image ; l’export PowerPoint modifiable n’a pas été vérifié. Une ancienne image qui avait un texte l’affiche désormais en légende.

**Contrôles de la suite.** `pnpm check` et `pnpm build` sans erreur ; suite produit : 1 971 tests, 1 913 réussis, 0 échec, 58 ignorés (déjà avant le lot). Parcours réussis : `table-cells` (8, deux fois), `area-content` (13), `auto-grid-area` (2), `area-layout`, `area-created-content` (2), `image-caption`, `sticky-tag-manager`, `property-palette`, `actions-dialog`, `zone-title-edit` (3), `command-palette-focus`.

Les 68 fichiers touchés par « zone », joués avant les points 3 à 7 : 238 réussis, 89 échecs, 8 ignorés, 1 incomplet. Les mêmes 89 échouent sur la version précédente. Ils n’ont pas été rejoués après les points 3 à 7.

**Relecture indépendante de la suite.** Quatre constats importants et trois conseils, tous corrigés. Le parcours écrit pour le premier a révélé un autre cas de texte perdu, corrigé aussi. Ces corrections n’ont pas été relues.

**Fin du point 7, avec le lot 04.** Regardés au navigateur : « Raccorder une extrémité », angle pendant la rotation, forme pivotée et sa saisie, double appui au doigt sur tablette et sur téléphone, points de connexion désactivés, image sans cadre, légende visible ou masquée, étiquettes de plusieurs notes, nœud de carte mentale, poignée de plusieurs objets, droit de commentaire, export SVG et export PowerPoint. Corrigés :

- L’ancienne barre de texte n’apparaît plus pendant une ou deux images à chaque création de texte ou de post-it.
- Carte mentale : ajouter un enfant ou un voisin, masquer ou afficher les enfants depuis la barre du nœud, sans ouvrir les propriétés.
- « Format du texte » n’est plus marqué pour plusieurs post-it sans mise en forme. Une infobulle longue passe à la ligne.
- PowerPoint modifiable : ce format ne reprend aucune image, avec ou sans légende. L’export est refusé, et le message le dit et propose « Exporter en PowerPoint », qui garde la légende visible.

Parcours : `object-bar-creation` (3). Écarts gardés : pas de « + » autour d’un nœud ; `Tab` et `Entrée` créent un nœud pendant la saisie seulement, `Tab` mène à la barre quand le nœud est seulement choisi ; pas de disposition horizontale ou verticale.

**Reste à faire, par le lot 02.**

1. `sticky-batch` vise une commande disparue ; `sticky-tags-quick` aussi, d’après sa lecture (non rejoué) ; `property-color` vise l’ancienne palette. Les tests disent désormais « zone » et « Actions (Ctrl+/) ».
2. `synced-table-projection`, `synced-table-edit` et un scénario de `board-synced-copies-rich` échouent sur « Lire la grille synchronisée », non comparés à la version précédente.
