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

## Décisions prises en autonomie
