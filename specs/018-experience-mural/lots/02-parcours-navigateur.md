# Lot 02 · Remettre les parcours navigateur au vert

**But.** Les 350 fichiers de `tests/browser` visent l’ancienne interface et n’ont pas été rejoués depuis la refonte. Les adapter aux nouveaux emplacements, sans perdre une vérification, et corriger les vrais défauts qu’ils révèlent.

**Méthode.**

1. Adapter d’abord les aides de `tests/browser/support.mjs` : `useLegacyCanvasLayout`, `showObjectProperties` (menu contextuel Informations › Propriétés, ou la palette « Propriétés de l’objet »), `chooseLibraryImport`, `setCanvasWheelMode` (menu du titre, Navigation), `showBoardOptionsGroup` (environ 300 usages), `openBoardHistory`. Ajouter une aide qui ouvre le bon sous-menu pour une commande contextuelle, et `openFacilitation(page, section)`.
2. Lancer un échantillon de 30 à 40 fichiers couvrant chaque famille, corriger, puis élargir par paquets en parallèle sur des ports différents.
3. Chaque échec est classé : emplacement changé (adapter), comportement voulu changé (adapter l’attente en le disant), vrai défaut (corriger l’application avec un test). Une attente n’est jamais retirée pour passer.

Rester dans `tests/` autant que possible : le lot 01 modifie `src/App.tsx` et `src/Canvas.tsx` en même temps. Un défaut de l’application se corrige par un petit commit séparé.

## Anciens et nouveaux noms

**Coquille.** « Ajuster au contenu (0) » → « Tout afficher (0) » · « Masquer/Afficher les commandes » → « Mode concentration » · bouton « Atelier » → menu « Animer » · `#present-board` → « Présenter » dans la barre du haut · panneaux ouverts par la barre d’outils : Sélection (V), Déplacer la vue (H), Post-it (N), Texte (T), Formes et connecteurs, Icônes, Images, Carte mentale, Tableaux et zones, Dessiner (P), Importer, Plus d’outils.

**Menu « Actions de la sélection ».**

| Avant | Maintenant |
|---|---|
| Informations du post-it / de l’objet | Informations › Auteur et modifications / Auteur et dimensions |
| Propriétés, Activité de l’objet | Informations › |
| Commenter la note / l’objet | Ajouter du contenu › Commentaire |
| Ajouter un lien associé | Ajouter du contenu › Lien associé |
| Plans, Grouper, Rotation | Organiser › |
| Ajuster à la sélection | Organiser › Zoomer sur la sélection |
| Format du texte | Modifier le texte |
| Dessiner sur le post-it | Passer au croquis |
| Copier, Couper, Coller ici, Copier / Appliquer le style | Copier › |
| Dupliquer le cadre seul | Copier › Dupliquer la zone sans son contenu |
| Exporter la sélection en image, SVG, CSV | Télécharger › |
| Créer une zone autour… | Ajouter à › Nouvelle zone |
| Raccorder | Organiser › Raccorder une extrémité |
| Ranger, Aligner, Convertir, Changer la forme, Recadrer, Déplacer, Réaction | dans la barre d’objet |

**Menu « Actions du tableau ».** « Ajouter une note » → « Ajouter un post-it » · « Ajouter une zone libre » → « Ajouter une zone » · « Ajuster au contenu » → « Tout afficher » · « Aligner les gestes sur la grille » → « Aligner sur la grille ».

**Barre d’objet** (`getByRole('group', { name: 'Mise en forme de la sélection' })`). Les tests l’ouvrent souvent par `press('Enter')`. Post-it : Déplacer la note, Verrouiller la note, Options de verrouillage, Format du texte, Gras, Lien du texte, Alignement du texte, Bordure du post-it, Couleur du post-it, Étiquettes du post-it, Réactions du post-it, Changer de type, Redimensionner. Texte : Couleur du texte, Arrière-plan du texte. Forme : Couleur de remplissage, Couleur du contour, Épaisseur du contour. Ligne : Trajet, Épaisseur, Style et Couleur du trait, Départ et Arrivée du trait. « Plus de couleurs » et « Appliquer la couleur » n’existent plus pour un membre : la palette de 48 couleurs s’applique au clic.

## Comportements voulus différents

