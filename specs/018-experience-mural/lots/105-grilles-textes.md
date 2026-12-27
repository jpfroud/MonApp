# Lot 105 · T128 — Contenu oublié ou perdu dans les grilles, les textes et les cellules

**But.** Pour la 1.0.4 : corriger ce que les enquêtes sur `7ae1d12c` ont relevé. Les tranches 1 à 3 sont faites ; les tranches 4 à 6 restent (voir « Reprise »).

## Corrigé, avec un essai qui échoue sans le correctif

| Défaut | Cause | Maintenant | Essai |
|---|---|---|---|
| Planificateur ou grille oubliés : bibliothèque, copies d’atelier, vue du diagramme, compte des objets hors export (C65, C68, C88) | Une grille posée dans une zone ne lui est pas rattachée | Elle part avec la zone, encore en grille | `grid-contents` (produit et navigateur) |
| Récupérer depuis une version impossible dès qu’il y a une grille (C67, G48) | La grille était décrite deux fois | Elle revient avec ses post-it ; une grille abîmée revient en zone libre | `grid-contents` |
| PowerPoint modifiable sans les grilles posées dans une zone (C87) | Même cause que la première ligne | Elles y figurent comme les colonnes d’un planificateur | `grid-contents` |
| Visiteur qui supprime ou double un planificateur (C83, C84) | Même cause | La suppression pose la question ; la copie est refusée avec un message | `grid-contents` |
| Rechargement pendant une saisie : mise en forme effacée (A49) | Seul le texte était gardé | La mise en forme est gardée avec lui, chiffrée de même ; elle ne revient pas si quelqu’un a changé celle de l’objet | `kept-typing` |
| Ctrl+Z ne défait plus le gras ni la liste après une frappe ; texte abîmé sous WebKit (A12) | L’historique du navigateur ignore ce que la page écrit | Historique propre au champ : texte et mise en forme ensemble, Rétablir compris | `rich-draft-steps`, `draft-history` |
| « 12. mars / 13. avril » collé devient « 1. / 2. » (A45) | Tout numéro ouvrait une liste | Une liste seulement si ses numéros sont ceux qu’elle montrerait, ou tous 1 | `draft-history` |
| Couper puis coller perd gras et liens (A7) | Seule la copie portait la mise en forme | Couper aussi | `rich-draft-steps` |
| Post-it étiqueté changé en paragraphe, complété : les étiquettes ne reviennent plus (A82) | Le paragraphe changeait de hauteur, et le serveur ne reconnaissait plus l’objet | Revenu au même texte, il reprend sa hauteur d’alors | `note-type-change` |

Corrigé par le même changement, **sans essai propre ni reproduction séparée** : export d’une sélection (C66), couverture d’une zone (C78), commentaires de la zone en présentation (C89), image et CSV d’une zone, menu de l’IA, zone coupée au clavier, attente des écritures en cours sur le contenu d’une zone. C54 n’est décrit nulle part dans le dépôt : à confirmer par qui l’a relevé.

## Décisions prises en autonomie

- **Copies d’atelier** : la zone distribuée devient libre, comme avant ; seules les grilles posées dedans restent des grilles. Autre option : tout libérer, ce qui perdait les colonnes.
- **Numéros collés** : « 3. Fin » seul après des puces garde son numéro dans le texte. L’essai existant qui le changeait en liste numérotée à 1 colle maintenant « 1. Fin » : c’est le comportement que ce lot change.
- **Annuler dans un champ** : des lettres qui se suivent font une étape, une seconde de pause en commence une autre.
- **Grille exclue de la présentation** : absente du PowerPoint modifiable, et comptée parmi les objets laissés de côté.

## Reprise

Rien n’est commencé dans ces tranches. Points de départ relevés :

- **Cellules** (A76, A77, A56, A8/C35, C64, C69) : `duplicateTableLine` (`src/table-structure.ts`) copie le style des cellules, pas leurs textes mis en forme, qui vivent à part (`boardRichCells`). Le refus d’écrire vient de `preservesTableRichCellFormats`, dans `writeOperation` (`server/store.mjs`). `TableRichCellEditor.tsx`, `resizeFormatting` : même remède que `src/typing/draft-history.ts` à envisager.
- **Dessin et zones** (B1, B20, B13, B37).
- **Mode privé** (A60, A61) : un lot par requête demande peut-être une route au serveur, donc un accord avec le lot 106.
