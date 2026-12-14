# T008 · Menu du post-it en contribution sans compte

Ce complément du [plan](plan.md) réutilise les capacités du [contrat visiteur](contracts/contribution.md). Il concerne uniquement le post-it autonome publié et les actions déjà proposées à l’invité.

## Critères d’acceptation

- **M1** Au clic droit sur une note éligible ou avec **Maj+F10** sur sa sélection unique, le menu propose **Format du texte**, **Dimensions du post-it** et **Couleur du post-it** selon chaque capacité. Commenter et supprimer conservent leurs propres conditions. L’absence de ces deux droits laisse accessibles les réglages autorisés.
- **M2** Les flèches et l’initiale choisissent une action. Entrée ouvre le réglage de la sélection, avec le focus sur le mode du texte, la largeur ou la nuance active (à défaut, la première). Ouvrir ou fermer ne modifie aucune donnée. Échap quitte le panneau vers son bouton, puis la barre vers le canevas. Une modification explicite suit la commande et la confirmation existantes.
- **M3** Une autre famille d’objets, une note verrouillée ou groupée et une visite en lecture seule n’offrent aucune de ces actions. La perte d’accès pendant l’utilisation retire le menu ou le réglage. Un changement de génération, de portée ou de connexion invalide la cible du menu.
- **M4** Quand la note sélectionnée est entièrement hors champ après un déplacement de la vue, **Maj+F10** recentre la note au même zoom. Ouvrir les dimensions donne le focus à la largeur sans écrire. Pendant une suppression en attente, le menu d’une autre note permet encore le commentaire si celui-ci est autorisé. Il retire le formatage et la suppression jusqu’à la réponse.

## Plan et revue technique GStack `plan-eng-review`

1. **Architecture** · `Canvas` → `VisitorBoard` → `BoardContextMenu` → réglage existant → `useVisitorNotes`. Conserver le ciblage du canevas. Vérifier la sélection et l’incarnation au rendu pour éviter qu’un menu ouvert agisse sur une autre note. Aucun changement de permission, d’API, de stockage ou de dépendance.
2. **Code** · Le menu dépend actuellement des commentaires ou de la suppression. Lui donner accès aux cibles de la barre selon chaque capacité. Partager l’ouverture et le focus avec les commandes de la barre. Garder la révision initialement observée de la suppression.
3. **Tests** · Réutiliser la visite HTTPS synthétique avec un membre et une session anonyme. Vérifier le clavier, les écritures confirmées, l’absence d’action non autorisée et le verrouillage concurrent.
4. **Performance** · Réutiliser les objets en mémoire et les contrôles déjà montés. Éviter les lectures réseau à l’ouverture et les palettes dupliquées.

### Cas limite du focus

Un clic droit sur une autre note crée une nouvelle barre. Le canevas la positionne au prochain rendu. Si l’invité valide aussitôt au clavier, attendre ce rendu et vérifier que la barre et la connexion sont encore les mêmes. En mode de réduction des animations, une transition globale de 0,01 ms prolongeait l’invisibilité des champs de la barre lors du focus. La barre du post-it et ses descendants suivent désormais immédiatement la visibilité du canevas.

## Tâches d’implémentation

- [x] M01 Ajouter les scénarios Playwright à `tests/browser/visitor-note-removal.spec.mjs` et constater l’écart initial.
- [x] M02 Relier le menu aux commandes de la sélection dans `src/VisitorBoard.tsx`, `src/VisitorNoteTextStyle.tsx` et `src/VisitorNoteSize.tsx`. Garantir le focus dans `src/visitor-note-size.css`.
- [x] M03 Vérifier le typage, le build et les parcours HTTPS ciblés, y compris les actions préexistantes.

## Vérification ciblée du 14 décembre 2026

Les deux [écarts initiaux](../../.local/menu-invite/initial.log) sont reproduits sur Chromium. Après correction, le [typage](../../.local/menu-invite/tsc-css.log) et le [build](../../.local/menu-invite/vite-css.log) passent. Les [18 passages HTTPS](../../.local/menu-invite/regression.log) sur Chromium, Firefox et WebKit couvrent le menu, les commentaires et la suppression. Les [six passages complémentaires](../../.local/menu-invite/menu-final.log) vérifient également la réouverture sans perte de la largeur saisie et le regroupement concurrent. La revue indépendante et la CI d’intégration restent à suivre sur le lot complet.
