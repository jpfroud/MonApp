# Propriétés de carte et de grille

- [x] PG1 · La sélection d'une carte native montre son titre et les contrôles de suivi avant le style et la géométrie. Le statut, la priorité, les dates, le responsable, la fiche et les cartes synchronisées gardent leur accès et leurs règles d'édition.
- [x] PG2 · La sélection d'une grille native montre ses données et l'action de création de graphique en premier. Les propriétés générales sont repliées et restent accessibles au clavier, y compris les liens et actions. Les copies liées et les sélections multiples conservent leurs contrôles existants.
- [x] PG3 · L'ouverture d'une section ne déclenche aucune écriture. Les lecteurs peuvent consulter la carte et la grille et gardent les mutations désactivées. Les déplacements et éditions d'une carte synchronisée conservent leur destination respective.

Réutiliser les contrôles existants du volet, sans modification des opérations, droits, tables SQLite ni protocoles.

TypeScript et Vite validés. 66/69 passages de régression réussis initialement; les trois scénarios de suppression de grille depuis le volet attendaient l'ancien point d'entrée au lieu d'ouvrir Liens et actions. Après adaptation de ces fixtures, les six scénarios du tableau agrandi sont tous réussis sur les trois moteurs. Les 69 scénarios distincts ont donc été validés.
