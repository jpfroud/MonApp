# Lot 11 · Visiteur sans compte

**But.** [Référence, section 13](../reference-mural.md#13-visiteur-et-mobile). Tâche T21. Après les lots 01 et 03.

- `src/VisitorBoard.tsx` reprend la coquille et la barre d’objet des membres, avec les seules commandes que le serveur autorise à un invité. Aujourd’hui il garde l’ancien en-tête, l’ancienne palette (`VisitorColorPalette`, `VisitorShapeActions`, `VisitorNoteTextStyle`) et partage la classe `.selection-formatting`.
- Entrée : nom et avatar, sans compte.
- Focus du canevas dès l’ouverture, hauteur des zones de texte enregistrée pendant la saisie.
- Un objet créé par un invité entre dans la zone qui le contient : le navigateur propose `frameParentId`, le serveur vérifie. Le serveur ne sait aujourd’hui que le faire sortir (`followVisitorArea`).
- Chaque droit est vérifié côté serveur, avec un test négatif par commande ajoutée.

**Résultat.** Livré le 22 décembre 2026. Code : `src/VisitorBoard.tsx`, `src/visitor/`, `server/visitor-board-edits.mjs`, `server/visitor-edit-fields.mjs` et la lecture en direct dans `server/visitor-live.mjs`. Le détail des fichiers est dans la [carte du code](../carte-du-code.md).

- **Entrer** : nom facultatif et avatar d’animal, puis « Entrer en visiteur ». Le clavier agit sur le tableau dès l’ouverture. Changer de nom et « Fermer la visite » sont dans le menu de l’avatar.
- **Travailler** : même coquille que les membres, à 1440 et 390 px. Barre d’outils, barre d’objet, menus du clic droit et de `Maj`+`F10`, zoom, carte, mode concentration, raccourcis.
- **Créer et modifier** : post-it, textes, formes, connecteurs, lignes, dessins, icônes, images, tableaux, zones, cartes mentales. Déplacer, redimensionner, copier, coller, dupliquer, ordonner, supprimer, annuler, rétablir. Un geste sur plusieurs objets s’enregistre et s’annule en une fois.
- **Écrire** : polices, styles et listes des membres. La hauteur d’un texte s’enregistre pendant la frappe.
- **Zones** : un objet créé ou déposé dans une zone y entre. La page propose la zone, le serveur vérifie qu’elle contient l’objet et qu’elle est ouverte.
- **À plusieurs** : les changements arrivent en direct, en lecture seule aussi. Un texte n’est jamais écrasé en silence ; un brouillon refusé reste à l’écran, prêt à être copié.
- **Droits** : une seule commande générale sur le serveur, avec une liste fermée de types et de champs. Chaque refus a son test : lecture seule, lien retiré ou remplacé, objet verrouillé, texte lié, zone verrouillée, champ réservé, image externe, dépassement des limites, geste d’un autre visiteur, mode privé.

@@CONTROLES@@

## Décisions prises en autonomie

| Choix | Autres options | Raison | Revenir en arrière |
|---|---|---|---|
| Une commande générale `edit`, avec une liste fermée de champs par type | Une capacité négociée par geste, comme avant | Même moteur que les membres, une seule porte à contrôler | Retirer `edits` de la lecture : la page passe en lecture seule. L’ancien protocole reste servi aux pages déjà ouvertes |
| Aucun changement de schéma : les gestes vont dans l’historique visiteur existant, avec une marque | Une table neuve | Le schéma est gelé et deux versions se succèdent sur les mêmes données | Sans objet |
| 200 objets par geste, 500 gestes gardés, images intégrées seulement, 60 par minute et par adresse, 12 Mio par tableau | Mêmes limites que les membres | Un visiteur n’a pas de compte à qui rattacher un abus | Constantes en tête de `visitor-board-edits.mjs` et `index.mjs` |
| L’option V13 garde seule les étiquettes, la bordure et le format d’un post-it déjà posé | Tout ouvrir | L’option doit rester désactivée ; le format reste libre à la création | Sans objet |
| Quand une autre personne écrit au même moment, la page relit et réapplique le geste. La dernière couleur ou position l’emporte, les étiquettes s’additionnent, une suppression l’emporte | Refuser le geste | C’est ce que vivent les membres | `use-visitor-edits.ts` |
| Un texte n’est jamais écrasé : le brouillon refusé reste à copier, même après la fermeture du lien | Dernier texte gagnant | Perdre une phrase coûte plus qu’un message | `VisitorMessages` |
| Un texte qui contient un lien reste fermé à la réécriture ; son style peut changer | Montrer l’adresse, ou tout fermer | L’adresse est réservée aux membres | Champ `linkedTexts` de la lecture |
| Le direct en lecture seule, avec au plus 384 liaisons sur 512 | Relire toutes les dix secondes | C’est le droit par défaut d’un lien et Mural montre les changements aussitôt. Des places restent aux contributeurs | Retirer `live` de la lecture : l’ancienne relecture reprend |
| Nom et avatar gardés dans l’onglet, jamais envoyés | Les enregistrer | Aucune donnée personnelle de plus | `identity.tsx` |
| Écriture ouverte pendant les groupes de travail, fermée pendant une manche privée | Fermer dans les deux cas | La manche privée protège des textes non révélés | `privateRound` dans `visitor-links.mjs` |
| Un post-it posé sur une grille automatique ouverte reste au-dessus, sans y entrer | L’insérer dans la grille | La grille réordonne les post-it des autres | `freeNotesOverGrids` dans `Canvas.tsx` |
| « Relier à un autre objet » au menu, pour le clavier | Le retirer, les membres ne l’ont pas | L’ancien chemin clavier existait déjà | `VisitorLinkDialog` |
| Le presse-papiers d’un visiteur reste dans la page | Écrire les objets dans celui du système | Le contenu d’un tableau ne sort pas sans action voulue | `use-visitor-gestures.ts` |
| Les réglages de grille, de points de liaison et de pinceau, et la dernière taille de post-it, durent le temps de la visite | Les garder dans le navigateur | Poste partagé | `VisitorWorkspace` |
| Les six anciens fichiers de parcours sont remplacés | Les adapter | Ils pilotaient l’ancien écran | Historique Git |

Même comportement que les membres, vérifié côte à côte : un objet verrouillé apparaît fermé, un connecteur se détache quand son objet disparaît, un nœud supprimé laisse ses branches, un message sans suite s’efface seul, une liaison dont le départ a disparu est abandonnée.

## Anciens parcours et leur suite

| Ancien fichier | Garanties reprises dans |
|---|---|
| `visitor-contribution` | `visitor-live`, `visitor-editing`, `visitor-text`, `visitor-tools`, `visitor-together` |
| `visitor-sticky-palette` | `visitor-tools`, `visitor-together`, `visitor-phone`, `visitor-text` |
| `visitor-tags-history` | `visitor-appearance`, `visitor-live`, suite serveur `visitor-history-v13-transition` |
| `visitor-note-removal` | `visitor-editing`, `visitor-together`, `visitor-live` |
| `visitor-connectors` | `visitor-tools`, `visitor-live`, `visitor-together` |
| `visitor-connector-styles` | `visitor-tools`, `visitor-live`, `visitor-together` |

Les règles d’en-têtes négociés et les pages antérieures restent couvertes par les suites serveur `visitor-live`, `visitor-links`, `visitor-live-projection`, `visitor-projection-store` et `visitor-history-v13-transition`.

## Hors de la zone du lot

- `src/Canvas.tsx` : textes en lecture seule, brouillon rendu quand l’objet se verrouille, focus rendu à la cellule, style d’un passage dans un texte fermé, liaison abandonnée quand son départ a disparu.
- `src/model.ts`, `src/AccountColorPalette.tsx`, `src/object-bar/ColorPanel.tsx`, `src/board-shell/PresenceBar.tsx`, `src/SelectionColorSwatches.tsx` : options neutres pour les membres.
- `server/live.mjs`, `server/store.mjs`, `server/index.mjs`, `server/validation.mjs` : le branchement de la commande et sa diffusion.

@@RESTE@@
