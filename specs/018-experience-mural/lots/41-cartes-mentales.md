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

**Vérifier.** Carte de 40 nœuds construite au clavier seul, puis par les boutons des quatre côtés : aucun recouvrement, aucun nœud hors de vue pendant la saisie. Déplacer, supprimer, annuler le nœud principal, un nœud du milieu, un nœud replié ; avec un descendant verrouillé ou en cours de saisie par une autre personne. Schémas Mermaid, exports, copie, zone et plan inchangés ; cartes anciennes ouvertes sans déplacement. Lecteur et visiteur : aucun bouton. 390 px. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.

**Reprise.** Rien n’est commencé, 23 décembre 2026 : la session qui finissait les lots 33 et 28 a atteint sa limite. Partir du point 1. Les numéros de lignes ci-dessus datent d’avant le lot 24 : chercher les noms de fonctions. Toute commande nouvelle passe par la file d’attente du lot 24 pendant un enregistrement ; `SLOW=250 scripts/agent/browser-suite.sh …` le vérifie. Côté clavier, `Alt` et les flèches parcourent déjà le tableau (`src/keyboard/`) ; les flèches seules restent à prendre pour passer d’un nœud à l’autre.
