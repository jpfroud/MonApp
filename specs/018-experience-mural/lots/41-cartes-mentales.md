# Lot 41 · Cartes mentales

**But.** Construire une carte au clavier ou par des boutons autour des nœuds, et la déplacer d’un bloc. Lignes « 41 » du [relevé](../../../docs/project/ecarts-mural.md). Après les lots 20 et 29 ; pas en même temps que 33 et 38, qui touchent aussi la suppression et le déplacement.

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

**À confirmer par le propriétaire.** Style, épaisseur et couleur des liaisons : écrits, éteints par `MONAPP_MIND_MAP_BRANCH_STYLES` ; à allumer selon `docs/operations/rolling.md`.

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

**Vérifier.** Carte de 40 nœuds construite au clavier seul, puis par les boutons des quatre côtés : aucun recouvrement, aucun nœud hors de vue pendant la saisie. Déplacer, supprimer, annuler le nœud principal, un nœud du milieu, un nœud replié ; avec un descendant verrouillé ou en cours de saisie par une autre personne. Schémas Mermaid, exports, copie, zone et plan inchangés ; cartes anciennes ouvertes sans déplacement. Lecteur et visiteur : aucun bouton. 390 px. Relecture par `enterprise-reviewer`.

**Résultat.** Points 1 à 8 livrés le 23 décembre 2026 ; le point 9 reste à faire. Code dans `src/mind-map-tools/` : `branch-layout.ts` (place, taille, disposition, voisins), `tree-layout.ts` (arbre commun avec Mermaid), `MindMapTools.tsx` (boutons), `folded-branches.ts` (repli gardé). Aucune donnée nouvelle.

Preuves : `tests/product/mind-map-layout.test.mjs`, `tests/browser/mind-map-building.spec.mjs` (40 nœuds au clavier, 37 par les boutons des quatre côtés, déplacement, suppression, coupe, annulation, verrou, saisie d’une autre personne, 621 nœuds, repli rechargé, lecteur, 390 px) et l’invité dans `tests/browser/visitor-tools.spec.mjs`. Le 23 décembre 2026 : Chromium, 13 fichiers, 138 réussis et 1 ignoré ; avec `SLOW=250`, 5 fichiers, 64 réussis ; suite produit, 2 744 réussis et 63 ignorés ; Firefox, 13 fichiers, 134 réussis et 5 ignorés ; WebKit, 133 réussis, 5 ignorés et 1 échec, corrigé ensuite.

Cet échec (`object-bar-creation`, barre d’un texte qui se décale à la fermeture) venait du lot : le calque des boutons redessinait le canevas même sans carte mentale. Environ 4 échecs sur 85 avec le lot, 0 sur 80 avant lui, 0 sur 120 après correction, sous la même charge.

Deux attentes de `mind-map.spec.mjs` ont changé avec la règle : un nœud emporte son descendant, et le repli survit au rechargement.

Relecture par `enterprise-reviewer` : rien de bloquant. Corrigés : Couper au menu sur un nœud mis en forme qui a des enfants, carte de plus de 600 nœuds à la souris, disposition hors de la file d’attente, coût de la place de la barre, branche qui dépasse d’une zone supprimée, focus après dépliage, essais manquants. Écarté : faire changer de zone les nœuds rangés ; un nœud de carte mentale ne change jamais de zone tout seul, même glissé (`src/frame-layout.ts`).

Limites :
- Annuler un texte long rend le texte et la taille du nœud, mais les branches qu’il avait écartées restent écartées.
- Après un rechargement, un nœud agrandi par son texte passe pour dimensionné à la main : il ne rétrécit plus de lui-même.
- À côté d’un nœud verrouillé, un nœud qui grandit peut le recouvrir ; un nœud ajouté, jamais.
- Chez un invité, le nœud grandit pendant la frappe mais sa taille ne s’enregistre pas, et un ajout ne pousse pas les autres branches.
- Le double-clic sur une liaison n’ouvre ses réglages que si `MONAPP_MIND_MAP_BRANCH_STYLES` est allumé ; éteint, il ne fait rien.

**Reprise.** Point 9 seulement.
- **Rattacher en lâchant sur un nœud.** `server/validation.mjs` refuse tout changement de `mindMapParentId`. Ajouter une garde dans `expectedFrameLayout`, sur le modèle de `mindMapBranchStyle` (`server/validation.mjs`, `server/store.mjs`) : révision observée et parent actuel. Le serveur remonte les parents du nouveau parent et refuse s’il y trouve le nœud (voir `server/mind-map.mjs`). Drapeau de `snapshot` dans `server/live.mjs`, lu dans `src/App.tsx` comme `mindMapBranchStyles` ; une page plus ancienne ne doit pas recevoir une opération qu’elle ne sait pas lire. Côté page : cible au survol pendant le déplacement (`src/Canvas.tsx`), puis `placeMindMapBranch` pour la place, et une seule annulation avec les déplacements.
- **Étiquette sur une liaison.** Champ facultatif du nœud enfant, dans la charge utile : aucun changement de schéma SQLite. À suivre dans la copie, les exports, Mermaid, l’aperçu et la recherche.
- Un changement de droits ou de contrat demande une relecture par `enterprise-security-reviewer`.
