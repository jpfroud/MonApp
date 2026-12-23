# Lot 16 · Collage de texte et taille automatique

**But.** Coller plusieurs lignes comme dans Mural. Tâche T31. En premier après le lot 04.

**Demande.** Le propriétaire, 22 décembre 2026, avec deux captures de Mural : « dans mural si je colle ce texte, ça va me créer automatiquement plusieurs post-its y aura cette fonctionnalité aussi ? »

**Ce que montrent ses captures.**

- Coller trois lignes ouvre une fenêtre centrée sur fond assombri, « Paste options », « Choose how to format your content ». Cinq cartes illustrées côte à côte, chacune avec son bouton : tableau dynamique (avec l’interrupteur « première ligne comme en-têtes »), tableau, post-it, paragraphes, un seul paragraphe. Une croix ferme.
- « Coller en post-it » crée une note carrée jaune par ligne, deux puis une, espacées régulièrement, toutes sélectionnées, barre d’objet ouverte sur « Auto ».
- Les trois notes ont **la même taille de texte**, même « Et de 3 », très court. La hauteur d’une ligne vaut environ un cinquième du côté de la note.
- Un petit bouton flottant apparaît au coin bas droit de la sélection après le collage. Troisième capture du propriétaire : un clic ouvre « Single paragraph », « Multiple sticky notes », « Multiple paragraphs ». Il sert donc à changer de forme après coup, sans recoller. Non visible sur la capture : quand il disparaît, et ce que devient une note modifiée entre-temps.
- Poignées aux quatre coins de la sélection entière, pas sur chaque note ; cadre pointillé collé aux notes. Entre les notes, de fins traits bleus marquent les intervalles, horizontal et vertical.

**État vu par la session parente**, même texte, 1440 px. Un menu de texte s’ouvre près du pointeur : « Coller en grille », « Un post-it par ligne », « Paragraphes séparés », « Un bloc de texte », plus « Un post-it par cellule » pour des cellules (`src/external-board-paste.ts`, `src/App.tsx`, vers « Coller en grille »). « Un post-it par ligne » donne la même disposition, avec les notes sélectionnées. Mais chaque note agrandit son texte jusqu’à la remplir : trois tailles différentes, « Et de 3 » étant environ deux fois plus gros que chez Mural.

## À livrer

1. **Fenêtre de collage** illustrée, avec des dessins originaux : post-it, tableau, paragraphes, un seul bloc, et un post-it par cellule quand le texte a des colonnes. Interrupteur « première ligne comme en-têtes » pour le tableau, si le modèle le permet sans changement de schéma ; sinon l’inscrire comme écart. Clavier, Échap, retour du focus, 390 px. Une seule annulation retire tout.
2. **Bouton « Changer le collage »** au coin de la sélection, juste après le collage : un paragraphe, plusieurs post-it, plusieurs paragraphes. Il remplace les objets collés à la même place et les sélectionne ; une annulation rend la forme précédente. Il reste après un simple réglage d’espacement, comme dans la vidéo. Il disparaît dès que le texte ou le style d’un objet collé change, par soi ou par un autre, ou que la sélection change, pour ne rien écraser. Accessible au clavier et au doigt. Sans le texte d’origine envoyé ailleurs que dans les objets.
3. **Sélection multiple** : poignées aux coins de l’ensemble seulement. Aujourd’hui, Canevif en met quatre par note.
   **Régler l’espacement à la souris** (vidéo du propriétaire, 22 décembre 2026, regardée image par image) :
   - un trait bleu au milieu de chaque intervalle, entre deux colonnes et entre deux rangées ; au survol, le pointeur devient une double flèche ;
   - pendant le glissement, tout l’intervalle se remplit de bleu clair sur la hauteur ou la largeur de la sélection, une pastille près du pointeur donne la valeur (24, 48, 96, 120 et 144 relevés, donc par pas de 24) ; le trait et les poignées suivent ;
   - la première colonne ou rangée reste en place, les suivantes s’écartent ou se rapprochent ; tailles et textes ne changent pas ; les deux directions se règlent séparément.
   À livrer aussi : toutes les colonnes ou rangées prennent le même écart, un seul geste à annuler, Échap rend l’état de départ, au doigt et au clavier. À décider et à écrire, la vidéo ne le montre pas : sélection non alignée en grille (ne pas afficher les traits), écart minimal, objets verrouillés ou de tailles différentes, sélection de plus de deux colonnes.
