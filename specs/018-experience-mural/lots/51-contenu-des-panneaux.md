# Lot 51 · Contenu des panneaux d’outils

**But.** Trouver dans chaque panneau ce qu’on y trouve dans Mural. Écarts tirés de la seconde vidéo du propriétaire ([relevé, section 16](../reference-mural.md)). Tout dessin est original ou sous licence déjà admise ; rien n’est copié de Mural.

1. **Tailles du texte neuf.** Mural : Titre 60, Paragraphe 48 pour un post-it de 168. Canevif : 30 et 23 pour 160 (`createCanvasObjectAt`, `src/Canvas.tsx`). Reprendre la proportion de Mural, texte d’attente sélectionné. Les textes existants ne changent pas.
2. **Émojis** : tout Unicode livré avec l’application, chargé à l’ouverture du panneau ; familles repliables, teinte de peau, récents, recherche française et anglaise (« coeur », « heart »). Même liste pour les réactions si le lot 08 le permet.
3. **Panneau Images** : une recherche, onglets Tout, Émojis, Images ; « Tout » montre un extrait de chaque famille. GIF et photos demandent un service extérieur : aucune requête, aucun onglet vide ; le noter pour la recette.
4. **Organigramme** : de 6 à 26 formes (document, documents, base de données, stockage interne, sous-programme, affichage, connecteur, renvoi de page, délai, ou, jonction, accolades et crochets avec texte…). **Bulles, flèches, bannières** : compléter ce que le lot 34 livre, sans le refaire. Même format compatible que lui : l’ancienne version affiche une forme de repli.
5. **Infrastructure** : une section de symboles neutres (serveur, base, réseau, file, stockage, conteneur, utilisateur…) tirée des icônes déjà livrées. Pas de logos Amazon, Azure ou Google : leurs conditions d’emploi sont à accepter par l’organisation ; le noter pour la recette.
6. **Changer de type** vers toutes les formes, dans une grille, type actuel marqué, aussi pour un titre et une sélection. Aujourd’hui : rectangle et ellipse seulement (`conversionChoices`, `src/App.tsx`).
7. **Cartes du panneau Tableaux et zones** : dessin, nom, une phrase ; même ordre que Mural. La tuile « Tableau dynamique » vient avec le lot 53.
8. **Gestes à vérifier, à corriger s’ils manquent** : bulle largeur × hauteur en redimensionnant ; nom au survol d’une forme ; thèmes de couleurs pour plusieurs post-it ; dernier éditeur pour plusieurs objets ; Maj+C et menu d’un commentaire ; « cadrer le contenu » quand rien n’est visible ; champ de recherche actif à l’ouverture des panneaux.
9. **Mode concentration** : barre réduite à sélection, main, post-it, formes, icônes, dessin et « … », message à l’entrée et à la sortie ([section 17](../reference-mural.md)). **Clic droit sur le fond** : ajouter « Verrouiller des objets… », « Annuler » et « Importer › ».

**Voisins.** 34 (bulles), 40 (barre d’objet), 47 (icônes), 12 (zones). Lire leur dernier état avant de commencer.

**Vérifier.** Trois moteurs, 1440 et 390 px, clavier ; poids ajouté à la page au démarrage ; aller et retour vers `e45dd7c` ; exports PNG, SVG, PDF des formes neuves. Aucun changement du schéma SQLite.

## Résultat

Points 1 à 5 livrés le 23 décembre 2026. Point 7 livré, sauf le retrait de la tuile « Zone en grille ». Points 6, 8 et 9 à faire : voir « Reprise ».

| Point | Livré |
|---|---|
| 1. Texte neuf | Titre 57, Paragraphe 46 pour un post-it de 160 : la proportion de Mural. Texte d’attente sélectionné. |
| 2. Émojis | Tout Unicode 17, teinte, récents, recherche française et anglaise. Dessins SVG nets à toute taille, demandés par le lot 47. |
| 3. Images | Une recherche, onglets Tout, Émojis et Images. |
| 4. Formes | 26 formes d’organigramme ; 19 bulles, flèches et bannières. |
| 5. Infrastructure | 28 symboles neutres, dans le panneau Formes. |
| 7. Tableaux et zones | Dessin, nom et phrase, dans l’ordre de Mural ; « Zone en grille » vient en dernier. |

