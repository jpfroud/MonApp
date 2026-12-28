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
| 110 visiteurs, un geste chacun toutes les 2 s : écriture d’un visiteur, médiane | 5 545 ms | 900 ms |
| La même, arrêt le plus long | 72 à 84 ms | à remesurer |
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
