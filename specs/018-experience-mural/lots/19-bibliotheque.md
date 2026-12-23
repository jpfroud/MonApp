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

Développé le 22 décembre 2026. Code : `server/content-library.mjs` et `server/content-library-http.mjs` (bibliothèque), `server/portable-scene.mjs` (contenu admis), `server/scene-placement.mjs` et `server/scene-budget.mjs` (pose), `src/content-library/` ; branchements dans `server/index.mjs`, `server/live.mjs`, `server/store.mjs`, `server/board-tags.mjs`, `server/shape-rotation.mjs`, `src/history-copies.ts`, `src/selection-lock-history.ts`, `src/resting-style.ts` et `src/App.tsx`. Le panneau emploie les mécanismes communs : `ToolPanel`, `PanelSearch`, le glisser du lot 20 (`src/use-placement-drag.ts`) et l’appui maintenu du lot 21 (`src/icon-library/use-icon-drag.ts`).

- **Enregistrer** : clic droit › Ajouter à › Bibliothèque de contenu, sur un objet, une zone, un tableau, une carte mentale ou une sélection. Le nom proposé est le premier texte, celui de la zone ou du centre de la carte d’abord. Entrée enregistre. Un message propose d’ouvrir la bibliothèque. Un lecteur peut garder ce qu’il a le droit de copier.
- **Retrouver** : outil de la barre de gauche, entre Dessiner et Importer ; « Plus d’outils » à 390 px. Recherche par nom, vignettes du vrai contenu, du plus récent au plus ancien, ⋮ › Renommer ou Retirer de la bibliothèque.
- **Reposer** : un clic au centre de la vue, un glisser à l’endroit choisi, dans la zone qui s’y trouve, dès que la liste s’affiche. Au doigt, un toucher pose et un appui maintenu permet de glisser. Le contenu arrive en une fois, sélectionné, au-dessus des autres ; une seule annulation le retire, une seule le rend.
- **Ce qui voyage** : zones, grilles, liaisons, croquis, images, cartes et dépendances, cartes mentales, mises en forme, colonnes, formules, cellules fusionnées et colorées, couleurs d’étiquettes et fonds de texte.
- **Quand la pose tarde** : au bout d’une seconde, un message dit ce qu’elle attend (le serveur, la connexion, la fin du mode privé ou du vote). Elle repart seule, et « Abandonner » l’arrête à tout moment. Quitter la page prévient.

**Contrôles réellement passés** : voir la fin de cette fiche.

## Décisions prises en autonomie

22 et 23 décembre 2026. À revoir par le propriétaire si l’une d’elles ne convient pas.

