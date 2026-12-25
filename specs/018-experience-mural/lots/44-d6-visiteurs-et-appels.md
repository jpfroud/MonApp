# Lot 44, étape D6 · Visiteurs, appels et effets entre tableaux

[Étape D](44-d-plusieurs-pods.md) · [D4, relais](44-d4-relais.md) · [ADR-0007](../../../docs/adr/0007-postgresql-et-plusieurs-pods.md)

**Un visiteur, un public ou une copie liée fonctionnent quel que soit le pod.** Avec un seul pod, rien ne change. Plusieurs pods restent refusés hors essai.

## Ce que cela garantit

1. **Visites.** Une page de visite arrive sur n’importe quel pod. Son tableau se lit dans sa session, en base, et le pod de ce tableau la sert : mêmes droits, mêmes limites, même salle que les membres.
2. **Lien retiré, visite quittée : plus rien, sur aucun pod.** Chaque liaison relit ses droits en base toutes les 250 ms. Aucune annonce n’est nécessaire : une annonce perdue ne laisse rien ouvert.
3. **Public d’une activité.** Tout est en base : chaque pod répond, sans relais. Une réponse renvoyée à un autre pod ne compte qu’une fois.
4. **Copie liée.** Changer une grille depuis sa copie n’écrit que l’origine. La demande va donc au pod de l’origine, qui l’enregistre et la publie dans l’ordre. Renvoyée avec le même identifiant, elle ne se fait qu’une fois, même si ce pod meurt entre-temps.
5. **Indications données hors d’un tableau.** Nom d’une personne, étiquettes d’un espace, règle des liens visiteurs, règle des fichiers, suppression d’un salon, étiquette posée par une analyse : les pages ouvertes sur les autres pods l’apprennent.
6. **Appel entre personnes.** Il s’arrête quand le tableau change de pod, et le tableau le dit : « L’appel a été coupé par une reconnexion au tableau. Vous pouvez le reprendre. » Micro et caméra se coupent ; rien ne repart sans que la personne le demande.

## Comment

- `boardPlace` (`server/index.mjs`) désigne le tableau d’une demande : celui de l’adresse, celui de la visite, ou l’origine d’une copie. Le pod qui la reçoit refait ce calcul lui-même. L’origine n’est cherchée que pour qui peut lire les deux tableaux.
- Les visites ont leur propre part du relais, comptée dès qu’elles attendent un autre pod : 192 demandes, dont 48 par tableau et 16 par visite, et 1 024 liaisons. Les envois en ont moins (32 par tableau, 8 par visite) : il reste toujours de quoi lire. Une place partagée s’attend 3 s, puis la page réessaie. Elles ne prennent jamais les places des membres.
- Le tableau d’une visite se relit au plus une fois par seconde. Les témoins inconnus se comptent par adresse : 1 200 par minute. Le corps d’un envoi a deux minutes pour arriver, et n’est pas lu si la visite ne peut pas écrire.
- Après un changement de pod, les retours d’une visite, pendant 15 s, ne comptent pas dans la limite par adresse, six par minute au plus : une salle entière derrière une seule adresse revient d’un coup.
- `server/pod-echo.mjs` redonne les indications. L’annonce ne porte que des identifiants ; chaque pod relit en base ce que ses pages doivent voir.
- Un changement sans nouvelle révision, comme un membre retiré d’une carte, s’annonce avec sa transaction (`objects`) : les autres pods oublient leur copie du tableau.

## Ce que D4 refusait, ligne par ligne

| Refus de D4 | Maintenant |
|---|---|
| Routes et liaison des visiteurs (`visits_unavailable`) | Servies par le pod du tableau. Le refus n’existe plus |
| Public d’une activité | Servi par chaque pod |
| Second tableau tenu ailleurs | La seule écriture concernée, la grille d’une copie liée, va au pod de l’origine |
| Archivage en lot : un tableau ouvert ailleurs compte comme occupé | Gardé pour l’instant : ce pod ne sait pas si des sous-groupes travaillent là-bas. D5 l’enregistre en base ; le refus se retire dès que D5 est poussée |
| Indications hors d’un tableau | Reçues partout |
| Appel entre personnes, terminé à la cession | Toujours terminé, et annoncé |
| Appels de groupe : démarrage refusé | Gardé, seulement s’ils sont allumés (`MONAPP_BOARD_GROUP_CALLS=1`) |

La fiche D4 disait que PostgreSQL refuse d’écrire dans un second tableau tenu ailleurs. C’est inexact : le bail contrôlé est celui du tableau nommé, et le verrou commun à tous les pods garde la base juste. Le risque était que les pages de l’autre pod n’apprennent rien.

## Appels de groupe : ce que plusieurs pods demandent

Rien n’est commencé. Il faudrait :

