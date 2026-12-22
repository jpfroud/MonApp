# Lot 28 · Premiers pas, aide, mini-carte et clavier

**But.** Se repérer dès la première ouverture, et tout faire au clavier. Lignes « 28 » du [relevé](../../../docs/project/ecarts-mural.md). Points 1 à 4 : en parallèle de tous les lots. Point 5 : après les lots 20 et 29.

**Zone de l’interface.** Menu Aide, mini-carte, première ouverture d’un tableau. **Ce qui se voit le plus** : une personne neuve arrive sur un tableau vide, sans aucun guide.

**Référence publique.** [Guide de démarrage](https://support.mural.co/s/article/in-app-getting-started-guide) : nommer, ajouter, naviguer, inviter ; il se rouvre par une icône. [Menu Aide](https://support.mural.co/s/article/access-a-mural-s-help-menu). [Mini-carte](https://support.mural.co/s/article/introduction-to-the-canvas-and-navigation) : image réduite du contenu. [Raccourcis](https://support.mural.co/s/article/keyboard-shortcuts), en panneau. [Clavier et lecteur d’écran](https://support.mural.co/s/article/mural-screen-reader-and-keyboard-features-improve-canvas-accessibility).

1. **Guide de démarrage**, à la première ouverture d’un tableau qu’on peut modifier : cinq bulles ancrées aux vrais boutons (nommer, ajouter une note, une forme ou une image, se déplacer et zoomer, partager). Une étape se valide par le geste ou par « Suivant » ; « Passer » et Échap ferment. Jamais pendant un vote, une manche privée ou une présentation, jamais pour un visiteur.
2. **Menu Aide** : guide, raccourcis, trouver une action, vérifier l’accessibilité, documentation. La documentation est une page de l’application, une rubrique par outil, avec recherche ; elle remplace les cinq lignes de l’aide de l’accueil.
3. **Mini-carte** : le contenu à l’échelle, rectangles à la couleur des objets, zones avec leur contour, dessins et lignes en trait fin ; 2 000 objets sans ralentir.
4. **Raccourcis** : panneau latéral, tableau utilisable à côté, sections repliées, recherche.
5. **Clavier.** Alt+→ et Alt+← annoncent l’objet atteint : type, couleur, texte, position ; pour une zone, titre et contenu. Alt+↑ et Alt+↓ choisissent un type, affiché en bas, et Alt+→ ne parcourt plus que lui ; Échap revient à tous. Un clic de souris sur une barre rend le focus au tableau. La main se quitte par un second clic. La bulle du crayon annonce D. Aligner sur la grille marche grille masquée.

**Dans le code.** Navigateur seul : ni serveur, ni données. Guide : nouveau composant, ouvert depuis l’état vide de `src/App.tsx` (16 492) ; « déjà vu » gardé dans le navigateur, par compte. Aide : `helpActions` (16 019), `src/home/HomeHelp.tsx` ; documentation chargée à la demande. Mini-carte : `buildDensity` et `paint` (`src/Minimap.tsx`) réduisent tout à une grille de 40 × 28 d’une seule couleur. Raccourcis : `ShortcutsDialog` (`src/App.tsx`, 18 867). Clavier : `moveToCanvasObject` et `announceCanvasObject` (`src/Canvas.tsx`, 4 506 et 4 542), `canvasFocused` (`src/App.tsx`, 11 339).

**Décisions prises en autonomie.**
- « Déjà vu » dans le navigateur. Écarté : une préférence de compte, donc une colonne. Au pire, le guide revient une fois sur un autre appareil.
- Documentation dans l’application. Écarté : un site d’aide à part. Rien à héberger, toujours à jour avec la version.
- Rectangles de couleur dans la mini-carte. Écarté : une miniature fidèle. À cette taille un texte ne se lit pas.
- Ni vidéo ni assistance par messagerie : au propriétaire d’en décider.

**Vérifier.** Guide : compte neuf, ancien, lecteur, visiteur, 390 px, clavier seul, fermeture au milieu puis rechargement ; il ne cache jamais le bouton qu’il montre. Mini-carte : 0, 1, 24 et 2 000 objets, tableau borné, objets très éloignés, durée mesurée. Raccourcis : la liste annonce exactement ce qui marche, dans chaque rôle. Annonces lues dans la page pour chaque type d’objet ; un vrai lecteur d’écran reste à essayer par une personne. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
