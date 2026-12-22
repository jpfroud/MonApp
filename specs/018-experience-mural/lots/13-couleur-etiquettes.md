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
| Ancien onglet, nouveau serveur | message et champ inconnus ignorés, aspect d’avant. Un nom changé depuis cet onglet est sans couleur ; l’ancien reste dans la liste |
| Nouvel onglet, ancien serveur | sans drapeau, pas de choix de couleur, 8 étiquettes par post-it. Une couleur encore en attente est refusée avec un message |
| Retour arrière | registre ignoré et intact, couleurs retrouvées à la remise à niveau, sauf pour un nom changé entre-temps |
| Opération enregistrée puis renvoyée à l’ancienne version | reconnue, jamais annoncée comme refusée |
| Copie de tableau faite par l’ancienne version | sans couleurs, original intact |
| Archive d’un tableau dont la liste n’est pas vide, importée par l’ancienne version | refus clair ; les autres archives sont inchangées |
| Post-it de 9 à 20 étiquettes sous l’ancienne version | affiché, déplacé et copié avec son tableau, rien d’effacé. Refusés jusqu’à la remise à niveau : changer ses étiquettes, le couper, le supprimer avec d’autres, importer son archive, publier une version qui le montre |

**Copies.** Dupliquer un tableau et restaurer une version recopient le registre courant. L’archive native reçoit une clé facultative `stickyTags`. Les versions affichent les couleurs actuelles. Un visiteur ou une intégration ne reçoit que les couleurs des étiquettes de ses post-it visibles. Les sauvegardes copient la base entière. Une copie liée ne reprend pas les étiquettes, comme avant.

**Écran.** Icône, nom, pastille de couleur, +, dans l’ordre de Mural ; palette commune ; la liste et le post-it montrent la même puce, encre noire ou blanche selon le contraste. Sans couleur, aspect actuel.

**Limites de Mural.** 25 caractères pour un nom nouveau, icône en plus ; un nom existant de 26 à 32 caractères reste entier. 20 étiquettes par post-it et 200 par tableau si le serveur annonce `boardTags`.

**Contrôles.** Anciens tableaux, aller-retour avec la version précédente, concurrence, annulation, archive, copies, visiteur, droits, mode privé ; un parcours à deux personnes ; écrans à 1440 et 390 px.

## Résultat

En cours.

## Décisions prises en autonomie

22 décembre 2026. À revoir par le propriétaire si l’une d’elles ne convient pas.

1. **Une liste d’étiquettes par tableau, dans une ligne réservée de `board_objects`.** Autres options : la couleur recopiée sur chaque post-it ; une couleur cachée dans un champ existant ; une table. Raison : une seule couleur à changer, schéma inchangé et réservé au lot 14, tableaux existants intacts. Revenir en arrière : supprimer la ligne `:tags` rend l’aspect d’avant sans toucher aux noms ; le lot 14 peut la déplacer dans une table.
2. **La couleur voyage avec l’opération d’un post-it.** Autre option : un message à part. Raison : créer une étiquette en couleur reste une seule action annulable. Effet de bord : recolorer ajoute une « modification » à l’activité du post-it ouvert, et un visiteur qui venait de changer les étiquettes de ce post-it ne peut plus annuler son geste.
3. **Ce que quelqu’un d’autre vient de choisir n’est jamais effacé.** Autre option : la dernière action l’emporte. Raison : règle déjà suivie pour les textes et les étiquettes. Revenir en arrière : `changeBoardTags`.
4. **Une étiquette retirée de tous les post-it reste proposée**, comme dans Mural. Avant, elle disparaissait. Son nom suit donc les copies et l’archive du tableau, et ses membres le lisent dans la liste, jusqu’à « Supprimer ». Revenir en arrière : ne plus l’inscrire au retrait (`registersTag`).
5. **Sans couleur au départ, et « Sans couleur » dans la palette.** Mural ne documente pas sa couleur par défaut. Raison : les étiquettes existantes et nouvelles se ressemblent tant que personne ne choisit. Revenir en arrière : une couleur initiale dans `TagPicker`.
6. **Palette commune de Canevif et couleurs personnelles.** Mural ne documente pas la sienne. Raison : la fiche demande la palette commune.
7. **Puces à la largeur du nom sur le post-it, puis « +N ».** Mural ne documente ni l’affichage de plusieurs étiquettes ni le débordement. Le bandeau garde sa hauteur : aucun texte ne bouge. Un post-it sans étiquette en couleur garde exactement son aspect.
8. **Encre noire ou blanche, calculée.** Autre option : une encre choisie à la main. Raison : contraste d’au moins 4,5 sur toute couleur, personnelle comprise.
9. **Les trois limites de Mural à la fois** : 25 caractères, 20 par post-it, 200 par tableau. Aucun nom existant n’est coupé ; un nom plus long reste modifiable à sa longueur. Contrepartie : la dernière ligne du tableau de compatibilité. Revenir en arrière : `historicalNoteTagLimit` partout, sans donnée à changer.
10. **Mode privé.** Une étiquette s’y pose encore, sans couleur et sans entrer dans la liste ; la liste ne change qu’après. Raison : rien n’y révèle ce que quelqu’un prépare. Annuler une création d’avant la manche attend sa fin.
11. **Présentation partagée et sous-groupes.** Poser une étiquette reste possible ; changer un nom porté par plusieurs post-it reste refusé, comme tout réglage groupé.
12. **Réunir deux étiquettes** : celle qui existait garde son nom et sa couleur, sauf si une autre couleur vient d’être choisie dans le formulaire.
13. **Menu ⋮ « Modifier » ou « Supprimer »**, comme dans Mural ; le lot 03 ouvrait tout de suite le formulaire. Sous la souris, un « − » remplace la coche d’une étiquette posée.

**Écarts qui restent**

- Renommer ou supprimer reste refusé si plus de 200 post-it la portent, ou si l’un d’eux est verrouillé, lié, transparent ou hors du tableau. Changer sa seule couleur n’a pas cette limite.
- « Regrouper par étiquette » s’arrête à 8 étiquettes distinctes : un post-it qui en porte plus n’y entre pas.
- Coller dans un autre tableau emporte les noms, pas les couleurs (zone du lot 16).
- Une version d’avant un changement de nom montre l’ancien nom sans couleur.
- Chez un visiteur contributeur, la liste à choisir reste en texte, sans couleur (zone du lot 11).
- La page d’aide de Mural ne dit rien de la palette, de la couleur par défaut ni de l’affichage de plusieurs étiquettes : à comparer par le propriétaire avec un vrai mural.
