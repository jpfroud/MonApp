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

**Résultat.** À remplir par la sous-session.
