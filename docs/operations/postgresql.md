# Canevif sur PostgreSQL

PostgreSQL est la seule base de Canevif ([ADR 0007](../adr/0007-postgresql-et-plusieurs-pods.md)). **Un seul Canevif sert une base**, sauf si l’exploitation choisit [plusieurs pods](plusieurs-pods.md).

À 120 éditeurs sur un tableau, une modification est confirmée en 0,1 à 0,2 s (p95, réseau de 1 ms vers la base, 80 ms vers les pages) ; 0,3 s dans une passe lancée juste après le remplissage de la base.

**Une installation sur SQLite ne se reprend pas** : la base part vide. L’ancien volume, par exemple `canevif-donnees`, n’est ni lu, ni modifié, ni effacé ; seule l’ancienne version le relit. Avec le même projet Compose, l’ancien fichier `canevif.sqlite` reste dans le volume `canevif-data` : il garde les anciennes données. Le supprimer à la main, une fois sûr de ne plus en avoir besoin.

## Essayer sur un poste

```bash
docker compose up --build
```

Les mots de passe et le certificat se fabriquent au premier démarrage, dans des volumes. La base n’a aucun port ouvert sur le poste.

**Avec l’IA et le SSO**, ajouter leurs surcharges, dans cet ordre : `-f compose.yaml -f compose.ai.yaml -f compose.oidc.yaml`. Leurs réglages sont ceux de [l’IA](ia-installation.md) et du [SSO](sso-installation.md). Garder la même liste pour toutes les commandes qui suivent.

**Mémoire**, mesurée le 24 décembre 2026 sur un poste de quatre cœurs, donc trois postes. L’usage : vingt personnes connectées, cinq tableaux de 2 000 objets relus sans cesse pendant trente secondes, sans écriture. C’est une mesure courte, pas une limite.

| | Au repos | Au plus haut |
|---|---|---|
| Canevif | 450 Mio | 900 Mio |
| PostgreSQL | 60 Mio | 80 Mio |

Prévoir 2 Gio libres pour Docker. `CANEVIF_BOARD_DESKS=1` réduit la mémoire de Canevif sur un petit poste, au prix d’un seul tableau à la fois.

## OpenShift

PostgreSQL fait partie de la [base Kubernetes](../../kubernetes/README.md) : rien à ajouter. Un Job fabrique les mots de passe. Pour les créer soi-même, avant d’installer :

```bash
# Une fois : trois mots de passe distincts, d’au moins 24 caractères. Ils ne s’affichent pas et ne passent pas en argument.
umask 077; dossier=$(mktemp -d)
openssl rand -hex 32 | tr -d '\n' > "$dossier/owner-password"
openssl rand -hex 32 | tr -d '\n' > "$dossier/service-password"
openssl rand -hex 32 | tr -d '\n' > "$dossier/backup-password"
oc -n "$OPENSHIFT_PROJECT" create secret generic canevif-base --from-file="$dossier/owner-password" --from-file="$dossier/service-password" \
  --from-file="$dossier/backup-password"
rm "$dossier"/*-password
```

Taille et mémoire de la base, dans votre copie d’`exemple/` :

```yaml
patches:
  - target: { kind: PersistentVolumeClaim, name: canevif-postgres }
    patch: '- { op: replace, path: /spec/resources/requests/storage, value: 50Gi }'
  - target: { kind: StatefulSet, name: canevif-postgres }
    patch: |
      - { op: replace, path: /spec/template/spec/containers/0/resources/requests/memory, value: 4Gi }
      - { op: replace, path: /spec/template/spec/containers/0/resources/limits/memory, value: 4Gi }
```

Ce que la base Kubernetes contient :

| Ressource | Rôle |
|---|---|
| StatefulSet `canevif-postgres`, un pod | Jamais deux PostgreSQL sur le même volume. Image figée par empreinte, UID du projet, racine en lecture seule |
| Volume `canevif-postgres` | Les données. Distinct de `canevif-data`, qui garde la clé des liens visiteurs |
| Service interne et certificat | Sur OpenShift, le certificat et son autorité viennent du cluster (« service serving certificates ») ; ailleurs, le Job les fabrique |
| Règles réseau | Canevif et la sauvegarde joignent la base, personne d’autre ; la base ne joint personne |
| Tâche `canevif-postgres-sauvegarde` et son volume | Une archive chaque nuit à 2 h 17 UTC, relue en entier, gardée 14 jours. Son compte, `canevif_sauvegarde`, lit toute la base et n’y écrit pas. Heure et durée se changent par un patch ; la pièce `sans-sauvegarde` la retire |
| Init `schema` du pod Canevif | Installe l’étape de schéma qui manque, avec le compte propriétaire. Le service ne voit pas ce mot de passe |

