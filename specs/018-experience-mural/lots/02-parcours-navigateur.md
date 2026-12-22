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

### Deuxième sous-session, 22 décembre 2026 : lot non terminé

T27 et T01 à T13 restent ouvertes. **Pas de passe complète** : seulement les fichiers cités ici, Chromium seul.

- **Tableaux et import** : 57 fichiers visés, 63 scénarios en échec au départ. Tous les fichiers en échec ont été adaptés, puis rejoués sans échec ; les 57 n’ont pas été rejoués ensemble à la fin.
- **Autres fichiers** : 90 rejoués avant adaptation (`canvas-rich-text`, `personal-color-palette-real` à `zone-palette`, etc.) : 137 réussis, 242 en échec, 4 ignorés. Depuis, sans échec : `canvas-rich-text`, `canvas-rich-text-color`, `canvas-sticky-toolbar-placement`, `canvas-connector-attachments`, `board`, `area-content`, `organization-proof-live`, `version-comparison`, `version-presentation-replay`, `version-preview`, `version-replay-sharing`, `prototype-branch-author`, `prototype-portability`.
- `area-content` n’a plus d’attente fixe.

**Défauts corrigés** : brouillon en conflit impossible à abandonner, et jamais effacé par la poignée ou les étiquettes ; focus du formulaire de lien ; Tab au niveau de liste maximal ; vue qui saute à la première pose ; ancien tracé au lâcher d’une extrémité ; verrou du menu interrompu sans message ; initiales des avatars et focus perdu quand une personne part ; menu de présence fantôme.

**Décisions.**
- Encres du post-it : « Plus de couleurs », dans « Format du texte », rend la couleur libre, « Mes couleurs » et l’encre d’origine. Scénarios sur le post-it, passage et libellé entier. Sur un objet qui porte une couleur, l’origine s’écrit `#29263d`, car le serveur ne sait pas effacer ce champ.
- 360 et 390 px : le panneau s’ouvre du côté opposé à la note ; l’ancienne vérification est rétablie.
- `Ctrl+Maj+L` : tout verrouille, annulable, vérifié par `facilitator-lock` ; parité à jour. **Non fait : « Seuls les animateurs » n’entre pas dans l’historique**, donc Annuler ne rend pas les verrous remplacés. Le nouveau scénario de `facilitator-lock-batches` reste rouge exprès. Il faut une entrée d’historique qui rejoue l’API des verrous d’animation ; partir de `changeSelectionProtection` et `selectionLevel` dans `src/App.tsx`.

**À reprendre, dans l’ordre.**
1. L’annulation ci-dessus.
2. Fichiers encore rouges : `bpmn-shapes`, `canvas-shape-proportions`, `canvas-sticky-resize`, `facilitator-lock-batches`, `frame-appearance`, `mind-map-branch-style`, `mind-map-style-selection`, `object-destination`, `org-chart-export`, `organization-classification-automation`, `outline-ink-search`, `outline-navigation`, `paragraph-color`, `personal-color-palette`, `personal-color-palette-real`, `pictogram-picker`, `presentation-outline`, `presentation-quiz`, `private-workshop`, `property-color`, `protected-outbox-lifecycle`, `prototype`, `prototype-compound-branch`, `replication-exports`, `room-chat`, `selection-to-outline`, `shape-dimensions`, `shape-quick-style`, `shape-rotation`, `shape-rotation-pointer`, `shared-presentation`, `shared-presentation-mode`, `shared-presentation-outline-focus`, `start-view`, `sticky-batch`, `sticky-clear`, `sticky-information`, `sticky-palette`, `sticky-quick-actions`, `sticky-reactions`, `sticky-search-color`, `sticky-search-editor`, `sticky-selection-fill`, `sticky-selection-text-size`, `sticky-tags`, `sticky-tags-quick`, `sticky-tags-selection`, `synced-copy-sso-lease`, `text-palette`, `text-resize`, `touch-editor-qualification`, `touch-object-context-menu`, `version-rich-cells`, `wireframe-components`, `workshop-live-timer`, `workshop-lock-families`, `workshop-timer-pause`, `workshop-tools`, `workspace`, `zone-palette`. `sticky-search-editor` et `sticky-selection-fill` n’ont pas été joués : ils étaient tombés sur les ports 5060 et 5061, que Chromium refuse. Garder `PORT_BASE` à 4400.
3. Familles : bouton « Atelier » → `openFacilitation` ; « Lancer une présentation commune » (37 échecs environ, nouvel emplacement à trouver) ; bouton « Ajouter » ; « Ajuster à la sélection » → `contextCommand` « Zoomer sur la sélection » ; « Rotation du texte » → `contextCommand` ; « Mémoriser dans mes couleurs » → « Couleur personnalisée » puis « Ajouter ». `Propriétés` ne s’ouvre plus seul : ajouter `showObjectProperties` après chaque `goto` ou `reload`.
4. `bpmn-shapes` : le texte d’un symbole de 88 × 88 est toujours coupé. `canvas-shape-proportions`, `canvas-sticky-resize`, `frame-appearance` : cause non établie.
5. Le message d’un verrou interrompu manque depuis la barre (le menu l’a). Remettre à l’origine une note qui porte à la fois une couleur d’objet et des passages colorés demande deux annulations.
6. Visiteurs, TLS et OIDC : **non commencés**. Puis relecture finale et passe complète.

