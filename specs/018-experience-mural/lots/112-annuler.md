# Lot 112 · T139 — « Annuler » et « Rétablir » qui ne se bouchent plus (1.0.5)

**But.** Une étape impossible se dit, puis laisse passer les autres. Annuler ne touche pas au travail d’un autre, et chaque objet revient à son plan. Suite des lots [100](100-version-1-0-3.md) et [104](104-files-envoi.md) ; la garde `overtaken-step.ts` reste la seule qui compare le travail d’un autre.

**État.** Première tranche envoyée après le « DÉGEL » du 28 décembre 2026. Il reste environ la moitié des numéros, voir « Reprise ».

## Résultat

Reproduit sur `882e2c20` avant correction, sauf mention.

| Numéros | Ce qui change | Essai |
|---|---|---|
| B22, C38 | Un objet sorti d’une zone verrouillée reprend sa place sans y entrer, et la page le dit. À plusieurs aussi | `undo-not-stuck` |
| C51 | Supprimé d’une zone verrouillée, il revient à sa place, et la page le dit | `undo-not-stuck` |
| C50 | Un texte qui agrandit un tableau dans une zone verrouillée s’annule. Le post-it posé dessus revient à sa place, hors de la zone | `undo-not-stuck` |
| B23 | Une étape arrêtée par un verrou attend à sa place ; les plus anciennes passent, sauf celles qui touchent aux mêmes objets ou à ce dont ils dépendent. Verrou levé, elle se reprend | `undo-not-stuck`, `stuck-step.test` |
| C37 | « Déjà à jour » retire l’étape | `undo-not-stuck`, pas vu rouge avant |
| B3 | Un verrou d’animation posé sur une sélection avec un rectangle s’annule | `undo-not-stuck`, pas vu rouge avant |
| B41 | Un nœud qui porte la branche de quelqu’un d’autre reste | `undo-keeps-others` |
| A26, A68 | Le format d’un lot de post-it s’annule même si quelqu’un en a déplacé ou supprimé un | `undo-keeps-others` |
| Limite du lot 100 | Un nœud de carte mentale rangé par quelqu’un reste en place ; le message dit pourquoi | `undo-keeps-others` |
| B2, G17, A25 | Un objet remis reprend son plan, entre ce qu’il couvrait et ce qui le couvrait ; plusieurs gardent leur ordre | `undo-order`, `stuck-step.test` |
| B44, G79 | Copies et duplications gardent l’empilement, zones comprises | `undo-order` |
| B34 | Un tableau mis au premier plan garde devant lui ce qui est posé dans ses cases | `undo-order` |
| B19, B39 | Une forme tournée change de silhouette en gardant son angle ; sa rotation s’annule encore après un groupe | `undo-order` |
| B50 | Une ellipse changée en rectangle n’est plus coupée à l’export | `stuck-step.test`, export non rejoué |
| A2 | Ctrl+Z marche depuis un curseur | `undo-order` |
| B47 | Un clic simple dans une sélection multiple ne garde que l’objet cliqué ; glisser emporte toujours tout | `undo-order` |

**Déjà corrigés, rien à faire.** B14, B33, D4 et E54 : garde du lot 100, essais d’`undo-keeps-others` verts (déplacé, verrouillé, puis repris une fois déverrouillé). B43 : lot 108.

## Comment

- `src/stuck-step.ts` : `stepLost` (refus qui dure ou non), `freeSteps` (quelle étape reprendre), `outsideLockedAreas`. Dans `src/App.tsx`, `settleRefused` décide du sort d’une étape refusée.
- `src/paint-order.ts` : `painted` et `returnRanks`.
- Ni schéma, ni protocole. Côté serveur, seule change la mesure d’une forme tournée (`shape-rotation.mjs`).

## Décisions prises en autonomie

- **Étape arrêtée par un verrou** : passée, pas retirée. La retirer obéissait à B23, la garder devant bouchait le reste. Retour en arrière : `freeSteps` rend l’historique tel quel.
- **Zone verrouillée** : la place est rendue, pas le rattachement. Refuser aurait perdu la place aussi.
- **Objet serré entre deux autres de même rang** : ce qui le couvrait monte un peu. Au-delà de 50 objets, ou avec un verrou, il passe derrière.

## Relectures

Deux agents neufs. Le premier : aucun bloquant, cinq importants. Le second, sur ces corrections : un bloquant (deux objets sortis ensemble bouchaient l’historique) et quatre importants. Tout est corrigé, avec un essai pour le bloquant.

Un troisième, demandé par le pilotage, sur ces dernières corrections : trois bloquants, deux importants, un mineur, tous corrigés.

| Constat | Essai |
|---|---|
| Forme d’un collage changée, puis zone verrouillée : l’étape restait et bouchait la suite | `undo-not-stuck`, rouge avant |
| Deux objets déplacés, un supprimé par quelqu’un : l’étape ne partait plus et bouchait la suite | `undo-not-stuck`, rouge avant |
| Objets agrandis ensemble, un seul sorti d’une zone verrouillée depuis : taille et place d’avant perdues | `undo-not-stuck`, rouge avant ; la rotation, `stuck-step.test` seulement |
| Une suite automatique arrêtée entraînait un geste sans rapport | `undo-not-stuck`, **pas rouge avant** : défaut non reproduit |
| Une étape attendait encore le verrou de la zone, une fois l’objet libéré | `undo-not-stuck`, `stuck-step.test`, pas vus rouges avant |
| Serveur sans lots de zone | Sans essai propre |

