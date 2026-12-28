# Lot 108 · T131 — Cellules, zones, dessin et mode privé sans perte (1.0.4)

**But.** Corriger les pertes de contenu relevées par les enquêtes sur `7ae1d12c` : cellules, zones et sélection, dessin et clavier, mode privé.

**État.** Fusionné avec les lots 101, 102, 103 et 106 après le « DÉGEL » du 28 décembre 2026.

## Résultat

| Point | Ce qui change |
|---|---|
| A76, A77 | Une cellule qui porte un mot en gras s’écrit, se fusionne, se double et part avec sa ligne. Ses mots mis en forme suivent ; Annuler les rend. |
| A56 | Entre deux mots identiques, le style suit celui qui reste, d’après la place du curseur. |
| A8, C35 | Un collage coupé à la limite dit combien de caractères n’ont pas tenu : cellule, grille des propriétés, texte du tableau. |
| C64 | La frappe faite dès le double-clic, ou dès le clic de l’outil Post-it, dans une grille attend la note. Refusée, elle revient à la personne. |
| C69 | « Retirer la dernière ligne » retire la dernière ligne affichée, jamais une ligne filtrée. |
| A28, A29, A6, A5 | Ctrl+C et Ctrl+X sur plusieurs cellules ; une valeur collée les remplit toutes ; pas de ligne vide après une cellule d’Excel ; un guillemet ne fait plus refuser la plage. |
| C54 | Ctrl+X et « Couper » emportent un planificateur, ou une zone qui contient une grille. |
| B13, B37 | Une ligne rattachée ailleurs, un objet aligné ou rangé hors de sa zone la quittent. |
| B32, B40 | Un texte s’agrandit et une icône change de couleur dans une zone. |
| B5/A24, B31 | Ctrl+C accepte un objet verrouillé ; « Trait entier » efface dans une zone verrouillée. |
| B1, B20 | Un trait passe les 1 800 points en morceaux groupés ; une flèche tenue ne fait qu’une étape. Une seule annulation dans les deux cas. |
| A60, A61 | Une série privée part par lots de 40 : cent post-it enregistrés en moins de 4 s, contre 14 à 29 en 5 s. |

## Relectures

Deux agents neufs en lecture seule, produit et sécurité. Aucun bloquant. Corrigés : copie de ligne refusée au-delà de 128 cellules mises en forme, second Ctrl+Z perdu après une flèche tenue, frappe retenue si la note ne s’ouvre pas, dernier éditeur d’un style de cellule. Mesuré puis corrigé : un texte privé piégé occupait le serveur 134 ms, 6 ms désormais ; dix-sept tenaient dans une requête.

Trouvé par les essais : le serveur range les cellules par identifiant, et l’annulation échouait une fois sur deux.

## Décisions prises en autonomie

- **La page envoie la mise en forme d’avant et d’après** (`cellFormats`), le serveur compare et vérifie. Écarté : laisser le serveur la déduire, Annuler ne l’aurait pas rendue. Une page plus ancienne reste refusée comme avant. Retour en arrière : retirer `writeCellWords` et `cellWords`.
- **Une cellule du presse-papiers entre guillemets les garde** si elle ne contient ni tabulation, ni saut de ligne, ni guillemet : Excel la copie ainsi. Un texte où chaque cellule est entre guillemets les montre donc.
- **Une ligne tenue aux deux bouts n’appartient à aucune zone**, règle déjà suivie par les gestes de zone.
- **`save-notes`** : tout ou rien, compté pour une action. Refusé, chaque objet repart seul. Un serveur plus ancien les reçoit une par une.

## À décider par le propriétaire

- Sans auteurs, une série de post-it fait apparaître ses contours d’un coup : qui regarde devine qu’ils viennent d’une même personne, pas laquelle. L’envoi un par un le laissait déjà deviner. Inscrit dans TM-048.

## Reste

- Un accent composé (^ puis o) tapé avant l’ouverture de la note de grille se perd ; les touches directes sont gardées.
- Deux cellules d’Excel dont l’une commence et la suivante finit par un guillemet se lisent comme une seule.
- Coller sur le tableau, hors d’un tableau, une plage qui contient un guillemet isolé propose encore le texte d’un bloc seulement (`external-board-paste.ts`, zone du lot 103).
- Un texte agrandi par son coin au-delà de sa zone lui reste rattaché (B21) ; une grille déplacée à la flèche garde une étape par pas.
- Une liaison déjà rattachée ailleurs avant cette version garde son ancienne zone jusqu’à son prochain rattachement.
