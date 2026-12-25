# Lot 44, étape D5 · Ateliers repris

[Étape D](44-d-plusieurs-pods.md) · [D4, relais](44-d4-relais.md) · [ADR-0007](../../../docs/adr/0007-postgresql-et-plusieurs-pods.md)

**Un atelier ne se perd plus quand son serveur change ou redémarre.** Présentation, sous-groupes, vue retenue et curseurs masqués reviennent seuls, à la cession, après un pod tué, et aussi avec un seul pod après une mise à jour ou une panne. Un tableau en atelier peut de nouveau être cédé ; seul un appel le retient encore. Plusieurs pods restent refusés hors essai.

## Ce qui vivait en mémoire

| État | Avant | Maintenant |
|---|---|---|
| Présentation commune : étape, pause (voile), mode, commentaires ouverts, objet montré, offre de pilotage | Perdu | Repris |
| Sous-groupes : noms, places, navigation limitée | Perdu | Repris |
| Vue retenue, curseurs masqués | Perdu | Repris |
| Qui suit qui | Perdu | La page le redit au serveur en revenant |
| Manche privée et ses notes, votes, minuteur, verrou d’animateur, étapes masquées, quiz | Déjà en base | Inchangé |
| Curseurs, laser, chat de curseur, réactions, aperçus de frappe et de déplacement | Éphémère | Repart de zéro, sans dommage |

## Les règles

1. **Cacher tout de suite, montrer une fois enregistré.** Une pause part sans attendre la base ; une étape ou une révélation l’attend. Un pod tué ne peut donc pas découvrir ce que l’animateur a caché.
2. **La salle est prête avant la première personne.** La pause et les curseurs masqués sont déjà en place quand la première page reçoit le tableau.
3. **Seul l’onglet qui animait reprend la main** : même compte, même onglet, droits relus. Sinon la présentation se termine, et une page en pause reste couverte : « Présentation interrompue. Quittez-la pour revoir le tableau. »
4. **Une place attend 30 s** la page coupée sans l’avoir voulu (codes 1006, 1012, 1013). Un départ voulu, une session finie ou un droit retiré y mettent fin aussitôt, comme avant.
5. **Pendant l’absence de l’animateur, rien ne s’autorise en son nom** : commentaires suspendus, objet montré retiré jusqu’à son retour.
6. **Une pause ne se lève que par l’animateur**, pour les membres comme pour les visiteurs. Le serveur compte les levées ; un état repris d’avant la pause ne découvre personne, et l’onglet qui anime la repose de lui-même.
7. **La manche privée l’emporte** : une présentation ou des groupes enregistrés ne reviennent pas par-dessus.
8. **Une reprise qui échoue n’ouvre pas le tableau.** La page se reconnecte ; elle ne reçoit rien entre-temps.

## Ce qui est gardé en base, et quand c’est effacé

Table `live_workshops`, étape de schéma `0004-ateliers` : une table neuve, sans clé vers une table existante, posable pendant que la version précédente sert.

- **Gardé** : identifiants du tableau, de la personne qui anime, de son onglet, des zones et des participants placés ; numéro d’étape, réglages ; **noms donnés aux sous-groupes**.
- **Jamais gardé** : texte d’objet, note privée, nom ou adresse d’une personne, jeton ou empreinte de session.
- **Effacé** : à la fin de l’activité, au départ voulu de la dernière personne, au début d’une manche privée (présentation et groupes), à l’archivage. Sinon, cinq minutes après le dernier signe de vie.
- **Journaux** : un code d’erreur seulement.

## Preuves

`tests/postgres/service/workshops-resumed.test.mjs` : quatre tableaux de 120 pages à la fois, un par état.

| Coupure | 480 pages revenues, atelier compris |
|---|---|
| Cession à l’arrêt du pod | 0,8 à 1,2 s |
| Pod tué | 4,3 à 5 s |
| Un seul pod, redémarré | 2,7 s |
| Un seul pod, tué puis relancé | 2,6 s |

Chaque fois : aucune page n’a reçu la présentation sans sa pause, aucun curseur masqué, aucune note d’une autre personne ; un seul onglet anime ; la base et les journaux ne contiennent aucun contenu.

