# Lot 67 · Retours sur la cinquième préversion

**But.** Corriger ce que le propriétaire relève en essayant la préversion `7d206f30`. Tâche T82. D’autres retours s’ajoutent ici à mesure qu’ils arrivent.

## Retour 1 · Une zone n’emporte pas une carte mentale

Ses mots : « Je viens de tester de mettre une zone que je mets par-dessus des post-it et ça absorbe bien les post-it et du coup elle se déplace avec. Mais lorsque j’ai essayé sur un mind map, ça bouge pas, ça l’absorbe pas. On peut pas mettre de mind map dans une zone et ensuite faire bouger cette zone, on dirait. »

Il précise ensuite la règle : « une zone doit pouvoir absorber n’importe quel élément. N’importe quel élément doit pouvoir se mettre à l’intérieur et déplacer avec. »

**Reproduit, et cause.** `areaScene` (`src/frame-layout.ts`) écartait de toute zone un objet portant `mindMapParentId`. Le serveur, lui, l’acceptait déjà : aucune règle n’y a changé, le schéma SQLite non plus.

**Corrigé.**

- Une carte mentale entière, nœuds, branches et libellés, compte pour un seul objet : la zone la prend si elle l’entoure en entier, l’emporte, et la rend d’un bloc. Vrai pour une zone dessinée, posée par-dessus, agrandie, ajoutée au clic droit, et pour une carte glissée dedans.
- Un nœud ajouté prend la zone de sa carte. Une branche rattachée à une autre carte passe dans la zone de celle-ci ; si le serveur refuse le rattachement, elle retrouve sa place et sa zone.
- Une branche se glisse toujours seule. Si la carte ne tient plus dans la zone, la carte entière en sort.
- « Zone parente », dans le volet des propriétés, range la carte entière et non le seul nœud choisi.

### Ce qu’une zone emporte

Relevé au navigateur, une zone posée puis une zone dessinée par-dessus un exemplaire de chaque type, puis déplacée. Même essai sur le code d’avant et sur le code corrigé.

| Objet sous la zone | Avant | Après |
|---|---|---|
| **Carte mentale** | reste sur place | **suit** |
| Post-it, texte, forme, objet tourné | suit | suit |
| Image, icône | suit | suit |
| Trait ou flèche libre, dessin, croquis de plusieurs traits | suit | suit |
| Connecteur attaché à un seul bout | suit | suit |
| Connecteur attaché à deux objets de la zone | suit ses objets | suit ses objets |
| Connecteur attaché à un objet du dehors | s’étire | s’étire |
| Tableau simple, tableau dynamique | suit | suit |
| Carte, document, code, graphique | suit | suit |
| Groupe | suit, d’un bloc | suit, d’un bloc |
| Autre zone libre et son contenu | suit | suit |
| Zone en grille et ses post-it, planificateur | suit | suit |
| Objet verrouillé posé sur le tableau | reste | reste |
| Objet verrouillé qui appartient déjà à la zone | suit | suit |

La vidéo n’a pas été posée au navigateur, faute de pièce jointe ; l’essai unitaire la couvre.

### La règle : tout, sauf raison écrite

Aucune liste de types admis : une zone libre prend tout ce qu’elle entoure en entier. Un essai lit les types dans `src/model.ts` et les passe un à un, verrouillés compris (`tests/product/area-gesture.test.mjs`) ; un type ajouté plus tard y passera sans qu’on y pense. Les exceptions :

