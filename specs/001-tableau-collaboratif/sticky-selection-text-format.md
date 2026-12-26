# Formater le texte d’un post-it sélectionné

- **Format du texte** ouvre les commandes de police, de couleur du texte, de soulignement, de barré et de listes pour un seul post-it. Chaque choix s’applique à l’ensemble du texte dès confirmation de l’opération. L’ouverture et la fermeture du panneau laissent la révision du tableau intacte.
- **Modifier le texte** ouvre l’éditeur pour modifier un passage, créer un lien sur des mots ou régler le niveau d’une liste. Les liens existants et les attributs indépendants du choix courant sont conservés.
- Échap referme le panneau et rend le focus à son bouton. Le panneau se replie dans la barre à 390 pixels. Le lecteur conserve les commandes de navigation, tandis que le changement de sélection ou le retrait du droit ferme le panneau.
- Les contrôles reprennent la transaction de texte enrichi. Chaque écriture vérifie la portée, le texte et son format précédents, les capacités et les droits. L’historique suit les confirmations serveur. Une écriture concurrente refusée conserve la version confirmée.
- Sur un post-it vide, le panneau focalise **Modifier le texte**. Pendant la confirmation d’une écriture, les commandes gardent le focus sans pouvoir lancer une autre modification. Un choix de liste qui dépasse les limites du format affiche le refus dans le panneau.

[Référence Mural sur la mise en forme](https://support.mural.co/s/article/Update-text-formatting) · [Liens sur des mots](https://support.mural.co/s/article/Hyperlink-text) · [Recette de formatage](../../tests/browser/canvas-rich-text.spec.mjs) · [Recette des liens](../../tests/browser/board-rich-text-links.spec.mjs)

## Vérification locale

TypeScript et Vite réussissent avec Node.js 24. Les 24 passages ciblés réussissent sur Chromium, Firefox et WebKit. Ils couvrent les confirmations et révisions du formatage à 390 pixels, l’annulation, le refus après une mise en forme concurrente, le retrait du droit, l’édition des liens, les couleurs des passages et la taille automatique des listes.

Les 12 passages du correctif clavier réussissent sur les trois navigateurs. La recette vérifie le post-it vide, les gestes au clavier et au pointeur pendant la confirmation, l’annonce d’un refus de liste et le conflit de format.