**Avec une base que l’organisation fournit**, aucun PostgreSQL n’est déployé :

```yaml
components: [../components/base-fournie, ../components/adresse]
patches:
  - target: { kind: Deployment, name: canevif }
    patch: |
      - op: replace
        path: /spec/template/spec/initContainers/0/env/0/value
        value: postgres://canevif_proprietaire@pg.exemple.ch:5432/canevif?passwordFile=/run/secrets/canevif-schema/owner-password&ca=/run/config/canevif-postgres/ca.crt
      - op: replace
        path: /spec/template/spec/containers/0/env/0/value
        value: postgres://canevif@pg.exemple.ch:5432/canevif?passwordFile=/run/secrets/canevif-postgres/service-password&ca=/run/config/canevif-postgres/ca.crt&files=/var/lib/canevif
```

Créer le Secret `canevif-base` avec `owner-password` et `service-password`, et la ConfigMap `autorite-base` avec `ca.crt`. Avec `sortie-fermee`, y ajouter l’adresse de la base. L’équipe des bases prépare :

```sql
CREATE ROLE canevif_proprietaire LOGIN PASSWORD '…';
CREATE ROLE canevif LOGIN PASSWORD '…';  -- aucun autre droit : le service refuse un compte puissant
CREATE DATABASE canevif OWNER canevif_proprietaire TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C';
REVOKE ALL ON DATABASE canevif FROM PUBLIC;
GRANT CONNECT ON DATABASE canevif TO canevif;
```

PostgreSQL 16 ou plus récent, avec ICU. Le classement `C` est vérifié : un autre changerait l’ordre des listes. Un répartiteur de connexions en mode « transaction », comme PgBouncer, ne convient pas : le verrou de l’écrivain unique vit dans la session. Laisser `autovacuum` actif : sans statistiques, un grand tableau se lit en entier à chaque geste.

## L’adresse

```text
postgres://COMPTE@HÔTE:5432/BASE?passwordFile=/…&ca=/…&files=/var/lib/canevif
```

| Réglage | Sens |
|---|---|
| `passwordFile` | Fichier du mot de passe, relu à chaque connexion. Un mot de passe dans l’adresse est refusé |
| `ca` | Autorité du certificat. Le certificat et le nom d’hôte sont toujours vérifiés |
| `tls=off` | Liaison en clair, à écrire en toutes lettres |
| `socket` | Dossier d’une prise locale, sans réseau |
| `files` | Dossier de la clé des liens visiteurs, qui n’entre pas dans la base. Facultatif avec les clés communes |

## Les postes

Le service ouvre plusieurs connexions : la sienne et une par « poste », un fil d’exécution qui enregistre les gestes et ouvre les tableaux. Deux tableaux avancent ainsi en même temps ; sur un même tableau, les gestes gardent leur ordre.

| Réglage | Sens |
|---|---|
| `CANEVIF_BOARD_DESKS` | Nombre de postes, de 0 à 8. Sans réglage : le nombre de cœurs moins un, entre 2 et 4. `0` revient à une seule connexion, comme avant les postes |

- **Connexions à prévoir** par pod : le nombre de postes, plus une, plus quatre pour les limites et les connexions d’entreprise en cours (une seule au calme). Et quelques-unes pour l’exploitation. Avec plusieurs pods, jusqu’à six de plus par pod pour les baux et les annonces : seize pods à quatre postes en demandent 240.
- **Mémoire** : environ 100 Mo de plus par poste, mesurés sur une base vide. Le pod du modèle OpenShift, à 2 Gio, les contient.
- **Démarrage** : le service attend ses postes avant de répondre, une à deux secondes de plus.

## Les clés communes

