# Lot 11 · Visiteur sans compte

**But.** [Référence, section 13](../reference-mural.md#13-visiteur-et-mobile). Tâche T21. Après les lots 01 et 03.

- `src/VisitorBoard.tsx` reprend la coquille et la barre d’objet des membres, avec les seules commandes que le serveur autorise à un invité. Aujourd’hui il garde l’ancien en-tête, l’ancienne palette (`VisitorColorPalette`, `VisitorShapeActions`, `VisitorNoteTextStyle`) et partage la classe `.selection-formatting`.
- Entrée : nom et avatar, sans compte.
- Focus du canevas dès l’ouverture, hauteur des zones de texte enregistrée pendant la saisie.
- Un objet créé par un invité entre dans la zone qui le contient : le navigateur propose `frameParentId`, le serveur vérifie. Le serveur ne sait aujourd’hui que le faire sortir (`followVisitorArea`).
- Chaque droit est vérifié côté serveur, avec un test négatif par commande ajoutée.

**Résultat.** À remplir par la sous-session.
