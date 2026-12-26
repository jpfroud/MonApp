# Choisir et déposer un post-it de couleur

Le parcours membre reprend le choix d’un format et le dépôt d’une couleur décrit par [Mural](https://support.mural.co/s/article/add-a-sticky-note). La palette de Canevif s’ouvre avec **Note (N)** au-dessus des commandes du tableau. Elle se referme à la création ou lorsque l’on quitte l’outil.

## Critères d’acceptation

- **PC1** En édition, je garde le clic habituel sur le canevas après activation de l’outil, le double-clic en sélection et l’accès direct à **Ajouter des notes en série**.
- **PC2** Je peux glisser l’une des huit couleurs du tableau. L’aperçu local suit le pointeur. Le dépôt sur le canevas crée une seule note centrée au point choisi, en tenant compte du zoom, de l’aimantation et du rangement dans une zone en grille. La saisie s’ouvre aussitôt.
- **PC3** La palette reprend initialement les dimensions confirmées pour ce compte et ce tableau. Je peux choisir le rectangle, le carré ou le rond sans écraser cette préférence. Un clic, un toucher ou l’activation clavier d’une couleur dépose le post-it au centre de la vue.
- **PC4** Échap, l’annulation du pointeur, un autre contact ou le relâchement sur une commande abandonnent le glissement. La lecture seule et les zones verrouillées empêchent la création. Aucun de ces refus ne modifie la révision du tableau.
- **PC5** Avec l’outil Note, le point de départ réel du clic ou du tracé détermine la zone, même au bord d’une grille verrouillée. L’aimantation règle le coin et les dimensions de la note libre. Un tracé carré ou rond conserve deux côtés égaux et le format choisi.
- **PC6** Changer d’outil pendant le tracé abandonne le geste, même si on réactive **Note** avant de relâcher le pointeur. Le contrôle de la grille s’applique indépendamment de la présence de la palette.
- **PC7** En passant d’une forme à une note, les deux clics sur la note ouvrent son texte même si le navigateur n’a pas encore redessiné le tableau entre les deux clics. La barre de la nouvelle sélection reste inactive tant qu’elle n’est pas positionnée. En taille automatique, le champ d’une note affiche la valeur ajustée arrondie et le bouton **Auto** reste marqué actif. La taille tient compte des listes et du texte enrichi, y compris au passage en mode manuel et pour les touches de taille. Quand le texte automatique est inférieur à 8, **A−** est indisponible et **A+** permet de passer à la taille manuelle minimale.
- **PC8** Au relâchement après un déplacement, les commandes de transformation de la sélection conservent leur place et restent désactivées en attendant la confirmation du serveur.

## Réalisation

Le composant de palette capture le pointeur sur la pastille et présente les choix de format. Le canevas convertit les coordonnées dans la caméra courante et utilise le circuit du double-clic pour la création, les refus et la saisie. Seule la validation peut émettre une opération. Les contrôles côté serveur et le protocole restent inchangés. La barre des invités conserve ses commandes actuelles.

- [x] PC1 et PC3 · Intégrer la palette compacte à l’outil et vérifier le clavier, le petit écran et les commandes historiques.
- [x] PC2 et PC4 · Vérifier l’aperçu, le dépôt, la saisie, les annulations et les refus sur un tableau synthétique.
- [x] PC5 · Exercer un point à deux unités du bord, le tracé d’un rond et le glissement court dans une grille verrouillée avec aimantation active.
- [x] PC6 · Quitter le tracé avec **V** en grille verrouillée et avec **V** puis **N** sur le fond. Vérifier que les objets et la révision restent identiques après relâchement.
- [x] PC7 · [Double-clic entre deux rafraîchissements](../../tests/browser/canvas-sticky-double-click.spec.mjs), [taille de liste](../../tests/browser/canvas-rich-text.spec.mjs) et [petite note](../../tests/browser/sticky-selection-text-size.spec.mjs).
- [x] PC8 · [Retarder la confirmation et vérifier la position et la largeur de la barre](../../tests/browser/canvas-selection-formatting.spec.mjs).

[Parcours automatisés de la palette](../../tests/browser/sticky-palette.spec.mjs) · [Double-clic et formats au clavier](../../tests/browser/canvas-sticky-double-click.spec.mjs). Le glissement à plusieurs contacts utilise l’émulation native de Chromium. Le toucher simple est aussi exercé sur Firefox et WebKit.
