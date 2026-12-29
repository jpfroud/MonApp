# Lot 125 · T147 — Fin du chantier serveur

**But.** Version 1.0.6. Suite des lots 106, 107, 110 et 124 : aucun arrêt du fil principal au-delà de 200 ms. L’ordre « tout ce qui est reçu est écrit avant un changement de droit » ne change pas.

**État.** Première tranche faite : visiteurs, grandes écritures, avis et lectures restantes. Le reste est à reprendre, voir « Reste ».

## Fait

| Sujet | Changement |
|---|---|
| Visiteurs qui écrivent tous | La suite du tableau se lit par seize visites, dans un même instantané, une fois pour les visites de mêmes droits. Chaque visite y relit son accès et garde sa propre pile. Le service reprend la main entre deux parts et entre deux passages |
| Accès pendant un long passage | Celui de toutes les visites, servies ou non, se relit toutes les 250 ms, plus la part en cours et sa pause |
| Pose d’un contenu, annulation, grille | Une instruction, que l’analyse ne rattachait pas à son tableau, faisait rejouer tout le geste une instruction à la fois, sous le verrou unique. Six instructions relues et marquées, une table ajoutée (`server/postgres/footprint.mjs`) |
| Grille et favori | Dans un poste, à leur place derrière les gestes reçus |
| Réouverture d’un grand tableau archivé | Sa recherche se refait d’avance, par parts, sous un tableau caché ; tout ce qui refuserait la réouverture se contrôle avant |
| Copie de plus de 10 000 objets, ou avec vidéo | Par parts, comme les autres ; les vidéos s’écrivent à la publication |
| Création depuis un modèle | Dans un poste, à tour de rôle ; 200 objets au plus, donc une seule écriture |
| Commentaire suivi par toute une salle | Trois demandes à la base au plus, au lieu de deux par personne |
| Page « Personnes », ordre de présentation | Lus dans un poste |
| Relevés d’activité | À tour de rôle, avec une pause entre deux |

Aucun changement de schéma, aucune option allumée.

## Mesures

Même machine, quatre cœurs, PostgreSQL local, données inventées, un seul pod. Plus long arrêt du fil principal ; pour les grandes écritures, un autre compte écrit toutes les 15 ms.

| Mesure | Avant | Après |
|---|---|---|
| 110 visiteurs, un geste chacun toutes les 2 s : écriture d’un visiteur, médiane | 4 664 à 5 545 ms | 216 à 900 ms, quatre passages |
| La même, arrêt le plus long | 72 ms | 85 ms |
| Poser 180 objets | 1 004 à 1 487 ms | 225 ms |
| Annuler cette pose | 860 à 1 004 ms | 253 ms |
| Rouvrir 5 000 objets | 1 230 ms | 174 à 206 ms |
| Dupliquer 12 000 objets | 4 454 à 5 016 ms | 105 à 138 ms |
| 200 commentaires suivis par 40 personnes | 19 978 ms, 51 s en tout | 134 à 157 ms, 9 s en tout |
| Favori pendant une grande suppression | 617 ms | 8 ms |
| Grille de 199 post-it | 323 ms | 7 ms |
| Page « Personnes », 155 000 modifications | 78 ms | 7 ms |
| 40 relevés d’activité ensemble | 138 à 167 ms | 35 à 56 ms |
| Modèle de 200 objets lourds | 215 ms | 167 à 178 ms |

L’arrêt de 0,4 s écrit dans la 1.0.4 pour les visiteurs n’a pas été reproduit ici ; le fil y était occupé presque sans arrêt, et c’est l’attente des écritures qui a été corrigée.

Mesures en une à quatre passes, sur une machine partagée avec d’autres essais : retenir les ordres de grandeur.

## Relectures de sécurité

`enterprise-security-reviewer`, trois passes, aucun bloquant.

1. Trois importants : réouverture refusée qui préparait tout de même sa recherche ; accès des visites en attente relu trop tard pendant un long passage ; avis lus dans un poste sans relire l’accès à l’envoi. Corrigés ; les avis restent sur le fil principal, à tour de rôle.
2. Sur ces corrections, un important : un lot lent ne servait qu’une visite. Corrigé, avec son essai.
3. Sur les verrous, grille, favori et ces dernières corrections : aucun important.

