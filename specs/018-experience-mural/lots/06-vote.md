# Lot 06 · Voter sur les objets

**But.** [Référence, section 9, Vote](../reference-mural.md#9-animation). Tâche T15.

**Choix technique** (voir le [plan](../plan.md), choix 5 et 7) : une session de vote est une activité de `board_activities`, type `text` avec `settings.voting`, réponses dans `board_activity_responses` et `board_activity_guest_responses`. Résultat au format des réponses libres : `{ responseCount, entries: [{ label, count }] }`. Aucun changement de schéma. Code dans un module `server/voting.mjs`, exclu de la liste d’activités ordinaire et des anciens navigateurs. Capacité négociée par `?voting=1` ; une réponse 404 masque la commande. Rédiger `docs/adr/0003-…`.

**Repères.** Une seule activité active par tableau (`board_activities_one_active`). `results.responseCount` doit égaler membres plus invités à la clôture. Réponse versionnée (`expectedResponseVersion`). 2 000 votants, 100 lignes de résultat. Supprimer une session supprime ses réponses.

**À livrer.** Réglage de la session, invitation, vote au clic et retrait à `Maj`+clic, appui long au toucher, barre de session, bulles de compte, page de résultats, export CSV, suppression, visiteurs votants. Vote anonyme, droits vérifiés côté serveur, essai avec 120 votants simultanés.

**Résultat.** Livré le 22 décembre 2026. Le parcours a été refait par le [lot 77](77-saisie-et-retours.md#parcours-de-vote) : là où les deux fiches diffèrent, la sienne vaut. Code : `server/voting.mjs`, `server/voting-objects.mjs`, `src/facilitation/` (`use-voting.ts`, `Voting*.tsx`). Décision : [ADR-0003](../../../docs/adr/0003-votes-sur-les-objets.md).

- **Lancer** : « Animer › Vote › Lancer un vote » : nom, votes par personne, types d’objets ou sélection, qui peut terminer. Réservé au propriétaire.
- **Voter** : invitation dans une barre noire en haut, puis un clic par vote ; `Maj`+clic ou appui long pour retirer. Une bulle montre ses propres votes. Un glisser déplace la vue. « Voter depuis une liste » sert au clavier et au lecteur d’écran.
- **Terminer** : confirmation, puis résultats en plein écran : sessions, objets classés, votes, votants, « Afficher sur le tableau », export CSV, suppression.
- **Visiteurs** : ils votent par un lien de contribution, sans lancer ni terminer.
- **Anonymat** : seul le nombre de votants est montré. Curseur, laser et vue d’une personne qui vote ne partent plus. Les bulletins sont effacés à la clôture. Dès un votant, les totaux sont montrés, sur le tableau et dans le CSV compris ; un avertissement le dit avant de voter et avant de terminer. Supprimer des objets pendant le vote ne le fait pas disparaître.
- L’ancien vote à options reste dans « Animer › Vote › Question à choix ».

**Contrôles sur le code final** : types et construction ; suite produit, 1 990 tests, 1 932 réussis, 0 échec, 58 ignorés par la suite ; essai avec 120 votants simultanés, aucun vote perdu ; `voting`, 4 parcours réussis (1440 px, 390 px, sélection, coupure et zone verrouillée) ; 8 autres fichiers, 97 réussis. Avant les dernières corrections de la barre et de l’envoi, 36 fichiers voisins ont été joués : les échecs restants sont `touch-object-context-menu` (4, déjà dans la fiche du lot 02), `board-tools:33` (échoue aussi avant ce lot) et `touch-navigation:67` (intermittent, même écart avant ce lot, réussi au dernier passage). Les autres parcours n’ont pas été rejoués. Écrans regardés à 1440 px et 390 px, avec un membre et un visiteur qui votent.

Relectures indépendantes : code, sécurité, puis contre-lecture des corrections. Constats corrigés, ou inscrits ci-dessous.

**Écarts qui restent**

- **Un ou deux votants** : le résultat peut révéler le choix de chacun, comme dans Mural. Le propriétaire a demandé le 22 décembre 2026 de le montrer avec un avertissement, à la place d’un minimum de trois votants. Changement fait dans le lot 07. Une session déjà close sans totaux garde son message.
- **Qui vote encore** : Mural le montre ; Canevif donne seulement un nombre, pour ne pas suivre une personne.
- **Base et sauvegardes** : pendant la session, un bulletin y est lié au compte. Le délier demanderait un changement de schéma.
- **Déduction** : un vote unanime, une entente entre votants ou des bulletins de visiteur ajoutés par le propriétaire peuvent encore révéler un choix.
- **Visiteur** : rouvrir le lien dans un autre navigateur permet de voter à nouveau. Un lien en lecture seule ne permet pas de voter.
- **Animation** : seul le propriétaire lance et supprime ; plusieurs animateurs demanderaient un rôle nouveau.
- **Actualisation** : relecture toutes les deux à trois secondes. Charge à 2 000 votants non mesurée.
- **Nombre en direct** : dès trois votants, il compte aussi les bulletins dont tous les objets ont été supprimés. Le résultat final est exact.
- **Limites** : 20 votes par personne, 200 objets dans une sélection, 100 objets classés ; lignes et tracés exclus.
- **Retour à l’image précédente** : terminer les votes avant ; elle les montrerait comme des réponses libres. Compatibilité vérifiée sur la forme des données, pas avec l’image elle-même.
- **Référence** : les pages d’aide de Mural sur le vote refusent la lecture automatique ; `Maj`+clic vient de la référence du dépôt.
