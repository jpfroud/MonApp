# ADR-0003 — Voter sur les objets sans relier un votant à son choix

Statut : appliqué sur la branche `codex/canevif-suite-v3`, à valider par le propriétaire
Date : 2026-12-22 ; auteur : agent de développement ; validateur : à compléter

## Contexte et contraintes

L’animation lance un vote ; chacun clique les objets de son choix. Le vote est anonyme pour tous, propriétaire compris. Le schéma SQLite est figé : la bascule entre deux images compare le schéma exact.

## Options et compromis

- **Tables dédiées** : plus claires, mais refusées par la bascule continue.
- **Une activité ordinaire de type `text`** : aucun changement de schéma, transactions et limites déjà éprouvées. Il faut l’écarter de toutes les lectures d’activités.
- **Bulletins sans compte** : le serveur ne saurait plus empêcher un membre de voter deux fois, ni lui rendre son bulletin après un rechargement.

## Décision

1. Une session est une ligne `board_activities` de type `text` avec `settings.voting`. Le module `server/voting.mjs` est seul à la lire ; `server/activities.mjs` l’ignore et refuse d’ouvrir une activité pendant un vote.
2. Un bulletin est la liste des objets choisis, séparés par des espaces. L’image précédente (`856a63a`) le lit comme une réponse libre.
3. Une route dédiée, `/api/boards/:id/voting`, remplace le paramètre `?voting=1` prévu au plan. Un serveur plus ancien répond 404 et la commande reste masquée.
4. Pendant le vote, un bulletin n’est rendu qu’à son auteur. Les autres lisent seulement le nombre de votants. Sous trois, ce nombre ne retient que les bulletins dont un objet existe encore, comme le résultat : supprimer des objets n’isole pas un bulletin sans que l’avertissement paraisse. Dès trois, c’est le nombre de bulletins déposés, moins coûteux à lire. Une personne qui vote n’envoie ni curseur, ni laser, ni vue.
5. La clôture écrit les totaux et efface les bulletins dans la même transaction. Les égalités se départagent par l’identifiant de l’objet, jamais par l’ordre d’arrivée.
6. **Les totaux sont écrits et montrés dès un votant**, sur le tableau et dans le CSV compris. Seul, le résultat est le choix de la personne ; à deux, chacun déduit celui de l’autre. L’interface prévient au réglage, dans la barre avant de voter, visiteur compris, puis avant de terminer, même si personne n’a encore voté. Décision du propriétaire, 2026-12-22 : elle remplace un seuil de trois votants, sous lequel rien n’était écrit. Une session close sous ce seuil garde `withheld` dans son résultat et dit toujours pourquoi elle n’a pas de totaux.
7. Un visiteur vote par un lien de contribution. Son identifiant dépend de la session de vote et de sa visite, sans lien enregistré avec ses notes.
8. Un vote donné par une personne qui perd ensuite l’accès reste compté. L’écarter permettrait d’isoler un bulletin en excluant les autres.

## Conséquences et risques qui restent

- Les bulletins sont liés au compte **dans la base pendant la session**. Une personne qui administre le serveur ou une sauvegarde prise à ce moment peut les lire. Après la clôture, des restes peuvent subsister dans le journal d’écriture ou les pages libres de SQLite.
- À un ou deux votants, le résultat désigne un choix, et la personne qui termine peut le faire dès le premier vote. L’avertissement le dit ; rien ne l’empêche.
- Un vote ouvert avant cette règle promettait trois votants ; ses totaux paraissent désormais dès un. Terminer les votes en cours avant la mise à jour.
- Un vote unanime révèle le choix de tous. Des votants qui s’entendent peuvent déduire le choix du dernier.
- Un visiteur qui rouvre le lien dans un autre navigateur peut voter à nouveau.
- Les écrans se mettent à jour par relecture, toutes les deux à trois secondes. La charge de 2 000 votants n’a pas été mesurée ; l’essai porte sur 120 votes simultanés.

## Validation et retour arrière

`tests/product/voting*.test.mjs` et `tests/browser/voting.spec.mjs` : droits, limites, concurrence, anonymat dans l’API, l’export, le canal en direct, la base et le journal.

Avant un retour à l’image précédente, terminer les votes ouverts : elle les montrerait comme des questions à réponse libre, bulletins compris, sans nom mais avec les identifiants d’objets. Une session qu’elle aurait close n’a pas de résultat ; ses bulletins sont effacés au prochain geste d’animation.

## Liens

[Plan](../../specs/018-experience-mural/plan.md), choix 5 et 7 · [Lot 06](../../specs/018-experience-mural/lots/06-vote.md) · [Menaces](../security/threat-model.md), TM-047
