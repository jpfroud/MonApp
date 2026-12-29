# Lot 136 · T155 — Après « Annuler », un objet revient entier (1.0.6)

**But.** Un objet supprimé puis remis par Ctrl+Z ou par le journal retrouve ce qui lui était lié. Ensuite, les constats laissés par les lots [112](112-annuler.md) et [126](126-annuler-fin.md). Une seule garde, une seule mécanique.

**État.** Parties 1 et 2 enregistrées en local et relues six fois. Envoyées avec la 1.0.6.

## Partie 1 : la racine commune

`server/whole-return.mjs`, appelé par `writeSceneOperation` : la seule règle qui dit si un objet revient vraiment. Contenu égal à la copie de secours, gardée trente minutes ; place, taille, plan, zone, groupe et verrou ne comptent pas. Un autre contenu sous le même identifiant ne retrouve rien (TM-029).

| Numéros | Ce qui revient |
|---|---|
| G56 | Le fond d’un texte ; la page l’apprend dans le même message |
| G77 | La vue partagée d’un tableau de cellules |
| C6, E28, G47 | L’étape du plan à son rang, masquée si elle l’était, son titre et sa consigne |
| G47 | Les notes du présentateur, à chacun la sienne |
| G24, G29 | L’original d’une image recadrée ; ses recadrages s’annulent et se rétablissent encore |
| G53 | Un recadrage s’annule après un déplacement défait : l’état réel est comparé |
| G39, G43 | Le lien d’une copie, que la copie ou l’original ait été supprimé |

- **Sans schéma.** Ce qu’un déclencheur efface (original, titre, consigne) est réécrit dans sa table sous l’ancienne création, où aucune lecture ne le trouve. Il part avec la copie de secours : expiration, éviction, archivage, et une passe toutes les cinq minutes.
- **Grille coupée.** Son contenu revient par le reçu de la coupe, sans copie de secours. Une ligne `:cut:` de `board_objects`, cachée comme `:hold:`, dit alors qu’un objet est attendu, et jusqu’à quand. Retour impossible après trente minutes, effacement cinq minutes plus tard au plus.
- **1.0.5 et 1.0.4 sur la même base** : elles ignorent ces lignes, et leurs déclencheurs les effacent au retour de l’objet.
- **Droits** : aucun n’est donné ni gardé ici. Chaque lecture vérifie les siens.
- **Pas repris** : « Remplacer l’image » puis Ctrl+Z ne rend pas l’original (G29, second cas) : l’effacement est voulu quand l’image est remplacée. Réactions d’un post-it et suggestions d’un document : effacement voulu, voir G76.

Essais qui fixaient la perte, réécrits : étapes et consignes du plan, notes du présentateur, vue partagée, fonds de textes, recadrage, étapes masquées, présentation commune.

### Relecture de sécurité

Un agent neuf : aucun bloquant, un important, sept mineurs, tous corrigés.

- **Important** : un éditeur qui n’anime pas remettait au plan une étape que l’animatrice avait retirée en supprimant l’objet ; de même pour un lien ou une vue. Ils ne reviennent que par la personne qui a supprimé, ou par quelqu’un qui pourrait les refaire. L’objet, lui, revient toujours.
- **Mineurs** : écritures qui attendaient tous les tableaux, plan de 10 000 étapes lent, ménage fait une seule fois par processus, recadrage d’une vie antérieure, fond remis par un visiteur non annoncé, TM-029 à jour.
- **Gel** : il ne prolonge pas les trente minutes, comme pour la copie de secours.

## Partie 2

Reproduit avant correction, sauf mention.

