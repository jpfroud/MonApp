# Lot 110 · T137 — Gros travaux partagés

**But.** Version 1.0.5. Un gros travail demandé par une personne ne retient plus les autres : aucun arrêt du fil principal au-delà de 200 ms, et `/api/health` répond.

**État.** Première tranche faite : créer un tableau rempli, et une place par compte pour trois travaux partagés. Le reste est à reprendre, voir « Reste ».

## Fait

| Sujet | Changement |
|---|---|
| Importer, dupliquer, rouvrir une version, reprendre un tableau de Mural | Dans un poste (`server/board-creations.mjs`), un seul à la fois par pod, chaque compte à son tour, quatre demandes par compte au plus. Au-delà de 256 objets ou 256 Kio, le contenu et sa recherche s’enregistrent par parts courtes dans un tableau caché, qui paraît d’un coup, droits relus |
| Corps d’un import | Lu et vérifié dans le poste (`server/board-import-input.mjs`) |
| Import par lot | La recherche se range avec chaque part, plus à la publication. Une préparation par compte. Une préparation sans progrès depuis une minute se garde trente minutes pour sa reprise, sans prendre une place commune |
| Mots clés, transcription | Deux analyses, une transcription par compte ; les autres comptes attendent leur tour |

Une copie part derrière les gestes déjà reçus par son tableau. L’ordre « tout ce qui est reçu est écrit avant un changement de droit » ne change pas : `settle` et `board-desks.mjs` sont intacts. Aucun changement de schéma.

## Mesures

Même machine, quatre cœurs, PostgreSQL local, nettoyage automatique allumé, 5 000 post-it. Un autre compte écrit toutes les 20 ms. Attente la plus longue, `/api/health` et écriture de cet autre compte ensemble :

| Travail | Avant | Après |
|---|---|---|
| Importer | 1 020 à 1 050 ms | 53 à 62 ms |
| Dupliquer | 1 010 à 1 130 ms | 45 à 81 ms |
| Rouvrir une version | 1 000 à 1 100 ms | 41 à 75 ms |
| Import par lot | 690 à 760 ms | 56 à 81 ms |

Tout premier import d’une base neuve, avant ses statistiques : 3,2 s avant, 163 et 254 ms après, à deux passages. Le but n’y est donc pas toujours tenu. La création elle-même dure un peu plus longtemps, 1,1 à 1,4 s. L’import Mural suit le même chemin, sans mesure propre.

## Contrôles

- Suites du produit et du service touchées, sur PostgreSQL : un seul échec non attendu après la relecture, dans l’essai nouveau, corrigé puis rejoué. Types : bons.
- Nouveaux essais : `tests/product/account-turns.test.mjs` et deux dans `long-gestures` (le service répond pendant une grande création ; une copie arrêtée ou dont la session se ferme ne paraît pas, et s’efface).
- `board-batch-import-staging` : l’essai comptait toute ligne de recherche avant publication ; il compte maintenant celle du tableau. L’absence de résultat pour les autres y reste vérifiée par une vraie recherche.
- L’essai des copies liées de `long-gestures` a échoué une fois, puis réussi à tous les passages suivants. Cause non établie.
- Après fusion de la 1.0.4 : 222 essais des domaines touchés, 219 réussis, 2 ignorés, 1 écart attendu du pont. Types, textes, compilation et secrets : bons.
- Parcours navigateur et suite entière : non joués.

## Relecture de sécurité

Aucun bloquant. Corrigés : travail retiré de la file quand la page part ; ménage qu’une préparation abîmée ne bloque plus ; échéance prolongée à chaque part ; volume commun des corps borné ; copie refusée si l’origine change d’espace entre-temps ; réponse rendue à l’arrêt d’un poste. Seconde relecture : aucun bloquant ; un important (retour de version avec une création abandonnée) et trois mineurs, corrigés aussi, sauf les corps envoyés au ralenti, qui relèvent des transferts lents.

## Décisions prises en autonomie

- **Tableau caché puis publié d’un coup**, plutôt qu’une seule longue écriture dans un poste : celle-ci faisait encore attendre toute écriture du fil principal.
- **Une création à la fois par pod** : elles prennent le même verrou. Retour en arrière : `server/board-creations.mjs`.
- **Retour à une version plus ancienne** : un import par lot inachevé demande quelques lignes de SQL, écrites dans l’exploitation et jouées par un essai, mais pas suivies d’un démarrage de l’ancienne version.

## Reste

1. Une copie avec vidéo, un tableau de plus de 10 000 objets et la création depuis un modèle forment encore une seule écriture.
2. Dupliquer et rouvrir une version n’ont pas d’identifiant de demande : une demande déjà commencée, renvoyée après une coupure, crée deux copies.
3. Grande réouverture d’archive et grande pose (lot 107).
4. Points 3 à 7 de la consigne : transferts lents, borne des fichiers, autres lectures, index du ménage des visiteurs, messages en direct. Non commencés.
