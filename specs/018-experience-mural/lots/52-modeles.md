# Lot 52 · Modèles : l’emplacement et l’ajout ultérieur

**But.** Le propriétaire, 23 décembre 2026 : « prévoir juste l’emplacement et la possibilité d’en rajouter plus tard davantage ». Le catalogue de Mural n’est donc **pas** à reproduire. Référence : [section 16](../reference-mural.md).

1. **Emplacement** : outil « Modèles » en tête du bloc de création, entrée « Modèles » à l’accueil, « Partir d’un modèle » à la création d’un tableau. Une seule fenêtre pour les trois : recherche active, catégories à gauche, sections et vignettes à droite, favoris. Depuis un tableau, le modèle se pose au centre de la vue et s’annule en une fois ; depuis l’accueil, il crée un tableau.
2. **Publier comme modèle**, menu du tableau : nom, description, catégorie, pour moi ou pour l’espace. Modifier, retirer. C’est la voie normale pour en ajouter, sans développeur.
3. **Modèles livrés** : un dossier du dépôt, un fichier par modèle, contrôlé par un essai automatique ; la marche à suivre tient en quelques lignes de documentation. En livrer trois simples et originaux, pour que la fenêtre ne soit pas vide. Une catégorie sans modèle ne s’affiche pas.
4. **Droits, côté serveur** : on ne publie que ce qu’on a le droit de copier ; un modèle d’espace se voit par ses membres, se retire par son auteur ou un administrateur ; ni visiteur ni invité ne publie. Commentaires, votes, réactions, contenu privé et étapes masquées n’y entrent jamais.

**Dans le code.** Reprendre la bibliothèque ([lot 19](19-bibliotheque.md)) : `server/portable-scene.mjs`, `server/scene-placement.mjs`, `src/content-library/`. Aucun changement du schéma SQLite ; si les modèles d’espace en demandent un, contrat facultatif installé par script, sur le modèle du lot 18.

**Vérifier.** Publier, retrouver, poser, créer, annuler, retirer ; refus serveur, un essai par cas ; retour vers `e45dd7c` ; clavier, 1440 et 390 px, trois moteurs ; relecture de sécurité indépendante.

**Résultat.** À remplir par la sous-session.
