# Lot 44, étape D7 · OpenShift et Kubernetes à plusieurs pods

[Étape D](44-d-plusieurs-pods.md) · [Guide d’exploitation](../../../docs/operations/plusieurs-pods.md). **Les descripteurs sont prêts, plusieurs pods ne servent pas encore** : il manque D3 à D6. Par défaut, un seul pod, comme avant.

Demande du propriétaire : 45 000 personnes à l’État de Genève, un nombre de pods qui suit la charge, et une nouvelle version sans coupure par le mécanisme d’OpenShift.

## Livré

| Sujet | Où |
|---|---|
| Plusieurs pods : `RollingUpdate` sans pod manquant, autoscaler, `PodDisruptionBudget`, répartition sur les nœuds, port interne 4174 fermé, aucun volume partagé. Exige `--pas-encore` | `openshift/render-pods.mjs` |
| Kubernetes sans OpenShift, à un ou plusieurs pods | `openshift/render-kubernetes.mjs` |
| Le modèle rendu sans `oc` | `openshift/render-template.mjs` |
| Schéma posé par un Job avant les pods ; le mot de passe du propriétaire quitte les pods | `render-pods.mjs --part schema` |
| Sauvegarde chaque nuit, relue, 14 jours. **Active d’office dans le rendu OpenShift**, à un pod aussi | `openshift/render-postgres.mjs`, `openshift/postgres/sauvegarder.sh` |
| Disponibilité lue sur `/api/ready`, à un pod aussi | `openshift/canevif-template.json` |
| Fichiers des anciennes pages : copie depuis l’image d’avant, dans chaque pod | `server/previous-assets.mjs` |
| À plusieurs pods, l’arrêt sert une dernière réponse sur chaque connexion ouverte, puis ferme | `server/index.mjs`, `leave` |
| Une page ouverte apprend qu’une version est sortie, sans rien perdre | `src/new-release.ts`, `src/NewRelease.tsx` |

## Prouvé

