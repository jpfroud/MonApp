# Lot 44, étape D · Plusieurs pods, sans coupure

[Fiche du lot 44](44-plusieurs-pods.md) · [ADR-0007](../../../docs/adr/0007-postgresql-et-plusieurs-pods.md). **Finie** : D1 à D8 livrées, éprouvées sur un Kubernetes jetable ([D8](44-d8-epreuves.md)). D suivait B2 : B2 gèle le schéma, et D l’étend. Le texte ci-dessous est le plan d’origine.

**Le principe** : un tableau ouvert appartient à un pod, par un bail de 5 s. Les autres pods lui relaient les connexions et les demandes de ce tableau. Un petit canal PostgreSQL annonce droits, sessions et comptes ; une relecture toutes les 2 s rattrape une annonce perdue. Les postes de C restent, à l’intérieur de chaque pod.

## Ce qui n’est vrai aujourd’hui que dans un processus

| État | Où | Lot |
|---|---|---|
| « Je suis le seul à servir cette base » | `server/postgres/worker.mjs`, `session.mjs`, `installation.mjs` | D1 |
| Secret des aperçus, reçus et repères d’auteur (`processSecret`) ; clé des liens visiteurs, dans un fichier | `server/process-keys.mjs`, `visitor-links.mjs` | D2 |
| Limites d’essais de mot de passe, de recherches, de visites ; crédits de lecture ; volume servi par lien visiteur | `auth.mjs`, `visitor-links.mjs`, `visitor-link-usage.mjs`, `board-preview.mjs`, `index.mjs` | D2 |
| Connexions SSO commencées, pas finies | `oidc.mjs` | D2 |
| Droits relus juste avant l’écriture, puis attente des postes (`settle`) | `desk-work.mjs`, `board-desks.mjs`, `store.mjs` | D3 |
| Salles, présence, files des tableaux | `live.mjs`, `board-desks.mjs` | D4 |
| Présentation, sous-groupes, manche privée, « faire suivre » | `live.mjs` et modules d’atelier | D5 |
| Visites en direct, commentaires des visiteurs, appels | `visitor-live.mjs`, `visitor-audience.mjs`, `visitor-presence.mjs`, `visitor-comment-live.mjs`, `board-calls.mjs`, `board-call-*.mjs` | D6 |

## Huit lots d’une session