Suite produit après intégration : 1 913 réussis, 0 échec, 58 ignorés ; types sans erreur. Un passage précédent, lancé pendant des compilations et des parcours navigateur, avait échoué dans `private-workshop-group-calls` ; cause non cherchée.

Une relecture par `enterprise-reviewer` a eu lieu sur les corrections ; ses cinq constats importants sont corrigés. Sans test dédié : lien appliqué après fermeture du panneau, menu de présence fantôme.

### Première sous-session

**État à la fin de la première sous-session.** T27 reste ouverte, T01 à T13 aussi.

Passe complète, Chromium seul, après l’intégration du lot 01 et avant le lot 03 : 348 fichiers, **743 scénarios réussis, 307 en échec, 108 non exécutés**. 242 fichiers sans échec, 106 avec. Le premier passage, noms déjà convertis, donnait 321 réussis et 672 en échec. Firefox et WebKit n’ont pas été rejoués. Suite produit : 1 890 réussis, 0 échec, 58 ignorés.

**108 scénarios jamais joués ici** : ceux des visiteurs (`visitor-*`) et des parcours TLS ou OIDC demandent `MONAPP_OIDC_BROWSER_CERTS` et `NODE_EXTRA_CA_CERTS`, créés dans la CI par `tests/support/new-oidc-test-cert.ps1`. Un fichier compté « sans échec » peut donc n’avoir rien prouvé.

### Décisions de la session parente

Le propriétaire a demandé de trancher selon Mural ; il peut revenir dessus à sa recette.

- **Encres du post-it.** Garder les cinq encres en accès direct, et rendre dans le même panneau la couleur libre, les couleurs personnelles et le retour à l’encre d’origine : une capacité existante ne se perd pas. Remettre les scénarios sur le post-it.
- **`Ctrl+Maj+L` sur un lot mixte.** Tout verrouiller, en une étape annulable. Le choix « animateurs » s’applique sans aperçu, annulable aussi. Mettre `docs/project/parite-usage-mural.md` à jour et tester l’annulation des verrous ordinaires remplacés.
- **360 et 390 px.** Le panneau ne doit pas cacher le texte en cours de saisie. Corriger l’application et rétablir l’ancienne vérification.

**Contrôle après les premiers commits de la suite du lot 03 (`521e5fb`).** `table-cells`, `diagram-frame-move`, `diagram-frame-view`, `facilitator-lock`, `connector-drop` et `canvas-rich-text` : 63 réussis, 3 échecs, tous dans `canvas-rich-text`.

### Reprendre

`scripts/agent/browser-suite.sh nom1 nom2` lance des fichiers en parallèle (`JOBS`, `PORT_BASE`, `MONAPP_ACTION_TIMEOUT=8000`) et donne une ligne par échec ; `browser-summary.mjs` relit les journaux. Les aides sont dans `tests/browser/support.mjs` : `contextCommand`, `openBoardSearch`, `selectFromSearch`, `showObjectProperties`, `openCommandPalette`, `openFacilitation`, `openActivity`, `armTool`.

