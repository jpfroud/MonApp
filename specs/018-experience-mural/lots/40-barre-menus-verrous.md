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

- « Dernier niveau employé » : gardé par compte dans le navigateur, et seul le bouton cadenas le reprend. Ctrl+Maj+L, annoncé « Tout membre peut déverrouiller », pose toujours ce niveau. Retour : `src/object-bar/last-lock-level.ts`.
- « Tout déverrouiller » agit tout de suite, sans fenêtre, comme dans Mural. Écarté : une confirmation. L’annulation rend les verrous, en plusieurs étapes au-delà de 32 objets réservés aux animateurs. L’ancienne commande « Déverrouiller tous les post-it » reste sur le fond.
- Une personne qui n’anime pas envoie chaque déverrouillage à part : le serveur refuse les verrous réservés aux animateurs et libère les autres. Écarté : un lot, refusé en entier pour un seul verrou réservé.
- Cadenas masqué pour qui ne peut pas modifier, pendant une présentation, et sur un objet de moins de 44 px à l’écran.
- Réactions : la confirmation vient avant, puisqu’elles ne reviennent pas. Étiquettes : un message après, puisque l’annulation les rend.
- Un objet du vote en cours ne prend pas un type que ce vote exclut : ses voix seraient perdues. Le serveur refuse (`object_conversion_voting_open`) et le message dit de terminer le vote.
- Annuler un changement de type que le serveur refuse retire cette étape de l’historique. Écarté : la garder, ce qui bloquait les étapes précédentes.

**Résultat (première tranche).** Points 1 et 5 livrés, point 6 vérifié. Restent les points 2, 3, 4, 7 et 8.

- **Fenêtres.** Constaté : un `autoFocus` dans `Dialog` restait sans effet, car React donnait le focus avant l’ouverture ; la fenêtre s’ouvrait sur « Fermer ». Corrigé une fois dans `src/ui.tsx` pour toutes les fenêtres. `initialFocus` marche comme avant. Essai commun : `tests/browser/dialog-first-field.spec.mjs`, douze fenêtres ouvertes deux fois ; il échoue avec l’ancien `Dialog`. Les autres fenêtres passent par le même composant sans essai propre.
- **Verrous.** Cadenas gris sur tout objet verrouillé ; « Tout déverrouiller » au clic droit, sur un objet verrouillé ou sur le fond ; glisser, supprimer ou ouvrir pour écrire dit que l’objet est verrouillé et propose « Déverrouiller » ; le cadenas reprend le dernier niveau. Essai : `tests/browser/locked-objects.spec.mjs`.
- **Régression corrigée.** Depuis le lot 24 (`latestLockToggle`), le cadenas verrouillait une note qu’un collègue modifiait pendant l’appui ; `sticky-quick-actions:132` échouait déjà sur la branche distante. Un objet seul, sans changement en attente, garde de nouveau l’état de l’appui. Le cas du lot 24 (déplacement confirmé pendant l’appui) reste couvert par `slow-results`.
- **Changer de type.** Un post-it étiqueté ou qui porte des réactions change de type. Champ `releases` de la conversion, drapeau `noteConversionReleases` ; sans ce champ, le serveur refuse comme avant. Essais : `tests/browser/note-type-change.spec.mjs`, `tests/product/object-conversion.test.mjs`.
- **« Dissocier »** était déjà présent après un déplacement ; un essai le garde. « Télécharger » mène déjà à la fenêtre du lot 35 : sur le fond directement, sur une sélection par « Autres formats ».
- **Relecture de sécurité** (`enterprise-security-reviewer`) : aucun point bloquant, deux importants (vote en cours, annulation bloquée) et cinq mineurs. Les deux importants et trois mineurs sont corrigés, avec un essai pour chacun des deux importants ; ces corrections n’ont pas été relues à leur tour.

**Limites.** Un post-it avec un croquis, une conversation d’invités, le badge du dernier éditeur, un jeton de notes actif ou une liaison d’invité ne change toujours pas de type ; le message dit lequel. Annuler un tel changement d’étiquettes demande ce serveur : la version précédente le refuse, sans rien perdre. Les flèches sur un objet verrouillé déplacent la vue, sans message. Le cadenas pose « Tout membre » sans le dire quand l’objet n’accepte pas le niveau réservé aux animateurs. Au-delà de 200 objets déverrouillés à part, il faut plusieurs annulations.

**Reprise.**
- Point 4 : `server/sticky-clear.mjs` exige exactement trois champs par opération et cinq par post-it. Ajouter la taille et le style demande un champ facultatif du lot, gardé pour la restauration, et un drapeau. Une note d’une zone en grille garde sa taille.
- Point 3 : `openCanvasStickySketch` et `saveStickySketch` (`src/App.tsx`). Texte et croquis passent aujourd’hui par deux commandes différentes ; les effacer ensemble en une annulation demande une commande commune.
- Point 2 : commande du serveur à écrire, avec relecture de sécurité. Prévenir la session du lot 32.
- Points 7 et 8 : non commencés.
