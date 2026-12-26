# Dimensions partagées du canevas

Le propriétaire choisit le mode infini ou borne le tableau en largeur et hauteur dans **Apparence du tableau**. Mural ouvre les tableaux sur un canevas infini par défaut et laisse au propriétaire le choix d’un format fixe ou personnalisé. Sa documentation indique un maximum de 60 000 × 60 000 pixels pour un canevas redimensionnable. [Dimensions dans Mural](https://support.mural.co/s/article/change-canvas-size) · [FAQ du canevas](https://support.mural.co/s/article/faq-mural-and-canvas)

## Acceptation

- Nouveau tableau ou serveur historique, le canevas est infini. Le propriétaire d’un tableau en direct peut enregistrer une largeur et une hauteur entières de 320 à 60 000 unités de canevas. Les autres membres voient le réglage et les limites sans recharger. Les éditeurs et lecteurs ne peuvent pas les changer.
- Le rectangle est centré sur l’origine du tableau. La navigation ordinaire reste dans les limites et la bordure distingue l’espace. **Voir hors limites** permet à chaque membre de retrouver tous les objets sans changer le réglage partagé. L’accès à un objet par le plan reste possible hors limites.
- Passer en mode borné, réduire une dimension ou revenir au mode infini préserve toutes les coordonnées, tous les objets et leur révision. Ce réglage organise la navigation et ne rejette pas les coordonnées de la scène côté serveur. Les mises en page et les styles de cadres ne changent pas.
- Les dimensions persistent après redémarrage. Deux réglages concurrents sont départagés par la version du réglage. Le retour temporaire à un ancien serveur conserve la valeur et permet toujours de changer le fond. Le réglage n’étend ni les formats d’archives ni les projections historiques, partagées ou sans compte.

## Mise en œuvre

Le réglage est stocké séparément du fond et géré par une route sous `/appearance`. Une négociation sur le WebSocket membre annonce la capacité et propage les modifications confirmées. La caméra réutilise la contrainte de cadrage existante en donnant la priorité à celle d’un atelier. La récupération hors limites est locale à la vue courante.