1. **Ligne `boards` à l’état 3.** Écarté : une table, qui bloque la mise à jour continue ; le stockage du navigateur, perdu au changement d’appareil. Revenir en arrière : supprimer ces lignes ; l’ancienne version les ignore. Toute requête nouvelle sur `boards` doit filtrer `archived`.
2. **Bibliothèque personnelle, vide au départ**, comme la page publique la décrit. Écarté : la partager (droits nouveaux) ; la remplir d’illustrations (lot 21).
3. **Ni vidéo, ni copie liée, ni commentaire, vote ou réaction, ni personne chargée d’une carte** ; la fenêtre le dit. Écarté : tout copier, ce qui sortirait des données de leur tableau.
4. **Pose par une route dédiée** (`POST /api/boards/:id/scene-placements`), pas par le collage : les messages en direct ne transportent ni les colonnes d’un tableau posé ailleurs, ni plusieurs images. Le lot 31 peut la reprendre pour copier un tableau vers un autre. Elle demande le seul droit de modifier. Revenir en arrière : retirer la route et l’outil ; les contenus posés sont des objets ordinaires.
5. **L’annulation garde tout ce que quelqu’un a ajouté depuis** : objet changé, verrouillé, commenté, relié, voté, confié à une personne, inscrit au plan ou à un classement de quiz en cours, noté pour la présentation, ou vue d’un tableau partagée. Le message le dit et l’étape quitte l’historique, sinon elle bloquerait les précédentes. Écarté : retirer quand même. Un réglage changé puis annulé ne compte pas comme un changement, ni un texte dont la hauteur s’est ajustée seule.
6. **6 Mo par contenu au lieu de 8**, et une pose refusée si le tableau dépasse alors 6 Mo, mises en forme et colonnes comprises, ou 7 Mo pour un contenu de 512 Ko au plus, du poids d’un collage. Raison mesurée : au-delà de 8 Mio, un tableau se déconnecte dès l’ouverture, en boucle (défaut d’avant ce lot, voir les écarts). Revenir en arrière : `portableSceneLimits`, `librarySceneLimits` et `lightScene`.
7. **Un compte envoie quatre contenus à la fois**, 64 Mo par minute au plus, la plus petite demande comptant 256 Ko et un retrait le poids de ce qu’il relit ; un envoi muet est coupé au bout de 15 secondes. Écarté : aucune borne, car chaque contenu se vérifie sur le fil principal du serveur ; une file, où un envoi arrêté retenait tous les suivants. Revenir en arrière : les valeurs par défaut de `server/scene-budget.mjs`.
8. **Une copie survit au retrait d’accès**, comme un tableau dupliqué ou un export. L’enregistrement exige le droit de copier, respecte la classification et s’inscrit au journal de l’organisation, sans nom ni contenu, une fois par jour, par personne et par tableau : les copies suivantes de la journée n’ajoutent pas de ligne. Écarté : une ligne à chaque fois, qui laissait une seule personne chasser du journal les autres événements. Rouvrir un contenu venu d’une organisation exige toujours sa preuve d’identité. À valider par une personne responsable : ces copies échappent à la rétention réglée par l’organisation.
9. **Origine déclarée par la page.** Le serveur vérifie le droit de copier du tableau nommé, sans prouver que le contenu en vient : en nommer un personnel évite la classification et le journal. Écarté : relire chaque objet dans le tableau, contournable puisqu’un lecteur peut déjà recopier ce qu’il voit.
10. **Rien ne s’affiche avant la réponse du serveur**, puis tout arrive ensemble. Écarté : un aperçu local à défaire en cas de refus.
11. **Le panneau se ferme après la pose**, comme les autres panneaux de la barre.
12. **Couleurs d’étiquettes** : elles arrivent avec le contenu, sans changer celles que le tableau emploie déjà, et repartent à l’annulation si plus personne ne les porte.
13. **Au doigt, comme les icônes** : balayer fait défiler, toucher pose, maintenir puis glisser choisit l’endroit. Écarté : prendre le contenu au premier mouvement, car au téléphone le tableau est au-dessus de la liste et le geste se confond avec le défilement.
14. **Rétablir reprend les mêmes identifiants**, sauf si le contenu a des cartes liées, qui en reçoivent de nouveaux. Les gestes suivants de l’historique suivent le contenu revenu, et se rétablissent après lui : textes, couleurs, tailles, déplacements, suppressions, cellules, verrous, liaisons, icônes, cartes synchronisées et prototype, même quand ils touchent aussi des objets restés en place. N’y reviennent pas, avec le message habituel : un recadrage d’image et une dépendance entre deux cartes, qui quittent l’historique ; une conversion de type, un regroupement de notes et une étape de connecteur, dont le serveur garde lui-même la preuve et sur lesquels « Rétablir » s’arrête, comme dans l’historique ordinaire ; la mise en forme d’une cellule quand le texte du même tableau a changé aussi, comme partout ailleurs ; une carte synchronisée tirée d’une de ces cartes liées, ou d’une carte supprimée puis rendue à la main avant l’annulation. Un outil retiré par l’animation n’empêche pas de rétablir (lot 14), sauf ces cartes liées, que le serveur voit comme un ajout. Le serveur ne reconnaît que le retour exact du même contenu par la même personne.
15. **Un contenu retiré par annulation n’entre pas dans les objets récupérables** : la bibliothèque et « Rétablir » le rendent. Écarté : l’y inscrire, ce qui chasserait des objets que d’autres peuvent encore récupérer.
16. **Mode privé** : la bibliothèque n’y est pas proposée, et une pose en attente part à la fin. Écarté : poser un contenu visible de tous pendant la manche.
17. **« Abandonner » coupe aussi une demande déjà partie**, et celles qui attendent derrière elle. Le serveur l’a peut-être écrite : le message le dit. Un retrait abandonné reste dans l’historique, car le refaire est sans risque ; une pose en sort, car la refaire créerait un doublon. Si la réponse est arrivée avant les objets, la pose est faite : le message propose de l’annuler. Limite : si ces objets revenaient par « Rétablir », une cellule typée ou un verrou à rétablir ensuite peut être refusé. Écarté : attendre la réponse, ce qui bloquait l’historique une minute devant un serveur muet.
18. **Une demande peut-être écrite garde son numéro** et attend la fin d’un refus passager (session à rouvrir, mode privé, outil retiré, trop d’envois). Écarté : la rendre à l’historique, où la refaire créait un doublon. Si les droits ont changé entre-temps, elle ne repart pas : le message demande de regarder si le geste est déjà fait.
19. **« Annuler » et Échap ferment la fenêtre d’enregistrement même pendant l’envoi**, le disent, et retirent le contenu s’il a été enregistré malgré tout ; un second retrait part dix secondes plus tard, pour un envoi arrivé après le premier. Un clic à côté de la fenêtre ne l’interrompt pas. Si la connexion est tombée, ce retrait échoue sans message : le contenu se retire alors depuis le panneau. Écarté : une fenêtre fermée au clavier et à la souris jusqu’à la réponse.
20. **Un retrait refusé laisse deviner un ajout que la personne ne voit pas**, un vote ou une note privée, sans dire lequel ni de qui. S’il n’y a rien, le contenu part vraiment : sonder un vote se voit. Écarté : retirer quand même, ce qui effacerait le travail d’une autre personne ; refuser tout retrait pendant un vote. À valider avec la décision 8.
21. **Pendant un vote, l’attente passe en bas de l’écran** : en haut, elle couvrait le bouton qui rend le tableau modifiable.
22. **Annuler un premier choix de couleur, de contour ou d’alignement rend ce que l’objet montrait** (`src/resting-style.ts`). Cela vaut pour tout le tableau, pas seulement pour la bibliothèque : une carte blanche devenait menthe, la légende d’une image passait à gauche. La bibliothèque en dépend : elle reconnaît un réglage annulé à sa valeur, et prenait une carte passée en menthe par une autre personne pour un réglage annulé. Revenir en arrière : les valeurs par défaut de `invertOperation`.
23. **Étapes masquées du plan** (lot 09) : ce qu’elles cachent n’entre pas dans la bibliothèque, et rien ne se pose sous leur rideau, avec le message des autres outils. Un contenu rendu par « Rétablir » revient derrière le sien. Rendre ce rideau, ou retirer un contenu qu’il cache, est réservé aux personnes qui animent.
24. **La place d’un contenu se garde à l’enregistrement** et vient avec la liste : un clic ou un glisser part avant même l’arrivée du dessin, un cadre à la bonne taille en tient lieu. Écarté : attendre la lecture, ce qui laissait sans effet et sans message un glisser commencé trop tôt ; un cadre approché, à côté des bords du tableau et de la grille magnétique. Un contenu enregistré avant ce choix se pose avec un cadre courant. Revenir en arrière : retirer `w` et `h` de la ligne `about`.

