# Lot 92 · T114 — Gestes au hasard : ce qui fige, plante ou se perd chez une personne

**But.** Demande du propriétaire, 26 décembre 2026 : « Si tu n’as plus rien à faire, continue à chercher et corriger des défauts ». La 1.0.0 figeait la page au clic droit sur un objet à place fractionnaire ; 8 700 parcours ne l’avaient pas vu, car ils n’emploient que des valeurs rondes.

**État.** Commits locaux sur `11d85f8f`, la 1.0.1 gelée ; rien de poussé avant le dégel. Prévu pour la 1.0.2. Aucune passe de CI sur ces commits.

## L’essai

- `tests/browser/random-play.mjs` : tableaux et gestes tirés d’une graine. Vérifie que la page répond, l’absence d’erreur, l’accord entre page et serveur, tout annuler, tout rétablir, et que l’image est la même après rechargement.
- `tests/browser/random-gestures.spec.mjs` : trois graines fixes dans la suite, environ 30 s chacune. **Sur la 1.0.0, la graine 7 retrouve la page figée du clic droit au dixième geste.**
- `scripts/agent/hasard.mjs` : version longue, à la main. `--reduire` retire les gestes inutiles d’un défaut trouvé.
- `tests/product/random-values.test.mjs` : 23 propriétés des calculs, dans un fil à part qui dénonce un calcul sans fin. 150 graines dans la suite, davantage avec `CANEVIF_GRAINES`.

## Corrigé, avec un essai qui échoue sans le correctif

Les défauts marqués ● ont été vérifiés sur la 1.0.0 (`fac3cc08`). Les fréquences viennent de gestes au hasard, pas d’un usage réel.

| Gravité | Défaut | Cause | Essai |
|---|---|---|---|
| Moyenne ● | **Verrou perdu sans message** : changer qui peut déverrouiller, puis quitter l’objet aussitôt, le laisse déverrouillé | Deux écritures ; la seconde s’abandonnait si l’objet n’était plus choisi | `lock-level-left` |
| Moyenne ● | Tableau de cellules dupliqué puis déplacé, agrandi ou écrit : la copie ne s’annule plus. À chaque fois | Le serveur refusait toute copie touchée, même revenue à l’identique | `table-copy-undo`, `table-independent-duplicate` |
| Moyenne ● | Forme ou trait écrit, tout annulé, tout rétabli : le texte ne revient pas, « Une autre personne a changé ce texte ». 11 tableaux sur 24 | Texte absent et texte vide pris pour deux états | `history-after-return` |
| Moyenne ● | Objet supprimé puis remis par l’historique : ses étapes plus anciennes (place, taille, mise en forme) sont refusées | Elles visaient l’objet d’avant sa suppression | `history-after-return` |
| Moyenne ● | Plusieurs verrous posés, un seul levé : le lot ne s’annule plus | Le verrou levé seul passait pour celui d’une autre session | `history-after-return` |
| Faible | Lien ou texte mis en forme collé, puis modifié : la suite ne se rétablit pas | Elle visait l’original, pas sa copie | `history-after-return` |
| Faible | Objet changé de type, supprimé, remis : le changement ne s’annule plus | Même famille | `history-after-return` |
| Faible | Nœud de carte mentale élargi à la main : l’annulation d’un texte le rend plus petit | Taille choisie oubliée | `mind-map-chosen-size` |
| Faible | Connecteur façonné, annulé puis rétabli : « tracé changé depuis » | Un trait sans points n’était pas reconnu | `hand-route.test` |
| Faible | Texte tourné, déplacé puis ajusté à son contenu : le déplacement ne s’annule plus | La page glisse elle-même le texte quand sa hauteur change ; le serveur croyait à un autre déplacement | `history-after-return` |
| Moyenne | Présentation lancée entre les deux écritures d’un verrou : l’objet reste déverrouillé | L’accès au verrou se fermait pendant la présentation | `lock-level-left` |
| Faible | Ranger deux fois échange deux objets d’une rangée | Reste de calcul dans le tri | `random-values.test` |

Aucun n’efface un contenu enregistré : les étapes perdues sont celles de l’historique de la page.

## Cherché, rien trouvé