1. **Jamais adaptés, 83 fichiers et 257 échecs** : tous ceux en échec de `personal-color-palette-real` à `zone-palette`, par ordre alphabétique, hors parcours de zones du lot 01.
2. **Commencés, non traités, 12 fichiers et 36 échecs** : `mind-map-branch-style`, `mind-map-style-selection`, `object-destination`, `object-recovery`, `org-chart-csv`, `org-chart-export`, `organization-classification-automation`, `organization-proof-live`, `outline-ink-search`, `outline-navigation`, `paragraph-color`, `personal-color-palette`.
3. **Défauts connus** ci-dessous, leurs parcours restent rouges exprès.
4. **Apparus à la dernière passe, cause à établir** : `canvas-shape-proportions:330` (une révision de trop), `canvas-sticky-resize:160`, `frame-appearance:88`, revus à la relance. `canvas-text-background-exports` et `touch-navigation` ont échoué puis réussi ; dans le second, l’écart de 30 px peut venir de la nouvelle mesure des barres au chargement.
5. Rejouer les visiteurs avec les certificats, puis une passe complète.

Mettre en commun : propriétés d’une sélection multiple (`showSelectionProperties`), centre de l’espace libre, panneau « Format du texte ». Retirer les attentes fixes (`waitForTimeout`) de `area-content.spec.mjs`, venues du lot 01.

### Défauts corrigés dans l’application

- Suppr sur un avatar de présence supprimait l’objet sélectionné.
- Visionneuse de diagramme recouverte par le canevas, commandes hors d’atteinte.
- Premier centrage sans tenir compte de la barre d’outils ni de la barre du bas.
- « Annuler le croquis » sous la barre du haut.
- Verrou de groupe périmé abandonné sans message.
- Sous-menu ouvert au clavier refermé par un survol en attente.
- Focus : « Plus d’outils » allait sur « Fermer », l’historique perdait le focus ; l’infobulle s’ajoutait au nom du titre ; le menu du titre s’ouvrait par-dessus un panneau d’outils.
- Barre d’un lecteur annoncée « Mise en forme de la sélection ».

Seul le sous-menu a un nouveau test. Les autres sont couverts par des parcours existants, sauf la fermeture du panneau d’outils, à vérifier.

### Défauts ouverts

- **Le plus gênant, `canvas-rich-text`** : après une modification concurrente du texte brut, le brouillon enrichi ne peut plus être abandonné et le tableau ne peut plus être quitté. `src/App.tsx` rend `false` au lieu de `'conflict'` à l’enregistrement, donc `Canvas.tsx` ne pose jamais `conflicted`.
- `canvas-rich-text` : « Appliquer » un lien perd le focus (`LinkForm`, `TextControls.tsx`) ; Tab au niveau de liste maximal ferme l’éditeur (`richToolbar.current` absent).
- `bpmn-shapes` : le premier objet posé depuis un panneau sur un tableau vide fait sauter la vue (`placeFromPanel`) ; un symbole de 88 × 88 coupe son texte sans points de suspension.
- `canvas-connector-attachments` : l’ancien tracé revient pendant une image au lâcher d’une extrémité (`onMoveFinished` non appelé).
- `facilitator-lock-batches:268` : au menu, des verrous posés puis levés par un pair pendant l’appui annulent le geste sans message ; rien n’est modifié.
- `board` (2) : avatar à 390 px dont les initiales manquent au nom annoncé ; focus perdu quand la personne quitte le tableau.
- Vocabulaire : « Cadre sans titre », « Dans le cadre », « Limiter la navigation au cadre du groupe ».

### Attentes réécrites à faire valider par le propriétaire

- Un post-it n’a plus que cinq encres : ni couleur personnelle, ni couleur libre, ni retour à l’encre d’origine. Ces scénarios portent maintenant sur un rectangle, ils ne montreraient donc plus la perte.
- `Ctrl+Maj+L` sur un lot mixte verrouille tout au lieu de déverrouiller ; le choix « Seuls les animateurs » s’applique sans aperçu, verrous ordinaires compris. `docs/project/parite-usage-mural.md` décrit encore l’ancien raccourci.
- À 360 et 390 px, « Format du texte » recouvre une partie du texte de la note. L’ancien test l’interdisait, le nouveau ne le vérifie plus.
- Au toucher, plus de commande pour copier le style d’un passage ni pour enchaîner le post-it suivant ; le croquis au clavier n’est plus accessible en usage courant.
- Une personne en lecture ne voit plus les outils de création, au lieu de les voir désactivés.
