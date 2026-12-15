# Barre d’actions du post-it sélectionné

Retour utilisateur du 15 décembre 2026. La barre doit être familière à la sélection d’un post-it dans Mural. Canevif conserve ses couleurs, son style d’icônes et ses composants.

## Critères

- À la sélection, la couleur est représentée par un seul bouton montrant la couleur courante. L’ouvrir permet d’atteindre les huit teintes et d’identifier la teinte active. Pour les notes de couleurs différentes, annoncer le mélange.
- Présenter la couleur, la bordure et le réglage de la taille et de la forme au début de la barre. Garder les commandes du texte regroupées et identifier chaque action au clavier. Le verrouillage et le placement de la note restent accessibles selon les droits.
- La palette s’ouvre aussi au clavier et au toucher. Échap ferme la palette et rend le focus à son bouton. La barre reste dans la zone disponible au-dessus ou au-dessous de la note. La rotation et les conversions restent dans **Plus d’actions pour la note** et au clic droit. Les propriétés détaillées restent accessibles.
- La palette de couleur, les préréglages d’apparence et le panneau de format s’ouvrent dans un emplacement commun. Passer de l’un à l’autre referme le précédent. Sur ordinateur, les réglages ouverts restent dans la largeur de la barre à l’espacement entre commandes près. Échap rend le focus au bouton qui a ouvert le réglage. Vérifier la séquence à 390 pixels au pointeur et au clavier.
- En portrait et en paysage, la barre laisse **Rechercher** accessible si ses commandes croisent le bouton flottant. Une barre située à gauche conserve son ancrage près du post-it.
- Une modification utilise les contrôles de sélection et les opérations existants. Vérifier l’annulation, la perte du droit d’édition, le retour du focus, la bordure concurrente et l’utilisation sur écran de 390 pixels.
- Glisser depuis **Déplacer la note** déplace le post-it sélectionné à la souris ou au toucher. Le post-it garde son décalage par rapport au pointeur. Le geste reprend l’aperçu, les guides, l’aimantation et le rattachement aux zones du glissement sur la note. Un clic ou une activation au clavier sans glissement conserve le placement en deux temps.
- Pendant ce geste, Échap, l’annulation du pointeur, un changement de sélection et la perte des droits abandonnent le déplacement. Le lecteur et le post-it verrouillé ne proposent pas la poignée. Vérifier aussi l’annulation après dépôt et un repère de position au toucher.
- Après la confirmation d’un déplacement, le placement en deux temps et les réglages d’apparence restent disponibles sur le même post-it. Une modification concurrente ou un remplacement du post-it annule le placement en cours.
- Sur un post-it libre et déverrouillé, la flèche **Options de verrouillage du post-it** est visible à côté du cadenas lorsque le verrou d’animation est disponible. Elle propose **Verrouiller la note** et **Verrouiller pour l’animation**. Le cadenas déclenche directement le verrou ordinaire. Le choix du menu s’applique à la note courante et le cadenas garde ce comportement sur la prochaine note. Échap rend le focus à la flèche.
- Après un déplacement, la flèche garde sa place dans la barre. Elle reste inactive jusqu’à la confirmation du serveur, puis devient de nouveau utilisable si les droits et la note le permettent.
- Les verrous existants et les groupes conservent leurs gestes. L’éditeur garde le cadenas ordinaire et le lecteur garde ses commandes de navigation. Un changement de sélection, de droit ou du verrou pendant l’inspection invalide le menu ou la confirmation. Le cadenas garde la source de l’appui. Le placement vérifie encore sa source confirmée au moment du dépôt. Vérifier aussi le menu à 390 pixels et une réponse d’inspection retardée.
- Pour un post-it qui accepte les réactions, la barre donne accès à la première réaction dès la sélection. Les membres en lecture continuent de consulter les compteurs existants. Échap rend le focus au bouton qui a ouvert le dialogue lorsqu’il reste disponible. La disponibilité suit la connexion, les droits et le contexte d’atelier. [Réactions dans Mural](https://support.mural.co/s/article/React-to-a-sticky-note)

- La palette membre propose **Couleur personnalisée** après les teintes usuelles. Le sélecteur visuel et le champ hexadécimal permettent de préparer le même remplissage. **Appliquer** déclenche une seule modification confirmée sur le post-it ou la sélection compatible. Échap quitte la saisie et rend le focus à sa commande. Fermer la palette, changer de sélection ou perdre le droit d’édition abandonne la saisie. Dans Propriétés, la même commande est disponible pour le post-it et les formes simples. Les formats précédemment stockés restent lisibles. [Couleurs dans Mural](https://support.mural.co/s/article/choose-custom-colors)

[Référence des actions dans Mural](https://support.mural.co/s/article/Customize-sticky-notes) · [Déplacer une note dans Mural](https://support.mural.co/s/article/move-and-rotate-sticky-notes) · [Cadrer une note dans Mural](https://support.mural.co/s/article/zoom-in-to-a-sticky-note) · [Choix du verrou dans Mural](https://support.mural.co/s/article/lock-and-unlock-objects)

## Palette personnelle à couvrir

Une personne enregistre une teinte depuis **Couleur personnalisée** et la retrouve sur un autre tableau une fois connectée au même compte. La palette peut être consultée avant d’appliquer une teinte à un objet modifiable. Remplacer ou retirer une teinte de la palette agit sur les choix futurs. Le remplissage confirmé des objets du tableau garde sa propre valeur. [Couleurs mémorisées dans Mural](https://support.mural.co/s/article/choose-custom-colors)

La recette couvrira deux sessions du même compte, un autre compte sur le même tableau, l’annulation de l’application à un objet, le rôle de lecture et l’usage pendant une bascule. Les palettes appartiennent au compte. La couleur d’un objet continue de suivre les droits du tableau. Les instances de deux versions successives doivent permettre le parcours documenté pendant leur coexistence.

## Vérification du verrou du post-it

TypeScript et Vite réussissent avec Node.js 24. Les 12 passages ciblés réussissent sur Chromium, Firefox et WebKit. Ils couvrent les trois rôles, le cadenas tactile, Échap à 390 pixels, la confirmation du verrou d’animation et les inspections retardées lors d’une écriture concurrente ou de l’ouverture d’un autre dialogue. [Recette](../../tests/browser/sticky-quick-actions.spec.mjs)