`tests/product/live-workshops.test.mjs`, essais négatifs : onglet d’une autre page du même compte, nom d’onglet emprunté par un autre compte, droits retirés pendant la coupure, animateur qui ne revient pas, manche privée lancée entre-temps, ligne ancienne ou illisible, archivage, base coupée pendant une pause, reprise qui échoue, première page revenue qui repart, bail perdu.

`tests/browser/workshop-restart.spec.mjs` : redémarrage pendant une pause, une vue retenue et des groupes, sous Chromium, Firefox et WebKit. Un observateur dans la page vérifie que la pause ne se lève à aucun instant. `visitor-stage.spec.mjs` fait de même pour un visiteur, coupé puis revenu seul après un redémarrage. Écrans regardés en 1440 et 390 px.

### Coût

120 pages, un pod, deux passages de 50 étapes chacun (`workshop-load.mjs`).

| | Avant | Après |
|---|---|---|
| Changer d’étape, reçu par tous, médiane | 4,3 à 4,6 ms | 5,3 à 6,6 ms |
| Changer d’étape, 95e centile | 6 à 6,1 ms | 6,8 à 8,9 ms |
| Changer de groupe, médiane | 32 ms | 33 à 34 ms |
| Entrer, 95e centile | 7,8 à 9,9 ms | 8,4 à 10 ms |

## Relectures

Quatre passes de sécurité par un agent indépendant, en lecture seule. **Avis final favorable** ; une relecture humaine reste à faire.

- **Corrigé** : une pause encore en attente d’écriture était oubliée à la reprise ; une reprise en échec ouvrait le tableau sans sa pause ; la première page revenue qui repartait effaçait l’atelier des autres ; la pause se levait seule après 30 s, au changement d’étape suivant une panne, à l’arrivée de sous-groupes, et chez les visiteurs à chaque coupure ; masquer attendait la base.
- **À accepter par le propriétaire** : la première limite ci-dessous.


## Contrôles

- **Suite complète sur PostgreSQL**, après la fusion avec D1, D3 et D6 : 3 777 essais, 3 714 réussis, 58 ignorés, les 5 écarts attendus.
- **Navigateurs** : 17 parcours sous Chromium, Firefox et WebKit, 360 réussis. Un seul échec, sous WebKit et sans lien (annuler pendant une coupure), réussi rejoué seul. Après la dernière fusion, seuls les deux parcours de reprise ont été rejoués : 42 réussis.
- Types, textes, construction, secrets : bons. Étape `0004` gelée.

## Décisions prises en autonomie

- **30 s d’attente.** Plus long que la reprise d’un pod tué (5 s). Conséquence : si l’animateur perd son réseau, les participants restent en présentation jusqu’à 30 s au lieu d’en sortir aussitôt. Autre option : terminer tout de suite, mais chaque micro-coupure casse l’atelier. Retour : `returnDelay`.
- **Une table à part**, plutôt qu’une colonne sur `boards`, pour rester additive. Retour : ne plus lire la table ; elle se vide seule.
- **L’onglet se nomme lui-même** (identifiant tiré au chargement). Il ne prouve aucun droit ; il départage les onglets d’un compte déjà vérifié.
- **Une pause interrompue reste couverte.** Autre option : revenir au tableau après 30 s, mais il montrerait la zone préparée. Retour : `nextPresentation`.

## Limites

- Si la base est coupée, puis que le pod meurt juste après une pause, une page qui arrive avant le retour de l’animateur ne voit pas cette pause. Celles qui suivaient restent couvertes. Si l’animateur a aussi rechargé sa page, il doit la poser puis la lever lui-même.
- Un visiteur peut ne pas apprendre la fin d’une présentation si le dernier membre termine et ferme aussitôt sa page. Il la quitte d’un geste ; rien ne se découvre.
- Un animateur qui **recharge sa page** pendant la coupure n’est plus le même onglet. Relancer la présentation la lui rend ; pour les groupes, rien à faire.
- Une page qui ne suit pas la présentation voit le tableau pendant une pause, comme avant. Une manche privée, elle, cache pour tous.
- Un visiteur qui suivait un membre coupé doit le suivre de nouveau. S’il revient avant tous les membres et que la présentation n’était pas en pause, il doit aussi la rejoindre de nouveau.
- Une grande révélation interrompue garde le reste privé, comme avant ; seule la mise en page prévue pour ce reste est à recalculer.
- Une page ancienne, encore ouverte après la mise à jour, se comporte comme avant.
