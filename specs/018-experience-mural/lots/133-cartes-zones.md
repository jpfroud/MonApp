# Lot 133 · Cartes mentales, zones et suite du lot 121 (T152)

La fiche annoncée par le pilotage n’était pas sur la branche : celle-ci a été écrite pendant le lot.

Version visée : 1.0.6. Base : `e6806f98`. Liste faite, sauf les trois points de « Reste ».
Source : enquêtes K, B, C, D et I jouées sur `7ae1d12c`.

## Résultat

| Numéro | Ce qui change |
|---|---|
| C24 | Un nœud suit la taille, la graisse et l’italique de son texte. Annuler rend sa taille et la place de ses enfants. Un seul nœud à la fois : voir « Décisions » |
| C43 | Verrouiller ou déverrouiller une carte emporte sa branche repliée, au verrou ordinaire |
| C48 | Un nœud supprimé puis rétabli après le départ de son parent revient et commence sa propre carte |
| C55 | « Zone seule » part même autour d’un objet verrouillé, qui ne bouge pas. Annuler l’y range de nouveau |
| K61 | Une zone rangée dans une autre s’ajoute au plan, depuis son menu et depuis le volet, sous la zone qui la tient |
| C26 | Un nœud étiré sur ses voisins les écarte, en une seule annulation |
| C40, C72 | Avec une étape masquée, déplacer ou ranger une carte ne bouge plus la moitié visible ; un nœud masqué ne quitte pas sa zone |
| C41 | Un nœud ajouté près d’une étape masquée naît à découvert et reçoit la frappe |
| K64 | Deux personnes ajoutent au même instant : la seconde enregistrée range son nœud à côté du premier |
| C42 | Plusieurs post-it lâchés dans une grille s’y rangent ensemble, à la case visée |
| K63, D34 | Un post-it entre dans une zone devenue grille pendant le geste, ou dessinée à l’instant sur un réseau lent |
| B7 | Objet relié retiré avec sa zone, zone seule ou texte mis en forme : la flèche reste où on la voyait, l’annulation la rend |
| K59 | Copier, couper et doubler jusqu’à 2 000 objets simples, chacun en une seule annulation |
| K32 | Volet du planificateur : titre, noms, ordre et ajout des colonnes. Il s’ouvre à la pose, sauf sur un petit écran |
| K77, C32 | Pendant une saisie, la barre ne couvre plus le champ, et le bouton du milieu déplace la vue sans fermer le texte |
| K27 | Légende d’image au premier niveau du clic droit ; ancien nom choisi en renommant ; Ctrl+E et Ctrl+/ depuis un volet ; nom du dernier éditeur aligné comme le texte |
| B4 | « Tout membre peut déverrouiller » verrouille toute une sélection mêlée |
| B17, B49 | Cadre d’une courbe au plus près du trait ; cadre de cellule caché pendant l’étirement |
| B46 | Un tracé converti en forme reste dans son croquis |
| B52 | « Avancer » et « Reculer d’un niveau » passent un groupe ou une carte d’un bloc |
| C29, C30, C31 | Recherche : résultat tourné montré en entier, « suivant » après une suppression, cellule trouvée affichée |
| C73 | Les nœuds masqués par le plan ne se comptent plus dans une branche repliée |
| D5 | Un geste retenu par une réponse perdue part au retour, sauf si une autre personne a changé l’objet |
| I9, I12 | Miniature relue après avoir masqué une étape ; direct refusé en 503 quand la base est arrêtée |
| I29 | Sonde inchangée. L’exploitation dit de surveiller l’espace disque et le code 53100 |
| Graine 15035 | Un paragraphe importé à une hauteur qui n’est pas la sienne la retrouve quand on annule une frappe, une taille ou sa suppression |
| Fiche 132 | « Tout sélectionner » dans la recherche ouvre les branches repliées et choisit tout ce que le nombre annonce |

**Non reproduits, sans correction** : C5 (« pourrions-nous » se coupe après son trait d’union), B7 chez un visiteur, et deux finitions de K27 : le message faux d’un croquis choisi, et la dernière ligne coupée d’un post-it changé en losange. Pour K77, la moitié « tableau neuf sous les barres » non plus, essayée sur le tableau dynamique seulement.

C24, cause : le lot 113 l’avait retiré parce que l’annulation ne rendait rien. Une taille implicite (17) et la même taille écrite comptaient pour deux états, et un nœud qui rétrécissait en hauteur en s’élargissant notait une poussée de trop.

## Décisions prises en autonomie

