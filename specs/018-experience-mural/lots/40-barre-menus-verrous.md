# Lot 40 · Barre d’objet, menus et verrous

**But.** Finir ce qui se fait sur un objet choisi : verrou, croquis, vidage, type, taille, couleur. Lignes « 40 » du [relevé](../../../docs/project/ecarts-mural.md). Après les lots 13, 16 et 23, qui touchent les mêmes menus.

**Zone de l’interface.** Barre d’objet et clic droit. **Ce qui se voit le plus** : rien ne signale un objet verrouillé tant qu’on ne le choisit pas.

**Référence publique.** [Verrouiller](https://support.mural.co/s/article/lock-and-unlock-objects) : le cadenas reprend le dernier niveau et paraît en bas à droite de l’objet ; « Tout déverrouiller » au clic droit. [Agir sur des objets verrouillés](https://support.mural.co/s/article/select-and-edit-objects-even-if-they-re-locked). [Croquis](https://support.mural.co/s/article/draw-on-a-sticky-note) : changer de mode efface l’ancien contenu. [Vider](https://support.mural.co/s/article/delete-a-sticky-note). [Réagir](https://support.mural.co/s/article/React-to-a-sticky-note) : changer de type retire les réactions. [Agrandir](https://support.mural.co/s/article/pop-out-mural-objects). [Note du 28/10/2025](https://www.mural.co/blog/product-release-notes-2025) : passage surligné.

1. **Verrous.** Cadenas petit et gris en bas à droite de tout objet verrouillé, sans le choisir ; il reprend le dernier niveau employé. « Tout déverrouiller » au clic droit, pour tous les types. Un geste refusé le dit une fois, avec « Déverrouiller » à côté.
2. **Agir sur une sélection verrouillée**, au clic droit : déverrouiller, ranger dans une zone, ajouter au plan, supprimer ; l’animateur peut aussi déplacer, dupliquer et mettre en forme.
3. **Croquis.** Passer au croquis efface le texte, revenir au texte efface le dessin : on prévient une fois, une annulation rend tout. « Revenir au texte » dans le menu. En sortant, la vue revient où elle était.
4. **Vider** remet la taille et le style d’origine ; les réactions restent, en attendant l’accord sur la compensation V2 des réactions.
5. **Changer de type** toujours possible : réactions et étiquettes que le nouveau type ne porte pas s’en vont, après un message. L’annulation rend les étiquettes, pas les réactions ; le message le dit.
6. **Groupe** : « Dissocier » toujours présent. **Clic droit** : « Exporter » mène à la fenêtre du lot 35.
7. **Texte** : tailles jusqu’à 256 ; dégradé en bas d’une note qui déborde, avec « Taille automatique » dans la barre ; fond de couleur derrière quelques mots.
8. **Post-it** : zoomer sur la note, montrer le dernier éditeur, aussi dans le CSV ; icône de réaction au survol. **X maintenu** agrandit l’objet survolé sur place, légèrement transparent. **Opacité** dans le panneau des couleurs, pour le fond et le contour.

**Dans le code.** Verrous : `src/object-bar/LockControl.tsx`, `src/use-lock-level.ts`, `changeBoardLocks` (`src/App.tsx`, 13 887) ; sélection verrouillée : une commande du serveur qui déverrouille, agit et reverrouille dans une transaction. Type : refus dans `requirePortableNoteForConversion` (`server/store.mjs`, 3 835) ; la base efface les réactions dès que l’objet n’est plus un post-it (`server/sticky-reactions.mjs`, 18). Vider : `server/sticky-clear.mjs`. « Dissocier » : `grouping` (`src/App.tsx`, 14 903) compare par identité, cause probable à confirmer par un test. Taille : `server/validation.mjs` (178 et 840). Surlignage : `runStyleKeys` (`server/board-rich-text.mjs`, 15). Opacité : l’objet a déjà `opacity`. Drapeau de `snapshot` pour la taille au-delà de 128 et le surlignage, que la version précédente refuse. Version longue : `git show c27b175b:specs/018-experience-mural/lots/23-barre-menus-verrous.md`.

**À confirmer par le propriétaire.** Deux niveaux de verrou sur tout objet : aujourd’hui post-it, textes et ellipses hors d’une zone ; `sqlite-v3`, désactivé, n’ajoute que les rectangles.

**Décisions prises en autonomie.**
- Cadenas visible en permanence. Écarté : au survol. Sans marque, on croit à une panne.
- « Taille automatique » proposée quand le texte déborde. Écarté : agrandir la note. La taille choisie reste celle de la personne.

**Vérifier.** Verrous : membre, animateur, lecteur, visiteur, un refus testé côté serveur par action ; une personne déverrouille pendant l’action. Croquis, vidage, type : annuler, rétablir ; note en cours de vote ou privée. Taille 256 et surlignage : tous les exports, retour à la version précédente. Groupe déplacé puis dissocié, à deux navigateurs. 390 px, clavier. Relecture par `enterprise-reviewer`, et `enterprise-security-reviewer` pour le point 2.

**Résultat.** À remplir par la sous-session.
