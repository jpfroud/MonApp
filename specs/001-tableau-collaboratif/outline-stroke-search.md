# Recherche de traits et de familles d’objets

Mural permet de chercher des objets selon leur type et leur couleur, puis de sélectionner les correspondances sur le canevas. [Find content in a mural](https://support.mural.co/s/article/find-content-in-a-mural)

- [x] RT1 · Conserver le filtre de fond, l'étendre aux zones et proposer le trait ou la bordure pour les notes, formes, zones et liaisons. Une ligne, flèche, connexion ou un tracé libre sélectionné comme type de recherche propose directement la couleur du trait. Les couleurs canoniques réunissent les variantes hexadécimales. Un trait invisible ou une bordure de note désactivée ne compte pas comme un trait coloré.
- [x] RT2 · Les compteurs et les résultats utilisent la même projection visible et suivent les changements confirmés. Une copie liée indisponible ne participe pas aux compteurs de couleur. Le changement de famille garde un filtre compatible et retire les filtres incompatibles, avec l'action d'effacement et la navigation existantes.
- [x] RT3 · Les images, tracés et grilles figurent dans les types d'objet. La recherche exacte des cellules et de la description d'image est en consultation, avec le remplacement direct de ces types désactivé. Les autres familles et les commandes de sélection restent utilisables. Ne pas modifier le modèle ni les droits.

Le filtrage se déroule dans le navigateur sur les objets déjà autorisés, y compris les champs de style projetés pour les copies liées. Les couleurs des plages de texte riche restent un filtre distinct à concevoir.

TypeScript, Vite et 24/24 parcours de recherche sur trois moteurs. Le rejeu final des six scénarios inclut la disparition de la couleur du trait d'une copie liée après révocation et le remplacement de cellule refusé.
