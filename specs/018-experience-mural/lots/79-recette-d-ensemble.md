# Lot 79 · T94 — Recette d’ensemble, à la main

**But.** Trouver, avant le propriétaire, ce qui se fait autrement que dans Mural. Cinq parcours dans un vrai navigateur, captures regardées à chaque geste : première heure, atelier de six personnes dont deux visiteurs, tableau de 1 500 objets, édition intensive, petits écrans et anglais.

Mural : documentation publique seulement (`https://support.mural.co/s/article/…`). Ce qu’elle ne dit pas est noté « non documenté ».

## Écarts, du plus visible au moins visible

| N° | Geste | Canevif | Mural | Gêne | Correction |
|---|---|---|---|---|---|
| 1 | Mode privé : écrire une note, `Tab`, écrire la suivante | Le curseur part sur le minuteur ; la phrase suivante déclenche des raccourcis et se perd | `Tab` enchaîne les post-it (`add-a-sticky-note`). En mode privé : non documenté, supposé pareil | À chaque atelier, pour chaque participant | `Tab` enchaîne aussi les notes privées |
| 2 | Un vote commence alors qu’on vient d’écrire une note | L’invitation ne s’ouvre jamais, tant que la note reste sélectionnée ; cliquer une note la sélectionne au lieu de voter | Une fenêtre prévient, « Begin voting » (`voting-sessions`) | Des participants ne votent pas | Une note seulement sélectionnée ne compte plus comme une saisie |
| 3 | Ouvrir « Commentaires » ou fermer un menu, puis `Ctrl+A` ou `Ctrl+E` | `Ctrl+A` surligne les textes de l’interface en bleu ; `Ctrl+E` ne fait rien | `Ctrl+A` sélectionne le contenu (`keyboard-shortcuts`). Après un bouton : non documenté | Semble cassé | Le raccourci agit sur le tableau, sauf dans un champ ou une fenêtre |
| 4 | Un visiteur ouvre le lien | La première zone est cachée sous la barre d’outils | Non documenté ; un membre de Canevif voit tout | Première image du produit pour un invité | Même cadrage que les membres |
| 5 | `Tab` en série au bord droit | La vue saute (environ 500 px, et 150 px de haut) | Non documenté | On perd ses notes des yeux | La vue glisse du strict nécessaire, comme les copies du lot 70 |
| 6 | L’animateur démarre des groupes | Personne n’est prévenu ; une personne placée voit sa vue bouger sans explication ; l’outil Commentaire se grise | Pas de groupes dans Mural ; ses autres temps d’atelier préviennent chacun (`voting-sessions`) | Les groupes ne démarrent pas sans consigne orale | Prévenir et proposer « Choisir un groupe » |
| 7 | Lancer un vote à 125 % (1093 × 530) | Le bouton pour lancer est sous le bas du panneau | Non documenté | Il faut deviner qu’on défile | Bouton toujours visible |

## Tranché par le pilotage

Décisions A-79.1 à A-79.7 de `docs/project/decisions.md` : collage sous la souris, post-it proposés d’abord, même couleur de pastille pour tous, bandeau du mode privé plus court, « Rejoindre » gardé.

**Reste au propriétaire** : laisser les visiteurs écrire en mode privé (lot 62). Recommandé : un lot à part, avec revue de sécurité.

## Vu et bon

Création et premiers post-it, partage, page d’entrée du visiteur, minuteur, présentation et retour à sa vue, révélation, résultats du vote, export ; 1 500 objets ouverts en 1,2 s, recherche, vue d’ensemble, retour au même endroit ; alignement, zones, cellule Excel seule, annulation ; commentaires ; pavé tactile ; tablette (la note s’agrandit pour écrire, puis la vue revient) ; anglais sans mot français dans les fenêtres ouvertes.

## Corrections

Les sept écarts du tableau sont corrigés, chacun avec un essai écrit d’abord et vu en échec. Seul l’essai de l’annonce des groupes a été écrit après elle : le défaut avait été vu à la main.

| N° | Où | Essai |
|---|---|---|
| 1 | `facilitation/PrivateNotes.tsx` : `Tab` ouvre la note suivante, à droite, sans couvrir un objet ; une note vide rend la touche au navigateur | `private-workshop` |
| 2 | `facilitation/use-typing-pause.ts` : seule une vraie saisie retarde l’invitation au vote et la présentation du mode privé | `voting` |
| 3 | `selectsWholeBoard` dans `BoardContextMenu.tsx`, membres et visiteurs ; `Ctrl+E` depuis tout bouton | `shortcuts-after-panel` |
| 4 | `Canvas.tsx` : les barres sont mesurées au moment du cadrage | `visitor-tools`, à 1440 et 390 px |
| 5 | `Canvas.tsx` : la vue glisse du strict nécessaire, à la même hauteur | `canvas-sticky-tab` |
| 6 | `BreakoutNotice.tsx` : annonce sur le tableau, « Choisir un groupe », « Changer de groupe » ou « Gérer les groupes » | `breakout-frames` |
| 7 | `facilitation.css` : le bouton qui lance reste en bas de la fenêtre | `voting`, à 1093 × 530 |

