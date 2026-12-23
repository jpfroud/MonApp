# Lot 38 · Tableaux : objets dans les cellules

**But.** Poser un post-it, une image, une icône ou une forme dans une cellule, et qu’ils suivent le tableau. Lignes « 38 » du [relevé](../../../docs/project/ecarts-mural.md). Après les lots 31, dont il emploie les tailles, et 33 ; pas en même temps que 29, 39 et 41.

**Zone de l’interface.** Tableau posé sur le canevas. **Ce qui se voit le plus** : on déplace le tableau, les post-it posés dessus restent en arrière.

**Référence publique.** [Contenu d’un tableau](https://support.mural.co/s/article/Add-content-to-your-table) : bouton « Ajouter un post-it » de la barre, clic droit dans la cellule, glisser, ou Alt+double-clic ; images, formes, icônes et liaisons aussi ; la cellule s’agrandit si l’objet est plus grand. [Notes de 2025](https://www.mural.co/blog/product-release-notes-2025) : l’ordre des objets est gardé dans une cellule.

1. **Ajouter** : bouton « Ajouter un post-it » quand une cellule est choisie, même entrée au clic droit, Alt+double-clic, et tout objet lâché ou collé sur une cellule, qui s’éclaire pendant le glisser.
2. **Taille** : marge de 8 px ; la ligne ou la colonne grandit si l’objet dépasse, sauf si la taille automatique est arrêtée.
3. **Suivre** : déplacer, dupliquer, copier, verrouiller ou enregistrer le tableau emporte son contenu ; insérer, déplacer, agrandir ou supprimer une ligne ou une colonne déplace les objets concernés. Une seule annulation par geste. Glisser l’objet hors du tableau suffit à le sortir.
4. **Supprimer** un tableau garni propose « Tableau seul » ou « Tableau et contenu », comme pour une zone ; de même pour une ligne ou une colonne.
5. **Liaison vers une cellule** : accrochée à la cellule, elle la suit.
6. **Avec un contrat de données** : 100 lignes, 26 colonnes et 64 000 caractères par tableau.

**Lier sans rien enregistrer.** Un objet appartient à la cellule qui contient son centre, s’il est au-dessus du tableau dans l’ordre des plans. Chaque geste calcule la liste au départ et envoie toutes les positions ensemble. Restent libres : une zone, une liaison (elle suit ses bouts), un objet privé d’une autre personne. Si le serveur refuse l’envoi, rien ne bouge et un message le dit.

**Objets verrouillés, une seule règle avec le lot 33** : ils gardent leur place dans ce qui les contient, zone ou tableau, et suivent donc son déplacement. La même commande du serveur sert aux deux.

**Dans le code.** Cellule sous le pointeur : `tableCellAt` (`src/Canvas.tsx`, 772). Dépôt : `src/use-placement-drag.ts` et la fin de `prepareMove` (6 358). Copie et suppression : `duplicateSelection` et `removeSelected` (`src/App.tsx`, 10 568 et 10 815), `src/clipboard.ts`, `src/board-shell/AreaRemovalDialog.tsx`, à généraliser. Limites : `server/table-text.mjs` (3 à 6), avec un drapeau de `snapshot`. Liaison : regarder d’abord ce que gardent `fromId`, `toId` et le point d’accroche.

**Décisions prises en autonomie.**
- Appartenance déduite de la position. Écarté : un lien enregistré. Aucun contrat, et les tableaux déjà garnis marchent aussitôt.
- Demander avant de supprimer le contenu. Écarté : tout supprimer. L’aide ne le dit pas pour un tableau ; pour une zone, Mural demande.
- Un objet verrouillé suit son tableau. Écarté : le laisser en place, ce qui le sortirait de sa cellule.

**Vérifier.** Un essai par type d’objet, plus petit puis plus grand que la cellule, dans une cellule fusionnée, à cheval sur deux. Tableau de 24 × 10 garni de 200 post-it : déplacement fluide, un seul envoi. Insérer, déplacer, supprimer une ligne au milieu ; annuler, rétablir, recharger. L’une déplace le tableau, l’autre un objet qu’il contient. Zone qui contient un tableau garni, manche privée, vote en cours, exports, bibliothèque. 1440 et 390 px. Relecture par `enterprise-reviewer`.

**Résultat.** Points 1 à 4 livrés, sauf le verrou commun. Les points 5 et 6 sont décrits dans « Suite ».

- *Suivre.* Déplacer un tableau, à la souris, au clavier ou par ses valeurs, emporte ce qui est posé dessus, objets verrouillés compris ; il entre avec eux dans une zone. Dupliquer, copier, couper et ranger dans la bibliothèque prennent le contenu et les liaisons internes. Insérer, déplacer, agrandir ou supprimer une ligne ou une colonne garde chaque objet dans sa cellule. Un envoi et une annulation par geste ; 200 post-it partent en un seul lot.
- *Ajouter.* Bouton de la barre, clic droit, Alt+double-clic ; tout objet lâché, collé ou créé sur une cellule. La cellule visée s’éclaire pendant le glisser.
- *Taille.* La ligne et la colonne grandissent autour de l’objet qui arrive, avec 8 unités de marge, et ne se resserrent pas sous lui. Rien ne change quand la taille automatique est arrêtée.
- *Supprimer.* « Tableau seul » ou « Tableau et son contenu » ; de même pour une ligne ou une colonne, dont les objets gardés se posent sous le tableau ou à sa droite.
- *Reste du lot 39.* Une page ouverte avant la mise à jour ne défait plus le figeage ni le masquage : elle ne s’annonce pas (`tableViews` dans l’adresse du direct) et le serveur lui rend ces réglages (`server/table-view-keep.mjs`). Si elle ajoute ou retire des lignes, seul le figeage reste.

**Comment.** Aucune table, aucun champ. Le lot de zone (`op-batch-area`) accepte l’écriture d’un tableau avec la place des objets, et leur retrait ; drapeau `tableContents` dans `snapshot`. Un objet verrouillé ne bouge qu’avec un tableau du même lot (`server/table-followers.mjs`). Code : `src/table-contents.ts` (qui appartient à quoi), `src/table-cell-objects.ts` (nouvelles places et tailles), `tableFollowers`, `changeTable` et `fitCells` dans `src/App.tsx`.

**Décisions de réalisation.**
- L’ajustement d’une cellule est une étape d’historique marquée `follows` : annuler ou rétablir la prend avec le geste qui l’a causée. Écarté : ne pas l’enregistrer, ce qui rendait fausses les annulations plus anciennes.
- Un trait, une liaison ou une forme qui entoure d’autres cellules n’agrandit rien : c’est une annotation.
- Masquer une ligne garnie est refusé avec un message. Écarté : rendre ses objets transparents, qui perdrait leur opacité et les laisserait dans les exports.
- Un tableau supprimé seul revient sous ses objets à l’annulation, par un niveau plus bas. Si un fond le cachait alors, ce sont ses objets qui montent d’un niveau.
- « Ligne et son contenu » se redemande si un objet y est arrivé depuis la question.

**Limites.**
- Verrouiller un tableau ne verrouille pas son contenu, comme pour une zone : la commande de verrou est celle du lot 40.
- Pendant une manche privée ou des sous-groupes, un tableau déplacé emporte ses objets non verrouillés ; changer ses rangs ne les déplace pas, car le lot de zone y est refusé.
- Les objets d’une ligne ou d’une colonne figée défilent avec le tableau et ne restent pas au bord de la vue.
- Agrandir une sélection qui contient un tableau garni sans tous ses objets est refusé avec un message.
- Une ancienne page qui renvoie, après une coupure, l’aspect d’un tableau figé entre-temps par quelqu’un reçoit un refus au lieu d’une confirmation ; son premier envoi est bien enregistré.
- « Ligne et son contenu » refuse les textes mis en forme et les tableaux imbriqués, dont l’annulation perdrait le détail. Un tableau aux cellules mises en forme, supprimé seul puis rendu, repasse devant ses objets.

**Essais.** `tests/product/table-contents.test.mjs`, `table-cell-objects.test.mjs`, `table-view-keep.test.mjs`, `tests/browser/table-contents.spec.mjs` : trois moteurs, et Chromium avec `SLOW=250`, dont un parcours à deux personnes. Écrans regardés à 1440 et 390 px. Non essayés : vote, exports, fluidité mesurée d’un tableau de 200 post-it, retour à la version précédente.

**Relecture indépendante.** Un bloquant (une annulation refusée retenait les précédentes) et cinq importants, corrigés : ajustement hors de l’historique, objets supprimés sans avoir été vus, alignement qui laissait le contenu, tableau rendu derrière un fond, liaisons orphelines d’une ligne supprimée. Un objet verrouillé ne sort plus de son tableau par une écriture sans effet. Le code corrigé n’a pas été relu une seconde fois.

**Suite, 23 décembre 2026 : points 5 et 6.** Livrés, sans changer le schéma SQLite ni créer de contrat ou d’option.

- *Limites.* Tout tableau va jusqu’à 100 lignes, 26 colonnes et 64 000 caractères (`src/table-capacity.ts`, drapeau `largeTables`). Les types et les vues de la fenêtre de données restent à 24 × 10 et 8 192 caractères.
- *Liaison vers une cellule.* Lâchée dans une cellule, ou tirée depuis elle, la liaison s’arrête à son bord et la suit quand les lignes ou les colonnes changent, dans le même envoi et la même annulation. Lâchée sur un point d’attache du tableau, elle tient le tableau entier. `src/connector-cells.ts`, drapeau `connectorCells`, deux points de plus dans `points`.

**Décisions prises en autonomie, suite.**
- Aucun contrat facultatif pour les grands tableaux : le schéma les accepte. Écarté : la commande d’exploitation, inutile ici.
- Une cellule trop petite pour être lue, un visiteur et la vue Colonnes relient le tableau entier. Pas de liaison d’une cellule à une autre du même tableau.
- La ligne visée est supprimée : la liaison revient au tableau entier. Écarté : la supprimer aussi.

**Retour à la version précédente** ([procédure](../../../docs/operations/rolling.md)). Joué sur `63cd2828` et `e45dd7c` : le service démarre, un grand tableau garde son texte et ses objets, une liaison vers une cellule reste accrochée au tableau. Sur `63cd2828`, la suppression d’un grand tableau ne s’annule pas : il se reprend dans Versions, ou depuis une version récente dans les 30 minutes.

**Limites, suite.**
- Un visiteur qui colore une cellule depuis une page ancienne perd les couleurs et les tailles d’un grand tableau, jamais le texte.
- Pendant une manche privée ou des sous-groupes, une liaison ne suit pas le changement des lignes. Une version ou une page ancienne qui ajoute des lignes ne corrige pas la cellule visée.
- Une liaison créée par « créer l’objet qui manque » depuis une cellule peut tenir le tableau entier. Elle ne tient pas compte des lignes figées. Des lignes ajoutées par quelqu’un pendant le geste peuvent la décaler d’un rang.

**Relecture de la suite**, `enterprise-reviewer`, en lecture seule. Corrigés, avec un essai chacun sauf mention :
- *Bloquant.* Un lot envoyé par une page ancienne contournait les gardes des grands tableaux, du figeage et des tableaux dynamiques (`knownView`, `server/live.mjs`).
- *Importants.* L’annulation d’une ligne était perdue si quelqu’un avait supprimé ou retouché la liaison (`src/connector-history.ts`) ; deux gestes rapides se refusaient quand le tableau n’avait qu’une liaison ; une liaison verrouillée pouvait changer de cellule sans que le tableau change, ou dans un autre tableau ; la mise en page d’un grand tableau se recalculait plusieurs fois par image et peignait les cellules hors de la vue (mesuré à 100 × 26 : 3,5 ms par mise en page, 0,02 ms une fois gardée ; sans essai dédié).
- *Mineurs.* Un grand tableau importé sans les espaces qui le protègent d’une version ancienne les reçoit ; une cellule se vise de nouveau quand la vue Colonnes est retirée ; une liaison déjà comptée ne l’est plus deux fois près de la limite.

**Reprise.** *Rangs figés* : décaler et découper les objets avec `stuckOf` et `drawStuckTable`, au dessin puis au clic.