**Écarts qui restent**

- Mural limite un contenu à 98 objets ; ici 200, mais 6 Mo.
- Pas de contenu partagé entre personnes : Mural n’en décrit pas non plus.
- Une vidéo et une copie liée restent sur leur tableau.
- Un tableau de plus de 8 Mio ne s’ouvre plus en direct, quelle que soit la façon dont il a grossi. La pose ne peut plus l’y conduire ; les collages et imports ordinaires, si. À reprendre hors de ce lot (`durableBufferLimit`, `server/live.mjs`).

**Relevé au passage, hors de ce lot**

- Lot 24 : dans l’historique ordinaire, annuler puis rétablir une création et les gestes qui l’ont suivie échoue souvent (couleur, taille, gras, étiquette…). `followPlacement` (`src/content-library/placement-history.ts`) règle ce cas pour un contenu posé et peut servir à toute création.
- Recadrer une image, la déplacer, puis annuler deux fois : le recadrage ne s’annule plus.
- Première modification de structure d’un tableau sans repères de lignes : une étape d’annulation invisible en plus.
- Collage : contrôler le vote après les écritures, comme la pose (`checkPasteChange`, `server/store.mjs`).
- Supprimer une zone ne consulte pas un classement de quiz en cours.

## Contrôles réellement passés

