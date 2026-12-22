# Lot 13 · Une couleur par étiquette

**But.** Comme dans Mural ([référence, section 3](../reference-mural.md#3-barre-dobjet)), chaque étiquette a sa couleur, la même sur tout le tableau. Tâche T28. Après le lot 04, pour que la première préversion garde un retour simple à `856a63a`.

**Accord.** Le propriétaire a accepté le 22 décembre 2026 d’ajouter un champ aux données pour cela. Cet accord ne couvre ni une migration de données réelles, ni un déploiement.

- Écrire d’abord un plan court dans cette fiche : où ranger la couleur, compatibilité avec la préversion précédente pendant une bascule et après un retour, copies liées, exports, sauvegardes. Préférer un champ facultatif, absent des tableaux existants, sans réécrire leurs données.
- Une étiquette sans couleur garde son aspect actuel. Une préversion plus ancienne ignore le champ ou refuse clairement, sans l’effacer en silence.
- Choisir et changer la couleur depuis la liste des étiquettes, avec la palette commune, en une action annulable et visible aussitôt par les autres participants. Contraste du texte suffisant avec chaque couleur.
- Garder l’icône facultative livrée au lot 03 (`src/object-bar/TagPicker.tsx`). Dire si les limites de Mural (20 étiquettes par post-it, 25 caractères, 200 par tableau) peuvent être atteintes en même temps ; aujourd’hui 8 étiquettes de 32 caractères. Ne pas tronquer une étiquette existante.
- Tests produit : anciens tableaux, aller-retour entre versions, concurrence, annulation, export. Un parcours navigateur avec deux personnes. Relecture par `enterprise-reviewer`, données et compatibilité comprises.

**Résultat.** À remplir par la sous-session.
