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

Les neuf points sont livrés, le 23 décembre 2026.

| Point | Livré |
|---|---|
| 1. Texte neuf | Titre 57, Paragraphe 46 pour un post-it de 160 : la proportion de Mural. Texte d’attente sélectionné. |
| 2. Émojis | Tout Unicode 17, teinte, récents, recherche française et anglaise. Dessins SVG nets à toute taille, demandés par le lot 47. |
| 3. Images | Une recherche, onglets Tout, Émojis et Images. |
| 4. Formes | 26 formes d’organigramme ; 19 bulles, flèches et bannières. |
| 5. Infrastructure | 28 symboles neutres, dans le panneau Formes. |
| 6. Changer de type | Vers les 51 formes, dans une grille, pour un objet ou une sélection ; une seule annulation, connecteurs gardés. |
| 7. Tableaux et zones | Dessin, nom et phrase, dans l’ordre de Mural. Une seule « Zone » ; la grille se choisit dans sa barre, par le clic droit ou par « Actions ». |
| 8. Gestes | Taille affichée pendant tout redimensionnement. Six thèmes de couleurs et dernier éditeur pour plusieurs post-it. Clic droit sur une pastille : résoudre, non lu, lien, suivre, masquer (Maj+C). « Cadrer le contenu » quand la vue ne montre rien. Le nom au survol et la recherche active existaient déjà. |
| 9. Concentration et clic droit | Maj+F, barre réduite, message à l’entrée et à la sortie. Clic droit sur le fond dans l’ordre de Mural, aussi pour un invité. |

| Contrôle | Résultat |
|---|---|
| Panneau Images et émojis, formes neuves, symboles | verts sur Chromium, Firefox et WebKit |
| Émoji à 600 px, densité 2, trois moteurs | net ; sans son dessin, l’image de 144 px sert |
| 713 émojis comparés entre Chromium et WebKit, 297 entre les trois moteurs | au plus 1,42 % de pixels différents ; une image est tenue pour retouchée à partir de 3 % |
| Tableau de 38 silhouettes et un émoji, ouvert sous `e45dd7c`, puis ici | objets identiques, formes de repli affichées |
| Exports SVG, PNG et PDF d’une forme neuve | fichiers produits sur trois moteurs ; PNG et PDF des 38 silhouettes ouverts et regardés, conformes |
| Premiers fichiers de la page, compressés | 82,2 Ko, contre 81,4 sous `e45dd7c`, autres lots compris. Le code du tableau, chargé ensuite, fait 566,6 Ko, contre 555,3 sous `30d154d1`, autres lots compris ; sous `e45dd7c`, non mesuré |
| Conversion annulée après un passage par `63cd2828` et `e45dd7c` | l’ancienne version montre la forme de repli et refuse de défaire à moitié ; la version courante défait exactement |
| Changer de type, concentration, clic droit, gestes, zones | verts sur Chromium, Firefox et WebKit, fichier par fichier ; `canvas-context-menu` en entier sur Chromium seulement |
| Échecs présents aussi sous `30d154d1` | `canvas-sticky-appearance-selection:116` ; `touch-tools:41`, un tableau neuf de 720 px sur un écran de 390 ; `canvas-comment-pins:165`, par intermittence |
| Écrans regardés | 1440 et 390 px pour tous les panneaux et la grille des types ; pour le point 8, « Cadrer le contenu » seul à 390 px |

**Relecture** par `enterprise-security-reviewer` : rien de bloquant. Deux constats importants corrigés : décodage sans borne d’images marquées comme émojis, identifiant forgé qui privait ses voisins de leur dessin. Mineurs corrigés aussi, ainsi que le coût de compression de `/api/emojis`. Reste noté pour les icônes du lot 47 : après une coupure, un tableau immobile ne redemande pas leurs tracés.

**Relecture de tout le lot** par `enterprise-reviewer` : rien de bloquant. Trois constats importants corrigés, avec un essai chacun : une conversion devenue impossible, ou qu’un serveur revenu en arrière ne sait plus défaire, bloquait toute l’annulation ; une forme reliée par un invité pouvait devenir un texte, que sa page ne relie pas. Mineurs corrigés : disponibilité de Maj+F, Maj+F pour l’invité, bulle de taille d’une sélection, fils lus dans deux onglets, « Cadrer le contenu » à 390 px. Notés : ce bouton reste absent du mode concentration, comme les autres commandes de vue ; la conversion groupée n’a pas d’essai propre avec un verrou, un vote, un atelier privé ou des étiquettes.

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
| Maj+F pour le mode concentration | Aucun raccourci | Celui de Mural n’est pas documenté | `src/help/shortcuts.ts` |
| Un champ facultatif porte la forme voulue ; une ancienne version refuse l’annulation | La laisser défaire à moitié | Aucune perte, sans changer le schéma | `server/board-object-conversion.mjs` |
| « Verrouiller des objets… » réservé aux animateurs | Tout membre | Le verrou par type leur appartient déjà | `src/App.tsx` |
| Les créations du clic droit sous « Ajouter du contenu » | À plat | Le menu de Mural est court | `src/App.tsx`, `VisitorWorkspace.tsx` |
| La taille s’affiche toujours ; son réglage disparaît | Le garder | Mural n’en a pas | `src/Canvas.tsx` |
| L’état « non lu » reste dans le navigateur ; ce qui précède la première ouverture est lu | Une table au serveur | Aucun changement du schéma | `comment-reads.ts` |
| Masquer les commentaires vaut jusqu’au rechargement ; en ouvrir ou en écrire un les remontre | Le retenir | On ne perd pas un fil sans le savoir | `use-board-comments.ts` |
| Thèmes originaux ; les post-it de même couleur restent ensemble | Couleurs de Mural | Rien n’est copié | `sticky-themes.ts` |
| La tuile « Zone en grille » reste face à un serveur sans `areaLayouts` | La retirer partout | La barre ne proposerait pas la grille | `tablePanelOffers`, `src/App.tsx` |
| « Trapèze » passe dans Organigramme | Le garder dans Formes | Mural montre 12 formes | `shape-options.ts` |

**Pour la recette du propriétaire.** GIF et photos : service extérieur à choisir, rien n’est demandé ni montré. Logos Amazon, Azure et Google : conditions à accepter par l’organisation. Réactions : le serveur garde sa liste fermée, les émojis du panneau n’y sont pas.

**Limites.** Un objet groupé ou rangé dans une grille, un texte ou un post-it tourné ne changent pas de type ; la commande se cache si la sélection contient un objet verrouillé. Les marques « non lu » ne suivent pas la personne sur un autre appareil. Le dernier éditeur ne vaut que pour les post-it.
