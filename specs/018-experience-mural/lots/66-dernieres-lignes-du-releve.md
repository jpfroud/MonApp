# Lot 66 · Dernières lignes du relevé Mural

**But.** Fermer ce que le relevé ligne à ligne du [lot 64](64-frappe-et-finitions.md#relevé-des-sections-15-à-18) laisse en partie, sauf ce qui demande un fournisseur ou l’accord du propriétaire. Tâche T81.

1. **Annuler juste après avoir lâché** : `Ctrl+Z` aussitôt après avoir posé deux post-it sur un tableau les rend toujours, réponse du serveur arrivée ou non (`table-contents:218`, WebKit, `SLOW=250`, déjà présent sur `c83f07ba`). Chercher si d’autres gestes ont la même faille. Retirer le `console.log("NIV"…)` de l’essai, ligne 280.
2. **Consignes d’une étape** : gras, italique, souligné et listes, chez l’animateur comme chez les participants. Champ facultatif, lu en texte simple par une version antérieure.
3. **Plusieurs objets** : thèmes de couleurs pour les formes, textes et zones ; « dernier éditeur » pour tous les types, sans rien révéler en mode privé.
4. **Icônes** : chiffres en carré ; une seule grille avec ses titres de catégorie.
5. **Planificateur** exporté en PowerPoint modifiable, avec le fond de ses colonnes.
6. **Importer** : une recherche dans le panneau. Pas d’onglet ni de service relié.

**Réservé au propriétaire** : lien sans date de fin, GIF et photos, courriels, IA, intégrations, autres modèles. Schéma SQLite inchangé.

## Résultat

- **Point 1, annuler aussitôt.** Aucune annulation n’est perdue : l’essai concluait trop tôt. Lâcher un post-it ancien sur un tableau enchaîne le dépôt, le passage devant le tableau et l’ajustement de la cellule, puis l’annulation de chacun. Avec 250 ms par réponse, le retour prend 1,2 à 1,6 s sur une machine libre et jusqu’à 2,6 s sur une machine chargée ; l’essai attendait 1,5 s. Sous la même charge, l’ancien essai échoue deux fois sur deux et le nouveau passe. Il exige maintenant l’état de départ, puis qu’il tienne 1,5 s de plus. Aucun code du produit n’a changé.
  - **Autres gestes** : `undo-at-once` annule aussitôt dix gestes (dépôt d’un ou deux post-it dans un tableau, tableau déplacé, colonne élargie, pas au clavier, suppression, copie, premier plan, groupe). Trois moteurs, 250 ms de délai : 10 sur 10 chacun ; WebKit aussi avec les réponses HTTP retardées.
  - **Limite** : pendant ce retour, l’écran montre d’abord le niveau, puis la place. Au-delà de 8 s sans progrès, l’annulation est abandonnée avec un message.
- **Point 2, consignes mises en forme.** Gras, italique, souligné, listes à puces et numérotées, par les boutons ou `Ctrl+B`, `I`, `U`. Même rendu dans le plan et pendant la présentation, pour l’animateur et les participants, à 1440 et 390 px. Un collage ne garde que son texte.
  - **Preuves** : `instruction-formatting`, `presentation-outline`, `outline-nesting`, `presentation-bar` et `outline-drag`, 47 sur 47 sous chacun des trois moteurs ; essais du serveur sur le plan verts. Bascule essayée avec la version précédente : elle lit le texte et les listes.
  - **Limites** : si la version précédente réécrit le plan (déplacer une étape, par exemple), gras, italique et souligné disparaissent ; le texte reste. Sous Firefox, un style coupé juste avant Entrée peut revenir à la ligne suivante. Pas de liste imbriquée.
- **Point 3, plusieurs objets : en partie.** Les thèmes de couleurs s’appliquent aux formes, aux zones et aux post-it choisis ensemble, en un seul geste à annuler. Les objets de même couleur restent assortis et chacun garde sa transparence. Essai : `group-themes`, à 1440 et 390 px.
- **Point 4, icônes.** Les chiffres de 0 à 9 existent en carré. Toutes les catégories se suivent dans une seule liste, chacune sous son titre, qui reste en haut pendant le défilement. Les dessins d’une catégorie arrivent quand on l’approche ; au clavier, Tab passe d’une catégorie à la suivante. Les icônes existantes n’ont pas changé : seules dix lignes s’ajoutent aux tracés. Essai : `icon-library`.
  - **Limite** : comme pour toute icône ajoutée, un serveur revenu à la version précédente montre les chiffres en carré déjà posés, mais ne sait pas les recolorer : il y voit de simples images.
- **Point 5, planificateur en PowerPoint modifiable.** Une diapositive : le fond et le titre de chaque colonne, puis ses post-it, tous modifiables. Une page ancienne reçoit le même refus qu’avant ; une page neuve devant un serveur ancien aussi. Essais : `presentation-pptx-editable-endpoint`, `planner-pptx` ; fichier ouvert dans LibreOffice et regardé, pas dans PowerPoint.
  - **Limites** : le contour tireté ou pointillé d’une colonne devient plein, sans message. Une colonne écartée de la présentation, puis remise dans un planificateur inclus, part avec lui : il se présente d’un bloc, comme dans la présentation et les exports en image.
- **Point 6, importer.** La recherche trouve un type de fichier par son nom, son extension ou un mot voisin (« photo », « tableur », « schéma »). Entrée ouvre le premier résultat. Au doigt, le clavier de l’écran ne s’ouvre pas tout seul. Essai : `import-search`.
- **Contrôles des points 3 à 6.** Nouveaux essais et `icon-library` verts sous les trois moteurs ; sept parcours voisins verts sous Chromium. Suite produit : 3 374 réussis, 67 ignorés, 2 délais dépassés sur une machine chargée (`rolling-handover`, `one-person-load`), réussis une fois rejoués seuls. Relecture indépendante : rien de bloquant ni d’important.

## Reste à faire

- **Thèmes pour les textes.** Le fond d’un texte s’enregistre par une commande à part, un texte à la fois : un thème sur deux cents textes ferait deux cents envois et autant d’étapes, alors que l’historique en garde cinquante. Il faut d’abord une commande groupée côté serveur. Une sélection qui contient un texte ne propose donc pas de thème.
- **« Dernier éditeur » pour tous les types.** Rien n’est commencé. Le serveur n’accepte l’affichage permanent que pour les post-it, et ne garde la preuve de l’auteur que pour les post-it, textes, rectangles et ellipses. Il faut étendre cette preuve, le réglage enregistré et le dessin, puis vérifier chaque mode privé. C’est trop sensible pour la veille d’un gel : une erreur montrerait qui a écrit quoi.

## Décisions prises en autonomie

- **Listes écrites dans le texte (« • », « 1. »), styles rangés dans l’étape du plan** avec la version de la consigne. Autre option : une colonne de plus, exclue par le schéma. Une ancienne consigne dont les lignes commencent par « 1. » s’affiche donc en liste. Retour : retirer `marks` et `InstructionEditor`.
- **Édition dans le volet du plan**, pas dans une fenêtre comme Mural : le plan reste visible. Retour : ouvrir `OutlineInstruction` dans `Dialog`.
- **Catégories d’icônes chargées à l’approche**, pas toutes d’un coup : 2 600 dessins à l’ouverture ralentiraient un téléphone. Retour : remettre les sections repliables dans `IconBrowser`.
- **Colonnes du planificateur envoyées seulement à une page qui l’annonce** (`X-MonApp-Pptx-Planners`). Autre option : les envoyer à toutes, mais une page ancienne aurait fait une diapositive par colonne. Retour : retirer l’en-tête, le refus d’avant revient.
