# Lot 21 · Taper, tirer, glisser : les gestes de base

**But.** Les gestes que toute personne habituée à Mural fait dans la première minute, et qui ne marchent pas dans Canevif. À lancer en premier parmi les nouveaux lots, après le [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente.

**Référence publique.** [Formes](https://support.mural.co/s/article/working-with-shapes) : on clique la forme et on écrit. [Notes de 2025](https://www.mural.co/blog/product-release-notes-2025) : frappe dans un objet sélectionné (16/09), sélection ou groupe tiré par le vide (07/10 et 16/12), objet tiré depuis la barre de gauche (28/05), zoom centré sur la sélection (09/12). [Repères d’alignement](https://support.mural.co/s/article/override-auto-alignment-lines) : actifs d’office, Ctrl les suspend. [Post-it](https://support.mural.co/s/article/add-a-sticky-note) : double-clic puis Tab en ajoute un du même type. [Zones](https://support.mural.co/s/article/create-a-new-area) · [Raccourcis](https://support.mural.co/s/article/keyboard-shortcuts) : les seules lettres sans modificateur sont D, H, Z et X, plus C d’après les notes.

**État vu**, 1440 px.

- Post-it, rectangle, carré ou cercle sélectionné, on tape « note » : rien ne s’écrit, l’outil passe à la main, au texte, puis à la gomme. Après avoir posé un carré, « Dans la forme » a créé un post-it parasite contenant « la forme ».
- Zone neuve, par clic ou par glisser : même effet, le titre reste « Zone ». Un tableau neuf n’accepte pas non plus la frappe.
- Deux post-it sélectionnés, ou groupés : tirer entre les deux désélectionne et trace un cadre ; rien ne bouge.
- Tirer « Post-it » de la barre vers le tableau ne crée rien.
- Un post-it lâché à 3 px de l’alignement de son voisin y reste, sans aucune ligne : les repères sont coupés d’office, et leur réglage se trouve dans le menu du titre, Affichage, Apparence.
- Alt+glisser sur une zone, une image, un tableau, un dessin, une ligne ou une carte mentale ne copie rien et déplace l’original.
- Double-clic sur un post-it déjà écrit, puis Tab : le focus part vers la barre d’outils, aucune note n’est ajoutée.
- Objet sélectionné en haut à droite, trois appuis sur « + » : il sort de l’écran.

## À livrer

1. **Taper écrit.** Un seul objet qui porte du texte est sélectionné, déverrouillé, avec le droit de modifier : le premier caractère ouvre la saisie et s’ajoute au bout du texte. Post-it, forme, texte, titre, nœud de carte mentale ; pour une zone, son titre. Lettres accentuées, touches mortes (« ê », « ë »), chiffres, ponctuation et caractères AltGr compris. Une seule annulation rend le texte d’avant. Espace, Entrée, Suppr, Échap et flèches gardent leur rôle.
2. **Aussitôt posé, aussitôt écrit.** Une forme, une zone ou un tableau qu’on vient de poser prend la frappe sans autre clic. Zone : le nom proposé est remplacé dès la première lettre. Tableau : la première cellule reçoit le texte.
3. **Les lettres ne changent d’outil que si rien n’est sélectionné.** Avec une sélection, V, N, T, R, O, L, P, F, E, `/`, `0` et `,` ne font plus rien, sauf écrire dans le cas 1. Même règle pour D, H et C maintenus. `+` et `-` gardent le zoom, comme chez Mural.
4. **Tirer par le vide.** Un appui dans le vide, à l’intérieur du cadre d’une sélection de plusieurs objets ou d’un groupe, déplace l’ensemble. Il passe avant la zone placée dessous. Sans mouvement, le clic désélectionne comme aujourd’hui. Repères, accrochage à la grille, Alt pour dupliquer et Maj pour l’axe suivent le déplacement ordinaire. Objets verrouillés : immobiles.
5. **Glisser depuis la barre.** Post-it, Texte, Formes, Icônes, Tableaux et zones, Carte mentale : tirer le bouton pose le dernier choix du panneau, là où on lâche, avec le même aperçu que depuis le panneau. Au premier usage : post-it carré jaune, titre, rectangle, ampoule, zone libre, carte à un nœud. Un clic simple ouvre toujours le panneau.
6. **Repères d’alignement actifs d’office**, pour tout le monde. Le réglage reste, et Ctrl les suspend pendant le geste.
7. **Alt+glisser copie tout ce qui se copie.** Si la copie est refusée, l’original ne bouge pas et un message le dit.
8. **Tab après un double-clic** ajoute la note suivante, même quand le texte ouvert est entièrement sélectionné ; ce texte ne change pas.
9. **« + » et « − » zooment autour de la sélection**, au clavier comme par les boutons ; autour du centre de la vue s’il n’y en a pas.

## Où dans le code

- Cause du point 1 : `shortcuts` dans `src/App.tsx` (vers la ligne 11 464) cherche la lettre dans `commandTools` même quand un objet est sélectionné. Le retour anticipé se place là, et avant `c`, `d`, `n` dans `handleKeyDown` de `src/Canvas.tsx` (vers 7 443).
- Ouvrir la saisie : `beginEditing` (`src/Canvas.tsx`, 5 280) sur `keydown`, éditeur monté et focalisé dans le même appel, sans annuler l’événement : le navigateur écrit alors lui-même le caractère, touches mortes et saisie composée comprises. À prouver par un essai avant de généraliser ; sinon passer le caractère à l’éditeur.
- Tirer par le vide : branche sans cible de l’appui (`src/Canvas.tsx`, 6 797), avant `areaAt`. `prepareMove(…, { background: true })` existe déjà pour les zones.
- Glisser : `usePlacementDrag` (`src/use-placement-drag.ts`) sert à tous les panneaux ; `ToolButton` (`src/board-shell/BoardToolbar.tsx`, 20) n’a qu’un `onClick`. Le dernier choix de chaque panneau remonte dans `src/App.tsx`.
- Repères : `defaultGridPreferences` et `normalizePreferences` (`src/grid-settings.ts`), `alignmentForSelection` (`src/Canvas.tsx`, 6 360).
- Alt+glisser : `prepareObjectDragCopy` (`src/App.tsx`, 10 666) et, côté serveur, `isDragCopySource` (`server/note-drag.mjs`, 5), qui n’accepte que post-it, formes et textes. Aucune donnée nouvelle ; drapeau dans `snapshot` pour l’ancien serveur.
- Tab : `src/Canvas.tsx`, 8 193 à 8 205. Zoom : `command('in')` et le calcul du centre (`src/Canvas.tsx`, 3 991).
- Une centaine d’appuis sur une lettre seule dans `tests/browser` : ajouter Échap avant la lettre quand le test garde une sélection. Ne supprimer aucun test.

Mêmes fichiers que les lots 22, 24 et 28 : ne pas les mener en même temps dans `src/Canvas.tsx`.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| La frappe s’ajoute au bout du texte | Remplacer tout le texte | L’aide ne le précise pas pour un objet déjà rempli. Ajouter ne détruit rien. |
| Garder les lettres quand rien n’est sélectionné | Les supprimer, comme chez Mural | Elles ne gênent plus aucun geste de Mural et servent déjà ici. |
| D, H et C écrivent aussi quand un objet est sélectionné | Leur garder la priorité | Une lettre qui n’écrirait pas au milieu d’un mot serait le même défaut. Échap libère l’objet, et la barre garde ces outils. |
| Le clic sans mouvement dans le vide désélectionne | Garder la sélection | Comportement actuel, et moyen habituel de sortir d’une sélection. |
| Les repères reviennent aussi chez ceux dont la préférence enregistrée dit « non » | Garder leur préférence | Elle vaut « non » sans que personne l’ait choisie, dès qu’un autre réglage de grille a été touché. Un nouveau nom de réglage règle le cas. |
| Premier choix de chaque bouton fixé ci-dessus | Ouvrir le panneau tant que rien n’a été choisi | Un geste qui marche dès la première fois. |

## Vérifier

- Taper « Écoute à 100 %, ça marche ? » sur chaque type d’objet sélectionné, vide puis rempli, puis « ê », « ñ », « @ », « € ». Saisie composée simulée par `Input.imeSetComposition`. Annuler une fois.
- Objet verrouillé, lecteur, commentateur, manche privée, objet que quelqu’un d’autre est en train d’écrire : rien ne s’écrit et aucun outil ne change.
- Visiteur : mêmes gestes sur ce qu’il a le droit de modifier.
- Tirer par le vide : deux notes, un groupe, une sélection dans une zone, une sélection qui contient un objet verrouillé, une zone en grille ; à la souris, au stylet, au doigt. Clic simple au même endroit.
- Repères : compte neuf, compte avec d’anciens réglages de grille, Ctrl pendant le geste, sélection multiple.
- Alt+glisser : un essai par type, dans une zone et hors zone, avec un objet verrouillé, puis annuler.
- Glisser chacun des six boutons, lâcher hors du canevas, Échap pendant le glisser, outil masqué par l’animation, 390 px.
- Les tests existants des panneaux, du laser, du connecteur temporaire et du stylo restent verts. Écrans regardés. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
