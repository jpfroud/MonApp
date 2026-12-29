# Proposition · Grouper et copier plus de 200 objets

Demandée par le pilotage, 29 décembre 2026. Rien n’est codé. Elle part des constats du lot 133, qui a porté la copie simple à 2 000 objets, puis retiré « Grouper ».

## Pourquoi l’envoi objet par objet ne convient pas

Relevé par le lot 133 en lisant le code, non rejoué : au-delà de 200 objets, les groupes partaient un par un, pendant près de trente secondes pour 2 000. Entre-temps, une autre personne pouvait grouper quelques-uns de ces objets et voir son groupe remplacé. Un refus isolé laissait un groupe à moitié fait, et un objet verrouillé passait hors lot.

## Grouper et dégrouper : une commande à part

- **Une demande** : le groupe voulu et, pour chaque objet, son identifiant, sa génération et **le groupe que la page voyait**. 2 000 objets au plus.
- **Tout ou rien** : si un seul objet a changé de groupe, est verrouillé, animé, lié ou couvert, rien n’est écrit et la page dit pourquoi. Mêmes contrôles que le lot actuel.
- **Annuler** : la même commande, qui attend le groupe posé et rend à chaque objet son groupe d’avant. Un objet regroupé depuis par quelqu’un d’autre fait refuser l’annulation, avec un message.
- **Lectures et écritures par ensemble**, dans un poste, à leur place dans la file du tableau. Le lot actuel met environ 0,6 ms par objet (200 : 124 à 128 ms, mesuré) ; à ce rythme, 2 000 prendraient plus d’une seconde. But : moins de 200 ms.
- Les autres pages reçoivent des modifications ordinaires : une page ouverte avant la mise à jour les comprend. La page n’emploie la commande que si le serveur l’annonce ; sinon, la limite de 200 reste.
- Une demande renvoyée rend son reçu, gardé dans la première opération, comme pour une pose de contenu.

## Copier avec grille, tableau ou mise en forme : la pose de contenu

`scene-placements` pose déjà ensemble objets, grilles, tableaux et mises en forme, dans un poste, et son annulation refuse ce que quelqu’un a modifié. Mieux vaut l’étendre qu’inventer un lot en plusieurs parties.

1. Écrire la pose par ensembles. Aujourd’hui, 180 objets prennent 225 à 325 ms.
2. Relever ensuite la borne à 600, puis 2 000 seulement si la mesure le permet.
3. Y ajouter ce qui manque pour une copie : croquis, conditions de prototype, et le contrôle de la révision copiée.
4. Couper reste à part : retirer l’original et poser la copie sont deux gestes. Garder 200 pour couper un contenu enrichi.

À revoir en même temps : 600 objets par zone, 200 traits par croquis, et un seul `wholeReturns.settle` par lot (lot 136).

## Ce qui prouvera que c’est bon

- Une autre personne groupe cinq des objets juste avant l’écriture : rien n’est écrit, son groupe reste.
- La même chose avant l’annulation : son groupe reste aussi.
- Un objet refusé parmi 2 000 : aucun n’est groupé.
- Réponse perdue puis renvoyée : un seul geste.
- 2 000 objets pendant qu’un autre compte écrit : aucun arrêt au-delà de 200 ms.

## Ordre et coût

Aucun changement de schéma ne paraît nécessaire ; à confirmer au premier essai. Commencer par « Grouper », qui ne dépend de rien d’autre, puis la pose par ensembles, puis la borne des copies. Relecture de sécurité pour chacun : verrous, étapes masquées, copies liées.

## État au 29 décembre 2026

