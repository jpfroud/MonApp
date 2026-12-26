# Style d'une zone de texte en visite

Un visiteur autorisé à modifier une zone de texte autonome peut régler sa taille, son alignement, sa graisse, son italique et sa couleur depuis la sélection ou le menu contextuel. Les choix de couleur reprennent la palette de 24 teintes et la saisie visuelle ou hexadécimale des post-it. Une taille non définie reprend la taille par défaut du texte. Les plages enrichies et leurs liens canoniques sont conservés.

## Critères d'acceptation

- La capacité `X-Canevif-Visitor-Free-Text-Style: 1` dépend de la capacité de texte libre existante. Le même objet éligible à l'édition de texte libre reçoit ces actions, selon sa génération, sa connexion et sa permission actuelle. La révocation, la lecture seule, le verrouillage, les copies liées et les ateliers privés continuent de protéger toute mutation. Le réglage de style est suspendu pendant un atelier en sous-groupes.
- Une commande `update` déclare `objectType: 'text'` et `freeTextStyle: true`, compare exactement un champ parmi `fontSize`, `textAlign`, `fontWeight`, `fontStyle` et `textColor`, et en modifie ce seul champ. Le serveur valide les dimensions et six chiffres hexadécimaux. La taille explicite est comprise entre 8 et 128 unités. `null` pour la taille reprend le défaut du texte. L'absence de valeur est une préimage valide pour les cinq champs.
- La pile privée expose les têtes de style uniquement à un client qui annonce cette famille. Les commandes d'annulation et de rétablissement conservent les mêmes marqueurs. Un changement concurrent du même champ bloque sa reprise. Une modification du texte, de la position ou d'un autre champ ne l'efface pas.
- Le serveur antérieur relit la scène et masque une tête de style de texte inconnue. Les anciens clients membres reçoivent un instantané lors du retrait d'une propriété de style du texte. Le serveur et le client antérieurs conservent leurs commandes de contribution existantes.

## Plan de compatibilité

Le journal visiteur des versions existantes sait comparer les préimages de ces champs. Les versions antérieures distinguent déjà les familles d'historique par le discriminant `visitorObjectType` du reçu JSON. Enregistrer les nouvelles commandes sous la famille `text-style`, distincte du type de scène `text`. Le marqueur empêche une ancienne pile de présenter ou rejouer une action qu'elle ne connaît pas. Réutiliser les tables d'historique existantes et la mutation canonique ordinaire. Aucune migration SQLite.

L'instantané signale `freeTextStyle.history` seulement après négociation. Cette capacité participe à la version conditionnelle et à la base de projection. Une mutation de style utilise la relecture complète existante. Les deltas des opérations compatibles transportent les têtes négociées. Le retour au serveur historique conserve les valeurs de scène persistées et n'interprète pas les nouvelles têtes privées.

La recette vérifie les permissions, les commandes invalides, les champs concurrents, le rétablissement après rechargement, la compatibilité avec deux serveurs historiques, et la navigation souris, clavier et tactile sur les trois moteurs. Une base éphémère est utilisée pour le passage entre versions.

## Preuves

- Deux parcours HTTPS réussis sur chacun des moteurs Chromium, Firefox et WebKit, au clavier, au clic droit et au toucher. Le scénario vérifie les cinq propriétés, l'effacement de la taille explicite, l'annulation, le rétablissement, la fermeture à la révocation et l'absence de requête de palette de compte.
- Avec chacun des serveurs exacts `55ff74e38cbf8bc1440d2744be41af5ed9e7fffe` et `b101c3de32e21c58e92edb490a3c1732e47ece46`, trois parcours HTTPS vérifient que le client candidat permet toujours la création du texte autonome et masque le nouveau style.
- Trois scénarios produit vérifient les négociations, les préimages et la protection des droits, dont les ateliers privés et sous-groupes, puis un passage roulant de chaque binaire historique au candidat, retour roulant à l'historique et reprise roulante du candidat avec la même base. La tête inconnue reste impossible à rejouer sur une ancienne version.
