# Lot 28 · Premiers pas, aide, mini-carte et clavier

**But.** Se repérer dès la première ouverture, et tout faire au clavier. Lignes « 28 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). Points 1 à 4 : en parallèle de tous les lots. Point 5 : après les lots 20 et 29.

**Zone de l’interface.** Menu Aide, mini-carte, première ouverture d’un tableau. **Ce qui se voit le plus** : une personne neuve arrive sur un tableau vide, sans aucun guide.

**Référence publique.** [Guide de démarrage](https://support.mural.co/s/article/in-app-getting-started-guide) : nommer, ajouter, naviguer, inviter ; il se rouvre par une icône. [Menu Aide](https://support.mural.co/s/article/access-a-mural-s-help-menu). [Mini-carte](https://support.mural.co/s/article/introduction-to-the-canvas-and-navigation) : image réduite du contenu. [Raccourcis](https://support.mural.co/s/article/keyboard-shortcuts), en panneau. [Clavier et lecteur d’écran](https://support.mural.co/s/article/mural-screen-reader-and-keyboard-features-improve-canvas-accessibility).

1. **Guide de démarrage**, à la première ouverture d’un tableau qu’on peut modifier : cinq bulles ancrées aux vrais boutons (nommer, ajouter une note, une forme ou une image, se déplacer et zoomer, partager). Une étape se valide par le geste ou par « Suivant » ; « Passer » et Échap ferment. Jamais pendant un vote, une manche privée ou une présentation, jamais pour un visiteur.
2. **Menu Aide** : guide, raccourcis, trouver une action, vérifier l’accessibilité, documentation. La documentation est une page de l’application, une rubrique par outil, avec recherche ; elle remplace les cinq lignes de l’aide de l’accueil.
3. **Mini-carte** : le contenu à l’échelle, rectangles à la couleur des objets, zones avec leur contour, dessins et lignes en trait fin ; 2 000 objets sans ralentir.
4. **Raccourcis** : panneau latéral, tableau utilisable à côté, sections repliées, recherche.
5. **Clavier.** Alt+→ et Alt+← annoncent l’objet atteint : type, couleur, texte, position ; pour une zone, titre et contenu. Alt+↑ et Alt+↓ choisissent un type, affiché en bas, et Alt+→ ne parcourt plus que lui ; Échap revient à tous. Un clic de souris sur une barre rend le focus au tableau. La main se quitte par un second clic. La bulle du crayon annonce D. Aligner sur la grille marche grille masquée.

**Dans le code.** Navigateur seul : ni serveur, ni données. Guide : nouveau composant, ouvert depuis l’état vide de `src/App.tsx` (16 492) ; « déjà vu » gardé dans le navigateur, par compte. Aide : `helpActions` (16 019), `src/home/HomeHelp.tsx` ; documentation chargée à la demande. Mini-carte : `buildDensity` et `paint` (`src/Minimap.tsx`) réduisent tout à une grille de 40 × 28 d’une seule couleur. Raccourcis : `ShortcutsDialog` (`src/App.tsx`, 18 867). Clavier : `moveToCanvasObject` et `announceCanvasObject` (`src/Canvas.tsx`, 4 506 et 4 542), `canvasFocused` (`src/App.tsx`, 11 339).

**Vérifier.** Guide : compte neuf, ancien, lecteur, visiteur, 390 px, clavier seul, fermeture au milieu puis rechargement ; il ne cache jamais le bouton qu’il montre. Mini-carte : 0, 1, 24 et 2 000 objets, tableau borné, objets très éloignés, durée mesurée. Raccourcis : la liste annonce exactement ce qui marche, dans chaque rôle. Annonces lues dans la page pour chaque type d’objet ; un vrai lecteur d’écran reste à essayer par une personne. Relecture par `enterprise-reviewer`.

## Résultat

Les cinq points sont faits, les 22 et 23 décembre 2026 : guide `754eb57b`, documentation, mini-carte et raccourcis `f8f30784`, puis `b07081dc` ; le clavier ensuite, après le lot 29. Ni le serveur ni les données n’ont changé.

| Point | Ce qu’on voit |
|---|---|
| Guide | Une personne nouvelle qui ouvre un tableau modifiable voit cinq bulles, posées à côté des vrais boutons. Faire le geste ou cliquer « Suivant » valide l’étape ; « Passer » et Échap ferment. La dernière bulle montre le menu Aide, qui rouvre le guide. |
| Documentation | 38 rubriques et une recherche à l’adresse `/aide`, dans un nouvel onglet. On y arrive par le menu Aide, l’accueil et le volet des raccourcis. Elle se lit sans compte. |
| Mini-carte | Silhouettes et couleurs des objets, contour des zones, dessins et liaisons en trait fin, bords du tableau borné, partie affichée encadrée. Les étapes masquées et les post-it du mode privé y sont aussi. Elle se range à côté d’un volet ouvert. |
| Raccourcis | Volet à droite, tableau utilisable à côté, sections repliées, recherche par action ou par touche. La liste s’adapte à ce qui marche à ce moment : selon le rôle, en atelier, pendant un vote, en mode privé ou quand quelqu’un guide la vue. |
| Clavier : parcourir | Alt+→ et Alt+← annoncent l’objet atteint : type, couleur, texte, position, rang ; pour une zone, son titre et son contenu ; pour une grille, ses lignes et colonnes. Alt+↓ choisit un type, écrit en bas du tableau, et les flèches ne s’arrêtent plus que sur lui ; Échap revient à tous. |
| Clavier : cas limites | Tableau vide, rien à ouvrir, plusieurs objets choisis : chaque cas se dit. Pendant un vote, le parcours continue depuis le dernier objet atteint et ne laisse rien de sélectionné. Volet Propriétés ouvert, le clavier reste au tableau. |
| Souris et barres | Un clic de souris sur une barre, la mini-carte, le menu du zoom ou un avatar rend le clavier au tableau, sauf si un menu ou un volet s’ouvre. Un second clic quitte la main, la bulle du crayon annonce D. |

**À dire dans la note de version** : « Aligner sur la grille » marche maintenant grille masquée. Une personne qui avait seulement masqué la grille verra ses objets s’y aligner ; l’option se retire au clic droit dans le vide.

Code : `src/first-steps/` (guide), `src/help/` (documentation et raccourcis), `src/minimap-drawing.ts` et `src/Minimap.tsx`, `src/keyboard/` (annonces, parcours par type, retour du clavier) ; branchements dans `src/App.tsx`, `src/Canvas.tsx` et `src/main.tsx`.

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
| 14 fichiers du lot, voisins et visiteurs, trois moteurs | correctif final sur `9ab5908d` | 363 réussis, aucun échec |
| Suite produit complète | correctif final sur `9ab5908d` | 2 552 essais, 2 489 réussis, aucun échec, 63 ignorés d’avance |
| Types, construction, 15 essais produit et 4 fichiers du lot, Chromium | `9300b1af` | Réussis, dont 40 parcours |
| Suite navigateur complète, Chromium | `073d27c4` | 386 fichiers, 1 491 réussis, 2 échecs d’un autre lot, corrigés depuis, 4 ignorés d’avance |
| Point 5 : 33 fichiers, trois moteurs, lot 24 fusionné | `5db95e2e` | 806 réussis, 4 ignorés d’avance, 6 échecs, soit deux parcours de `shortcuts-panel` : l’un corrigé par le lot 25, l’autre mis à jour |
| Point 5 : 10 fichiers rejoués après la fusion des lots 23 et 25 | commit suivant | 325 réussis, 2 ignorés d’avance ; un seul parcours en échec, la vérification ajoutée au vote, corrigée et rejouée |
| Point 5 avec un réseau ralenti (`SLOW=250`), 3 fichiers, Chromium | `5db95e2e` | 28 réussis, aucun échec |

La suite navigateur complète n’a pas été rejouée ici sur la dernière version : la CI la joue. Écrans regardés à 1440 et 390 px : recherche de l’aide, liste des raccourcis (1440), mini-carte ouverte depuis « Trouver une action » (390).

**Relectures indépendantes** (`enterprise-reviewer`, lecture seule) : une par point (guide, mini-carte et raccourcis, documentation, clavier), puis deux sur l’ensemble. La seconde, sur `86c6019e`, donne 13 constats sans rien de bloquant : corrigés, sauf un écart noté plus bas. Une dernière, sur ce seul correctif : rien de bloquant, un constat important corrigé (décision 14), trois mineurs notés plus bas.

**Relecture du clavier** (`enterprise-reviewer`, 23 décembre 2026) : rien de bloquant, quatre constats importants et cinq mineurs, tous corrigés. Les importants : une carte synchronisée lisait à voix haute, et montrait dans la recherche et les propriétés, le contenu d’une carte placée sous une étape masquée ; entrer dans une zone avant un vote laissait un objet sélectionné ; Échap retirait le type avant d’annuler un déplacement ; un objet choisi hors du canevas borné se disait « non sélectionné ».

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
14. **Style pendant une activité.** En mode privé, dans un groupe ou pendant une présentation commune, le style passe entre formes et entre textes, mais il est refusé pour les post-it et les traits. La liste écrit alors « Copier le style d’une forme ou d’un texte », et l’aide le dit. Écarté : retirer la ligne, qui marche pour une forme ; lever le refus, qui protège aussi côté serveur. Revenir en arrière : `anyStyle`, dans `src/help/shortcuts.ts`.
15. **Le bandeau de l’aide est fixe, et non collant.** Firefox et WebKit faisaient remonter la page dès qu’on écrivait dans la recherche. Écarté : remettre la hauteur par du code. Revenir en arrière : `.help-header`, dans `src/help/help-page.css`.
16. **« Post-it » et « Tableau » dans les annonces**, là où la liste des objets écrit « Note » et « Grille ». Une couleur personnelle prend le nom de la plus proche dans la palette ; une forme sans fond dit son contour.
17. **Choisir un type ne déplace pas la sélection**, et « Tous les objets » fait partie du tour. Écarté : aller tout de suite au premier objet du type.
18. **Le clavier ne revient au tableau qu’après un clic de souris.** Écarté : le rendre aussi après Entrée, ce qui ferait perdre sa place à une personne au clavier. Revenir en arrière : `src/keyboard/use-focus-return.ts`.
19. **La couleur d’origine d’un texte ne se dit pas**, car elle suit le fond du tableau ; seule une couleur choisie se dit.

## Reste à faire

**À suivre** : sous WebKit, `shortcuts-panel:189` a échoué une fois sur huit à « Revenir au tableau » (`Alt` + `=` juste après l’ouverture de la recherche), et le parcours sur la présentation commune une fois sur sept, à « Quitter la présentation ». Causes non établies.

**Écarts des points 1 à 4**

- Sur un téléphone, la mini-carte n’a pas de bouton : elle s’ouvre par « Trouver une action ». Barre du téléphone : lot 27.
- Le bouton s’appelle « Vue d’ensemble », la carte « Mini-carte du tableau » pour un lecteur d’écran.
- Un visiteur entré par lien n’a ni documentation dans son menu, ni liste de raccourcis, ni parcours au clavier.
- « Trouver une action » cherche dans le seul nom des commandes, et n’a ni « Partager », ni « Supprimer », ni « Grouper » : lot 32.
- Pendant une présentation commune qu’on ne suit pas, verrouiller plusieurs objets ne fait rien, sans message ; un seul objet se verrouille.
- Sur le canevas ouvert par une présentation, les outils de la barre sont grisés alors que leurs touches marchent.
- `Alt` + `=` ne revient au tableau que depuis la liste des raccourcis, pas depuis les autres champs.
- Vu en écrivant l’aide, donc décrit tel quel : une version ne se restaure pas sur place, un bloc de code n’a pas de couleurs, un appui long n’ouvre pas de menu. Le lot qui change l’un de ces points corrige aussi sa rubrique dans `src/help/topics.ts`.
- Recherche de raccourcis : « l’espace » et « à gauche » ne trouvent rien, car la lettre seule passe pour une touche. « ctrl+/ » ou « alt+= » montrent tous les raccourcis en Ctrl ou en Alt, car le signe est perdu. Voir `searchWords`, dans `src/help/search-words.ts`.
- Pendant une présentation commune, « Dupliquer une zone sans son contenu » reste annoncé, alors qu’une zone en grille y est refusée ; une zone libre se recopie.
- Aucun essai ne vérifie que chaque libellé de la liste, tapé tel quel, retrouve sa ligne.
