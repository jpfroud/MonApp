# Lot 73 · Curseurs des autres aussi fluides que dans Mural

**But.** Retour du propriétaire sur la préversion `c2e490e9`. Tâche T88.

> Sur Mural, quand on voit le curseur des autres participants, c’est vachement fluide, alors que sur cette application, c’est un peu saccadé. Est-ce qu’on peut faire comme Mural ?

## Cause

Une page envoie sa place toutes les 42 ms. Le serveur n’en gardait que la dernière, toutes les 100 ms, sans son heure : un envoi couvrait tantôt deux places, tantôt trois. La page rattrapait ensuite 30 % de l’écart à chaque image, donc par bonds, et plus vite à 120 Hz qu’à 60.

## Corrigé

- **Le chemin entier, avec ses heures.** Chaque place part avec l’heure du geste et toutes arrivent, groupées dans un seul envoi (`server/cursor-paths.mjs`).
- **Rejoué à l’heure, pas à l’image** (`src/live-playback/`). La page relit le chemin avec juste assez de retard pour que la place suivante soit arrivée. Ce retard se mesure sur le réseau et s’y adapte. Entre deux places le trait est droit : ni un arrêt ni un virage n’est dépassé. Après plus d’une seconde d’absence, le curseur paraît à sa nouvelle place sans traverser l’écran ; un onglet revenu au premier plan reprend au présent.
- **Plus tôt en petit groupe** (`server/live-pace.mjs`). Jusqu’à 40 personnes, le serveur envoie dès l’arrivée, au plus toutes les 40 ms, dans une limite commune à tous les tableaux. Au-delà, l’envoi groupé de 100 ms demeure.
- **Même traitement** pour les objets déplacés, redimensionnés ou tournés, le laser et la vue suivie ; pour les membres, les visiteurs et les présentations.
- **Animations réduites** : curseurs et laser restent continus, car ils montrent le geste d’une personne. Objets et vue suivie vont droit au but, comme avant.
- **Rien ne tourne quand rien ne bouge** : la boucle de dessin s’arrête avec le mouvement.

### Mise à jour sans coupure

La page demande les chemins (`cursorPaths=1`, ou `visitor-paths-watch` pour un visiteur). Une page restée ouverte garde la liste d’avant, sans champ de plus ; une page neuve devant un serveur ancien lisse ce qu’elle reçoit. Schéma SQLite inchangé, rien n’est enregistré.

## Mesures

Deux vrais navigateurs, un geste à vitesse constante, la place du curseur relevée à chaque image. « Écart » : changement moyen de vitesse d’une image à la suivante ; 0 est parfait, les chiffres relevés chez Mural donnent environ 0,09. « Retard » : de la main d’Anne à l’écran de Bruno, sur la même machine. Même parcours sur le code d’avant (`02777e3e`), Chromium. L’outil comptait alors une image de trop dans le retard, soit 17 ms, avant comme après, sauf à 120 Hz ; il est corrigé depuis, et le retard du curseur se lit maintenant à 58 ms à 1440 px (66 ms sous Firefox et WebKit).

| Ce qui bouge | Écart avant | Écart après | Retard avant | Retard après |
|---|---|---|---|---|
| Curseur, 1440 px, 60 Hz | 0,56 | **0,01** | 126 ms | **74 ms** |
| Curseur, 390 px | 0,57 | **0,01** | 134 ms | **74 ms** |
| Curseur, 120 Hz | 0,59 | **0** | 98 ms | **58 ms** |
| Curseur, réseau irrégulier de 20 à 60 ms | 0,56 | **0,01** | 178 ms | **136 ms** |
| Curseur d’un visiteur vu par un membre | 0,57 | **0,01** | 128 ms | **74 ms** |
| Objet déplacé | 0,45 | **0,07** | 170 ms | **118 ms** |
| Laser | 2,01 | **0,06** | 102 ms | **86 ms** |
| Vue suivie | 0,88 | **0,10** | 184 ms | **138 ms** |

Quarante curseurs à la fois : 0,4 ms de dessin par image (médiane), comme avant.

**Charge** (`scripts/load.mjs --hand-ms 42`, 5 000 objets, 25 s, 80 ms de réseau simulé) : octets des curseurs par personne, processeur du fil du serveur, accusés au 95e centile. Deux passages à 120.

