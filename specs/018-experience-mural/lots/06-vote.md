# Lot 06 · Voter sur les objets

**But.** [Référence, section 9, Vote](../reference-mural.md#9-animation). Tâche T15.

**Choix technique** (voir le [plan](../plan.md), choix 5 et 7) : une session de vote est une activité de `board_activities`, type `text` avec `settings.voting`, réponses dans `board_activity_responses` et `board_activity_guest_responses`. Résultat au format des réponses libres : `{ responseCount, entries: [{ label, count }] }`. Aucun changement de schéma. Code dans un module `server/voting.mjs`, exclu de la liste d’activités ordinaire et des anciens navigateurs. Capacité négociée par `?voting=1` ; une réponse 404 masque la commande. Rédiger `docs/adr/0003-…`.

**Repères.** Une seule activité active par tableau (`board_activities_one_active`). `results.responseCount` doit égaler membres plus invités à la clôture. Réponse versionnée (`expectedResponseVersion`). 2 000 votants, 100 lignes de résultat. Supprimer une session supprime ses réponses.

**À livrer.** Réglage de la session, invitation, vote au clic et retrait à `Maj`+clic, appui long au toucher, barre de session, bulles de compte, page de résultats, export CSV, suppression, visiteurs votants. Vote anonyme, droits vérifiés côté serveur, essai avec 120 votants simultanés.

**Résultat.** À remplir par la sous-session.
