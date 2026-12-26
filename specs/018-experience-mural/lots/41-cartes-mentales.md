# Lot 41 · Cartes mentales

**But.** Construire une carte au clavier ou par des boutons autour des nœuds, et la déplacer d’un bloc. Lignes « 41 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). Après les lots 20 et 29 ; pas en même temps que 33 et 38, qui touchent aussi la suppression et le déplacement.

**Zone de l’interface.** Carte mentale sur le canevas. **Ce qui se voit le plus** : sur un nœud choisi, Tab et Entrée n’ajoutent rien, et un nœud neuf peut en recouvrir un autre.

**Référence publique.** [Cartes mentales](https://support.mural.co/s/article/About-mind-maps) : boutons d’ajout sur les quatre côtés du nœud choisi, Tab pour un enfant, Entrée pour un voisin ; disposition horizontale ou verticale ; le nœud principal emporte la carte ; un nœud lâché sur un autre s’y rattache avec ses enfants ; replier par « − », rouvrir par le nombre de nœuds cachés ; supprimer un nœud supprime ses enfants.

1. **Boutons autour du nœud**, au survol et quand il est choisi : un « + » de chaque côté pour un enfant, un plus petit sous un nœud enfant pour un voisin. Le nouveau nœud est aussitôt en saisie.
2. **Clavier**, nœud choisi ou en saisie : Tab ajoute un enfant, Entrée un voisin (un enfant sur le nœud principal), Maj+Entrée un retour à la ligne. Les flèches passent au nœud voisin.
3. **Place** : un nœud neuf n’en recouvre jamais un autre ; il suit ses voisins, et les branches d’après s’écartent dans la même annulation. Tab ajoute du côté des derniers enfants, à droite au départ.
4. **Taille** : le nœud grandit avec son texte, jusqu’à 320 px de large, puis en hauteur.
5. **Déplacer** un nœud emporte ses descendants ; le nœud principal, toute la carte. **Supprimer**, au clavier, au menu ou par Couper, les retire aussi ; une seule annulation les rend.
6. **Disposition** : deux boutons dans la barre du nœud principal, horizontale et verticale, rangent toute la carte.
7. **Replier** : « − » sur un nœud qui a des enfants, sauf le principal ; il porte le nombre de nœuds cachés, un clic les rouvre ; l’état survit à un rechargement.
8. **Barre d’objet** au-dessus du nœud, sinon au-dessous, jamais sur un autre nœud. **Double-clic sur une liaison** : aucun post-it parasite ; il ouvre ses réglages.
9. **Avec un contrat de données** : lâcher un nœud sur un autre l’y rattache avec ses descendants ; étiquette sur une liaison.

**Dans le code.** `createMindMapBranch` (`src/mind-map.ts`) ne regarde que les enfants du même parent, d’où la superposition ; `mermaidMindmapObjects` (`src/mermaid-mindmap.ts`) range déjà un arbre sans recouvrement : en tirer une fonction commune. Ajout : `addMindMapBranch` (`src/App.tsx`, 7 014). Touches : `onKeyboard` (`src/Canvas.tsx`, 7 415). Déplacement : `prepareMove` (6 358). Suppression : `removeSelected` (`src/App.tsx`, 10 815). Repli : `collapsedMindMapBranches` (3 473), dans la page. Points 1 à 8 : aucune donnée nouvelle. Point 9 : une liaison n’est pas un objet, seulement `mindMapParentId` sur le nœud enfant ; son étiquette serait un champ facultatif de ce nœud. `server/validation.mjs` (156) refuse de changer ce parent : une commande qui refuse les boucles, et un drapeau de `snapshot`.

**À confirmer par le propriétaire.** Style, épaisseur et couleur des liaisons : écrits, éteints par `CANEVIF_MIND_MAP_BRANCH_STYLES` ; à allumer selon `docs/operations/rolling.md`.

**Décisions prises en autonomie.**
- Un nœud déplacé emporte ses descendants. Écarté : le déplacer seul. C’est la lecture qui accorde les deux phrases de l’aide.
- La disposition se déduit de la place des enfants. Écarté : l’enregistrer. Une ancienne carte marche aussitôt.
- Le repli est propre à chaque personne, gardé dans son navigateur. Écarté : le partager, ce qui changerait la vue des autres.
- `Entrée` sur un nœud choisi ajoute un voisin au lieu d’ouvrir son texte, comme le demande le point 2. La frappe directe et le double-clic l’ouvrent toujours. Retour : `mindMapKey` dans `src/Canvas.tsx`.
- Les flèches seules passent d’un nœud à l’autre ; `Maj` et une flèche déplacent la branche. Écarté : garder le déplacement sur les flèches seules.
- Une branche qui contient un nœud verrouillé ne se supprime pas ; un message le dit. Déplacée, elle laisse ce nœud en place, comme une sélection multiple. Écarté : supprimer le reste, qui laisserait le nœud verrouillé sans parent.
- La taille suit le texte, pas la taille de police : la mise en forme commune compare les tailles qu’elle a lues. Une taille choisie à la main reste le minimum.
- Le côté d’un enfant se déduit de sa place et de l’alignement de ses voisins. Écarté : l’enregistrer, ce qui demanderait un champ nouveau.
- Les « + » n’entourent qu’un nœud à la fois, le survolé sinon le choisi, et disparaissent quand le nœud fait moins de 28 px de haut à l’écran.
- Copier ne prend que le nœud choisi, comme avant ; Couper prend sa branche.
- La disposition refuse une carte dont un nœud à déplacer est verrouillé, groupé ou lié.
- Le libellé suit la même règle pour toutes les liaisons, cartes mentales ou non : `labelPosition`, de 0 à 1 le long du trait, absent au milieu. Il se glisse une fois la ligne choisie, ou se règle dans la barre (début, milieu, fin). Écarté : un décalage libre, qui se perdrait quand la liaison change de tracé.
- Un seul drapeau de `snapshot`, `shapeLinkChoices`, annonce ces champs et ceux du lot 34.
- Le rattachement n’écrit que le parent ; les places partent en déplacements ordinaires, dans la même annulation. Écarté : un lot atomique, donc un contrat de plus.
- Ctrl pendant le glissement déplace la branche sans la rattacher, comme pour une zone. Lâcher dans le vide ne détache rien. Un nœud principal lâché sur une autre carte s’y rattache avec la sienne.
- Sans glisser : choisir la branche, puis le nouveau parent avec Maj, et « Rattacher à … » au clic droit.
- Une branche qui change de côté se retourne. Une branche qui contient un nœud verrouillé, groupé ou lié ne se rattache pas.
- Étiquette et rattachement sont refusés en mode privé, en sous-groupes et pendant une présentation. Un nœud principal n’a ni étiquette ni style de liaison.

**Vérifier.** Carte de 40 nœuds construite au clavier seul, puis par les boutons des quatre côtés : aucun recouvrement, aucun nœud hors de vue pendant la saisie. Déplacer, supprimer, annuler le nœud principal, un nœud du milieu, un nœud replié ; avec un descendant verrouillé ou en cours de saisie par une autre personne. Schémas Mermaid, exports, copie, zone et plan inchangés ; cartes anciennes ouvertes sans déplacement. Lecteur et visiteur : aucun bouton. 390 px. Relecture par `enterprise-reviewer`.

**Résultat.** Points 1 à 8 livrés le 23 décembre 2026, point 9 et trois limites ensuite (voir « Point 9 »). Code dans `src/mind-map-tools/` : `branch-layout.ts` (place, taille, disposition, voisins), `tree-layout.ts` (arbre commun avec Mermaid), `MindMapTools.tsx` (boutons), `folded-branches.ts` (repli gardé). Aucune donnée nouvelle.

Preuves : `tests/product/mind-map-layout.test.mjs`, `tests/browser/mind-map-building.spec.mjs` (40 nœuds au clavier, 37 par les boutons des quatre côtés, déplacement, suppression, coupe, annulation, verrou, saisie d’une autre personne, 621 nœuds, repli rechargé, lecteur, 390 px) et l’invité dans `tests/browser/visitor-tools.spec.mjs`. Le 23 décembre 2026 : Chromium, 13 fichiers, 138 réussis et 1 ignoré ; avec `SLOW=250`, 5 fichiers, 64 réussis ; suite produit, 2 744 réussis et 63 ignorés ; Firefox, 13 fichiers, 134 réussis et 5 ignorés ; WebKit, 133 réussis, 5 ignorés et 1 échec, corrigé ensuite.

Cet échec (`object-bar-creation`, barre d’un texte qui se décale à la fermeture) venait du lot : le calque des boutons redessinait le canevas même sans carte mentale. Environ 4 échecs sur 85 avec le lot, 0 sur 80 avant lui, 0 sur 120 après correction, sous la même charge.

Deux attentes de `mind-map.spec.mjs` ont changé avec la règle : un nœud emporte son descendant, et le repli survit au rechargement.

Relecture par `enterprise-reviewer` : rien de bloquant. Corrigés : Couper au menu sur un nœud mis en forme qui a des enfants, carte de plus de 600 nœuds à la souris, disposition hors de la file d’attente, coût de la place de la barre, branche qui dépasse d’une zone supprimée, focus après dépliage, essais manquants. Écarté : faire changer de zone les nœuds rangés ; un nœud de carte mentale ne change jamais de zone tout seul, même glissé (`src/frame-layout.ts`).

Limites :
- À côté d’un nœud verrouillé, un nœud qui grandit peut le recouvrir ; un nœud ajouté, jamais.
- Si le serveur refuse le rattachement, la page rend leurs places à la branche et à ses voisines : les autres personnes voient un aller-retour. Une connexion coupée à cet instant les laisse déplacées.
- Une branche se rattache à 200 niveaux au plus.
- Un invité voit les étiquettes mais ne règle ni leur place, ni l’étiquette ou le parent d’une branche. Chez lui, un texte mis en forme n’enregistre pas la taille du nœud.
- Un serveur d’avant ce lot garde ces champs et ouvre la base, mais refuse une création (copie, import, annulation d’une suppression) qui les porte ; il réindexe aussi un nœud sans son étiquette. Écrit dans `docs/operations/rolling.md`.
- Les copies liées gardent le libellé au milieu ; la miniature et l’export Mermaid n’ont pas l’étiquette des branches.
- À 390 px, une branche rattachée peut finir hors de la vue.

**Point 9.** `server/mind-map-link.mjs` contrôle la commande (`expectedMindMapLink` : révision, parent et étiquette vus ; boucle, verrou et copie liée refusés). `src/connection-line.ts` et `src/line-label-drag.ts` : place du libellé. `src/mind-map-tools/attach-branch.ts` : cible et place d’une branche ; `link-operations.ts` : les opérations. Aucun changement du schéma SQLite. Limites levées : un nœud agrandi rétrécit après un rechargement, annuler un long texte ramène les voisins, un invité enregistre la taille et les branches écartées.

Preuves du point 9 : `tests/product/connection-label.test.mjs` (droits, verrou, boucle, mode privé, étape masquée, 200 niveaux, versions `21e63d8` et `e45dd7c`), `tests/product/mind-map-attach.test.mjs`, `tests/product/mind-map-layout.test.mjs`, `tests/browser/connection-label.spec.mjs`, `mind-map-building.spec.mjs` et `visitor-tools.spec.mjs`. Suite produit : 2 795 réussis, 64 ignorés. 14 fichiers navigateur : Chromium 121 réussis et 1 ignoré, Firefox 120 et 2 ignorés, WebKit 119, 2 ignorés et 1 échec. Écrans regardés à 1440 et 390 px.

Cet échec (`mind-map-building`, nœud replié) existait avant le point 9 : 4 fois sur 12 sous WebKit chargé, sans aucun de ses changements. L’essai cliquait avant que la barre ait suivi l’annulation ; il l’attend maintenant, 12 réussis sur 12.

Relecture par `enterprise-security-reviewer` : rien de bloquant. Corrigés : étiquette découverte à un lecteur sans compte en changeant de parent sous une étape masquée, places gardées après une liaison refusée, remontée des parents sans borne, étiquette d’une autre personne effacée par une annulation, historique bloqué ou perdu, recherche de place trop longue. Notés : retour à une version antérieure et index de recherche (`docs/operations/rolling.md`) ; pas de crédit par personne sur les rattachements, bornés à 200 lectures chacun. À valider par le propriétaire : le modèle de menace ne cite pas encore ces commandes.
