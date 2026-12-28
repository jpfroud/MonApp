# Lot 106 · T129 — Serveur disponible

**But.** Version 1.0.4. Le serveur parle à tout le monde depuis un seul fil : aucun arrêt de ce fil au-delà de 200 ms, et `/api/health` répond pendant la charge.

## Résultat, 27 décembre 2026

| Sujet | État |
|---|---|
| Attente du serveur, messages en direct | **Fait** |
| Attente du serveur, visites, public d’une activité et jetons | **Fait** |
| Visiteurs nombreux | **Fait en partie** : la différence n’est pas encore partagée entre visiteurs de mêmes droits |
| Tout révéler | À faire |
| Rouvrir une grande archive, annuler une grande pose | À faire |
| Copies liées, aperçu « tout déverrouiller » | À faire |

- Une commande de sous-groupes ou de présentation se contrôle d’abord, puis prend sa place dans la file du tableau (`turn`, `server/board-desks.mjs`). Les messages suivants de cette page passent derrière elle.
- Entrer, partir, participer à une activité et écrire avec un jeton se jouent dans un poste (`server/board-requests.mjs`). Une visite part derrière ce qu’elle a déjà envoyé.
- Visiteurs : tant que la révision, les droits et les réglages du tableau n’ont pas bougé, seul l’accès de chacun se relit, toujours quatre fois par seconde. Un passage qui dépasse 40 ms rend la main, et la suite reprend sur des droits relus.

L’ordre des gestes n’a pas changé : une écriture du fil principal attend toujours tout ce que les postes ont reçu.

## Mesures

Sur PostgreSQL, 78 pages de visiteurs ouvertes, 60 post-it, plus long arrêt du fil principal, clients d’essai compris :

| | Avant | Après |
|---|---|---|
| Personne n’agit | 167 ms | 13 à 26 ms |
| Un membre écrit cinq fois par seconde | 297 ms | 73 à 110 ms |

## Décisions prises en autonomie

- **Pile d’annulation d’un visiteur relue toutes les cinq secondes au calme.** Seul le temps peut alors la périmer, et l’écriture la revérifie. Autre option : la relire quatre fois par seconde, comme avant. Retour : `calmIntervalMs` à zéro.
- **Écrire sous le verrou d’un seul tableau depuis le fil principal : non fait.** Le gain ne touche que des demandes rares, et l’ordre des gestes en dépend.
- **Fins de visite : 600 par minute et par adresse**, pour qu’une salle entière puisse partir d’un coup.

## Relecture de sécurité

Aucun défaut bloquant. Un important, corrigé et couvert par un essai qui échouait avant : à plusieurs pods, la réponse à une visite quittée ou remplacée attend de nouveau que chaque pod ait coupé ses pages (`tests/postgres/service/pod-visits.test.mjs`). Cinq mineurs, corrigés aussi : ordre entre le public et la personne qui anime, vote puis départ, fin du lien et pile d’annulation signalées aussitôt, files bornées. Les deux du milieu ont un essai (`tests/product/visitor-live-projection.test.mjs`) ; l’ordre et les bornes n’en ont pas encore.

## Contrôles, sur la 1.0.3 publiée

- `pnpm check`, compilation, textes, détection de secrets.
- **Suite produit entière sur PostgreSQL** : 4 035 essais, 3 971 réussis, 58 ignorés, 6 échecs dont 5 écarts attendus du pont. Le sixième, « version suivante avec une étape de schéma » de `pod-trials`, a mesuré une attente de 15,8 s pendant la mise à jour du deuxième pod. Il réussit seul, et trois fois sur trois sous une charge comparable, avec le lot comme sans lui (1,2 s au plus). Sa cause n’est pas établie.
- L’autre épreuve de `pod-trials` échoue trois fois sur trois sous cette charge, avec le lot comme sans lui ; elle a réussi dans la suite entière et seule.
- **Visiteurs, votes, activités, quiz et sous-groupes, 38 fichiers** : Chromium 246 et Firefox 245 sans échec ; WebKit 242, 3 échecs dans `languages-visitors` et `visitor-note-comments`. Rejoués seuls sous WebKit, ces deux fichiers passent, 13 sur 13.

## Reste

1. Partager la différence entre visiteurs de mêmes droits.
2. Tout révéler, par parts de 25 à 50 objets.
3. Archives, annulation d’une grande pose, copies liées, aperçu « tout déverrouiller ».
4. Une page d’une version ancienne attend encore, dans quelques cas, les écritures de son propre tableau (`knownView`, `server/live.mjs`).
