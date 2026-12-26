# Recherche des couleurs de texte

- [x] RE1 · Pour les titres, paragraphes, notes, formes et libellés de liaison, utiliser la partie **Texte** du filtre de couleur. Une note à deux couleurs apparaît dans chacune des deux catégories, une seule fois par couleur. Les marques transparentes, textes vides et titres de zone masqués ne participent pas aux résultats. Les couleurs héritées suivent le fond du canevas et le fond de paragraphe confirmé.
- [x] RE2 · Réutiliser les couleurs déjà projetées des copies liées, y compris les plages enrichies autorisées. Après retrait d'accès, aucune couleur source n'est proposée. Les résultats suivent les opérations confirmées; le filtre reste actif lorsque son volet est replié.
- [x] RE3 · Maintenir les filtres de fond et de trait, les changements de type, la navigation et la sélection. Aucun changement de données, droits ou commandes d'édition.

La recherche recense les couleurs de contenu des libellés (les listes incluent leurs marqueurs), indépendamment du zoom et du découpage de ligne dans le canevas. Les couleurs internes de tableaux, de documents, de graphiques et de médias ne font pas partie de cette partie du filtre.

Six parcours réussis sur Chromium, Firefox et WebKit après correction de l'en-tête de fixture d'import de formes enrichies. Les 18 scénarios de régression de fond, trait et compteurs passent également. TypeScript et Vite validés. Rejeu intégré du calcul mémorisé à effectuer.

## Revue et correction

Les deux revues indépendantes ont relevé les couleurs CSS transparentes, les remplacements de textes enrichis et le volume du catalogue. Les traits et encres entièrement transparents sont exclus, y compris les syntaxes rgb/rgba/hsl/hsla avec alpha nul et le séparateur moderne. Le catalogue limite l'affichage à 200 couleurs, avec saisie exacte et choix courant conservé. Après révocation, une couleur déjà choisie peut rester à zéro mais aucune couleur source non sélectionnée ne reste proposée. Le remplacement simple laisse les libellés enrichis en lecture seule et les résultats de grille lisent leurs cellules plutôt que la sérialisation.

36/36 passages finaux sur trois moteurs (couleur, recherche, remplacement et ancien filtre éditeur), TypeScript et Vite validés. Un premier scénario WebKit a constaté l'état optimiste avant l'écriture; le test final attend la valeur persistée.
