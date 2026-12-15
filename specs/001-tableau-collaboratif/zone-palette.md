# Placer une zone depuis les outils du canevas

Une personne prépare une partie du tableau en choisissant le type de zone et son emplacement en un geste. La référence présente deux types de zone avec création par clic ou glisser depuis une même famille. [Créer une zone dans Mural](https://support.mural.co/s/article/create-a-new-area)

- **ZP1.** Depuis **Zones**, choisir **Zone libre** ou **Zone en grille**. Un clic, un toucher ou **Entrée** crée une zone au centre de la vue. Les flèches parcourent les choix et Échap rend le focus à **Zones**. Les deux commandes restent accessibles sur un écran de 390 pixels. À 839 et 701 pixels sur un canevas borné, les commandes de zoom restent au-dessus du dock. Le bouton de la palette mesure au moins 44 px au toucher.
- **ZP2.** Le glisser indique la position et les dimensions avant de créer une zone, centrée sur le pointeur au dépôt. L’aperçu correspond à la géométrie confirmée au zoom courant. Seul un dépôt valide crée la zone. La sélection et l’annulation suivent le chemin de création existant.
- **ZP3.** Un lâcher hors canevas ou hors limites déclarées, Échap, un changement de caméra ou de contexte, ou le retrait du droit interrompt le placement. Les lecteurs et les visiteurs ne disposent pas de cette création. En atelier, l’accès à une zone et les capacités de grille sont contrôlés par les mêmes conditions que les entrées existantes.
- **ZP4.** **Cadre (F)** conserve le tracé direct. **Ajouter → Zone en grille** conserve la création centrée. Le clic droit du fond conserve la création au point visé. Les fonctions de regroupement et les rattachements suivent leur parcours actuel.

## Mise en œuvre

Le suivi du pointeur reprend `usePlacementDrag`. Le canevas calcule la même géométrie pour l’aperçu et le dépôt, puis la création passe par les actions du cadre ou de la zone en grille. Le bouton **Zones** rejoint les outils permanents du tableau.

[Recette de la palette](../../tests/browser/zone-palette.spec.mjs) · [Menu Ajouter](../../tests/browser/board-dock-add.spec.mjs) · [Création contextuelle](../../tests/browser/canvas-context-menu.spec.mjs)

## Tâches et preuve locale

- [x] ZP1 et ZP2 · Relier la palette permanente, le placement, l’aperçu et le clavier aux opérations existantes.
- [x] ZP3 et ZP4 · Vérifier les permissions, le retour du focus, les limites, le raccourci et les entrées existantes.

Les cinq scénarios de la palette et les trois scénarios de compatibilité du menu Ajouter et du menu du fond réussissent dans Chromium, Firefox et WebKit (24 passages). Le typage et la construction Vite réussissent.

La revue ajoute deux scénarios reproduits en échec avant correction. Les commandes restent accessibles à 839 et 701 pixels sur un canevas borné. La molette annule le placement en cours et applique le zoom, puis une nouvelle action crée la zone. Les deux scénarios passent sur les trois moteurs.