Ajoutés après la réponse du pilotage : `use-pasting-point.ts` et `unaimed-place.ts` (essai `free-place`), `PasteOptions.tsx` (`free-place`, `external-board-paste`), couleur de sa pastille (`own-color`).

Relecture par `enterprise-security-reviewer` : aucun bloquant. Corrigés : annuler après `Tab` vidait la note d’avant ; note privée ouverte au-delà d’un canevas borné ; `Ctrl+A` pendant un vote ou un déplacement.

Seconde relecture, par `enterprise-reviewer`, sur ces ajouts : aucun bloquant, deux importants, six mineurs, tous corrigés. Une flèche collée deux fois se cachait sous elle-même ; plusieurs images collées, souris dans la marge d’un canevas borné, se perdaient sans message. Mineurs : zone collée dans une grande zone, fichier collé sous la souris, souris sur sa propre note privée, vue des visiteurs, original plus grand que la vue, note privée en bas du canevas.

Troisième relecture, des corrections de la seconde : aucun bloquant. Corrigés : deux flèches copiées ensemble se cachaient encore ; un objet de la taille d’une flèche s’en écartait ; un arrondi pouvait refuser des images au bord du canevas. Laissé, mineur : pendant le mode privé, coller sur sa propre grande forme privée pose à côté d’elle.

Après la passe de CI 51794383176, quatre défauts corrigés :

- Post-it suivant au téléphone et origine d’un tableau vide : deux régressions de ce lot (`canvas-sticky-sequence-input`, `canvas-sticky-sketch`).
- La fenêtre du mode privé s’ouvrait entre deux gestes et avalait le clic suivant ; défaut antérieur au lot. Elle attend maintenant 700 ms sans geste, bouton relâché, aucun menu ouvert (`private-workshop`).
- Au téléphone, la note suivante pouvait s’ouvrir sous la barre d’outils (`canvas-sticky-tab`). Trouvé par la quatrième relecture, sans bloquant.

Laissés, mineurs : « Ajuster » sur un tableau vide vise le milieu de la zone libre ; recadrage possible à la révélation quand toutes les étapes sont masquées ; la vue suivie peut reprendre la main après `Tab` ; note privée sur un tableau vide, recadrage possible au premier objet commun (supposé).

## Essais

- Après ces dernières corrections : `canvas-comment-threads:346`, non modifié, 30 réussites de suite sous WebKit, trois essais à la fois (2 échecs sur 9 avant) ; dix fichiers sous trois moteurs, 276 réussis, aucun échec.
- Après la fusion : `free-place`, `voting`, `new-area-table-typing` et `visitor-without-facilitation` sous trois moteurs, 129 réussis, aucun échec.
- Avant la fusion, qui ne change aucun code de l’application : sept fichiers touchés sous trois moteurs, 247 réussis et un échec WebKit, dû au rechargement de page dans l’essai, corrigé ci-dessus ; 18 fichiers voisins sous Chromium, 249 réussis.
- Série plus large, avant la seconde relecture : 37 fichiers voisins sous Chromium, 413 réussis.
- Treize échecs WebKit de la première série : un essai mal écrit, corrigé ; les autres, sur machine chargée, passent tous avec deux essais à la fois.
- Suite produit : 3 738 réussis, 58 non joués, 6 échecs. Cinq sont les écarts attendus entre SQLite et PostgreSQL ; le sixième, un délai de `pod-trials`, passe deux fois rejoué seul.
- Sans essai propre : note privée au bord d’un canevas borné ; `Ctrl+A` pendant un vote ou un déplacement ; fichier collé sous la souris ; fenêtre de collage d’un visiteur.
- À la main : les cinq parcours ; invitation au vote chez deux visiteurs et chez un membre entré en cours de vote ; mode privé lancé au milieu d’une frappe, sans lettre perdue.

## Décisions prises en autonomie

- `Ctrl+A` vise aussi le tableau depuis les volets, dont « Personnes », qui retiennent les autres raccourcis. Un champ garde son propre « Tout sélectionner ».
- L’annonce des groupes se ferme ; elle revient si la personne change de groupe. Les lecteurs et les visiteurs ne la voient pas : ils ne peuvent pas rejoindre un groupe.

## Limites

- L’outil « Commentaire » reste grisé pendant les groupes : règle existante, non changée.
- La mini-carte s’écarte de son bouton quand un volet s’ouvre : vu, laissé.
- Contrôlé sur ordinateur, avec une tablette et un téléphone simulés ; aucun appareil réel.
