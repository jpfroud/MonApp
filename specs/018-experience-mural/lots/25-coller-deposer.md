# Lot 25 · Coller et déposer : images et textes

**But.** Ce qu’on colle ou qu’on lâche arrive où on le lâche, sous la forme attendue. Lignes « 25 » du [relevé](../../../docs/project/ecarts-mural.md). Après les lots 16 et 23, qui touchent le même collage ; avant le lot 37.

**Zone de l’interface.** Presse-papiers, dépôt de fichiers, images sur le tableau. **Ce qui se voit le plus** : sur un tableau neuf, la première image lâchée fait sauter la vue et tombe ailleurs.

**Référence publique.** [Images](https://support.mural.co/s/article/add-images-to-your-mural), [recadrer](https://support.mural.co/s/article/crop-an-image) sur l’image même, [légende](https://support.mural.co/s/article/add-edit-or-hide-image-captions), [coller depuis et vers un tableur](https://support.mural.co/s/article/paste-from-and-to-spreadsheets-and-documents) : 256 Ko au plus, « coller comme image ». [Note du 14/07/2026](https://www.mural.co/blog/product-release-notes) : un dessin SVG collé reste net.

1. **La première image** d’un tableau vide reste où on la lâche ou la colle ; la vue ne bouge pas.
2. **Copier vers un autre logiciel** donne du texte lisible : une ligne par objet, les cellules séparées par des tabulations. Recoller dans Canevif, même dans un autre navigateur, rend les objets complets. « Copier le texte » existe aussi pour un tableau, une zone et une carte de tâche.
3. **Plusieurs images** collées, lâchées ou choisies ensemble, téléphone compris : toutes posées côte à côte. Deux collages de suite se décalent de 28 px.
4. **Recadrer sur place** : poignées sur l’image, partie retirée visible en transparence, Entrée ou clic dehors valide, Échap annule, Maj garde les proportions.
5. **Légende** : crayon au survol. **Double-clic** sur une image sans lien : elle s’ouvre en grand.
6. **GIF animé** : il bouge, avec un bouton pause ; image fixe si le système demande moins d’animations, et dans les exports. Au-delà de la limite du serveur (750 000 caractères, environ 560 Ko), première image seulement, et un message le dit.
7. **SVG** collé ou lâché : image nette jusqu’à 400 %. ICO accepté. HEIC si le navigateur le lit ; sinon, un message propose le JPEG.
8. **Coller comme image**, au clic droit, si le presse-papiers porte aussi une image. Texte : 256 Ko, avertissement dès 100 Ko, refus expliqué.
9. **Texte mis en forme** venu de Word, de Google Docs ou écrit en Markdown : titres, citations, gras, italique, listes et liens gardés, sur le tableau comme dans un texte ouvert. La fenêtre du lot 16 choisit d’abord la forme (une note, plusieurs, une grille) ; la mise en forme suit.

**Dans le code.** Vue qui saute : `initialViewEstablished` (`src/Canvas.tsx`, 3 511). Presse-papiers : `writeSelectionPayload` (`src/clipboard.ts`, 145) met le code interne dans `text/plain` ; y mettre `selectionPlainText`, garder le code dans un format interne et, caché, dans `text/html`, et lire encore l’ancien. Fichiers : `onLocalFileDrop` (`src/Canvas.tsx`, 4 213), `src/board-files.ts` (3), champ de `src/App.tsx` (16 893). SVG : dessiné par une balise image, jamais placé dans la page. Limites de texte : `src/external-board-paste.ts` (66 et 94). HTML collé : liste fermée de balises, sans style ni adresse d’image. Version longue : `git show c27b175b:specs/018-experience-mural/lots/25-coller-deposer.md`.

**Décisions prises en autonomie.**
- SVG converti en grande image. Écarté : garder le tracé, qui demande un nettoyage strict et une donnée nouvelle.
- Bouton pause sur un GIF. Écarté : aucun, comme chez Mural. Tout mouvement de plus de cinq secondes doit pouvoir s’arrêter.
- Image tirée d’un autre onglet sans fichier joint : une carte de lien (lot 23). Écarté : aller la chercher, ce qui est une sortie réseau.

**Vérifier.** Copier vers un éditeur de texte, un tableur, un traitement de texte, entre deux onglets et trois navigateurs ; texte qui commence par `=`. Première image lâchée, collée ou choisie, à trois zooms. GIF : 1, 20 et 50 visibles, fluidité mesurée. SVG piégé : script, image extérieure, taille énorme. Recadrer une image tournée ou verrouillée ; retrouver l’image entière. Clavier, 390 px. Relecture par `enterprise-reviewer`, et `enterprise-security-reviewer` pour les points 2, 7 et 9.

**Résultat.** À remplir par la sous-session.
