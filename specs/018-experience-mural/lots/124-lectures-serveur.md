# Lot 124 · T142 — Lectures et transferts du serveur

**But.** Version 1.0.5. Suite des lots 106 et 107 : aucun arrêt du fil principal au-delà de 200 ms, et des places de transfert que chacun peut obtenir. L’ordre « tout ce qui est reçu est écrit avant un changement de droit » ne change pas.

**État.** Points 1 à 4 faits. Point 5 : trois sujets sur treize, voir « Reste ».

## Fait

| Sujet | Changement |
|---|---|
| Départ d’un visiteur | Étape de schéma `0006-historique-visiteurs` : un index sur `author_id` pour les douze tables d’historique. Elle ne fait qu’ajouter et se pose pendant le service, sans retenir une écriture |
| Dépôts et téléchargements | Une place se juge au débit (`server/steady-transfers.mjs`) : 64 Kio/s en moyenne après quinze secondes, trente secondes au plus sans octet. Seize places au lieu de quatre, dont douze au plus pour un espace ; une par compte pour un dépôt, deux pour un téléchargement. Quand tout est pris, un transfert resté sous 96 Kio/s cède la sienne. La mémoire se prend au fil des octets reçus. Même règle pour l’archive de plusieurs tableaux |
| Stockage des fichiers | `CANEVIF_FILES_MAX_MIB`, 512 sans réglage. Au-delà du quart, un espace, ou un compte hors de tout espace, laisse le dernier quart aux autres. Deux messages nouveaux : installation pleine, part atteinte |
| Liaisons en direct | Budget d’octets par compte, compté avant la lecture d’un message (`server/live-health.mjs`) ; seules les écritures portent de gros messages. Contrôle de présence à contenu tiré au sort. Pendant un long envoi, des octets qui avancent valent la même preuve, à 8 Kio/s comme pour les réponses ordinaires. 128 Mio en attente au plus par compte |
| Sessions fermées ailleurs | Une seule lecture pour toutes les sessions, toutes les cinq secondes au lieu de vingt-cinq |
| Journal du tableau, flux par jeton | Chaque moitié de la lecture s’arrête à une page |

## Décisions prises en autonomie

- **Table `board_visitor_note_history_v13` sans index** : elle appartient à un contrat facultatif, éteint, dont l’étape est gelée. À ajouter avant d’ouvrir ce contrat.
- **Place de stockage par défaut inchangée** (512 Mio) : l’augmenter grossit la base et ses sauvegardes, au choix de l’exploitant. Conséquence : un espace seul sur son installation s’arrête à 384 Mio ; relever le réglage lui rend sa place. Les fichiers déjà posés restent.
- **Sous l’affluence, couper le plus lent sous 96 Kio/s**, plutôt que refuser tout le monde. Une liaison à 1 Mbit/s reste au-dessus.
- **Les lectures d’un lecteur comptent huit fois** dans son budget : il n’écrit rien.

