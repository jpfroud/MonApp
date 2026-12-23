# Lot 28 · Premiers pas, aide, mini-carte et clavier

**But.** Se repérer dès la première ouverture, et tout faire au clavier. Lignes « 28 » du [relevé](../../../docs/project/ecarts-mural.md). Points 1 à 4 : en parallèle de tous les lots. Point 5 : après les lots 20 et 29.

**Zone de l’interface.** Menu Aide, mini-carte, première ouverture d’un tableau. **Ce qui se voit le plus** : une personne neuve arrive sur un tableau vide, sans aucun guide.

**Référence publique.** [Guide de démarrage](https://support.mural.co/s/article/in-app-getting-started-guide) : nommer, ajouter, naviguer, inviter ; il se rouvre par une icône. [Menu Aide](https://support.mural.co/s/article/access-a-mural-s-help-menu). [Mini-carte](https://support.mural.co/s/article/introduction-to-the-canvas-and-navigation) : image réduite du contenu. [Raccourcis](https://support.mural.co/s/article/keyboard-shortcuts), en panneau. [Clavier et lecteur d’écran](https://support.mural.co/s/article/mural-screen-reader-and-keyboard-features-improve-canvas-accessibility).

1. **Guide de démarrage**, à la première ouverture d’un tableau qu’on peut modifier : cinq bulles ancrées aux vrais boutons (nommer, ajouter une note, une forme ou une image, se déplacer et zoomer, partager). Une étape se valide par le geste ou par « Suivant » ; « Passer » et Échap ferment. Jamais pendant un vote, une manche privée ou une présentation, jamais pour un visiteur.
2. **Menu Aide** : guide, raccourcis, trouver une action, vérifier l’accessibilité, documentation. La documentation est une page de l’application, une rubrique par outil, avec recherche ; elle remplace les cinq lignes de l’aide de l’accueil.
3. **Mini-carte** : le contenu à l’échelle, rectangles à la couleur des objets, zones avec leur contour, dessins et lignes en trait fin ; 2 000 objets sans ralentir.
4. **Raccourcis** : panneau latéral, tableau utilisable à côté, sections repliées, recherche.
5. **Clavier.** Alt+→ et Alt+← annoncent l’objet atteint : type, couleur, texte, position ; pour une zone, titre et contenu. Alt+↑ et Alt+↓ choisissent un type, affiché en bas, et Alt+→ ne parcourt plus que lui ; Échap revient à tous. Un clic de souris sur une barre rend le focus au tableau. La main se quitte par un second clic. La bulle du crayon annonce D. Aligner sur la grille marche grille masquée.

**Dans le code.** Navigateur seul : ni serveur, ni données. Guide : nouveau composant, ouvert depuis l’état vide de `src/App.tsx` (16 492) ; « déjà vu » gardé dans le navigateur, par compte. Aide : `helpActions` (16 019), `src/home/HomeHelp.tsx` ; documentation chargée à la demande. Mini-carte : `buildDensity` et `paint` (`src/Minimap.tsx`) réduisent tout à une grille de 40 × 28 d’une seule couleur. Raccourcis : `ShortcutsDialog` (`src/App.tsx`, 18 867). Clavier : `moveToCanvasObject` et `announceCanvasObject` (`src/Canvas.tsx`, 4 506 et 4 542), `canvasFocused` (`src/App.tsx`, 11 339).

**Vérifier.** Guide : compte neuf, ancien, lecteur, visiteur, 390 px, clavier seul, fermeture au milieu puis rechargement ; il ne cache jamais le bouton qu’il montre. Mini-carte : 0, 1, 24 et 2 000 objets, tableau borné, objets très éloignés, durée mesurée. Raccourcis : la liste annonce exactement ce qui marche, dans chaque rôle. Annonces lues dans la page pour chaque type d’objet ; un vrai lecteur d’écran reste à essayer par une personne. Relecture par `enterprise-reviewer`.

## Reprise

Mis en pause le 23 décembre 2026, quota de la semaine. **Le lot n’est pas terminé.**

**Fait et poussé.** Points 1 à 4, avec les corrections d’une première relecture d’ensemble. La mini-carte montre aussi les rideaux du plan et les notes privées ; pour un visiteur, ce branchement est maintenant dans `src/visitor/VisitorWorkspace.tsx`. Dernière fusion : `b07081dc`.

**Prochaine action exacte.** Dans un worktree de la branche à jour :

1. `git apply --3way docs/plans/pause/lot-28.patch`, et supprimer ce fichier dans le même commit ;
2. construire, puis `scripts/agent/browser-suite.sh shortcuts-panel` : deux parcours restent à voir passer (ci-dessous).

**Ce que contient `lot-28.patch`** (base `b07081dc`). Les corrections de la seconde relecture d’ensemble, qui n’a rien trouvé de bloquant :

- Une recherche commune à l’aide et à la liste, dans `src/help/search-words.ts` : une lettre seule désigne une touche (« ctrl+c », « d »), et chaque geste affiché se retrouve (« molette », « double-clic »). 0,4 ms par frappe, 2,5 ms pour 120 signes.
- La liste dit vrai là où elle se trompe encore dans la version poussée. Elle annonce le style recopié et la zone recopiée vide pendant les activités, et le menu du tableau pendant un vote. Elle n’annonce plus le laser en mode privé, ni le post-it suivant hors ligne.
- « Animer » et les actions ne proposent plus le laser pendant le mode privé, où personne ne le verrait.
- L’aide : phrase exacte sur `Entrée` et `Tab` dans une carte mentale, zone recopiée vide, et une page qui ne remonte plus tant qu’elle reste affichée.

État de ce correctif : compilation et 15 essais produit réussis sur sa base. Style et zone vide vérifiés à l’écran en mode privé, dans un groupe, devant une présentation proposée et sur le canevas commun. `shortcuts-panel` sous Chromium : 13 réussis, 2 échecs. Cause probable dans les deux cas : l’essai lui-même, qui tapait « ? » dans une forme sélectionnée, ou visait avant que la vue ne vienne au groupe. Les deux sont retouchés, **pas rejoués**.

**Reste ensuite, dans l’ordre.**

1. Trois essais à écrire. Dans `help-page` : une lettre sans réponse laisse la page et sa hauteur en place, « d » donne des réponses. Dans `minimap` : le chemin du téléphone à 390 px (« Plus de commandes », « Aide », « Trouver une action », « Afficher la vue d’ensemble »). Toujours dans `minimap` : « a new diagram joins the open map » ne regarde que la couleur de la copie liée, il doit chercher celle du diagramme.
2. Trois moteurs : `help-page help-paths shortcuts-panel first-steps minimap actions-dialog home laser board-tools outline-covers`, plus les parcours de visiteurs. Puis la suite produit complète. **Aucun parcours de navigateur n’a été rejoué sur `b07081dc`.**
3. Une relecture par `enterprise-reviewer` du seul correctif, puis push.
4. Le point 5, après le lot 29 : voir « Reste à faire ».

## Résultat

Points 1 à 4 poussés les 22 et 23 décembre 2026 : guide `754eb57b`, documentation, mini-carte et raccourcis `f8f30784`, puis `b07081dc`. Le point 5 est écrit mais pas actif. Ni le serveur ni les données n’ont changé.

| Point | Ce qu’on voit |
|---|---|
| Guide | Une personne nouvelle qui ouvre un tableau modifiable voit cinq bulles, posées à côté des vrais boutons. Faire le geste ou cliquer « Suivant » valide l’étape ; « Passer » et Échap ferment. La dernière bulle montre le menu Aide, qui rouvre le guide. |
| Documentation | 38 rubriques et une recherche à l’adresse `/aide`, dans un nouvel onglet. On y arrive par le menu Aide, l’accueil et le volet des raccourcis. Elle se lit sans compte. |
| Mini-carte | Silhouettes et couleurs des objets, contour des zones, dessins et liaisons en trait fin, bords du tableau borné, partie affichée encadrée. Les étapes masquées et les post-it du mode privé y sont aussi. Elle se range à côté d’un volet ouvert. |
| Raccourcis | Volet à droite, tableau utilisable à côté, sections repliées, recherche par action ou par touche. La liste s’adapte à ce qui marche à ce moment : selon le rôle, en atelier, pendant un vote, en mode privé ou quand quelqu’un guide la vue. |

Code : `src/first-steps/` (guide), `src/help/` (documentation et raccourcis), `src/minimap-drawing.ts` et `src/Minimap.tsx` ; branchements dans `src/App.tsx`, `src/Canvas.tsx` et `src/main.tsx`.

**Mesures.** Mini-carte de 2 000 objets : 4 ms par dessin, 11 ms le premier. Déplacer la vue, carte ouverte : 16,7 ms par image, comme sans elle.

### Contrôles

| Contrôle | Commit | Résultat |
|---|---|---|
| Suite produit complète | `86c6019e` | 2 402 essais, 2 341 réussis, aucun échec, 61 ignorés d’avance |
| 13 fichiers du lot et voisins, trois moteurs | `d548165b` | 294 réussis, 6 échecs : trois parcours, sous Firefox et WebKit, n’attendaient pas le plein écran du lot 09. L’intégration les a corrigés |
| Ces trois parcours et trois fichiers voisins, trois moteurs | `86c6019e` | 183 réussis, aucun échec |
| 7 fichiers du lot et voisins, trois moteurs | `eeb7638f` | 192 réussis, aucun échec |
| Mini-carte et 8 fichiers voisins, trois moteurs | `4dece1c6` | 183 réussis, aucun échec |
| Types, construction et 30 essais produit du lot | `b07081dc` | Réussis ; aucun parcours de navigateur rejoué |
| Suite navigateur complète, Chromium | `073d27c4` | 386 fichiers, 1 491 réussis, 2 échecs d’un autre lot, corrigés depuis, 4 ignorés d’avance |

Ni la suite produit complète ni la suite navigateur complète n’ont été rejouées ici sur la dernière version.

**Relectures indépendantes** (`enterprise-reviewer`, lecture seule) : une par point (guide, mini-carte et raccourcis, documentation, clavier), puis deux sur l’ensemble. La seconde, sur `86c6019e`, donne 13 constats sans rien de bloquant : corrections dans `lot-28.patch`, sauf un écart noté plus bas.

**Pas essayé** : vrai téléphone, vrai lecteur d’écran, clavier Mac.

## Décisions prises en autonomie

22 et 23 décembre 2026. À revoir par le propriétaire si l’une d’elles ne convient pas.

1. **Qui voit le guide.** Une personne dont rien ne montre qu’elle a déjà travaillé dans Canevif : aucun autre tableau créé, modifié ou favori, ni ouvert avec le droit de le modifier. Écarté : le montrer à chaque compte, donc aussi à ceux qui connaissent déjà l’outil. Revenir en arrière : `isNewcomer`, dans `src/first-steps/first-steps.ts`.
2. **« Déjà vu » dans le navigateur**, par compte. Écarté : une préférence de compte, donc une colonne. Au pire, le guide revient une fois sur un autre appareil.
3. **Le guide attend un moment calme** : pas de vote, de manche privée, de présentation, de fenêtre, de volet ni de saisie en cours. S’il n’en trouve pas, il paraît à l’ouverture suivante. Écarté : l’ouvrir tout de suite, par-dessus une animation.
4. **Il ne s’ouvre jamais seul dans un navigateur piloté** (`navigator.webdriver`), donc dans aucun parcours existant. Écarté : le marquer « vu » dans la configuration de chaque parcours. Revenir en arrière : retirer la condition.
5. **Quatre étapes pour un éditeur invité**, qui ne peut ni nommer ni partager le tableau. Écarté : montrer un bouton qu’il n’a pas.
6. **Documentation dans l’application**, dans un nouvel onglet pour garder le tableau sous les yeux. Écarté : un site à part ; un volet, trop étroit pour lire. Revenir en arrière : `openHelp`, dans `src/help/help-address.ts`.
7. **Elle ne décrit que ce qui marche par défaut.** Appels, enregistrement et tableau intégré à un site n’y sont pas ; les liens sans compte tiennent en une phrase. À compléter si l’une de ces options est activée.
8. **Des essais relient les textes à l’application** : chaque nom entre guillemets doit être le texte entier d’une commande ou d’un titre, chaque limite chiffrée vient du code, et un parcours suit les chemins indiqués, rôle par rôle. Écarté : une relecture à la main à chaque version.
9. **Mini-carte : silhouettes et couleurs, sans texte ni image.** Écarté : une miniature fidèle ; à cette taille un texte ne se lit pas. Elle se redessine au plus toutes les 150 ms, et sa position ouverte ou fermée n’est pas retenue.
10. **Elle ne montre que ce que la vue peut atteindre** : ni objet transparent ou hors limites, ni contenu d’un autre groupe. Une étape masquée y paraît comme un rideau, le post-it privé d’une autre personne comme une place vide. Écarté : tout montrer, ce qui les trahirait.
11. **Un volet pour les raccourcis, à la place de la fenêtre.** `?` l’ouvre et le ferme. Les touches agissent sur le tableau pendant la lecture, sauf Suppr, Retour arrière et Alt+← : elles effaceraient la sélection ou quitteraient la page.
12. **Une touche refusée n’est pas annoncée**, même si un message l’explique. Écarté : la griser avec sa raison, ce qui allonge une liste déjà longue. Revenir en arrière : `can`, dans `src/help/shortcuts.ts`.
13. **Ni vidéo ni assistance par messagerie** : au propriétaire d’en décider.

## Reste à faire

**Point 5, le clavier**, attend le lot 29, qui touche aux mêmes gestes. `docs/plans/pause/lot-28-clavier.patch` le contient en entier, tests et textes compris ; il s’applique sur `b07081dc`. Sur cette base : compilation et 19 essais produit. Ses 20 fichiers de parcours sous Chromium (141 réussis, aucun échec) datent de `86c6019e`, Firefox et WebKit de versions plus anciennes. **À ne pas appliquer avant le lot 29.** Ensuite :

1. `git apply --3way docs/plans/pause/lot-28-clavier.patch`, puis résoudre ce que le lot 29 aura déplacé dans `src/Canvas.tsx` et `src/App.tsx`. Après `lot-28.patch`, seul `tests/browser/shortcuts-panel.spec.mjs` entre en conflit : garder les deux côtés ;
2. corriger les constats ci-dessous ;
3. rejouer sur les trois moteurs `board-keyboard`, `board-appearance`, `canvas-view-controls`, `canvas-announcements`, `canvas-container-navigation`, `canvas-context-menu`, `breakout-navigation-lock`, `drawing`, `eraser`, `board-selection-tour`, `board-shell-tour`, `workshop-tools`, `reduced-motion`, `phone-bottom-bar`, `shortcuts-panel`, `participant-tools`, `help-page`, `help-paths` et `outline-covers` ;
4. supprimer le correctif dans le même commit.

Ce que la personne y gagne :

- Alt+→ annonce l’objet atteint : type, couleur, texte, position, rang ; pour une zone, son titre et son contenu.
- Alt+↓ choisit un type, affiché en bas, et Alt+→ ne parcourt plus que lui. Échap revient à tous.
- Un clic de souris sur une barre rend le clavier au tableau, sauf si le bouton ouvre un menu ou un volet.
- Un second clic quitte la main, la bulle du crayon annonce D, et « Aligner sur la grille » marche grille masquée.

Choix faits dans ce code, à revoir avec lui :

- « Post-it » et « Tableau » dans les annonces, là où la liste des objets écrit « Note » et « Grille ». Une couleur personnelle prend le nom de la plus proche dans la palette.
- Choisir un type ne déplace pas la sélection, et « Tous les objets » fait partie du tour. Écarté : aller tout de suite au premier objet du type.
- Le clavier ne revient au tableau qu’après un clic de souris. Écarté : le rendre aussi après Entrée, ce qui ferait perdre sa place à une personne au clavier.

Constats de sa relecture, à corriger :

- **Parcours.** Pendant un vote, Alt+→ repart toujours du premier objet, et la sélection cachée reste après le vote. Là où le parcours est inactif, Alt+← quitte la page. Avec les Propriétés ouvertes, le clavier part dans le volet.
- **Annonces.** « Sans texte » pour un tableau ou un graphique sans titre ; « noir » pour une forme transparente ; couleur absente pour les cartes, les nœuds, les textes, les zones et les couleurs par défaut. Rien n’est dit sur un tableau vide, avec plusieurs objets (Alt+D) ou sans niveau à ouvrir (Alt+H).
- **Barres.** Mini-carte, menu du zoom et avatars gardent le clavier après un clic de souris. Un bandeau cache le type choisi, qu’Échap ne retire pas toujours. « Commentaires » n’annonce pas s’il est ouvert.
- **Grille.** L’alignement devient actif pour une personne qui avait seulement masqué la grille : à dire dans la note de version.

**Écarts des points 1 à 4**

- Sur un téléphone, la mini-carte n’a pas de bouton : elle s’ouvre par « Trouver une action ». Barre du téléphone : lot 27.
- Le bouton s’appelle « Vue d’ensemble », la carte « Mini-carte du tableau » pour un lecteur d’écran.
- Un visiteur entré par lien n’a ni documentation dans son menu, ni liste de raccourcis, ni parcours au clavier.
- « Trouver une action » cherche dans le seul nom des commandes, et n’a ni « Partager », ni « Supprimer », ni « Grouper » : lot 32.
- Pendant une présentation commune qu’on ne suit pas, verrouiller plusieurs objets ne fait rien, sans message ; un seul objet se verrouille.
- Sur le canevas ouvert par une présentation, les outils de la barre sont grisés alors que leurs touches marchent.
- `Alt` + `=` ne revient au tableau que depuis la liste des raccourcis, pas depuis les autres champs.
- Vu en écrivant l’aide, donc décrit tel quel : une version ne se restaure pas sur place, un bloc de code n’a pas de couleurs, un appui long n’ouvre pas de menu. Le lot qui change l’un de ces points corrige aussi sa rubrique dans `src/help/topics.ts`.