23 décembre 2026. Chaque ligne dit la version contrôlée : la dernière fusion, avec les lots 11 et 33, n’a eu que les types, la syntaxe et la construction.

| Contrôle | Version | Résultat |
|---|---|---|
| 42 scénarios de la bibliothèque | `e4d14779` | 42 sur 42 sous Chromium et sous Firefox ; sous WebKit, 15 réussis, puis passe coupée par un redémarrage du conteneur |
| 41 scénarios précédents | `f91b518d` | 41 sur 41 sous les trois moteurs |
| Essais produit du lot, des étapes masquées et du plan | `bac1403b` | 169 essais : 165 réussis, aucun échec, 4 laissés de côté par leur propre condition |
| Suite produit complète | avant `f91b518d` | 2 399 essais : 2 337 réussis, 61 laissés de côté, 1 échec (images Visio, venu de la branche, corrigé et rejoué) |
| 63 parcours voisins sous Chromium | `f91b518d` | 387 réussis, aucun échec, 1 ignoré |
| Preuves par retrait des dernières corrections | `1d7f79db` | chacune des cinq fait échouer son essai quand on l’enlève |
| Types, syntaxe et construction | dernière fusion | conformes |
| Retour à `856a63a`, à la main, sur une base jetable | avant les dernières corrections | l’ancienne version démarre, ouvre et modifie les tableaux ; les contenus restent intacts et invisibles, et reviennent avec la version actuelle |
| Écrans à 1440 et 390 px | avant les dernières corrections | regardés : panneau, enregistrement, pose, attentes, vote, contenu tenu au doigt |
| Relectures indépendantes | jusqu’à `f91b518d` | trois du code, trois de la sécurité, constats corrigés |

Pas rejoué ici : la suite navigateur complète, jouée par la CI ; un vrai téléphone, une vraie tablette et un vrai réseau lent, que les scénarios simulent.

## Reprise

Pause du 23 décembre 2026, quota.

**Fait.** Toute la fiche est sur la branche, sans correctif à part. Dernières corrections : un geste commun à un contenu et à un objet resté en place se rétablit, comme une suppression, une icône déplacée ou une carte synchronisée ; un contenu se glisse avant l’arrivée de son dessin.

**Reste : des contrôles, aucun code connu.**

1. WebKit en entier, puis les trois moteurs sur la version fusionnée avec les lots 11 et 33.
2. Suite produit complète et parcours voisins : `canvas-image-crop`, collage, copie, glisser, historique, icônes, étiquettes, tableaux, grilles, vote, mode privé, étapes masquées.
3. Relectures ciblées de ce qui a changé depuis `f91b518d`. `enterprise-reviewer` : `src/content-library/placement-history.ts`, `LibraryPanel.tsx`, taille gardée par `server/content-library.mjs`. `enterprise-security-reviewer` : dans `server/scene-placement.mjs`, `returning` transmis à `writeAll` comme `verifiedRecovery`, qui laisse revenir une carte synchronisée.
4. Mettre à jour le tableau ci-dessus, puis dire à l’intégration que T04 et T34 peuvent être cochées, et lui transmettre les points relevés hors du lot.

**Prochaine action exacte** : partir de la branche à jour, `node_modules/.bin/vite build`, puis `BROWSERS=all scripts/agent/browser-suite.sh content-library outline-covers`.

**Commit de base du correctif** : sans objet, il n’y a pas de correctif.
