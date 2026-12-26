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

## Réglages rapides d’une zone sélectionnée

La référence place les choix du fond, du contour, de la taille et de la visibilité du titre directement dans la barre de sélection. [Apparence des zones dans Mural](https://support.mural.co/s/article/Customize-an-area)

- [x] ZA1 · Pour une zone libre ou en grille prise en charge par le serveur, présenter deux palettes directes (fond et contour), avec les teintes usuelles, complémentaires et personnalisées, les couleurs du compte et la transparence. Les palettes s'excluent et affichent la couleur effective, y compris les valeurs alpha héritées. Échap ferme la palette et restitue le focus.
- [x] ZA2 · Les boutons A−, A+ et l’œil règlent directement la taille ou la visibilité du titre. Le contrôle complémentaire **Apparence de la zone** conserve les sélecteurs natifs, la transparence, le trait et l'épaisseur. Les boutons restent utilisables au toucher à 390 px et au clavier.
- [x] ZA3 · Ne proposer ces contrôles que selon la capacité de mise en forme de zone existante et le droit d’édition courant. Capturer l'intention au moment de l'ouverture d'une palette ou du geste sur les boutons. L'écriture réutilise la garde de style de zone, avec refus des champs dont la valeur ou l'incarnation a changé. Les autres champs et le contenu de la zone restent préservés. Aucun changement de stockage ni de contrat réseau.
- [x] ZA4 · Vérifier sur trois moteurs une zone libre avec un second membre lecteur, une zone en grille au toucher, une couleur distante confirmée pendant la saisie et la possibilité de reprendre la commande après refus. Conserver les tests de l'apparence, de l'édition du titre et des exports existants.

Le 21 décembre 2026, 9 scénarios de mise en forme et 60 scénarios de régression de la palette de zones et du plan passent sur Chromium, Firefox et WebKit. Les essais initiaux avaient révélé une perte de focus au moment de la confirmation et une réponse de conflit trop générique. Les contrôles directs restent maintenant focalisables pendant l'attente, sans déclencher une seconde commande. La valeur distante observée déclenche un message explicite avant émission et le serveur conserve son contrôle transactionnel pour les autres cas. Les témoins de sélection et du volet compact ont été adaptés à la géométrie des nouveaux outils. Les deux tests produit passent, dont la validation historique exacte `2031717`; typage et Vite réussissent. La revue indépendante de l’incrément reste à effectuer.