- **Grouper et dissocier : fait**, de 2 à 600 objets (`op-batch-group`, `server/group-batch.mjs`), sans changement de schéma. Un serveur 1.0.5 reçoit l’ancien lot, jusqu’à 200 objets.
- **Coupure et rechargement** : jusqu’à 200 objets, un groupe non confirmé reste gardé, chiffré, avec le groupe que la page voyait. Au-delà, il se perd si la page se ferme avant l’envoi. Une page 1.0.5 ouverte sur le même appareil sait relire ce brouillon ; elle le renvoie par l’ancien lot, qui ne compare pas le groupe.
- **Borne à 600 et non 2 000, acceptée par le pilotage.** Pendant qu’un autre compte écrit, 600 objets arrêtent le service 0,2 s et 2 000 l’arrêtent 0,7 s, au-delà du but du lot. Le reste tient surtout aux déclencheurs et aux index, joués ligne par ligne. Une seule valeur à changer de chaque côté : `groupBatchLimit` et `groupMemberLimit`.
- **Pose par ensembles : faite** (`server/scene-placement-sets.mjs`), sans changement de schéma. À 180 post-it, un autre compte attend 88 à 96 ms au lieu de 128 à 146 pour la pose, 94 à 119 ms au lieu de 156 à 177 pour l’annulation (quatre passes, même machine). Zones et leur contenu, grilles, tableaux, cartes, images, mises en forme, cartes mentales et prototypes gardent le chemin d’un seul objet, comme tout tableau qui a une étape masquée ou, pour la pose, une personne aux outils limités.
- **Borne laissée à 200.** À 600 post-it, la pose retient les autres 0,24 à 0,43 s et l’annulation 0,17 à 0,22 s : les déclencheurs et les index, joués ligne par ligne, en prennent l’essentiel. **Rétablir** une pose annulée reste écrit objet par objet : 0,4 à 0,5 s à 180 objets (0,64 à 0,73 s avant), 1,7 à 2 s à 600.
- **Copie enrichie au-delà de 200 : non commencée.** Elle attend d’abord un rétablissement par ensembles.

### Relecture de sécurité de « Grouper »

Aucun bloquant. Un important corrigé, avec son essai : une zone qui a une étape préparée pouvait être groupée par le nouveau lot, alors que l’ancien la refuse. Le contenu préparé n’était pas montré.

Laissés :

- **Copies liées** : la commande suit la règle de l’ancien lot, qui les laisse grouper. La proposition prévoyait de les refuser ; cela aurait retiré un geste permis.
- Le débit se compte par liaison, pas par compte, comme pour les zones.
- Six cents objets inclinés s’écrivent un par un : durée non mesurée.
- Un objet supprimé puis recréé sous le même identifiant, dans le même groupe, est accepté, comme par l’ancien lot.

### Relecture de sécurité et contrôles de la pose

Aucun bloquant ni important. Deux mineurs corrigés : la pose suit la même règle de manche privée que les autres écritures, et `writeSceneOperation` renvoie aux écritures par ensembles. Laissés : la suppression par ensembles ne compare pas la génération en base, sans effet dans la transaction actuelle ; l’essai comparatif ne couvre ni les réactions, ni les commentaires de visiteurs, ni les refus.

**Copier plus de 200 objets avec grille, tableau ou mise en forme : reporté.** La pose de 600 objets arrête encore le service 0,24 à 0,43 s, et le rétablissement de 180 objets 0,4 à 0,5 s. Il faut d’abord raccourcir ces deux gestes.

**Un échec non expliqué.** Au premier passage navigateur, « les gestes faits sur un contenu se rétablissent après lui » a échoué au même instant sous les trois moteurs. Il a réussi ensuite douze fois sur douze dans les mêmes conditions et dix-huit fois sur dix-huit sur une machine surchargée. À surveiller en CI.

## Contrôles avant l’envoi

Sur l’ensemble réuni avec les lots 127, 138, 128, 130, 137 et 135 : types et compilation bons ; 4 215 essais produit réussis et cinq écarts attendus du pont ; 215 essais du service, plusieurs pods compris, réussis ; vingt-deux parcours Chromium, 304 réussis et un échec ; `large-selection`, `undo-order` et `content-library` réussis sous Firefox et WebKit.

L’échec, `workshop-ends` E56, existe déjà sur la branche sans ce lot (`55c1bf13`). Il apparaît à la fusion du lot 137 : `Canvas.tsx` y déplace la vue à l’ouverture de toute saisie, et le retour de la vue du lot 128, après la fermeture du clavier, ne se fait plus. Non corrigé ici.

Une épreuve de `pod-trials` a échoué une fois, avant cette réunion, pendant que des parcours navigateur chargeaient la machine ; seule, elle a réussi quatre fois sur quatre. Cause non établie.
