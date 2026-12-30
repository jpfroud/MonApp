# Lot 142 · T165 — Ce qui surprendrait une personne habituée à Mural (1.0.8)

**But.** Jouer chaque geste sur la 1.0.7, le comparer à la [documentation publique de Mural](../reference-mural.md), classer les écarts par fréquence et par surprise, corriger les petits et les moyens.

**État.** Les trois tours sont faits. La CI de la PR 22 fait foi pour les suites entières ; le lot 143 la suit.

## Comment

Une centaine de gestes joués dans Chromium, à 1440 et 390 px. Seize pages de l’aide publique relues le 30 décembre 2026 ; six ont disparu (`customize-sticky-notes`, `using-mural-on-a-mobile-device`, `react-to-a-sticky-note`, `mind-maps`, `add-a-table`, `add-content-to-your-table`) : pour elles, le relevé du 22 décembre sert encore. Aucune connexion à Mural.

**Conformes, sans rien changer** : post-it (double-clic, Tab, couleur et forme voisines), sélection et lasso, déplacement droit avec Maj, copie avec Alt, alignement, rangement, zones et grilles, connecteurs et segments, verrous, recherche, commentaires, minuteur, vote, mode privé, croquis, mode concentration, raccourcis du clavier et du lecteur d’écran.

## Corrigé

| Écart | Mural | Canevif 1.0.8 | Essai, rouge sur la 1.0.7 |
|---|---|---|---|
| Clic droit : première ligne encadrée de vert, même pendant le survol d’une autre | Menu simple | Aucune ligne encadrée ; la première flèche choisit. Au clavier, inchangé | `familiar-gestures`, `canvas-context-menu` |
| Le planificateur ouvre un volet qui le couvre | L’objet et sa barre | Aucun volet ; « Titre et colonnes » dans la barre | `familiar-gestures`, `planner-panel` |
| Étiquette seule étirée sur toute la note | Une pastille | Largeur du nom, à l’écran et dans les exports | `tag-chips.test` |
| `T` pose un texte de 23, « Paragraphe » de 46 | Une seule taille | 46 partout, cliqué ou tiré | `familiar-gestures` |
| Un paragraphe ajouté grandit sur le titre voisin | — | Il cherche une place de trois lignes | `familiar-gestures` |
| Infobulle coupée par la barre du haut ; en fenêtre étroite, elle couvre les outils | Bulle entière | Dessous contre le haut, au-dessus en bas | `familiar-gestures` |
| Un volet couvre l’objet choisi | — | La vue glisse du strict nécessaire, puis revient quand il se ferme | `familiar-gestures`, à 1300 px |
| Un message d’avant reste sur la présentation | — | Effacé au départ | `familiar-gestures` |
| `Ctrl+Alt+C` colle un connecteur à la ligne d’avant | — | Place à côté | `familiar-gestures` |
| Image, icône, ligne ou connecteur : « PowerPoint modifiable » refusé | — | Repris, voir ci-dessous | `board-pptx-editable-scene.test`, `presentation-pptx-editable-endpoint.test`, `familiar-gestures` |

## « PowerPoint modifiable »

- Le serveur dit quels objets sortent et où ils sont, si la page l’annonce (`X-Canevif-Pptx-Media`). Il n’envoie jamais les octets d’une image : la page les a déjà. Une page plus ancienne garde son refus.
- Trait droit et coude à trois segments : connecteurs de PowerPoint, attachés à leurs objets quand le bout est au milieu d’un côté. Courbe et autres tracés : dessin fidèle, non attaché.
- PNG et JPEG tels quels ; GIF, WebP et AVIF en JPEG, ou en PNG s’ils ont de la transparence. Une image posée deux fois n’est enregistrée qu’une fois ; 24 Mio au plus.
- Écarts : une barre au bout d’un trait disparaît, une pointe creuse devient pleine, un coude n’est plus arrondi. Une icône est une image, pas un tracé.
- Fichier d’essai ouvert par LibreOffice et relu par `python-pptx` : même dessin que le tableau. **Jamais ouvert dans PowerPoint.**

## Vérifié, sans changement

- « Tout déverrouiller » est au clic droit dès qu’un autre objet est verrouillé.
- `Ctrl+Maj+clic` sur un objet verrouillé le choisit ; qui anime peut alors le déplacer, et la page le dit.
- Le nom du dernier éditeur grossit avec le zoom comme l’objet qui le porte.

## Décidé par le pilotage, 30 décembre 2026

