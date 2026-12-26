# Lot 60 · Recette du tableau, à la place du propriétaire

**But.** Demande du propriétaire, 23 décembre 2026 : « Là je vais plus faire de recette, à toi de tester et continuer ». Se servir du tableau comme une personne qui vient de Mural, trouver ce qui gêne, le corriger. Tâche T75.

1. **Jouer** les parties 1, 2 et 5 de [la recette](../../../docs/quality/recette-proprietaire.md), puis la [liste longue du guide](../../../docs/operations/guide-preversion.md#quoi-essayer-dans-lordre), à la souris et au clavier, en regardant chaque écran, sans se contenter des essais automatiques.
2. **Trois vrais travaux**, d’un tableau vide à un résultat présentable, sans aide ni raccourci par l’API : un atelier d’idées de 60 post-it, un processus avec 25 formes reliées et façonnées, un planning avec tableaux et documents. Noter chaque hésitation, geste en trop, saut, clignotement, objet qui passe derrière, texte illisible, barre qui gêne.
3. **Suites de gestes rapides** : écrire puis déplacer, copier, annuler, refaire, tourner, grouper, changer de type, zoomer pendant une saisie ; de 10 % à 400 % ; grand tableau de 5 000 objets.
4. **Comparer** aux sections 15 à 18 de la [référence](../reference-mural.md) : place, taille, délai, curseur, texte des boutons.
5. **Corriger** par ordre de gêne, un essai par défaut. Un manque plus grand se note avec une proposition.

**Hors du lot.** Collaboration, visiteurs, animation, accueil, administration, téléphone (lot 61) ; écarts déjà listés (lot 62) ; charge (lot 63).

## Trouvé et corrigé

Joué à la souris et au clavier, à 1440 px : parties 1, 2 et 5 de la recette ; atelier de 60 post-it, processus de 25 formes reliées, dont trois changées de type et une liaison façonnée, planning avec planificateur et PDF ; suites de gestes rapides ; tableau de 5 000 objets. Dans l’ordre de la gêne :

1. **Texte coupé dans une forme.** Une phrase longue sortait de sa forme. Sans taille choisie, le texte rétrécit pour se voir en entier ; annuler une taille la rend automatique.
2. **La gomme n’effaçait qu’au relâchement.** Le trait disparaît sous le pointeur.
3. **Molette perdue** sur un texte en cours, un tableau dynamique ou une barre ; `Ctrl` agrandissait la page entière. Le tableau zoome et avance comme à côté.
4. **Clic sur un point de liaison sans effet.** Il propose la forme suivante, à un pas de ce côté, forme tournée comprise ; rien si la place est prise.
5. **Colonnes du planificateur.** Une carte posée à gauche du milieu passait devant celle du dessous. Dans une colonne, la hauteur décide.
6. **Carte mentale** : branches en courbe, au départ du côté des enfants.
7. **Tableau dynamique** : après le choix de départ, écrire remplissait les outils ; la première case à remplir est choisie.
8. **Extraction d’un PDF** : le champ des pages était étiré.

Essais : `shape-text-size`, `wheel-over-canvas`, `eraser`, `connector-drop`, `planner`, `mind-map`, `new-area-table-typing` (navigateur) ; `shape-text-size`, `sticky-text-size`, `board-style-clipboard`, `grid-area-column`, `mind-map` (produit).

Bon à l’usage, sans retouche : annuler et refaire, copie par `Alt`, groupe, tableaux et cases, présentation, historique, actions tapées, exports PDF et SVG. À 5 000 objets, l’image médiane reste à 17 ms en zoom, déplacement et glisser ; déplacer les 5 000 d’un coup fait une pause de 0,4 s.

### Noté, non corrigé

- **Frappe très rapide.** Un accent composé, une dictée ou un emoji commencé pendant l’enregistrement du post-it précédent peut se perdre (0,15 s en local, 0,6 s sur un réseau lent). Proposition : ouvrir le champ suivant sans attendre le serveur.
- **`Ctrl+A`, `G`, `C`, `V`, `V` en moins de 0,2 s** après une saisie : les copies perdent le groupe et se superposent. Même proposition.
- **« ? » seul sur sa ligne** : l’espace qui précède la ponctuation peut se couper. Proposition : la rendre insécable au dessin.
- **Taille d’une forme** : revenir à l’automatique passe par l’annulation ou la copie du style d’une forme automatique. Proposition : une entrée « Auto », comme sur les post-it.
- **Liaison en coude** : elle peut traverser une forme placée entre les deux.
- **Présentation** : chaque colonne d’un planificateur compte comme une étape. Proposition : n’en faire qu’une.
- **Barre d’objet** : sous une carte en haut d’une colonne, elle couvre la place de la suivante.

### Non joué

Ouverture d’un document Word ; masquer et révéler dans le plan de présentation. Les sections 15 à 18 de la référence ont servi de repère pendant le jeu, sans relevé ligne à ligne ; plusieurs pages d’aide de Mural ne répondent plus. À 390 px, seul un tableau simple a été regardé : le téléphone revient au lot 61.

## Décisions prises en autonomie

| Choix | Écarté | Pourquoi | Revenir en arrière |
|---|---|---|---|
| Le texte d’une forme rétrécit, de 17 à 5, tant que personne n’a choisi de taille. | Agrandir la forme ; couper avec un fondu. | La forme garde sa place dans le processus. Le comportement exact de Mural n’a pas pu être vérifié. | `fitsShapeText` dans `src/shape-text-size.ts`. |
| Le serveur accepte `fontSize: null` sur un rectangle ou une ellipse. | Enregistrer 17. | Sans cela, annuler figeait la taille. Aucun changement de base ; une page ancienne relit le tableau (`shapeSizeResets`). | `resetsShapeTextSize`, `server/store.mjs`. |
| Un clic sur un point ouvre les choix à 96 unités. | Créer la forme aussitôt. | Le glisser ouvre déjà ces choix : un seul geste à apprendre. | `clickedPointStep`, `src/Canvas.tsx`. |
| Une liaison choisie ne prend toujours pas la frappe. | Écrire son libellé dès la première lettre. | Décision du lot 20 : `C` enchaîne les liaisons. `Entrée` ou un double-clic écrit. | Sans objet. |
| Une liste qui défile garde la molette, même au bout. | Passer la suite au tableau. | Le tableau ne bouge pas par surprise. | `scrolls`, `src/wheel-over-canvas.ts`. |