| Exception | Raison |
|---|---|
| Connecteur attaché à deux objets | Il va où vont ses objets. Copié, exporté ou supprimé avec la zone quand les deux y sont. |
| Objet à cheval sur le bord | Règle de Mural, note du 7 octobre 2025 : dedans seulement s’il y est en entier. |
| Objet verrouillé posé sur le tableau | Règle de Mural : une zone agrandie par-dessus le prend ([note du 14 octobre 2025](https://www.mural.co/blog/product-release-notes-2025)) ; pour le ranger dans une zone neuve, il faut le déverrouiller ([aide](https://support.mural.co/en/articles/2113835-group-content-with-areas)) ou le choisir exprès. Une fois dedans, il suit. |
| Copie liée à un autre tableau | Sa place se règle à part ; elle n’a jamais de zone. |
| Plus de 600 objets, plus de 12 zones emboîtées | Limites du serveur ; la page le dit. |

**Zone en grille.** Même règle : tout y entre. Elle range les post-it et garde le reste dessous. Une carte mentale y compte pour un seul bloc, ses nœuds gardant leur disposition ; une zone libre y vient avec tout son contenu. Quand une rangée de post-it s’ajoute ou part, chaque bloc glisse entier. Un post-it peut passer de la grille à cette zone et revenir. Exceptions :

| Exception | Raison |
|---|---|
| Une autre grille, un planificateur, une zone libre qui en porte une | Une grille n’a jamais de zone parente : posée dans une autre, elle ne suivrait pas son rangement. Pour les réunir, les poser dans une zone libre. |
| Grille posée après coup sur une zone que tient une autre grille | Elle se voit au-dessus, mais reste sur le tableau et ne suit pas. |
| Trait posé sur les post-it | Il les annote et reste libre. |
| Objet plus large que la grille | Il reste sur le tableau ; la page le dit. |

## Décisions prises en autonomie

- **Une carte à cheval reste dehors, tout entière**, comme un groupe. Autre option : prendre les nœuds un par un, ce qui la couperait en deux au premier déplacement.
- **La zone libre ne grandit pas** quand un nœud ajouté dépasse : elle ne le fait pour aucun autre objet. Le nœud appartient quand même à la zone et la suit ; la carte n’en sort que si on la déplace elle-même dehors.
- **Une branche repliée compte** dans la taille de la carte. Le repli est propre à chaque personne : sans cela, la même carte serait dedans pour l’une et dehors pour l’autre.
- **Un objet verrouillé posé sur le tableau** reste pris seulement par une zone qu’on agrandit, règle du [lot 33](33-zones.md).

- **Une carte dont un nœud est resté sans zone** (zone verrouillée ou pleine, nœud qui dépasse chez un visiteur) appartient quand même à la zone des autres. Le nœud la rejoint au premier geste qui le permet.
- **Une carte répartie entre deux zones**, possible sur un ancien tableau, le reste : chaque zone emporte et supprime ses nœuds, pas ceux de l’autre.
- **Dans une grille, une branche se glisse seule**, sous les post-it et entre les côtés. La carte entière n’en sort que si son milieu en sort. Autre option : ranger les nœuds un par un, ce qui déferait la carte.
- **Une carte devenue plus large que sa grille y reste** quand un de ses nœuds bouge. Autre option : élargir la grille, ce qui déplacerait ses post-it.
- **Un post-it glissé dans une zone que tient la grille** garde sa place par rapport à cette zone, même si elle remonte dans le même geste.
- **« Zone seule » sur une zone que tient une grille** rend ses objets à la grille, mais ses post-it, et les groupes où il y en a, au tableau : l’ordre de la grille ne change que par un geste sur elle.
- **Un visiteur n’ajoute pas de nœud à une carte que tient une grille.** Il n’y déplace déjà rien ; le nœud resterait en arrière quand la carte glisse.
- **Un visiteur emporte une grille avec la zone libre qui la contient**, et de cette façon seulement : même pas, contenu entier, rien d’autre ne change. Il peut donc tracer une zone autour d’une grille puis déplacer le tout, comme un membre. Autre option : laisser la grille sur place, ce qui contredit la règle du propriétaire. Retour en arrière : ne plus annoncer `areaGrids` dans `server/visitor-links.mjs`.
- **« Supprimer la zone et son contenu » supprime la carte entière**, même un nœud qui dépasse. Une annulation la rend.

Retour en arrière : rétablir la condition sur `mindMapParentId` dans `areaScene`. Pour la grille seule, ne plus annoncer `gridAreaBlocks` dans `server/live.mjs` : la page reprend l’ancienne règle, et ce qui est déjà dans une grille y reste. Revenir à une version antérieure du serveur est autre chose : lu dans le code et non essayé, il refuserait ensuite les gestes sur une zone ou une carte rangée dans une grille.

## Résultat

Relecture indépendante : aucun point bloquant, quatre importants sur les cartes incomplètes, tous corrigés avec un essai.

**Contrôles**, 24 décembre 2026. Dix-sept parcours sur chaque moteur, membres et visiteurs, 1440 et 390 px : Chromium 144 essais, aucun échec ; Firefox un échec, WebKit sept, machine surchargée. Rejoués au calme, tous passent, sauf un pixel que l’essai lisait mal sur l’écran à densité double de WebKit, corrigé. Suite produit : les 19 fichiers qui dépassaient leur délai sous la même charge passent un à un. Après la fusion du lot 68 : types, construction, 72 essais produit et six parcours sous Chromium ; `area-mind-map` sous WebKit. La suite produit entière n’a pas été rejouée après cette fusion.

**Zone en grille, carte mentale et zone libre**, même jour. Relecture indépendante en deux tours : deux points bloquants et sept importants, puis un important et trois mineurs ; tous corrigés, presque tous avec un essai. Contrôles :

- Suite produit entière : 3 544 essais passés, 67 ignorés, un échec. `one-person-load` a dépassé un délai de 5 s ; rejoué seul il passe, à la même vitesse avec et sans ce changement.
- Chromium, 64 parcours : 292 passés, un échec. Firefox, 21 parcours : 117, aucun échec. WebKit, les mêmes : 115 passés, deux échecs, dont la mesure de fluidité d’une zone de 600 objets, machine chargée. Les trois échecs passent rejoués. Celui de Chromium venait d’un essai qui n’attendait pas la réponse du serveur : corrigé, puis trois tours sans échec sur les trois moteurs.
- Après la dernière fusion (lot 69) : types, textes, construction, essais produit voisins et quatre parcours sur trois moteurs. Le reste n’a pas été rejoué depuis.

**Grille emportée par un visiteur, et suites de la relecture**, même jour. Les quatre dernières corrections ont été relues : deux défauts importants (geste refusé selon l’ordre de la sélection ; annulation d’une colonne supprimée avec la zone qu’elle tient) et trois mineurs, corrigés. Relecture de sécurité du droit visiteur : aucun contournement trouvé à l’enregistrement ; un défaut important sur l’aperçu en direct, corrigé, et cinq mineurs, dont un reste, déjà admis sous TM-073. Contrôles :

- Suite produit entière : 3 571 passés, 67 ignorés, un échec, encore le délai de `one-person-load`, qui passe rejoué seul.
- Chromium, 22 fichiers dont tous ceux des visiteurs : 185 passés. Firefox, 9 fichiers : 73 passés. WebKit, les mêmes : 72 passés, un échec, encore la fluidité de 600 objets, qui passe seule.
- Après la dernière fusion : types, textes, construction, 362 essais produit voisins et trois parcours sur trois moteurs.

**Limites.** Un visiteur ne déplace toujours pas une zone libre qui entoure un planificateur, et son geste s’arrête à 200 objets, grille comprise. L’aperçu en direct d’une zone ne vérifie pas son contenu : une requête fabriquée peut montrer un instant un déplacement que l’enregistrement refuse, sans rien écrire. Un objet remis depuis la corbeille reprend son ancienne place, même si la zone de la grille a glissé depuis. Sans essai propre : le déplacement d’une zone par ses valeurs X et Y vers une grille, et le refus d’un nœud ajouté par un visiteur. Un nœud resté sans zone et qui dépasse se voit encore quand l’étape de sa zone est masquée, comme tout objet à cheval. Pour un visiteur, limité à 200 objets par geste, une carte plus grande n’a pas été essayée.
