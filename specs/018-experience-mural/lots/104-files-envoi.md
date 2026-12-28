# Lot 104 · T127 — Une écriture gardée n’efface plus le travail d’un autre

**But.** Version 1.0.4. Ce qu’une page garde pendant une coupure, une longue file ou après sa fermeture ne passe plus sur un travail plus récent, et ne se perd plus sans un mot. Suite de la garde d’« annuler » du [lot 100](100-version-1-0-3.md).

**État.** Livré le 28 décembre 2026 sur la branche commune, après « DÉGEL ».

## Résultat

| Point | Ce qui change | Essai, rouge avant |
|---|---|---|
| I31, D51 | Toute écriture perdue avec le droit de modifier se dit : place, couleur, trait, image, suppression | `held-writes` |
| I13 | La suppression annonce la révision vue. Un objet changé depuis est gardé, les autres partent, la page le dit. Un contenu qui a attendu suit la même règle | `held-writes`, `seen-writes.test` |
| I35 | Verrou posé après le geste : refus du serveur. Un verrou que l’auteur voyait n’arrête pas « Supprimer malgré le verrou » | `held-writes`, `seen-writes.test` |
| I37 | La file d’un onglet fermé est reprise aussitôt par un autre onglet du compte, sans passer sur un travail plus récent | `held-writes` |
| I20 | Listes de 96 écritures, une toutes les 270 ms, avec un reçu ou un refus pour chacune | `held-writes`, `seen-writes.test` |
| I36 | Plus de 600 objets avec une zone : le refus prévu s’affiche | `held-writes` |
| A52 | Hors ligne, Tab enregistre sur l’appareil et ouvre le post-it suivant | `held-writes` |
| Visiteur | Même règle pour un geste qui a attendu. Avant, sa suppression effaçait un texte récrit | `visitor-outage` |

## Mesures

- **1 000 objets** déplacés : 3,3 s, contre 14,6 s, Chromium, même essai. 5 000 objets : environ 14 s attendues d’après le rythme d’envoi, pas mesuré.
- **Arrêt du serveur** pendant quatre listes, sans poste, donc au pire : 146 ms au plus. Une autre personne écrit entre-temps en 3 ms, 108 au plus.

## Protocole, sans changement de schéma

- Champ facultatif `seen` (`server/seen-writes.mjs`) et message `op-list`. Le serveur les annonce par `seenWrites` et `operationLists` ; la page ne les envoie qu’à ce serveur.
- **Page en 1.0.3 et serveur neuf** : rien ne change pour elle, sans garde. **Page neuve et serveur en 1.0.3** : elle envoie comme avant.
- Le brouillon gardé sur l’appareil porte en plus la révision vue et une empreinte. Une page en 1.0.3 les ignore. Un brouillon écrit par une page en 1.0.3 part sans garde.

## Décisions prises en autonomie

- **Place, taille, couleur et style : décision du pilotage, 27 décembre 2026.** Une personne qui revient en ligne dans la même page garde le dernier mot, comme avant ; la garde y vaut pour les suppressions, le contenu et les verrous. Une file reprise d’un onglet fermé ou au rechargement est ancienne : la garde y vaut pour tout. La liste est dans `server/arranged-fields.mjs`.
- Un changement fait en direct n’annonce rien : à plusieurs sur le même objet, la dernière main gagne, comme avant. La garde vaut après 1,5 s d’attente, une reconnexion ou une réouverture. Une suppression l’annonce toujours.
- Journal relu sur 2 048 révisions au plus, borne déjà utilisée ailleurs. Au-delà, un objet que la page sait changé est gardé.
- Lot de zone, ou suppression dont le reste est mis en forme : si un objet a changé, rien ne part et la page le dit. En envoyer une partie casserait la zone ou perdrait la mise en forme à l’annulation. De même pour un geste de visiteur sur plusieurs objets.
- Listes de 96 au lieu de 200 : limite existante du serveur pour une transaction.

## Trouvé en chemin, déjà dans la 1.0.3

- **Grille : « Annuler » et « Rétablir » refusés à tort**. La garde du lot 100 prenait un post-it déplacé par le rangement de sa grille pour un objet changé par quelqu’un. `grid-note-return` avait deux rouges sur `3850382`. Le lot 100 en a corrigé un ; le dernier, « Rétablir » une suppression (ligne 84), l’est ici, en une ligne de `overtaken-step.ts`.
- **`access-matrix.test`** est rouge sur `3850382` : l’adresse `/api/visitors`, ajoutée par `952cb87f`, manque à la table. Laissé au lot 100.

## Contrôles

- Suite produit entière : 3 966 verts sur 4 031, 58 ignorés, 7 rouges : 5 écarts attendus, `access-matrix` ci-dessus, et `op-list` absent de la table des droits, ajouté puis rejoué vert.
- Trois moteurs, sept fichiers dont `held-writes`, `visitor-outage`, `grid-note-return` et `board` : verts. Une trentaine d’autres fichiers sous Chromium. Le passage complet reste à la CI.
- `board` et `table-fields-drafts` comparent l’écriture renvoyée sans le champ `seen`, vérifié à part. `canvas-selection-scale` est inchangé.

- **Après fusion avec la 1.0.3 publiée et les lots 101, 103 et 106** : la garde d’annulation du lot 100 est la seule gardée. Huit parcours sous les trois moteurs, neuf autres sous Chromium, essais serveur du lot, des droits et des pods : verts. `together-storm`, deux pods avec pannes, graines 4104 et 4105, vingt tours : sans défaut. La suite produit entière n’a pas été rejouée depuis la fusion.

## Relectures

Sécurité et produit, deux agents neufs, avant les corrections suivantes : une écriture de sa propre file désarmait la garde ; une zone de plus de 200 objets ne se supprimait plus ; journal relu trop souvent ; garde perdue si un autre envoi partait au milieu ; reconnexion qui faisait oublier un changement déjà reçu ; message partiel pour un lot abandonné en entier ; fausse annonce de perte. Tout est corrigé.

Troisième agent neuf, sur ces corrections et sur la décision du pilotage. Deux bloquants : la file d’un visiteur tournait en boucle après une suppression multiple gardée en partie ; dans une file reprise, un second geste sur le même objet passait la garde. Deux importants : une autre page du compte excusée à tort ; gestes de la page ouverte mêlés à une liste reprise. Deux mineurs. Tout est corrigé.

Quatrième agent neuf, sur ces six corrections. Un bloquant : un texte récrit puis supprimé hors ligne, page fermée, effaçait le texte d’une autre personne à la réouverture. Un important : le passage de gomme d’un visiteur pouvait laisser le trait et ses morceaux en double. Deux mineurs. Tout est corrigé, avec un essai rouge avant pour les deux premiers et pour les deux bloquants précédents ; **ces quatre dernières corrections n’ont pas été relues**.

Sans essai propre : reconnexion après un changement déjà reçu, envoi au milieu d’un autre, message du lot entier chez un membre, fausse annonce de perte, liste mêlée, post-it de grille chez un visiteur.

## Reste

- I31 : la perte d’un trait ou d’une image se dit, mais ils ne se rendent pas à copier.
- Une grande **suppression** part toujours par petits envois : seuls les changements de place, de taille, de couleur et de verrou passent en liste.
- La reprise d’onglet demande `navigator.locks`, donc HTTPS ; sinon la file attend une réouverture, comme avant.

## Pour les voisins

**Lot 106** : `server/live.mjs` gagne `receiveOperationList` et passe `seen` dans `writeApart`, `writeAlone` et les envois groupés. `desk-work.mjs` gagne `seenCommand`. Aucune attente ni file de poste n’est changée.