| Lot | Contenu | Fichiers surtout touchés | Après | Preuve |
|---|---|---|---|---|
| **D1 · Bail et canal** | Étape de schéma `0002` : pods, baux, numéro de bail. Prendre, renouveler, rendre, céder ; canal avec rattrapage. Une tâche de fond ne tourne que sur un pod. Un seul pod servi : rien ne change | Nouveaux `server/pods.mjs`, `server/pod-news.mjs` ; `server/postgres/{worker,session,installation}.mjs`, `schema/` | B2 | Un pod figé ou isolé n’écrit plus ; deux pods ne tiennent jamais le même tableau |
| **D2 · Secrets et limites communs** | Clés tirées d’un Secret ; limites et SSO en attente dans la base, étape `0003` | Première partie du tableau ci-dessus ; `openshift/postgres/cles.sh` | B2 | Une connexion SSO commencée sur un pod finit sur l’autre ; ajouter un pod ne donne pas d’essais de plus |
| **D3 · Droits entre pods** | Compte, session et appartenance verrouillés en partage dans l’écriture ; retrait annoncé partout ; notifications | `desk-work.mjs`, `store.mjs` (`requireMember`), `postgres/footprint.mjs`, `notifications.mjs` | D1 | Après la réponse au retrait, plus aucune écriture ni lecture, sur aucun pod |
| **[D4 · Relais](44-d4-relais.md)** | Liaison en direct et demandes d’un tableau portées à son pod, par un port interne authentifié ; reprise de la page à la cession | Nouveau `server/pod-relay.mjs` ; `index.mjs` (aiguillage), `live.mjs` (arrivée, départ) | D1 | 120 éditeurs répartis sur deux pods, aucun accusé perdu ; port fermé à la Route |
| **D5 · Ateliers repris** | Présentation, sous-groupes, manche privée enregistrés, repris par le pod suivant | `live.mjs` (atelier), `presentation-*.mjs`, `private-*.mjs`, étape `0004` | D4 | Cession en plein atelier : rien de privé ne se montre, chacun retrouve sa place |
| **D6 · Visiteurs, appels, effets entre tableaux** | Mêmes règles pour les visites ; un appel se rétablit ou l’annonce ; copies liées, classification et plafonds passent par le canal | Dernière ligne du tableau ci-dessus ; `board-synced-copies.mjs`, `board-classification.mjs` | D3, D4 | Lien retiré sur un pod : visites fermées sur l’autre |
| **[D7 · OpenShift](44-d7-openshift.md)** | Plusieurs réplicas, `RollingUpdate` sans pod manquant, sonde, arrêt qui cède ses tableaux, `HorizontalPodAutoscaler`, `PodDisruptionBudget`, règle réseau du port interne, fichiers des anciennes pages sans volume partagé ; page ouverte prévenue d’une nouvelle version | `openshift/`, `server/rolling-assets.mjs`, `tests/product/openshift-*.test.mjs`, une bannière dans `src/` | B2 ; branché après D4 | Rendu contrôlé ; cluster d’essai s’il y en a un |
| **[D8 · Épreuves](44-d8-epreuves.md)** | Pods ajoutés, retirés, tués, figés, mis à jour pendant que 120 éditeurs écrivent ; deux versions qui se suivent sur la même base | Nouveau `tests/postgres/service/pods.test.mjs`, `load.mjs`, `docs/operations/capacite.md`, `runbook.md` | Tous | Aucune modification confirmée perdue, aucune demande refusée ; durée de reprise relevée |

## Ce qui peut se faire en parallèle

1. **D1, D2 et D7 ensemble.** Peu de fichiers communs. Fixer avant le départ les numéros d’étapes du schéma et le nom du port interne.
2. **D3 et D4 ensemble**, après D1. Point de contact : la fermeture des pages d’une personne retirée, dans `live.mjs`. D4 en a la charge, D3 lui donne l’annonce.
3. **D5 et D6 ensemble**, après D3 et D4. D5 garde `live.mjs`, D6 garde les fichiers des visiteurs et des appels.
4. **D8 seul**, à la fin.

Soit quatre vagues pour huit lots. `live.mjs` (2 967 lignes) est le vrai goulot : **un seul lot y écrit à la fois**, D4 puis D5. Pendant D3 à D6, aucun autre lot ne devrait toucher `live.mjs`, `store.mjs` ni `index.mjs`.

## À décider ou à savoir avant de partir

- **Un OpenShift d’essai** manque toujours. D8 a été éprouvée avec plusieurs processus, puis sur un Kubernetes jetable d’un seul nœud.
- **PostgreSQL reste seul dans son pod** : sa propre mise à jour coupe les écritures.
- **RPO et RTO** restent des hypothèses de l’ADR.
- **Une étape de schéma ajoute d’abord, retire à la livraison suivante.** Sinon deux versions ne peuvent pas servir ensemble.
- **Un tableau ne dépasse jamais un pod.** Ajouter des pods aide à servir plus de tableaux, pas un tableau plus grand.

## Accord sur les contrats facultatifs

Les neuf contrats facultatifs **restent hors du socle** : leur seule présence allume leur fonction. Accord de la session de pilotage le 24 décembre 2026, qui remplace l’hypothèse de départ, les fondre dans `0001-socle`. Pour cette étape : tous les pods lisent la même base, donc les mêmes contrats ; en poser un demande encore d’arrêter Canevif, et un pod déjà lancé ne le verrait pas. [Étape B2](44-b2-retrait-sqlite.md)

B2 retire aussi `server/rolling-assets.mjs`, que plus rien n’appelle sans le mode roulant. D7 ne l’a pas repris : il exige un dossier commun.
