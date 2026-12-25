# Lot 44, étape D8 · Épreuves à plusieurs pods

[Étape D](44-d-plusieurs-pods.md) · [Mode d’emploi](../../../docs/operations/plusieurs-pods.md) · [Capacité](../../../docs/operations/capacite.md#plusieurs-pods-sur-postgresql)

**Canevif peut servir à plusieurs pods, si l’exploitation le choisit.** Un seul pod reste le réglage par défaut. Les épreuves sont passées sur un Kubernetes jetable, jamais sur OpenShift : avant la production, il faut une recette sur le vrai cluster et l’accord d’une personne sur les [risques TM-081 à TM-089](../../../docs/security/threat-model.md).

## Vitesse : D1 à D5 ne ralentissent rien à un pod

120 éditeurs sur un tableau de 5 000 objets, avant (`608c4818`) et après, passes alternées.

| | Confirmation médiane | p95 | Processeur |
|---|---|---|---|
| Avant, un pod (6 passes) | 103 à 107 ms | 115 à 128 ms | 20 à 24 % |
| Après, un pod (6 passes) | 103 à 107 ms | 115 à 127 ms | 19 à 23 % |
| Témoin, un pod (3 autres passes) | 105 à 106 ms | 121 à 123 ms | |
| Deux pods, moitié des pages relayée (3 passes) | 108 à 110 ms | 134 à 144 ms | 22 % et 33 % |

## Épreuves

120 personnes écrivent sur un tableau pendant qu’un atelier et des retraits de droit se déroulent. Chaque passe compare les accusés reçus, les objets et les opérations en base, ce que chaque page a vu, et les retours tentés par les personnes retirées.

| Épreuve | Plus longue attente, processus sur une machine | Plus longue attente, Kubernetes |
|---|---|---|
| Pod ajouté | 0,4 s | 0,5 s |
| Pod retiré proprement | 0,8 s | 2,5 s |
| Pod tué | 5,1 s | 7,3 s |
| Pod figé | 21 s | 21,1 s |
| Pod isolé | 6,2 s | 22,5 s |
| Base coupée 2 s, ou redémarrée | 4,7 s | 9,6 à 10,3 s |
| Mise à jour avec étape de schéma | moins de 1 s | 3,9 s |
| Retour à la version précédente | moins de 1 s | 3,5 s |

- **Kubernetes** : 23 433 modifications confirmées dans la passe complète, 0 perdue, 0 doublée. 3 678 tentatives de retour après un retrait, toutes refusées. Rien de privé montré. Aucune demande refusée pendant la mise à jour ni le retour.
- **Ajout automatique** : de 2 à 3 pods prêts en 63 s sous 240 pages de plus, 0 perte.
- **Retrait d’un droit** : réponse en 0,5 s ; 5 s avec un pod mort ; 15,6 s demandé une fois au pod isolé.

Sur Kubernetes, l’image était celle du dépôt, le refus de démarrer en moins. Les corrections tirées de la revue de sécurité sont venues après ; elles n’ont été rejouées qu’avec des processus.

## Capacité

Compter 500 personnes à l’aise par pod. À 1 500, un pod s’effondre (4,2 s au p95, 381 écritures sans réponse) et quatre suivent (141 ms). Au-delà de 2 000, c’est la machine d’essai qui manque de cœurs. 11 pods porteraient environ 5 500 personnes en même temps : **extrapolé, pas mesuré**.

## Défauts trouvés et corrigés

- Une page dont la liaison meurt sans se fermer attendait longtemps. Elle en ouvre une autre après 15 s sans réponse à l’ouverture, ou 20 s de silence avec une modification en attente (`src/live-silence.ts`).
- **IA** : les limites par heure se comptaient par pod. Elles valent maintenant pour tous ensemble.
- **Clés** : un pod à l’adresse locale pouvait se joindre lui-même et croire à la clé de l’autre. L’autre pod donne maintenant son nom ; `0.0.0.0` et `::` sont refusées ; une clé faite d’un motif répété aussi.
- **Docker Desktop à plusieurs pods** : l’administration générale n’était pas préparée. Elle l’est.
- **Script Windows** : après un échec du schéma, il rejouait la même étape pour « revenir ».

## Essayer sur Windows

`canevif-kubernetes.ps1 -PlusieursPods`, puis `-PlusieursPods -Demonstration` : deux pods, celui du tableau est arrêté, puis une mise à jour. [Pas à pas](../../../kubernetes/README.md). Le script a été essayé avec PowerShell 7 et de faux `docker` et `kubectl`, **jamais sur un vrai Windows**.

## Rejouer

```bash
tests/postgres/start.sh DOSSIER
CANEVIF_TEST_POSTGRES=DOSSIER node --test tests/postgres/service/pod-trials.test.mjs
CANEVIF_TEST_POSTGRES=DOSSIER node tests/postgres/service/capacity.mjs --pods 1,2,4 --people 500,1000,1500
tests/kubernetes/epreuves.sh prepare   # puis joue, puis efface
```

## Décisions prises en autonomie

- **Le plafond reste à 16 pods**, dont 5 pour une mise à jour. Le lever change une étape de schéma figée, et les connexions à PostgreSQL limitent avant lui.
- L’essai sous Windows a son propre espace, `canevif-pods`, et son port, 8445 : il ne touche pas l’installation à un pod.
- L’interrupteur d’essai `MONAPP_PODS_TRIAL` disparaît. `MONAPP_POD_PORT` suffit à choisir plusieurs pods ; les appels de groupe et les clés manquantes ou différentes empêchent toujours de démarrer.
- Une page patiente 15 s pour s’ouvrir et 20 s en silence. C’est ce délai qui fait les 21 s d’un pod figé ; plus court, il couperait des pages dont la réponse est seulement lente.

## Limites

- Jamais essayé : OpenShift, plusieurs nœuds, un vrai Windows ou Docker Desktop, une machine virtuelle suspendue puis reprise.
- Un pod figé ou isolé fait attendre une vingtaine de secondes ses pages, et elles seules.
- PostgreSQL reste seul : son redémarrage coupe les écritures une dizaine de secondes.
- `MONAPP_AI_CONCURRENT` et le rythme des commentaires, modèles et salons se comptent par pod.
- Le port interne se protège par la règle réseau : vérifier que le cluster l’applique. Un voisin non bloqué pourrait occuper ses places, sans rien lire.
- Une base fournie avec plusieurs pods demande d’adapter deux réglages du Job de schéma, son adresse et sa règle réseau.