- Le vide d’une zone la sélectionne et la déplace ; `Maj`+glisser y trace une sélection.
- Le bord d’une forme ou d’une zone sélectionnée la redimensionne ; l’image garde ses proportions sans `Maj`.
- Un texte créé mesure une ligne (260 × 36). Tirer un côté écrit `x, y, w, h` sans garde `textResize` ; tirer un coin garde la garde.
- Une liaison créée porte `lineAnchors: 'outline'` et ses côtés dans `points`. Trait des visiteurs : `#33404b`.
- Le canevas a le focus dès l’ouverture. La poignée de rotation n’apparaît qu’au toucher.
- Les objets d’une zone libre gardent leurs commandes, et une zone tient 600 objets (`02d875b`).
- Dans un export SVG, une image n’a plus ni cadre ni découpe.

À réécrire pour le nouveau geste : `canvas-connector-attachments.spec.mjs`. À surveiller : `connector-drop`, `connected-shape-reconnect`, `visitor-connectors`, `visitor-connector-styles`, `visitor-contribution`, `sticky-reactions`, `canvas-shape-proportions`, `text-resize`.

Ces points sont maintenant couverts par `board-shell-guards` et `sticky-quick-actions` : curseur dans un texte peint, paliers de verrou et de taille, connecteur d’un membre depuis le panneau, focus à l’ouverture.

## Résultat

**État au 22 décembre 2026 : lot non terminé.** T27 et T01 à T13 restent ouvertes. Chromium seul ; Firefox et WebKit n’ont pas été rejoués. Pas de passe complète par les sous-sessions : la session parente s’en charge.

### Outils

- `scripts/agent/browser-suite.sh nom1 nom2` : fichiers en parallèle (`JOBS`, `PORT_BASE` à 4400, `MONAPP_ACTION_TIMEOUT=5000`), une ligne par échec.
- `scripts/agent/browser-suite.sh nom:ligne` rejoue un seul scénario : un gros fichier se découpe ainsi en parallèle.
- `scripts/agent/tls-certs.sh` : certificats jetables dans `.local/tls`, avec `openssl`. La suite les prépare seule, donc les parcours visiteurs, TLS et OIDC ne sont plus ignorés.
- Aides dans `tests/browser/support.mjs` : `contextCommand`, `openBoardSearch`, `selectFromSearch`, `showObjectProperties`, `openCommandPalette`, `openFacilitation`, `openActivity`, `armTool`.

### Reste à faire

- Traiter ce que la session parente relève dans sa passe complète Chromium, visiteurs compris.
- Relecture `enterprise-reviewer` : aucune depuis `a33739e` compris. À relire : `a33739e`, `c04d64b`, `2fb7d1d`, `954b065`.
- Relire à l’œil les libellés BPMN peints sous leur symbole, à l’écran et dans les exports PNG et SVG.
- Puis cocher T01 à T13 une par une. Aucune n’est cochée : les fichiers ont été rejoués par paquets, sur des constructions différentes, jamais en une passe.
- Non rejoués depuis leur correction : `mind-map-style-selection` en entier (vert par morceaux), les onze fichiers du paquet « nom ou emplacement changé » sur la dernière construction. Rien n’a été rejoué dans un navigateur après la fusion du lot 07.
- Laissés au lot 05 : `workshop-live-timer`, `workshop-timer-pause`, `workshop-tools`, `workshop-lock-families`.

### Convertis cette session, verts à leur dernier passage

- `sticky-quick-actions`, `sticky-clear`, `sticky-batch`, `sticky-selection-text-size`, `sticky-tags-quick`, `sticky-tags-selection`, `sticky-reactions`, `sticky-selection-fill`, `sticky-search-color`.
- `shape-quick-style`, `shape-dimensions`, `shape-rotation`, `shape-rotation-pointer`, `text-resize`, `mind-map-branch-style`, `outline-navigation`, `outline-ink-search`.
- `object-destination`, `org-chart-export`, `replication-exports`, `protected-outbox-lifecycle`, `facilitator-lock-batches`, `bpmn-shapes`, `workspace`, `canvas-rich-text-color`, `canvas-context-menu`.
- Nouveaux : `board-access-mode` (accès sur téléphone) et `board-shell-guards` (focus à l’ouverture, fermeture des panneaux, connecteur d’un membre, curseur dans le texte peint, lien validé avant fermeture, menu de présence).

Aide ajoutée : `showSelectionProperties`, pour les propriétés d’une sélection multiple.