**Ces six corrections n’ont pas été relues à leur tour.**

Laissé : une étape « avancer d’un niveau » peut se retirer après l’annulation d’une suppression voisine. Hors ligne, un objet supprimé puis remis par un autre onglet du même compte peut revenir devant.

## Contrôles

- **Trois moteurs** : `undo-not-stuck`, `undo-order`, `undo-keeps-others`, `grid-note-return`, `table-contents`, 64 sur 64 sous chacun.
- **Chromium, 139 fichiers voisins** (copies, sélection, zones, cartes, planificateur, verrous, tableaux) : 840 verts, 3 rouges. `table-rich-cell` venait de ce lot : corrigé, rejoué vert. `new-area-table-typing:206` et `sticky-selection-fill:57` échouent aussi sur `882e2c20`, sans ce lot : cause pas cherchée.
- **Suite produit** : 4 025 verts sur 4 090, 58 ignorés, 7 rouges : les 5 écarts attendus, plus `long-gestures` et `pod-trials`, verts rejoués seuls.
- **Banc à plusieurs**, deux pods. Ordinaire : 11201 et 11202. Annuler et rétablir sans cesse : 11211, 11212 et 11231 à 11236. Aucun défaut.
- **Graine 11213, un rouge** : un texte tapé jamais enregistré. Rejouée ensuite sept fois sur ce code : verte. Sur `882e2c20`, trois rouges du même genre en six fois. Le défaut existait donc avant ; le texte part en `op-rich-text`, il est refusé car quelqu’un a écrit entre-temps, et son brouillon ne se retrouve plus ensuite. Confié au lot 123.
- La dernière correction (message d’une cellule verrouillée) est postérieure aux trois moteurs : rejouée sous Chromium seulement. Écrans pas regardés à 1440 et 390 px : seuls des messages changent.
- **Après la troisième relecture**, sur la 1.0.4 : 11 fichiers sous les trois moteurs, 430 verts, 2 ignorés ; 139 fichiers sous Chromium, 849 verts, un rouge ; suite produit, 4 051 verts et les 5 écarts attendus.
- Le rouge, `text-background-copy:9`, venait de la correction de la suite automatique : « Rétablir » une copie perdait le fond de son texte. Corrigé, puis rejoué vert avec quatre autres fichiers sous les trois moteurs ; les 139 fichiers n’ont pas été rejoués ensuite.
- Pendant ce rejeu, un rouge sous Firefox, `history-after-return:251` : un texte tapé puis Échap, resté vide, avant toute annulation. Rejoué huit fois vert, ici comme sans ce lot : intermittent, cause non établie.
- **Banc** : 11241 à 11243, 11245 et 11246 sans défaut. **11244, rouge** : même suite que 11213, confiée au lot 123.

### Après fusion avec la 1.0.4 publiée (`f89b4010`)

- **Trois moteurs**, 10 fichiers dont `undo-keeps-others` et `slow-results` : 460 verts, 2 rouges sous WebKit. `grid-history-together:113` échoue aussi sans ce lot, une fois sur sept ; `late-private-writing:135`, rejoué sept fois vert ici et sans ce lot, cause non établie. Essais de la file, des refus et de la garde : 62 sur 62.
- **Banc à plusieurs** : 11213 et 11244 trois fois chacune, 11251 à 11255, sans défaut.
- **Gestes au hasard**, 4410 à 4415, 0 et 30 objets : 10 parties sur 12. **4413 et 4414, 30 objets** échouent aussi sur la 1.0.4 sans ce lot. 4414 : un texte importé avec une hauteur impossible, comme 4504. **4413 : « Rétablir » s’arrête sur un déplacement groupé, refusé à tort ; rouge à chaque rejeu, cause non établie, à corriger.**
- La suite produit et les 139 fichiers voisins n’ont pas été rejoués depuis cette fusion : la CI les joue.

## Reprise

- **Étapes manquantes ou trop fines** : A50, C13, C52, C33, C45, C79, C47, B35. C6 demande un accord : PZ3 l’écrit comme voulu.
- **Graine 4413** du banc au hasard, ci-dessus.
- **Copies** : G24, G53, G29 (déclencheur, donc schéma : accord du pilotage), G76, G77, G56, G47, G52, G39, G43 (TM-029, relecture de sécurité), B24, B42, B51, C8, C53.
- **A68** : « Changer de type » et « Tout remplacer » pas regardés.
- **Hors ligne** : rendre à copier les traits et images refusés.
- Racine commune à G24, G29, G39, G43, G47, G56 et G77 : l’objet remis prend une nouvelle `created_revision`, et ce qui s’y rattachait se détache. Une seule correction côté serveur, au retour d’un objet, vaut mieux que sept.
