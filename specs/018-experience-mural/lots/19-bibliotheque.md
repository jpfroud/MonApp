# Lot 19 · Bibliothèque de contenu

**But.** Garder un contenu et le reposer dans n’importe quel tableau, comme dans Mural. Lignes « 19 » du [relevé](../../../docs/project/ecarts-mural.md). En parallèle de tous les lots : aucune table nouvelle, donc inutile d’attendre le lot 14. Le choix que le lot 12 voulait soumettre au propriétaire est fait ici.

**Zone de l’interface.** Barre de gauche et clic droit. **Ce qui se voit le plus** : l’outil n’existe pas, tout contenu se refait dans chaque tableau.

**Référence publique.** [Bibliothèque de contenu](https://support.mural.co/s/article/create-and-reuse-content-with-the-content-library), [enregistrer un tableau](https://support.mural.co/s/article/Save-a-table) : clic droit › Ajouter à › Bibliothèque de contenu, un nom ; panneau avec recherche et vignettes ; un clic ajoute, un glisser pose ; contenu personnel, 98 objets au plus.

1. **Enregistrer** un objet, une zone, un tableau, une carte mentale ou une sélection, liaisons et croquis compris : clic droit › « Ajouter à › Bibliothèque de contenu », nom prérempli par le premier texte, Entrée. Un message propose d’ouvrir la bibliothèque.
2. **Panneau** « Bibliothèque de contenu » entre Dessiner et Importer (`ToolPanel`) : recherche, vignettes du vrai contenu, du plus récent au plus ancien, « ⋮ » pour renommer ou supprimer. États vide, chargement et erreur.
3. **Reposer** : un clic au centre de la vue, un glisser à l’endroit choisi, contenu sélectionné, une seule annulation. Il entre dans la zone où il tombe. Modifier la copie ne change pas la bibliothèque.
4. **Droits** : contenu personnel. Enregistrer demande le droit de copier, reposer celui de modifier. Pas d’outil pour un visiteur. Outils masqués par l’animation respectés.
5. **Limites** annoncées : 200 objets et 6 Mo par contenu (décision 6), 100 contenus et 100 Mo par compte. À 390 px, le panneau s’ouvre depuis « Plus d’outils ».

**Données, sans table nouvelle.** Un contenu est une ligne de `boards` à l’état `archived = 3`, comme un import en attente emploie l’état 2. Vérifié le 22 décembre 2026 sur une base jetable : absent des listes et 404 à l’ouverture, dans la version actuelle et dans `856a63a`, intact après le démarrage des deux. Effacer dans cet ordre : `board_rich_text` et `board_rich_table_cells`, `board_objects`, `boards`.

**Dans le code.** À créer : `server/content-library.mjs`, `src/board-shell/LibraryPanel.tsx` ; chaque requête filtre `owner_id` et `archived = 3`. Écrire par `insertStagedBoard` (`server/store.mjs`, 955), pas par `createBoardRows`. Contenu au format `ClipboardScene` (`src/clipboard.ts`), plus `tableFields` et `tableTextFormats`, qu’il perd aujourd’hui. Aucun verrou d’animateur : `server/facilitator-locks.mjs` (105) empêcherait le serveur de démarrer. Drapeau `contentLibrary` dans `snapshot`. Version longue : `git show c27b175b:specs/018-experience-mural/lots/19-bibliotheque.md`.

**Décisions prises en autonomie.**
- Ligne `boards` à l’état 3. Écarté : une table, qui bloque la mise à jour continue ; le stockage du navigateur, perdu au changement d’appareil.
- Bibliothèque personnelle et vide au départ, comme la page publique la décrit. Écarté : la partager (droits nouveaux) ; la remplir d’illustrations (voir lot 21).
- Ni vidéo, ni contenu privé ou anonyme, ni commentaires, votes ou réactions ; la fenêtre le dit. Écarté : tout copier, ce qui sortirait des données de leur tableau.

**Vérifier.** Post-it, image de 2 Mo, tableau fusionné, grille, carte repliée, schéma de 40 formes : enregistrer, reposer ailleurs, comparer, annuler, recharger. Refus côté serveur, un test par cas : contenu d’un autre compte lu, renommé, supprimé ou ouvert comme un tableau ; visiteur ; limites ; identifiant d’un vrai tableau. Effacer ne laisse aucune ligne. Retour à la version précédente, sauvegarde. Clavier, 1440 et 390 px. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer`.

## Résultat

Développé le 22 décembre 2026. Code : `server/content-library.mjs` et `server/content-library-http.mjs` (bibliothèque), `server/portable-scene.mjs` (contenu admis), `server/scene-placement.mjs` et `server/scene-budget.mjs` (pose), `src/content-library/` ; branchements dans `server/index.mjs`, `server/live.mjs`, `server/store.mjs`, `server/board-tags.mjs` et `src/App.tsx`.

- **Enregistrer** : clic droit › Ajouter à › Bibliothèque de contenu, sur un objet, une zone, un tableau, une carte mentale ou une sélection. Le nom proposé est le premier texte, celui de la zone ou du centre de la carte d’abord. Entrée enregistre. Un message propose d’ouvrir la bibliothèque. Un lecteur peut garder ce qu’il a le droit de copier.
- **Retrouver** : outil de la barre de gauche, entre Dessiner et Importer ; « Plus d’outils » à 390 px. Recherche par nom, vignettes du vrai contenu, du plus récent au plus ancien, ⋮ › Renommer ou Retirer de la bibliothèque.
- **Reposer** : un clic au centre de la vue, un glisser à l’endroit choisi, dans la zone qui s’y trouve. Le contenu arrive en une fois, sélectionné, au-dessus des autres ; une seule annulation le retire, une seule le rend.
- **Ce qui voyage** : zones, grilles, liaisons, croquis, images, cartes et dépendances, cartes mentales, mises en forme, colonnes, formules, cellules fusionnées et colorées, couleurs d’étiquettes et fonds de texte.
- **Pendant une coupure** : le message dit ce que la pose attend, elle repart seule au retour de la liaison, et « Abandonner » libère l’historique. Quitter la page prévient.

**Contrôles réellement passés** : voir la fin de cette fiche.

## Décisions prises en autonomie

22 décembre 2026. À revoir par le propriétaire si l’une d’elles ne convient pas.

1. **Ligne `boards` à l’état 3.** Écarté : une table, qui bloque la mise à jour continue ; le stockage du navigateur, perdu au changement d’appareil. Revenir en arrière : supprimer ces lignes ; l’ancienne version les ignore. Toute requête nouvelle sur `boards` doit filtrer `archived`.
2. **Bibliothèque personnelle, vide au départ**, comme la page publique la décrit. Écarté : la partager (droits nouveaux) ; la remplir d’illustrations (lot 21).
3. **Ni vidéo, ni copie liée, ni commentaire, vote ou réaction, ni personne chargée d’une carte** ; la fenêtre le dit. Écarté : tout copier, ce qui sortirait des données de leur tableau.
4. **Pose par une route dédiée** (`POST /api/boards/:id/scene-placements`), pas par le collage : les messages en direct ne transportent ni les colonnes d’un tableau posé ailleurs, ni plusieurs images. Le lot 31 peut la reprendre pour copier un tableau vers un autre. Elle demande le seul droit de modifier. Revenir en arrière : retirer la route et l’outil ; les contenus posés sont des objets ordinaires.
5. **L’annulation garde tout ce que quelqu’un a ajouté depuis** : objet changé, verrouillé, commenté, relié, voté, confié à une personne, inscrit au plan ou noté pour la présentation. Le message le dit et l’étape quitte l’historique, sinon elle bloquerait les précédentes. Écarté : retirer quand même. Un réglage changé puis annulé ne compte pas comme un changement.
6. **6 Mo par contenu au lieu de 8**, et une pose de plus de 512 Ko refusée si le tableau dépasse alors 6 Mo. Raison mesurée : au-delà de 8 Mio, un tableau se déconnecte dès l’ouverture, en boucle (défaut d’avant ce lot, voir les écarts). Revenir en arrière : `portableSceneLimits` et `librarySceneLimits`.
7. **Un compte envoie ses contenus un par un**, 64 Mo par minute au plus. Écarté : aucune borne, car chaque contenu se vérifie sur le fil principal du serveur.
8. **Une copie survit au retrait d’accès**, comme un tableau dupliqué ou un export. L’enregistrement exige le droit de copier, respecte la classification et s’inscrit au journal de l’organisation, sans nom ni contenu. Rouvrir un contenu venu d’une organisation exige toujours sa preuve d’identité. À valider par une personne responsable : ces copies échappent à la rétention réglée par l’organisation.
9. **Origine déclarée par la page.** Le serveur vérifie le droit de copier du tableau nommé, sans prouver que le contenu en vient. Écarté : relire chaque objet dans le tableau, contournable puisqu’un lecteur peut déjà recopier ce qu’il voit.
10. **Rien ne s’affiche avant la réponse du serveur**, puis tout arrive ensemble. Écarté : un aperçu local à défaire en cas de refus. Un message paraît au bout d’une seconde.
11. **Le panneau se ferme après la pose**, comme les autres panneaux de la barre.
12. **Couleurs d’étiquettes** : elles arrivent avec le contenu, sans changer celles que le tableau emploie déjà, et repartent à l’annulation si plus personne ne les porte.
13. **Au doigt, un geste vertical fait défiler la liste** ; un geste vers le tableau emporte le contenu.
14. **Rétablir reprend les mêmes identifiants**, sauf si le contenu a des cartes liées, qui en reçoivent de nouveaux ; les gestes suivants de l’historique les suivent.
15. **Un contenu retiré par annulation n’entre pas dans les objets récupérables** : la bibliothèque et « Rétablir » le rendent. Écarté : l’y inscrire, ce qui chasserait des objets que d’autres peuvent encore récupérer.
16. **Mode privé** : la bibliothèque n’y est pas proposée, et une pose en attente part à la fin. Écarté : poser un contenu visible de tous pendant la manche.

**Écarts qui restent**

- Mural limite un contenu à 98 objets ; ici 200, mais 6 Mo.
- Pas de contenu partagé entre personnes : Mural n’en décrit pas non plus.
- Une vidéo et une copie liée restent sur leur tableau.
- Un tableau de plus de 8 Mio ne s’ouvre plus en direct, quelle que soit la façon dont il a grossi. La pose ne peut plus l’y conduire ; les collages et imports ordinaires, si. À reprendre hors de ce lot (`durableBufferLimit`, `server/live.mjs`).
