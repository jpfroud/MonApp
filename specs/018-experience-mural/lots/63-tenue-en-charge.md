# Lot 63 · 120 éditeurs, longues séances et plantages de Firefox

**But.** Demande du propriétaire, 23 décembre 2026 : « Là je vais plus faire de recette, à toi de tester et continuer ». Tenir l’objectif du propriétaire : « au moins 120 éditeurs simultanés sur un même tableau », sur le code d’aujourd’hui et non sur les mesures anciennes de [product-recipe.md](../../../docs/quality/product-recipe.md). Tâche T78.

1. **Mesurer** avec les bancs existants (`pnpm test:load`, `pnpm test:browser-load`) : 120 éditeurs, 5 000 objets, direct des gestes et de la saisie allumé, connecteurs façonnés, visiteurs compris ; puis mode privé, vote et présentation suivie à 120. Relever latence p50, p95, p99, opérations perdues, mémoire, processeur du serveur, fluidité dans un navigateur témoin. Nommer la machine : une mesure d’ici ne vaut pas mesure sur l’OpenShift du propriétaire.
2. **Durée** : d’abord 5 minutes, puis une seule séance de 60 minutes quand le reste est corrigé. Mémoire du serveur et de la page stable, reconnexions, redémarrage du serveur en pleine séance.
3. **Corriger** ce qui dépasse 200 ms au p95 pour un geste vu chez l’autre, perd une opération ou fige un écran plus de 200 ms.
4. **Plantages de Firefox** (« Page crashed ») sous l’outil d’accessibilité : `administrators`, `application-administration`, `organization-guest-files`, `organization-space-colors`. Trouver ce qui les déclenche, par réduction de la page. Si le produit est en cause, corriger. Si c’est l’outil ou le navigateur d’essai, le prouver et garder le contrôle d’accessibilité par une autre voie ; ne retirer ni affaiblir aucun essai.

**Machine.** Quatre cœurs : ne pas lancer une charge en même temps qu’une suite navigateur, sinon les chiffres ne valent rien.

## Mesures

## Décisions prises en autonomie
