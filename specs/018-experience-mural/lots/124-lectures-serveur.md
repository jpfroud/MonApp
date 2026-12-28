# Lot 124 · T142 — Lectures et transferts du serveur

**But.** Version 1.0.5. Suite des lots 106 et 107 : aucun arrêt du fil principal au-delà de 200 ms, et des places de transfert que chacun peut obtenir. L’ordre « tout ce qui est reçu est écrit avant un changement de droit » ne change pas.

**État.** Points 1 à 4 faits. Point 5 : trois sujets sur treize, voir « Reste ».

## Fait

| Sujet | Changement |
|---|---|
| Départ d’un visiteur | Étape de schéma `0006-historique-visiteurs` : un index sur `author_id` pour les douze tables d’historique. Elle ne fait qu’ajouter et se pose pendant le service, sans retenir une écriture |
| Dépôts et téléchargements | Une place se juge au débit (`server/steady-transfers.mjs`) : 64 Kio/s en moyenne après quinze secondes, trente secondes au plus sans octet. Seize places au lieu de quatre, dont douze au plus pour un espace ; une par compte pour un dépôt, deux pour un téléchargement. Quand tout est pris, un transfert resté sous 96 Kio/s cède la sienne. La mémoire se prend au fil des octets reçus. Même règle pour l’archive de plusieurs tableaux |
| Stockage des fichiers | `CANEVIF_FILES_MAX_MIB`, 512 sans réglage. Au-delà du quart, un espace, ou un compte hors de tout espace, laisse le dernier quart aux autres. Un espace seul, ou seul à avoir des fichiers, garde toute la place, comme un compte seul. Deux messages nouveaux : installation pleine, part atteinte |
| Liaisons en direct | Budget d’octets par compte, compté avant la lecture d’un message (`server/live-health.mjs`) ; seules les écritures portent de gros messages. Contrôle de présence à contenu tiré au sort. Budget épuisé, la liaison ralentit sans rien perdre. Pendant un long envoi, des octets qui avancent valent la même preuve, à 8 Kio/s comme pour les réponses ordinaires. Au-delà de 128 Mio en attente pour un compte, ses envois arrêtés cèdent, sinon la nouvelle page revient plus tard |
| Sessions fermées ailleurs | Une seule lecture pour toutes les sessions, toutes les cinq secondes au lieu de vingt-cinq |
| Journal du tableau, flux par jeton | Chaque moitié de la lecture s’arrête à une page |

## Décisions prises en autonomie

- **Table `board_visitor_note_history_v13` sans index** : elle appartient à un contrat facultatif, éteint, dont l’étape est gelée. À ajouter avant d’ouvrir ce contrat.
- **Place de stockage par défaut inchangée** (512 Mio) : l’augmenter grossit la base et ses sauvegardes, au choix de l’exploitant. Un espace seul ne perd rien (demande du pilotage). Conséquence acceptée : tant qu’aucun autre espace n’a de fichier, il peut prendre aussi la place des comptes hors espace. Les fichiers déjà posés restent toujours.
- **Sous l’affluence, couper le plus lent sous 96 Kio/s**, plutôt que refuser tout le monde. Une liaison à 1 Mbit/s reste au-dessus.
- **Les lectures d’un lecteur comptent huit fois** dans son budget : il n’écrit rien.

## Mesures

Même machine, quatre cœurs, PostgreSQL local, données inventées.

| Mesure | Avant | Après |
|---|---|---|
| Effacer 50 liens échus, 250 000 lignes d’historique | 14 355 ms | 346 à 379 ms |
| Poser l’étape sur 250 000 lignes, deux pods en service | — | 498 à 598 ms, aucune écriture refusée |
| Déposer 8 Mio à 1 Mbit/s | coupé à 20 s | réussi en 67 s |
| Lire le journal, 60 000 modifications, statistiques à jour | 187 à 215 ms | 7 à 34 ms |
| Gros messages en direct hors écriture, six liaisons | 240 acceptés | 6, liaisons fermées |

Sans statistiques, le journal ne gagne rien (environ 200 ms) : PostgreSQL les tient à jour seul en service. Cinquante liens effacés d’un trait dépassaient encore 200 ms : ils partent maintenant par dix, un quart de seconde entre deux parts. Ce découpage n’a pas été mesuré.
Non mesurés : le stockage et la vérification des sessions avec beaucoup de lignes ou de personnes, les transferts lents en HTTPS et en téléchargement.

## Relectures de sécurité

Première, `enterprise-security-reviewer` : un bloquant (page silencieuse coupée), deux importants (place d’archive perdue, fichier copié compté plusieurs fois), sept mineurs. Seconde, sur ces corrections : un bloquant (arrivée refusée après l’envoi du tableau), trois importants (onglets au repos, reprise après une retenue, débit partagé), un mineur. Tous corrigés. Troisième, neuve, sur ces dernières corrections : aucun bloquant, deux importants (retenues courtes qui effaçaient le crédit d’une longue, files de liaisons déjà fermées hors du compte à plusieurs pods), quatre mineurs. Tous corrigés ; essais ajoutés pour le crédit, son oubli, la dette d’une liaison neuve et le premier paquet tardif. Les files à plusieurs pods et l’avance mesurée au plafond n’ont pas d’essai. Ces dernières corrections n’ont pas été relues.

## Reste

- Point 5 : ouvertures répétées d’un tableau lourd, lectures restées sur le fil principal, relevés d’activité ouverts ensemble, commentaires en rafale, favori pendant un gros geste, version d’un gros tableau, page « Personnes », grille de post-it, statistiques après un gros import.
- Grande réouverture et grande pose : toujours une seule écriture de 0,5 à 0,7 s (lot 107).
- Un transfert à la fois par sens reste jugé seul ; un dépôt et un téléchargement simultanés ne se partagent pas le seuil.

## Contrôles

- `pnpm check`, `pnpm build`, schéma figé, détection de secrets : bons.
- Domaines touchés, sur PostgreSQL : 53 fichiers, 405 essais, 401 réussis, 3 ignorés, 1 échec dans un essai nouveau dont la mise en scène coupait l’onglet témoin ; corrigé, rejoué trois fois avec succès. Archives et gros tableaux : 13 sur 13.
- 450 Mio posés par un seul espace en 1.0.3, puis dépôts en 1.0.5 : acceptés ; la part ne joue qu’une fois qu’un autre espace a un fichier (`files-storage.test.mjs`).
- La 1.0.3 et la 1.0.4 redémarrent sur la base munie de l’index, sans commande ; deux pods y écrivent pendant la pose (`visitor-history-index.test.mjs`).
- `damaged policy rows…` (`organization-sso-policy-registry`) échoue sous le pont d’essai, avec le lot comme sans lui.
- Après fusion avec la 1.0.4 : 376 essais, 373 réussis, 3 ignorés ; index essayé avec le commit gelé de la 1.0.4 (314df6d0). L’envoi de la page attend 150 s, au-delà des 143 s que le serveur laisse à 8 Mio.
- Suite entière : revient à la CI après le push.