4. **Taille automatique plafonnée** : un texte court n’enfle plus au-delà d’un rapport constant avec le côté de la note ; un texte long rétrécit comme aujourd’hui. Vaut pour toutes les notes, pas seulement collées. Une taille choisie à la main ne change pas. Dire dans la fiche l’effet sur les tableaux existants. Même rendu au canevas, en saisie, dans les miniatures, chez les visiteurs et dans les exports.
5. Garder le comportement des cellules Excel, du mode privé et des limites de taille.
6. Ajouté par le relevé des écarts, le même jour :
   - tirer une sélection de plusieurs objets, ou un groupe, par le vide entre eux la déplace, et passe avant la zone placée dessous. Notes de Mural du 7 octobre 2025, « Clicking and dragging in empty space inside a selection area now starts a drag instead of selecting the area », et du 16 décembre 2025, « You can now drag groups from empty space within the group » ([source](https://www.mural.co/blog/product-release-notes-2025)) ;
   - les poignées de l’ensemble valent pour une sélection mêlée ;
   - la forme « tableau » reste visible, éteinte, avec sa raison, quand le texte dépasse ses limites.

**Vérifier.** Le texte exact de la capture, puis 1, 10 et 50 lignes, des lignes vides, des colonnes. Écrans à 1440 et 390 px, comparés à la description ci-dessus. Relecture par `enterprise-reviewer`.

## Résultat

Livré le 22 décembre 2026. Tout est en place ; rien n’est écrit dans les tableaux existants.

| Point | Ce qu’on voit |
|---|---|
| Fenêtre de collage | Coller plusieurs lignes ou des cellules ouvre « Options de collage », centrée sur fond assombri, avec un court extrait du texte. Une carte illustrée par forme : tableau (interrupteur « Première ligne comme en-têtes »), post-it, paragraphes, un paragraphe ; avec des colonnes, un post-it par cellule ou par ligne. La croix et Échap ne créent rien et rendent le focus au tableau. À 390 px, les cartes s’empilent. Une annulation retire tout. |
| « Changer le collage » | Petit bouton sous le coin bas droit de la sélection, dès le collage. Son menu liste les formes possibles et coche celle en place. La nouvelle forme prend la même place et reste sélectionnée ; une annulation rend les mêmes objets, pas des copies. |
| Poignées de l’ensemble | Quatre poignées aux coins de la sélection, cadre en pointillé collé aux objets, un filet sur chacun. Tirer un coin agrandit objets et intervalles dans la même proportion, le coin opposé restant en place. Vaut pour post-it, formes, textes, images, cartes, grilles, dessins, lignes et groupes. La lettre d’un texte suit, une forme penchée garde son angle. Ce qui dépasse alors de sa zone la quitte. |
| Espacement à la souris | Un trait bleu au milieu de chaque intervalle. Au survol, double flèche ; en tirant, intervalle rempli de bleu clair et valeur près du pointeur, par pas de 24. Toutes les colonnes, ou toutes les rangées, prennent le même écart. Échap rend l’état de départ, une annulation défait tout. Au doigt et au clavier aussi. |
| Déplacer par le vide | Tout l’intérieur du cadre d’une sélection la déplace, même entre ses objets et par-dessus une zone. Repères, accrochage, Alt pour copier et Maj pour rester droit valent comme sur un objet. Un clic simple désélectionne, Maj et glisser ajoute à la sélection. Au doigt aussi. |
| Taille automatique | Une ligne ne dépasse plus un cinquième du plus petit côté de la note : les trois textes de la capture ont la même taille. Un texte long rétrécit comme avant. |

**Effet sur les tableaux existants.** Seul l’affichage des notes en taille « Auto » change : les textes courts rétrécissent. Sur une note de 160 px de côté, « Et de 3 » passe de 53 à 26 px et « Oui » de 73 à 26 ; un texte long y reste à 8. Aucun texte ne grandit. Une taille choisie à la main et un texte déjà réduit pour tenir ne changent pas. Les exports, les miniatures et la vue des visiteurs suivent la même règle. Canevif ne dessine pas un texte de note sous 4 px à l’écran : vue de très loin, une note au texte court paraît donc vide plus tôt qu’avant, sous 25 % de zoom pour un côté de 100 px et sous 15 % pour 160 px.

**Clavier.** Après la barre d’objet, Tab atteint les curseurs « Écart entre les colonnes » et « Écart entre les rangées » : flèches pour un pas de 24, Page précédente et suivante pour cinq, Début pour zéro, Échap pour revenir au tableau. Suppr y supprime la sélection, comme ailleurs. Ctrl+Alt+Maj et plus ou moins agrandit ou réduit la sélection, autour de son milieu.

### Défauts trouvés en route et corrigés

- Coller, supprimer, puis annuler deux fois restait bloqué.
- Rétablir une création faisait échouer les étapes suivantes : elles visent maintenant les copies rétablies.
- Déplacer plusieurs objets libres, à la souris ou aux flèches, demandait une annulation par objet. Une seule suffit. Aux flèches et aux curseurs, chaque objet garde sa propre opération : les appuis s’ajoutent sans attendre le serveur, survivent à une coupure, et un objet supprimé par quelqu’un d’autre ne retient pas les autres.
- Quand quelqu’un d’autre changeait la sélection pendant un redimensionnement, le geste continuait à l’écran et n’était abandonné qu’au relâchement, sans explication. Il s’arrête tout de suite et le dit.
- Entre deux formes, Firefox retirait le focus du bouton « Changer le collage » (9 fois sur 12). Il y reste maintenant.
- Après un déplacement, la poignée de rotation, la copie avec Alt et « Ajouter à » ne répondaient plus, sans un mot, jusqu’à la modification suivante. Le défaut date du 15 décembre et touche aussi la préversion `f71e6d64`. L’écran et le serveur gardaient deux objets identiques, que ces commandes croyaient différents ; il n’en reste qu’un (`publishProjection`, dans `src/App.tsx`). « Vider le contenu » et « Seuls les animateurs peuvent déverrouiller » échouaient aussi, comme après un changement sans effet (la même couleur choisie deux fois) : l’écran gardait le numéro de révision d’avant (`publishScene`).
- Des objets choisis un par un avec Maj, dans un autre ordre que celui de leur création, refusaient de bouger : « La sélection a changé pendant le déplacement ». Le défaut date du 22 décembre, 10 h 52 UTC (`7bbfe2f6`), et touche aussi la préversion `f71e6d64`. Le geste comparait les objets rang par rang ; il compare maintenant chaque objet à lui-même (`dropFrameSelection`, dans `src/Canvas.tsx`).
- Un clic sur un tableau choisi avec un objet verrouillé préparait une cellule, qui s’ouvrait plus tard toute seule ; Maj et clic sur un tableau seul choisi ouvrait une cellule au lieu de le retirer de la sélection. Une cellule ne s’ouvre plus que dans un tableau que le clic laisse seul choisi.

Les relectures indépendantes ont fait corriger, avant livraison :

- annuler restait bloqué après avoir coloré une note collée, défait ce réglage, puis annulé le changement de forme ;
- un commentaire d’invité, une copie liée dans un autre tableau, une étape de présentation ou une colonne typée ne protégeaient pas le collage ;
- le trait d’espacement prenait le clic d’un objet posé entre deux objets choisis, et celui d’une réaction peinte dans l’intervalle ;
- agrandir plusieurs notes hors de leur zone ne les en détachait pas ;
- le bouton « Changer le collage » restait à son ancienne place pendant un déplacement de la vue ;
- posées sur un grand rectangle ou un objet verrouillé, les notes montraient des traits d’espacement qu’on ne pouvait pas saisir ;
- agrandir une sélection mêlée effaçait les couleurs et les fusions de cellules d’un tableau, et ne s’enregistrait jamais pour un texte penché sorti de sa zone ;
- tirer une flèche ou un dessin qui traverse la sélection déplaçait la sélection ;
- tirer depuis un objet choisi qui ne peut pas bouger (verrouillé, ou retenu par un objet verrouillé de son groupe), ou depuis le bord d’une zone qui traverse le cadre, ne déplaçait pas la sélection ;
- Alt déplaçait les originaux quand la copie était impossible ; plus rien ne bouge, et un message dit s’il suffit d’attendre.

### Écarts et limites

- Mural propose deux cartes de tableau, dynamique et simple. Canevif n’a qu’un type de tableau, donc une carte.
- Pas de poignées d’ensemble dès que la sélection contient une zone, un objet verrouillé, une note d’une zone en grille ou une copie liée, ni au-delà de 200 objets.
- Un dessin ou une ligne choisi seul n’a toujours pas de poignées de taille ; dans une sélection, il suit l’ensemble.
- Si quelqu’un d’autre change la taille d’un objet pendant qu’on agrandit l’ensemble, la dernière taille donnée l’emporte, sans message. Le serveur ne refuse le geste que pour des post-it libres qui restent dans leur zone.
- Une sélection mêlée s’enregistre objet par objet : jusqu’à 28 d’un coup, environ trois secondes pour 200. Les autres voient alors le dessin changer par morceaux.
- Alt et glisser depuis le vide copie ce qu’Alt copie déjà sur un objet : post-it, textes, rectangles et ellipses, hors groupe. Copier le reste est au lot 29. Au stylet, et pour un visiteur, Alt déplace la sélection au lieu de la copier, comme en tirant un objet.
- Un geste d’un seul bloc (glisser à la souris, changer de zone, agrandir plusieurs post-it libres) sur les mêmes objets attend la réponse du serveur au précédent.
- Les visiteurs n’ont ni poignées d’ensemble ni traits d’espacement : leur droit porte sur une note à la fois.
- Une adresse collée reste du texte : la carte de lien est au lot 23, la mise en forme venue de Word au lot 25. `prepareExternalBoardPaste`, dans `src/external-board-paste.ts`, décide seule de ce que devient un collage.
- « Changer le collage » ne propose pas le tableau, comme sur la capture ; pour y revenir, annuler.
- Le menu demande la commande serveur `op-batch-paste-change`. Avec un serveur antérieur, le bouton n’apparaît pas.

### Contrôles

Joués dans la nuit du 22 au 23 décembre 2026 sur la version poussée `8fa5f9f3`, fusionnée avec les autres lots.

| Contrôle | Résultat |
|---|---|
| Suite produit entière | 2 315 essais : 2 254 réussis, aucun échec, 61 ignorés, dont aucun de ce lot |
| Suite Chromium entière, 390 fichiers | 1 547 réussis, aucun échec, 4 ignorés, dont aucun de ce lot |
| Collage, sélection, déplacement, tableaux et visiteurs, 13 fichiers | WebKit : 139 réussis, 2 ignorés. Firefox : 138 réussis, 2 ignorés, 1 échec. L’essai en échec lisait le message envoyé avant que Firefox ne l’annonce ; corrigé, son fichier passe quatre fois de suite |
| Écrans regardés à 1440 et 390 px | 1, 10, 24 et 50 lignes, lignes vides, colonnes, sélection mêlée ; les cartes, le bouton, les poignées et les traits comparés à la description |
| Coût d’un geste, avant la dernière fusion | 200 objets mêlés parmi 1 800 : 12,5 ms par mouvement pour déplacer et 20,5 pour agrandir, contre 11,8 pour un zoom à la molette |
| Relecture par `enterprise-reviewer` | Cinq relectures et deux contre-lectures ; la dernière ne voit plus de défaut bloquant ni important. Chaque défaut de comportement est corrigé avec un essai, ses deux derniers conseils aussi, sans nouvelle relecture |

Trois essais de mise en page attendaient l’ancienne taille automatique : leurs textes sont allongés et leurs valeurs suivent la règle. Un essai du collage est ignoré sous Firefox et WebKit : il passe par le vrai presse-papiers du système, que seul Chromium ouvre aux tests.

## Décisions prises en autonomie

La vidéo et les captures ne montrent pas ces points, et la documentation publique de Mural n’en dit rien ; à valider par le propriétaire à la recette.

| Sujet | Choix | Autres options | Raison, retour en arrière |
|---|---|---|---|
| Une seule ligne, une seule cellule | Une ligne crée un bloc de texte et une cellule Excel un post-it, sans fenêtre | Toujours ouvrir la fenêtre | Comportement déjà en place, conforme aux notes de version de Mural (18 mai 2026). `prepareExternalBoardPaste` dans `src/external-board-paste.ts` |
| Interrupteur d’en-têtes | Actif par défaut. Éteint, le tableau reçoit « Colonne 1 », « Colonne 2 »… et toutes les lignes restent | Éteint par défaut | Le modèle exige des en-têtes ; un collage d’Excel commence presque toujours par eux |
| Contenu de la fenêtre | Cartes dans l’ordre des captures, extrait du texte au-dessus. « Un post-it par cellule » seulement à partir de deux colonnes. Un saut de ligne final ne compte pas. Un second Ctrl+V est ignoré tant qu’elle est ouverte | Fenêtre sans extrait, comme dans Mural | L’extrait confirme ce qui va être collé |
| Forme au-delà d’une limite | La carte reste visible, désactivée, avec sa raison | La masquer | On comprend pourquoi 50 lignes ne tiennent pas dans un tableau |
| Sélections qui ont des traits | Objets alignés en colonnes et en rangées par le bord ou le milieu, à une unité près, sans recouvrement ; une case peut être vide. Deux objets en diagonale ne sont pas une grille | Traits pour toute sélection | Sans alignement, « toutes les colonnes prennent le même écart » n’a pas de sens. `spacingGrid` dans `src/selection-spacing.ts` |
| Écart minimal et maximal | 0, les objets se touchent sans se recouvrir ; pas de maximum, le trait suit le pointeur | Écart négatif ; minimum de 24 ; plafond | Zéro permet un mur de notes ; un recouvrement cacherait du texte |
| Sous le pointeur, dans une sélection | Un objet non choisi, un trait, une réaction ou un lien garde son clic. Un objet verrouillé, un objet qui porte toute la sélection ou une zone qui en dépasse n’est qu’un fond : le trait d’espacement et le vide passent devant, un clic simple le choisit. Au clavier, une touche maintenue ne compte qu’une fois | La sélection passe devant tout | On doit pouvoir saisir ce que l’on voit ; une touche maintenue remplirait l’historique. `selectionBackdrop` dans `src/Canvas.tsx` |
| Plus de deux colonnes, écarts inégaux | Le trait tiré suit le pointeur et tous les intervalles de la direction prennent sa valeur | Ne changer que l’intervalle tiré | La fiche demande le même écart partout |
| Tailles différentes | Admises. Une colonne a la largeur de son objet le plus large, et chacun y garde sa place | Refuser | Une note agrandie ne doit pas retirer le réglage |
| Objets sans espacement | Verrouillé, groupé, zone, membre d’une zone en grille, ligne, carte mentale, forme tournée : aucun trait dès qu’un seul est sélectionné | Ignorer ces objets et espacer les autres | Un geste partiel surprendrait ; un objet verrouillé ne bouge jamais |
| Objets minuscules | Pas de trait sous 28 px à l’écran | Toujours montrer | À cette échelle, la prise couvrirait la note que l’on veut saisir |
| Changement de zone | Une note écartée ou agrandie hors de sa zone la quitte, et entre dans celle qui l’entoure, comme quand on la glisse | Garder le rattachement | Même règle partout. `placedBoardMembers` dans `src/board-areas.ts` |
| Échelle de l’ensemble | Notes et intervalles changent dans la même proportion, coin opposé fixe, une note entre 16 et 1 000 000 unités. Une taille de texte choisie ne change pas | Ancien geste : même ajout à chaque note, intervalles fixes ; étirer sans garder les proportions | Mural : « they stay in proportion ». `scaledSelection` dans `src/selection-scale.ts` |
| Sélection mêlée | Tout ce qui a une taille s’agrandit ensemble, dessins et lignes compris. Une liaison attachée aux deux bouts suit ses objets. Chaque objet garde sa propre opération | Un seul bloc, refusé en entier au premier conflit ; poignées pour les post-it seulement | Marche hors connexion, et un objet supprimé par quelqu’un d’autre ne retient pas les autres. `scalableSelection` et `scaleSeparately` dans `src/Canvas.tsx` |
| Lettres et épaisseurs | La lettre d’un texte suit, entre 8 et 128, et l’ensemble s’arrête avec elle. Dans une forme, une carte ou une grille, elle garde sa taille ; un trait garde son épaisseur | Tout mettre à l’échelle | Même résultat qu’en agrandissant l’objet seul. `scaleRange` dans `src/selection-scale.ts` |
| Texte penché qui sort de sa zone | Le serveur accepte en une fois la zone, la place, la taille et la lettre d’un objet tourné, et rien d’autre. Règle d’écriture du serveur, à relire par une personne | Deux opérations à la suite ; refuser le geste | Sans elle, le geste ne s’enregistrait jamais et repartait sans fin. `movesBetweenAreas` dans `server/store.mjs` : retirer `fontSize` rend l’ancienne règle |
| Bords des notes | Dans une sélection multiple, on ne redimensionne plus depuis le bord d’une note | Garder les huit prises par note | La capture ne montre que quatre poignées, aux coins de l’ensemble |
| Taille automatique | Une ligne vaut au plus un cinquième du plus petit côté, sans dépasser l’ancienne limite de 96 px | Rapport au grand côté ; limite selon la surface | Rapport mesuré sur la capture. Une constante, `largestLine` dans `src/sticky-text-layout.ts` |
| Place de la nouvelle forme | Coin haut gauche conservé, vue immobile, objets sélectionnés ; les paragraphes prennent leur vraie hauteur | Recentrer dans l’écran | « À la même place », dit la fiche |
| Durée de vie de « Changer le collage » | Reste après un déplacement ou un espacement. Disparaît pour de bon si un objet collé change de taille, de texte, de style, de verrou ou de groupe, ou si la sélection change | Une durée fixe ; le garder tant que rien n’est écrit | Ne rien écraser. `pasteUntouched` dans `src/paste-change.ts` |
| Refus du serveur | Changement refusé si un objet collé porte un lien, une copie liée, un commentaire (membre ou invité), une réaction, un vote en cours, une étape de présentation, une colonne typée ou une cellule mise en forme, et pendant le mode privé | Reporter ces éléments sur les nouveaux objets | Rien ne se perd en silence. `checkPasteChange` dans `server/store.mjs` |
| Annuler après une retouche | Si le collage a été modifié depuis, l’étape est refusée avec un message. Elle quitte l’historique, avec celles qui portaient sur la forme perdue | Forcer le retour | Le travail d’une autre personne reste en place, et les étapes d’avant restent annulables. `src/paste-history.ts` |
