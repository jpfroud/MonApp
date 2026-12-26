# Données de l’import Visio

| Donnée | Champs utiles et validations |
|---|---|
| Référence de partie image | Identifiant unique dans les relations de la page (`id`), URI brute (`type`), cible canonique (`path`) et type de contenu `image/png` ou `image/jpeg` (`contentType`). |
| Image dans la scène | ID local Visio (`id`), ordre (`layer`), boîte locale (`x`, `y`, `w`, `h`) et référence à la partie (`path`). La visibilité et la boîte sont établies avant de lire les octets du média. |
| Partie traitée | Clé canonique (`path`), dimensions codées (`width`, `height`), animation du PNG (`animated`) ou orientation EXIF primaire du JPEG (`orientation`) et représentation mise en cache après conversion (`url`). Le budget de pixels porte sur les cibles distinctes décodées, PNG et JPEG confondus. |
| Objet natif | Identifiant Canevif (`id`), type `image` (`type`), position et boîte (`x`, `y`, `w`, `h`), rang (`layer`) et `frameParentId` de la page. `url` contient la représentation du convertisseur natif dans sa limite de 750 000 caractères. |
| Aperçu ou import | La liste `objects` sert au rendu de l’aperçu puis à l’import authentifié, avec un budget UTF-8 qui inclut chaque occurrence. L’aperçu du lot ne montre que la première page et le tableau complet conserve toutes les pages. En cas d’annulation ou de contenu invalide, la scène de ce fichier reste indisponible pour la création. |

La lecture et l’écriture utilisent le modèle d’image déjà pris en charge. La base et le format des archives Canevif restent ceux du produit.
