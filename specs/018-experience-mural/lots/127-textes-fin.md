# Lot 127 · T156 — Fin du chantier des textes

**But.** Version 1.0.6 : ce que les lots 116 et 123 laissaient, puis l’arabe et l’hébreu. Numéros A et D : enquêtes du 27 décembre 2026 sur `7ae1d12c`, repris un à un sur la tête.

## Corrigé

| Défaut | Maintenant |
|---|---|
| Brouillon mis en forme refusé, fermé par Échap ou son bouton (reste du lot 123) | Rendu par « Texte non ajouté » |
| Texte mis en gras sans liaison (D49) | Le champ se ferme, le texte reste à l’écran et sur l’appareil, et part seul au retour. Refusé, il est rendu |
| Légende, description, nom d’étiquette, lien, nom d’une branche (D52) | Rendus quand l’objet a disparu, est verrouillé ou a changé |
| Objet supprimé par quelqu’un (D24) | Le message le dit |
| Tab et Entrée dans une carte mentale, sans liaison (D44) | La branche suivante s’ouvre |
| Table des cartes, chronologie (A85, A86) | La fenêtre demande avant de jeter une saisie ; un collage coupé se dit |
| Texte plus long que son objet (A30) | Il défile pour montrer la ligne où l’on écrit |
| Texte refermé vide (A53) | Il part, sans étape d’historique ; un ancien ne bloque plus l’export PowerPoint |
| Gras, italique ou couleur sur plusieurs textes (A70) | Les mots déjà mis en forme suivent ; la barre dit « mixte » |
| « Appliquer le style » (A72) | Police, souligné et barré suivent, en une annulation |
| Bouton du lien sur les étiquettes (A58), texte indenté dans une cellule (A13), « 3.14 » en lien (A23), double-clic sur « Tout remplacer » (A44) | Corrigés |
| Coller sans liaison (D8) | Le message dit d’attendre la liaison |
| Lignes collées en mode privé (A64) | Un post-it privé par ligne, 100 au plus, et le message le dit |
| PowerPoint modifiable (A54) | Étiquettes et liens d’objet suivent |
| Entrée qui valide un mot japonais, sous Safari (A42) | Elle ne ferme plus le champ, partout |
| Arabe et hébreu (A3, A4, A14) | Voir ci-dessous |

Essais : `writing-losses`, `writing-details`, `right-to-left` (navigateur et produit), et des ajouts à `mind-map-style-selection`, `board-pptx-editable-scene`, `cell-clipboard`.

**Non reproduits sur la tête** : D47 (les deux objets gardent la bonne place, essai ajouté) ; A71 (corrigé par le lot 120, G4).
**A81** : confié au lot 134 par le pilotage.

## Arabe et hébreu

- `src/bidi.ts` : ordre d’affichage selon la norme Unicode (annexe 9), sans ses caractères de contrôle explicites, ignorés aussi à la peinture.
- `richCanvasLayout` coupe chaque ligne là où le sens change. Curseur, sélection, clic, liens, surlignage, puces et exports lisent les mêmes morceaux.
- Un mot arabe dont une partie est en gras garde ses lettres liées.
- Sans alignement choisi, une ligne lue de droite à gauche commence à droite, sauf dans un post-it, toujours centré. Un alignement choisi reste.
- Couvert : textes, formes, post-it, cartes, titres de zone, cellules simples ou avec liens, libellés, légendes, étiquettes, listes ; PNG, PDF, SVG, PowerPoint modifiable, Visio ; champs de saisie et commentaires.
- Un texte sans lettre arabe ou hébraïque garde l’ancien chemin.
