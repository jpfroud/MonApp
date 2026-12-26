# Pictogrammes locaux sur le tableau

> Le [lot 21](../018-experience-mural/lots/21-icones.md) a remplacé ce catalogue de 81 icônes par une bibliothèque de 2 605, avec une autre recherche (PC1). PC2 et PC4 restent vrais pour toutes les icônes. PC3 aussi, mais le serveur compare les pixels d’une icône de la bibliothèque, et ses octets seulement pour les 81 premières, qui ne changent pas.

## Périmètre du catalogue

Pendant un atelier, un membre recherche une idée, un risque ou une action en français ou en anglais et choisit sa couleur. La référence [Ajouter des icônes dans Mural](https://support.mural.co/s/article/add-icons) décrit la recherche, le clic ou le dépôt au pointeur, puis le réglage de la taille et de la couleur.

Le catalogue fournit les images à la demande. L’application pilote le sélecteur, le placement, la confirmation et l’historique. Elle conserve les droits de création, de remplacement et de copie des images, les [restrictions d’atelier](workshop-tools.md) et les limites du canevas.

## Critères d’acceptation

- **PC1** Les libellés français sont triés. La recherche combine des fragments de mots, sans distinguer accents, ligatures, ponctuation et casse. Un champ vide retrouve tous les choix. Une recherche infructueuse renvoie une liste vide.
- **PC2** Une couleur hexadécimale à six chiffres produit un PNG local de 192 × 192 pixels, transparent, avec des contours adoucis. Un motif inconnu ou une couleur invalide ne donne aucune image. Le décodage doit fonctionner dans Chromium, Firefox et WebKit.
- **PC3** À motif et couleur identiques, les octets sont identiques sur les différents postes. Seule une correspondance intégrale avec une image du catalogue donne accès à la recoloration. Une image recadrée, réencodée, altérée ou étrangère reste une image ordinaire si ses octets ne correspondent plus.
- **PC4** L’objet existant `image` reçoit le PNG dans `url`, le libellé initial dans `imageAlt`, un fond `#00000000` et un trait d’épaisseur zéro. L’identification survit à la copie, à la sérialisation JSON, au redimensionnement et au changement du texte alternatif. Une recoloration ne change que `url`. Les anciens clients affichent les pixels même sans le catalogue. Le SVG embarque le PNG avec sa résolution d’origine.

## Choix techniques et vérifications

1. Vérifier la recherche, l’identification exacte et le contrat des objets dans `tests/product/pictograms.test.mjs`.
2. Garder dans `server/pictogram-masks.mjs` les masques publiés avec Lucide 1.83.0. Ils ont été produits une fois, dans un navigateur, par un script retiré au lot 21. [Licence Lucide et Feather](../../public/licenses/lucide-react-1.83.0.txt).
3. Chaque couleur remplace la palette PNG et son contrôle d’intégrité. Le masque compressé reste identique. La reconnaissance limite la longueur avant comparaison, sans décompression de données du tableau.
4. Vérifier les pixels dans `tests/browser/pictograms-catalog.spec.mjs`. Ne jamais produire à nouveau ces masques : leurs octets changeraient avec le moteur de rendu, et les anciennes icônes ne se recoloreraient plus.

La qualification du sélecteur et des actions collaboratives relève du parcours d’intégration.
