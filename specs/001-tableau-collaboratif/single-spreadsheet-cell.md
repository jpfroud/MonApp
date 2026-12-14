# Coller une cellule de tableur sur le canevas

Complément du [collage externe](spec.md#choisir-le-format-dun-collage-externe). Les [notes de version de Mural](https://www.mural.co/blog/product-release-notes) indiquent qu’une cellule Excel isolée produit un post-it.

## Critères

- **CU1** En édition, Ctrl+V ou ⌘V dépose un seul post-it au centre de la vue. **Coller ici** le centre au point choisi. Un seul **Annuler** retire la note. Le collage respecte le cadre d’atelier, le tour privé, la session et les droits en vigueur.
- **CU2** Le texte brut est la seule source du libellé. Une cellule de tableur reconnue conserve ses espaces, accents, guillemets, formules littérales et sauts de ligne internes cités. Le séparateur final de ligne du tableur disparaît. Un texte trop long est refusé sans troncature.
- **CU3** Une sélection Canevif reste prioritaire. Les références de copies liées gardent leur parcours. Une plage reconnue conserve le choix des formats. Le PNG fourni en aperçu par le tableur ne supplante ni la cellule ni la plage. Une image seule ou un collage ordinaire sans indice probant garde son comportement.
- **CU4** Ni le contenu ni les styles HTML ne sont insérés. Une table HTML ordinaire ou des métadonnées manquantes, illisibles ou trop volumineuses ne suffisent pas à changer une ligne de texte en post-it. Les champs éditables conservent le collage local.

## Plan et tâches

- [x] T001 [CU2–CU4] Distinguer une cellule, une plage et un texte ordinaire dans `src/external-board-paste.ts` avec des indices bornés, sans créer de DOM ni charger de ressource. Tester les indices ambigus et les limites dans [les tests produit](../../tests/product/external-board-paste.test.mjs).
- [x] T002 [CU1–CU4] Mutualiser le chemin de collage du clavier et du menu dans `src/App.tsx`. Réutiliser le placement et les contrôles de création existants.
- [x] T003 [CU1–CU4] Vérifier le résultat enregistré, l’annulation et les formats voisins sur trois moteurs dans [la recette du collage](../../tests/browser/external-board-paste.spec.mjs), puis contrôler le typage et la construction.

## Reproduction du 14 décembre 2026

Sur la base `c04633e`, deux essais Chromium avec une cellule Excel synthétique ont enregistré un objet `text` et le séparateur de fin de ligne. Le collage ne lisait que le texte et les images.

## Choix et vérification

Le texte d’un post-it individuel accepte 8 192 unités UTF-16. Les limites des lots restent inchangées. Le détecteur ignore le HTML au-delà de 65 536 unités UTF-16 et le menu écarte aussi les fichiers HTML de plus de 64 Kio avant décodage. La reconnaissance exige une table d’une ligne et d’une cellule non fusionnée, un marqueur de tableur et une valeur unique dans le texte brut. Le navigateur peut ôter tous les marqueurs. Le collage reprend alors le comportement habituel, comme avec un accès au seul texte brut.

Le 14 décembre 2026, 19 tests produit, le typage et la construction ont réussi. La recette de collage et les vérifications ciblées du menu ont réussi 17 fois sur Chromium, Firefox et WebKit. Les quatre cas exclus correspondent aux deux tests du presse-papiers natif réservés à Chromium. Dix passages Chromium supplémentaires et six vérifications du contexte et des droits ont réussi. Dans le tableau d’exemple, GStack `qa-only` a confirmé la création du post-it au centre et le retour aux dix éléments après Ctrl+Z.

Les tests emploient des données synthétiques, y compris le presse-papiers natif de Chromium. Un copier-coller depuis une installation Excel réelle reste à vérifier. Vite conserve les avertissements sur la taille des fichiers et l’externalisation de `node:crypto`. La CI complète et les validations humaines restent ouvertes.
