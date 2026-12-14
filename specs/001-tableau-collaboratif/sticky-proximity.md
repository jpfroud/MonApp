# Reprendre l’apparence d’un post-it voisin au double-clic

En sélection, je double-clique sur le fond à côté d’une note pour poursuivre une série. Une seule note vide s’ouvre en saisie. Elle reprend la couleur du papier et le format du voisin, comme dans la [transcription de Mural](https://learning.mural.co/lessons/add-create-and-customize-sticky-notes). Le seuil, le départage et la priorité de la taille personnelle sont des choix de Canevif.

## Critères d’acceptation

- **PV1** Le double-clic retient les notes visibles dont le cadre se trouve à 80 unités du pointeur ou moins. Ce rayon correspond à la moitié de la hauteur standard. La distance se mesure sur le tableau avant aimantation, tient compte de la rotation et reste indépendante du zoom. Le plus proche gagne. À égalité, la note au premier plan l’emporte.
- **PV2** La couleur visible du papier prime sur sa couleur initiale. Le rectangle, le carré et le rond reprennent les dimensions d’origine de leur format. La dernière taille confirmée pour mon compte et ce tableau reste prioritaire sur les deux axes. Si les côtés diffèrent, le rond devient une ellipse. Dans une grille qui accepte uniquement les ronds à côtés égaux, le format rectangulaire préserve les dimensions. Le geste ne modifie ni ma préférence ni la palette.
- **PV3** Le texte, sa mise en forme, les dessins, liens, étiquettes, réactions, auteurs, groupes et autres attributs restent sur la source. La nouvelle note a sa propre identité. Hors de portée, sans droit de réplication, en atelier privé ou en visite anonyme, le double-clic garde ses réglages habituels. Les copies synchronisées et les notes invisibles sont exclues.
- **PV4** Une zone en grille et le fond libre restent indépendants. Sur le fond libre, seules les notes sans cadre parent peuvent servir de modèle. Une note de grille ne sert de modèle que dans sa propre grille. Le rangement, le contrôle du verrou, la compatibilité des ronds et la confirmation de la grille s’appliquent toujours. Le double-clic sur un objet, le clavier et la palette gardent leurs gestes actuels.

## Réalisation et vérification

Le geste vérifie localement les droits de réplication au moment de créer. Un parcours des objets déjà ordonnés choisit la note sans tri ni requête. Seules la couleur et la géométrie du nouveau papier alimentent le circuit de création existant. Aucun changement de protocole ou de stockage.

- [x] PV1 et PV2 · [Limites, rotation, départage, formats et priorité des dimensions](../../tests/product/sticky-proximity.test.mjs).
- [x] PV2 et PV3 · [Saisie à 150 % avant l’envoi au serveur, contenu vierge, préférence et retrait du droit de copie](../../tests/browser/canvas-sticky-proximity.spec.mjs), [repli en visite anonyme](../../tests/browser/visitor-sticky-palette.spec.mjs).
- [x] PV4 · [Isolation des grilles](../../tests/browser/canvas-sticky-proximity.spec.mjs), [rangement et verrou](../../tests/browser/auto-grid-create.spec.mjs), [gestes de sélection et raccourcis](../../tests/browser/canvas-sticky-double-click.spec.mjs) et [dimensions confirmées](../../tests/browser/canvas-sticky-resize.spec.mjs).
