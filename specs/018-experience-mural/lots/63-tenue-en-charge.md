# Lot 63 · 120 éditeurs, longues séances et plantages de Firefox

**But.** Demande du propriétaire, 23 décembre 2026 : « Là je vais plus faire de recette, à toi de tester et continuer ». Tenir l’objectif du propriétaire : « au moins 120 éditeurs simultanés sur un même tableau », sur le code d’aujourd’hui et non sur les mesures anciennes de [product-recipe.md](../../../docs/quality/product-recipe.md). Tâche T78.

1. **Mesurer** avec les bancs existants (`pnpm test:load`, `pnpm test:browser-load`) : 120 éditeurs, 5 000 objets, direct des gestes et de la saisie allumé, connecteurs façonnés, visiteurs compris ; puis mode privé, vote et présentation suivie à 120. Relever latence p50, p95, p99, opérations perdues, mémoire, processeur du serveur, fluidité dans un navigateur témoin. Nommer la machine : une mesure d’ici ne vaut pas mesure sur l’OpenShift du propriétaire.
2. **Durée** : d’abord 5 minutes, puis une seule séance de 60 minutes quand le reste est corrigé. Mémoire du serveur et de la page stable, reconnexions, redémarrage du serveur en pleine séance.
3. **Corriger** ce qui dépasse 200 ms au p95 pour un geste vu chez l’autre, perd une opération ou fige un écran plus de 200 ms.
4. **Plantages de Firefox** (« Page crashed ») sous l’outil d’accessibilité : `administrators`, `application-administration`, `organization-guest-files`, `organization-space-colors`. Trouver ce qui les déclenche, par réduction de la page. Si le produit est en cause, corriger. Si c’est l’outil ou le navigateur d’essai, le prouver et garder le contrôle d’accessibilité par une autre voie ; ne retirer ni affaiblir aucun essai.

**Machine.** Quatre cœurs : ne pas lancer une charge en même temps qu’une suite navigateur, sinon les chiffres ne valent rien.

## Mesures

**Machine.** Intel Xeon à 2,10 GHz, 4 cœurs, 16 Gio, Linux, Node 24.24. Serveur, 119 clients, 20 visiteurs et Chromium sans carte graphique s’y partagent les quatre cœurs, sans réseau : ces chiffres ne valent pas mesure sur l’OpenShift du propriétaire. Tableau de 5 000 objets, 30 personnes qui déplacent et 30 qui tapent en même temps, environ 245 modifications par seconde.

**Première mesure** (`pnpm test:load`, 60 s, 120 éditeurs, 80 ms d’aller-retour simulé compris) : 15 840 opérations envoyées et reçues, aucune perdue ; modification vue par les autres en 106 ms au p95, geste 181 ms, frappe 275 ms.

**Séance de 5 minutes**, 120 éditeurs dont une page réelle, 20 visiteurs (`scripts/load-session.mjs`). En millisecondes, p50 / p95 / p99 :

| Étape | Modification chez l’autre | Geste chez l’autre | Frappe chez l’autre | Processeur du serveur (un cœur) |
|---|---|---|---|---|
| Édition | 34 / 71 / 94 | 67 / 115 / 141 | 104 / 201 / 245 | 83 % |
| Mode privé | 30 / 74 / 106 | arrêté par la manche | arrêtée par la manche | 85 % |
| Vote | 31 / 67 / 94 | 67 / 115 / 129 | 138 / 242 / 262 | 86 % |
| Présentation | 26 / 58 / 76 | 67 / 115 / 128 | 145 / 244 / 260 | 86 % |
| Vue suivie | 29 / 59 / 79 | 64 / 111 / 129 | 87 / 165 / 215 | 79 % |
| Arrêt brutal du serveur | 34 / 71 / 112 | 68 / 118 / 152 | 109 / 219 / 266 | 88 % |

