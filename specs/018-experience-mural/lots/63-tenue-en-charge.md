# Lot 63 · 120 éditeurs, longues séances et plantages de Firefox

**But.** Demande du propriétaire, 23 décembre 2026 : « Là je vais plus faire de recette, à toi de tester et continuer ». Tenir l’objectif du propriétaire : « au moins 120 éditeurs simultanés sur un même tableau », sur le code d’aujourd’hui et non sur les mesures anciennes de [product-recipe.md](../../../docs/interne/journal-des-essais.md). Tâche T78.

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

**Séance de 60 minutes**, jouée une fois, mêmes conditions, un arrêt brutal du serveur au milieu. Elle a précédé les deux corrections de la page et de la manche pleine ci-dessous.

- 815 871 opérations envoyées et reçues, 0 perdue, 0 refusée, 0 coupure imprévue ; 26 renvoyées après l’arrêt. Les 119 membres et la page finissent à la même révision.
- Arrêt brutal : serveur revenu en 0,5 s, membres en 7,5 s au plus, visiteurs en 10,5 s.
- Mémoire du serveur : tas stable à 33–36 Mio avant l’arrêt, 229–231 Mio après ; processus de 298 à 518 Mio, puis de 613 à 656 Mio, par paliers. Processeur : 78 % au début, 89 à 96 % à la fin.
- Modification chez l’autre, p95 : 60 ms au début, 62 à 268 ms ensuite. Trois étapes sur soixante et une dépassent 200 ms (présentation deux fois, mode privé une fois), avec un arrêt du serveur de 1,65 s au pire. Cause non isolée : la page témoin, de plus en plus lente, partageait les mêmes cœurs.
- **Page témoin** : une modification s’y dessinait en 288 ms au p95 au début, jusqu’à 2,8 s à la onzième reprise, avec des images figées jusqu’à 880 ms. Corrigé ci-dessous.

**Révélation d’une manche privée pleine**, à 120 personnes et 20 visiteurs : 52 images, 29 Mio, le plafond de la manche.

| | Avant | Après |
|---|---|---|
| Plus long arrêt du serveur | 5 746 ms | 264 ms |
| Modification vue par les autres, p95 / p99 | 6 710 / 8 128 ms | 211 / 242 ms |
| Toutes les images arrivées chez tous | 10,9 s | 4,8 s |
| Mémoire du processus au plus haut | 547 Mio | 395 Mio |
| Images de la page figées plus de 200 ms | 1 | 0 |

Sans page ni visiteurs, l’ancien code montait à 934 Mio.

**Contrôle final**, sur le code corrigé, 35 s par étape : 43 181 opérations, aucune perdue. Modification chez l’autre 49 à 54 ms au p95, geste 108 à 151, frappe 151 à 240, page 222 à 265. Nombre de votants : 1 032 / 1 933 / 1 979 ; bulletin : 15 / 49 / 67.

## Trouvé et corrigé

| Gêne | Correction | Effet | Essai |
|---|---|---|---|
| Une couleur, un connecteur façonné, une création ou une suppression faisait relire tout le tableau à chaque visiteur | Seuls les objets touchés partent, relus avec les droits de la lecture entière | À 20 visiteurs, modification chez l’autre : 270 → 72 ms au p95 ; processeur : 98 → 82 % | `visitor-wide-projection.test` |
| Au début et à la fin d’une manche privée, les visiteurs relisaient ensemble le tableau et bloquaient les modifications | Ces lectures passent une par une, avec une pause entre deux | Mode privé, modification : 514 → 81 ms au p99 ; note : 1 001 → 51 ms | `read-turns.test` |
| La page gardait chaque texte mesuré, et se figeait de plus en plus longtemps à chaque ramassage de mémoire | La surface qui mesure est remplacée tous les 500 usages | Septième minute : pire modification de 1 315 à 434 ms, plus longue tâche de 268 à 80 ms | `text-measure.test` |
| Révéler une manche pleine d’images arrêtait le serveur | Au-delà de 1,25 Mo, la révélation part par parts, la manche restant ouverte jusqu’à la dernière. Une petite manche ne change pas | Tableau ci-dessus | `private-heavy-reveal.test` |
| Tant que des images privées étaient gardées, chaque recherche de verrou ou de surlignage les relisait | Leurs lignes se rangent après tous les objets (`~private:` au lieu de `:private:`), sans changer le schéma | Une recherche : 0,245 → 0,001 ms | `private-heavy-reveal.test` |
| Sur un tableau chargé d’images, chaque lecture d’un visiteur arrêtait le serveur 1,3 s | Verrous et surlignages lus une seule fois ; un tableau trop lourd pour un lien se refuse sans être lu | Lecture refusée presque sans coût | essais visiteurs existants |
| Un texte ou un retrait envoyé après la parution de sa note se perdait | Le texte revient à son auteur ; le retrait arrivé trop tard est annoncé | Plus de perte muette | `private-workshop.spec` |
| Les deux bancs de charge s’arrêtaient sur la limite de 60 invitations par minute | Les comptes d’essai entrent par la base d’essai ; la limite du produit ne change pas | Bancs utilisables | Bancs rejoués |

