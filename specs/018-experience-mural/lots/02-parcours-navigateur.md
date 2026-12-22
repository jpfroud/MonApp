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

À couvrir, sans test aujourd’hui : placement du curseur dans un texte peint, pas de verrou et de taille de texte, création d’un connecteur par un membre depuis le panneau, focus à l’ouverture.

## Résultat

**État au 22 décembre 2026 : lot non terminé.** T27 et T01 à T13 restent ouvertes. Chromium seul ; Firefox et WebKit n’ont pas été rejoués. Pas de passe complète par les sous-sessions : la session parente s’en charge.

### Outils

- `scripts/agent/browser-suite.sh nom1 nom2` : fichiers en parallèle (`JOBS`, `PORT_BASE` à 4400, `MONAPP_ACTION_TIMEOUT=5000`), une ligne par échec.
- `scripts/agent/tls-certs.sh` : certificats jetables dans `.local/tls`, avec `openssl`. La suite les prépare seule, donc les parcours visiteurs, TLS et OIDC ne sont plus ignorés.
- Aides dans `tests/browser/support.mjs` : `contextCommand`, `openBoardSearch`, `selectFromSearch`, `showObjectProperties`, `openCommandPalette`, `openFacilitation`, `openActivity`, `armTool`.

### Encore rouges

Entre parenthèses, le nombre d’échecs du dernier passage.

- **Visiteurs, TLS et OIDC**, premier passage ici : `identity-invitation-oidc` (1), `organization-sso-runtime` (3), `organization-visitor-policy` (1), `version-embed-frame` (1), `version-embed` (2), `visitor-connectors` (1), `visitor-contribution` (5), `visitor-links` (1), `visitor-note-comments` (3), `visitor-note-removal` (1), `visitor-sticky-palette` (21), `visitor-tags-history` (5). Les échecs de `visitor-*` viennent surtout de la palette de création, qui ne présente plus « Post-it Menthe » en accès direct. Déjà sans échec : `activity-audience-ranking-tls`, `activity-audience-tls`, `board-group-grants-tls`, `identity-tls`, `oidc-automatic`, `visitor-connector-styles`, `visitor-sticky-tab`.
- **Adaptés en partie** : `shared-presentation` (1), `pictogram-picker` (9), `prototype` (1), `shared-presentation-outline-focus` (2), `replication-exports` (1), `selection-to-outline` (4), `personal-color-palette` (1), `personal-color-palette-real` (1), `sticky-information` (2), `sticky-selection-text-size` (4), `sticky-clear` (4), `sticky-search-color` (1), `text-resize` (6), `sticky-batch` (2), `sticky-reactions` (1), `workshop-tools` (12).
- **Pas encore adaptés** : `bpmn-shapes`, `mind-map-branch-style`, `mind-map-style-selection`, `object-destination`, `org-chart-export`, `organization-classification-automation`, `outline-ink-search`, `outline-navigation`, `paragraph-color`, `presentation-outline`, `property-color`, `protected-outbox-lifecycle`, `shape-dimensions` (2), `shape-quick-style` (2), `shape-rotation` (2), `shape-rotation-pointer` (1), `start-view` (1), `sticky-palette` (9), `sticky-quick-actions` (19), `sticky-selection-fill` (1), `sticky-tags-quick` (1), `sticky-tags-selection` (4), `text-palette` (4), `touch-editor-qualification` (4), `touch-object-context-menu` (5), `version-rich-cells` (1), `zone-palette` (7), `workspace` (non joué : réservé au lot 10 s’il est touché).
- **Laissés au lot 05**, qui réécrit l’animation : `workshop-live-timer`, `workshop-timer-pause`, `workshop-tools`, `workshop-lock-families`.
- **Pistes données par le lot 10** : `identity-invitation-oidc`, l’action « Grille » s’appelle « Tableau » ; `organization-visitor-policy`, la liste `.outline-list` demande d’ouvrir la recherche ; `replication-exports`, « Exporter » est le titre d’un groupe du menu.
- **Cause non établie** : `canvas-shape-proportions:330` (une révision de trop), `canvas-sticky-resize:160`, `frame-appearance:88`, `start-view:104` (centre peint à 0,523 au lieu de 0,5), `shared-presentation-outline-focus:152` (32,3 px pour 32), `replication-exports:102`.

