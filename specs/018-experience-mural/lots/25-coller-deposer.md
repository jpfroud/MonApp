# Lot 25 · Coller et déposer : images et textes

**But.** Ce qu’on colle ou qu’on lâche arrive où on le lâche, sous la forme attendue. Lignes « 25 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). Après les lots 16 et 23, qui touchent le même collage ; avant le lot 37.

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
- Étiquette collée : le tableau d’arrivée garde sa couleur s’il connaît déjà ce nom, même sans couleur ; sinon, celle d’origine arrive avec le post-it. Annuler le collage retire les post-it, pas l’étiquette de la liste. Écarté : récrire les couleurs du tableau d’arrivée.
- Six images à la fois, 12 Mo chacune. L’ancien total de 12 Mo est retiré : quatre photos de téléphone le dépassaient. Pour revenir : `acceptsLocalImages`, `src/board-files.ts`.
- La vue tient aussi pour le premier texte, tableau ou graphique que l’on pose soi-même. Le premier objet d’une autre personne la recadre encore, comme avant.
- Objets sans texte copiés seuls : « Sélection Canevif : 1 objet » pour les autres logiciels.
- SVG refusé au-delà de 2 Mo ou de 100 000 éléments une fois ses renvois dépliés. Le HTML qu’il contient est retiré.
- Le HTML copié garde, sans les montrer, toutes les données des objets, liens compris. Elles étaient avant lisibles dans le texte. Écarté : retirer les invitations, ce qui casserait les cartes recollées.

**Vérifier.** Copier vers un éditeur de texte, un tableur, un traitement de texte, entre deux onglets et trois navigateurs ; texte qui commence par `=`. Première image lâchée, collée ou choisie, à trois zooms. GIF : 1, 20 et 50 visibles, fluidité mesurée. SVG piégé : script, image extérieure, taille énorme. Recadrer une image tournée ou verrouillée ; retrouver l’image entière. Clavier, 390 px. Relecture par `enterprise-reviewer`, et `enterprise-security-reviewer` pour les points 2, 7 et 9.

**Résultat.** Les neuf points sont livrés (23 décembre 2026).

- Première image lâchée, collée ou choisie : elle reste où on la pose, la vue ne bouge pas. Même règle pour un visiteur, sans essai navigateur.
- Jusqu’à six images ensemble, côte à côte, une seule annulation. Deux collages de suite se décalent de 28 px.
- Ctrl+C, « Copier » et « Couper » donnent du texte lisible aux autres logiciels. Les objets se retrouvent dans un autre tableau, avec la couleur de leurs étiquettes. « Copier le texte » vaut aussi pour un tableau, une zone et une carte.
- SVG, en fichier ou en code, converti en image de 1 400 px. ICO accepté. HEIC si le navigateur le lit, sinon un message propose le JPEG.
- Recadrage sur l’image même : poignées, partie retirée en transparence, `Maj` pour les proportions, flèches au clavier, `Entrée` ou clic dehors pour valider, `Échap` pour annuler.
- Double-clic sur une image sans lien : elle s’ouvre en grand. Un crayon paraît au survol d’une légende.
- GIF : il bouge, chacun l’arrête pour soi d’un bouton. Fixe si le système demande moins d’animations, et dans les exports. Trop lourd, première image seule et un message. Les commentaires cachés du fichier sont retirés.
- « Coller comme image » au clic droit et dans la fenêtre de collage. Texte accepté jusqu’à 256 Ko, avertissement dès 100 Ko, refus avec le poids du collage.
- Texte de Word, de Google Docs ou Markdown : titres, citations, gras, italique, listes et liens gardés, dans les post-it, les paragraphes et un texte ouvert. Le tableau reste en texte simple.
- Copier un code, un document, un graphique, une vidéo ou une légende donne aussi son texte ; un code copié seul garde ses retraits.
- Une invitation collée perd son jeton partout : tableau, texte ouvert, visiteur, lien en `http` ou caché dans une redirection.
- Code : `src/clipboard-exchange.ts`, `src/image-formats.ts`, `src/styled-paste.ts`, `src/images/`. Aucune dépendance. Serveur et schéma inchangés.

**Contrôles.** Parcours nouveau `paste-and-drop` : trois moteurs, sauf le menu « Coller ici », joué sous Chromium seul. Parcours voisins du presse-papiers verts sous Chromium, en partie sous Firefox et WebKit. Écrans regardés à 1440 et 390 px. Relecture par `enterprise-security-reviewer` : aucun bloquant ; un point important (espace insécable altérée au collage) et deux mineurs sur les SVG corrigés, sans seconde relecture. Suite du lot (points 6, 8 et 9) : `styled-paste`, `moving-gif` et `image-viewer` sous les trois moteurs. Relecture par `enterprise-security-reviewer` : trois bloquants (collages répétitifs qui figeaient l’onglet, jeton d’invitation collé par un visiteur) et deux importants, corrigés avec un essai. Relecture par `enterprise-reviewer` : quatre importants, dont trois corrigés ; le recadrage d’un GIF animé reste absent. Pas de seconde relecture.

