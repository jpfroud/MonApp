# Lot 27 · Téléphone et tablette

**But.** Au téléphone, ajouter une note, une photo ou un dessin en un toucher, et suivre quelqu’un en voyant la même chose. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. À lancer après le lot 21, qui touche les mêmes boutons.

**Référence publique.** [Téléphone](https://support.mural.co/s/article/Using-Mural-on-a-mobile-device), 07/02/2025 : icônes post-it, appareil photo et crayon en bas de l’écran ; toucher « post-it » pose la note, zoome dessus et ouvre le clavier ; plusieurs photos à la fois ou prise de vue ; corbeille sur l’objet touché ; suivre montre la même chose que l’autre personne. [Tablette](https://support.mural.co/s/article/Using-Mural-on-a-tablet), 14/09/2026 : comme à l’ordinateur, avec un bouton photo en haut. [Notes de 2026](https://www.mural.co/blog/product-release-notes), 22/09 : appui long pour le menu, dessin au stylet, rotation au doigt.

**État vu**, 390 × 844, gestes au doigt simulés.

- Post-it : l’icône ouvre un panneau de couleurs, puis la saisie, sans zoom. Tableau à 15 %, la note fait 24 px et le texte 4 px.
- Dessiner est sous « … ». Dans le dessin, « Terminer le dessin » finit à 435 px sur un écran de 390, et la barre ne défile pas.
- Supprimer un post-it : barre de 769 px pour 374 visibles, sans indice ; deux balayages, « … », puis le dernier de douze choix.
- Photos : une seule à la fois. Juste après l’ajout, « … » manque tant qu’on n’a pas retouché la photo.
- Suivre : même centre et même zoom que l’autre personne, donc trois notes chez elle et une seule ici.
- Outils du bas de 38 px, commandes du haut de 40 px. Textes d’ordinateur : « Double-cliquez », « Ctrl+V ».
- Un appui long n’ouvre rien. « Copier » est au menu « … », mais rien ne permet de coller.
- Choisir plusieurs objets est impossible : glisser déplace la vue, même avec l’outil Sélection. Donc ni aligner, ni grouper. « Rétablir » n’est pas à l’écran.
- Une zone posée fait 560 px de large, plus que l’écran : ses coins sont hors de vue.
- La poignée de rotation ne réagit pas au doigt.

**Conforme, à ne pas casser** : déplacer à un doigt, pincer, double toucher pour créer, dessin au doigt, vote au doigt, réactions, suivi demandé.

## À livrer

1. **Post-it.** Toucher l’icône pose une note au centre de la vue, dernière couleur utilisée, zoome pour qu’elle occupe environ la moitié de la largeur, et ouvre le clavier. Terminer revient au zoom d’avant. Un appui long sur l’icône ouvre le panneau des formats et des couleurs. Le double toucher sur le tableau zoome de la même façon.
2. **Barre du bas.** Réactions, post-it, photo, crayon, « … » pour le reste. Cibles de 44 px, en haut comme en bas, de 320 à 430 px de large.
3. **Photo.** « Choisir des photos », plusieurs à la fois, ou « Prendre une photo ». Les photos se posent en rangée au centre de la vue, sélectionnées.
4. **Dessin.** Pointe, épaisseur, couleur et « Terminé » tiennent dans 320 px. Le dernier réglage est repris.
5. **Objet touché.** La barre garde en permanence, à droite, la corbeille et « … » ; le reste défile, avec un bord estompé. Vaut aussi juste après un ajout.
6. **Suivre** ajuste le zoom pour montrer tout le cadre de la personne suivie, même si les écrans n’ont pas la même forme. Vaut pour rassembler et pour la présentation.
7. **Appui long** de 500 ms : menu contextuel de l’objet ou du tableau, sans déplacer ni voter. Pendant un vote, il continue de retirer une voix.
8. **Choisir plusieurs**, dans le menu de l’appui long : chaque toucher ajoute ou retire un objet, un compteur et « Terminé » restent en bas. La barre habituelle d’une sélection suit. Le même menu, sur le tableau, propose « Coller » et « Rétablir ».
9. **Stylet et rotation.** Un stylet dessine pendant qu’un doigt déplace la vue ; la poignée de rotation accepte le doigt.
10. **Zone et tableau** posés à une taille qui tient dans la vue.
11. **Textes** propres au toucher partout où l’interface parle de souris ou de Ctrl.

## Où dans le code

- Post-it : `placeFromPanel` (`src/Canvas.tsx`, 4 771), puis la commande de caméra d’Alt+2, si `useCompactBoard`.
- Barre : `src/board-shell/BoardToolbar.tsx` (39), `src/board-shell/DrawBar.tsx` et `draw-bar.css` (règle à 560 px).
- Photo : `<input type="file">` de `src/App.tsx` (16 893), `multiple` et `capture` ; `onDropLocalImageBatch` pose déjà plusieurs images.
- Objet touché : `canvasTouchInput` (`src/App.tsx`, 15 687), `src/object-bar/ObjectBar.tsx` et `object-bar.css`.
- Suivre : `BoardView` (`src/model.ts`, 81) ne porte que x, y et zoom. Ajouter largeur et hauteur, facultatives, dans `publishView` (`src/App.tsx`, 4 902), `updateView` (`server/live.mjs`, 664) et `followView` (`src/Canvas.tsx`, 3 334). Rien n’est stocké. Un ancien serveur ignore ces champs : à vérifier, sinon drapeau dans `snapshot`.
- Appui long : la détection du vote (`src/Canvas.tsx`, 6 556) sert de modèle.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Toucher « post-it » pose tout de suite, appui long pour choisir | Garder le panneau d’abord | C’est le geste décrit par Mural. La couleur se change ensuite sur la note. |
| « Choisir plusieurs » par toucher | Un cadre tracé au doigt | L’aide de Mural n’en parle pas ; un doigt sert déjà à déplacer la vue. |
| Garder les autres outils sous « … » | Les retirer, comme chez Mural au téléphone | Mural s’en tient aux notes, photos et dessins. Canevif fait déjà plus : on ne retire rien. |
| Pas d’application à installer depuis un magasin | iOS et Android natifs | Comptes payants et développement à part ; voir le relevé. Le site s’installe déjà sur l’écran d’accueil. |
| Suivre cadre toute la vue de l’autre | Même zoom | C’est la seule façon de voir la même chose sur un écran plus étroit. |

## Vérifier

- Chaque point au doigt simulé à 320, 390 et 430 px, puis tablette 820 × 1180, portrait et paysage. Chromium et WebKit.
- Clavier virtuel ouvert : la note reste visible au-dessus. À essayer aussi sur un vrai téléphone par le propriétaire, avec l’appareil photo, l’appui long et le stylet : le simulateur ne le prouve pas.
- Cinq photos dont une trop lourde : message clair, les autres passent.
- Suivre entre 1440 × 900 et 390 × 844, dans les deux sens, puis serveur précédent.
- Appui long pendant un vote, une manche privée, un dessin, et avec un second doigt.
- Lecteur, commentateur, visiteur. Écrans regardés. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