| Écart proposé | Décision | Essai |
|---|---|---|
| `Ctrl+D` cachait le voisin de droite | La copie saute la place occupée : trois pas à droite, sinon dessous. Un trait, une zone ou un fond ne l’écarte pas. Une zone ne s’écarte que d’une autre zone, car elle se dessine sous les objets | `table-style.test`, `duplicate-beside`, `familiar-gestures` |
| Texte collé en 23 | 46, titres à 64, 57 et 51. Plusieurs lignes ou cellules restent des post-it par défaut. S’il ne tient pas dans sa zone, ou pour un long document en blocs, la moitié. Les textes déjà posés ne changent pas | `external-board-paste.test`, `styled-paste`, `visitor-tools` |
| Clic sur un point de connexion | Le nouvel objet s’ouvre, curseur visible ; à la souris seulement, le clavier d’un téléphone couvrirait la suite | `familiar-gestures` |
| Zone posée d’un clic à cheval (A-55.5) | Tient : l’aide de Mural ne dit pas où elle tombe | |
| Nouveau tableau (A-36.2) | Tient : l’aide de Mural demande aussi le nom et l’emplacement d’abord | |
| Fin de vote confirmée à un ou deux votants | Tient, choix du propriétaire | |

## À plusieurs et au toucher

Trois personnes, dont un téléphone émulé (Chromium) : suivre, être suivi, rassembler, commenter avec mention, minuteur, vote, pastille cliquée pour reprendre sa voix, mode privé, révélation ; glisser, pincer, appui long, post-it au téléphone. Conformes à l’aide de Mural, sauf :

| Écart | Suite | Essai |
|---|---|---|
| Tableau vide ouvert à plusieurs : le premier post-it de quelqu’un déplaçait la vue des autres | Elle ne bouge plus s’il est déjà en vue ; sinon elle le cadre, comme avant (A-25.6) | `familiar-gestures` |
| Au téléphone, « Participer » collé au texte de la bande | À droite, comme sur grand écran | Regardé, sans essai |
| L’invitation à voter dit « L’animation du tableau », pas le nom de la personne | Elle la nomme, décision du pilotage. Le signal du départ désigne un compte que la liste des présents montre déjà ; un visiteur reçoit le repère de sa propre liste. Rien n’est enregistré : après un rechargement ou une coupure, un membre retrouve la phrase d’avant | `familiar-gestures`, `visitor-presence.test` |
| Au téléphone, l’avis « Le suivi s’arrête » couvre un instant le minuteur et la bande | Il s’affiche dessous | Réglé en style, sans essai |

## Dernier tour : en anglais, au clavier, sur Firefox et WebKit

Mêmes gestes rejoués en anglais dans les trois moteurs, à 1440 et 390 px : notes, texte, menus, Actions, planificateur, tableau, zone, vote, minuteur, présentation, recherche. Aucun écart propre à un moteur ni à l’anglais. Deux au clavier :

| Écart | Suite | Essai |
|---|---|---|
| Un outil choisi dans « Actions » (zone, forme, tableau, ligne…) n’attendait qu’un clic | `Entrée` le pose au milieu de la vue, sans cacher un voisin ; le repère du bas le dit | `familiar-gestures` |
| `T` puis `Entrée` posait un titre, un clic un paragraphe | Un paragraphe aussi ; le titre est à une flèche | `familiar-gestures` |

## Relecture

`enterprise-reviewer`, lecture seule : **aucun bloquant**, quatre importants, quatre mineurs, tous corrigés avec leurs essais : libellé de connecteur au bord de la zone, photos trop lourdes en PNG (JPEG si opaques), vue qui sautait devant une très grande sélection, suivi interrompu par le volet, objet inconnu de la page, image au bord, texte au téléphone, essais trop proches du code.

Seconde, sur ces corrections et sur les décisions du pilotage : **aucun bloquant**, trois importants et trois mineurs, corrigés : forme tournée comparée à son cadre droit, limite de trois pas absente dans une zone, collage plus large qu’un téléphone, objet invisible compté par le serveur, essais trop indulgents. Le dernier, cadrage d’ouverture peut-être sauté, était réel : la CI l’a montré (`note-reading`, `note-type-change`, `canvas-sticky-sketch`). La vue ne reste en place que si le tableau était lu et vide.

Troisième, sur le dernier tour et les corrections d’après la seconde : **aucun bloquant**, un important et huit mineurs, corrigés : lanceur d’un vote oublié à la reconnexion, et jamais désigné s’il n’est pas présent ; flèches superposées, comme deux lignes chez un visiteur ; `Entrée` pendant un tracé ; outil lâché quand la pose est refusée. L’oubli à la reconnexion, `Entrée` pendant un tracé et la pose refusée n’ont pas d’essai propre.

## Décisions prises en autonomie

- **L’étiquette seule quitte le bandeau** : une seule façon de dessiner les étiquettes, au lieu de deux. Retour : `stickyTagChips`.
- **Le volet du planificateur sur demande** : la règle « jamais ouvert tout seul » de la [carte du code](../carte-du-code.md) passe avant le choix du lot 133.
- **Texte tiré avec l’outil** : même taille que cliqué ; seule la largeur suit le geste.
