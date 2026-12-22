# Lot 25 · Coller et déposer : liens et images

**But.** Ce qu’on colle ou qu’on lâche arrive où on le lâche, sous la forme attendue. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Après le lot 16, qui touche le même collage.

**Zone.** `src/clipboard.ts`, `src/external-board-paste.ts`, `src/board-files.ts`, `src/ImageCropDialog.tsx`, dépôt de fichiers dans `src/Canvas.tsx`. En parallèle de tous les lots sauf 16 et 37.

**Référence publique.** [Liens](https://support.mural.co/s/article/add-links-to-a-mural) : une adresse collée devient une carte. [Images](https://support.mural.co/s/article/add-images-to-your-mural) : posées où on les lâche, aussi depuis un autre onglet. [Recadrer](https://support.mural.co/s/article/crop-an-image) : sur l’image même, Entrée valide. [Légende](https://support.mural.co/s/article/add-edit-or-hide-image-captions). [Coller depuis et vers un tableur](https://support.mural.co/s/article/paste-from-and-to-spreadsheets-and-documents) : une ligne de texte par objet, 256 Ko au plus, « coller comme image ». [Note du 14/07/2026](https://www.mural.co/blog/product-release-notes) : un dessin SVG collé reste net.

**État vu**, 1440 px.

- Adresse d’un site, d’une vidéo ou d’un document collée : un texte de 320 px, sans carte.
- Tableau neuf, image lâchée en haut à gauche : la vue saute et l’image s’affiche au milieu. La seconde, lâchée au même point, tombe ailleurs.
- Ctrl+C sur un post-it, puis coller dans un autre logiciel : `MonApp/1 [{"x":-300…`.
- GIF figé sur sa première image. SVG refusé. Recadrage dans une fenêtre à part, avec des champs en pixels.
- Deux collages de suite se superposent. Deux images dans le presse-papiers : une seule arrive.

## À livrer

1. **Adresse collée ou lâchée seule → carte** : icône de lien, nom du site, adresse raccourcie, bouton « Ouvrir ». La personne peut remplacer le titre. Une adresse Canevif montre le nom du tableau si on y a accès. Au clic droit : « Convertir en texte ». Aucune page extérieure n’est lue ni affichée.
2. **La première image d’un tableau vide reste où on la lâche** ou la colle : la vue ne saute plus. Une forme glissée depuis le panneau tombe déjà juste.
3. **Copier vers un autre logiciel** donne du texte lisible : une ligne par objet, les cellules d’un tableau séparées par des tabulations. Recoller dans Canevif, dans un autre onglet ou un autre navigateur, rend les objets complets. « Copier le texte » existe aussi pour un tableau, une zone et une carte.
4. **GIF animé** : il bouge sur le tableau. Bouton pause sur l’objet, et image fixe quand le système demande moins d’animations. Exports et aperçus : première image.
5. **SVG** : fichier ou code collé, posé en image nette jusqu’à 400 %. ICO accepté. HEIC accepté si le navigateur le lit ; sinon, un message propose de l’enregistrer en JPEG.
6. **Recadrer sur place** : poignées sur l’image, partie retirée visible en transparence, Entrée ou clic dehors valide, Échap annule, Maj garde les proportions. Les champs en pixels disparaissent.
7. **Double-clic sur une image** : l’ouvre en grand. Si elle porte un lien, il ouvre le lien. **Crayon au survol de la légende** pour la modifier.
8. **Plusieurs images** dans le presse-papiers ou choisies ensemble : toutes posées, côte à côte. Deux collages de suite se décalent de 28 px.
9. **Coller comme image**, au clic droit, quand le presse-papiers porte aussi une image. Texte collé : 256 Ko, avertissement dès 100 Ko, refus expliqué au-delà.
10. **Texte mis en forme.** Collé depuis Word ou Google Docs, il garde titres, gras, italique, listes et liens. Du Markdown collé sur le tableau aussi, comme déjà dans un texte ouvert ; titres et citations compris.

## En attente d’accord

Chacun de ces points ferait entrer un site extérieur dans le tableau. Politique de sécurité : `Content-Security-Policy` (`server/index.mjs`, 247).

- **Titre et vignette d’une page** : le serveur irait la lire. Il faut interdire les adresses internes, limiter la taille et la durée, et accepter que le site voie passer la demande.
- **Lecteur sur place** (YouTube, Vimeo, Figma, cartes) : ouvrir `frame-src`, domaine par domaine. Chaque participant charge alors le site, qui peut le suivre.
- **Image tirée d’un autre onglet**, quand le navigateur ne joint pas le fichier : même question. D’ici là, elle donne une carte (point 1).

## Où dans le code

- Collage : `pasteBoardContent` (`src/App.tsx`, 11 113), avant `prepareExternalBoardPaste`. La carte est une forme avec `linkUrl`, champ existant.
- Vue qui saute : `initialViewEstablished` (`src/Canvas.tsx`, 3 511) recadre au premier objet. La pose d’une forme l’évite déjà (4 748 et 6 613) ; le dépôt et le collage d’une image, non.
- Presse-papiers : `writeSelectionPayload` (`src/clipboard.ts`, 145) met le code interne dans `text/plain`. Y mettre `selectionPlainText` (84) ; garder le code dans un format interne et, caché, dans `text/html`, car certains navigateurs perdent le premier. Lire encore l’ancien format.
- Fichiers : `onLocalFileDragOver` et `onLocalFileDrop` (`src/Canvas.tsx`, 4 198 et 4 213), `supportedTypes` (`src/board-files.ts`, 3), `accept` (`src/App.tsx`, 16 893). Tout est converti en WebP. Le serveur accepte déjà le GIF, 750 000 caractères au plus (`server/validation.mjs`, 1 147).
- SVG : le dessiner par une balise image, qui ne lance aucun script et ne charge rien, puis enregistrer l’image obtenue. Ne jamais placer le code dans la page.
- Double-clic : `onDoubleClick` (`src/Canvas.tsx`, 7 929). Limites : `src/external-board-paste.ts` (66 et 94).
- Mise en forme : `src/board-rich-text-markdown.ts` lit déjà le Markdown. Du HTML collé, ne garder qu’une liste fermée de balises, sans style ni adresse d’image.

Aucune donnée nouvelle, sauf garder le tracé d’un SVG, écarté ici.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Carte sobre, sans lire la page | Attendre l’accord pour tout livrer | L’adresse nue se voit dès le premier collage. La vignette s’ajoutera à la même carte. |
| SVG converti en grande image | Garder le tracé | Un tracé venu de l’extérieur demande un nettoyage strict et un contrat de données. |
| Bouton pause sur un GIF | Aucun, comme chez Mural | Règle d’accessibilité : tout mouvement de plus de cinq secondes doit pouvoir s’arrêter. |
| Adresse mêlée à du texte : reste du texte, avec un lien | Créer une carte par adresse | Une phrase collée ne doit pas éclater. |

## Vérifier

- Adresses : avec et sans `https://`, avec paramètres, très longue, plusieurs par ligne, `javascript:` et `data:` refusées, collée dans une saisie ouverte.
- Copier depuis Canevif vers un éditeur de texte, un tableur et un traitement de texte ; entre deux onglets ; entre deux navigateurs, Chromium, Firefox et WebKit. Texte qui commence par `=`.
- Première image : lâchée, collée, choisie dans la fenêtre, à trois zooms ; tableau avec une vue de départ.
- GIF : 1, 20 et 50 visibles, mesurer la fluidité ; pause, mouvement réduit, aperçu, export. SVG piégé : script, image extérieure, taille énorme.
- Recadrer une image tournée, dans une zone, verrouillée ; annuler ; retrouver l’image entière.
- Clavier, 390 px, écrans regardés. Relecture par `enterprise-reviewer`, et `enterprise-security-reviewer` pour les points 1, 3 et 5.

**Résultat.** À remplir par la sous-session.
