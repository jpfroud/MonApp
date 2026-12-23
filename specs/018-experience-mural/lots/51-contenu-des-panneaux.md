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

**Résultat.** À remplir par la sous-session.
