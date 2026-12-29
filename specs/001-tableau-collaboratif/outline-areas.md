# Présenter une sélection dans une seule zone

Le clic droit dans [le plan de Mural](https://support.mural.co/s/article/add-content-to-a-mural-s-outline) donne à une zone une étape que l’on peut cadrer, renommer, déplacer et retirer indépendamment de ses objets. Dans Canevif, la sélection peut déjà être entourée d’une [zone parente](parent-area.md). Sa création reste explicite avec aperçu car elle affecte la séquence des cadres et les exports. Une fois la zone sélectionnée, le même menu que pour un post-it permet de l’ajouter au plan. Aucun changement de la séquence en épinglant le cadre.

## Parcours et contrôles

- **PZ1** Depuis le clic droit ou le menu clavier d’un cadre libre racine visible, l’éditeur peut ajouter un repère de type `frame` puis le retrouver dans la liste et les tuiles après reconnexion. Reprendre le titre du cadre ou « Zone sans titre » tant que le repère n’a pas son propre titre. L’ajout répété reste sans effet.
- **PZ2** Le clic d’un lecteur ou la validation au clavier cadre la position actuelle de la zone. La sélection représente toute sa surface. On peut réordonner, donner un titre et une consigne, ou retirer le repère sans altérer la zone ni son contenu. La diffusion partagée d’un repère de zone sera une étape distincte. Aucune commande ne le traite comme un post-it.
- **PZ3** Même contrôle d’accès, de classification, d’atelier, de révision et de génération que les autres repères. Exclure les grilles, copies liées, objets cachés, zones imbriquées et prototypes. Une zone différente recréée sous le même identifiant ne récupère pas l’ancien repère. Depuis la 1.0.6 (lot 136), la même zone remise par Ctrl+Z ou par le journal, dans les trente minutes, retrouve son repère, son rang, son titre et sa consigne, masquée si elle l’était. Empêcher l’annulation de la création d’une zone référencée tant que son repère existe.
- **PZ4** Négocier `presentationOutlineFrames=1` avec la capacité du même nom et avec les paragraphes. HTTP `X-Canevif-Outline-Frames: 1` exige les paragraphes. La réponse expose `framesSupported: true` et les repères de zone uniquement dans cette projection, y compris pour les versions et consignes. Un client ancien conserve les repères qu’il ne voit pas. Les écritures SQL des anciens binaires sont refusées sur les plans contenant des zones grâce à un témoin transactionnel dédié, y compris en cas de retour arrière. Aucun changement des droits ni des données existantes.

## Revues et preuves

La revue du plan a identifié la compatibilité des projections et le retour arrière comme points bloquants. Vérifier en SQLite, via HTTP et dans les navigateurs la lecture croisée, les écritures concurrentes, la protection des consignes et les opérations sur les zones.

- [x] PZ1 à PZ4 · Service et retour arrière.
- [x] PZ1 à PZ4 · Gestes, cadrage local et refus.
- [x] Relecture indépendante.

La protection PZ3 concerne l’annulation du regroupement qui crée la zone. La suppression ordinaire et l’annulation du dessin d’un cadre autonome restent des suppressions. Les tuiles montrent les silhouettes des 200 premiers enfants directs admissibles. Les zones de surface nulle et les réponses anciennes reçues après la restauration d’un cadre sont exclues.