**Verts à leur dernier passage** : tous les `visitor-*` rouges du passage précédent, `identity-invitation-oidc`, `organization-sso-runtime`, `organization-visitor-policy`, `organization-classification-automation`, `version-embed`, `version-embed-frame`, `version-rich-cells`, `connection-quick-style`, `pictogram-picker`, `personal-color-palette`, `personal-color-palette-real`, `property-color`, `paragraph-color`, `prototype`, `shared-presentation`, `shared-presentation-outline-focus`, `presentation-outline`, `sticky-information`, `selection-to-outline`, `start-view`, `canvas-shape-proportions`, `canvas-sticky-resize`, `frame-appearance`, `sticky-palette`, `text-palette`, `zone-palette`, `touch-object-context-menu`.

### Causes établies

- **Verrou** : plus de fenêtre de confirmation. Le propriétaire choisit le niveau dans « Options de verrouillage » ou Verrouiller ›, appliqué aussitôt. Si l’objet change pendant la lecture, rien n’est écrit et un message le dit.
- Un objet groupé, contenu dans une zone, miroir ou relié prend maintenant le verrou ordinaire seul ; le niveau animateur ne lui est pas proposé.
- **Déplacer** n’est plus dans le menu, seulement dans la barre, qui s’estompe pendant le geste au lieu de disparaître. Un objet que la zone survolée va prendre est teinté en bleu : voulu.
- **Taille** : les paliers sont 8, 16, 24, 36, 48… ; en automatique, le champ affiche « Auto ». `text-resize:277` : cinq révisions, car la hauteur s’ajuste aussi, mais une seule annulation. Un post-it est créé en 160 × 160.
- Le panneau des formes pose une forme toute faite ; seules les touches `R` et `O` dessinent. L’opacité et les épaisseurs libres sont dans Propriétés.
- `private-workshop-group-calls` : le relais refuse tout appel quand son bail de 3 s n’est pas renouvelé, sécurité voulue. Une machine saturée plus longtemps le faisait expirer pendant la préparation. L’échec est reproduit une fois sur 40 exécutions simultanées ; après ralentissement de l’horloge du bail dans deux scénarios, 40 sur 40 passent.
- **Palette des visiteurs** : créer, colorer et modifier marche déjà en un geste, sur ordinateur et téléphone. Les tests visaient l’ancienne palette : 12 couleurs principales, jaune en premier, Menthe dans « Plus de couleurs ». Les vrais défauts trouvés sont corrigés plus bas. Reste pour le lot 11 : la recoloration propose d’autres teintes que la création, et un texte visiteur de plus de deux lignes reste coupé.
- `start-view:104`, `frame-appearance:88`, `shared-presentation-outline-focus:152` : la vue cadre dans la surface laissée libre par les barres (`freeAreaCenter` la mesure).
- `canvas-shape-proportions:330` : une note qui dépasse de la zone redimensionnée en sort, d’où une révision de plus, annulée d’un geste.
- `canvas-sticky-resize:160` : un post-it posé près d’un autre en reprend la forme.
- Un clic sur l’outil Post-it ou Texte ouvre le panneau sans armer le pointeur ; `n` et `t` l’arment.

Familles utiles : `#object=` et `reload` n’ouvrent plus `Propriétés`, appeler `showObjectProperties` ; « 2 objets » ne se lit que dans ce volet ; pour une sélection multiple, la palette n’a pas « Propriétés de l’objet » : passer par le menu contextuel, Informations › Propriétés ; commandes de menu par `contextCommand` ; « Ajouter » dans la barre du bas → « Plus d’outils » ou « Icônes » ; un panneau d’outil s’ouvre sans prendre le focus.

### Défauts ouverts de l’application

- Dans Propriétés sur téléphone, la case « Verrouiller l’objet » est démesurée (44 px) ; aspect seul.
- Remettre à l’origine une note colorée en entier et par passages écrit l’encre `#29263d` sur le texte : la couleur de l’objet, masquée, reparaîtrait si tout le texte était effacé puis ressaisi. Non vérifié.

### Corrigé dans l’application

Dernière session, avec un test sauf mention :

- Le libellé d’un événement ou d’une passerelle BPMN s’écrit en entier sous le symbole, exports compris.
- Message du verrou interrompu, aussi depuis la barre.
- Police d’une sélection : annulable même quand la hauteur des textes a changé. Première taille d’un texte : elle attend l’écriture en cours.
- Encre d’origine d’une note colorée en entier et par passages : une seule annulation.
- « Lecture seule » et « Commentaire » visibles près du titre sur téléphone, sans débordement de 320 à 768 px.
- Un message n’empêche plus de toucher la commande qu’il recouvre, comme la fermeture d’un volet (sans test dédié).
- Verrou au doigt : options à 44 px sans recouvrement, menu contenu dans 390 px.
- Étiquettes : le clavier reste dans le panneau quand une ligne disparaît ; « Créer » est annoncé indisponible quand la limite est atteinte.
- Focus rendu au bouton du plan quand la fenêtre change de largeur.

