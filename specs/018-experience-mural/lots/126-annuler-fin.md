# Lot 126 · T149 — « Annuler » et « Rétablir », fin (1.0.5, puis 1.0.6)

**But.** Regard neuf sur le [lot 112](112-annuler.md) avant la 1.0.5, puis les numéros qu’il a laissés. Une seule garde, une seule mécanique.

**État.** Partie A poussée le 28 décembre 2026, avec l’accord du pilotage. Partie B à faire, voir « Reprise ».

## Partie A

| Défaut | Avant | Essai, rouge avant |
|---|---|---|
| Graine 4413 | Un texte se remesure quand sa mise en forme change. Son déplacement groupé attendait l’ancienne hauteur : refusé, à l’annulation comme au rétablissement | `undo-not-stuck` |
| Une zone tracée autour d’un seul objet, objet supprimé par quelqu’un | L’étape ne partait plus et bouchait toutes les autres | `undo-left-alone` |
| Deux post-it mis en forme, un supprimé par quelqu’un | Même blocage | `undo-left-alone`, couleur et graisse |
| Objet passé d’une zone à une autre, la première verrouillée depuis | Refusé par le serveur, geste perdu | `undo-left-alone`, `stuck-step.test` |
| Post-it posé sur un tableau, annulé, puis supprimé par quelqu’un | « Rétablir » agrandissait le tableau sans le post-it | `undo-left-alone` |
| Une suite sans son geste | Un Ctrl+Z de trop pouvait partir | Lu dans le code, sans rouge avant ; `stuck-step.test` pour l’attente commune |

`loneStep` (`src/App.tsx`) : une étape groupée dont il ne reste qu’un objet part comme une écriture simple. `replayDropSize` : la garde d’un déplacement suit la taille actuelle, sauf si quelqu’un d’autre l’a donnée.

### Les deux rouges sous WebKit venaient des essais

- `grid-history-together:113` comptait deux messages reçus. Le changement de l’autre personne en donne déjà deux : la page reprenait parfois avant d’avoir annulé. L’essai attend maintenant le refus.
- `late-private-writing:135`, revu rouge une fois sur dix-neuf : la manche se fermait avant l’enregistrement de la note privée. Le texte n’était pas perdu, la page proposait « Copier le texte ». L’essai attend maintenant la note.

### Relectures

Deux agents neufs. Le premier, sur le lot 112 : deux blocages et trois importants, tous corrigés (tableau ci-dessus). Le second, sur ces corrections : quatre importants et un conseil, corrigés.

| Constat de la seconde relecture | Essai |
|---|---|
| Deux post-it agrandis, un supprimé : la taille de l’autre était refusée | `undo-left-alone`, rouge avant |
| « Même largeur » sur quatre images, une supprimée : toute l’étape se perdait | `undo-left-alone`, rouge avant pour deux cas sur trois |
| Copie en gras avec un fond : « Rétablir » ne rendait plus le fond | `text-background-copy`, rouge avant |
| Déplacement sous un verrou d’animation, un des deux objets supprimé | **Sans essai** |
| Style collé sur deux post-it, un supprimé : bordure trop sombre | **Sans essai** |

**Ces cinq corrections n’ont pas été relues à leur tour.**

### Contrôles

