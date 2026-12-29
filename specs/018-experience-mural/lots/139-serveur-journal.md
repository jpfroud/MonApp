# Lot 139 · T162 — Serveur et journal (1.0.7)

**But.** Vérifier quatorze constats d’enquête, dire au journal qu’une restriction est tombée, marquer les lignes retenues dans son export, raccourcir les grands gestes, puis copier plus de 200 objets enrichis. Aucun changement de schéma, aucune option allumée.

## Constats vérifiés sur le code publié

| Constat | État | Où et quel essai |
|---|---|---|
| F12, F13 | Corrigés | Lot 135 : `sign-in-shares`, `passphrase-tries` |
| F17 | Corrigé | Lot 135 : `access-matrix` |
| F22 | Corrigé | Lot 135 : une ligne par personne, tableau et jour, `board-export-audit` |
| F34 | Corrigé | Lot 135 : `attachment-transcripts` |
| F40 | Corrigé | Lot 135 : `board-ai` |
| F41 | Corrigé | Lot 135 : parcours `account-traces` |
| F44 | Complété ici | `desks` |
| I4, I25 | Corrigés | Lot 138 : `long-gestures` |
| I18, I33 | Ne se reproduisent plus | Mesures ci-dessous |
| I22 | Voulu, à trancher | Écrit dans l’[exploitation](../../../docs/operations/runbook.md) ; une purge attend le propriétaire ([lot 133](133-cartes-zones.md)) |
| I34 | Réduit par le lot 138, qui annonce un commentaire en un nombre fixe d’écritures | `long-gestures` |

Mesures, même machine, PostgreSQL local, données inventées, une à trois passes : page « Personnes » d’un tableau de 155 000 modifications, 36 à 68 ms, autres écritures 11 à 32 ms ; grille de 199 post-it, service arrêté 37 ms au pire ; 40 relevés d’activité ensemble, 48 ms ; 200 commentaires suivis par 40 personnes, 121 ms.

## Journal de l’espace

- `board.restriction.lifted` : une ligne quand un niveau qui réservait la copie, fermait l’IA ou refusait les visiteurs laisse place à un niveau qui le permet. Elle s’ajoute à « Niveau de classification modifié », avec l’avant, l’après et le motif.
- `board.moved_out` rappelle la dernière restriction levée sur ce tableau : quand, par qui, d’un niveau à l’autre.
- L’export CSV gagne `board_withheld`, et, avec le détail, `restrictions_lifted`, `restriction_lifted_at_utc`, `restriction_lifted_by`. Les colonnes existantes gardent leur place.
- Essais : `lifted-restrictions` (serveur et parcours), `organization-audit-export`.

## Grands gestes

Attente d’un autre compte, en millisecondes, même machine, une à deux passes.

| Geste | Avant | Après |
|---|---:|---:|
| Rétablir 180 post-it | 279 à 333 | 61 à 68 |
| Poser 600 post-it | 153 | 150 à 155 |
| Retirer 600 post-it | 148 à 166 | 148 à 169 |
| Rétablir 600 post-it | 1 265 à 1 366 | 196 à 229 |
| Poser, retirer, rétablir 600 textes en gras | 381, 161, 1 542 | 181, 187, 232 |
| Une grille de 180 et 419 post-it | 293, 303, 901 | 254, 262, 281 |
| 20 zones et 580 post-it dedans | 415, 464, 1 620 | 255, 385, 386 |
| 20 tableaux et 580 post-it | 235, 301, 286 | 240, 328, 330 |

- **Rétablir par ensembles** : les objets d’une pose retirée reviennent en une écriture. Ceux que quelqu’un a touchés entre-temps, ou que quelque chose attend (copie de secours, fil, étape, verrou, surlignage), gardent le chemin d’un seul objet.
- **Mots mis en forme, fonds et contenu d’une zone** s’écrivent aussi par ensembles.
- **Copier plus de 200 objets enrichis** : la page passe par la pose de contenu, si le serveur l’annonce (`largeScenes`). 600 objets au plus, dont 60 écrits un par un.
- Essais : `long-gestures` (nombre d’écritures d’un retour), `scene-placement` (même état que l’écriture objet par objet), parcours `large-selection`.