Mineurs laissés :

- un lot de visites dispersées peut encore se relire en partie ;
- le favori se rejoue sous le verrou unique : il attend dans un poste, mais l’écriture se fait deux fois ;
- plusieurs réouvertures simultanées du même tableau préparent chacune leur recherche ; les restes s’effacent ;
- la file des relevés d’activité n’a pas de part par compte ;
- réouverture d’un grand tableau, modèle, favori et grille peuvent rendre 429 quand une même personne a déjà beaucoup de demandes en attente ;
- la liste des tableaux garde, avec un seul pod, l’ancien court délai entre lecture et envoi.

## Contrôles

- Domaines touchés, 152 fichiers sur PostgreSQL : 1 014 essais, 1 003 réussis, 9 ignorés, 2 écarts attendus du pont.
- `long-gestures` : 15 sur 15, dont sept essais nouveaux. Échouent sur l’ancien code : recherche par parts, vidéo, avis de toute une salle. Ne distinguent pas l’ancien code, ou n’y ont pas été joués : panne finale, refus sans préparation, favori et grille, poses simultanées.
- Visiteurs en direct : 14 sur 14 ; la coupure pendant un long passage et la lecture en échec d’une autre visite échouent sur le code d’avant leur correction.
- Après fusion de la branche : `desks`, `pod-visits`, `pod-rights`, `reads` : 71 sur 71 ; types, compilation, secrets : bons.
- Non joués : navigateurs, suite entière.

- Après fusion avec la 1.0.5 (1fe58579) : domaines touchés, 1 025 essais, 1 014 réussis, 9 ignorés, 2 écarts attendus ; `long-gestures` 16 sur 16. Pose 325 ms, annulation 248 ms, réouverture 156 ms, une passe.

## Essai des vingt pods

`pods.test.mjs` échouait parfois dans la suite entière. **Cause : la mesure de l’essai.** Il comptait les demandes par les statistiques de PostgreSQL, qui se rangent avec jusqu’à dix secondes de retard : l’ouverture des pods se comptait dans la période calme, plus ou moins selon la charge. Le même échec s’obtient avec la vraie 1.0.4, quarante processus occupant la machine au début (3,00 demandes par seconde à quatre pods, 4,59 à vingt).

La cadence du serveur n’a pas bougé : 0,60 à 0,70 renouvellement par seconde et par pod, à quatre comme à vingt, chargé ou non, pour un toutes les 1,5 s prévu. L’essai lit maintenant le journal de PostgreSQL et compte chaque demande. Il exige que la cadence ne dépasse pas celle prévue et que chaque renouvellement ne demande pas plus à vingt pods qu’à quatre. Avec une cadence doublée exprès, il échoue. Ses délais n’ont pas changé.

## Décisions prises en autonomie

- **Repos entre deux passages de visiteurs**, égal à la dernière part, 250 ms au plus : une salle qui écrit sans arrêt voit les gestes des autres un peu plus tard, et le service répond. Retour : `longestRestMs` à zéro.
- **Une création à la fois par pod** vaut aussi pour la réouverture d’un grand tableau et les modèles.

## Reste

1. **F29** : ouvertures répétées d’un tableau de 14 Mo, encore 357 à 546 ms d’arrêt. Compter les ouvertures par compte et selon le poids.
2. **Pose et annulation** : 225 et 253 ms, juste au-dessus du but.
3. **I27** : version de 14 Mo, 153 à 258 ms ; non corrigée.
4. **I30** : statistiques après un gros import ; non commencé.
5. **F50** : l’export modifiable de la présentation reste sur le fil principal (121 ms mesurés sur un refus) ; l’essai unique de toutes les lectures n’est pas écrit.
6. Troisième liste du lot (**F12, F13, F17, F22, F40, F41, F57, F58**) et **G31** : non commencés. F34 demanderait un schéma : proposition à écrire.

Écarté : la création depuis un modèle par parts, un modèle étant borné à 200 objets.
