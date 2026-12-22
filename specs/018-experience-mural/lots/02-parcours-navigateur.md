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

À remplir par la sous-session : nombre de fichiers et de scénarios rejoués, réussis, en échec, et défauts corrigés.
