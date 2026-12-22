# Lot 19 · Bibliothèque de contenu

**But.** Garder un contenu et le reposer dans n’importe quel tableau, comme dans Mural. Lignes « 19 » du [relevé](../../../docs/project/ecarts-mural.md). En parallèle de tous les lots : aucune table nouvelle, donc inutile d’attendre le lot 14. Le choix que le lot 12 voulait soumettre au propriétaire est fait ici.

**Zone de l’interface.** Barre de gauche et clic droit. **Ce qui se voit le plus** : l’outil n’existe pas, tout contenu se refait dans chaque tableau.

**Référence publique.** [Bibliothèque de contenu](https://support.mural.co/s/article/create-and-reuse-content-with-the-content-library), [enregistrer un tableau](https://support.mural.co/s/article/Save-a-table) : clic droit › Ajouter à › Bibliothèque de contenu, un nom ; panneau avec recherche et vignettes ; un clic ajoute, un glisser pose ; contenu personnel, 98 objets au plus.

1. **Enregistrer** un objet, une zone, un tableau, une carte mentale ou une sélection, liaisons et croquis compris : clic droit › « Ajouter à › Bibliothèque de contenu », nom prérempli par le premier texte, Entrée. Un message propose d’ouvrir la bibliothèque.
2. **Panneau** « Bibliothèque de contenu » entre Dessiner et Importer (`ToolPanel`) : recherche, vignettes du vrai contenu, du plus récent au plus ancien, « ⋮ » pour renommer ou supprimer. États vide, chargement et erreur.
3. **Reposer** : un clic au centre de la vue, un glisser à l’endroit choisi, contenu sélectionné, une seule annulation. Il entre dans la zone où il tombe. Modifier la copie ne change pas la bibliothèque.
4. **Droits** : contenu personnel. Enregistrer demande le droit de copier, reposer celui de modifier. Pas d’outil pour un visiteur. Outils masqués par l’animation respectés.
5. **Limites** annoncées : 200 objets et 8 Mo par contenu, 100 contenus et 100 Mo par compte. À 390 px, le panneau s’ouvre depuis « Plus d’outils ».

**Données, sans table nouvelle.** Un contenu est une ligne de `boards` à l’état `archived = 3`, comme un import en attente emploie l’état 2. Vérifié le 22 décembre 2026 sur une base jetable : absent des listes et 404 à l’ouverture, dans la version actuelle et dans `856a63a`, intact après le démarrage des deux. Effacer dans cet ordre : `board_rich_text` et `board_rich_table_cells`, `board_objects`, `boards`.

**Dans le code.** À créer : `server/content-library.mjs`, `src/board-shell/LibraryPanel.tsx` ; chaque requête filtre `owner_id` et `archived = 3`. Écrire par `insertStagedBoard` (`server/store.mjs`, 955), pas par `createBoardRows`. Contenu au format `ClipboardScene` (`src/clipboard.ts`), plus `tableFields` et `tableTextFormats`, qu’il perd aujourd’hui. Aucun verrou d’animateur : `server/facilitator-locks.mjs` (105) empêcherait le serveur de démarrer. Drapeau `contentLibrary` dans `snapshot`. Version longue : `git show c27b175b:specs/018-experience-mural/lots/19-bibliotheque.md`.

**Décisions prises en autonomie.**
- Ligne `boards` à l’état 3. Écarté : une table, qui bloque la mise à jour continue ; le stockage du navigateur, perdu au changement d’appareil.
- Bibliothèque personnelle et vide au départ, comme la page publique la décrit. Écarté : la partager (droits nouveaux) ; la remplir d’illustrations (voir lot 21).
- Ni vidéo, ni contenu privé ou anonyme, ni commentaires, votes ou réactions ; la fenêtre le dit. Écarté : tout copier, ce qui sortirait des données de leur tableau.

**Vérifier.** Post-it, image de 2 Mo, tableau fusionné, grille, carte repliée, schéma de 40 formes : enregistrer, reposer ailleurs, comparer, annuler, recharger. Refus côté serveur, un test par cas : contenu d’un autre compte lu, renommé, supprimé ou ouvert comme un tableau ; visiteur ; limites ; identifiant d’un vrai tableau. Effacer ne laisse aucune ligne. Retour à la version précédente, sauvegarde. Clavier, 1440 et 390 px. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer`.

**Résultat.** À remplir par la sous-session.