- **Vingt graines neuves**, 12601 à 12620, trois membres et un visiteur, deux pods, pannes : aucun défaut. Jouées sur le code **d’avant** ces corrections.
- **Trois moteurs**, 14 fichiers, après fusion avec `0a0de2e4` : tous verts.
- **Chromium, 243 fichiers** qui annulent ou rétablissent, avant la seconde relecture : 1 841 verts, 5 rouges, 1 ignoré. Quatre sont corrigés et rejoués verts.
- Le cinquième, `canvas-context-menu:194`, échoue aussi sur `117984b3` : « Grouper » est proposé avec une forme tournée. Cause pas cherchée plus loin.
- **Gestes au hasard**, 4413 à 4430, 30 objets, 60 gestes : 4413 verte. 4423 montre une image différente après rechargement, au zoom 0,05 ; pas cherchée.
- **Sur le code corrigé** : dix autres graines du banc à plusieurs, 12621 à 12630, et 4413 à 4422 au hasard, 100 gestes : aucun défaut.
- **Suite produit** : 4 120 verts sur 4 184, 58 ignorés, 6 rouges : les 5 écarts attendus, et `organization-sso-runtime` (secret OIDC), vert rejoué seul.
- **Après fusion avec les lots 114, 125 et 132** (`b2ab911d`) : cinq fichiers sous les trois moteurs, dont `linked-deletion`, verts. Le reste n’a pas été rejoué depuis cette fusion : la CI le joue. `canvas-context-menu:194` reste rouge, confié au lot 132.

## Décisions prises en autonomie

- **Étape réduite à un objet** : elle part seule. La retirer aurait perdu l’annulation de l’objet qui reste. Retour en arrière : `withoutRemoved` sans `loneStep`.
- **Hauteur d’un texte** : elle ne compte plus dans la garde d’un déplacement, même si une autre personne a écrit le texte. Sa place compte toujours.
- **Geste impossible à rétablir** : sa suite automatique quitte aussi l’historique.

## Reprise : partie B, aucune correction écrite

Les constats ont été relus dans les sessions d’enquête. Aucun n’a été reproduit sur la tête actuelle.

- **Racine commune.** Point d’entrée : `writeSceneOperation` (`server/store.mjs`), juste après `restoreObject`, à côté de ce qui rattache déjà les colonnes d’un tableau. Piste : tenir pour un vrai retour un objet dont le contenu est celui que `board_object_preimages` garde, comme `returningTextFormat`. L’essai de TM-029 recrée le même identifiant avec un **autre** texte : il devrait rester vert. Sans la copie gardée (30 minutes), rien ne se rattache.
  - Semblent possibles sans schéma : G56 (fond de texte), G77 (vues de tableau), étape du plan de C6 et E28, notes du présentateur de G47 (`board_presenter_note_cuts` existe). À vérifier.
  - Fond de texte : la ligne de `board_text_backgrounds` survit à la suppression, avec l’ancienne génération. Le déplacer ne suffit pas : la page doit aussi l’apprendre, par le champ `textBackground` de la réponse, comme `textFormat`.
  - Étape du plan : son rang survit dans `board_presentation_outlines.steps`, avec l’ancienne génération. `presentation-outline.test.mjs:225` fixe aujourd’hui qu’elle ne revient pas, même par le journal : à changer avec l’accord déjà donné pour Ctrl+Z.
  - Consigne et titre d’étape : le déclencheur `…_discard_deleted_object` les efface. Il est posé par `CREATE TRIGGER IF NOT EXISTS` : une 1.0.4 relancée garderait donc le nouveau.
  - G39 et G43 : relecture de sécurité obligatoire, droits revérifiés.
  - G24 et G29 (original d’une image recadrée), consigne de C6, E28 et G47 : un déclencheur efface la donnée à la suppression. **Demande un changement de schéma**, à proposer au pilotage avec le retour à la 1.0.4.
- **Lot 132** a corrigé la suppression d’un objet relié (étape réduite à la suppression, `src/released-lines.ts`) : ne pas y revenir.
- **G76** : l’effacement des suggestions est voulu et figé par un essai ; seul le silence est un défaut.
- **G53** : comparer l’état réel de l’image, pas le seul numéro.
- **Planificateur** : C13 et C52 ont la même cause (`server/store.mjs`, place demandée comparée à la place rangée). C33, C45, C8.
- **Reste** : A50, C47, C79, B35, G52, B24, B42, B51, C53, A68 pour « Changer de type » et « Tout remplacer », nœud de carte mentale déplacé puis rangé par quelqu’un, traits et images refusés hors ligne à rendre à copier.
