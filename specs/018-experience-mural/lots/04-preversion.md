# Lot 04 · Première préversion de la nouvelle expérience

**But.** Donner au propriétaire une préversion à essayer sur son OpenShift. Après les lots 01, 02 et 03.

- Commencer par la fin du [lot 03, point 7](03-objets.md) : regarder à l’écran et corriger ce que sa section « Reste à faire » énumère, puis cocher T26. Vérifier aussi la légende d’image dans l’export PowerPoint modifiable.
- Fusionner `origin/codex/monapp-apercu` dans la branche en gardant le contenu de la v3 ; conflits attendus dans `README.md` et `openshift/apercu-local.md` seulement. Conserver le lien « Essayer sur OpenShift Local ». La CI hébergée se déclenchera alors sur la PR. Refusés le 21 décembre avant de démarrer, ses jobs sont de nouveau acceptés depuis le 22 : le [lancement 50739586087](https://github.com/jpfroud/MonApp/actions/runs/50739586087) rejoue `856a63a`, lire son résultat.
- Rejouer la suite produit et les parcours sur Chromium, Firefox et WebKit, image construite, scans et transitions de bascule selon `docs/operations/rolling.md`. Le banc de qualification est dans le dépôt privé de passation, `docs/handoff/qualification/` : le lire, ne pas recopier son historique.
- Publier sur ce dépôt : étiquette `recette-canevif-<sha7>`, branche source `codex/canevif-essai-<sha7>`, image ZIP, guide de bascule, SBOM, SHA-256. Modèle : `recette-canevif-856a63a`.
- Le guide dit ce qui change à l’écran, les limites de bascule de la [carte du code](../carte-du-code.md#limites-pendant-une-bascule) et ce qui n’est pas encore aligné sur Mural. Aucune option désactivée par défaut n’est activée.

**Résultat.** À remplir par la sous-session.