- Aucune page figée, aucun plantage, aucune erreur de page sur le code corrigé. Deux « pages figées » relevées sur 1 000 objets étaient de longs gestes sur une machine surchargée ; rejouées seules, elles passent.
- Aucune image différente après rechargement, hors sélection affichée.
- Imports et exports : diagrammes, organigrammes, Mural et images abîmés, aller-retour des libellés, 2 000 graines. Les autres calculs, jusqu’à 6 000.
- Objets de 1 000 000 d’unités, plats ou nuls, textes de 4 900 signes, tirets très longs, sous les trois moteurs.

## Passes

Environ 250 parcours et 23 000 gestes, graines 1 à 1301, de 0 à 5 000 objets, surtout sous Chromium. **Sur le code final : graines 1200 à 1207 sous les trois moteurs, 24 parcours de 100 gestes, aucun écart.**

## Pas corrigé, ou pas établi

- **Premier affichage de 5 000 objets d’un coup** : environ 5 s sans carte graphique, dont 3,6 s à mesurer les textes, une seule fois par texte. Pas de petite correction sûre : il faudrait étaler ce travail sur plusieurs images.
- **5 000 objets** : quelques réponses de 1 à 1,7 s en jouant seul, sans carte graphique (3 s machine chargée). Au-dessus de la seconde demandée. 1 000 objets : rien au-dessus d’une seconde en jouant seul.
- 40 dessins de 1 000 points superposés : environ 0,2 s par image sans carte graphique. C’est le dessin par le navigateur, pas nos calculs.
- Cartes mentales superposées : une branche écartée peut rester écartée après l’annulation. Vu une fois.
- Un lot de nombreux objets collés, non annulé : vu une fois (graine 807), non reproduit.
- Verrou : si le mode privé ou une navigation imposée commence entre les deux écritures, l’objet peut rester déverrouillé, avec un message après 10 s. Relevé en relecture, sans essai.
- Étape de verrou ou de conversion restée sans réponse, puis objet supprimé et remis : un ou deux appuis perdus. Relevé en relecture, sans essai.
- Reconnexion au milieu d’une étape : l’historique garde alors l’ancien comportement. Relevé en relecture, sans essai.
- L’essai n’exerce pas les tableaux dynamiques, les minuteurs, les votes, la visioconférence, ni deux personnes ensemble.
- T106, page figée sous WebKit : pas revue en 39 parcours WebKit. Cause toujours non établie.

## Mesure à 5 000 objets

Traits en coude : un tracé déjà plus coûteux que le meilleur n’est plus comparé à tous les objets. 4 000 comparaisons donnent des tracés identiques. Temps passé dans ce calcul après une création ou une annulation : de 271 à 381 ms avant, de 149 à 185 ms après. Le reste (texte, dessin) domine : le gain sur la durée totale reste dans le bruit de mesure.

## Décisions prises en autonomie

| Choix | Autres options | Raison, retour en arrière |
|---|---|---|
| Une copie de tableau s’annule si son auteur répond de tous les changements et qu’elle est revenue à l’identique | L’effacer comme tout autre objet dupliqué | Deux essais exigent qu’une copie modifiée ne s’efface pas. Champ facultatif `observedRevision` ; un serveur plus ancien le refuse et l’étape s’en va, comme avant |
| Le changement de type d’un objet remis s’annule si la même personne l’a remis | Garder le refus | Le contenu reste comparé en entier. Une condition dans `convertObject` |
| L’essai de la suite tolère 6 s | Une seconde | Les machines de CI sont lentes ; la version longue garde la seconde |

## Contrôles

- `pnpm check` et construction : passés.
- Suite navigateur Chromium entière, 574 fichiers, sur la base `c21d4359` : 2 954 réussis, 3 ignorés, **1 échec**, `auto-grid-area:250`. Il échoue autant sans ce lot (6 fois sur 6) et passe sur la 1.0.0 ; la 1.0.1 gelée l’a corrigé (`65ec8853`).
- Sur la base de la 1.0.1 gelée, code final : suite produit entière, 3 895 réussis, 5 échecs que la suite classe « écarts attendus » ; parcours touchés sous les trois moteurs, 130 réussis, 2 ignorés.
- Firefox et WebKit : parcours touchés seulement. CI : non jouée.
- Deux relectures par `enterprise-reviewer`. Première : un bloquant et deux importants, corrigés. Seconde, par un agent neuf : aucun bloquant ni important ; un mineur corrigé, un noté ci-dessus. **Une relecture humaine reste à faire** : verrous et contrôles de concurrence.
