# Lot 33 · Zones et grilles

**But.** Lever les refus et les surprises qui restent dans les zones. Lignes « 33 » du [relevé](../../../docs/project/ecarts-mural.md). Le point 2 passe avant les lots 29 et 38 ; pas en même temps que 38, 39 et 41.

**Zone de l’interface.** Zones libres et en grille. **Ce qui se voit le plus** : un post-it rangé dans une grille ne peut pas être supprimé.

**Référence publique.** [Modifier une zone](https://support.mural.co/s/article/Customize-an-area). [Zone libre ou en grille](https://support.mural.co/s/article/change-an-area-s-layout) : la grille s’étend et se resserre quand on ajoute ou retire un post-it ; on passe de l’une à l’autre à tout moment. [Supprimer](https://support.mural.co/s/article/delete-an-area) : la zone seule ou avec son contenu, au menu comme avec Suppr. [Ajouter à une zone](https://support.mural.co/s/article/add-objects-into-an-area).

1. **Supprimer ou couper un post-it d’une grille**, seul ou à plusieurs : la grille se resserre, une annulation le remet à sa place. **Supprimer une grille** propose le même choix qu’une zone libre, même dans une autre zone.
2. **Dupliquer une sélection qui contient un tableau**, seul, dans une zone ou avec d’autres objets, au clavier comme au menu.
3. **Dupliquer ou coller un post-it dans une grille** le range juste après l’original, ou à la fin.
4. **Entrée termine le titre** d’une zone. Une ligne vide en fin de titre, déjà enregistrée, ne s’affiche plus.
5. **Passer en grille une zone mêlée** : les post-it se rangent, les autres objets restent dans la zone, sous la grille, et un message le dit. Un texte ou une forme lâchés dans une grille y entrent de la même façon.
6. **La vue ne bouge pas** après la pose d’une grille ni après « Ajouter à › Zone », qui crée la zone autour de la sélection sans fenêtre.
7. **Zones neuves** : fond de la zone blanc plein, titre à l’intérieur, en haut, taille 36. Les zones existantes ne changent pas.
8. **Objets verrouillés** : une zone qu’on agrandit prend aussi ceux qu’elle recouvre ; ils la suivent quand elle bouge. **Canevas borné** : le cadre se centre sur le contenu, et dit combien d’objets resteraient dehors avant de fixer la taille ; un objet sorti reste sélectionnable.

**Dans le code.** Retrait : aucune commande ne retire un post-it d’une grille, refus `gridAreaManaged` (`server/store.mjs`, 3 577) ; ajouter `delete` à `server/grid-area-command.mjs`, annoncé par un drapeau de `snapshot`. Copie : `duplicateSelection` (`src/App.tsx`, 10 568) envoie toute sélection avec un tableau vers une voie réservée aux tableaux seuls, hors zone. Garder cette voie pour eux : elle conserve le type des colonnes et la mise en forme des cellules, que le copier-coller perd (`src/clipboard.ts`, 23). Pour les autres, copier-coller, en lui faisant porter ces deux données si les lots 19 ou 31 ne l’ont pas déjà fait. Ajout : `gridAreaPlan` crée déjà une note. Vue : `selectAndCenter` (`src/App.tsx`, 8 053 et 7 092). Titre : touches (`src/Canvas.tsx`, 8 223), `frameTitleBox` et `newFrameTitle` (`server/frame-appearance.mjs`). Zone mêlée : `src/area-layout.ts` (32), `server/grid-area-layout.mjs`. Bornes : `src/canvas-bounds.ts`.

**Décisions prises en autonomie.**
- Les objets qui ne sont pas des post-it restent sous la grille. Écarté : les sortir, ou refuser comme aujourd’hui. L’aide dit que tout peut changer de disposition, mais ne décrit que les post-it.
- Titre intérieur pour les zones neuves seulement. Écarté : le déplacer partout, il recouvrirait un contenu déjà placé.
- Une zone agrandie prend les objets verrouillés. Écarté : les laisser dehors, comme l’a livré le lot 01. [Note du 14/10/2025](https://www.mural.co/blog/product-release-notes-2025), plus récente.
- **Le serveur range la grille.** Supprimer ou rétablir un post-it de grille est une opération ordinaire ; le serveur resserre la grille dans la même transaction. Écarté : un `delete` dans le plan `grid-areas`, comparé à toute la grille, qui aurait refusé dès que deux personnes agissent ensemble. Retour en arrière : retirer le drapeau `gridNoteEdits` du message `snapshot`, l’ancienne consigne revient.
- Un post-it verrouillé ne se supprime pas, une grille verrouillée ne perd aucun post-it, mais un voisin verrouillé suit le rangement. Écarté : le laisser en place, ce qui ferait un trou.
- Un post-it que sa grille ne peut plus reprendre (disparue, verrouillée, pleine) revient sur le tableau, à côté d’elle, et la page le dit. Écarté : refuser, ce qui bloquait aussi toutes les annulations précédentes.
- Récupéré depuis le volet Historique, un post-it revient en fin de grille : sa place n’est connue que de la page qui l’a supprimé.
- Les déplacements ajoutés par le serveur n’apparaissent pas dans l’historique : ils en chasseraient les cent lignes utiles. L’auteur affiché reste celui du geste.
- Une commande déplace au plus 1 200 post-it, et ces écritures comptent dans le débit de la connexion. Au-delà, elle est refusée avec sa raison.
- Une grille qu’une copie, une archive ou une version ne sait pas décrire y devient une zone libre. Écarté : refuser toute la copie, comme avant.
- Sans connexion, supprimer ou rétablir un post-it de grille attend la reconnexion et le dit. Écarté : le garder dans les brouillons, qu’une page plus ancienne ne saurait pas relire.
- Le visiteur ne supprime toujours pas un post-it de grille (lot 11). Il reçoit désormais un refus clair ; avant, le serveur répondait par une erreur interne.
- Deux gestes au même moment sur une grille restent tous les deux, à l’envoi comme à l’annulation : le geste est reporté sur la grille à jour, après le même voisin. Écarté : garder le refus « La zone ou un post-it a changé », fréquent maintenant qu’un post-it peut disparaître à tout moment. Seuls deux déplacements de la même grille ou du même post-it se refusent encore. Retour en arrière : `src/grid-area-carry.ts`, appelé par `applyGridArea` dans `src/App.tsx`.
- L’auteur voit la grille rangée sans attendre le serveur. Si le serveur refuse un retour ou un retrait groupé, la page le reprend objet par objet ; un post-it mis en forme revient alors depuis l’historique, avec son style, mais cette annulation ne peut plus être rétablie.
- **Une copie décrit elle-même ses tableaux** : type des colonnes, calculs, lignes et cellules mises en forme partent avec elle, et le serveur les compare au texte du tableau. Écarté : les faire recopier par le serveur depuis l’original, impossible d’un tableau blanc à l’autre. Retour en arrière : retirer `tableLayouts` du message `snapshot`, la page redonne l’ancienne consigne.
- Des tableaux libres, seuls dans la sélection, gardent leur voie d’avant. Écarté : tout passer par la nouvelle, sans rien gagner pour eux.
- Une page ouverte avant la mise à jour refuse de coller une copie qui décrit un tableau (presse-papiers en version 4). Écarté : la laisser coller, elle perdrait le type des colonnes sans le dire.
- Annuler une copie est refusé si quelqu’un a changé depuis les colonnes, une cellule ou la vue enregistrée du tableau, ou l’a commenté. Écarté : effacer son travail. La copie reste, un message le dit, et les gestes d’avant s’annulent encore.
- Annuler longtemps après rend ses colonnes à un tableau dont le texte n’a pas changé, même quand ses cellules mises en forme sont parties. Écarté : refuser toute l’annulation.
- Un tableau blanc dont les colonnes dépassent 2 Mio s’ouvre sans elles : on y copie encore les tableaux seuls. Écarté : alourdir chaque ouverture. Un lot lourd compte dans le débit de la connexion même s’il est refusé.
- Un tableau aux cellules mises en forme se supprime désormais, par le lot réversible seulement : l’annulation rend tout. Avant, il ne se supprimait pas.
- Copier, dupliquer ou couper une zone libre emporte les grilles posées dedans, avec leurs post-it. Une grille suit la plus petite zone qui la contient ; entre une zone et sa copie superposées, chacune garde la sienne, placée au même endroit.
- **Supprimer une grille entière** passe par le même lot que les zones libres, et revient avec son ordre, ses couleurs et le style de son titre. Écarté : le plan `grid-areas`, dont l’annulation perdait ces couleurs. Retour en arrière : retirer le drapeau `gridAreaRemovals`, la grille se supprime comme avant, sans choix.
- « Zone seule » laisse les post-it à leur place : dans la zone où la grille était posée si elle peut les recevoir, sinon sur le tableau. L’annuler suit le tableau à jour : un objet que quelqu’un a déplacé, groupé ou supprimé depuis reste où il est, et la page dit combien. Écarté : tout refuser, ce qui bloquait aussi les annulations d’avant. Retour en arrière : `src/area-release.ts`.
- Une grille se dessine toujours par-dessus les zones libres. Écarté : l’ordre de création, qui cachait son titre dès qu’une zone revenait ou naissait autour d’elle.
- Un contenu mis en forme que le serveur ne garde plus, après trente minutes ou cent suppressions, revient sans le style de son texte, et la page le dit ; un tableau aux cellules mises en forme revient alors sous un autre identifiant. Écarté : ne rien rendre, comme avant.
- Recréer un objet supprimé lui rend le style que le serveur garde encore, s’il revient avec le même texte. Avant, le serveur répondait par une erreur interne et la page renvoyait la demande sans fin.
- Supprimer une zone ne compare pas son contenu à ce que l’auteur voyait, comme toute suppression : un texte fini par quelqu’un d’autre juste avant est perdu si l’auteur annule. La comparaison ne se fait qu’avec un contenu mis en forme.
- Au-delà de 600 objets, une suppression est refusée avec leur nombre. Avec une photo lourde, des copies partent l’une après l’autre, en une seule étape d’annulation.
- Avec un texte ou une cellule mis en forme, on supprime 100 objets à la fois au plus, comme le serveur sait les rendre ; la page le dit. Avant, elle annonçait 200 et le serveur refusait.
- **Une copie de post-it entre dans la grille de l’original.** Plusieurs copies forment un bloc après le dernier choisi, dans l’ordre de la grille ; dans une sélection mêlée, seules les copies de post-it rangés y entrent. Écarté : chaque copie après son original, qui sépare ce qu’on vient de copier.
- Coller range après le dernier post-it choisi, à la fin si la grille est choisie ou couvre le milieu de la vue, et sous le pointeur avec « Coller ici ». Une grille verrouillée laisse la copie sur le tableau ; une grille pleine le dit. Dupliquer à la fois une grille entière et un post-it d’une autre laisse la copie de ce post-it sur le tableau. Retour en arrière : retirer les deux appels de `src/grid-note-copies.ts`.
- `Maj+Entrée` termine aussi le titre d’une zone, parce qu’il ne montre qu’une ligne. Écarté : garder le retour à la ligne, qui cachait la suite. Un titre déjà enregistré n’est réécrit que si on le change. Retour en arrière : `fieldText` (`src/Canvas.tsx`).
- **« Ajouter à › Zone » crée la zone aussitôt**, son titre ouvert. Un seul objet suffit, et ce qu’elle recouvre en entier y entre aussi, comme quand on la dessine. Écarté : la fenêtre d’avant, avec titre et aperçu ; elle reste pour le plan de présentation et sur un serveur plus ancien. Retour en arrière : `surroundSelection` (`src/App.tsx`).
- **Une zone au titre intérieur se reconnaît à `shape: 'rectangle'`**, que les versions d’avant acceptent sans rien en faire : elles montrent le titre au-dessus. Écarté : un champ nouveau, que `856a63a` refuserait. Retour en arrière : retirer `shape` de `newFrameStyle` (`server/frame-appearance.mjs`).
- Le titre d’une grille occupe une bande au-dessus de ses post-it et fait partie d’elle : on la prend par là, on y lâche un post-it, les liaisons s’arrêtent à son bord. Écarté : descendre les post-it enregistrés, que l’image d’avant remettrait en place. Passer de libre à grille et revenir ne bouge pas le haut de la zone.
- Une zone créée autour d’objets garde 84 en haut pour son titre, et compte celui qu’une ancienne zone porte au-dessus d’elle. Une zone neuve entre dans celle où elle tient avec son titre ; sinon elle reste sur le tableau. « Ajouter à › Zone » réduit donc ses marges pour rester dans la zone de la sélection, tant que son titre ne couvre pas le contenu ; sinon les objets changent de zone et la page le dit. Près du coin, la zone ajoutée couvre le titre de l’autre. Écarté : déplacer le contenu.
- Un titre trop long finit par « … », au tableau, dans les exports et les vignettes, anciennes zones comprises. Écarté : plusieurs lignes, qui couvriraient le contenu ; la coupe muette d’avant, plus fréquente en taille 36. Un titre mis en forme par passages garde l’ancienne coupe.
- La couleur du titre suit le fond : claire sur un fond foncé.
- **Une zone se dessine après toute zone plus grande qui l’entoure**, partout où elle se dessine. Sans cela, le fond plein d’une zone neuve cachait une zone verrouillée ou une grille, qui ne lui sont pas rattachées. Écarté : revenir à un fond translucide. Conséquence : « Mettre au premier plan » ne fait plus passer une grande zone devant une petite qu’elle entoure. Retour en arrière : `server/frame-paint-order.mjs`.
- Un rideau du plan couvre aussi le titre d’une grille et ce qui est posé dessus, pour les participants, les vignettes et les pages publiques ; les commentaires le suivent. Un titre masqué ne part plus dans les données d’une page publique. Écarté : le laisser, invisible mais lisible dans la réponse.
- Gardent leur titre au-dessus, pour ne pas couvrir un contenu déjà placé : la copie liée d’une grille, les modèles, le tableau de démonstration, les maquettes, les pages venues de draw.io, PDF, PowerPoint et Visio. Les zones des regroupements par couleur, étiquette, auteur ou mots-clés sont neuves, avec un titre de 24 à 36 selon leur largeur.
- Dans le PowerPoint modifiable, le titre intérieur devient un texte de la diapositive.
- Là où la copie est restreinte, ou sur un serveur plus ancien, le tableau arrive avec son texte seul et un message le dit. Écarté : refuser toute la copie. Sans connexion, un tableau typé attend la reconnexion, comme un texte mis en forme.
- **Seuls les post-it se rangent en cases.** Les autres objets d’une grille forment un bloc libre dessous. La largeur de la grille ne change pas à cause d’eux, mais on ne peut plus la réduire en deçà. Retour en arrière : retirer `gridAreaOthers` de `server/live.mjs`.
- Un trait, une ligne ou un connecteur lâché sur les post-it les annote : il reste où il est, hors de la grille. Écarté : le descendre sous eux.
- Un objet créé, collé ou doublé n’entre dans une grille que s’il tombe déjà sous les post-it. Écarté : le déplacer dès sa création.
- Un groupe entre entier ou pas du tout. Un objet verrouillé suit sa grille, mais n’y entre pas et n’en sort pas. Le changement de type reste refusé dans une grille.
- **« Mettre au premier plan » explique la règle** au lieu d’être grisée : la commande passe quand même la zone devant ses autres voisines. Retour en arrière : `src/frame-order.ts`.
- **Un objet verrouillé ne change de zone que si celle-ci change de taille** dans le même geste, et ne bouge qu’avec elle. Une zone créée ou glissée autour de lui ne le prend pas : la fiche ne parle que d’agrandir. Une zone réduite le rend. Retour en arrière : retirer `areaLockedContent` de `server/live.mjs`.

**Vérifier.** Grille de 1, 2, 12 et 60 post-it : supprimer le premier, un du milieu, le dernier, cinq d’un coup ; annuler, rétablir, recharger ; post-it verrouillé, privé, commenté, voté. L’une supprime pendant que l’autre déplace. Dupliquer : tableau seul, avec post-it, zone avec tableau, zone dans une zone ; types de colonnes et cellules mises en forme gardés. Titre : Entrée, Maj+Entrée, Échap, clic dehors, exports. Page ancienne ouverte. 1440 et 390 px. Relecture par `enterprise-reviewer`.

**Résultat.** Livrés les 22 et 23 décembre 2026 : les points 1 à 7 et, au point 8, les objets verrouillés et le nombre d’objets hors du canevas. Reste le centrage du canevas borné.

| Point | Ce qu’on voit |
|---|---|
| Supprimer ou couper un post-it d’une grille | `Suppr`, `Retour arrière`, `Ctrl+X` et le menu marchent, pour un ou plusieurs post-it, seuls ou avec d’autres objets. La grille se resserre aussitôt. |
| Annuler, rétablir | Le post-it revient à sa place, avec son style, ses votes et ses commentaires comme un post-it libre. Si sa grille ne peut plus le reprendre, il revient à côté et un message le dit. |
| À plusieurs | L’une supprime pendant que l’autre déplace la grille ou un post-it : les deux gestes restent, et le post-it tenu ne quitte pas la souris. Une annulation devenue impossible ne bloque plus les précédentes. |
| Copier, archiver, restaurer une version | Une grille aux positions décimales passe désormais dans une copie ; avant, tout le tableau était refusé. |
| Dupliquer une sélection qui contient un tableau | `Ctrl+D`, le menu, copier et coller marchent pour un tableau avec d’autres objets, dans une zone ou dans une zone d’une autre zone, y compris d’un tableau blanc à l’autre. Le type des colonnes, les calculs et les cellules mises en forme restent. |
| Dupliquer, copier ou couper une zone qui contient une grille | La grille et ses post-it suivent ; avant, ils restaient sur place. |
| Supprimer ou couper un tableau aux cellules mises en forme, ou la zone qui le contient | Il part, et une annulation le rend tel quel. |
| Supprimer une zone en grille | Le même choix que pour une zone libre : « Zone seule » ou « Zone et son contenu », même posée dans une autre zone. Supprimer la zone autour emporte aussi la grille. Une annulation rend tout à sa place. |
| Dupliquer ou coller un post-it dans une grille | La copie se range juste après l’original, la grille s’étend, une annulation la resserre. |
| Finir le titre d’une zone | `Entrée` ou `Maj+Entrée` le termine, comme `Échap` ou un clic à côté. Un titre tient sur une ligne : une ligne vide déjà enregistrée ne paraît plus, un texte collé sur plusieurs lignes tient sur une seule. |
| Poser une grille, ou « Ajouter à › Zone » | La vue ne bouge pas. La zone se crée autour de la sélection, sans fenêtre, titre prêt à écrire ; elle accepte aussi un seul objet, un groupe, un tableau ou une autre zone. |
| Zone neuve | Fond blanc plein, titre à l’intérieur, en haut, taille 36, au tableau comme dans les vignettes et les exports. Un visiteur crée la même. Les zones d’avant ne changent pas. |
| Titre trop long | Il finit par « … ». |
| Glisser dans une grille au moment où quelqu’un la change | Un second geste fait pendant l’attente ne fait plus échouer le premier. |
| Passer en grille une zone mêlée | Les post-it se rangent, les autres objets passent dessous en gardant leurs écarts, et un message le dit. Une annulation rend chaque place. |
| Lâcher un texte ou une forme dans une grille | Il se pose sous les post-it, entre les bords, et la zone s’agrandit. Il s’y déplace et en sort librement ; il suit les post-it qui arrivent ou partent. Plus large que la grille, il reste sur le tableau et un message le dit. |
| Mettre une grande zone au premier plan | Si une petite zone ou une grille reste devant, un message le dit. De même à l’arrière-plan et d’un niveau à l’autre. |
| Agrandir une zone sur un objet verrouillé | Il y entre, et la suit quand elle bouge. Seul, il reste fixe. |
| Borner le canevas | La fenêtre dit combien d’objets sont hors des dimensions saisies. |

**Contrôles du point 2**, 23 décembre 2026 : suite produit complète, 2 280 essais réussis, aucun échec, 61 ignorés faute de réglage ; neuf fichiers de parcours sous Chromium, Firefox et WebKit, aucun échec ; relectures `enterprise-reviewer` et `enterprise-security-reviewer`. Les corrections faites après ces relectures seront relues avec la tranche suivante. Pas essayé : une session expirée pendant l’envoi d’un tableau, et la réserve commune de 2 048 tableaux mis en forme pleine.

**Contrôles des points 1, 3 et 4**, 23 décembre 2026 : dix-neuf fichiers de parcours sous Chromium, Firefox et WebKit, 98 essais sur chacun, aucun échec, puis suite produit complète après la fusion du lot 08, 2 424 essais réussis, aucun échec, 63 ignorés faute de réglage ; relectures `enterprise-reviewer` et `enterprise-security-reviewer`. Après la fusion du lot 08, treize fichiers rejoués sous Chromium et trois sous Firefox, aucun échec ; WebKit pas encore. Après celle du lot 11 : types et construction seulement. Pas essayé : dans un navigateur, une grille entière supprimée avec un post-it voté ou verrouillé, ou annulée plus de trente minutes après.

**Contrôles des points 6 et 7**, 23 décembre 2026 : dix-huit fichiers de parcours, 153 essais sous Chromium, 152 sous Firefox et sous WebKit, aucun échec ; écran à 1440 et 390 px, export SVG ; relectures `enterprise-reviewer` (rien de bloquant, quatre constats importants, corrigés) et `enterprise-security-reviewer`, qui couvrent aussi les corrections des points 1 à 4. Après ces corrections : 1 750 essais produit des fichiers concernés, aucun échec, et douze fichiers de parcours, 103 essais sous Chromium, 102 sous Firefox et sous WebKit, aucun échec. Ces dernières corrections n’ont pas été relues. Pas rejoué ici : les suites entières, laissées à la CI. Pas essayé : le retour à `856a63a` avec des zones neuves, lu dans le code seulement ; la charge.

**Constats mineurs de la relecture, laissés au relais.**
- Page ouverte avant le point 7 : « Disposition libre » sur une grille neuve lui fait perdre la hauteur de son titre, qui passe sous les post-it ; supprimer une ancienne grille puis annuler la rend avec l’aspect neuf. Même perte dans une copie qui ne sait pas décrire la grille.
- Contraste annoncé et recherche par couleur de texte jugent encore le titre intérieur sur le fond du tableau (`src/board-accessibility.ts`, `labelInkAppearance`).
- Copie liée réduite : le titre garde sa taille et peut couvrir le contenu. Ouvrir depuis la recherche une grille aussi haute que la vue coupe le haut de son titre. Un document Word importé dans une petite zone neuve couvre son titre.
- Canevas limité : près du bord haut, la place du titre se réduit jusqu’à zéro, et une grille créée depuis une sélection peut dépasser par son titre.
- Après un retour du serveur à une version d’avant, une page de visiteur restée ouverte ne crée plus de zone : ce serveur refuse `shape` à un visiteur.

**Limites laissées par la relecture de sécurité.** Une grille collée puis annulée ne garde pas ses identifiants : un éditeur peut en reprendre un par une requête fabriquée, et l’auteur ne peut alors plus rétablir son geste ; la mise en forme de ses post-it reste dans la base jusqu’à la suppression du tableau. Hors de ce lot : pendant une manche privée, une requête fabriquée peut recréer un post-it supprimé, visible de tous, avec le texte de son auteur (lot 14) ; un visiteur qui rétablit un post-it mis en forme recevrait une erreur interne, à vérifier (lot 11). Le serveur mesure les colonnes d’un tableau après les avoir lues, et compte un lot de zone mal formé après l’avoir analysé. Un ordre de grille annoncé avec des identifiants inventés reste tel quel dans le journal. Supprimer d’un coup une zone au contenu mis en forme demande le droit de copier, comme avant. **À valider par une personne** avant la mise en production : supprimer et rendre une zone entière, les deux limites de TM-058, et si un titre masqué est un secret ou une simple présentation : les membres du tableau le reçoivent encore.

@@CONTROLES@@

## Reprise

**À faire : centrer le canevas borné** (point 8). Le reste du lot est livré.
- Aujourd’hui, le cadre est toujours centré sur l’origine. Il doit se centrer sur le contenu, avant que la fenêtre compte les objets restés dehors (`objectsOutsideCanvas`, `src/canvas-bounds.ts`).
- `board_canvas_bounds` ne garde que la taille. Pour ne pas changer le schéma, le centre irait dans une ligne masquée de `board_objects`, comme les étiquettes du lot 13, annoncé par un second paramètre de connexion ; une page ancienne recevrait `bounds: null`.
- Côté serveur, une vingtaine de lectures de `boardCanvasBounds.read(…).bounds` (`server/store.mjs`, `server/visitor-board-edits.mjs`, `server/facilitator-lock-batches.mjs`, `server/sticky-unlock-all.mjs`) comparent une position à la moitié de la taille. Les faire d’abord passer par une seule fonction, sans changer leur résultat, puis y ajouter le centre.
- Côté page : `boardCanvasRectangle`, `isSelectionLockTarget`, `imageSizeWithinCanvas`, `isDirectObjectLockTarget`, et `src/CanvasBoundsSettings.tsx`.
- Un objet hors du cadre se choisit aujourd’hui par « Voir hors limites » ou la recherche. Vérifier s’il doit l’être sans cette option.

**À dire dans le guide de la préversion.** La version `856a63a` ne sait ni déplacer ni copier une grille qui tient autre chose que des post-it.
