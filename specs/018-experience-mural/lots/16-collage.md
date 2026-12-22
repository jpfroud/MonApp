# Lot 16 · Collage de texte et taille automatique

**But.** Coller plusieurs lignes comme dans Mural. Tâche T31. En premier après le lot 04.

**Demande.** Le propriétaire, 22 décembre 2026, avec deux captures de Mural : « dans mural si je colle ce texte, ça va me créer automatiquement plusieurs post-its y aura cette fonctionnalité aussi ? »

**Ce que montrent ses captures.**

- Coller trois lignes ouvre une fenêtre centrée sur fond assombri, « Paste options », « Choose how to format your content ». Cinq cartes illustrées côte à côte, chacune avec son bouton : tableau dynamique (avec l’interrupteur « première ligne comme en-têtes »), tableau, post-it, paragraphes, un seul paragraphe. Une croix ferme.
- « Coller en post-it » crée une note carrée jaune par ligne, deux puis une, espacées régulièrement, toutes sélectionnées, barre d’objet ouverte sur « Auto ».
- Les trois notes ont **la même taille de texte**, même « Et de 3 », très court. La hauteur d’une ligne vaut environ un cinquième du côté de la note.
- Un petit bouton flottant apparaît au coin bas droit de la sélection après le collage. Troisième capture du propriétaire : un clic ouvre « Single paragraph », « Multiple sticky notes », « Multiple paragraphs ». Il sert donc à changer de forme après coup, sans recoller. Non visible sur la capture : quand il disparaît, et ce que devient une note modifiée entre-temps.
- Poignées aux quatre coins de la sélection entière, pas sur chaque note ; cadre pointillé collé aux notes. Entre les notes, de fins traits bleus marquent les intervalles, horizontal et vertical.

**État vu par la session parente**, même texte, 1440 px. Un menu de texte s’ouvre près du pointeur : « Coller en grille », « Un post-it par ligne », « Paragraphes séparés », « Un bloc de texte », plus « Un post-it par cellule » pour des cellules (`src/external-board-paste.ts`, `src/App.tsx`, vers « Coller en grille »). « Un post-it par ligne » donne la même disposition, avec les notes sélectionnées. Mais chaque note agrandit son texte jusqu’à la remplir : trois tailles différentes, « Et de 3 » étant environ deux fois plus gros que chez Mural.

## À livrer

1. **Fenêtre de collage** illustrée, avec des dessins originaux : post-it, tableau, paragraphes, un seul bloc, et un post-it par cellule quand le texte a des colonnes. Interrupteur « première ligne comme en-têtes » pour le tableau, si le modèle le permet sans changement de schéma ; sinon l’inscrire comme écart. Clavier, Échap, retour du focus, 390 px. Une seule annulation retire tout.
2. **Bouton « Changer le collage »** au coin de la sélection, juste après le collage : un paragraphe, plusieurs post-it, plusieurs paragraphes. Il remplace les objets collés à la même place et les sélectionne ; une annulation rend la forme précédente. Il reste après un simple réglage d’espacement, comme dans la vidéo. Il disparaît dès que le texte ou le style d’un objet collé change, par soi ou par un autre, ou que la sélection change, pour ne rien écraser. Accessible au clavier et au doigt. Sans le texte d’origine envoyé ailleurs que dans les objets.
3. **Sélection multiple** : poignées aux coins de l’ensemble seulement. Aujourd’hui, Canevif en met quatre par note.
   **Régler l’espacement à la souris** (vidéo du propriétaire, 22 décembre 2026, regardée image par image) :
   - un trait bleu au milieu de chaque intervalle, entre deux colonnes et entre deux rangées ; au survol, le pointeur devient une double flèche ;
   - pendant le glissement, tout l’intervalle se remplit de bleu clair sur la hauteur ou la largeur de la sélection, une pastille près du pointeur donne la valeur (24, 48, 96, 120 et 144 relevés, donc par pas de 24) ; le trait et les poignées suivent ;
   - la première colonne ou rangée reste en place, les suivantes s’écartent ou se rapprochent ; tailles et textes ne changent pas ; les deux directions se règlent séparément.
   À livrer aussi : toutes les colonnes ou rangées prennent le même écart, un seul geste à annuler, Échap rend l’état de départ, au doigt et au clavier. À décider et à écrire, la vidéo ne le montre pas : sélection non alignée en grille (ne pas afficher les traits), écart minimal, objets verrouillés ou de tailles différentes, sélection de plus de deux colonnes.
4. **Taille automatique plafonnée** : un texte court n’enfle plus au-delà d’un rapport constant avec le côté de la note ; un texte long rétrécit comme aujourd’hui. Vaut pour toutes les notes, pas seulement collées. Une taille choisie à la main ne change pas. Dire dans la fiche l’effet sur les tableaux existants. Même rendu au canevas, en saisie, dans les miniatures, chez les visiteurs et dans les exports.
5. Garder le comportement des cellules Excel, du mode privé et des limites de taille.

**Vérifier.** Le texte exact de la capture, puis 1, 10 et 50 lignes, des lignes vides, des colonnes. Écrans à 1440 et 390 px, comparés à la description ci-dessus. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
