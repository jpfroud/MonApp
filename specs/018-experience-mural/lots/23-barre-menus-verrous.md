# Lot 23 · Barre d’objet, menus et verrous

**But.** Finir ce qui se fait sur un objet choisi : lien, verrou, croquis, vidage, type, taille et couleur. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Après les lots 13 et 16, qui touchent les post-it.

**Zone.** `src/object-bar/`, `contextActions` et `canvasContextActions` dans `src/App.tsx`, dessin du lien et du cadenas dans `src/Canvas.tsx`. En parallèle de tous les lots sauf 13, 16 et 22, qui touchent les mêmes menus.

**Référence publique.** [Lien sur un objet](https://support.mural.co/s/article/link-an-object) : un bouton en bas à droite de l’objet, qui ouvre une nouvelle fenêtre. [Verrouiller](https://support.mural.co/s/article/lock-and-unlock-objects) : le cadenas reprend le dernier niveau choisi et paraît en bas à droite de l’objet ; « Tout déverrouiller » au clic droit sur un objet verrouillé. [Agir sur des objets verrouillés](https://support.mural.co/s/article/select-and-edit-objects-even-if-they-re-locked) : déverrouiller, ranger dans une zone, ajouter au plan, supprimer ; l’animateur peut aussi déplacer, dupliquer et changer le style. [Croquis](https://support.mural.co/s/article/draw-on-a-sticky-note) : changer de mode efface l’ancien contenu. [Vider](https://support.mural.co/s/article/delete-a-sticky-note) : réactions et taille comprises. [Réagir](https://support.mural.co/s/article/React-to-a-sticky-note) : l’icône paraît au survol de la note ; changer de type retire les réactions.

**État vu**, 1440 px.

- Lien d’objet : aucune marque sur l’objet. « Ouvrir le lien associé » paraît en bas de l’écran, seulement si l’objet est choisi. `exemple.fr/video` est refusé, alors qu’un lien de texte l’accepte.
- Le cadenas n’est visible que sur l’objet choisi. Après « Seuls les animateurs » sur une note, un clic sur le cadenas de la suivante applique « Tout membre ». Avec des objets verrouillés, choisis par Ctrl+Maj+glisser : ni supprimer, ni plan, ni zone ; Suppr et glisser ne font rien et ne disent rien.
- Clic droit dans le vide : aucun téléchargement.
- Croquis : texte et dessin se superposent, le menu redit « Passer au croquis », le crayon ne revient pas dans la barre, la vue reste à 400 %.
- Vider : la réaction, la taille 12 et le gras restent. Changer le type d’un post-it qui a une réaction ou une étiquette : refusé.
- « Dissocier » manque au menu d’un groupe qu’on vient de déplacer, jusqu’au rechargement (trois fois). Ctrl+Maj+G marche.
- Taille de texte limitée à 128. À 60 dans une note de 160, le texte est coupé sans aucun signe.

## À livrer

1. **Lien visible.** Un bouton en bas à droite de l’objet, pour tous, lecteurs compris. Clic : nouvelle fenêtre. Le survol montre l’adresse. Une adresse sans `https://` est complétée. Un lien vers un objet ou un tableau de Canevif emploie le même bouton et ouvre sur place. Sur une image ou une icône, le double-clic l’ouvre aussi.
2. **Verrous.** Le cadenas reprend le dernier niveau employé, par personne. Il se voit en bas à droite de tout objet verrouillé, sans le choisir. « Tout déverrouiller » au clic droit sur un objet verrouillé, pour tous les types. Un geste refusé sur un objet verrouillé le dit une fois, avec « Déverrouiller » à côté.
3. **Agir sur une sélection verrouillée.** Clic droit : déverrouiller, ranger dans une zone, ajouter au plan, supprimer. L’animateur peut en plus déplacer, dupliquer et mettre en forme. Les droits du verrou restent vérifiés par le serveur.
4. **Clic droit dans le vide.** « Télécharger » : image, PDF, post-it en CSV.
5. **Croquis.** Passer au croquis efface le texte, revenir au texte efface le dessin : on prévient une fois, et une annulation rend tout. Le menu dit « Revenir au texte ». Crayon et gomme reparaissent quand on choisit la note. En sortant, la vue revient où elle était.
6. **Vider et changer de type.** Vider remet la taille et le style d’origine ; les réactions relèvent du lot 12. Changer de type est toujours possible : les réactions et les étiquettes que le nouveau type ne porte pas s’en vont, avec un message, et une annulation les rend.
7. **Groupe.** « Dissocier » est toujours présent sur un groupe.
8. **Texte.** Tailles jusqu’à 256. Un texte qui dépasse d’une note se signale par un dégradé en bas, et la barre propose « Taille automatique ».
9. **Survol.** Une étiquette ou un état survolé montre son texte entier.
10. **Barre du post-it.** Deux icônes de plus : zoomer sur la note, montrer ou masquer le dernier éditeur. L’export CSV gagne la colonne du dernier éditeur. L’icône de réaction paraît aussi au survol d’une note, sans la choisir.
11. **Couleur.** Opacité dans le panneau des couleurs, pour les remplissages et les contours. Titres et citations Markdown collés mis en forme.

## Où dans le code

- Lien : `linkUrl` n’est jamais dessiné dans `src/Canvas.tsx`. `ObjectDestinationLink` (`src/ObjectDestination.tsx`, 6), `normalizeObjectLink` (`server/object-link.mjs`, 7) ; compléter l’adresse avant l’envoi suffit.
- Verrous : `src/object-bar/LockControl.tsx`, `src/use-lock-level.ts`, `contextActions` (`src/App.tsx`, 14 842). « Tout déverrouiller » : `changeBoardLocks` (13 887) traite déjà tous les types depuis le menu Animer. `server/sticky-unlock-all.mjs` ne connaît que les post-it.
- Sélection verrouillée : le serveur refuse par `object_locked` (`server/store.mjs`). Une commande « déverrouiller, agir, reverrouiller » dans une même transaction garde une seule règle.
- Croquis : `openCanvasStickySketch` et le menu (`src/App.tsx`, 14 936). Vider : `src/sticky-clear.ts`, `server/sticky-clear.mjs`. Type : refus dans `server/store.mjs` (3 838 et 3 840).
- « Dissocier » : `grouping` (`src/App.tsx`, 14 903) compare les objets par identité, ce qui échoue après une mise à jour ; cause probable, à confirmer par un test qui échoue d’abord.
- Taille : `src/object-bar/FontSizeControl.tsx`, `server/validation.mjs` (178 et 840), `server/visitor-note-operations.mjs` (69).
- Opacité : `src/object-bar/ColorEditor.tsx` et `ColorPanel.tsx`. `server/account-color-palette.mjs` (6) n’accepte que six chiffres : y garder la couleur, et l’opacité sur l’objet, dont le champ `opacity` existe.
- Dernier éditeur : `server/note-last-editor.mjs` le donne déjà ; CSV dans `src/board-text-csv.ts` (67).

Aucune colonne nouvelle. Une taille entre 129 et 256 serait refusée à l’écriture par la version précédente : l’annoncer par un drapeau de `snapshot`, et vérifier qu’elle lit bien un tableau qui en contient.

## Hors de ce lot

**Deux niveaux de verrou sur tout objet.** Aujourd’hui, seuls les post-it, textes et ellipses hors d’une zone les ont ; `sqlite-v3`, désactivé, n’ajoute que les rectangles. L’étendre change un contrat de données dont l’activation appartient au propriétaire. Noté dans le relevé.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Cadenas visible en permanence, petit et gris | Au survol ; seulement quand l’objet est choisi | L’aide dit qu’il « paraît » une fois l’objet verrouillé. Sans marque, on croit à une panne. |
| Lien sur tous les objets qui l’acceptent déjà | Le retirer des formes, comme chez Mural | Rien à enlever : la fonction en plus ne gêne pas. |
| Prévenir une fois avant d’effacer un texte par le croquis | Effacer sans rien dire ; superposer | Même résultat que Mural, sans perte surprise. |
| « Taille automatique » proposée quand le texte déborde | Agrandir la note | La taille choisie par la personne reste la sienne. |

## Vérifier

- Lien : chaque type d’objet, zoom de 10 à 400 %, objet tourné, dans une zone, verrouillé ; lecteur et visiteur ; adresses `javascript:`, `data:` et sans protocole refusées ou complétées comme prévu ; `rel` et nouvelle fenêtre sûrs.
- Verrous : membre, animateur, lecteur, visiteur ; un test négatif côté serveur par action ; deux personnes, dont l’une déverrouille pendant l’action.
- Croquis, vidage, type : annulation et rétablissement, réactions et étiquettes rendues, note en cours de vote ou privée.
- Taille 256 : création, export PNG, SVG et PDF, retour à la version précédente.
- Groupe déplacé puis dissocié, à deux navigateurs.
- 390 px : lien et cadenas se touchent sans gêner la sélection. Écrans regardés. Relecture par `enterprise-reviewer`, et `enterprise-security-reviewer` pour les points 1 et 3.

**Résultat.** À remplir par la sous-session.
