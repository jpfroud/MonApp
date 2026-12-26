# Lot 27 · Téléphone et tablette

**But.** Au doigt, choisir, coller, dessiner et suivre quelqu’un sans buter. Lignes « 27 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). Après le lot 20, qui pose la note d’un toucher et refait la barre du bas ; pas en même temps que le lot 29.

**Zone de l’interface.** L’application à 390 px. **Ce qui se voit le plus** : on ne peut ni choisir plusieurs objets, ni coller, ni rétablir.

**Référence publique.** [Téléphone](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device) : prendre ou choisir des photos, corbeille sur l’objet touché, suivre montre la même chose que l’autre personne. [Tablette](https://support.mural.co/s/article/Using-Mural-on-a-tablet). [Notes de 2026](https://www.mural.co/blog/product-release-notes), 22/09 : appui long pour le menu, dessin au stylet, rotation au doigt. L’aide ne dit rien du choix multiple, du collage ni de « Rétablir ».

1. **Choisir plusieurs**, dans le menu de l’appui long : chaque toucher ajoute ou retire un objet ; un compteur et « Terminé » restent en bas, puis la barre habituelle d’une sélection. Sur le tableau, le même menu propose « Coller » et « Rétablir ».
2. **Appui long** de 500 ms : menu de l’objet ou du tableau, sans déplacer ni voter. Pendant un vote, il continue de retirer une voix.
3. **Objet touché** : corbeille et « … » toujours visibles à droite de sa barre ; le reste défile, bord estompé.
4. **Suivre** montre tout le cadre de la personne suivie, même si les écrans n’ont pas la même forme. Vaut pour rassembler et présenter.
5. **Prendre une photo** ou en choisir ; l’envoi de plusieurs vient du lot 25.
6. **Dessin** : pointe, épaisseur, couleur et « Terminé » tiennent dans 320 px. Un stylet dessine pendant qu’un doigt déplace la vue.
7. **Rotation au doigt.** Zone et tableau posés à une taille qui tient dans la vue. Textes propres au toucher partout où l’interface parle de souris ou de Ctrl.

**À ne pas casser**, conforme aujourd’hui : déplacer à un doigt, pincer, double toucher pour créer, dessiner et voter au doigt, recadrer, écrire dans une forme.

**Dans le code.** Barre d’objet : `canvasTouchInput` (`src/App.tsx`, 15 687), `src/object-bar/ObjectBar.tsx`. Photo : champ de `src/App.tsx` (16 893), attribut `capture`. Dessin : `src/board-shell/DrawBar.tsx`, `draw-bar.css` (règle à 560 px). Suivre : `BoardView` (`src/model.ts`, 81) ne porte que x, y et zoom ; ajouter largeur et hauteur, facultatives, dans `publishView` (`src/App.tsx`, 4 902), `updateView` (`server/live.mjs`, 664) et `followView` (`src/Canvas.tsx`, 3 334) ; rien n’est stocké. Appui long : modèle du vote (`src/Canvas.tsx`, 6 556). Version longue : `git show c27b175b:specs/018-experience-mural/lots/27-telephone.md`.

**Décisions prises en autonomie.**
- « Choisir plusieurs » par toucher. Écarté : un cadre tracé au doigt, qui sert déjà à déplacer la vue.
- Garder les autres outils sous « … ». Écarté : s’en tenir aux notes, photos et dessins, comme Mural au téléphone. Canevif fait déjà plus.
- Pas d’application de magasin. Écarté : iOS et Android natifs, comptes payants. Le site s’installe déjà sur l’écran d’accueil.
- « Choisir plusieurs » est aussi dans le menu du tableau, pour commencer sans objet. Dans ce mode, glisser un objet déplace tout le choix ; toucher le vide n’efface rien.
- Le stylet compte comme un doigt pour l’appui long et le choix. L’outil Main n’a pas d’appui long.
- « … » et l’appui long ouvrent le même menu. La corbeille et « … » ne se fixent à droite qu’au toucher.
- Suivre : la page envoie la largeur et la hauteur avec la vue, sans rien stocker. Un visiteur ne les envoie qu’à un serveur qui les annonce (`viewSize`) ; sans elles, on suit le centre et le zoom, comme avant.
- « Photo », sur petit écran, ouvre « Prendre une photo » et « Choisir des photos ». Écarté : laisser le téléphone proposer, car l’attribut `capture` supprime le choix.
- « Terminer » en court sous 560 px, sur deux rangées. Écarté : une rangée qui défile, où la fin du dessin se perd.
- Le doigt déplace la vue dès le premier trait au stylet, et trace de nouveau après « Terminer ». Une paume déjà posée laisse la place au stylet.
- Rotation : au doigt, seule la poignée tourne l’objet, sur 44 px. Les coins, réservés à la souris, se confondraient avec le redimensionnement.
- La zone en grille garde sa taille : sa largeur règle ses colonnes.

**Vérifier.** 320, 390 et 430 px, puis tablette 820 × 1180, portrait et paysage, Chromium et WebKit. Clavier virtuel ouvert : la note reste visible. Suivre entre 1440 × 900 et 390 × 844, dans les deux sens, puis avec le serveur précédent. Appui long pendant un vote, une manche privée, un dessin, avec un second doigt. Lecteur, commentateur, visiteur. Un vrai téléphone et un stylet restent à essayer par le propriétaire. Relecture par `enterprise-reviewer`.

**Résultat.** Les sept points sont livrés, membres et visiteurs. Code : `src/board-shell/use-tap-selection.ts`, `MultiSelectBar.tsx`, `PhotoMenu.tsx`, `src/view-fit.ts`, `server/followed-view.mjs` ; gestes dans `src/Canvas.tsx` (`startMenuHold`, `stylusInk`, `touchesRotationGrip`). Une manche privée ne propose plus « Ajouter un titre » dans son menu.

Contrôles du 23 décembre, après fusion des lots 24, 25, 28, 30 et 33 : types, suite produit (2 712 réussis, 63 ignorés), 14 fichiers de parcours sous Chromium (165 réussis), les trois plus touchés sous WebKit et Firefox (32 réussis et 2 ignorés chacun : deux doigts et presse-papiers n’existent que sous Chromium), et, avant les quatre derniers de ces lots, trois avec 250 ms de retard (34 réussis). Relecture par `enterprise-security-reviewer`, car le lot touche les visiteurs : rien de bloquant ; deux points importants et deux mineurs corrigés.

Clavier de l’écran : une note neuve se place dans la moitié haute (lot 20). Pour une note déjà posée plus bas, c’est le navigateur qui la ramène à l’écran ; rien n’a été ajouté.

**Pas essayé ici** : un vrai téléphone, Safari sur iPhone, un vrai stylet et la paume, l’appareil photo, le clavier de l’écran. Le serveur précédent a été relu, et simulé à la réception ; son programme n’a pas été lancé. Il ignore la largeur et la hauteur reçues.

**Écart qui reste.** Si la personne suivie ouvre un appel, son tableau rétrécit sans que la page l’annonce : son nouveau cadre part à son prochain mouvement de vue.