| Personnes | Curseurs avant | après | Processeur avant | après | Accusés avant | après |
|---|---|---|---|---|---|---|
| 120 | 137 Kio/s | **77 Kio/s** | 44 et 47 % | 44 et 47 % | 109 et 111 ms | 109 et 120 ms |
| 120, dont 30 déplacent un objet | 138 Kio/s | **77 Kio/s** | 51 % | 48 % | 114 ms | 113 ms |
| 40 (500 objets) | 46 Kio/s | 47 Kio/s | 23 % | 25 % | 104 ms | 104 ms |
| 12 (500 objets) | 14 Kio/s | 15 Kio/s | 12 % | 13 % | 87 ms | 86 ms |

L’écart d’accusés à 120 tient au bruit de la machine : le nouveau serveur avec l’ancien échange donne 113 ms.

## Résultat

- **Essais permanents** : `live-fluidity` (navigateur, seuils de régularité et de retard), `live-playback`, `cursor-paths` et `live-cursor-paths` (produit : ordre, heures, page d’avant, curseurs cachés, manche privée).
- **Relecture `enterprise-security-reviewer`** : rien de bloquant. Quatre points importants et quatre mineurs, tous corrigés : dernière place perdue après une rafale, retard partagé entre tous les gestes, horloges mélangées avec une page d’avant, curseur entrant dans l’écran sans être dessiné, curseurs cachés avec un envoi de retard, suivi interrompu par un redimensionnement, vue d’un autre onglet ignorée, modèle de menaces (TM-061).
- **Trouvé pendant les essais, corrigé** : après un changement de taille chez la personne suivie, sa vue repartait avec une heure ancienne et se rejouait au ralenti ; un objet lâché après une pause sautait à sa place au lieu d’y finir son chemin.
- **Contrôles** : types, textes et construction verts. `live-fluidity` : 12 sur 12 sous chacun des trois moteurs. Treize parcours voisins sous les trois moteurs : 258 sur 258 ; après les deux dernières corrections, six d’entre eux rejoués sous Chromium seulement, 41 sur 41. Suite produit : 3 633 réussis, 67 ignorés, 1 délai dépassé (`one-person-load`, déjà vu sur une machine chargée au lot 66), réussi deux fois sur deux rejoué seul. L’apparence des curseurs n’a pas changé : les écrans n’ont pas été relus un à un.

## Décisions prises en autonomie

- **Petit retard voulu plutôt que position devinée.** Prolonger le geste gagnerait 40 ms, mais dépasserait chaque arrêt et chaque virage. Retour : aucun réglage, c’est le principe de `track.ts`.
- **Quarante personnes** pour l’envoi dès l’arrivée. Au-delà, le gain ne vaut pas les envois en plus. Retour : `quickRoomLimit`.
- **Objet déplacé annoncé toutes les 50 ms** au lieu de 100, 100 ms si la sélection est lourde. L’essai `motion-drawing`, qui comptait six envois au plus en 450 ms, en compte dix : c’est la nouvelle cadence voulue. Retour : `motion-sender.ts`.
- **Vue envoyée toutes les 50 ms** quand quelqu’un la suit, 125 ms sinon.
- **Un retard par geste**, pas un seul pour tous : une personne au réseau lent ne ralentit pas les autres.

## Limites

- Sous le WebKit de Linux, sans carte graphique, un tableau entier qui se redessine ne donne qu’une douzaine d’images par seconde, avant ce lot (31 à 33 images par geste) comme après (32 et 33). L’essai y vérifie que l’objet arrive à sa place et que la vue suivie avance ; leur régularité n’est mesurée que sous Chromium et Firefox. Celle des curseurs et du laser l’est sous les trois. Safari sur un vrai Mac n’a pas été essayé.
- Les mesures du tableau viennent de Chromium, avant la dernière correction de l’outil et des gestes d’essai.
- Un dessin au stylo ne se transmet qu’une fois fini, comme avant ce lot : il n’y a rien à lisser pendant le tracé.
- Plus de 40 personnes : les gestes restent réguliers, avec une soixantaine de millisecondes de retard de plus d’après la cadence d’envoi ; non mesuré au navigateur.
- Devant une page ou un serveur de la version précédente, le mouvement est lissé, mais ses heures sont celles de l’arrivée : moins régulier.
- Mural n’a pas été mesuré avec le même outil : la comparaison repose sur les pas relevés dans les vidéos.
