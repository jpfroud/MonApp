# Sessions et sous-sessions

Demande du propriétaire (22 décembre 2026) : économiser le quota. Une session longue relit tout son contexte à chaque étape. Le travail se fait donc en sous-sessions courtes, une par lot, archivées une fois le lot livré, sous une session parente qui garde peu de contexte.

## Session parente

Elle coordonne et ne développe pas.

1. Lire le haut de `docs/plans/current.md` et le tableau des lots de `specs/018-experience-mural/tasks.md`. Ne pas ouvrir `src/App.tsx`, `src/Canvas.tsx` ni `server/store.mjs`.
2. Ouvrir une sous-session par lot prêt, depuis la branche `codex/canevif-suite-v3`, titre `Canevif · lot NN · …`. Deux lots en parallèle au plus, jamais deux qui réécrivent la même partie de l’interface.
3. La consigne tient en quelques lignes : le fichier du lot, cette page, et ce qui a changé depuis. Tout le reste est dans le dépôt.
4. Au retour : vérifier le commit poussé, le résultat inscrit dans le fichier du lot et une capture ou un test au choix. Si le lot est bon, l’archiver ; sinon, renvoyer une correction précise à la même sous-session.
5. Mettre à jour `docs/plans/current.md`, dire au propriétaire en deux ou trois phrases ce qu’il peut voir de nouveau, puis lancer le lot suivant.
6. Quand son propre contexte dépasse environ 150 000 jetons : écrire l’état, ouvrir une nouvelle session parente avec la même consigne, et s’arrêter.

## Sous-session

1. `scripts/agent/prepare.sh`, puis lire **le fichier du lot**, la [carte du code](../../specs/018-experience-mural/carte-du-code.md) et les seules sections citées de la [référence Mural](../../specs/018-experience-mural/reference-mural.md). Relire les pages publiques indiquées si un détail manque.
2. Développer par petites tranches, regarder chaque écran, écrire les tests des comportements modifiés.
3. Avant de livrer : `pnpm check`, `pnpm build`, `scripts/agent/product-suite.sh`, les parcours navigateur touchés, puis une relecture du diff par l’agent `enterprise-reviewer` si le lot est significatif.
4. Remplir « Résultat » dans le fichier du lot : ce qui est fait, les contrôles réellement passés, les écarts qui restent. Cocher les tâches dans `tasks.md`.
5. Intégrer `origin/codex/canevif-suite-v3`, pousser sur cette branche. La [PR nº 5](https://github.com/jpfroud/MonApp/pull/5) existe déjà : ne pas en ouvrir d’autre.
6. Envoyer à la session parente un message de quinze lignes au plus : commit, fait, contrôles, écarts, questions.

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