| Numéros | Ce qui change | Essai |
|---|---|---|
| C13, C52 | Une colonne de planificateur dupliquée ou collée s’annule : la place et les étiquettes rangées par le serveur ne sont pas un changement | `planner-undo` |
| C45 | Une note reprise retrouve l’étiquette que la colonne avait retirée | `planner-undo` |
| C8 | Deux planificateurs côte à côte gardent leurs colonnes | `planner-undo` |
| A50 | Une série privée s’annule et se rétablit d’un coup | `private-undo` |
| C47 | En mode privé, le dernier geste se défait le premier, commun ou privé ; « Rétablir » dans l’ordre inverse | `private-undo` |
| C79 | La copie d’une grille, supprimée puis remise, s’annule encore | `undo-rest` |
| B35 | Une forme sans fond ni texte laisse cliquer ce qu’elle entoure ; elle se prend par son bord, ou une fois choisie | `undo-rest` |
| G52 | Une grille récupérée par le journal garde l’ordre de ses post-it | `undo-rest` |
| B24 | Dans un champ, coller une image ou un post-it vide du tableau ne tape plus « Sélection Canevif » ; un message l’explique | `undo-rest` |
| B42 | Couper un texte en gras puis coller aussitôt recolle ce texte | `undo-rest` |
| B51 | Un post-it coupé de la dernière rangée, recollé sans bouger, revient dans sa grille | `undo-rest` |
| C53 | Une grille choisie avec d’autres objets se déplace avec eux, et l’ensemble s’annule | `undo-rest` |
| A68 | « Changer de type » et « Tout remplacer » s’annulent même si quelqu’un a supprimé ou récrit un des objets ; le sien reste | `undo-rest`, `find-replace` |
| G76 | Supprimer un document dit combien de suggestions en attente s’effacent | `document-suggestions.test` |
| I31 | Un trait ou une image refusé après une coupure se copie, pour le coller ailleurs | `held-writes` |

- **C33, non reproduit** : la largeur des colonnes revient. Essai gardé, sans correction.
- **Nœud de carte mentale déplacé puis rangé par quelqu’un** : déjà corrigé par le lot 112, essai d’`undo-keeps-others` vert.
- **Trouvé en chemin** : le plan ouvert ne montrait pas l’étape revenue sans recharger. Corrigé, `whole-return.spec`.

### Seconde relecture

Un agent neuf, sur la partie 2 et les corrections de sécurité : aucun bloquant, six importants, douze mineurs. Les corrections de sécurité tiennent d’après sa lecture.

| Important | Suite |
|---|---|
| Après une reconnexion, annuler un changement de type perdait l’étape | Corrigé, essai `undo-rest` |
| « Confirmer la conversion » ne confirmait plus une annulation | Corrigé, **sans essai** |
| Deux Ctrl+Z rapides en mode privé sautaient le geste privé | Corrigé, essai `private-undo` |
| Colonne dupliquée dont les étiquettes changent à la pose | Corrigé, essai `planner-undo` |
| Bandeau « pas enregistré » montré à un éditeur pendant un vote | Corrigé, **sans essai** |
| Couper une **grille** puis annuler ne rend pas les étapes de ses post-it | Corrigé ensuite, avec le fond des textes et la consigne : `whole-return.spec`, `grid-area-clipboard-runtime` |

### Troisième relecture, sur ces corrections

Un agent neuf : aucun bloquant, trois importants, deux mineurs, tous corrigés.

- Un objet seulement **déplacé** par quelqu’un faisait perdre l’annulation d’un changement de type, coupure comprise : `undo-rest`.
- Mode privé, réponses lentes : un geste commun encore en route n’était pas compté, une annulation en route l’était deux fois : `private-undo`.
- Étiquettes comparées sans la casse (`planner-undo`) ; collage par le menu du navigateur (**sans essai**).

### Quatrième relecture, sur ces cinq corrections et la grille coupée

Un agent neuf : aucun bloquant, un important, trois mineurs, tous corrigés.

- **Important** : après une reconnexion, un objet déplacé par quelqu’un **avant** le changement de type restait converti. Voir la cinquième relecture : `undo-rest`.
- Croquis dans une grille coupée : son étape perdait sa consigne (`grid-area-clipboard-runtime`).
- Une ligne `:cut:` oubliée effaçait, à l’archivage, la consigne d’un objet présent (`whole-return.test`).
- TM-029 ne parlait pas de la grille coupée.

