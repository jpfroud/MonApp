# Lot 24 · Cartes mentales

**But.** Construire une carte au clavier ou par des boutons autour des nœuds, et la déplacer d’un bloc. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente.

**Zone.** `src/mind-map.ts`, `src/mermaid-mindmap.ts`, et quelques branches de `src/Canvas.tsx` et `src/App.tsx` (touches, déplacement, suppression). Après les lots 21 et 29, qui touchent les mêmes branches. En parallèle de tous les autres.

**Référence publique.** [Cartes mentales](https://support.mural.co/s/article/About-mind-maps) : boutons d’ajout sur les quatre côtés du nœud choisi, Tab pour un enfant, Entrée pour un voisin ; un enfant se place à droite, puis du côté déjà utilisé ; disposition horizontale ou verticale ; le nœud principal emporte la carte ; un nœud lâché sur un autre s’y rattache avec ses enfants ; replier par « − », rouvrir par le nombre de nœuds cachés ; supprimer un nœud supprime ses enfants.

**État vu**, 1440 px.

- Nœud choisi : aucun bouton autour. Tab part vers la barre d’outils, Entrée ouvre la saisie. Les deux ajoutent un nœud pendant la saisie seulement.
- Carte de six nœuds, un enfant ajouté à « Deux » : il tombe exactement sur « Un-B », même position au pixel près.
- Nœud principal tiré de 150 px : il part seul, ses branches restent. Supprimé : les branches restent, sans liaison.
- Un nœud garde 176 × 56 : au-delà de trois mots, le texte est coupé.
- La barre d’objet, 60 px au-dessus, recouvre le nœud voisin.
- L’outil choisi deux fois pose un second nœud principal sur le premier (vu à 390 px).

## À livrer

1. **Boutons autour du nœud.** Au survol et quand il est choisi : un « + » à droite, à gauche, en haut et en bas, pour ajouter un enfant de ce côté ; un « + » plus petit sous un nœud enfant pour ajouter un voisin. Le nouveau nœud est aussitôt en saisie.
2. **Clavier.** Nœud choisi ou en saisie : Tab ajoute un enfant, Entrée un voisin, Maj+Entrée un retour à la ligne. Sur le nœud principal, Entrée ajoute un enfant. F2 ou la frappe directe ouvrent la saisie. Les flèches passent au nœud voisin dans leur direction.
3. **Place.** Un nœud neuf n’en recouvre jamais un autre, nœud principal compris. Il se met à la suite de ses voisins ; les branches situées après s’écartent de la hauteur voulue, dans la même annulation. Tab ajoute du côté des derniers enfants, à droite au départ.
4. **Taille.** Le nœud grandit avec son texte, jusqu’à 320 px de large, puis en hauteur. Les voisins gardent leur écart.
5. **Déplacer.** Un nœud emporte tous ses descendants ; le nœud principal, toute la carte.
6. **Supprimer** un nœud, au clavier, au menu ou par Couper, retire aussi ses descendants. Une seule annulation les rend.
7. **Disposition.** Deux boutons dans la barre du nœud principal, horizontale et verticale, éteints tant qu’il n’a pas d’enfant. Ils rangent toute la carte.
8. **Replier.** « − » sur un nœud qui a des enfants, sauf le principal. Replié, il porte en permanence le nombre de nœuds cachés ; un clic les rouvre. L’état survit à un rechargement.
9. **Barre d’objet** placée là où elle ne couvre aucun nœud : au-dessus, sinon au-dessous.
10. **En second, avec un contrat de données** : lâcher un nœud sur un autre, qui s’éclaire, l’y rattache avec ses descendants ; étiquette sur une liaison.

## Où dans le code

- `createMindMapBranch` (`src/mind-map.ts`) ne regarde que les enfants du même parent : d’où la superposition. `mermaidMindmapObjects` (`src/mermaid-mindmap.ts`) range déjà un arbre sans recouvrement et `mermaidNodeDimensions` (`src/mermaid-layout.ts`, 36) mesure un nœud : en tirer une fonction commune.
- Ajout : `addMindMapBranch` (`src/App.tsx`, 7 014). Touches : `handleKeyDown` (`src/Canvas.tsx`, 7 443). Déplacement : `prepareMove` (6 358). Suppression : `removeSelected` (`src/App.tsx`, 10 815).
- Repli : `collapsedMindMapBranches` (`src/App.tsx`, 3 473) vit dans la page.
- Points 1 à 9 : aucune donnée nouvelle, chaque geste part en un seul envoi d’opérations.
- Rattacher : `server/validation.mjs` (156) refuse de changer `mindMapParentId`. L’ouvrir par une commande qui refuse les boucles, annoncée par un drapeau de `snapshot`.
- Style des liaisons : déjà écrit, éteint par `MONAPP_MIND_MAP_BRANCH_STYLES`. À allumer selon `docs/operations/rolling.md` : c’est au propriétaire de le décider.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Un nœud déplacé emporte ses descendants | Le déplacer seul | L’aide dit que les enfants suivent pendant un rattachement et que le reste de la carte ne bouge pas. C’est la lecture qui accorde les deux phrases. |
| La disposition se déduit de la place des enfants | L’enregistrer | Rien à ajouter aux données, et une ancienne carte marche aussitôt. |
| Un nœud placé à la main n’est repoussé que s’il serait recouvert | Tout ranger à chaque ajout | Ne pas défaire un placement voulu. Les boutons de disposition rangent tout, sur demande. |
| Le repli est propre à chaque personne, gardé dans son navigateur | Le partager | Mural ne dit pas s’il est commun. Partagé, il changerait la vue des autres. |

## Vérifier

- Carte de 40 nœuds construite au clavier seul : aucun recouvrement, aucun nœud hors de vue pendant la saisie. Même carte par les boutons, à gauche, en haut et en bas.
- Déplacer, supprimer, annuler et rétablir le nœud principal, un nœud du milieu, un nœud replié ; avec un descendant verrouillé, puis un descendant qu’une autre personne est en train d’écrire.
- Texte d’un mot, d’une ligne longue, de cinq lignes. Disposition changée deux fois : retour à l’état de départ.
- Schémas Mermaid, import et export, copie d’un tableau à l’autre, zone, plan : inchangés. Cartes anciennes ouvertes sans déplacement.
- 390 px : les boutons se touchent sans gêner la sélection. Lecteur et visiteur sans droit de modifier : aucun bouton.
- Écrans regardés. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