## Restes de la 1.0.6

| Point | Suite | Essai |
|---|---|---|
| Un seul objet changé faisait perdre l’annulation d’une grande copie | Il reste, avec ce qui le porte, son groupe ou ce qu’il relie ; les autres partent. Vaut aussi au-dessous de 200 objets simples | `large-selection`, `scene-placement`, `overtaken-step` |
| « Grouper » manquait au clic droit entre 201 et 600 objets | Proposé | `large-selection` |
| Règle des membres changée, sans dire laquelle | Une ligne par règle et par sens | `editor-invitations` |
| L’aperçu d’un déplacement taisait que l’espace conserve le tableau | Dit dès l’ouverture ; aucun autre espace n’est proposé | `board-between-spaces` |
| Très grand tableau refusé à la copie | Fermé sans code : le plus chargé qu’une page puisse écrire compte environ 6 000 points, pour une limite de 8 192. Calculé, non joué | — |
| Script Windows tué pendant la copie de la clé | Le conteneur resté là part au lancement suivant | `tests/windows/canevif.mjs`, sous PowerShell 7 |

## De la 1.0.5 à la 1.0.6, un pod, k3s à trois nœuds

Vrais ZIP publiés, installés par `canevif-kubernetes.ps1` sous PowerShell 7, données inventées. Mise à jour, retour, nouvelle mise à jour : 229 tables identiques à chaque passage, la table neuve arrive vide, et le réglage des membres se retrouve après le retour. Coupures : 10,8 s, 9,7 s et 6,8 s. Aucune demande n’est restée muette plus de 11,4 s. Non joué : la Route d’OpenShift.

## Décisions prises en autonomie

- **Après une annulation partielle, « Rétablir » n’est pas proposé** pour une copie enrichie de plus de 200 objets : reposer le tout doublerait ce qui est resté.
- **Tableau à étape masquée ou à outils réservés** : une copie enrichie y reste limitée à 200 objets, car tout s’y vérifie un par un.

- **Niveau d’avant sur un tableau que l’administration n’ouvre pas** : nommé s’il venait d’une personne, tu s’il venait de l’analyse, dont il révélerait le résultat. Autre choix : tout nommer, ou tout taire. Retour : `foreignLift`, `server/organization-audit.mjs`.
- **Cent restrictions levées par personne et par jour** dans un espace ; au-delà, le tableau reste protégé.
- **Une ligne de plus** plutôt qu’un ancien type changé : qui lit le journal par programme retrouve ce qu’il connaît.
- **60 objets particuliers au plus** dans une copie de plus de 200 : à une demande près de cinq millisecondes chacun, 600 zones retiendraient les autres trois secondes. Retour : `largeSceneLimits`, `server/large-scene.mjs`.
- **Grande copie posée sur une zone déjà là** : au-delà de 60 objets, elle reste dessus sans y entrer.
- **Couper** garde ses limites : retirer et reposer sont deux gestes.

## Contrôles, 29 décembre 2026

- Suite produit entière : 4 508 essais, 4 445 réussis, 58 ignorés, cinq écarts attendus du pont. Les corrections de la seconde relecture sont venues pendant et après : 21 fichiers touchés et voisins rejoués ensuite, sans échec.
- Dix-neuf parcours voisins sous Chromium, 210 réussis ; cinq sous Firefox et WebKit.
- Quatre relectures par des agents neufs, deux de code et deux de sécurité : aucun bloquant, aucun critique ; tous les points importants et moyens corrigés. Ces dernières corrections n’ont pas été relues à leur tour. Une relecture humaine de la sécurité reste à faire.
- `canevif.mjs` sous PowerShell 7, Linux : 28 essais réussis. Windows PowerShell 5.1 : laissé à la CI.

## Reste

- **Catalogue où l’ordre des niveaux ne suit pas leurs restrictions** : un niveau plus haut mais plus permissif sur un point demande l’accord du propriétaire du tableau, et une analyse peut garder le niveau en place. À voir avec le catalogue du propriétaire.
- Un atelier qui retire l’outil « Bibliothèque » refuse aussi une copie enrichie de plus de 200 objets, avec un message.
- Une grande copie ne reprend pas les fichiers du tableau.
