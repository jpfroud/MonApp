# Lot 114 · T138 — Tableaux de cellules et tableau dynamique (1.0.5)

**But.** Rapprocher de Mural les gestes sur les tableaux, sans perdre le travail de l’autre personne.

**État.** Tranche 1, fluidité et deux points du tableau dynamique livrés, fusionnés avec les lots 111, 112, 113 et 118. Restent K3, K12, K13, K62, K47, K48 et K72, voir « Reprise ». Aucun changement de schéma.

## Fait

| Point | Ce qui change |
|---|---|
| K49 | Après « + », la cellule neuve est choisie et la frappe s’y écrit. Les lettres tapées avant l’arrivée de la ligne sont gardées. |
| K79 | Un double-clic sur un trait ou un bord ouvre la cellule voisine. |
| K31 | Si la barre d’objet couvrait les poignées de colonne, elle passe en bas de l’écran. |
| K74 | Un tableau collé ou importé (CSV, Excel) naît assez grand pour tout son texte. |
| K58, D33 | Plus aucun message quand la page a repris elle-même l’écriture. Le message restant ne parle plus de recherche. |
| Défaut connu de la 1.0.4 | Un texte tapé juste après avoir décoché une case attend que la case parte, et n’est plus pris pour une modification de quelqu’un d’autre. |
| D32, C28 | Annuler et Rétablir ne touchent qu’aux cellules de l’étape, à leur place actuelle. Une cellule récrite par quelqu’un d’autre garde son texte, et la page le dit. |
| K14 | Un clic sur le nom choisi d’une colonne dynamique montre ses commandes ; taper le renomme toujours. Alt+↓ y entre au clavier ; à 390 px il reste dans l’écran. |
| K45 | Date et Case à cocher sont grisés, avec le nombre de valeurs qui ne se liraient plus. |
| K15 | « Options de collage » propose « Tableau dynamique » sur la carte du tableau, éteint par défaut. |
| C3 | Une colonne copiée se recolle en colonne. |
| C14 | Supprimer une colonne utilisée par une formule est refusé en nommant la colonne calculée. |
| C27 | Taper sur plusieurs cellules remplace le texte de la première. |
| I1, I19 | La découpe du texte et des adresses est gardée avec la cellule. |

Déjà corrigés avant ce lot : C1, C2, C4 et C15 par le lot 108 ; C44 (« 1 000 » se trie comme un nombre) déjà dans la branche, lu dans le code et non rejoué à l’écran.

## Mesures

Zoom à la molette, Chromium, même machine, une seule passe avant et une après :

| Tableau | Médiane | 90e centile |
|---|---|---|
| 10 400 textes différents | 34 → 18 ms | 128 → 37 ms |
| 4 160 adresses web | 59 → 22 ms | 96 → 28 ms |

## Décisions prises en autonomie

- **K31** : la barre va en bas plutôt que de s’éloigner du tableau, faute de place au-dessus. Retour : `handlesOf` dans `src/Canvas.tsx`.
- **K45** : un type est refusé dès qu’une valeur ne se lit pas ; rien n’est converti (« 27/12/2026 » n’est pas accepté comme date). Retour : `misfits`.
- **K15** : un interrupteur plutôt qu’une sixième carte. L’enquête conseillait d’attendre une vérification dans Mural par le propriétaire ; le choix ordinaire ne change donc pas.
- **D32** : une étape qui porte des mots mis en forme, ajoute ou retire des lignes suit encore l’ancien chemin, tout ou rien.

## Limites

- Collé dans une zone trop petite, un tableau garde son ancienne taille et peut encore couper un texte long.
- L’annulation cellule par cellule recalcule les tailles : une ligne peut rester un peu plus haute qu’avant.

- Annuler une cellule dans un tableau à colonnes typées échoue, avec un message, si quelqu’un y a ajouté une ligne depuis (`table_fields_changed`).
- Après deux refus du serveur, l’ajustement d’une cellule où un objet vient d’être posé s’arrête sans message.

## Relecture

`enterprise-reviewer`, sept constats. Corrigés : le bloquant (après « + », la frappe pouvait remplacer le texte d’une ligne arrivée au même instant) et les deux importants (texte perdu si la ligne est refusée, reprise d’une annulation abandonnée en silence), plus la largeur d’un collage dynamique dans une zone. Les deux premiers ont un essai qui échoue sur l’ancien code ; celui de la reprise d’annulation retardée échoue si la page n’essaie qu’une fois. Les deux mineurs restants sont ci-dessus.

## Reprise

Conception proposée, rien n’est codé :

1. **Stockage de K3, K12, K13, K62**, sans changement de schéma : un JSON versionné en UTF-8, trois octets par point, à partir de l’adresse 40000 dans `points`. `readTableStyle` d’une page 1.0.4 l’ignore (rang de ligne ≥ 100) ; limite de 8 192 points par objet. Les types neufs vont seulement là : une page 1.0.4 voit une colonne de texte.
2. **Page 1.0.4 pendant la mise à jour** : elle récrit `points` sans ce bloc. Ajouter un paramètre de connexion et un drapeau `tableColumns`, et le lui rendre au serveur sur le modèle de `keepDynamicTable` (`server/table-view-keep.mjs`). Tant que le serveur n’annonce pas le drapeau, la page n’offre rien de neuf.
3. **K3** : nombre, paragraphe, choix multiple, URL ; les ajouter à `misfits`, aux icônes des exports et au tri.
4. **K12** : liste de choix par colonne (nom, couleur). Renommer récrit les cellules ; un choix encore utilisé ne se retire pas.
5. **K13, K62** : plusieurs vues « Colonnes » nommées, avec regroupement et colonnes masquées propres. Garder l’adresse 9501 et le bit 4 de 9500 pour la première vue, que lit une page 1.0.4. Plusieurs vues en grille changeraient la largeur d’un objet partagé : à trancher.
6. **K47, K48, K72** : partir de `cell-word-formats.ts` (lot 108). Ces mots mis en forme demandent des identifiants de lignes et de colonnes (`tableFields`), absents d’un tableau simple. K72 n’a pas été reproduit.

## Contrôles

- Chaque point corrigé a son essai. Joués sur la branche commune sans ce lot, 15 des 15 essais de `table-everyday` présents alors et trois de `dynamic-table` échouent ; tous réussissent avec lui. Exceptions : C3, C14 et l’import CSV de K74 ont aussi un essai du produit ; le texte de D33 est vérifié par `text-replacement`.
- L’essai de K58 écrit après la première livraison a montré que le message restait : une couche de `enqueueOperations` perdait la réponse. Corrigé.
- `table-everyday` et `dynamic-table` : trois moteurs. Écrans regardés à 1440 et 390 px.
- Case décochée puis texte tapé, sous WebKit, 30 répétitions : 4 échecs avant la dernière correction, aucun sur 60 après.
- Suites entières laissées à la CI.
