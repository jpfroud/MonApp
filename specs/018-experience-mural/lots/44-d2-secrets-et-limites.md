# Lot 44, étape D2 · Secrets et limites communs à tous les pods

[Étape D](44-d-plusieurs-pods.md) · [ADR-0007](../../../docs/adr/0007-postgresql-et-plusieurs-pods.md) · T59. Pour l’exploitation : [les clés communes](../../../docs/operations/postgresql.md#les-clés-communes).

## Résultat

**Rien ne change avec un seul pod**, sous Windows et avec Compose compris : aucune clé à créer, liens visiteurs intacts. Plusieurs pods restent refusés jusqu’à D3 à D6.

| Sujet | Avant | Maintenant |
|---|---|---|
| Clés des aperçus, reçus, repères d’auteur et liens visiteurs | Tirées par chaque processus, ou dans un fichier | Les mêmes, ou celles d’un Secret (`CANEVIF_KEYS`), relues par tous les pods. Rotation sans coupure en trois redémarrages. Clé absente ou mal formée : démarrage refusé, sans montrer sa valeur |
| Mots de passe, connexions d’entreprise, entrées par une adresse, recherches, visites, lectures lourdes, aperçus, jetons de lecture et de notes | Comptés dans la mémoire du pod | Comptés dans la base, une fois pour tous |
| Volume servi par lien visiteur | Compté par fil, annoncé aux autres | Relu dans le journal du tableau, donc exact partout |
| Connexion d’entreprise commencée | Dans la mémoire du pod | Dans la base, chiffrée par le témoin du seul navigateur. Finit sur n’importe quel pod, une fois, en cinq minutes |

**Des limites sans goulot.** Un pod prend d’avance un cinquantième du plafond et le dépense chez lui : une limite large coûte un aller-retour pour une vingtaine de demandes, une limite serrée un par essai. La somme des parts ne dépasse jamais le plafond. Un refus se retient jusqu’à la fin de la fenêtre : insister ne fait plus travailler la base. Ces écritures ont leurs propres connexions et ne prennent jamais le verrou des tableaux.

Étape de schéma `0003-secrets-et-limites` : deux tables hors du journal de PostgreSQL, `cv_limits` et `cv_oidc_flows`. Elle ajoute seulement.

## Preuves

- **[Plusieurs processus sur une vraie base](../../../tests/postgres/service/shared.test.mjs)** : à trois, soixante mauvais mots de passe donnent douze essais, comme à un seul ; plafonds de 60, 500 et 1 200 tenus exactement. Quatre retours simultanés sur deux pods : un seul échange avec le fournisseur, un seul compte. Rejeu, autre navigateur et retour après cinq minutes refusés. Ni adresse, ni e-mail, ni clé, ni état dans les deux tables. Anciens liens relus après le passage aux clés communes et pendant une rotation. Base coupée : l’essai est refusé, puis tout reprend.
- Base muette : cinquante demandes échouent ensemble en moins de dix secondes, aucun essai de plus après la reprise. Association d’une identité commencée sur un pod et finie sur l’autre ; annulée ou session fermée ailleurs, elle échoue.
- [Parts et refus](../../../tests/product/shared-limits.test.mjs), [clés](../../../tests/product/visitor-link-key.test.mjs), [session fermée ou client parti pendant une attente](../../../tests/product/limits-waiting.test.mjs).
- Avec le bail de D1 : deux serveurs entiers sans clé commune [refusent de démarrer](../../../tests/postgres/service/pods-live.test.mjs) ; avec, ils servent. L’étape `0003-secrets-et-limites` suit `0002-pods` et elle est gelée.
- Sur le code fusionné avec D1 : suite du produit, 3 638 réussis sur 3 701, 58 sautés, cinq écarts attendus du pont ; onze parcours sous Chromium, Firefox et WebKit. Un seul des 162 a échoué, sous Firefox : l’essai comptait la note avant que sa création soit enregistrée ; il l’attend désormais.
- **Relecture de sécurité indépendante** par un agent : rien de bloquant, cinq points importants et neuf mineurs. Corrigés puis relus, sauf ceux écrits sous « Limites » et dans TM-084. Le principal, vrai aussi pour un pod seul : une session fermée pendant qu’une limite attendait la base pouvait encore créer un lien visiteur. Une relecture humaine reste à faire.

### Coût des connexions, mesuré

[`morning.mjs`](../../../tests/postgres/service/morning.mjs), quatre cœurs partagés avec PostgreSQL et le faux fournisseur, une milliseconde ajoutée à chaque réponse de la base, un seul pod :

| | Avant | Première écriture, une connexion | Livré, une à quatre connexions |
|---|---|---|---|
| Connexion d’entreprise, 1 500 personnes, 60 à la fois | 136 par seconde | 52 | 104 |
| La même, seule | 8 ms | non mesuré | 22 ms, huit allers-retours |
| Mot de passe, 400 personnes, 60 à la fois | 103 par seconde | 96 | 95 |
| Le même, seul | 44 ms | non mesuré | 49 ms, deux allers-retours |

Au rythme livré, 3 000 personnes entrent en une demi-minute par un seul pod. La base compte environ 24 000 essais serrés par seconde, chaque personne ayant ses lignes : elle n’est pas le goulot, le calcul du pod l’est. Chiffres d’une machine d’essai, pas d’un cluster.

## Décisions prises en autonomie

- **Limites dans la base, pas dans un autre service** (Redis) : rien de plus à installer ni à surveiller.
- **Tables hors du journal de PostgreSQL** : un arrêt brutal de la base remet les compteurs à zéro, comme un redémarrage de Canevif le faisait déjà.
- **4 096 connexions d’entreprise en attente pour toute l’installation**, au lieu de 1 024 par pod. Deux demandes au même instant peuvent dépasser ce nombre de quelques unités.
- **Plafonds par adresse réseau inchangés** : 500 mots de passe et 510 connexions d’entreprise en cinq minutes. Une entreprise entière derrière une seule adresse les atteint : régler `CANEVIF_TRUSTED_PROXY_IPS`.
- **Adresses distinctes d’une audience** : le plafond de 4 096, qui protégeait la mémoire, n’a plus d’objet ; les plafonds par adresse et pour l’installation restent.
- **`openshift/postgres/cles.sh` inchangé** : il ne sert qu’à Compose, où un seul pod n’a besoin d’aucune clé.

## Limites

- **Restent comptés par pod** : rythme des gestes en direct, commentaires, minuteurs, modèles, salles et activité d’un objet, dans `live.mjs` et `index.mjs`. Un tableau n’étant tenu que par un pod, D4 à D6 les rendent uniques ou les reprennent.
- Une part prise et non dépensée manque aux autres pods jusqu’à la fin de la fenêtre : la limite peut refuser un peu plus tôt, jamais plus tard.
- Pendant une rotation, une limite peut compter double, le temps du redémarrage.
- **Une clé est exigée, mais rien ne vérifie que les pods ont la même.** Deux Secrets valides et différents compteraient à part. À vérifier au démarrage avant d’ouvrir à plusieurs pods.
- Si PostgreSQL enregistre un compte et que sa réponse se perd, il se compte deux fois : refus plus tôt, jamais un essai de plus.
- Une adresse IPv6 compte entière, comme avant : qui possède un bloc d’adresses en change à volonté. Les plafonds par compte tiennent.
- Changer de clé ne ferme aucun lien visiteur : une clé divulguée demande de les révoquer.
- Essayé avec des processus sur une machine, pas sur un cluster.