Session précédente, avec un test sauf mention :

- Visiteurs : forme refusée par le serveur, seconde ligne de texte coupée, panneaux plus larges que le téléphone, erreur recouverte par le panneau.
- Verrous : après une annulation coupée puis reprise, « Rétablir » ne rendait pas la protection. Tests ajoutés aussi pour l’ordre après deux rétablissements, l’objet supprimé entre-temps et le rectangle, seul ou avec une note.
- Panneau Texte : il revenait après la saisie ; titre décentré, aperçu deux fois trop petit.
- Couleurs : bouton du pictogramme en double après une recoloration, appui long qui écrasait le choix d’un autre membre, pastilles de 34 px au doigt portées à 40.
- Toucher : boutons de la barre d’objet et de « Plus d’outils » à 44 px, couleurs supplémentaires du post-it agrandies.
- Le menu contextuel ne couvre plus son bouton sur un écran bas ; la molette annule un dépôt en cours ; l’outil Formes s’allume pendant l’appui sur `C`.

Avant :

- Annuler et Rétablir « Seuls les animateurs » rendent ou reprennent les verrous remplacés, en une étape, pour un objet ou une sélection. Si un verrou a changé entre-temps, rien n’est écrit et un message l’explique. Le serveur ne sait pas tout changer d’un coup : une coupure au milieu laisse une partie des verrous repris, avec un message.
- Couleur personnelle : un enregistrement tardif ne s’applique plus après « Annuler » ou une nouvelle saisie ; le focus revient au bouton « Modifier ».
- Sessions précédentes : brouillon en conflit impossible à abandonner, focus du formulaire de lien, Tab au niveau de liste maximal, vue qui saute à la première pose, ancien tracé au lâcher d’une extrémité, verrou du menu interrompu sans message, avatars et menu de présence, Suppr sur un avatar, visionneuse de diagramme recouverte, premier centrage, « Annuler le croquis », verrou de groupe périmé, sous-menu au clavier, focus des panneaux, barre d’un lecteur.

### Décisions à faire valider par le propriétaire à sa recette

- **Téléphone** : un doigt déplace la vue, sans sélection multiple au doigt.
- La barre colore tout un texte, passages colorés compris ; Propriétés garde les passages.
- **Encres du post-it** : cinq encres directes ; « Plus de couleurs », dans « Format du texte », donne la couleur libre, « Mes couleurs » et l’encre d’origine. Sur un objet déjà coloré, l’origine s’écrit `#29263d`, car le serveur ne sait pas effacer ce champ.
- **`Ctrl+Maj+L`** sur un lot mixte verrouille tout, annulable. « Seuls les animateurs » s’applique sans aperçu, annulable.
- **« Ajouter » une couleur personnelle** l’enregistre et l’applique ; avant, « Mémoriser » n’appliquait rien.
- À 360 et 390 px, le panneau s’ouvre du côté opposé à la note.
- Au toucher, plus de commande pour copier le style d’un passage ni enchaîner le post-it suivant ; le croquis au clavier n’est plus accessible en usage courant.
- Une personne en lecture ne voit plus les outils de création, au lieu de les voir désactivés.

### Contrôles

- Types et construction sans erreur sur `586ce20` (lot 07 fusionné). Suite produit : dernier résultat complet avant cette session, 1 920 réussis, 0 échec, 58 ignorés ; à rejouer.
- Dernier passage navigateur, avant cette fusion : 93 scénarios réussis, 0 échec, sur `sticky-quick-actions`, `sticky-clear`, `sticky-batch`, `sticky-selection-text-size`, les quatre fichiers `shape-*`, `facilitator-lock-batches`, `connector-drop`, `canvas-selection-formatting` et les deux nouveaux.
- Verrous : `facilitator-lock`, `facilitator-lock-batches`, `facilitator-v3-placement`, `facilitator-v3-release` : 0 échec, rectangle compris.
- `enterprise-reviewer` a relu les corrections de l’application de cette session et cherché les vérifications perdues dans le dernier paquet de tests, pas dans tous. Aucun bloquant ; ses constats sont corrigés. Ces corrections-là, et tout ce qui suit `a33739e`, n’ont pas été relus.
- Reste admis : si un pair retire puis repose un verrou entre-temps, Annuler ne le détecte pas quand l’état final est le même.

