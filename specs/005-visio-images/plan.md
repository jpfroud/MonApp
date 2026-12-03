# Plan d’implémentation des images dans Visio

- **Branche** `005-visio-images`
- **Date** 3 décembre 2026
- **Spécification** [Images embarquées](spec.md)

L’import Visio retourne aujourd’hui une scène avec des cadres, des formes et des liens. Le parseur doit y ajouter un objet image pour chaque PNG visible qu’il sait placer. Les deux entrées existantes, import individuel et import par lot, continueront d’utiliser la même scène préparée dans le navigateur.

## Contexte technique

- TypeScript, React, lecture ZIP par fflate et lecture XML par le navigateur. Réutiliser la vérification des relations Office et la conversion des images déjà utilisée pour PowerPoint et les fichiers locaux. Aucune dépendance supplémentaire.
- Le serveur reçoit et valide les mêmes objets de tableau, avec les mêmes droits, les mêmes plafonds et la même clé de rejeu. Aucun schéma de stockage ni déploiement à modifier.
- Pour le projet, les tests Playwright couvrent Chromium, Firefox et WebKit sous Node.js 24. Les entrées invalides doivent échouer avant l’appel de création. Le lot conserve en outre ses plafonds de 6 Mio par dessin et de 12 Mio par requête.

## Vérification de la constitution

1. Le témoin P1 confirme le défaut sur un dessin synthétique et décrit le même rendu attendu dans l’aperçu et le tableau sauvegardé.
2. Les données restent locales jusqu’à la confirmation habituelle. Le parseur n’ouvre que les parts ZIP résolues et contrôlées. Le serveur conserve la validation des objets et l’authentification existantes.
3. Le décodage reste séquentiel et local. Vérifier les plafonds de dimensions et le budget cumulé de pixels avant l’appel au décodeur natif. Vérifier le budget sérialisé avant de conserver chaque objet, puis avant de produire un aperçu. Chaque occurrence compte dans les limites du tableau. Une cible identique est décodée une fois.
4. Les essais ciblent le parcours individuel, le parcours par lot, les rejets et la non-régression des formats Office voisins. Une revue indépendante et les résultats des trois moteurs précèdent l’intégration.

## Fichiers et responsabilités

- `src/visio-scene.ts` applique les contrôles de visibilité et de boîte avant la résolution du PNG, compare l’URI brute de la relation, puis produit l’objet image après validation et conversion.
- `src/office-package-xml.ts` conserve le type brut de la relation pour cette comparaison. La classification existante des relations structurelles et les rejets d’archive restent en place.
- `src/visio-images.ts` vérifie le PNG et ses scanlines en flux. Il borne le décodage et réutilise la conversion d’image de `src/board-files.ts`. Les plafonds et les comportements de l’import PowerPoint restent en place.
- `src/OfficeBoardImport.tsx` consomme la scène préparée avec le plafond individuel. `src/DiagramBatchImport.tsx` transmet son plafond de 6 Mio au lecteur Visio avant le rendu de l’aperçu et garde le plafond de 12 Mio sur la requête. Le SVG et le Canvas utilisent leurs modes actuels de rendu. Mettre à jour la description d’import si elle énumère les types reconnus.
- Les archives synthétiques et les assertions restent dans `tests/browser/fixtures/visio.mjs` et les suites d’import Visio et par lot.

Le [choix technique](research.md), le [modèle de données](data-model.md), le [contrat d’import](contracts/import.md), la [recette](quickstart.md) et les [tâches](tasks.md) précisent les limites. Le plan intègre les constats de la revue technique indépendante. Les bornes initiales sont des décisions techniques réversibles.

## Extension JPEG

- Dans `src/visio-scene.ts`, résoudre une cible canonique et le MIME admis après visibilité et géométrie. Vérifier la relation Office exacte. Appliquer le même contrôle de suffixe aux PNG et JPEG, sans imposer un suffixe à un Override compatible. Réutiliser l’archive OPC existante.
- Isoler dans `src/visio-jpeg.ts` la sélection du profil à l’en-tête et la lecture de l’orientation EXIF primaire. Réutiliser `server/jpeg-structure.mjs`, pur et déjà commun aux couvertures et pages PDF, pour contrôler les tables, les marqueurs, les scans et les dimensions du profil admis. Les dimensions codées servent au plafond de pixels, et le rapport de la boîte est comparé aux dimensions orientées. Le navigateur vérifie et décode ensuite les pixels. Le contrôle structurel ne décode pas les coefficients JPEG.
- Dans `src/visio-images.ts`, conserver la validation PNG spécifique. Les deux formats partagent la conversion de `src/board-files.ts`, les budgets, le cache et l’annulation existants. L’orientation est appliquée lors du réencodage Canvas. Vérifier cette étape par positions de couleurs avec tolérance, car l’encodage peut varier selon le moteur.
- Étendre les fixtures synthétiques, les essais de lecteur et les recettes individuelles et par lot. Vérifier la non-régression PNG et PowerPoint. Les parcours existants conservent leurs routes, les droits serveur et le format stocké.
