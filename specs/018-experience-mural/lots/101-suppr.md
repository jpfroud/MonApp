# Lot 101 · T124 — Suppr n’efface que depuis le tableau

**But.** Suppr et Retour arrière n’effacent l’objet choisi que depuis la surface du tableau : jamais depuis un bouton, un volet, un menu ou un champ. Même règle pour Ctrl+X et Ctrl+D, pour un membre et pour un visiteur. Un objet choisi en cliquant sur le tableau s’efface toujours tout de suite. Version 1.0.4.

## Résultat, 27 décembre 2026

| Point | Reproduit sur 38503828 | Correction |
|---|---|---|
| H121, menu d’une cellule | Oui | Le menu refermé rend le clavier à la cellule. Avec des cellules choisies, Suppr les vide, même si le canevas a le clavier |
| H127, nom du tableau, minuteur | Oui pour le nom ; minuteur non atteint par l’essai sur l’ancien code | Règle commune |
| H113, vue Colonnes | Non rejoué seul sur l’ancien code | Règle commune |
| H129, « Type de … » | Oui | Règle commune, et Échap rend le clavier au bouton |
| H88, champ de la barre d’objet | Oui, avec un lien ouvert et la vue déplacée à la molette. Pas avec une rotation | La barre cachée garde le clavier dans le champ ouvert ; une barre encore cachée n’ouvre plus de champ sans clavier |
| H128 et H114, volets et guide | Oui (Commentaires, guide). Propriétés vérifiées après correction ; Discussion couverte par la règle, sans essai propre | Règle commune |
| C61, ligne supprimée sous la frappe | **Non** : le texte revient déjà dans « Texte non ajouté », et rien n’est supprimé | Protection étendue : après un champ fermé par quelqu’un d’autre, Suppr et Retour arrière restent sans effet jusqu’au prochain geste, au lieu de 700 ms |
| B11, « Hauteur » | Oui : changer la largeur recréait le champ de la hauteur, qui perdait le clavier | Le champ n’est plus recréé (`PlaceNumber.tsx`) |
| Visiteur | Oui (Personnes) | Mêmes règles |

La règle tient dans `src/keyboard/board-keys.ts`. Quand personne n’a le clavier, par exemple après un clic sur un simple texte, le dernier endroit touché décide.

## Décisions prises en autonomie

| Choix | Autre option | Raison | Revenir en arrière |
|---|---|---|---|
| **Validé par la session de pilotage le 27 décembre 2026.** Suppr ne fait rien depuis un résultat du volet « Rechercher » : il faut revenir au tableau (clic, ou Alt et =). L’essai `search-panel` qui attendait l’inverse est changé | Garder cette exception | La règle demandée dit « jamais depuis un volet » | Accepter `.side-panel` des résultats dans `aimsAtBoard` |
| Un panneau de la barre d’objet ouvert à la souris puis fermé par Échap ou d’un clic rend le clavier au tableau ; ouvert ou validé au clavier, il le rend à son bouton | Toujours au bouton | Suppr doit agir tout de suite après la barre | `close` dans `ObjectBar.tsx` |
| Cellule ouverte à la saisie et clavier revenu au canevas : le premier Suppr rend seulement le clavier à la cellule | Vider la cellule | Ne pas effacer un texte en cours | `erase` dans `TableCellLayer.tsx` |

## Contrôles

Le 28 décembre 2026, après fusion de la 1.0.3 publiée : construction, puis 125 essais sur 14 pages, verts sous chacun des trois moteurs, dont les 14 essais du lot. `grid-note-return` y passe, corrigé par la branche commune. La suite entière est laissée à la CI.

Avant cela, le 27 décembre :

Après fusion de `53624617`, en local, sans push :

- `pnpm check` et `pnpm build` passent.
- Chromium, 177 pages d’essais : 1 501 passés, 1 échec, 1 ignoré. L’échec, `grid-note-return:84`, existe aussi sans ce lot.
- `erase-from-board-only`, 14 essais, passe sous les trois moteurs. Les autres pages n’ont été jouées que sous Chromium, sauf `dynamic-table`, `table-cell-menu`, `visitor-together`, `unasked-close` et quelques scénarios. Seul accroc : `unasked-close:125` a échoué une fois sous Firefox, puis passé cinq fois de suite.
- Suite produit, jouée avant la fusion : un échec, `access-matrix`, présent aussi sans ce lot.
- Relecture par `enterprise-reviewer` : un point bloquant et trois importants, corrigés. Aucun appel réseau ni droit changé.
- Pas regardé à l’œil : aucun écran ne change d’aspect.

Essais adaptés parce que le comportement change : `search-panel` (Suppr depuis un résultat), `visitor-appearance` (Échap rend le clavier au tableau), `together-accidents` (un curseur retiré par un script demande un geste avant Suppr).

## Restes

- Ctrl+X avec des cellules choisies et le clavier sur le canevas : le premier appui rend seulement le clavier à la cellule.
- La case T124 du tableau des lots est laissée à la session parente.
