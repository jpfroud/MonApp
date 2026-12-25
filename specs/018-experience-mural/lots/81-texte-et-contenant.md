# Lot 81 · T96 — Le texte suit son contenant

**Demande du propriétaire (25 décembre).** « Il faut bien gérer la taille de la police pour qu'elle s'adapte toujours au contenu. Au contenant, je veux dire. Je viens de redimensionner un post-it dans l'application et le texte est devenu inutilement petit. »

## Cause

Un côté tiré étirait le post-it en bande ; la lettre restait limitée au cinquième du petit côté. Exemple : 700 × 83, lettre de 13 px, au milieu d'un post-it presque vide. La taille avançait aussi par paliers, et les lignes se recomposaient pendant le geste.

## Résultat

| Objet | Redimensionné seul | Redimensionné à plusieurs |
|---|---|---|
| Post-it « Auto » | Par les coins seulement, proportions gardées ; mêmes lignes, lettre et étiquettes à l'échelle | Pareil |
| Post-it à taille choisie | Garde sa taille | Garde sa taille |
| Forme | Garde sa taille choisie. Si le texte dépasse, « Taille automatique » est proposée | S'étire librement ; garde sa taille choisie |
| Nœud de carte mentale | S'arrête à son texte | La lettre suit l'échelle, de 8 à 256 |
| Carte, tableau | Inchangé : un tableau s'arrête à son contenu | La lettre suit l'échelle ; la plus petite, 8, arrête toute la sélection |
| Texte | Inchangé : lettre à l'échelle par un coin, lignes refaites par un côté | Pareil : lettre à l'échelle par un coin, lignes refaites par un côté |
| Titre de zone | Inchangé : garde sa taille, coupé par « … » | Inchangé |

- **Bande étroite.** Au-delà des proportions du post-it rectangulaire, la part d'une ligne grandit avec la longueur : jusqu'à 58 % de la hauteur d'une bande couchée, 25 % de la largeur d'une bande debout. Le même 700 × 83 passe à 39 px. Elle ne dépend que de la note : des voisines de même taille, aux textes courts, gardent la même lettre.
- **Changer de type.** Un post-it « Auto » devenu forme ou paragraphe garde en nombre la taille qu'il montrait ; annuler lui rend « Auto ».
- **Étirer une sélection.** Sans post-it, elle s'étire librement par ses coins et par une prise au milieu de chaque côté ; les écarts suivent, les liaisons restent attachées. Maj garde les proportions. Une image et un objet tourné gardent les leurs, sans retenir les autres. Un post-it dans la sélection impose les proportions à l'ensemble. Une annulation rend tout.
- **Trois formats de post-it** dans « Changer de type », pour un ou plusieurs objets : carré, rectangulaire, rond. L'outil post-it les avait déjà.
- **En direct.** Le relais arrondit les longueurs ; l'autre page retrouve les proportions exactes, donc les mêmes lignes.

## Effet sur les tableaux déjà faits

Aucune donnée réécrite : seul l'affichage change.

- Post-it par défaut (160 × 160) : identique.
- Bande déjà étirée : garde ses proportions, son texte grandit.
- Très grand post-it : la limite de 96 px disparaît.
- Long texte dans un post-it de plus de 167 px : environ 5 % plus petit, la marge suivant l'échelle.
- Étiquettes : plus grandes ou plus petites, selon le post-it.

## Où, dans le code

`src/sticky-text-layout.ts` compose tout post-it « Auto » sur une note de petit côté 160, puis met à l'échelle ; `src/board-rich-text-canvas.ts` fait de même pour le texte mis en forme. Canevas, saisie, mini-carte et exports lisent ces deux modules. Conversion : champ facultatif `textSize`, annoncé par `conversionTextSize` ; `noteFormat`, annoncé par `conversionNoteFormats`. Étirement : `stretchedSelection` dans `src/selection-scale.ts`, mouvement `stretch` du direct. Une page ouverte avant la mise à jour ignore ce mouvement et montre le résultat au lâcher.

## Décisions prises en autonomie

1. La taille choisie d'un post-it ne suit pas le geste : un choix reste un choix.
2. Une forme « Auto » rétrécit pour tenir mais ne dépasse pas 17, comme avant : l'agrandir changerait tous les schémas existants.
3. Cartes et tableaux suivent l'échelle d'une sélection : sans taille « Auto », leurs mots seraient coupés. Une cellule qui a sa propre taille la garde.
4. Un post-it rectangulaire devenu forme garde ses dimensions ; Mural le rend carré. Déplacer ce qui l'entoure surprendrait davantage.
5. L'étiquette « 400 × 400 » reste sous l'objet, où elle existait déjà, et non près du pointeur.
6. Largeur et hauteur du volet Propriétés changent ensemble pour un post-it.
7. Les notes privées gardent leurs proportions à l'unité près : leur stockage n'accepte que des entiers.
8. Dans PowerPoint, une lettre « Auto » trop petite s'arrête à 1 point au lieu de faire refuser l'export.
9. Sélection mêlée de post-it et de formes : proportions gardées. **C'est supposé** : l'aide publique de Mural n'en dit rien ([Resize objects](https://support.mural.co/en/articles/4519259-resize-objects)).
10. Une forme neuve reste « Auto », comme avant : 17 au plus, plus petite si le texte ne tient pas. Mural lui donne un nombre.
11. Un objet devenu post-it prend pour côté sa plus petite dimension, relevée jusqu'à 160 s'il est plus long que haut : une bande de texte ne donne pas un post-it minuscule.
12. Le clavier agrandit toujours une sélection en gardant ses proportions.

## Limites

- Un visiteur ne redimensionne toujours pas plusieurs objets à la fois ; il voit l'étirement des autres en direct.
- Pendant un étirement, l'autre page montre un texte à la hauteur approchée ; la hauteur juste arrive au lâcher.
- Polices Mac et Windows non vérifiées : la marge du post-it accueille un petit écart de largeur.

## Fluidité

Chromium sans carte graphique, avant puis après.

| Mesure | Avant | Après |
|---|---|---|
| 1 500 post-it, défilement : image médiane | 16,7 ms | 16,7 ms |
| 1 500 post-it, zoom : 95 % des images sous | 33,3 ms | 16,8 à 33,3 ms |
| 20 post-it tirés ensemble : image médiane | 16,7 ms | 16,7 ms |
| 20 post-it tirés ensemble : calcul du geste entier | 0,85 à 0,92 s | 0,49 à 0,53 s |
| 20 formes étirées ensemble : image médiane, calcul du geste entier | sans objet | 16,7 ms ; 0,29 s |

## Contrôles

- Essais : `canvas-sticky-text-scale` et `canvas-selection-stretch` (deux personnes, Maj, côté, liaison, téléphone, formats), plus les essais unitaires de composition, d'échelle, de mouvement et de conversion.
- Une série large sur Chromium : 133 fichiers, 774 essais réussis. Les échecs dus au lot sont corrigés ; deux restent, déjà présents sur la branche distante avant ce lot : `canvas-sticky-sketch` et `canvas-sticky-sequence-input` (au toucher). Ils viennent du recadrage de la note suivante introduit par `d6494598` (lot 79), qui les corrige avec le lot 77.
- Deux relectures indépendantes, aucun point bloquant ; points importants corrigés, sauf la police système de Mac et Windows, à regarder sur ces machines.