**Un seul pod n’en a pas besoin**, sous Windows et avec Compose non plus : il tire son secret au démarrage et garde la clé des liens visiteurs dans `files`. Plusieurs pods doivent relire ce que signe un autre : ils lisent les mêmes clés dans un Secret monté, et refusent de démarrer sans elles.

| Réglage | Sens |
|---|---|
| `CANEVIF_KEYS` | Dossier où le Secret est monté, en chemin absolu. Sans ce réglage, chaque processus a ses propres clés |

| Clé du Secret | Contenu |
|---|---|
| `current` | Obligatoire. 64 caractères hexadécimaux : `openssl rand -hex 32` |
| `accepted` | Seulement pendant une rotation : l’autre clé, relue mais jamais employée pour signer |
| `visitor-link-key` | Facultatif : l’ancien fichier du même nom, tel quel, quand un pod seul passe aux clés communes. Sans lui, les anciens liens s’ouvrent toujours, mais leur adresse ne se réaffiche plus |

Monter le Secret entier, sans `subPath`, lisible par le seul compte de Canevif. Une clé absente ou mal formée arrête le démarrage ; le message la nomme sans jamais montrer sa valeur. Sur Kubernetes et OpenShift, le Job d’installation a déjà créé ce Secret avec `current`. Le créer soi-même, avant d’installer :

```bash
umask 077
cles=$(mktemp -d)
openssl rand -hex 32 > "$cles/current"
# Passage d’un pod seul aux clés communes : reprendre aussi son ancien fichier.
# oc exec deployment/canevif -c canevif -- node -e "process.stdout.write(require('fs').readFileSync('/var/lib/canevif/visitor-link-key'))" > "$cles/visitor-link-key"
oc create secret generic canevif-cles --from-file="$cles"
rm -r "$cles"
```

Le Secret `canevif-cles` existe déjà ? `create` est refusé : y ajouter seulement l’ancienne clé, Canevif à un pod encore en marche.

```bash
umask 077
dossier=$(mktemp -d)
oc exec deployment/canevif -c canevif -- node -e "process.stdout.write(require('fs').readFileSync('/var/lib/canevif/visitor-link-key'))" > "$dossier/cle"
[ "$(wc -c < "$dossier/cle")" = 32 ] && printf '{"data":{"visitor-link-key":"%s"}}' "$(base64 < "$dossier/cle" | tr -d '\n')" > "$dossier/cle.json" \
  && oc patch secret/canevif-cles --type=merge --patch-file="$dossier/cle.json"
rm -r "$dossier"
```

**Garder une copie de ce Secret à part des sauvegardes de la base**, comme un mot de passe : avec les deux, on recalcule l’adresse des liens visiteurs.

**Changer de clé sans coupure**, en trois redémarrages progressifs, chacun terminé avant le suivant :

1. mettre la nouvelle clé dans `accepted` : tous les pods sauront la relire ;
2. échanger les deux : la nouvelle signe, l’ancienne se relit encore ;
3. retirer `accepted`. Les liens visiteurs émis sous l’ancienne clé s’ouvrent toujours ; leur adresse ne se réaffiche plus.

Pendant l’étape 2, les pods de l’ancienne et de la nouvelle clé comptent les essais à part : une limite peut compter double, le temps du redémarrage. **Clé divulguée** : arrêter tous les pods, mettre une nouvelle clé sans `accepted`, redémarrer, puis révoquer les liens visiteurs. Pod par pod, c’est refusé : un pod dont la clé diffère de celle des pods en service ne démarre pas et le dit (`CANEVIF_KEYS : ce pod n’a pas la même clé…`). S’il ne peut joindre un pod en service par le port interne, il refuse aussi, après une minute. Une clé changée ne ferme aucun lien.

### Ce que les pods comptent ensemble

Essais de mot de passe, connexions d’entreprise, recherches, visites, lectures lourdes : ces limites et les connexions SSO commencées sont dans deux tables de la base, `cv_limits` et `cv_oidc_flows`. Elles ne contiennent que des empreintes et un contenu chiffré, se vident d’elles-mêmes, et repartent vides si PostgreSQL s’arrête brutalement ou se restaure : une personne en train de se connecter recommence.

## Sauvegarder et restaurer

La sauvegarde se fait en service. Copier aussi `visitor-link-key`, du volume `canevif-data` : sans elle, les liens visiteurs restent valables, mais leur adresse ne se réaffiche plus.

