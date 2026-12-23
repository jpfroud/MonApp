# Lot 54 · Une seule façon de présenter

**But.** Présenter seul ou à plusieurs suit le même plan, comme dans Mural. Rangs 1, 5 à 9 de la [comparaison d’usage](../../../docs/project/usage-compare.md).

1. **Un seul ordre** : la présentation commune suit le plan quand il existe, sinon les zones. Un seul bouton « Présenter » ; faire suivre les autres est un choix fait là, pas une seconde commande ailleurs.
2. **Plan** : volet vide avec un bouton d’ajout ; « étape » partout au lieu de « repère ».
3. **Barre de présentation** : précédent, suivant, position, suivre, terminer ; le reste (quiz, passage de main) dans un menu.
4. **Menu Animer** : le ramener à l’essentiel du [relevé](../reference-mural.md), sans rien retirer de l’application.
5. **Confirmations** : « Annuler » et le nom de l’action, jamais « Continuer ».
6. **Menu de son propre avatar** : comparer à la section 17 et combler ce qui manque.

**Déjà fait par le lot 49 (point 10).** Barre comparée à Mural : ordre et contenu déjà bons, inchangés. Le bouton de fin dit « Terminer » pour sa propre présentation, « Arrêter » pour qui conduit une présentation commune et « Quitter » pour qui la suit (`src/Presentation.tsx`). Restent ici : le plan commun, le menu de la barre et le passage de main.

**Attention.** Une présentation en cours pendant la mise à jour, une page ancienne, un visiteur, un passage de main ; l’étape masquée reste masquée pour ceux qui n’y ont pas droit. Aucun changement du schéma SQLite.

**Vérifier.** Trois personnes, trois moteurs, 1440 et 390 px, clavier ; relecture indépendante.

**Résultat.** À remplir par la sous-session.