- 73 412 opérations envoyées et reçues, 0 perdue, 0 refusée, 0 coupure imprévue ; les 119 membres et la page finissent à la même révision.
- Note privée enregistrée : 20 / 53 / 77. Bulletin de vote : 21 / 71 / 87. Étape de présentation reçue : 24 / 81 / 84. Vue suivie : 59 / 109 / 117.
- Nombre de votants vu par les autres : 1 012 / 1 927 / 1 976, parce que la page le relit toutes les deux secondes. Sujet du lot 62.
- Arrêt brutal : serveur revenu en 0,6 s, membres en 5,6 s au plus, visiteurs en 7,3 s.

**Séance de 60 minutes.** En cours.

## Trouvé et corrigé

| Gêne | Correction | Effet | Essai |
|---|---|---|---|
| Une couleur, un connecteur façonné, une création ou une suppression faisait relire tout le tableau à chaque visiteur | Seuls les objets touchés partent, relus avec les droits de la lecture entière | À 20 visiteurs, modification chez l’autre : 270 → 72 ms au p95 ; processeur : 98 → 82 % | `visitor-wide-projection.test` |
| Au début et à la fin d’une manche privée, les visiteurs relisaient ensemble le tableau et bloquaient les modifications | Ces lectures passent une par une, avec une pause entre deux | Mode privé, modification : 514 → 81 ms au p99 ; note : 1 001 → 51 ms | `read-turns.test` |
| Les deux bancs de charge s’arrêtaient sur la limite de 60 invitations par minute | Les comptes d’essai entrent par la base d’essai ; la limite du produit ne change pas | Bancs utilisables | Bancs rejoués |

La première correction avait fait échouer quatre parcours visiteurs qui attendaient une relecture. Ils la provoquent maintenant par une étiquette, qui en demande toujours une.

## Plantages de Firefox

**Défaut de Firefox, pas de Canevif.** Le Firefox 159 des essais tombe quand deux mondes JavaScript lisent `ariaLabelledByElements` du même élément. Playwright le lit depuis le sien, dans ses recherches par rôle ou par libellé ; axe le lit depuis la page. Une section et son titre suffisent, sans Canevif et sans axe : 4 fois sur 4, dans les deux ordres. Deux lectures depuis le même monde ne posent aucun problème.

**Remède.** `tests/browser/axe.mjs` donne à axe les mêmes éléments d’après l’attribut, sous Firefox seulement. Toutes les règles restent jouées ; `axe-firefox.spec` vérifie que les mêmes fautes ressortent sous les trois moteurs. Les 21 fichiers d’essai concernés passent par lui. Les quatre parcours et `administration` : trois passes de suite sans échec, au lieu de quatre échecs à chaque passe.

## Ce qui dépasse encore

- **Affichage dans la page témoin** : une modification s’y voit en 261 ms au p95 et un geste en 312 ms, trajet compris. Avec les mêmes objets, le même code et quatre fois moins de points à dessiner : 194 et 248 ms, et 7 tâches longues au lieu de 141. Le dessin sans carte graphique en est donc la première cause. À vérifier sur un poste ordinaire.
- **Frappe chez l’autre** : jusqu’à 244 ms au p95, dont 200 ms de regroupement voulu.
- **Un seul cœur** : le serveur occupe 80 à 88 % d’un cœur avec 20 visiteurs. Davantage de visiteurs actifs sur un même tableau n’est pas mesuré.
- Un geste de visiteur pendant une manche privée est refusé : c’est la règle du mode privé.

## Décisions prises en autonomie

| Choix | Écarté | Pourquoi |
|---|---|---|
| Une étiquette modifiée, une manche privée qui change, ou une étape masquée pour un lecteur redemandent tout le tableau | Les faire passer par le direct | La lecture entière sait seule ce qu’il faut cacher |
| Une page visiteur attend son tour pour relire le tableau, 2 s au plus dans ces mesures | Tout lire à la fois | Sinon toute la salle attend |
| Mémoriser plus tôt le tracé des connecteurs : essayé puis retiré | Le garder | Aucun gain visible à l’écran |
| Un seul redémarrage au milieu de l’heure | Un par tour | Des redémarrages répétés cacheraient une mémoire qui monte |

