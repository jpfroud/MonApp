# Lot 19 · Bibliothèque de contenu

**But.** Garder un contenu et le reposer dans n’importe quel tableau, comme dans Mural. Premier des nouveaux lots issus du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Peut avancer en parallèle de tous les autres.

**Référence publique.** [Bibliothèque de contenu](https://support.mural.co/s/article/create-and-reuse-content-with-the-content-library), [Enregistrer un tableau](https://support.mural.co/s/article/Save-a-table). Clic droit › Ajouter à › Bibliothèque de contenu, un nom, enregistrer. L’icône de la barre de gauche ouvre un panneau : recherche, vignettes, « ⋮ » pour renommer ou retirer. Un clic ajoute le contenu, un glisser le pose où l’on veut. Contenu personnel, 98 objets au plus, une cellule comptant pour un. Aucun partage : l’aide conseille alors un modèle.

**État vu**, 1440 px. La barre de gauche n’a pas cet outil : entre Dessiner et Importer, rien. Le clic droit propose « Ajouter à » sur un post-it, un texte, une zone ou une sélection, avec seulement « Nouvelle zone » et « Plan de présentation » ; une forme, une image, un tableau, un dessin ou une liaison n’ont pas cette entrée. Pour réutiliser un contenu, il faut rouvrir l’ancien tableau et le copier.

## À livrer

1. **Enregistrer.** Clic droit sur tout objet, liaison et dessin compris, une zone, un tableau, une carte mentale ou une sélection › « Ajouter à › Bibliothèque de contenu ». Petite fenêtre avec le nom, prérempli par le premier texte de la sélection, 80 caractères. Entrée enregistre. Un message confirme et propose d’ouvrir la bibliothèque.
2. **Panneau.** Outil « Bibliothèque de contenu » entre Dessiner et Importer, même gabarit que les autres panneaux (`ToolPanel`). Recherche par nom, vignettes du vrai contenu sur deux colonnes, nom, « ⋮ » : renommer, supprimer avec confirmation. Du plus récent au plus ancien. État vide qui explique le geste, chargement, erreur avec « Réessayer ».
3. **Reposer.** Un clic ajoute au centre de la vue, un glisser à l’endroit choisi, contenu sélectionné ensuite, une seule annulation. Le contenu entre dans la zone où il tombe, comme un collage. Les objets reposés sont indépendants : modifier l’un ne change ni l’original ni la bibliothèque.
4. **Droits.** La bibliothèque est personnelle. Un éditeur ou un commentateur peut enregistrer ce qu’il peut copier ; un lecteur sans droit de copie ne le peut pas. Un visiteur n’a pas l’outil, comme chez Mural. Reposer demande le droit de modifier et respecte les outils masqués par l’animation.
5. **Limites**, avec un message clair : 200 objets et 8 Mo par contenu (celles du presse-papiers), 100 contenus et 100 Mo par compte.
6. À 390 px, le panneau s’ouvre comme les autres depuis « Plus d’outils » et un toucher ajoute.

## Où ranger les données

Aucune table nouvelle. Un contenu est une ligne de `boards` à l’état `archived = 3`, avec ses objets dans `board_objects`, comme un import en attente utilise déjà l’état 2. Le nom est `name`, le propriétaire `owner_id`.

**Vérifié le 22 décembre 2026** sur une base jetable : une ligne à l’état 3 n’apparaît ni dans la liste, ni dans les archives, ni à l’ouverture (404), dans la version actuelle comme dans `856a63a` ; la ligne reste intacte après le démarrage des deux versions. Toutes les lectures de tableaux filtrent `archived = 0` ou `= 1`. Un retour arrière garde donc les contenus, invisibles.

- Nouveau module `server/content-library.mjs` : lister, lire, enregistrer, renommer, supprimer. Chaque requête filtre `owner_id` et `archived = 3`. Aucune autre route ne doit accepter ces identifiants. La liste rend nom, date et taille ; chaque vignette se charge quand elle devient visible : cent contenus de 8 Mo rendus d’un coup bloqueraient le panneau.
- **Écrire** : partir de `insertStagedBoard` (`server/store.mjs`, 955), qui n’inscrit que la ligne. `createBoardRows` (3 059) ne convient pas : il ajoute toujours un membre et indexe le nom. Une zone en grille demande `gridAreas.withPermits`.
- **Effacer**, dans une seule transaction et dans cet ordre : `board_rich_text` et `board_rich_table_cells`, puis `board_objects`, puis `boards`. Tout autre ordre est refusé par la base ; un texte ou une cellule mis en forme aussi (`board_rich_cell_permit_required`, vu sur une copie jetable).
- Côté navigateur, le contenu est un `ClipboardScene` (`src/clipboard.ts`) : objets, texte enrichi, zones en grille. Il perd le type des colonnes d’un tableau, « Décimal » redevient « Texte » : enregistrer aussi `tableFields` et `tableTextFormats`, et les rendre au moment de poser, dans la même annulation. Le lot 31 en a besoin aussi. Le poser reprend `copyClipboardScene` et le chemin de `pasteBoardContent` (`src/App.tsx`). Les vignettes réutilisent le dessin de `src/home/board-previews.ts`, à partir de la scène et non d’un tableau.
- Ne jamais écrire de verrou d’animateur : `server/facilitator-locks.mjs` (105) empêche le serveur de démarrer si un tableau d’un autre état en porte un.
- Drapeau `contentLibrary` dans le message `snapshot`. Sans lui, l’outil et l’entrée de menu sont absents.
- Fichiers touchés : `src/board-shell/LibraryPanel.tsx` (nouveau), `BoardToolbar`, `contextActions` et `moreToolGroups` dans `src/App.tsx`, `server/content-library.mjs` (nouveau), `server/index.mjs`, `server/live.mjs`.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Ligne `boards` à l’état 3 | Table nouvelle ; stockage du navigateur ; un tableau personnel visible qui servirait de bibliothèque | Une table bloque la mise à jour continue et demande une fenêtre de maintenance. Le navigateur perd tout au changement d’appareil. Un tableau visible encombrerait l’accueil et pourrait être vidé par erreur. |
| Bibliothèque personnelle seulement | Bibliothèque de l’espace de travail | La page publique de Mural décrit « votre » contenu. Le partage demande des droits nouveaux : à proposer ensuite, pas à deviner. |
| Aucune ressource toute faite dans la bibliothèque | Livrer des illustrations ou des schémas tout prêts | Celle de Mural est vide au départ et les modèles sont hors sujet. Les ressources tierces et leurs licences sont dans le lot 20 (icônes, émojis). |
| 200 objets au lieu de 98 | La limite de Mural | Celle du presse-papiers de Canevif. Écart en faveur de l’utilisateur. |
| Une vidéo posée n’est pas gardée ; la fenêtre le dit | Copier le fichier | Elle appartient à son tableau et à ses droits. |
| Un contenu privé, anonyme ou en cours de manche privée ne s’enregistre pas | L’accepter comme un collage | Le nom de l’auteur et le texte caché ne doivent pas sortir du tableau. |
| Les étiquettes et le croquis suivent ; les commentaires, les réactions, les votes et le verrou restent | Tout copier | C’est ce que fait déjà la copie entre deux tableaux. |

## Vérifier

- Un post-it, une image de 2 Mo, un tableau avec cellules fusionnées, une zone en grille, une carte mentale repliée, un schéma relié de 40 formes : enregistrer, ouvrir un autre tableau, poser par clic puis par glisser, comparer à l’original, annuler, recharger.
- Deux onglets : un contenu ajouté dans l’un apparaît dans l’autre à la réouverture du panneau. Panne réseau pendant l’enregistrement : pas de doublon à la reprise.
- Refus côté serveur, un test par cas : contenu d’un autre compte lu, renommé, supprimé ou ouvert comme un tableau ; visiteur ; compte suspendu ; au-delà des limites ; identifiant d’un vrai tableau envoyé à la bibliothèque et inversement. Contrôler l’isolement avec `hasPublication` (`server/board-batch-import-staging.mjs`) : ni membre, ni organisation, ni recherche.
- Effacer un contenu avec texte enrichi, cellules mises en forme, grille et image : aucune ligne ne reste.
- Bascule : écrire un contenu, revenir à la version précédente, puis à celle-ci. Sauvegarde et restauration. Le nombre de tableaux affiché par l’administration ne compte pas les contenus.
- Clavier complet, noms accessibles, 1440 et 390 px, écrans regardés. Relecture par `enterprise-reviewer`, puis par `enterprise-security-reviewer` pour l’isolement entre comptes.

**Résultat.** À remplir par la sous-session.
