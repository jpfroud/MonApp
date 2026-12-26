# Police d’une sélection de textes et de formes

Le [parcours de Mural](https://support.mural.co/s/article/Update-text-formatting) propose la mise en forme d’une sélection. Cette tranche étend aux objets texte et formes natives le choix collectif de famille déjà disponible sur les post-it et les nœuds de carte mentale.

## Critères

- OF1 · La sélection de deux à 200 objets texte autonome, rectangle ou ellipse autorisés, même répartis entre ces familles, affiche **Format du texte** puis **Police**. Sans sérif, Sérif et Monospace s’appliquent à l’intégralité de chaque libellé. L’état « Mixte » signale des familles différentes. La police par défaut d’un libellé vide est conservée à la saisie suivante.
- OF2 · Seules les familles de caractères changent. Les textes, marques enrichies, listes, liens, positions, dimensions, silhouettes, rotations et autres propriétés restent inchangés. Les nœuds de carte mentale, copies liées, contrôles de prototype et groupes incomplets gardent leur propre périmètre.
- OF3 · Le changement est atomique, confirmé et annulable par un seul geste. Le serveur compare le texte et son format exact, le type, la génération, la géométrie, le parent, le groupe, les droits et la portée. Toute cible concurrente, protégée ou devenue incompatible fait échouer le lot entier. Le rejeu exact retrouve son reçu. Annuler et rétablir remettent les formats complets.
- OF4 · Sans la capacité propre, les lecteurs et éditeurs conservent leurs gestes individuels. Une ancienne version relit les styles persistés, refuse l’enveloppe inconnue et ne réinterprète pas les membres d’un lot comme des écritures individuelles. Les clients riches sans libellé de forme reçoivent uniquement les formats des objets texte. Aucune migration SQLite.

## Contrat

`objectRichFontBatches=1` est une capacité négociée avec compte épinglé, support des libellés de formes, listes et liens. L’enveloppe `op-batch-object-rich-font` porte une portée et des opérations de format sans modification d’objet (`patch: {}`). La garde `objectRichFont` capture la révision, le texte brut, les formats avant/après, la position, les dimensions, le parent, le groupe, le type de libellé, la silhouette et la rotation explicites ou implicites. Les formats privés des familles doivent correspondre à l’identique. La transaction et son empreinte sont dédiées à ce lot, séparées des journaux des post-it et des nœuds. La taille totale réversible est limitée à 512 Kio. Les ateliers privés, sous-groupes et présentations restent exclus.

La taille et les couleurs gardent leurs propres contrats d’apparence et de redimensionnement. Cette tranche ne modifie pas leur portée.

## Vérification

- 21/21 contrôles produit sous Node 24.22.3 dans `mind-map-style-selection.test.mjs`, dont la régression des familles des post-it et des nœuds. Les nouveaux cas comparent les textes et formes tournées ou vides, les marques, listes, liens, la projection historique sans formes, les groupes incomplets, les témoins géométriques falsifiés, les conflits de texte et de géométrie, le lecteur, l’atelier privé, 200 objets importés et le retour arrière.
- Le témoin historique exact `2c14539` partage le volume avec la nouvelle version, relit les familles créées, refuse la commande inconnue et la réutilisation de ses opérations comme éditions individuelles. Le retour courant retrouve le reçu et annule le lot. Les témoins précédents `55ff74e`, `b101c3d` et `c9f4ec7` continuent de passer.
- 18/18 parcours sur Chromium, Firefox et WebKit vérifient la sélection mixte, le choix au clavier, le retour de focus, la géométrie inchangée, les marques et la police du libellé vide après saisie, l’annulation/rétablissement et le repli sans la capacité. Les commandes collectives antérieures restent opérationnelles. TypeScript et Vite compilent.