1. **Les admissions en base**, avec le numéro du bail : aujourd’hui elles vivent dans la mémoire d’un pod.
2. **Un seul maître du relais média** à la fois, par un bail à lui. Le superviseur n’accepte qu’un détenteur ; deux pods se couperaient l’un l’autre.
3. **La reprise d’un appel** par le nouveau pod sans rouvrir les jetons déjà donnés, ou sa coupure confirmée avant de rouvrir.
4. **La même coupure confirmée** avant une manche privée, même quand le relais est tenu par un autre pod.
5. **La route `/signal`** vers le relais, quel que soit le pod qui reçoit la page.

## Preuves

Deux serveurs complets sur la même base (`tests/postgres/service/pod-visits.test.mjs`, `pod-beyond.test.mjs`).

| Essai | Résultat |
|---|---|
| Visite par l’autre pod : gestes, écriture, présentation, vote, présence | Reçu et enregistré une fois |
| Neuf demandes sans droit, envoyées à chaque pod | Même code et même réponse |
| Lien retiré, visite quittée, lien passé en lecture | Plus rien sur aucun pod |
| Pod du tableau arrêté, tué, isolé | Silence le plus long : 0,2 s, 4,4 s et 4,3 s ; rien de perdu |
| 45 visites de deux pages derrière une seule adresse, pod arrêté | Toutes reviennent |
| Grille d’une copie : deux envois simultanés, un renvoi | Une seule écriture, une seule révision |
| 12 changements depuis la copie mêlés à 48 gestes sur l’origine | Révisions reçues sans trou |
| Pod de l’origine tué pendant l’envoi | Fait une fois |
| Nom, étiquettes, règle des liens, salon supprimé depuis l’autre pod | Reçus ; une page d’un autre espace ne reçoit rien ; aucun nom dans les annonces |
| Appel entre deux pods, pod arrêté | Coupé avec reconnexion, puis repris sur l’autre |
| Appels de groupe allumés, puis éteints | Démarrage refusé, puis accepté |
| Pod figé, 500 lectures de la même visite | 16 attendent, les autres sont refusées aussitôt ; un membre d’un autre tableau écrit toujours en moins de 1,5 s |
| 32 envois jamais finis d’un même lien | Ses envois attendent, ses lectures passent ; un autre lien lit et écrit |
| Envoi par un lien en lecture : note, vote, commentaire | Refusé sans attendre le corps |
| 48 visites, 144 lectures ensemble par l’autre pod | Toutes servies |
| Tableau inoccupé rouvert sans cesse | La limite par adresse finit par refuser |
| Pod de l’origine figé, personne sans droit sur elle | 404 aussitôt |
| Appel coupé, dans un vrai navigateur | Message affiché, micro éteint, appel repris |
| Visiteurs, public d’une activité et appels : 22 fichiers sous trois moteurs | Chromium 177 sur 177. Firefox et WebKit : 173 réussis, 3 ignorés et 1 échec chacun (`visitor-outage:215`, `languages-visitors:18`), alors que la machine était chargée ; rejoués seuls, les deux passent 4 fois sur 4. Cause non établie |

Une relecture de sécurité indépendante n’a trouvé aucun accès indu. Ses deux points importants, sur la disponibilité, et ses cinq points mineurs sont corrigés. Une dernière relecture des corrections ne trouve rien de nouveau, critique ou important.

## Limites

- Une indication part après son changement. Si le pod meurt entre les deux, une page garde l’ancien affichage jusqu’à sa prochaine lecture. Aucun droit n’en dépend.
- Un visiteur qui arrive pendant une cession peut voir « Réessayer ».
- Un pod porte au plus 1 024 pages de visite tenues par d’autres.
- Aucun essai sur un vrai cluster.
- Des visites complices sur six liens peuvent prendre toutes les places d’envoi des visiteurs d’un pod. Les membres n’en souffrent pas.
- Un visiteur qui ouvre un grand tableau tenu ailleurs, en même temps que toute une salle, peut lire « momentanément indisponible » après 3 s d’attente ; il doit alors réessayer lui-même.
- Une page de visite peut recevoir quelques refus 503 pendant qu’un pod mort est remplacé ; elle réessaie.
- **Modèle publié depuis un tableau ouvert ailleurs** : tant que D5 n’est pas poussée, des sous-groupes en cours là-bas ne l’empêchent pas.
- **Nouvelle version automatique** : si un autre pod la crée, la liste ouverte chez le propriétaire se met à jour à la prochaine lecture.

## Décisions prises en autonomie

- **Le public ne passe pas par le relais** : 2 000 répondants le rempliraient, et rien ne dépend d’une salle.
- **L’appel ne se rétablit pas seul** : rallumer un micro sans geste de la personne surprendrait.
- **Un étranger reçoit le même 404 sur tous les pods**, y compris quand une route commence à écrire avant de vérifier son droit.
- **L’archivage en lot reste prudent** jusqu’à D5 : refuser à tort vaut mieux que livrer un travail privé.