Familles utiles : `#object=` et `reload` n’ouvrent plus `Propriétés`, appeler `showObjectProperties` ; « 2 objets » ne se lit que dans ce volet ; pour une sélection multiple, la palette n’a pas « Propriétés de l’objet » : passer par le menu contextuel, Informations › Propriétés ; commandes de menu par `contextCommand` ; « Ajouter » dans la barre du bas → « Plus d’outils » ou « Icônes » ; un panneau d’outil s’ouvre sans prendre le focus.

### Défauts ouverts de l’application

- `bpmn-shapes` : un symbole de 88 × 88 coupe toujours son texte.
- Message du verrou interrompu : absent depuis la barre, présent depuis le menu.
- Remettre à l’origine une note qui porte à la fois une couleur d’objet et des passages colorés demande deux annulations.
- `private-workshop-group-calls` a échoué une fois sous charge ; cause non cherchée.
- Vocabulaire : « Cadre sans titre », « Dans le cadre », « Limiter la navigation au cadre du groupe ».
- Sans test dédié : lien appliqué après fermeture du panneau, menu de présence fantôme, fermeture du panneau d’outils.

### Corrigé dans l’application

- Annuler et Rétablir « Seuls les animateurs » rendent ou reprennent les verrous remplacés, en une étape, pour un objet ou une sélection. Si un verrou a changé entre-temps, rien n’est écrit et un message l’explique. Le serveur ne sait pas tout changer d’un coup : une coupure au milieu laisse une partie des verrous repris, avec un message.
- Couleur personnelle : un enregistrement tardif ne s’applique plus après « Annuler » ou une nouvelle saisie ; le focus revient au bouton « Modifier ».
- Sessions précédentes : brouillon en conflit impossible à abandonner, focus du formulaire de lien, Tab au niveau de liste maximal, vue qui saute à la première pose, ancien tracé au lâcher d’une extrémité, verrou du menu interrompu sans message, avatars et menu de présence, Suppr sur un avatar, visionneuse de diagramme recouverte, premier centrage, « Annuler le croquis », verrou de groupe périmé, sous-menu au clavier, focus des panneaux, barre d’un lecteur.

### Décisions à faire valider par le propriétaire à sa recette

- **Encres du post-it** : cinq encres directes ; « Plus de couleurs », dans « Format du texte », donne la couleur libre, « Mes couleurs » et l’encre d’origine. Sur un objet déjà coloré, l’origine s’écrit `#29263d`, car le serveur ne sait pas effacer ce champ.
- **`Ctrl+Maj+L`** sur un lot mixte verrouille tout, annulable. « Seuls les animateurs » s’applique sans aperçu, annulable.
- **« Ajouter » une couleur personnelle** l’enregistre et l’applique ; avant, « Mémoriser » n’appliquait rien.
- À 360 et 390 px, le panneau s’ouvre du côté opposé à la note.
- Au toucher, plus de commande pour copier le style d’un passage ni enchaîner le post-it suivant ; le croquis au clavier n’est plus accessible en usage courant.
- Une personne en lecture ne voit plus les outils de création, au lieu de les voir désactivés.

### Contrôles

- Suite produit : 1 913 réussis, 0 échec, 58 ignorés. Types et construction sans erreur.
- Verrous : `facilitator-lock`, `facilitator-lock-batches`, `facilitator-v3-placement`, `facilitator-v3-release` et `workshop-lock-families`, 49 réussis, 0 échec.
- `enterprise-reviewer` a relu les corrections de l’application, pas chaque test adapté. Ses six constats importants sont corrigés ; ces corrections n’ont pas été relues à leur tour. Trois ont un test : réponse perdue, annulation pendant le changement, objet seul après un lot. Sans test : ordre après rétablissement, étape bloquée par un objet disparu, reprise après une coupure, annulation sur un rectangle.
- Reste admis : si un pair retire puis repose un verrou entre-temps, Annuler ne le détecte pas quand l’état final est le même.

