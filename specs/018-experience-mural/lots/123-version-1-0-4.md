# Lot 123 · T136 — Préparer la 1.0.4

**But.** Relire ensemble les lots 101 à 109, corriger, éprouver, puis geler la 1.0.4 avec la rigueur de la [1.0.3](100-version-1-0-3.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** Gelée sur `314df6d0`. Passe `52303374607` verte au second essai ; image `sha256:44755d03…`, essais réels réussis. Détail : [contrôles](../../../docs/operations/publication/controles.md).

## Relecture de l’ensemble

Trois agents neufs en lecture seule, page, serveur et sécurité, sur tout ce qui sépare la 1.0.3 de la 1.0.4. **Un bloquant et cinq importants, corrigés.** Un quatrième agent a relu ces corrections : aucun bloquant, un important et deux mineurs corrigés, un mineur laissé.

| Corrigé | Déjà en 1.0.3 | Essai rouge sans le correctif |
|---|---|---|
| **Bloquant.** Annuler, rétablir, ou supprimer une ligne avec son contenu : un lot refusé pour garder le travail d’une autre personne se refaisait objet par objet, et l’effaçait | Oui, sans garde ; la 1.0.4 disait en plus « Rien n’a été modifié » | `grid-history-together`, `table-contents` |
| Écriture fermée un instant (session renouvelée, vote) : le brouillon de la grille du volet se perdait | Oui | `unsaved-writing` |
| Déconnexion voulue dans un autre onglet : le texte en cours restait affiché sur l’écran de connexion | Non | `unsaved-writing` |
| Mise à jour à plusieurs pods : une session de la 1.0.3, portée par un pod ancien, était refusée par le pod neuf qui tient le tableau | Non | `sign-in-shares`, et vraie 1.0.3 (`pages-croisees`) |
| Longue file de gestes : une liste refusée pour débit repassait après la suivante | Non | `seen-writes` |
| API par jeton et participation : plafonds comptés par réseau, comme les autres entrées | Oui | `activity-audience-limits` |
| Accusé perdu entre une 1.0.3 et une 1.0.4 : écriture de cellules enregistrée, annoncée refusée | Non | `table-rich-cell-runtime` |
| Texte refusé pendant que la personne écrit ailleurs : la fenêtre prenait les lettres suivantes. Elle attend une pause. Trouvé par le banc, graine 3302 | Oui | `slow-results` |
| Texte écrit pendant qu’un déplacement de plusieurs objets s’enregistre, puis changé par une autre personne : refusé comme un texte mis en forme, il restait en brouillon et se perdait. Sans mise en forme, les deux textes sont maintenant réunis. Signalé par le lot 112, graine 11213 | Oui : 1 partie sur 3 | `slow-results` ; graine rejouée 12 fois, 0 défaut (3 rouges sur 6 avant) |
| Mot ajouté à un objet encore en cours d’enregistrement, puis liaison coupée avant l’arrivée de l’envoi : il restait en brouillon, que rien ne renvoyait. Sans mise en forme, il attend dans la file commune. Banc, graine 3402 | Non établi | `slow-results` |
| Droit d’écrire retiré au milieu d’un mot : la fenêtre rendait le début du mot sans la fin. Banc, graines 3307 et 3308 | Non établi | `slow-results` |
| Plusieurs `Ctrl+Z` donnés pendant que des déplacements s’enregistrent : l’un d’eux pouvait viser le plus ancien, être refusé et l’ôter de l’historique. Un rendu relisait la file pendant le départ du geste et lui prenait son numéro. Banc au hasard, graine 4410 : 11 rejeux rouges sur 12 avant, 12 verts sur 12 après | Même code de file | `command-queue` |
| Annulation d’un texte refusée parce que le mode privé commence : la page la prenait pour du texte tapé et posait une copie du texte commun, mots des autres compris. Banc, graine 3604 | Non établi | `late-private-writing` |
| Page rechargée ou fermée juste avant l’arrivée d’un refus : le texte quittait la file gardée pour une page qui disparaissait. Le refus attend, et la page suivante renvoie la modification. Banc, graine 3406 | Non établi | `late-private-writing`, `leaving-page` |
| Propriétés : mon propre envoi, pas encore affiché, passait pour le texte d’une autre personne | Non | `unsaved-writing`, vu une fois sous WebKit |
| Message repris d’une file : le bail du tableau se vérifie comme à l’arrivée | Oui | – |
| La restauration dit que mots de passe et identités associées reviennent aussi | Oui | – |

**Trouvé par la CI, pas par les relectures** : ranger une zone avec son contenu détachait ce contenu (lot 108, jamais publié). Corrigé, essai `canvas-packing`.

## Les deux causes à établir

- **`canvas-comment-threads:391`** : l’essai. Il comptait la pastille du brouillon pour celle du commentaire, puis cliquait dans la bulle encore ouverte. Un menu ouvert ailleurs pendant l’envoi reste bien ouvert : essayé. Playwright 1.66.1, qui n’y était pour rien, est reprise ici ; la PR nº 11 peut se fermer.
- **`pod-trials`, 15,8 et 20,1 s** : deux délais qui expirent l’un après l’autre, dans le relais entre pods, et une foule d’essai qui ne ressemblait pas à de vraies pages.
  - **Mécanisme.** Quand un tableau change de pod, le nouveau, occupé à 100 %, n’accepte qu’une dizaine de liaisons par seconde ; au bout de 2 s, le relais abandonnait celles qui attendaient leur poignée de main, et toutes recommençaient ensemble. Après 9 s, il répondait « indisponible », la page essayait l’autre pod et reperdait 9 s.
  - **Corrigé** : un pod occupé n’est plus pris pour un pod injoignable (`server/pod-relay.mjs`, `handshake`). Essai rouge avant : `tests/product/pod-relay.test.mjs`. Un pod mort ou figé se voit toujours en quelques secondes, par la surveillance et le bail.
  - **La foule de l’essai** ne s’annonçait pas comme la page d’aujourd’hui : le serveur la prenait pour une page d’avant la 1.0.0 et relisait la base, à l’arrêt, à chaque texte. Elle s’annonce maintenant comme la vraie page.
  - **Une vraie personne peut-elle attendre 20 s sur quatre cœurs ?** Pas dans ces mesures : 0,8 s au plus sans autre charge, et le tableau ci-dessous sous une charge très supérieure. La mise à jour **depuis** la 1.0.3 garde l’ancien délai tant qu’un pod ancien relaie.

| Attente la plus longue, 120 personnes, mise à jour puis retour | 1.0.3 | 1.0.4 sans le correctif | 1.0.4 |
|---|---|---|---|
| Quatre cœurs, trois épreuves à la fois et quatre calculs sans fin, foule d’avant | 21,6 s | 14,2 s (et 22,5 s avec les bancs) | 17,8 s |
| Même charge, pages comme aujourd’hui | 5,1 s | 3,9 s | 3,6 s |

## Page d’une version, serveur de l’autre

Vraie 1.0.3 (`1f56e3ed`) et 1.0.4, HTTPS, dans les deux sens : `scripts/agent/essais/pages-croisees.spec.mjs`.

- Déplacer, supprimer et écrire pendant l’arrêt : tout s’enregistre sur l’autre version, **y compris après la reconnexion demandée en HTTPS**.
- Direct, annulation, puis série privée de 60 post-it, révélée et vue par l’autre personne : réussis.
- Deux pods de versions différentes, pages et pannes au hasard (`STORM_AUTRE`) : graines 3101 à 3106, 0 défaut.
- Une fenêtre jamais ouverte avant la mise à jour ne s’ouvre pas dans une page ancienne. La page propose de recharger. Même comportement qu’avant.

## Après la mise en ligne, un vrai Windows

`.github/workflows/version-en-ligne.yml`, appelé par le bouton après la publication. PowerShell 5.1 et 7 : la ligne à coller télécharge, vérifie et décompresse, puis s’arrête à la question « Comment l’installer ? ». `mise-a-jour.ps1` lit la liste des versions sous l’ancien et le nouveau nom. Rien n’est installé ; droit de lecture seul, actions épinglées.

Joué sur la 1.0.3 en ligne, passe `52250633130` : **réussi**. GitHub répond 301 pour l’API comme pour le téléchargement. La phrase inexacte de la 1.0.3 sur le renommage est corrigée.

## Rouges de la passe `52250633189`, causes établies

| Rouge | Cause |
|---|---|
| `canvas-packing` | Défaut du lot 108, ci-dessus |
| `sticky-clear`, `sticky-frame-drop`, `diagram-frame-move` | Le renvoi dit maintenant ce que son auteur voyait (lot 104) ; l’essai le vérifie à part |
| `slow-results`, trois | L’objet changé par une autre personne n’est plus supprimé (lot 104) ; l’essai attendait l’inverse |
| `languages-files`, `random-gestures` | La fenêtre demande avant de jeter une saisie (lot 102) ; l’essai et le banc y répondent |
| `new-area-table-typing` | La touche attend la note de grille au lieu de se perdre (lot 108) |
| `sticky-selection-fill` | Un panneau ouvert à la souris rend le clavier au tableau (lot 101) |
| `kanban`, Firefox | L’essai lisait l’envoi avant que Firefox ne l’annonce |
| `long-gestures` | L’essai retirait parfois l’accès après la lecture ; il le retire toujours pendant |

## Bancs à graines neuves

| Banc, sur `6ccd6954` | Graines | Résultat |
|---|---|---|
| Plusieurs personnes, avec pannes | 3301 à 3308 | 6 sans défaut ; 3307 et 3308 : fin de mot perdue, corrigé |
| Annulations sans arrêt | 3401 à 3408 | 6 sans défaut ; 3402 : corrigé ; 3406 : corrigé |
| Gestes au hasard, 0 et 30 objets | 4401 à 4412 | 23 parties sur 24 ; 4410 : corrigé |
| Croquis | 71 à 78 | Sans défaut |
| Versions 1.0.3 et 1.0.4 mêlées | 3501 à 3506 | Sans défaut |

Sur `d8863ba3`, les graines 3307, 3308 et 3402 sont vertes. Graines neuves : 3601 à 3604 (3604 : corrigé), 3701 à 3704, 3801 à 3803 et 4501 à 4512 sans autre défaut de la page. Restent deux rouges :

- 3406, un vrai défaut, corrigé : le refus d’un texte arrivait pendant que la page se rechargeait.
- 4504, un artefact : un texte tourné, importé avec une hauteur qui ne suit pas son contenu. Dès qu’on l’écrit, elle le suit ; « Annuler » ne rend pas la hauteur importée.

Sur `5c28e320`, 3604 est verte, ainsi que dix graines neuves : 3901 à 3905 et 3911 à 3915.

Ces correctifs ont été relus à part : aucun point bloquant, deux importants et trois mineurs, tous repris. Un texte sans mise en forme attend maintenant dans la file commune dès le départ, sous un seul numéro. Une page qui s’en va ne retient que les refus qui rendent un texte, 4 secondes au plus.

120 personnes qui écrivent ensemble sur 2 000 objets, deux essais par version, sur la même machine de quatre cœurs. Rien n’est perdu, et les deux versions se valent :

| | 1.0.3 | 1.0.4 |
|---|---|---|
| Modifications enregistrées | 64 946 et 65 059 | 66 172 et 66 415 |
| Délai médian, pendant un vote | 1,9 et 2,0 s | 1,5 et 1,9 s |
| Délai médian, en présentation | 2,6 et 2,9 s | 2,6 et 3,0 s |
| Délai médian, en suivi | 1,8 et 1,7 s | 1,7 et 1,7 s |

Sur machine chargée, `slow-results` peut rougir sous WebKit à la pose d’une vidéo : l’essai retient la réponse plus de 8 secondes, et la page abandonne la commande en le disant.

## Gel sur `314df6d0`

- **Bancs** : 23 parties avec pannes, dont 11213 six fois, sans défaut. Au hasard, 14 parcours sur 15 ; 4604 est un texte importé avec une hauteur impossible, comme 4504, et la 1.0.3 donne le même résultat.
- **Rouge WebKit du premier essai**, `dynamic-table:232` : case décochée à l’espace, puis frappe immédiate. La page croit la cellule changée par quelqu’un d’autre et garde le texte dans le champ. En rafale : 15 fois sur 72 en 1.0.4, 19 sur 72 en 1.0.3. **À corriger en 1.0.5.**
- **Rouge serveur de la passe `52313397488`** (même code), `live-workshops`, « un curseur masqué s’est montré » : l’essai cherchait « 4321 » dans tout le journal, identifiants et dates compris. Mesuré : 0,3 % de faux rouge par passage ; le journal de la CI ne garde pas de quoi le voir dans ce passage précis. 660 redémarrages avec retards injectés : aucune place masquée reçue. Le code en cause est celui de la 1.0.3. L’essai lit maintenant la place écrite comme un nombre ; il rougit si l’on casse le masquage.

## Décisions prises en autonomie

| Choix | Autre option | Pourquoi, et comment revenir |
|---|---|---|
| Une déconnexion voulue oublie les textes de tous les onglets | Les montrer sur l’écran de connexion | Règle déjà suivie pour les saisies gardées. Revenir : `watchDepartures` dans `App.tsx` |
| Une liste de gestes au-delà du débit attend au serveur | La refuser, comme avant | L’ordre des gestes reste celui de leur auteur. Revenir : `awaitCredit` |
| La session d’avant n’est reconnue que portée par un autre pod | La reconnaître partout pendant la mise à jour | La protection du lot 109 vaut pour toute arrivée directe |

## Reste

- Brouillon **mis en forme** refusé : il reste sous les yeux, avec « Fermer le brouillon ». Échap ou ce bouton le ferment sans le rendre, comme en 1.0.3.
- `canvas-rich-text:837` sous Firefox : rouge une fois sur deux dans ce conteneur, aussi sur la 1.0.3 ; le texte à l’écran est juste, et la CI est verte. `slow-results:95` sous WebKit : rouge seulement au milieu du fichier entier, sur une machine chargée. Causes non établies.

- Retour en 1.0.3, puis nouvelle 1.0.4, sur un navigateur partagé : une session de la première 1.0.4, encore valable, peut revenir. Se déconnecter avant un retour.
- **Limite acceptée par le pilotage, à écrire dans la page** : 110 visiteurs qui écrivent tous, avec 20 membres sur 1 000 objets, arrêtent le serveur jusqu’à 390 ms (1 396 ms en 1.0.3). Quand un seul membre écrit : 47 à 70 ms. Le partage de la différence ira en 1.0.5.
- Grille du volet enregistrée à l’instant où l’écriture se ferme, puis refusée : les cellules ne sont pas rendues. Déjà en 1.0.3.
- Une relecture humaine de la sécurité reste à faire.
