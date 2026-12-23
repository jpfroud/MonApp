# Lot 52 · Modèles : l’emplacement et l’ajout ultérieur

**But.** Le propriétaire, 23 décembre 2026 : « prévoir juste l’emplacement et la possibilité d’en rajouter plus tard davantage ». Le catalogue de Mural n’est donc **pas** à reproduire. Référence : [section 16](../reference-mural.md).

1. **Emplacement** : outil « Modèles » en tête du bloc de création, entrée « Modèles » à l’accueil, « Partir d’un modèle » à la création d’un tableau. Une seule fenêtre pour les trois : recherche active, catégories à gauche, sections et vignettes à droite, favoris. Depuis un tableau, le modèle se pose au centre de la vue et s’annule en une fois ; depuis l’accueil, il crée un tableau.
2. **Publier comme modèle**, menu du tableau : nom, description, catégorie, pour moi ou pour l’espace. Modifier, retirer. C’est la voie normale pour en ajouter, sans développeur.
3. **Modèles livrés** : un dossier du dépôt, un fichier par modèle, contrôlé par un essai automatique ; la marche à suivre tient en quelques lignes de documentation. En livrer trois simples et originaux, pour que la fenêtre ne soit pas vide. Une catégorie sans modèle ne s’affiche pas.
4. **Droits, côté serveur** : on ne publie que ce qu’on a le droit de copier ; un modèle d’espace se voit par ses membres, se retire par son auteur ou un administrateur ; ni visiteur ni invité ne publie. Commentaires, votes, réactions, contenu privé et étapes masquées n’y entrent jamais.

**Dans le code.** Reprendre la bibliothèque ([lot 19](19-bibliotheque.md)) : `server/portable-scene.mjs`, `server/scene-placement.mjs`, `src/content-library/`. Aucun changement du schéma SQLite ; si les modèles d’espace en demandent un, contrat facultatif installé par script, sur le modèle du lot 18.

**Vérifier.** Publier, retrouver, poser, créer, annuler, retirer ; refus serveur, un essai par cas ; retour vers `e45dd7c` ; clavier, 1440 et 390 px, trois moteurs ; relecture de sécurité indépendante.

**Résultat.** Livré le 23 décembre 2026. Une seule fenêtre « Modèles », ouverte par le premier outil de création, par l’accueil, et par « Partir d’un modèle » dans « Nouveau tableau ». Recherche active, rayons et catégories à gauche, vignettes et favoris à droite. Depuis un tableau, le modèle se pose au centre de la vue et s’annule en une fois ; ailleurs, il crée un tableau à l’emplacement choisi. « Publier comme modèle » est dans le menu du tableau, sous « Dupliquer », et dans Actions. Trois modèles originaux : « Bilan d’équipe », « Des idées à l’essai », « Semaine de l’équipe ». En ajouter : [marche à suivre](../../../server/templates/README.md). Code : `server/board-templates.mjs`, `server/template-scene.mjs`, `server/template-catalog.mjs`, `src/templates/`.

**Décisions prises en autonomie.**

| Choix | Écarté | Raison | Revenir |
|---|---|---|---|
| Un modèle est une ligne de `boards` à l’état 4, comme la bibliothèque à l’état 3 | Table facultative installée par script | Aucun changement de schéma ; une version précédente ignore ces lignes et les garde | Déplacer ces lignes dans une table |
| Le serveur relève lui-même le tableau publié | Contenu envoyé par la page, comme la bibliothèque | La page ne peut ni glisser un contenu ni annoncer une autre origine | Accepter une scène dans la demande |
| Publier pour l’espace demande de modifier un tableau de cet espace, ou de posséder un tableau personnel | Le seul droit de copier | Donner à tout un espace dépasse une copie pour soi | `requirePublication` |
| Un tableau classé « copie réservée » ne se publie pas, même pour soi et par son propriétaire | Refus limité à l’espace | Un tableau personnel tiré du modèle échapperait à la règle | `requirePublication` |
| Pas de nom d’auteur sur un modèle ; le journal garde le geste | Auteur affiché | « Ni nom de participant » | Ajouter le nom à `summary` |
| Les limites de la pose : 200 objets et 6 Mo ; 50 modèles par personne, 200 par espace | Limite propre aux modèles | Un modèle publié doit toujours pouvoir se poser | `templateLimits` |
| Outil « Modèles » soumis au réglage de l’outil « Bibliothèque de contenu » | Un réglage d’animation de plus | Même effet : poser un contenu tout fait | Ajouter un outil au réglage |
| Au téléphone et sur un écran très bas, « Modèles » est dans « Plus d’outils » | En tête de la barre du bas | En tête, il chassait « Photo » et « Commentaire » de la barre | `templateTools` dans `src/App.tsx`, `kept` dans `BoardToolbar.tsx` |
| Vue inchangée après la pose, même si le modèle la dépasse | Zoom automatique | « Au centre de la vue », comme la bibliothèque | Appeler l’ajustement de la vue |

**Limites.** Un nom ou une information confidentielle écrits dans un texte ou une image sont repris : la fenêtre le dit. Le plan, les notes, les vidéos et les copies liées ne suivent pas. Le contenu d’un modèle ne se met pas à jour : on publie de nouveau. À accepter par le responsable de la sécurité (TM-077) : un modèle personnel survit au retrait d’accès, et le niveau de classification d’un tableau non réservé ne le suit pas.

**Preuves, le 23 décembre 2026.** Contrôle des types et construction. Suite produit entière : 3 209 essais passés, 67 ignorés, aucun échec. Dans le navigateur, sous Chromium, Firefox et WebKit : parcours des modèles et neuf fichiers voisins, 82 essais sur 82 par moteur. Les écrans ont été regardés à 1440 et 390 px. Retour à `e45dd7c` essayé sur une base jetable : liste des tableaux inchangée, modèle introuvable comme tableau, lignes gardées, modèles et favoris retrouvés ensuite.

**Relecture de sécurité indépendante.** Un point bloquant et trois importants, corrigés avec leurs essais de refus : identifiant de demande qui rendait un modèle impossible à retirer, coût de lecture d’un grand tableau, classification contournée en passant par une copie personnelle, gestes d’administrateur absents du journal. Les corrections n’ont pas eu de seconde relecture.

**Connu, hors de ce lot.** `touch-tools.spec.mjs:41` (« une zone et un tableau neufs tiennent dans l’écran ») échoue aussi sans ce lot : le tableau posé mesure 720 px pour un écran de 390 px. Dans `board-outline-focus.spec.mjs`, un clic dans le vide a été déplacé, car la barre, plus haute d’un outil, couvrait ce point.