| Contrôle | Résultat |
|---|---|
| Panneau Images et émojis, formes neuves, symboles | verts sur Chromium, Firefox et WebKit |
| Émoji à 600 px, densité 2, trois moteurs | net ; sans son dessin, l’image de 144 px sert |
| 713 émojis comparés entre Chromium et WebKit, 297 entre les trois moteurs | au plus 1,42 % de pixels différents ; une image est tenue pour retouchée à partir de 3 % |
| Tableau de 38 silhouettes et un émoji, ouvert sous `e45dd7c`, puis ici | objets identiques, formes de repli affichées |
| Exports SVG, PNG et PDF d’une forme neuve | fichiers produits sur trois moteurs ; tracé vérifié dans le SVG seulement |
| Premiers fichiers de la page, compressés | 82,2 Ko, contre 81,4 sous `e45dd7c`, autres lots compris. Le code du tableau, chargé ensuite, n’a pas été mesuré |
| Écrans regardés | 1440 px pour tous les panneaux ; 390 px pour les images et les émojis seulement |

**Relecture** par `enterprise-security-reviewer` : rien de bloquant. Deux constats importants corrigés : décodage sans borne d’images marquées comme émojis, identifiant forgé qui privait ses voisins de leur dessin. Mineurs corrigés aussi, ainsi que le coût de compression de `/api/emojis`. Reste noté pour les icônes du lot 47 : après une coupure, un tableau immobile ne redemande pas leurs tracés.

## Décisions prises en autonomie

| Choix | Autres options | Raison | Revenir en arrière |
|---|---|---|---|
| Émojis de Twemoji, CC BY 4.0, 0,85 Mo sur le serveur | Noto (3 fois plus lourd, sans drapeaux de pays dans ce paquet), Fluent (sans drapeaux ni familles) | Complet, léger, dessins plats. La licence demande une mention : elle est dans l’aide et les notices | `server/emojis/`, `src/emoji/` |
| Le panneau montre les dessins qui se posent | La police du poste | On pose ce qu’on a vu, y compris les drapeaux sous Windows | `EmojiSign.tsx` |
| Neuf émojis d’Unicode 18 restent dessinés par la police, s’il y en a une | Les retirer | Aucun dessin libre dans ce paquet | `emojis.ts` |
| Les émojis déjà posés restent des images | Les reconnaître | Rien n’y dit de quel émoji il s’agit | sans objet |
| Une pose attend le dessin, deux secondes au plus | Poser tout de suite avec la police | Un émoji posé trop vite serait resté flou | `emojiWaits` |
| Recherche active à l’ouverture, sauf au toucher | Partout | Le clavier du téléphone cacherait le panneau | `focus-panel.ts` |
| Flèches gauche, haut, bas et double : repli en rectangle | Une flèche vers la droite | Elle dirait le contraire | `server/drawing-looks.mjs` |
| « Trapèze » passe dans Organigramme | Le garder dans Formes | Mural montre 12 formes | `shape-options.ts` |

**Pour la recette du propriétaire.** GIF et photos : service extérieur à choisir, rien n’est demandé ni montré. Logos Amazon, Azure et Google : conditions à accepter par l’organisation. Réactions : le serveur garde sa liste fermée, les émojis du panneau n’y sont pas.

## Reprise

1. **Point 6, changer de type.** La conversion d’un texte ou d’un post-it passe par `server/board-object-conversion.mjs` et `convertBoardObject` (`server/store.mjs`), qui ne connaissent que `rect` et `ellipse`. Piste : un champ facultatif `look` (`shape`, `figure`) dans la demande, appliqué dans `formatAsShape`, annoncé par un drapeau comme `noteConversionReleases`. L’annulation (`previousId`) doit accepter une forme autre que rectangle et ellipse, que `isConvertibleBoardObject` refuse. Côté écran, la grille existe : `ShapeControl` (`src/object-bar/SelectionControls.tsx`). Pour une sélection : une seule annulation pour tous les objets.
2. **Point 7.** Retirer la tuile « Zone en grille » et nommer « Zone » la zone libre : la barre propose déjà « Disposition de la zone ». Adapter les essais qui créent une grille par cette tuile (chercher « Zone en grille » dans `tests/browser`) ; la palette d’actions et le clic droit la créent encore. Garder la tuile si le serveur n’annonce pas `areaLayouts`.
3. **Point 9**, puis **point 8** : rien n’est commencé, sauf la recherche active à l’ouverture. Prévenir les lots 49 et 55.
4. Regarder à 390 px les formes, l’infrastructure et les cartes ; ouvrir un PNG et un PDF des formes neuves ; mesurer le code du tableau.