**Mesure** : grille de 199 post-it, coupée puis annulée. Le plan est maintenant écrit une fois par lot.

| Contenu | Couper | Annuler, avant | Annuler, après |
|---|---:|---:|---:|
| Hors du plan | 0,3 s | 1,5 s | 1,5 s |
| Tous au plan | 0,3 s | non mesuré | 2,1 s |
| Tous au plan, chacun avec sa consigne | 0,7 s | 5,0 s | 3,7 s |

Pendant ce temps, seul ce tableau attend.

### Cinquième relecture, sur ces corrections

Un agent neuf : aucun bloquant, deux importants, un mineur, tous sur « Changer de type » après une coupure, reproduits puis corrigés.

- Un objet mis au premier plan par un autre pendant la coupure empêchait tout le lot de revenir.
- Une conversion confirmée après la coupure passait pour l’écriture d’un autre, et son annulation se perdait.
- **Cause commune** : la page devinait qui avait changé quoi. Le serveur nomme maintenant les objets qu’il refuse (`objectIds`), sans rien écrire, et la page redemande les autres. Un serveur en 1.0.5 ne les nomme pas : tout le lot est alors refusé, comme avant.
- Essai ajouté : trois étapes remises d’un seul coup, dont une masquée ; puis par un éditeur qui n’anime pas (`whole-return.test`).

Un second agent a relu ce changement : aucun bloquant, un important, corrigé. Un objet **groupé** par un autre faisait encore perdre toute l’étape (`undo-rest`). Au rétablissement, un post-it qui a reçu une réaction est maintenant laissé seul (`object-conversion.test`).

**Trouvé par la suite entière**, puis corrigé :

- Le ménage de ce que les objets supprimés laissent ouvrait une écriture toutes les cinq minutes, même sans rien à effacer. Elle attendait derrière tout tableau occupé, et le service avec elle (`desks`). Il lit d’abord, et n’écrit que s’il y a quelque chose.
- `grid-area-removals` fixait l’ancien ordre des post-it récupérés un par un ; il attend maintenant leur ordre d’avant (G52).

- **Voulu** : si un des objets est verrouillé, l’étape entière attend le déverrouillage.
- **Sans essai** : une réponse perdue juste après un refus partiel, puis « Confirmer la conversion ». Lu et jugé correct par l’agent.

Laissé, mineur : un nouveau geste ne vide pas l’autre pile de « Rétablir » en mode privé ; une coupe en attente garde l’ancien texte si quelqu’un le récrit au même instant ; pendant une mise à jour pod par pod, l’annulation d’un dépôt dans un planificateur peut être refusée par un pod en 1.0.5.

## Contrôles

| Contrôle | Résultat |
|---|---|
| Suite produit entière, sur la version finale fusionnée avec la 1.0.5 | 4 280 essais : 4 216 verts, 58 sautés, 5 écarts attendus, 1 rouge (`pods`), vert rejoué seul (22 sur 22) |
| Neuf parcours du lot, trois moteurs, même version | 91 sur 91 sous chacun |
| Sept parcours de frappe voisins, trois moteurs, avant la dernière fusion | 76 sur 76 sous chacun |
| Banc « annuler sans cesse », graines neuves, Chromium | 13601 à 13608 : aucun défaut. 13611 à 13618 : un défaut, graine 13612, voir dessous. Après sa correction : 13621 à 13624, et 13612 six fois, aucun défaut ; le moment exact ne s’y est pas reproduit, ce sont les essais dédiés qui le couvrent |
| Après la fusion du lot 122, avant l’envoi | 290 essais serveur touchés : 281 verts, 8 sautés, 1 écart attendu ; treize parcours, 132 sur 132 sous chacun des trois moteurs ; banc, graines 13631 à 13634, aucun défaut. **La suite entière n’a pas été rejouée depuis la correction 13303** |
| Écrans à 1440 et 390 px | Texte rendu à un membre et à un visiteur, avis d’une conversion annulée en partie : rien ne déborde ni ne se chevauche |