La première correction avait fait échouer quatre parcours visiteurs qui attendaient une relecture. Ils la provoquent maintenant par une étiquette, qui en demande toujours une.

## Plantages de Firefox

**Défaut de Firefox, pas de Canevif.** Le Firefox 159 des essais tombe quand deux mondes JavaScript lisent `ariaLabelledByElements` du même élément. Playwright le lit depuis le sien, dans ses recherches par rôle ou par libellé ; axe le lit depuis la page. Une section et son titre suffisent, sans Canevif et sans axe : 4 fois sur 4, dans les deux ordres. Deux lectures depuis le même monde ne posent aucun problème.

**Remède.** `tests/browser/axe.mjs` donne à axe les mêmes éléments d’après l’attribut, sous Firefox seulement. Toutes les règles restent jouées ; `axe-firefox.spec` vérifie que les mêmes fautes ressortent sous les trois moteurs. Les 21 fichiers d’essai concernés passent par lui. Les quatre parcours et `administration` : trois passes de suite sans échec, au lieu de quatre échecs à chaque passe.

## Ce qui dépasse encore

- **Affichage dans la page témoin** : une modification s’y voit en 261 ms au p95 et un geste en 312 ms, trajet compris. Avec les mêmes objets, le même code et quatre fois moins de points à dessiner : 194 et 248 ms, et 7 tâches longues au lieu de 141. Le dessin sans carte graphique en est donc la première cause. À vérifier sur un poste ordinaire.
- **La séance de 60 minutes n’a pas été rejouée** après la correction de la page, la fiche la demandant une seule fois. La preuve porte sur sept minutes.
- **Manche pleine** : 211 ms au p95 pendant les cinq secondes de la révélation, et un arrêt de 264 ms au plus.
- **Visiteurs** : un tableau de plus de 16 Mio ne s’ouvre plus par lien. Une manche pleine d’images suffit à le dépasser. Règle existante, non changée.
- **Frappe chez l’autre** : jusqu’à 244 ms au p95, dont 200 ms de regroupement voulu.
- **Un seul cœur** : le serveur occupe 80 à 88 % d’un cœur avec 20 visiteurs. Davantage de visiteurs actifs sur un même tableau n’est pas mesuré.
- Un geste de visiteur pendant une manche privée est refusé : c’est la règle du mode privé.

## Décisions prises en autonomie

| Choix | Écarté | Pourquoi |
|---|---|---|
| Une étiquette modifiée, une manche privée qui change, ou une étape masquée pour un lecteur redemandent tout le tableau | Les faire passer par le direct | La lecture entière sait seule ce qu’il faut cacher |
| Une page visiteur attend son tour pour relire le tableau, 2 s au plus dans ces mesures | Tout lire à la fois | Sinon toute la salle attend |
| Mémoriser plus tôt le tracé des connecteurs : essayé puis retiré | Le garder | Aucun gain visible à l’écran |
| Une révélation lourde publie en plusieurs fois ; interrompue, elle se reprend en la redemandant | Tout ou rien, d’un bloc | D’un bloc, toute la salle attendait six secondes |
| Un seul redémarrage au milieu de l’heure | Un par tour | Des redémarrages répétés cacheraient une mémoire qui monte |

## Relecture

Relecture de sécurité indépendante de la révélation par parts : un défaut important (textes et retraits perdus entre deux parts) et cinq mineurs, tous corrigés. Aucune fuite de contenu ou d’auteur trouvée. L’équivalence entre découpée et d’un bloc est vérifiée pour la place des post-it et l’ordre de parution.
