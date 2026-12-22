# Lot 28 · Premiers pas, aide, mini-carte et clavier

**But.** Se repérer dès la première ouverture, et pouvoir tout faire au clavier. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Les points 1 à 4 avancent en parallèle de tous les autres lots ; le point 5 touche `src/Canvas.tsx`, à faire après les lots 21 et 29.

**Référence publique.** [Guide de démarrage](https://support.mural.co/s/article/in-app-getting-started-guide) : à la première entrée dans un tableau, un parcours montre comment nommer, ajouter, naviguer et inviter ; on le rouvre par une icône de la barre du haut. [Menu Aide](https://support.mural.co/s/article/access-a-mural-s-help-menu) · [Mini-carte](https://support.mural.co/s/article/introduction-to-the-canvas-and-navigation) : image réduite du tableau et de son contenu · [Raccourcis](https://support.mural.co/s/article/keyboard-shortcuts), en panneau · [Clavier et lecteur d’écran](https://support.mural.co/s/article/mural-screen-reader-and-keyboard-features-improve-canvas-accessibility).

**État vu**, 1440 px.

- Aucun guide. Un tableau neuf montre une icône, « Un tableau à remplir » et une phrase sur le double-clic.
- Menu Aide : Raccourcis clavier, Trouver une action, Vérifier l’accessibilité.
- Mini-carte : 24 post-it de six couleurs et une zone donnent des tirets verts identiques.
- Raccourcis : fenêtre qui floute et bloque le tableau, une longue colonne, sans recherche.
- Alt+→ change la sélection sans rien annoncer. Alt+↓ va au premier objet du type suivant, puis Alt+→ reprend tous les types. Alt+D sur une zone dit seulement « Zone · Ma zone ».
- Après un clic sur « + » ou sur la main, Alt+1, Ctrl+Alt+0 et Ctrl+Alt+N ne font rien jusqu’au prochain clic sur le tableau.

## À livrer

1. **Guide de démarrage.** À la première ouverture d’un tableau qu’on peut modifier : cinq bulles ancrées aux vrais boutons — nommer le tableau, ajouter une note, ajouter une forme ou une image, se déplacer et zoomer, partager. Chaque étape se valide en faisant le geste, ou par « Suivant ». « Passer » à tout moment, Échap aussi. On le rouvre par l’aide. Jamais pendant un vote, une manche privée ou une présentation, jamais pour un visiteur.
2. **Menu Aide.** Guide de démarrage, raccourcis, trouver une action, vérifier l’accessibilité, documentation. La documentation est une page de l’application : une rubrique par outil, écrite pour Canevif, avec recherche. Le même contenu remplace les cinq lignes de l’aide de l’accueil.
3. **Mini-carte.** Le contenu à l’échelle : rectangles à la couleur des objets, zones avec leur fond et leur contour, dessins et lignes en trait fin. 2 000 objets sans ralentir le déplacement.
4. **Raccourcis.** Panneau latéral, tableau utilisable à côté, sections repliées par fonction, recherche.
5. **Clavier.** Alt+→ et Alt+← annoncent l’objet atteint : type, couleur, texte, position ; pour une zone, son titre et ce qu’elle contient. Alt+↑ et Alt+↓ choisissent un type, affiché en bas de l’écran, et Alt+→ ne parcourt plus que lui ; Échap revient à tous. Un clic à la souris sur une barre rend le focus au tableau. La main se quitte par un second clic. La bulle du crayon annonce D. Aligner sur la grille marche grille masquée. Alt+Maj+glisser duplique une zone aussi par son intérieur.

## Où dans le code

- Guide : nouveau composant, ouvert depuis l’état vide de `src/App.tsx` (16 492). « Déjà vu » se garde dans le navigateur, par compte, comme les autres préférences.
- Aide : `helpActions` (`src/App.tsx`, 16 019), `src/home/HomeHelp.tsx`. Documentation chargée à la demande, hors du paquet principal.
- Mini-carte : `buildDensity` et `paint` (`src/Minimap.tsx`) réduisent tout à une grille de 40 × 28 d’une seule couleur. Dessiner les boîtes des objets dans une image tenue à jour par lots, puis la projeter comme aujourd’hui. Texte et images restent absents.
- Raccourcis : `ShortcutsDialog` (`src/App.tsx`, 18 867).
- Clavier : `moveToCanvasObject` et `announceCanvasObject` (`src/Canvas.tsx`, 4 506 et 4 542), `onNavigateToObject` et `onAnnounceObject` (`src/App.tsx`, 16 381 et 16 395), `canvasFocused` dans `shortcuts` (11 339), `pickTool('hand')` (16 069).

Navigateur seul : ni serveur, ni données.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| « Déjà vu » dans le navigateur | Préférence de compte | Pas de colonne nouvelle. Au pire, le guide revient une fois sur un autre appareil, et se passe d’un clic. |
| Documentation dans l’application | Site d’aide à part ; aucune | Rien à héberger, à jour avec la version, et le propriétaire peut la relire dans le dépôt. |
| Ni vidéo ni assistance par messagerie | Les ajouter | Une vidéo se tourne, une assistance se tient : au propriétaire de décider. |
| Rectangles de couleur dans la mini-carte | Miniature fidèle avec textes et images | À cette taille, un texte ne se lit pas ; la couleur et la place suffisent, et le coût reste faible. |
| Rendre le focus au tableau après un clic de souris | Élargir les raccourcis à toutes les barres | Le parcours au clavier dans les barres ne change pas. |

## Vérifier

- Guide : compte neuf, compte ancien, lecteur, visiteur, 390 px, clavier seul, lecteur d’écran, mouvement réduit ; fermeture au milieu puis rechargement. Il ne cache jamais le bouton qu’il montre.
- Mini-carte : 0, 1, 24 et 2 000 objets, tableau borné, objets très éloignés, fond sombre ; clic et glissement inchangés ; durée de dessin mesurée.
- Raccourcis : la liste annonce exactement ce qui marche, dans chaque rôle.
- Clavier : annonces lues dans le DOM pour chaque type d’objet, dans une zone, un groupe et un tableau. Un essai avec un vrai lecteur d’écran reste à faire par une personne.
- Écrans regardés. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
