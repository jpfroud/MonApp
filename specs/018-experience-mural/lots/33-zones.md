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
- Là où la copie est restreinte, ou sur un serveur plus ancien, le tableau arrive avec son texte seul et un message le dit. Écarté : refuser toute la copie. Sans connexion, un tableau typé attend la reconnexion, comme un texte mis en forme.

**Vérifier.** Grille de 1, 2, 12 et 60 post-it : supprimer le premier, un du milieu, le dernier, cinq d’un coup ; annuler, rétablir, recharger ; post-it verrouillé, privé, commenté, voté. L’une supprime pendant que l’autre déplace. Dupliquer : tableau seul, avec post-it, zone avec tableau, zone dans une zone ; types de colonnes et cellules mises en forme gardés. Titre : Entrée, Maj+Entrée, Échap, clic dehors, exports. Page ancienne ouverte. 1440 et 390 px. Relecture par `enterprise-reviewer`.

**Résultat.** En cours. Livrés les 22 et 23 décembre 2026 : les points 1 à 4.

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
| Glisser dans une grille au moment où quelqu’un la change | Un second geste fait pendant l’attente ne fait plus échouer le premier. |

**Contrôles du point 2**, 23 décembre 2026 : suite produit complète, 2 280 essais réussis, aucun échec, 61 ignorés faute de réglage ; neuf fichiers de parcours sous Chromium, Firefox et WebKit, aucun échec ; relectures `enterprise-reviewer` et `enterprise-security-reviewer`. Les corrections faites après ces relectures seront relues avec la tranche suivante. Pas essayé : une session expirée pendant l’envoi d’un tableau, et la réserve commune de 2 048 tableaux mis en forme pleine.

**Contrôles des points 1, 3 et 4**, 23 décembre 2026 : dix-neuf fichiers de parcours sous Chromium, Firefox et WebKit, 98 essais sur chacun, aucun échec, puis suite produit complète après la fusion du lot 08, 2 424 essais réussis, aucun échec, 63 ignorés faute de réglage ; relectures `enterprise-reviewer` et `enterprise-security-reviewer`. Après la fusion du lot 08, treize fichiers rejoués sous Chromium et trois sous Firefox, aucun échec ; WebKit pas encore. Après celle du lot 11 : types et construction seulement. Pas essayé : dans un navigateur, une grille entière supprimée avec un post-it voté ou verrouillé, ou annulée plus de trente minutes après.

**Limites laissées par la relecture de sécurité.** Le serveur mesure les colonnes d’un tableau après les avoir lues, et compte un lot de zone mal formé après l’avoir analysé. Un ordre de grille annoncé avec des identifiants inventés reste tel quel dans le journal. Supprimer d’un coup une zone au contenu mis en forme demande le droit de copier, comme avant. **À valider par une personne** avant la mise en production : supprimer et rendre une zone entière, et les deux limites de TM-058.

Reste : les points 5 à 8. Les points 6 et 7 attendent dans un correctif.

## Reprise

Pause du 23 décembre 2026, quota.

**Fait.** Les points 1 à 4 sont sur la branche.

**Dans `docs/plans/pause/lot-33.patch`**, commit de base `b35b2c26` : les points 6 et 7, code complet et essais produit écrits. Types et construction vérifiés après les fusions ; essais produit passés avant elles. Vu à l’écran à 1440 px : une zone autour d’une sélection et une grille neuve, conformes.

**Prochaine action exacte** : `git apply docs/plans/pause/lot-33.patch`, supprimer le correctif dans le même commit, construire, puis rejouer sous Chromium `area-in-place parent-area zone-palette canvas-context-menu auto-grid-area auto-grid-create area-title area-layout area-content area-created-content presentation-outline selection-to-outline sticky-clear commands-after-move help-paths`.

**Reste pour les points 6 et 7**
- Adapter au titre intérieur `zone-palette`, `canvas-context-menu` et `auto-grid-area` : une grille neuve garde 80 de haut, plus une bande de 64 pour son titre, au-dessus. Écrire un parcours du titre intérieur. Les trois moteurs, puis la suite produit.
- À l’écran : fond foncé, titre trop long, titre masqué, passage de libre à grille et retour, vue éloignée, tout à 390 px.
- Décisions à écrire. Point 6 : création directe, titre ouvert, ce que la zone recouvre y entre aussi, un seul objet suffit, fenêtre gardée pour un serveur plus ancien et pour le plan. Point 7 : `shape: 'rectangle'` marque un titre intérieur ; bande au-dessus d’une grille, qui garde son bord haut en changeant de disposition ; 84 réservés sous le titre ; la copie liée d’une grille, les modèles et les fichiers importés gardent le titre au-dessus, comme une page ancienne et `856a63a` (à dire dans `guide-preversion.md`).
- Relectures : `enterprise-reviewer` sur ces deux points et sur ce qui a changé après les relectures des points 1 à 4 (`returningTextFormat`, bornes de `gridOrder`, étapes masquées et fils de commentaires dans les lots de zone) ; `enterprise-security-reviewer` pour la part serveur.

**Point 5, conception retenue.** Les autres objets restent de vrais enfants de la grille (`frameParentId`), hors de `noteIds` ; aucun changement de schéma, les déclencheurs couvrent déjà tout enfant d’une grille.
- Une fonction partagée pose leur bloc juste sous les post-it, sans changer leur abscisse ni leurs écarts ; la grille s’élargit pour les contenir. Elle ne dépend que des post-it, donc une annulation rend la même place. Au passage de libre à grille, les bandes vides entre eux se resserrent.
- Serveur : `observe` et `settle` (`server/grid-area-writes.mjs`) acceptent toute écriture sur ces objets, puis rangent ; `prepareGridAreaChanges`, `writeAreaLayout`, `movedGridAreas`, la récupération et `server/board-native-grid-areas.mjs` cessent d’exiger que tous les membres soient dans `noteIds`. Annoncé par un drapeau de `snapshot`.
- Page : `areaScene` propose les grilles comme destination ; `pendingGridLayout` et `gridAreaVisual` montrent le bloc ; à l’annulation, l’ancienne position attendue se relit sur la grille à jour.
- Refus gardés, avec leur raison : zone dans la zone, carte mentale, objet verrouillé, copie liée, groupe qui dépasse. `856a63a` ne saura ni déplacer ni copier une telle grille : à dire dans le guide.

**Point 8, conception retenue.** Objets verrouillés : `eligible`, `takeCovered`, `resizeArea` et `lockedFailure` (`src/frame-layout.ts`). Canevas borné : le schéma ne garde que la taille ; le centre va dans une ligne masquée de `board_objects`, comme les étiquettes du lot 13, annoncé par un second paramètre de connexion. Une page ancienne reçoit alors `bounds: null`. Les lecteurs de `boardCanvasRectangle` et la fenêtre de réglage sont à adapter.