### Sous Windows, installé par `canevif.ps1`

`-Sauvegarder` copie la base et la clé, `-Restaurer` les remet : [guide](installation.md#windows-avec-docker). Les commandes `docker compose` ci-dessous ne valent pas pour cette installation : lancées depuis le dossier du ZIP, elles viseraient un autre projet, sans le dire.

### Avec Compose

Dans ces commandes, `docker compose` porte les mêmes `-f` qu’au démarrage.

```bash
docker compose exec postgres bash /outils/sauvegarder.sh
mkdir sauvegardes   # la première fois ; de préférence hors du dépôt, dans un dossier privé
docker compose cp postgres:/sauvegardes/. ./sauvegardes/
docker compose cp canevif:/var/lib/canevif/visitor-link-key ./sauvegardes/
```

La première commande écrit l’archive dans un volume, la relit en entier et donne son nom. `cp` la sort sur le poste : une sauvegarde restée dans Docker disparaît avec lui. **Ce dossier contient tout**, adresses, empreintes de mots de passe et clé des liens visiteurs comprises : en limiter l’accès et le chiffrer. La dernière commande échoue tant qu’aucun lien visiteur n’a été créé. Ne pas remplacer ces commandes par `pg_dump … > fichier` : Windows PowerShell récrit ce qu’il redirige et abîme l’archive.

**Avant de restaurer, même pour changer seulement de machine** : la restauration ferme les sessions, les liens et séances de visite, les intégrations, les jetons d’API, les invitations et l’accès général par lien que contient la sauvegarde. Sans cela, ceux qui ont été retirés depuis se rouvriraient. Chacun se reconnecte, et **les liens, invitations et jetons encore utiles sont à recréer et à renvoyer** : prévenir les personnes. Les comptes, les tableaux et les personnes qui y ont déjà accès restent. La commande l’annonce en commençant et donne à la fin le nombre d’accès fermés par sorte.

Restaurer, avec le nom donné par la sauvegarde :

```bash
docker compose cp ./sauvegardes/canevif-AAAAMMJJ-HHMMSS.dump postgres:/sauvegardes/
docker compose exec --privileged --user 0 postgres chown 26:0 /sauvegardes/canevif-AAAAMMJJ-HHMMSS.dump   # l’archive recopiée appartient au compte du poste ou à root ; elle passe à celui de PostgreSQL
docker compose stop canevif
docker compose exec postgres bash /outils/restaurer.sh canevif-AAAAMMJJ-HHMMSS.dump
```

**Avant de relancer Canevif**, relire ce que la sauvegarde ramène. Droits, comptes retirés, mots de passe, identités associées et SSO obligatoire reviennent à la date de l’archive : un accès retiré depuis est rouvert, un espace où le SSO est devenu obligatoire depuis ne l’exige plus. Comparer les deux bases, la seconde sous le nom affiché par la restauration :

```bash
docker compose exec postgres psql canevif -c "SELECT organization_id, enforced, version FROM organization_sso_policies ORDER BY 1"
docker compose exec postgres psql canevif_avant_… -c "SELECT organization_id, enforced, version FROM organization_sso_policies ORDER BY 1"
```

**Remettre la clé des liens visiteurs**, sur une machine neuve par exemple. Recopiée seule, elle appartiendrait à `root` et Canevif ne pourrait pas la lire :

```bash
docker compose cp ./sauvegardes/visitor-link-key canevif:/var/lib/canevif/
docker run --rm --network none --user 0:0 --volumes-from "$(docker compose ps --all --quiet canevif)" --entrypoint bash \
  "$(docker inspect --format '{{.Config.Image}}' "$(docker compose ps --all --quiet postgres)")" \
  -c 'chown 1000:0 /var/lib/canevif/visitor-link-key && chmod 600 /var/lib/canevif/visitor-link-key'
```

Refaire les retraits et la [préparation du SSO](sso-installation.md#6-rendre-le-sso-obligatoire-pour-une-organisation) qui manquent, puis `docker compose up -d`. Sans SSO obligatoire dans l’installation, ces deux commandes répondent que la table n’existe pas.

La restauration refuse une base en service. Elle remplit une base neuve, puis échange les noms : une archive abîmée ne change rien, et l’ancienne base reste sous le nom `canevif_avant_…`, affiché à la fin. La supprimer, une fois la restauration vérifiée : `docker compose exec postgres dropdb canevif_avant_…`. Pour y revenir, par exemple si Canevif refuse une archive d’une version plus récente, l’arrêter puis échanger les noms :

```bash
avant=canevif_avant_AAAAMMJJ_HHMMSS   # le nom affiché par la restauration
docker compose stop canevif \
  && docker compose exec postgres psql -v ON_ERROR_STOP=1 --single-transaction postgres \
    -c "ALTER DATABASE canevif RENAME TO canevif_refusee" -c "ALTER DATABASE $avant RENAME TO canevif" \
  && docker compose up -d
```

### Sur OpenShift ou Kubernetes

Les commandes sont écrites pour `oc`, dans le bon projet. Sans lui, définir d’abord, dans Bash, avec le contexte et l’espace de l’installation :

```bash
oc() { kubectl --context docker-desktop --namespace canevif "$@"; }   # canevif-pods à plusieurs pods
```

Pour rendre une archive de la nuit plutôt qu’une copie faite à la main, [la sortir de son volume](plusieurs-pods.md#surveiller).

```bash
umask 077
set -o noclobber   # refuse d’écrire dans un fichier déjà là, dont les droits seraient gardés
oc exec canevif-postgres-0 -- pg_dump --format=custom --no-owner --no-privileges canevif > canevif.dump
```

Ce fichier contient tout, adresses et empreintes de mots de passe comprises : le chiffrer et en limiter l’accès. Une restauration ramène aussi les droits et le SSO obligatoire à la date de l’archive : même relecture qu’avec Compose. Une archive se fait aussi chaque nuit, dans le volume `canevif-postgres-sauvegarde`. Dans un Secret d’avant ce compte, [ajouter `backup-password`](../../kubernetes/README.md#reprendre-une-installation-faite-avec-les-anciens-rendus) avant d’appliquer : sinon PostgreSQL ne redémarre pas. **Elle reste dans le cluster** : la perte du stockage emporterait la base et ses archives. La copier ailleurs, chiffrée, revient à l’exploitation ; la fréquence et la durée sont à décider par le propriétaire. Vérifier qu’elle a lieu, et en demander une tout de suite :

```bash
oc get cronjob/canevif-postgres-sauvegarde -o jsonpath='{.status.lastSuccessfulTime}{"\n"}'
copie=sauvegarde-$(date -u +%Y%m%d-%H%M%S)   # un nom neuf : « wait » accepterait la copie d’une autre fois
oc create job --from=cronjob/canevif-postgres-sauvegarde "$copie" \
  && oc wait --for=condition=complete "job/$copie" --timeout=10m \
  && oc logs "job/$copie"   # « Sauvegarde vérifiée : canevif-….dump »
```

Restaurer se fait dans une base neuve, l’ancienne restant à côté. Les liens, invitations, jetons et sessions de la sauvegarde se ferment, comme avec Compose : prévenir d’abord les personnes.

```bash
avant=canevif_avant_$(date -u +%Y%m%d_%H%M%S)   # un nom neuf : une seconde restauration serait sinon refusée
[ -s canevif.dump ] \
&& oc scale deployment/canevif --replicas=0 && oc rollout status deployment/canevif \
&& oc exec -i canevif-postgres-0 -- psql -v ON_ERROR_STOP=1 postgres <<'NEUVE' \
&& oc exec -i canevif-postgres-0 -- pg_restore --username=canevif_proprietaire --dbname=canevif_neuve --no-owner --no-privileges \
  --exit-on-error --single-transaction < canevif.dump \
&& oc exec canevif-postgres-0 -- psql -v ON_ERROR_STOP=1 -q -o /dev/null canevif_neuve -c 'SELECT 1 FROM public.cv_schema' \
&& sed -n '/^DO \$fermer/,/^SELECT/p' kubernetes/base/postgres/restaurer.sh >| fermer.sql && [ -s fermer.sql ] \
&& oc exec -i canevif-postgres-0 -- psql -v ON_ERROR_STOP=1 --username=canevif_proprietaire --single-transaction -At -f - canevif_neuve < fermer.sql \
&& oc exec -i canevif-postgres-0 -- psql -v ON_ERROR_STOP=1 --single-transaction -v avant="$avant" -f - postgres <<'ECHANGE' \
&& rm fermer.sql && echo "Restaurée. L’ancienne base est $avant."
DROP DATABASE IF EXISTS canevif_neuve;
CREATE DATABASE canevif_neuve OWNER canevif_proprietaire TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C';
NEUVE
ALTER DATABASE canevif RENAME TO :"avant";
ALTER DATABASE canevif_neuve RENAME TO canevif;
REVOKE ALL ON DATABASE canevif FROM PUBLIC;
GRANT CONNECT ON DATABASE canevif TO canevif;
SELECT 'GRANT CONNECT ON DATABASE canevif TO canevif_sauvegarde' FROM pg_roles WHERE rolname = 'canevif_sauvegarde' \gexec
ECHANGE
```

Les deux bases ne s’échangent qu’une fois la nouvelle entière, ses sessions, visites, jetons et invitations fermés comme avec Compose ; leur nombre s’affiche. **Sans « Restaurée », la base d’avant est toujours en place** : relancer Canevif la sert.

À un pod, l’init `schema` rend ses droits au service et refait les statistiques :

```bash
oc scale deployment/canevif --replicas=1
```

À plusieurs pods, le Job `canevif-schema` s’en charge, et il ne se rejoue pas seul. Sans lui, les pods redémarrent sans fin, faute de droits :

```bash
oc delete job/canevif-schema --ignore-not-found \
  && oc apply -k kubernetes/chez-nous -l app.kubernetes.io/name=canevif-schema \
  && oc wait --for=condition=complete --timeout=30m job/canevif-schema \
  && oc scale deployment/canevif --replicas=2
```

Une fois la restauration vérifiée, effacer l’ancienne base : `oc exec canevif-postgres-0 -- dropdb "$avant"`.

La base doit appartenir à `canevif_proprietaire`, sinon les clés étrangères se vérifient sans droit de lecture. Pour revenir : arrêter Canevif et échanger les deux noms.

## Installer une fonction facultative

Certaines fonctions demandent des tables de plus, absentes par défaut : leur seule présence les allume. Elles s’installent Canevif arrêté, base sauvegardée, et ne s’enlèvent pas.

```bash
docker compose stop canevif
docker compose run --rm --no-deps schema node server/postgres/manage.mjs migrate --contract application-administration
docker compose up -d
```

Sur OpenShift, à un pod, l’étape `schema` se joue à chaque démarrage du pod, avant Canevif et avec le compte propriétaire. Changer sa commande suffit ; elle peut rester ainsi. Non essayé sur un vrai cluster.

```bash
oc patch deployment/canevif --type=json -p '[{"op":"replace","path":"/spec/template/spec/initContainers/0/command",
  "value":["node","server/postgres/manage.mjs","migrate","--contract","application-administration"]}]'
```

À plusieurs pods, cette étape est le Job `canevif-schema` : y changer `command` dans votre surcouche, puis suivre la [mise à jour](plusieurs-pods.md#mettre-à-jour).

| `--contract` | Ce qu’il allume |
|---|---|
| `workspace-administration`, `visitor-options`, `space-openings`, `application-administration` | L’[administration](administration-avancee.md) ; chacun entraîne les précédents |
| `organization-sso` | Le registre du [SSO obligatoire](sso-installation.md#6-rendre-le-sso-obligatoire-pour-une-organisation), à préparer ensuite |
| `sticky-reaction-counters`, `sticky-reaction-compensation`, `visitor-history-v13`, `facilitator-lock-v3` | Sur décision du propriétaire seulement |

## Processeur nécessaire

PostgreSQL 16.16 vient de CentOS 10, qui demande un processeur **x86-64-v3** : Intel Core depuis 2013, AMD depuis 2015. Des Pentium et Celeron plus récents n’y répondent pas, ni une machine virtuelle qui masque AVX2. Sur un cluster, le vérifier **avant** la mise à jour, sur le nœud de la base :

```bash
oc exec canevif-postgres-0 -- bash -c 'for f in avx2 bmi1 bmi2 f16c fma abm movbe; do grep -qw $f /proc/cpuinfo || echo "manque : $f"; done; echo vérifié'
```

Si quelque chose manque, garder la version en place, ou placer la base sur un autre nœud. Sous Windows, `canevif.ps1` et `canevif-kubernetes.ps1` le vérifient avant d’arrêter la version en place, et le disent.

## Quand quelque chose ne va pas

| Message | Cause et geste |
|---|---|
| « Un autre Canevif sert déjà cette base » | Un second service attend 32 s, puis refuse. Après la perte brutale d’un nœud, l’ancienne session rend sa place en 25 s environ |
| « a servi cette base pendant la coupure : celui-ci s’arrête » | Le service a perdu sa place ; il s’arrête pour repartir de zéro |
| `database_link_lost`, réponse 503 | Liaison coupée. Le service se reconnecte seul. Une écriture coupée pendant sa confirmation n’est jamais rejouée. Sur un tableau ou en créant un tableau, la page la redemande avec le même identifiant, sans doublon ; ailleurs, vérifier avant de recommencer |
| « a perdu des protections de son schéma » | Un déclencheur, une fonction, une clé, un contrôle, une colonne obligatoire, un index ou l’étiquette d’un contrat manque ou reste coupé, après une maintenance ou une restauration partielle. Si les noms commencent par `application_`, lancer la [réparation](administration-generale.md#commandes-de-lexploitation), qui ferme aussi les accès gardés par un compte suspendu. Sinon, restaurer une sauvegarde complète |
| « permission denied » après une restauration | Relancer `manage.mjs migrate`, ou redémarrer le pod Canevif |
| `CPU does not support x86-64-v3`, journal de PostgreSQL | [Processeur trop ancien](#processeur-nécessaire). Revenir à la version précédente |
| `postgres_unfit` | Version, encodage ou classement de la base : la recréer comme ci-dessus |

- **Arrêt de PostgreSQL**, pour sa mise à jour par exemple : Canevif répond 503, puis reprend seul. Avec un seul pod de base, cette coupure est inévitable.
- **Changer un mot de passe** : modifier le Secret, redémarrer `canevif-postgres`, puis `canevif`.
- **Certificat** : le cluster le renouvelle environ un an avant sa fin. PostgreSQL ne le relit qu’à son redémarrage : le redémarrer au moins une fois par an.
- **Image de PostgreSQL** : l’empreinte se change dans `kubernetes/base/`, `compose.yaml` et `scripts/passage-ancien-nom.sh` ; un essai vérifie qu’elles restent égales. La surveillance quotidienne signale une image plus récente. Avant de la livrer, jouer `scripts/agent/essais/changement-postgres.mjs`, qui compare chaque table et relit chaque index. Une version majeure demande une sauvegarde puis une restauration.
- **Copie interne des images** : depuis la 16.16, le nom est `quay.io/sclorg/postgresql-16-c10s`. Une surcouche qui remplace `postgresql-16-c9s` sous `images` ne remplace plus rien : y changer le nom.

## Refaire les mots de passe et le certificat

Les trois volumes de clés vont **ensemble** : en retirer un seul empêche Canevif ou PostgreSQL de démarrer. Les données restent. Le certificat, lui, se refait seul s’il est expiré, ou s’il a été fabriqué un jour où l’horloge avançait.

```bash
docker compose down   # sans -v, avec les mêmes -f qu’au démarrage
projet=canevif        # le nom du projet, d’après « docker compose ls »
docker volume rm "${projet}_postgres-cles" "${projet}_schema-cles" "${projet}_canevif-cles"
```

Relancer ensuite Canevif comme d’habitude. Sous Windows, dans PowerShell, puis relancer `canevif.ps1` :

```powershell
docker compose --project-name canevif-app down
docker volume rm canevif-app_postgres-cles canevif-app_schema-cles canevif-app_canevif-cles
```

## Changer le schéma

Pour qui développe. Le schéma PostgreSQL est figé dans `server/postgres/schema/`, à partir de celui que `server/store.mjs` déclare.

```bash
node scripts/postgres-schema.mjs           # compare ; la suite du produit le vérifie aussi
node scripts/postgres-schema.mjs --write   # écrit les étapes pas encore gelées
node scripts/postgres-schema.mjs --freeze  # gèle ce qui est écrit, avant de publier la version
```

- **Le socle et les neuf contrats sont gelés** depuis le 25 décembre 2026 : leurs empreintes sont dans `server/postgres/schema/empreintes.json`. La suite du produit refuse qu’un de ces fichiers change.
- **Pour faire évoluer le schéma** : le déclarer dans `server/store.mjs` comme avant, écrire le SQL qui y mène dans `evolutions` de `scripts/postgres-schema.mjs`, sous le nom `0002-…`, ajouter ce nom à `migrations` dans `server/postgres/frozen.mjs`, puis lancer `--write`. L’outil refuse si l’étape ne mène pas exactement au schéma déclaré.
- **Ce que seul PostgreSQL connaît** (tables et fonctions `cv_…`) s’écrit dans le champ `service` de l’étape, comme `server/postgres/pods.sql` pour `0002-pods`.
- **Les étapes d’après le socle se notent dans `cv_steps`**, pas dans `cv_schema` : la version précédente les ignore et sert encore la base. La colonne `needs` nomme la plus ancienne étape qu’une version doit connaître ; une étape qui ne fait qu’ajouter garde `0001-socle`.
- Une étape ajoute des tables, des index, des déclencheurs et des colonnes, ou remplace un déclencheur. Le démarrage refuse une base dont une étape manque ou dont l’empreinte diffère.
- **Une étape qui ne fait qu’ajouter à côté se pose pendant le service.** La nommer aussi dans `additive` de `server/postgres/frozen.mjs`. `beyondAdding` (`server/postgres/additive.mjs`) relit son texte, et un essai refuse le reste :

| Pendant le service | À l’arrêt seulement |
|---|---|
| Table, suite, fonction neuves ; index et déclencheurs sur ces tables | Déclencheur sur une table existante, fonction remplacée |
| Colonne ajoutée à une table existante, facultative ou à valeur par défaut constante | Colonne obligatoire sans défaut, défaut calculé, colonne retirée ou changée |
| Règle sur les seules colonnes ajoutées, que leur valeur par défaut respecte : `ADD CONSTRAINT cv_0004_nom … NOT VALID`, dans le champ `after` de l’étape. Une clé vers une autre table porte `ON DELETE CASCADE` ou `SET NULL`, sur une colonne facultative sans défaut | Règle sur une colonne existante |
| Index ordinaire de colonnes sur une table existante | Index d’unicité, ou d’une expression, sur une table existante |

- **Ajouter, puis retirer deux versions plus tard.** La version N ajoute la colonne et l’écrit, en gardant l’ancienne à jour. La version N+1 ne lit plus l’ancienne. La version N+2 la retire, service arrêté. Entre deux versions voisines, chacune sert ainsi la base de l’autre.
- **Ce que l’outil ne voit pas.** L’ancienne version recopie, restaure ou recrée une ligne sans la colonne nouvelle : elle reprend alors sa valeur par défaut. La nouvelle version doit l’accepter. Prendre un nom de colonne qu’aucune table n’emploie : l’essai le vérifie, pas pour les alias des requêtes. Un index ordinaire refuse aussi une valeur de plus de 2 700 octets : ne pas indexer un texte libre.
- **Index et règles s’achèvent après l’étape** : l’index se construit par `CREATE INDEX CONCURRENTLY`, puis la règle se valide, sans retenir une écriture. Chacun attend les transactions déjà ouvertes, une sauvegarde par exemple. Si cela échoue, `migrate` sort en erreur, l’ancienne version continue, la nouvelle refuse de démarrer ; relancer `migrate` achève le travail.
- **Première colonne ajoutée : pas de retour vers les anciennes versions.** Celles d’avant cette règle lisent `*`, et une colonne de plus décalerait ce qu’elles lisent, un rôle compris. `migrate` refuse donc l’ajout pendant qu’elles servent, puis pose la marque `colonnes-nommees` qui les empêche de démarrer.
- Pendant le service, `migrate` pose toutes les étapes additives demandées ou aucune, sans arrêter un pod. Il n’attend un verrou qu’une demi-seconde, puis recommence, une minute au plus. S’il manque une autre étape, il refuse avec le code 1 et rien ne change. Relancé une fois l’étape posée, il constate et finit avec le code 0.
- `tests/postgres/run.sh <essai>` joue un essai sur un PostgreSQL jetable, avec la version 16 installée sur le poste.