**Lettres perdues, trouvées par le banc (graine 13612), antérieures au lot, corrigées à la demande du pilotage.** Quelqu’un supprime ou verrouille un objet pendant qu’une autre personne l’ouvre ou y écrit : le champ se ferme, et les lettres suivantes tombaient dans le vide ou servaient de raccourcis. Elles rejoignent maintenant le texte rendu, jusqu’à une pause d’une seconde et demie : « Texte non ajouté » pour un membre, « Texte non enregistré » pour un visiteur. Si la personne retire elle-même l’objet (Ctrl+Z), la lettre suivante reste un raccourci.

- Essais : `typed-on-removed`, rouges avant pour treize cas : champ juste ouvert, clic dedans, saut de ligne, tout le texte choisi, pause de deux secondes, première lettre sur un objet choisi, texte annulé dans le champ, gras à la souris, « Modifier le texte », carte, ligne, visiteur avant et après sa première lettre.
- Deux relectures neuves : aucun bloquant, cinq importants, tous corrigés. Les toutes dernières corrections (champ ouvert par Tab ou par un menu, bouton de mise en forme) n’ont pas été relues.
- **Limites** : au clavier d’écran, en dictée ou avec un accent composé, la suite tapée après la fermeture peut encore manquer. Page fermée dans la seconde et demie : cette suite n’est pas gardée. Pas essayé sur un vrai téléphone.

**Annulation refusée après un geste défait (graine 13303), antérieure au lot, corrigée à la demande du pilotage.** Un post-it surligné est dupliqué, vidé, puis le vidage annulé : annuler la duplication était refusé, « Le texte ou sa mise en forme a changé ». Le geste défait laissait des champs vides (`tags: []`, `linkUrl: null`), et la comparaison à la lettre y voyait un changement. `objectSignature` (`server/validation.mjs`) les tient pour absents, sauf `mindMapParentId`, où `null` désigne une racine. Seconde cause, même refus : un post-it supprimé puis remis renumérote le rang (`layer`) de ceux qui le chevauchent ; le rang ne compte donc plus.

- Vaut aussi pour : changer de type, copie et coupe d’une grille, post-it ajouté dans une grille, création d’un invité.
- Les empreintes enregistrées gardent le format de la 1.0.5 : un reçu d’avant la mise à jour, ou d’un pod en 1.0.5, reste valable.
- Essais rouges avant : `undo-rest`, `object-conversion.test`, `grid-area-runtime.test`, `grid-area-clipboard-runtime.test`. La création d’un invité n’a **pas d’essai**.
- Deux relectures neuves : aucun bloquant, quatre importants, corrigés avec un essai rouge avant : empreintes de grille, post-it ajouté dans une grille, objet qui avait déjà un rang avant sa conversion, rang d’un post-it de grille refait. Les deux derniers n’ont pas été relus à leur tour.
- Graine 13303 : rouge deux fois sur trois avec la première cause seule corrigée, verte six fois sur six ensuite.
- **Limites** : rétablir une création d’invité ou une copie de grille rend le rang d’origine, pas le dernier. Une conversion faite en 1.0.5, sur un objet qui avait déjà un rang renuméroté depuis, reste refusée.

**Effet du lot 117, vu ici** : `Suppr` ne faisait rien après un recadrage validé au clavier. Corrigé par le lot 132.

## Décisions prises en autonomie

- **Qui rattache** : une étape, une vue partagée ou un lien ne revient que par la personne qui a supprimé, ou par quelqu’un qui pourrait le refaire. Autre choix : tout rendre à tous. Retour en arrière : `own` dans `whole-return.mjs`.
- **Forme sans fond** (B35, noté « à trancher ») : on prend ce qu’elle entoure entièrement, sinon elle. Retour en arrière : `isHollow` dans `src/Canvas.tsx`.
- **Rang d’une étape absente** : elle reste derrière celle qu’elle suivait. Avant, une étape masquée passait à la fin.
- **Image ou post-it vide collé dans un champ** : un message, plutôt que poser l’objet à côté.
