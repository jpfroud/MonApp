# Propriétés d’une zone en contexte

La barre de sélection fournit les réglages usuels des zones. Le volet facultatif de propriétés doit rester lisible lorsque l'utilisateur souhaite préciser une position, une préparation d'atelier ou un export. Les commandes de la barre et de présentation gardent leurs propres points d'entrée. [Apparence des zones dans Mural](https://support.mural.co/s/article/Customize-an-area) · [Plan dans Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline)

- [x] ZP1 · Pour un cadre libre ou une zone en grille unique et natifs, montrer le titre, le type et le verrou pertinent. Les sections repliables Apparence et format du texte, Disposition et position, Animation et présentation, Exporter la zone et Liens et actions donnent accès aux contrôles existants. La couleur et les options de style restent disponibles dans leur groupe. L'ouverture du diagramme conserve son point d'entrée direct et son retour du focus.
- [x] ZP2 · Les sections de présentation et d'export n'existent que lorsque leurs actions sont accessibles. Les lecteurs conservent les exports autorisés et les informations du cadre. Les commandes d'écriture ou de divulgation restent soumises aux contrôles existants. La sélection multiple de cadres conserve le chemin d'export collectif. Les tableaux liés, les permissions et la géométrie ne changent pas.
- [x] ZP3 · Les titres des sections sont accessibles au clavier, et les ouvertures de dialogue rendent le focus à la commande qui les a lancées. Sur un écran étroit, le volet laisse l'espace utile au titre puis aux groupes. Les parcours existants d'export, de notes d'orateur, de préparation de révélation et de diagramme doivent passer après ouverture explicite de la section adaptée.

## Mise en œuvre

Réutiliser les groupes et actions de `ObjectProperties`, en déplaçant les blocs dans les sections `PropertyDisclosure` existantes pour une zone unique. La sélection collective et les autres familles gardent leurs points d'entrée. Les contrôles d'autorisation restent au niveau de leurs fonctions actuelles. Aucun changement de modèle, d'API ou de schéma.

## Vérifications

TypeScript, compilation Vite et 72 parcours navigateur Chromium, Firefox et WebKit réussis (propriétés, export, notes, révélation, diagramme, hiérarchie, réplication). Le scénario media-properties vérifie également la zone à 390 pixels, sur trois moteurs.