| Épreuve | Résultat |
|---|---|
| Kubernetes 1.31 jetable sur une machine, norme `restricted`, vraie image : rendus à un et à plusieurs pods relus par le serveur en validation stricte | Tous acceptés |
| Même cluster : base en TLS, Job de schéma, sauvegarde | Faits |
| Sauvegarde par le compte de lecture seule, puis restauration depuis son volume dans une base neuve | 214 tables, 158 déclencheurs, 409 index des deux côtés ; écrire et créer une table sont refusés à ce compte |
| Mise à jour de deux pods sous trafic, avant la correction de l’arrêt | 1 refus 503 sur 19 800 demandes, hors fichiers neufs ; jamais moins de 2 pods |
| La même, après correction, avec neuf connexions gardées | **0 échec sur 62 300 demandes**, 78 s. Réglages d’alors : 5 s d’attente et 20 s entre deux pods, au lieu de 10 et 31 |
| Sans l’attente avant l’arrêt ni la copie des anciens fichiers | 2 connexions refusées, 873 fichiers en 404 |
| Fichiers de la nouvelle version demandés sans cookie de pod | 1 648 fois 404 sur 4 121 : **le cookie est nécessaire** |
| Port 4174 | Ouvert entre pods Canevif, fermé aux autres pods du même espace et d’un autre |
| Deux retraits de pod demandés ensemble | Le second refusé |
| Un pod sur PostgreSQL | À l’aise à 750 personnes, saturé avant 1 500 : [mesures](../../../docs/operations/capacite.md#un-pod-sur-postgresql) |
| Avis de nouvelle version | Quatre parcours sous Chromium, Firefox et WebKit ; vu à 1440 et 390 px |

Dans ces mises à jour, **chaque pod avait sa propre base** : deux Canevif ne partagent pas encore la même. Les en-têtes, le cookie et le direct ne passaient par aucun routeur.

## Pas prouvé

- Un vrai OpenShift : cookie et réécriture d’en-têtes de la Route, droits SCC, certificats du cluster.
- Un contrôleur Ingress, quel qu’il soit ; le direct à travers un routeur.
- Plusieurs pods sur une même base, la reprise d’un tableau, le direct pendant une mise à jour : D3 à D8.
- L’autoscaler sous une vraie charge : il lit la mesure, rien de plus.
- Plusieurs nœuds. La copie chiffrée des archives hors du cluster.

## Ce qui manque pour une mise à jour sans coupure

1. **Changer le schéma en service.** `manage.mjs migrate` exige que rien ne serve. D1 ne le livre pas ; elle fait seulement tolérer à l’ancienne version une étape qui ajoute. Sans cela, toute version qui change le schéma demande un arrêt.
2. **D3 à D6**, puis retirer `--pas-encore`, l’annotation `canevif/plusieurs-pods` et les mentions du guide.
3. **D4** : céder les tableaux un à un pendant `leave` (`pods.cede` existe, rien ne l’appelle). Authentifier le port 4174 : la règle réseau se fie à l’étiquette d’un pod. Une piste pour le cookie : demander à un autre pod un fichier d’interface inconnu.
4. **D8** : rejouer la mise à jour sur une base commune, recaler le seuil de 400 millièmes.
5. **PostgreSQL** reste un seul pod : sa mise à jour coupe.

## Décisions prises en autonomie

| Choix | Autre option | Raison | Revenir en arrière |
|---|---|---|---|
| Un pod et `Recreate` par défaut | `RollingUpdate` dès maintenant | Le second pod refuse la base servie : la mise à jour resterait bloquée | `render-pods` |
| `rolling-assets.mjs` non repris | Le reprendre de `7b269535` | Il exige un dossier commun à tous les pods | Commit cité |
| Autoscaler sur une valeur, 400 millièmes | 60 % d’un cœur | Un pod débordé plafonne vers 0,6 cœur : le seuil ne serait pas atteint | Une ligne |
| 250 connexions pour la base du rendu à plusieurs pods | Garder 100 | Un pod en ouvre jusqu’à 16 : 100 ne suffiraient pas | `--connections` |
| Sauvegarde de nuit d’office | La laisser à demander | Aucune n’était planifiée. Elle ajoute un volume de 20 Gio | `--without-backup` |
| Elle a son compte, en lecture seule. **Modifiable**, choix du pilotage | Le compte propriétaire | PostgreSQL a un rôle prévu pour cela, `pg_read_all_data`. Demande un troisième mot de passe dans le Secret | `openshift/postgres/comptes.sh` |
| Archives gardées 14 jours, et toujours les trois dernières. **Modifiable** | Plus, ou moins | Deux semaines pour s’apercevoir d’une erreur | `--backup-days` |
| Copie hors du cluster écrite dans le guide, laissée à l’exploitant. **Modifiable** | L’automatiser | Le lieu et la clé de chiffrement dépendent de l’organisation | [Guide](../../../docs/operations/plusieurs-pods.md#surveiller) |
| Répartition préférée, pas exigée | L’exiger | Un petit cluster bloquerait la mise à jour | `whenUnsatisfiable` |
| L’avis n’apparaît qu’après deux relevés concordants, en 10 à 24 min | Un message par le direct | Pendant une mise à jour, les deux versions répondent tour à tour | `src/new-release.ts` |
| `--affinite-reglee` à écrire sur Kubernetes | Un cookie `nginx` d’office | Chaque contrôleur a le sien ; un oubli donne des pages vides | L’option |

## Relecture

Relecture de sécurité indépendante : rien de bloquant ; tous les points importants corrigés ou écrits dans le guide.

Seconde relecture indépendante, sur l’arrêt et les connexions. Corrigé :

- Le compte des connexions oubliait les lecteurs annexes (versions, classification, quiz) : 16 par pod, pas 10. Un essai relève les modules qui ouvrent la base.
- Jusqu’à 5 pods de passage, pas 3 : `--max` s’arrête à 11.
- **À un pod aussi** : une page qui se reconnectait puis coupait net pendant l’arrêt pouvait faire tomber le processus et les demandes en cours.
- L’attente avant l’arrêt passe de 5 à 10 s, et une demande tardive est servie au lieu d’être refusée.

Ces dernières corrections ont leurs essais, mais n’ont pas été relues. Restent notés :

- Une connexion muette que le routeur réemploie à l’instant où le pod la ferme peut encore donner un 502 : propre à HTTP/1.1, à mesurer sur la Route.
- La sortie forcée à 28 s dépend du fil principal. S’il attend la base, le délai de grâce de 60 s tranche.

- Un visiteur qui recharge pendant la saisie du mot de passe d’un lien doit rouvrir le lien.
- Aucune alerte n’est posée : le guide dit lesquelles prévoir.
- La sonde de vie laisse deux minutes à un pod bloqué, comme aujourd’hui.