Essais existants modifiés :
- Neuf fichiers attendaient le code des objets dans le texte copié ; ils le lisent maintenant dans le format interne, ou jouent la copie de secours.
- `board-image-drop` ne refuse plus un total de plus de 12 Mo.
- `board-image-drop` et `board-synced-copy-navigation` échouaient déjà avant ce lot : une adresse y devient une carte depuis le lot 23.
- `canvas-rich-text-shape-copy` cherche le lien dans le format interne, plus dans le texte simple, et vérifie que rien d’autre ne sort sous aucun format.
- `external-board-paste` suit la nouvelle limite de 256 Ko.
- `prototype` (ligne 602) échoue aussi sans ce lot, cause non cherchée.

**Écarts et limites.**
- Dans un lot, les images se partagent 512 Ko : six photos sont nettement moins fines qu’une photo seule.
- Non essayé : collage dans Word, Excel ou Google Docs réels, passage d’un navigateur à un autre, fichier ICO, HEIC lisible, téléphone réel.
- Les images en lot sont refusées en sous-groupe et en mode privé, avec un message.
- Le gras se distingue mal du texte ordinaire si la police du poste n’a pas de demi-gras : Canevif écrit tout en graisse 550. Vrai aussi du gras saisi à la main.
- Après un collage mis en forme, « Changer le collage » n’est pas proposé : le serveur ne sait changer que du texte simple. Une annulation, puis un nouveau collage, y remédie.
- Un objet placé sous un GIF transparent disparaît tant que le GIF bouge : on voit le fond du tableau à travers.
- Un GIF reste fixe s’il est affiché à moins de 56 px, si tous ses coins sont couverts, ou au-delà de 60 visibles : il ne bouge jamais sans son bouton.
- Un visiteur qui peut modifier n’a pas le crayon au survol d’une légende ; il passe par la barre de l’image.
- Pas de commande « Coller sans mise en forme » pour un texte Markdown.
- 50 images de 300 Ko (15 Mo) laissent le tableau « Hors ligne », GIF ou non. Défaut antérieur, corrigé avec le lot 24.
- « Recadrer » n’est pas proposé pour un GIF animé (l’aide le dit), ni pour une image verrouillée ou groupée.
- Si le HTML copié ne dit pas la même chose que le texte simple, il est ignoré : on colle ce que l’on a vu.
- Word et Google Docs sont joués avec des copies écrites à la main, pas avec les logiciels.

**Fluidité des GIF.** Images par seconde à 1280 × 720, au repos puis en déplaçant la vue sans arrêt, sans carte graphique, avec de petits GIF de deux images. Des GIF lourds n’ont pas été mesurés.

| GIF visibles | Chromium | Firefox | WebKit |
|---|---|---|---|
| 0 | 61 / 60 | 61 / 60 | 62 / 17 |
| 1 | 60 / 60 | 60 / 60 | 62 / 16 |
| 20 | 60 / 60 | 60 / 60 | 62 / 15 |
| 50 | 60 / 60 | 60 / 60 | 60 / 10 |

**Décisions prises en autonomie.**
- Le GIF joue dans une image du navigateur, sous le canevas percé à sa place : traits, sélection et objets passent devant. Écarté : au-dessus du canevas, une flèche en effaçait tout son rectangle ; redessiner le tableau à chaque image, plus lourd ; une bibliothèque, dépendance de plus. Retour : retirer `src/images/moving-images.ts` et son appel dans `src/Canvas.tsx`.
- « Coller comme image » est toujours proposé, avec un message s’il n’y a pas d’image : la page ne peut pas regarder le presse-papiers sans demander l’accord. Retour : retirer la commande.
- Un texte copié avec son image d’aperçu (Word) se colle en texte. Écarté : l’image, comme avant. Retour : la condition `htmlHoldsText`.
- `Entrée` sur une image la remplace toujours ; « Voir en grand » et « Remplacer l’image » sont au clic droit. Retour : `onOpenImage`.
- Les champs en pixels du recadrage disparaissent au profit des poignées et des flèches. Retour : l’ancienne fenêtre, dans l’historique.
- Dans des paragraphes séparés, une liste numérotée garde ses numéros écrits ; en post-it, puces et numéros tombent.