- **K61, zone qui tient absente du plan** : elle s’ajoute d’abord, puis la zone choisie dessous, sur trois niveaux au plus. Autre option : une étape de premier rang ; elle changerait la lecture du plan pour les pages ouvertes et ferait revenir des étapes aujourd’hui masquées par le retrait de leur zone. Retour : `outlineArrival`, `src/App.tsx`, et `holdsNested`, `server/presentation-outline.mjs`.
- **C24, plusieurs nœuds choisis** : ils gardent leur taille, comme avant. Le serveur compare la taille lue au moment du geste, et l’ajustement rendrait l’annulation impossible (trouvé à la relecture).
- **C43, verrou d’animation** : il ne prend toujours que les nœuds visibles ; la branche repliée suit au verrou ordinaire, comme le contenu d’un tableau.
- **C55** : une grille ou une zone verrouillée refuse encore, avec le message d’avant. Un objet verrouillé après « Zone seule » revient lui aussi à l’annulation s’il tient en entier dans la zone ; si l’animation le retient, la zone revient sans lui. Un visiteur garde le refus d’avant.
- **K59, « Grouper » reste à 200** : essayé objet par objet, puis retiré à la relecture. L’envoi dure jusqu’à une demi-minute, un refus laisserait un groupe à moitié fait, et le groupe d’une autre personne pourrait être écrasé. Il faut un lot plus grand au serveur.
- **K59, limite de 200 gardée** avec une zone en grille, un tableau, un croquis, un texte mis en forme ou sur fond coloré : ils partent en un lot. Un message le dit.
- **Graine 15035** : rendre la hauteur importée à l’annulation, au lieu de la corriger à l’import. Le serveur ne mesure pas les textes, et un import ne doit pas changer ce qu’il reçoit. Retour : `textHeights`, `src/App.tsx`.
- **K32** : le volet s’ouvre dans « Propriétés », au lieu d’un volet de plus.
- **C26** : seuls les voisins recouverts déclenchent l’écart ; rétrécir ne rapproche rien.
- **C49** : le nœud orphelin n’est pas empêché ; il s’affiche comme une carte et ne se perd plus (C48).

## Proposition à trancher

- **I22**, journal des modifications (`board_operations`) : 707 octets par modification, jamais purgé. Rien n’a été effacé. L’exploitation dit maintenant de le mesurer. Pour le borner, proposition : garder tout ce que lisent l’annulation, l’historique, les versions et la reprise d’un envoi, soit au moins 90 jours par tableau, puis purger par petits lots, option éteinte par défaut, après un essai de restauration. Lot à part, avec accord du propriétaire.

## Contrôles

- `tsc`, compilation, textes, secrets.
- **Essais nouveaux** : `cards-and-areas`, `mind-map-neighbours`, `loose-ends`, `area-arrivals`, `removed-ends`, `lost-answer`, `typing-view`, `small-finish`, `planner-panel`, `large-selection`, `curve-extent`. Chaque numéro corrigé a un essai qui échoue sans la correction, sauf : l’alignement du nom du dernier éditeur et le volet du planificateur (fonction nouvelle), regardés à l’écran.
- **Après la dernière fusion** (`302bcd04`, lots 135 et 136), 31 parcours sous les trois moteurs : un seul échec reste, `outline-nesting:289`, qui échoue aussi sur la branche commune sans ce lot. `mind-map-style-selection:386` figeait l’ancienne hauteur après annulation : accordé, 18 sur 18 sous les trois moteurs. Douze parcours de mise en forme sous Chromium : 62 sur 62. 417 essais serveur ciblés : 400 réussis, 15 ignorés, 2 écarts attendus du pont.
- **Passe large sous Chromium**, 88 fichiers, avant les corrections de la seconde relecture : 573 réussis, 1 ignoré, aucun échec.
- **Suite produit entière**, deux fois. La seconde, avant ces mêmes corrections et la dernière fusion : 4 233 essais, 4 168 réussis, 58 ignorés, 7 échecs, dont 5 écarts attendus du pont. Les deux autres : le guide, régénéré depuis, et `pods`, qui réussit rejoué.
- **Deux points ajoutés ensuite** (graine 15035, fiche 132) : `restored-state`, huit essais rouges avant, verts sous les trois moteurs, avec quatre parcours voisins (46 réussis sous chacun). Une relecture à part a trouvé une hauteur périmée qui pouvait être retenue et la police d’une sélection oubliée : corrigé.
- **Bancs à graines** : 15035 verte sous les trois moteurs, 4504 verte, 13301 à 13306 vertes sauf 13303 sans objet. Celle-ci échoue aussi sur la branche commune sans ce lot (`366fff45`, 3 fois sur 3) : vider un post-it, l’annuler, puis annuler le texte écrit avant est refusé (« Le texte ou sa mise en forme a changé »). Prise par le lot 136.
- Essais existants changés avec le comportement : `mind-map`, `mind-map-chosen-size`, `planner` (le volet se ferme avant la suite), `presentation-outline`, `area-release`, `layer-step`.
- **Trois relectures indépendantes.** La première : un bloquant, deux importants. La seconde : quatre importants, dont le nom d’une colonne écrasé et l’annulation d’un rang refusée. La troisième, sur ces corrections : quatre importants sur K59, d’où le retrait de « Grouper » au-delà de 200. Tous corrigés ou retirés. L’attente sans fin d’un dépôt est corrigée d’après la lecture : son essai passait déjà avant.
- **390 px** : regardés pour la première tranche seulement.

## Reste

- **Graine 13303** : prise par le lot 136.
- **C49** au serveur : empêcher un nœud orphelin. Il ne se perd plus (C48).
- **K59** : « Grouper » au-delà de 200, et les sélections avec grille, tableau ou mise en forme.
- **C24** : plusieurs nœuds choisis gardent leur taille.
