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

### Incrément progressif

Étendre uniquement le filtre d’admission dans `src/visio-jpeg.ts`. Un SOF2 8 bits mono ou trois composantes passe dans le même validateur partagé jusqu’à la fin d’image. Le filtre SOF0 conserve le premier scan couvrant toutes les composantes. `inspectJpegStructure` conserve sa lecture des tables, le suivi des bandes et raffinements, les bornes de 128 marqueurs et 64 scans. La sélection du profil et les tests utilisent la structure du fichier, indépendamment de la conversion de pixels.

Appliquer le même contrôle EXIF avant estimation du rapport et la même conversion de l’image native. Vérifier le JPEG couleur progressif et le monochrome avec le décodeur réel sur Chromium, Firefox et WebKit. En Node, lire les trois chemins distincts de réussite, de structure tardive invalide et de budget avant décode. Vérifier l’orthogonalité des plafonds de scène et de pixel cumulé.

Avant intégration, mesurer la mémoire maximale de l’arborescence du navigateur pendant la conversion complète sur la même machine, navigateur neuf et sans activité concurrente. Préparer un motif synthétique identique en baseline et en progressif couleur 4:4:4 au plafond de 20 Mpx, puis trois cibles distinctes atteignant 60 Mpx par dessin. Faire des passages comparables sur chaque moteur avec la même visibilité, vérifier que les fichiers restent dans les plafonds, et enregistrer mémoire de repos, pic observé de mémoire privée et de working set des processus du navigateur isolé, durée de préparation et retour après conversion ou annulation. Le comptage logique des pixels et la mémoire JavaScript seule ne couvrent pas les tampons natifs de coefficients progressifs. En cas de croissance ou de blocage significatif observé, revoir la borne à partir des mesures avant intégration.

La mesure native du 3 décembre a suivi trois répétitions des quatre cas de chaque moteur, dans un build de recette sans SDK média. Les 36 aperçus ont abouti. Parmi les 35 relevés attribuables, le progressif augmente le pic privé additionnel de 97 à 112 Mio à 20 Mpx sous Chromium et de 99 à 100 Mio sous Firefox. Les chiffres caractérisent l’ensemble des seules arborescences des navigateurs observés et ces fichiers synthétiques sur Windows. La revue du plafond précède l’intégration.

La [norme T.81, B.2.2 et B.2.4](https://www.w3.org/Graphics/JPEG/itu-t81.pdf#page=40) impose que la table de quantification d’une composante reste inchangée de son premier à son dernier scan progressif. Le lecteur Visio active la vérification de révision de table au SOS de chaque composante dans le validateur commun. Elle détecte un changement suivi d’une restauration et préserve les définitions identiques et la réutilisation d’une destination après le dernier scan de la composante précédente. Les couvertures et les pages PDF conservent leurs contrôles existants. Un rejeu PDF d’un contenu historique conserve ainsi son reçu, tandis qu’une image Visio admise est convertie par le Canvas avant son import. L’oracle couvrira aussi un fichier couleur dont le premier scan contient une seule composante. Ce contrôle relève de la conformité du fichier.

La sélection d’un second fichier peut actuellement annuler l’analyse du premier sans interrompre une promesse native de décodage déjà lancée. Mesurer ce cas séparément en observant les débuts et fins des deux décodages natifs et les pics attribués. Vérifier que le seul aperçu publié est celui du fichier sélectionné en dernier. L’évaluation en régime séquentiel ne mesure pas ce chevauchement.

Le banc de remplacement Chromium sur le build final a observé un chevauchement de 118 à 135 ms entre les promesses natives. Les trois parcours convergent vers le dernier aperçu entre 919 et 950 ms, sans écriture sur le tableau. La mémoire privée additionnelle au pic se situe entre 318 et 324 Mio. Les deux témoins attribuables à sélection unique atteignent l’aperçu en 602 et 668 ms et ajoutent 200 à 207 Mio au pic privé. Un troisième témoin termine en 622 ms et sort de la comparaison mémoire pour un descendant illisible. Le banc mesure l’arborescence et les promesses livrées en JavaScript. L’arbitrage du plafond et d’une éventuelle sérialisation des décodages reste ouvert.

## Sérialisation des conversions Visio

Les imports individuels et en lot appellent le même module `visio-images` dans un onglet. Le créneau partagé se prend après la validation d’enveloppe et de budgets, avant validation des pixels du PNG puis conversion native. Une sélection annulée quitte la file sur le signal existant. Une conversion qui a commencé libère le créneau lorsque le convertisseur retourne ou échoue, y compris si entre-temps le dialogue a fermé. Le contrôle avant émission de la scène reste au lecteur. Le dialogue peut fermer pendant que sa conversion se poursuit. Une promesse qui ne se termine jamais maintient les autres conversions Visio de cet onglet en attente. L’annulation d’une demande en file reste immédiate.

La régression contrôlée garde le premier décodage en suspens, annule un deuxième candidat en attente et laisse le troisième avancer à la libération. Elle exerce aussi le passage de main après échec. La recette navigateur couvre le remplacement dans le sélecteur et la fermeture du dialogue individuel suivie de l’ouverture du lot. La mesure compare ensuite les intervalles des promesses et les pics observés.

La dérivée finale a passé les 42 parcours sur Chromium, Firefox et WebKit. Sur les mêmes archives de remplacement, les trois essais Chromium se sont terminés en 1 051, 1 085 et 1 063 ms avec 0 ms de chevauchement de promesses. Deux remplacements ont donné des relevés privés attribuables, à 269 et 270 Mio supplémentaires au pic. Les deux témoins attribuables donnent 202 et 206 Mio en 611 et 621 ms. Un témoin et un remplacement comportent un relevé de processus illisible et sont écartés des valeurs de mémoire. Les deux inventaires du build de mesure concordent. Les relevés sur les appareils cibles restent à réaliser.
