# Lot 142 · T165 — Ce qui surprendrait une personne habituée à Mural (1.0.8)

**But.** Jouer chaque geste sur la 1.0.7, le comparer à la [documentation publique de Mural](../reference-mural.md), classer les écarts par fréquence et par surprise, corriger les petits et les moyens.

**État.** Première tranche faite. Reste ce que dit « Laissé ».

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
| Un volet couvre l’objet choisi | — | La vue glisse du strict nécessaire | `familiar-gestures`, à 1300 px |
| Un message d’avant reste sur la présentation | — | Effacé au départ | `familiar-gestures` |
| `Ctrl+Alt+C` colle un connecteur à la ligne d’avant | — | Place à côté | `familiar-gestures` |
| Image, icône, ligne ou connecteur : « PowerPoint modifiable » refusé | — | Repris, voir ci-dessous | `board-pptx-editable-scene.test`, `presentation-pptx-editable-endpoint.test`, `familiar-gestures` |

## « PowerPoint modifiable »

- Le serveur dit quels objets sortent et où ils sont, si la page l’annonce (`X-Canevif-Pptx-Media`). Il n’envoie jamais les octets d’une image : la page les a déjà. Une page plus ancienne garde son refus.
- Trait droit et coude à trois segments : connecteurs de PowerPoint, attachés à leurs objets quand le bout est au milieu d’un côté. Courbe et autres tracés : dessin fidèle, non attaché.
- PNG et JPEG tels quels ; GIF, WebP et AVIF en PNG. Une image posée deux fois n’est enregistrée qu’une fois ; 24 Mio au plus.
- Écarts : une barre au bout d’un trait disparaît, une pointe creuse devient pleine, un coude n’est plus arrondi. Une icône est une image, pas un tracé.
- Fichier d’essai ouvert par LibreOffice et relu par `python-pptx` : même dessin que le tableau. **Jamais ouvert dans PowerPoint.**

## Vérifié, sans changement

- « Tout déverrouiller » est au clic droit dès qu’un autre objet est verrouillé.
- `Ctrl+Maj+clic` sur un objet verrouillé le choisit ; qui anime peut alors le déplacer, et la page le dit.
- Le nom du dernier éditeur grossit avec le zoom comme l’objet qui le porte.

## Laissé, à décider

| Écart | Pourquoi |
|---|---|
| `Ctrl+D` pose la copie sur le voisin de droite et le cache | Règle choisie (« à droite, libre ou non ») ; sauter la place occupée changerait une habitude |
| Texte collé en taille 23, et non 46 | Un long texte collé deviendrait deux fois plus grand |
| Zone posée d’un clic à cheval sur des post-it | A-55.5 |
| Nouveau tableau : fenêtre avant l’ouverture | A-36.2 |
| Fin de vote confirmée à un ou deux votants | Le résultat montre alors le choix de chacun |

## Décisions prises en autonomie

- **L’étiquette seule quitte le bandeau** : une seule façon de dessiner les étiquettes, au lieu de deux. Retour : `stickyTagChips`.
- **Le volet du planificateur sur demande** : la règle « jamais ouvert tout seul » de la [carte du code](../carte-du-code.md) passe avant le choix du lot 133.
- **Texte tiré avec l’outil** : même taille que cliqué ; seule la largeur suit le geste.
