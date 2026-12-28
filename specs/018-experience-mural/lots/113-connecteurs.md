# Lot 113 · Connecteurs, cartes mentales et entrée dans les zones (T134)

La fiche annoncée par le pilotage n’était pas sur la branche : celle-ci a été écrite pendant le lot.

Version visée : 1.0.5. Base : `17f95e76`. Première tranche faite ; le reste est listé en bas.
Source : trois enquêtes jouées sur `7ae1d12c`, numéros K (écarts avec Mural), B (formes) et C (cartes et zones).

## Résultat

| Numéro | Ce qui change |
|---|---|
| K57, K66 | Plus de crochet entre deux objets proches. Le premier et le dernier segment se partagent l’écart, le coude se place au milieu, et un décalage de 15 unités au plus donne un trait droit |
| K76 | Aller et retour entre deux objets s’écartent de 24 unités, leurs textes aussi. Vaut pour un trait droit, coudé ou courbe |
| K67, C25, B16 | Texte d’une liaison sur trois lignes au plus. Trop grand, il rapetisse jusqu’à 15 avant d’être coupé. Le champ de saisie part plus étroit et grandit |
| K65 | Un second objet créé du même côté se range à côté du premier |
| K71 | La pointe suit la courbe quand celle-ci arrive de biais |
| K43 | Plusieurs connecteurs choisis : style, bouts et trajet d’un seul geste |
| B7 | Objet relié supprimé : le bout de la flèche reste où on le voyait. Annuler le rattache |
| B8, B9 | Connecteur copié seul : mêmes bouts, même chemin, boucle comprise |
| B36 | Maj redresse aussi un connecteur tracé dans le vide |
| C7, B53, C12, C16, C46 | Une branche repliée se copie, se double, s’agrandit, se cherche et se remplace avec sa carte |
| C36 | Branche dont une étape masquée retient des nœuds : tout part ou rien ne part |
| B45, B6 | Aligner et ranger emmènent la branche d’une idée, et mesurent un objet tourné comme on le voit |
| K53, K44, K70 | Note suivante d’une zone pleine tout à fait dehors ; même contour gris pour une grille ; le contour de sélection ne coupe plus le titre |

Vingt liaisons, puis dix aller-retour : [avant](113/avant.png), [après](113/apres.png). Ces planches dessinent le tracé calculé par `connectionGeometry`, sans passer par l’écran de l’application.

## Comparaison avec Mural et Miro

L’aide de Mural (« Edit and manage connectors », 23/02/2026) nomme quatre types, dont un à angles droits, et dit qu’un texte glisse le long du trait. Elle ne décrit ni la place du coude, ni les objets proches ou presque alignés, ni l’aller-retour, ni un texte long. Miro : seule la page pour développeurs s’est laissé lire, et elle n’en parle pas non plus ; son aide refuse la lecture automatique. Ces choix corrigent donc des défauts d’usage : ils ne copient pas un comportement constaté.

## Décisions prises en autonomie

- **Trait droit jusqu’à 15 unités de décalage** : chaque attache glisse de la moitié. Une attache choisie à la main ne bouge pas. Retour : `nearlyLevel`, `src/connector-route.ts`.
- **Le coude passe au milieu**, aussi sur les tableaux existants : il était collé à la pointe. Les chemins façonnés à la main restent.
- **Second objet à côté** (K65) : remplace le choix du lot 70. L’essai `connector-drop` qui attendait la superposition a changé avec lui.
- **Copier un nœud replié emporte sa branche.** Le lot 41 disait « le nœud choisi » ; il reste vrai pour une branche dépliée.
- **Contour des grilles** : les anciennes sans couleur choisie passent aussi du vert d’eau au gris.
- **K26, type « Bézier » : écarté.** Une courbe se tire déjà par son milieu ; un quatrième type demanderait une valeur enregistrée de plus.

## Reste

- **C24, essayé puis retiré** : le nœud grandissait bien avec la taille du texte, mais l’annulation ne lui rendait ni sa taille ni la place de ses enfants (176 → 219 de large). Les tailles gardées par `observeMindMapSize` et `mindMapPushes` ne sont prévues que pour un texte réécrit. Le parcours `mind-map:126` le montre.
- Cartes mentales : C43 (verrouiller une branche repliée), C48 et C49 (nœuds sans parent, au serveur), C72 (ranger ou allonger avec une étape masquée), C40, C41, K64, C26.
- Zones : K61 (zone emboîtée au plan, refusée aussi par le serveur), K63 (zone passée en grille pendant le glissement).
- B7 : pas encore quand l’objet part avec une zone, un tableau garni, un texte mis en forme ou depuis une page de visiteur.
- B7, aussi : plusieurs objets supprimés dont un post-it de grille, et une branche dont une étape masquée cache des nœuds.
- Aligner ou ranger une branche dont des nœuds sont sous une étape masquée : les écritures d’un rangement partent encore séparément (C72).
- `CHANGELOG.md` : à compléter à l’ouverture de la 1.0.5.
- C36 : corrigé d’après la lecture du code, pas rejoué à deux personnes.

## Contrôles

- `tsc`, compilation, textes.
- **Suite produit entière sur PostgreSQL** : 4 075 essais, 4 010 réussis, 58 ignorés, 7 échecs, dont 5 écarts attendus du pont. Le sixième, `mermaid-state`, était une régression du lot : corrigée, puis les essais Mermaid et connecteurs rejoués, 116 réussis, 1 ignoré. Le septième est `pod-trials`, épreuves à plusieurs pods : il réussit rejoué seul, 2 sur 2.
- **Parcours, 11 fichiers sous les trois moteurs**, avant cette dernière correction : Chromium 112 sans échec, Firefox 110 sans échec, WebKit 109 et 1 échec, `hand-route:209`, qui réussit seul trois fois sur trois. Après elle, quatre fichiers de liaisons et de cartes sous Chromium, 26 sur 26.
- **Quinze autres fichiers environ** (zones, grilles, recherche, plan, visiteur, export Visio) sous Chromium, avant la relecture seulement.
- **Relecture indépendante** : un défaut bloquant (dessin impossible quand deux objets se touchent), quatre importants, quatre conseils. Huit corrigés ; le neuvième est au « Reste ».
- **Après fusion de la 1.0.4**, 15 fichiers sous les trois moteurs : Chromium 141, Firefox 139 et WebKit 139 réussis, un même échec partout, `mind-map:126`, dû à C24 et réglé par son retrait. Dix fichiers de plus sous Chromium : 46 sur 46. Suite produit après fusion : essais ciblés seulement, 324 réussis, 20 ignorés.
- Les quatre parcours de `connector-neighbours` échouaient sur la version d’avant.
