# Lot 13 · Une couleur par étiquette

**But.** Comme dans Mural ([référence, section 3](../reference-mural.md#3-barre-dobjet)), chaque étiquette a sa couleur, la même sur tout le tableau. Tâche T28. Après le lot 04, pour que la première préversion garde un retour simple à `856a63a`.

**Accord.** Le propriétaire a accepté le 22 décembre 2026 d’ajouter un champ aux données pour cela. Cet accord ne couvre ni une migration de données réelles, ni un déploiement.

- Écrire d’abord un plan court dans cette fiche : où ranger la couleur, compatibilité avec la préversion précédente pendant une bascule et après un retour, copies liées, exports, sauvegardes. Préférer un champ facultatif, absent des tableaux existants, sans réécrire leurs données.
- Une étiquette sans couleur garde son aspect actuel. Une préversion plus ancienne ignore le champ ou refuse clairement, sans l’effacer en silence.
- Choisir et changer la couleur depuis la liste des étiquettes, avec la palette commune, en une action annulable et visible aussitôt par les autres participants. Contraste du texte suffisant avec chaque couleur.
- Garder l’icône facultative livrée au lot 03 (`src/object-bar/TagPicker.tsx`). Dire si les limites de Mural (20 étiquettes par post-it, 25 caractères, 200 par tableau) peuvent être atteintes en même temps ; aujourd’hui 8 étiquettes de 32 caractères. Ne pas tronquer une étiquette existante.
- Tests produit : anciens tableaux, aller-retour entre versions, concurrence, annulation, export. Un parcours navigateur avec deux personnes. Relecture par `enterprise-reviewer`, données et compatibilité comprises.

## Plan

Écrit le 22 décembre 2026, avant tout code, et corrigé après sa relecture. Dans Mural, une étiquette appartient au tableau : nom, icône et couleur communs à tous les post-it, conservée même quand plus aucun ne la porte, modifiée par ⋮ › Modifier puis Enregistrer ([page publique](https://support.mural.co/s/article/organize-sticky-notes-with-tags)).

**Où ranger la couleur.** Un registre par tableau, `{ version, tags: [{ label, color? }] }`, jamais sur le post-it, dont le champ `tags` reste une liste de libellés. Il occupe une ligne facultative de `board_objects`, sous l’identifiant réservé `:tags`, marquée `deleted = 1`. Aucune table ni colonne nouvelle. Aucun identifiant reçu d’un client ne peut la désigner (`identifier` exige une lettre ou un chiffre en tête) et les lectures d’objets filtrent `deleted = 0`. Un tableau existant n’a pas de registre ; la première étiquette créée ou colorée le crée, sans réécrire un seul post-it.

**Écriture.** L’opération `update` du post-it dont la liste est ouverte porte un champ facultatif `boardTags: { expected, next }`, deux listes d’étiquettes. Le serveur l’applique dans la transaction des libellés : créer, renommer et recolorer restent une seule action, annulée en échangeant les deux listes.

- Des deux côtés et changée : `expected` doit décrire l’étiquette en place, sinon refus `board_tags_changed`.
- Seulement dans `next` : ajoutée si elle n’existe pas ; sinon, la couleur en place est gardée.
- Seulement dans `expected` : retirée si plus aucun post-it ne la porte. Si quelqu’un vient de la modifier, un nouveau nom est refusé ; une suppression ou une annulation lui laisse son étiquette.
- Réunir deux étiquettes met celle qui reste des deux côtés : l’annulation ne peut pas l’effacer.
- Propriétaire et éditeurs, hors mode privé. 200 étiquettes par tableau.

Le serveur diffuse le registre (`board-tags`) avant l’opération. Drapeau `boardTags` du message `snapshot`. `boardTags` n’entre pas dans la signature de l’opération : la version précédente reconnaît ainsi une opération déjà enregistrée.

**Compatibilité avec la préversion précédente.**

| Cas | Effet |
|---|---|
| Ancien onglet, nouveau serveur | message et champ inconnus ignorés, aspect d’avant. Un post-it de 9 à 20 étiquettes s’y affiche, s’y déplace, s’y supprime et s’y rétablit. Un nom changé depuis cet onglet est sans couleur ; l’ancien reste dans la liste |
| Nouvel onglet, ancien serveur | sans drapeau, pas de choix de couleur, 8 étiquettes par post-it. Poser un nom seul, retirer une étiquette et annuler une pose passent. Une action qui donne une couleur jamais envoyée est abandonnée avec un message ; si c’est une annulation, l’étape quitte l’historique pour ne pas bloquer les précédentes |
| Modification envoyée, sans réponse, puis ancien serveur | renvoyée. Reconnue si elle était enregistrée ; sinon le nom est enregistré sans sa couleur |
| Brouillon retrouvé au rechargement, sur l’ancien serveur | envoyé : les noms sont enregistrés, sans leur couleur et sans message |
| Étiquette posée sans connexion | gardée dans le brouillon avec sa couleur, puis enregistrée. L’onglet précédent relit ce brouillon sans la couleur. Au-delà de 8 étiquettes sur le post-it, elle n’est gardée que tant que l’onglet reste ouvert |
| Retour arrière | registre ignoré et intact, couleurs retrouvées à la remise à niveau, sauf pour un nom changé entre-temps |
| Opération enregistrée puis renvoyée à l’ancienne version | reconnue, jamais annoncée comme refusée |
| Copie de tableau faite par l’ancienne version | sans couleurs, original intact |
| Archive d’un tableau dont la liste n’est pas vide, importée par l’ancienne version | refus clair ; les autres archives sont inchangées |
| Post-it de 9 à 20 étiquettes sous l’ancienne version | affiché, déplacé et copié avec son tableau. **Le supprimer est accepté, mais ni l’annulation ni « Récupérer » ne le rendent**, et sa copie de récupération expire après 30 minutes : contrôle et consigne dans le [guide d’exploitation](../../../docs/operations/runbook.md#rollback-with-sticky-notes-that-have-more-than-8-tags). Refusés sans rien effacer : changer ses étiquettes, le dupliquer, le coller, le couper, importer l’archive de son tableau, publier une version qui le montre, afficher une zone déjà publiée qui le contient |

**Copies.** Dupliquer un tableau et restaurer une version recopient le registre courant. L’archive native reçoit une clé facultative `stickyTags`. Les versions affichent les couleurs actuelles. Un visiteur ou une version publiée ne reçoit que les couleurs des étiquettes de ses post-it visibles. Les sauvegardes copient la base entière. Une copie liée ne reprend pas les étiquettes, comme avant.

**Écran.** Icône, nom, pastille de couleur, +, dans l’ordre de Mural ; palette commune ; la liste et le post-it montrent la même puce, encre noire ou blanche selon le contraste. Sans couleur, aspect actuel.

**Limites de Mural.** 25 caractères pour un nom nouveau, icône en plus ; un nom existant de 26 à 32 caractères reste entier. 20 étiquettes par post-it et 200 par tableau si le serveur annonce `boardTags`.

**Contrôles.** Anciens tableaux, aller-retour avec la version précédente, concurrence, annulation, archive, copies, visiteur, droits, mode privé ; un parcours à deux personnes ; écrans à 1440 et 390 px.

## Résultat

Développé le 22 décembre 2026. Code : `server/board-tag-rules.mjs`, `server/board-tags.mjs`, `src/board-tags.ts`, `src/sticky-tag-badge.ts`, `src/object-bar/TagControl.tsx`, `src/object-bar/TagPicker.tsx`, `src/CanvasHint.tsx` ; branchements dans `src/App.tsx` (`changeStickyTags`, `changeBoardTag`, `projectedBoardTags`).

- **Créer** : icône d’étiquette de la barre du post-it, puis icône, nom, pastille de couleur, « + » ou Entrée. La pastille ouvre la palette commune, avec « Sans couleur ».
- **Changer** : ⋮ › Modifier, puis l’icône, le nom ou la couleur, puis Enregistrer. Tous les post-it et tous les participants suivent aussitôt. Une seule annulation rend l’état d’avant.
- **Retirer** d’un post-it : cliquer l’étiquette, « − » sous la souris. Elle reste proposée. **Supprimer** : ⋮ › Supprimer, puis confirmer.
- **Voir** : la même puce de couleur sur le post-it, dans la liste, l’accueil, les versions et leur publication sur un site, le prototype, la consultation d’un diagramme, chez un visiteur, et dans les exports PNG, SVG, PDF et PowerPoint en images. L’archive et la copie d’un tableau gardent les couleurs.
- **Survoler** une puce du post-it montre son nom entier ; « +N » montre les autres étiquettes, avec leurs couleurs. Rien ne s’ouvre et rien n’est sélectionné. Vaut pour les lecteurs, les visiteurs et les versions.
- **Limites de Mural atteintes ensemble** : 20 étiquettes par post-it, 25 caractères, 200 par tableau.

**Contrôles réellement passés**, le 22 décembre 2026, branche commune fusionnée à `9c5e23df`, avec les rôles du lot 14 et les icônes du lot 21 :

- Types et construction. Suite produit : 2 309 tests, 2 249 réussis, aucun échec, 60 ignorés faute d’anciens paquets.
- Vraie version précédente (`42681b1f`), dans les deux sens : aller, retour, opération renvoyée, brouillon relu, archive ; et sa vraie page servie par le nouveau serveur, avec des post-it de 12 et 20 étiquettes, sans erreur. Ce test se lance à la main avec `CANEVIF_BOARD_TAGS_PREVIOUS=<ancienne version>/server/index.mjs` ; la CI n’a pas cette version et l’ignore.
- Navigateur, Chromium, ici : 15 fichiers, 125 parcours réussis, aucun échec (étiquettes, barres d’objet, réactions, accueil, bibliothèque de contenu, recherche, atelier privé). Juste avant, sur `769d47d3` : 42 fichiers, 325 réussis ; un échec, `sticky-clear.spec.mjs:164`, étranger à ce lot et corrigé depuis par l’intégration.
- Les trois moteurs, joués par la [CI sur `9c5e23df`](https://github.com/jpfroud/MonApp/actions/runs/51196717363) : aucun échec sous Chromium ni Firefox ; sous WebKit, les 57 parcours d’étiquettes et de réactions réussis. La [première passe](https://github.com/jpfroud/MonApp/actions/runs/51185469373) avait trouvé un défaut sous WebKit : Entrée, aussitôt après un refus, vidait le champ sans rien envoyer tant que le post-it n’était pas redessiné. Reproduit sous Chromium en retenant le dessin, puis corrigé.
- Plus tôt, sur `7e0a62cf` : 123 fichiers, 599 parcours réussis ; six échecs dans les palettes de post-it, présents sans ce lot et corrigés depuis par le lot 20. Sur `c36303d0` : 101 fichiers, 519 réussis, un échec, `private-workshop.spec.mjs:508` (le champ de texte ne s’ouvre pas après le toucher d’un visiteur). Machine chargée, il échoue 13 fois sur 24 avec ce lot et 13 fois sur 24 sur la branche commune seule. `prototype.spec.mjs:373` échoue une fois sur 24, dans le code d’avant ce lot aussi : « Chargement de l’écran… » reste affiché après « Recommencer ». Les deux sont à reprendre hors de ce lot.
- Nouveaux parcours, tous en échec avant leur correction : brouillon hors connexion, retour à la version précédente, refus d’un nom, clics rapides sur plusieurs post-it, même panneau fermé, panneau ouvert pendant un enregistrement, post-it à peine déplacés ou dupliqués, demande abandonnée après huit secondes, « Annuler » ou Échap avant l’envoi et après, refus une fois le panneau fermé, Entrée aussitôt après un refus, clic devenu impossible pendant l’appui, post-it pris dans un changement groupé, double-clic sur Enregistrer ou Supprimer, réponse reçue pendant qu’une autre étiquette est ouverte, survol d’un post-it tourné, couleurs du diagramme et du prototype.
- Guide d’exploitation : ses deux requêtes essayées sur une base réelle, avec des zones publiées de 8 et 12 étiquettes lues par l’ancienne version.
- Écrans regardés à 1440 et 390 px. Dessin de 1 000 post-it à trois étiquettes en couleur : 1 à 2 ms de plus par image.
- **Non rejoués ici : Firefox et WebKit.** Cet environnement n’autorise pas leur installation ; seule la CI les joue, après le push.

**Contre-lecture** (`enterprise-reviewer`). Le plan, avant le code : un point bloquant et six importants, tous traités. Le code, en quatre passages : aucun point bloquant ; trois importants et quatre mineurs, puis deux et six, puis cinq et quatre, puis aucun et huit, tous traités. Les corrections du dernier passage, courtes, n’ont pas été relues. Au passage, un défaut du lot 08 : la bulle des réactions restait ouverte après un passage à l’outil main (`src/StickyReactionNames.tsx`, une ligne, avec un parcours).

## Décisions prises en autonomie

22 décembre 2026. À revoir par le propriétaire si l’une d’elles ne convient pas.

1. **Une liste d’étiquettes par tableau, dans une ligne réservée de `board_objects`.** Autres options : la couleur recopiée sur chaque post-it ; une couleur cachée dans un champ existant ; une table. Raison : une seule couleur à changer, schéma inchangé et réservé au lot 14, tableaux existants intacts. Revenir en arrière : supprimer la ligne `:tags` rend l’aspect d’avant sans toucher aux noms ; le lot 14 peut la déplacer dans une table.
2. **La couleur voyage avec l’opération d’un post-it.** Autre option : un message à part. Raison : créer une étiquette en couleur reste une seule action annulable. Effet de bord : recolorer ajoute une « modification » à l’activité du post-it ouvert, et un visiteur qui venait de changer les étiquettes de ce post-it ne peut plus annuler son geste.
3. **Ce que quelqu’un d’autre vient de choisir n’est jamais effacé.** Autre option : la dernière action l’emporte. Raison : règle déjà suivie pour les textes et les étiquettes. Revenir en arrière : `changeBoardTags`.
4. **Une étiquette retirée de tous les post-it reste proposée**, comme dans Mural. Avant, elle disparaissait. Son nom suit donc les copies et l’archive du tableau, et ses membres le lisent dans la liste, jusqu’à « Supprimer ». Revenir en arrière : ne plus l’inscrire au retrait (`registersTag`).
5. **Sans couleur au départ, et « Sans couleur » dans la palette.** Mural ne documente pas sa couleur par défaut. Raison : les étiquettes existantes et nouvelles se ressemblent tant que personne ne choisit. Revenir en arrière : une couleur initiale dans `TagPicker`.
6. **Palette commune de Canevif et couleurs personnelles.** Mural ne documente pas la sienne. Raison : la fiche demande la palette commune.
7. **Puces à la largeur du nom sur le post-it, puis « +N ».** Mural ne documente ni l’affichage de plusieurs étiquettes ni le débordement. Le bandeau garde sa hauteur : aucun texte ne bouge. Un trait léger détache une puce de la couleur de son post-it. De loin, la puce garde sa couleur sans son nom. Un post-it sans étiquette en couleur garde exactement son aspect.
8. **Encre noire ou blanche, calculée.** Autre option : une encre choisie à la main. Raison : contraste d’au moins 4,5 sur toute couleur, personnelle comprise.
9. **Les trois limites de Mural à la fois** : 25 caractères, 20 par post-it, 200 par tableau. Aucun nom existant n’est coupé ; un nom plus long reste modifiable à sa longueur. Autre option : en rester à 8 par post-it pour une livraison, puis passer à 20 une fois l’ancienne version hors service. Contrepartie de ce choix : la dernière ligne du tableau de compatibilité, à peser avant un retour arrière. Revenir en arrière : `historicalNoteTagLimit` partout, sans donnée à changer.
10. **Mode privé.** La liste d’étiquettes n’y est pas proposée, comme dans Mural. Les propriétés d’un post-it commun acceptent encore un nom, comme avant, sans l’ajouter à la liste du tableau : rien n’y révèle ce que quelqu’un prépare. Annuler une création d’avant la manche attend sa fin.
11. **Présentation partagée et sous-groupes.** Poser une étiquette reste possible ; changer un nom porté par plusieurs post-it reste refusé, comme tout réglage groupé.
12. **Réunir deux étiquettes** : celle qui existait garde son nom et sa couleur, sauf si une autre couleur vient d’être choisie dans le formulaire.
13. **Menu ⋮ « Modifier » ou « Supprimer »**, comme dans Mural ; le lot 03 ouvrait tout de suite le formulaire. Sous la souris, un « − » remplace la coche d’une étiquette posée.

14. **Bulle de survol**, d’après la [note de Mural du 24 novembre 2026](https://www.mural.co/blog/product-release-notes) : « Hover over reactions, tags, and task statuses to view details ». Mural n’en montre pas l’aspect ; elle reprend ici les puces de la liste. Autre option : l’infobulle du navigateur, lente et sans couleur. Au clavier et au doigt, les noms entiers se lisent dans la liste de la barre ou dans les propriétés, là où elles existent (voir les écarts). Revenir en arrière : retirer `CanvasHint` de `src/Canvas.tsx`.

**Écarts qui restent**

- Le survol d’un état de tâche, cité par la même note de Mural, reste à faire hors de ce lot : `hintAt` dans `src/Canvas.tsx` peut l’ajouter à la même bulle. Celui d’une réaction est livré par le lot 08.
- Renommer ou supprimer reste refusé si plus de 200 post-it la portent, ou si l’un d’eux est verrouillé, lié, transparent ou hors du tableau. Changer sa seule couleur n’a pas cette limite.
- « Regrouper par étiquette » s’arrête à 8 étiquettes distinctes : un post-it qui en porte plus n’y entre pas.
- Coller dans un autre tableau emporte les noms, pas les couleurs (zone du lot 16).
- Une version d’avant un changement de nom montre l’ancien nom sans couleur.
- Chez un visiteur contributeur, la liste à choisir reste en texte, sans couleur (zone du lot 11).
- Un visiteur en lecture seule et l’aperçu d’une version ne montrent un nom abrégé en entier qu’à la souris : ils n’ont ni barre ni propriétés.
- L’intégration d’un tableau en direct, désactivée par défaut, ne montre aucune étiquette, comme avant.
- Dans la barre du post-it, le champ se vide dès Entrée et un refus rend le nom saisi. Dans ses propriétés, il attend encore la réponse, comme avant.
- Le PowerPoint modifiable et les exports de texte n’ont pas de puces : le premier n’a jamais porté les étiquettes, les autres donnent leur nom.
- La page d’aide de Mural ne dit rien de la palette, de la couleur par défaut ni de l’affichage de plusieurs étiquettes : à comparer par le propriétaire avec un vrai mural.
