# Sessions et sous-sessions

Demande du propriétaire (22 décembre 2026) : économiser le quota. Une session longue relit tout son contexte à chaque étape. Le travail se fait donc en sous-sessions courtes, une par lot, archivées une fois le lot livré, sous une session parente qui garde peu de contexte.

## Session parente

Elle coordonne et ne développe pas. Un message du propriétaire passe avant tout le reste : corriger la fiche du lot concerné, ou en écrire une nouvelle.

1. Lire le haut de `docs/plans/current.md` et le tableau des lots de `specs/018-experience-mural/tasks.md`. Ne pas ouvrir `src/App.tsx`, `src/Canvas.tsx` ni `server/store.mjs`.
2. S’abonner à la [PR nº 5](https://github.com/jpfroud/MonApp/pull/5) (`subscribe_pr_activity`). Une seule session à la fois en reçoit les événements.
3. Ouvrir une sous-session par lot prêt avec `create_session` : `source_url` de ce dépôt, `source_revision` et `outcome_branch` à `codex/canevif-suite-v3`, titre `Canevif · lot NN · …`, `effort` toujours indiqué (voir « Choisir l’effort »), sans `model`. Deux lots en parallèle au plus, jamais deux qui réécrivent la même partie de l’interface.
4. La consigne tient en quelques lignes : le fichier du lot, cette page, l’identifiant de la session parente (`get_session` sans argument) et ce qui a changé depuis. Tout le reste est dans le dépôt.
5. Terminer son tour. La sous-session rend compte par `send_message`. Une fin normale peut rester muette : prévoir un rappel `send_later` toutes les deux heures, puis lire `get_session` et le dernier résultat (`list_events`, `kinds: ["result"]`).
6. Au retour : vérifier le commit poussé, le résultat inscrit dans le fichier du lot et une capture ou un test au choix. Si le lot est bon, archiver la sous-session (`archive_session`), le propriétaire l’a demandé ; sinon, lui renvoyer une correction précise.
7. Mettre à jour `docs/plans/current.md` et l’état du lot, dire au propriétaire en deux ou trois phrases ce qu’il peut voir de nouveau, puis lancer le lot suivant.
8. Quand son propre contexte dépasse environ 150 000 jetons : écrire l’état, se désabonner de la PR, ouvrir une nouvelle session parente avec la même consigne, et s’arrêter.

## Choisir l’effort

Règle du propriétaire (22 décembre 2026) : la session parente décide de l’effort de chaque lot. Elle ne laisse jamais le réglage par défaut faute d’avoir choisi. Elle inscrit son choix dans la colonne « Effort » de `tasks.md` avant d’ouvrir la sous-session, et le dit au propriétaire.

**Exception en cours, demandée par le propriétaire le 22 décembre 2026 : `max` pour toutes les sous-sessions, jusqu’à nouvel ordre de sa part.** La colonne « Effort » garde le choix qui s’appliquera ensuite.

- `max` : une erreur coûte cher et se voit mal. Confidentialité, droits d’accès, sécurité, clôture. Fixé avec le propriétaire pour les lots 07, 12 et 14.
- `high` : cause à établir, règles côté serveur, publication d’une préversion.
- `medium` : travail bien décrit, surtout de présentation, facile à vérifier à l’écran.
- `low` : retouche mécanique, sans décision à prendre.

L’effort d’une session se fixe à sa création. Si un lot se révèle plus délicat ou plus simple que prévu, corriger la colonne et le dire, puis appliquer le nouveau choix à la sous-session suivante.

## Sous-session

1. `scripts/agent/prepare.sh`, puis lire **le fichier du lot**, la [carte du code](../../specs/018-experience-mural/carte-du-code.md) et les seules sections citées de la [référence Mural](../../specs/018-experience-mural/reference-mural.md). Relire les pages publiques indiquées si un détail manque.
2. Développer par petites tranches, regarder chaque écran, écrire les tests des comportements modifiés.
3. Avant de livrer : `pnpm check`, `pnpm build`, `scripts/agent/product-suite.sh`, les parcours navigateur touchés, puis une relecture du diff par l’agent `enterprise-reviewer` si le lot est significatif.
4. Remplir « Résultat » dans le fichier du lot : ce qui est fait, les contrôles réellement passés, les écarts qui restent. Cocher les tâches dans `tasks.md`.
5. Intégrer `origin/codex/canevif-suite-v3`, pousser sur cette branche. La [PR nº 5](https://github.com/jpfroud/MonApp/pull/5) existe déjà : ne pas en ouvrir d’autre.
6. Envoyer à la session parente un message de quinze lignes au plus : commit, fait, contrôles, écarts, questions.
7. Au-delà d’environ 200 000 jetons de contexte, livrer ce qui est prêt, écrire ce qui reste dans le fichier du lot et rendre la main. Une nouvelle sous-session finira.

## Ce qui coûte

- Chercher un nom puis lire 100 lignes, plutôt qu’un fichier entier. Garder les sorties de commande courtes : totaux et échecs seulement.
- Regrouper les commandes indépendantes dans un même appel et lancer les longues en parallèle.
- Confier une recherche large à un sous-agent en lecture seule, qui ne rend que sa conclusion.
- Ne pas relire ce que la carte du code dit déjà ; la corriger si elle se trompe.

## Limites permanentes

- Aucune donnée réelle, aucun secret, aucune adresse personnelle dans le dépôt, qui est public.
- Pas de fusion de la PR, pas de déploiement, pas de migration de données réelles, pas d’activation des options désactivées par défaut (V2 des réactions, V13 des visiteurs, verrou `sqlite-v3`). Le propriétaire décide.
- Pousser sur `codex/canevif-suite-v3` et publier des préversions sur ce dépôt sont autorisés. Le dépôt privé de passation reste en lecture seule et son historique ne vient jamais ici.
- Aucun test ignoré ou affaibli pour obtenir du vert ; dire ce qui n’a pas été rejoué.
