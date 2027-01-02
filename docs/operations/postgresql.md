# Canevif on PostgreSQL

PostgreSQL is Canevif’s only database ([ADR 0007](../adr/0007-postgresql-et-plusieurs-pods.md)). **A single Canevif serves a database**, unless operations choose [several pods](plusieurs-pods.md).

With 120 editors on one board, a change is confirmed in 0.1 to 0.2 s (p95, 1 ms network to the database, 80 ms to the pages); 0.3 s in a run started just after the database was filled.

**An installation on SQLite cannot be carried over**: the database starts empty. The old volume, for example `canevif-donnees`, is neither read, nor changed, nor deleted; only the old version can read it. With the same Compose project, the old `canevif.sqlite` file stays in the `canevif-data` volume: it keeps the old data. Delete it by hand, once you are sure you no longer need it.

## Try it on a computer

```bash
docker compose up --build
```

The passwords and the certificate are made at first start, in volumes. The database has no open port on the computer.

**With AI and SSO**, add their overrides, in this order: `-f compose.yaml -f compose.ai.yaml -f compose.oidc.yaml`. Their settings are those of [AI](ia-installation.md) and [SSO](sso-installation.md). Keep the same list for all the commands that follow.

**Memory**, measured on 24 December 2026 on a four-core computer, hence three desks. The usage: twenty people connected, five boards of 2,000 objects reread constantly for thirty seconds, with no writes. This is a short measurement, not a limit.

| | Idle | At peak |
|---|---|---|
| Canevif | 450 MiB | 900 MiB |
| PostgreSQL | 60 MiB | 80 MiB |

Allow 2 GiB free for Docker. `CANEVIF_BOARD_DESKS=1` reduces Canevif’s memory on a small computer, at the cost of only one board at a time.

## OpenShift

PostgreSQL is part of the [Kubernetes base](../../kubernetes/README.md): nothing to add. A Job makes the passwords. To create them yourself, before installing:

```bash
# Once: three different passwords, of at least 24 characters. They are not displayed and are not passed as arguments.
umask 077; dossier=$(mktemp -d)
openssl rand -hex 32 | tr -d '\n' > "$dossier/owner-password"
openssl rand -hex 32 | tr -d '\n' > "$dossier/service-password"
openssl rand -hex 32 | tr -d '\n' > "$dossier/backup-password"
oc -n "$OPENSHIFT_PROJECT" create secret generic canevif-base --from-file="$dossier/owner-password" --from-file="$dossier/service-password" \
  --from-file="$dossier/backup-password"
rm "$dossier"/*-password
```

Size and memory of the database, in your copy of `exemple/`:

```yaml
patches:
  - target: { kind: PersistentVolumeClaim, name: canevif-postgres }
    patch: '- { op: replace, path: /spec/resources/requests/storage, value: 50Gi }'
  - target: { kind: StatefulSet, name: canevif-postgres }
    patch: |
      - { op: replace, path: /spec/template/spec/containers/0/resources/requests/memory, value: 4Gi }
      - { op: replace, path: /spec/template/spec/containers/0/resources/limits/memory, value: 4Gi }
```

What the Kubernetes base contains:

| Resource | Role |
|---|---|
| StatefulSet `canevif-postgres`, one pod | Never two PostgreSQL on the same volume. Image pinned by digest, UID from the project, read-only root |
| Volume `canevif-postgres` | The data. Separate from `canevif-data`, which keeps the visitor link key |
| Internal Service and certificate | On OpenShift, the certificate and its authority come from the cluster (“service serving certificates”); elsewhere, the Job makes them |
| Network policies | Canevif and the backup reach the database, nobody else does; the database reaches nobody |
| `canevif-postgres-sauvegarde` job and its volume | One archive every night at 2:17 UTC, read back in full, kept for 14 days. Its account, `canevif_sauvegarde`, reads the whole database and does not write to it. Time and retention are changed by a patch; the `sans-sauvegarde` component removes it |
| `schema` init container of the Canevif pod | Installs the missing schema step, with the owner account. The service does not see this password |

**With a database that the organization provides**, no PostgreSQL is deployed:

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

Create the `canevif-base` Secret with `owner-password` and `service-password`, and the `autorite-base` ConfigMap with `ca.crt`. With `sortie-fermee`, add the database address to it. The database team prepares:

```sql
CREATE ROLE canevif_proprietaire LOGIN PASSWORD '…';
CREATE ROLE canevif LOGIN PASSWORD '…';  -- no other permission: the service refuses a powerful account
CREATE DATABASE canevif OWNER canevif_proprietaire TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C';
REVOKE ALL ON DATABASE canevif FROM PUBLIC;
GRANT CONNECT ON DATABASE canevif TO canevif;
```

PostgreSQL 16 or later, with ICU. The `C` collation is checked: another one would change the order of lists. A connection pooler in “transaction” mode, such as PgBouncer, is not suitable: the single-writer lock lives in the session. Leave `autovacuum` on: without statistics, a large board is read in full at every action.

## The address

```text
postgres://ACCOUNT@HOST:5432/DATABASE?passwordFile=/…&ca=/…&files=/var/lib/canevif
```

| Setting | Meaning |
|---|---|
| `passwordFile` | Password file, reread at each connection. A password in the address is refused |
| `ca` | Certificate authority. The certificate and the host name are always checked |
| `tls=off` | Unencrypted connection, to be spelled out explicitly |
| `socket` | Folder of a local socket, without a network |
| `files` | Folder of the visitor link key, which does not go into the database. Optional with shared keys |

## Desks

The service opens several connections: its own and one per “desk”, a thread that saves actions and opens boards. Two boards thus move forward at the same time; on a single board, actions keep their order.

| Setting | Meaning |
|---|---|
| `CANEVIF_BOARD_DESKS` | Number of desks, from 0 to 8. When not set: the number of cores minus one, between 2 and 4. `0` goes back to a single connection, as before desks |

- **Connections to allow for** per pod: the number of desks, plus one, plus four for limits and enterprise sign-ins in progress (only one when quiet). And a few for operations. With several pods, up to six more per pod for leases and announcements: sixteen pods with four desks require 240.
- **Memory**: about 100 MB more per desk, measured on an empty database. The pod of the OpenShift template, at 2 GiB, can hold them.
- **Startup**: the service waits for its desks before answering, one to two seconds longer.

## Shared keys

**A single pod does not need them**, nor does it on Windows or with Compose: it draws its secret at startup and keeps the visitor link key in `files`. Several pods must be able to read back what another one signs: they read the same keys from a mounted Secret, and refuse to start without them.

| Setting | Meaning |
|---|---|
| `CANEVIF_KEYS` | Folder where the Secret is mounted, as an absolute path. Without this setting, each process has its own keys |

| Key in the Secret | Content |
|---|---|
| `current` | Required. 64 hexadecimal characters: `openssl rand -hex 32` |
| `accepted` | Only during a rotation: the other key, read back but never used to sign |
| `visitor-link-key` | Optional: the old file of the same name, as is, when a single pod moves to shared keys. Without it, old links still open, but their address can no longer be shown again |

Mount the whole Secret, without `subPath`, readable only by the Canevif account. A missing or malformed key stops startup; the message names it without ever showing its value. On Kubernetes and OpenShift, the installation Job has already created this Secret with `current`. To create it yourself, before installing:

```bash
umask 077
cles=$(mktemp -d)
openssl rand -hex 32 > "$cles/current"
# Moving a single pod to shared keys: also carry over its old file.
# oc exec deployment/canevif -c canevif -- node -e "process.stdout.write(require('fs').readFileSync('/var/lib/canevif/visitor-link-key'))" > "$cles/visitor-link-key"
oc create secret generic canevif-cles --from-file="$cles"
rm -r "$cles"
```

Does the `canevif-cles` Secret already exist? `create` is refused: add only the old key to it, with single-pod Canevif still running.

```bash
umask 077
dossier=$(mktemp -d)
oc exec deployment/canevif -c canevif -- node -e "process.stdout.write(require('fs').readFileSync('/var/lib/canevif/visitor-link-key'))" > "$dossier/cle"
[ "$(wc -c < "$dossier/cle")" = 32 ] && printf '{"data":{"visitor-link-key":"%s"}}' "$(base64 < "$dossier/cle" | tr -d '\n')" > "$dossier/cle.json" \
  && oc patch secret/canevif-cles --type=merge --patch-file="$dossier/cle.json"
rm -r "$dossier"
```

**Keep a copy of this Secret apart from the database backups**, like a password: with both, the address of visitor links can be recomputed.

**Change the key without interruption**, in three rolling restarts, each finished before the next:

1. put the new key in `accepted`: all pods will be able to read it back;
2. swap the two: the new one signs, the old one can still be read back;
3. remove `accepted`. Visitor links issued under the old key still open; their address can no longer be shown again.

During step 2, the pods with the old key and those with the new key count attempts separately: a limit may count double, for the duration of the restart. **Leaked key**: stop all pods, set a new key without `accepted`, restart, then revoke the visitor links. Pod by pod, this is refused: a pod whose key differs from that of the running pods does not start and says so (`CANEVIF_KEYS: this pod does not have the same key…`). If it cannot reach a running pod through the internal port, it also refuses, after one minute. Changing a key closes no link.

### What the pods count together

Password attempts, enterprise sign-ins, searches, visits, heavy reads: these limits and the SSO sign-ins in progress are in two tables of the database, `cv_limits` and `cv_oidc_flows`. They contain only digests and encrypted content, empty themselves, and start again empty if PostgreSQL stops abruptly or is restored: a person who is signing in starts over.

## Back up and restore

The backup is made while the service runs. Also copy `visitor-link-key`, from the `canevif-data` volume: without it, visitor links remain valid, but their address can no longer be shown again.

### On Windows, installed by `canevif.ps1`

`-Backup` copies the database and the key, `-Restore` puts them back: [guide](installation.md#windows-with-docker). The `docker compose` commands below do not apply to this installation: run from the ZIP folder, they would target another project, without saying so.

### With Compose

In these commands, `docker compose` takes the same `-f` options as at startup.

```bash
docker compose exec postgres bash /outils/sauvegarder.sh
mkdir sauvegardes   # the first time; preferably outside the repository, in a private folder
docker compose cp postgres:/sauvegardes/. ./sauvegardes/
docker compose cp canevif:/var/lib/canevif/visitor-link-key ./sauvegardes/
```

The first command writes the archive to a volume, reads it back in full and gives its name. `cp` takes it out to the computer: a backup left in Docker disappears with it. **This folder contains everything**, including email addresses, password hashes and the visitor link key: restrict access to it and encrypt it. The last command fails as long as no visitor link has been created. Do not replace these commands with `pg_dump … > file`: Windows PowerShell rewrites what it redirects and damages the archive.

**Before restoring, even if only to change machines**: the restore closes the sessions, visitor links and visitor sessions, integrations, API tokens, invitations and general access by link that the backup contains. Otherwise, any of them removed after the backup was made would open again. Everyone signs in again, and **the links, invitations and tokens still needed must be created again and sent again**: warn people. Accounts, boards and the people who already have access to them remain. The command announces this when it starts and at the end gives the number of accesses closed, by kind.

Restore, with the name given by the backup:

```bash
docker compose cp ./sauvegardes/canevif-YYYYMMDD-HHMMSS.dump postgres:/sauvegardes/
docker compose exec --privileged --user 0 postgres chown 26:0 /sauvegardes/canevif-YYYYMMDD-HHMMSS.dump   # the archive copied back belongs to the computer’s account or to root; it is handed to the PostgreSQL account
docker compose stop canevif
docker compose exec postgres bash /outils/restaurer.sh canevif-YYYYMMDD-HHMMSS.dump
```

**Before starting Canevif again**, review what the backup brings back. Permissions, removed accounts, passwords, linked identities and required SSO return to the date of the archive: an access removed since then is open again, a workspace where SSO has become required since then no longer requires it. Compare the two databases, the second under the name shown by the restore:

```bash
docker compose exec postgres psql canevif -c "SELECT organization_id, enforced, version FROM organization_sso_policies ORDER BY 1"
docker compose exec postgres psql canevif_avant_… -c "SELECT organization_id, enforced, version FROM organization_sso_policies ORDER BY 1"
```

**Put back the visitor link key**, on a new machine for example. Simply copied back, it would belong to `root` and Canevif could not read it:

```bash
docker compose cp ./sauvegardes/visitor-link-key canevif:/var/lib/canevif/
docker run --rm --network none --user 0:0 --volumes-from "$(docker compose ps --all --quiet canevif)" --entrypoint bash \
  "$(docker inspect --format '{{.Config.Image}}' "$(docker compose ps --all --quiet postgres)")" \
  -c 'chown 1000:0 /var/lib/canevif/visitor-link-key && chmod 600 /var/lib/canevif/visitor-link-key'
```

Remove again any access that was removed after the backup was made, redo the [SSO preparation](sso-installation.md#6-make-sso-required-for-an-organization) if it is missing, then `docker compose up -d`. Without required SSO in the installation, these two commands answer that the table does not exist.

The restore refuses a database in service. It fills a new database, then swaps the names: a damaged archive changes nothing, and the old database remains under the name `canevif_avant_…`, shown at the end. Delete it, once the restore has been checked: `docker compose exec postgres dropdb canevif_avant_…`. To go back to it, for example if Canevif refuses an archive from a later version, stop Canevif then swap the names:

```bash
avant=canevif_avant_YYYYMMDD_HHMMSS   # the name shown by the restore
docker compose stop canevif \
  && docker compose exec postgres psql -v ON_ERROR_STOP=1 --single-transaction postgres \
    -c "ALTER DATABASE canevif RENAME TO canevif_refusee" -c "ALTER DATABASE $avant RENAME TO canevif" \
  && docker compose up -d
```

### On OpenShift or Kubernetes

The commands are written for `oc`, in the right project. Without it, first define, in Bash, with the installation’s context and namespace:

```bash
oc() { kubectl --context docker-desktop --namespace canevif "$@"; }   # canevif-pods with several pods
```

To restore a nightly archive rather than a copy made by hand, [take it out of its volume](plusieurs-pods.md#monitor).

```bash
umask 077
set -o noclobber   # refuses to write to a file that already exists, whose permissions would be kept
oc exec canevif-postgres-0 -- pg_dump --format=custom --no-owner --no-privileges canevif > canevif.dump
```

This file contains everything, including email addresses and password hashes: encrypt it and restrict access to it. A restore also brings permissions and required SSO back to the date of the archive: same review as with Compose. An archive is also made every night, in the `canevif-postgres-sauvegarde` volume. In a Secret from before this account, [add `backup-password`](../../kubernetes/README.md#take-over-an-installation-made-with-the-old-renderings) before applying: otherwise PostgreSQL does not restart. **It stays in the cluster**: losing the storage would take away the database and its archives. Copying it elsewhere, encrypted, is up to operations; the frequency and retention are for the owner to decide. Check that it takes place, and request one right away:

```bash
oc get cronjob/canevif-postgres-sauvegarde -o jsonpath='{.status.lastSuccessfulTime}{"\n"}'
copie=sauvegarde-$(date -u +%Y%m%d-%H%M%S)   # a new name: “wait” would accept the copy from another time
oc create job --from=cronjob/canevif-postgres-sauvegarde "$copie" \
  && oc wait --for=condition=complete "job/$copie" --timeout=10m \
  && oc logs "job/$copie"   # “Backup checked: canevif-….dump”
```

Restoring is done in a new database, with the old one remaining alongside. The links, invitations, tokens and sessions in the backup are closed, as with Compose: warn people first.

```bash
avant=canevif_avant_$(date -u +%Y%m%d_%H%M%S)   # a new name: otherwise a second restore would be refused
[ -s canevif.dump ] \
&& oc scale deployment/canevif --replicas=0 && oc wait --for=delete pod -l app.kubernetes.io/name=canevif --timeout=2m \
&& oc exec -i canevif-postgres-0 -- psql -v ON_ERROR_STOP=1 postgres <<'NEUVE' \
&& oc exec -i canevif-postgres-0 -- pg_restore --username=canevif_proprietaire --dbname=canevif_neuve --no-owner --no-privileges \
  --exit-on-error --single-transaction < canevif.dump \
&& oc exec canevif-postgres-0 -- psql -v ON_ERROR_STOP=1 -q -o /dev/null canevif_neuve -c 'SELECT 1 FROM public.cv_schema' \
&& sed -n '/^DO \$fermer/,/^SELECT/p' kubernetes/base/postgres/restaurer.sh >| fermer.sql && [ -s fermer.sql ] \
&& oc exec -i canevif-postgres-0 -- psql -v ON_ERROR_STOP=1 --username=canevif_proprietaire --single-transaction -At -f - canevif_neuve < fermer.sql \
&& oc exec -i canevif-postgres-0 -- psql -v ON_ERROR_STOP=1 --single-transaction -v avant="$avant" -f - postgres <<'ECHANGE' \
&& rm fermer.sql && echo "Restored. The old database is $avant."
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

The two databases are swapped only once the new one is complete, with its sessions, visits, tokens and invitations closed as with Compose; their number is shown. **Without “Restored”, the previous database is still in place**: starting Canevif again serves it.

With one pod, the `schema` init container gives the service its permissions back and rebuilds the statistics:

```bash
oc scale deployment/canevif --replicas=1
```

With several pods, the `canevif-schema` Job takes care of it, and it does not run again on its own. Without it, the pods restart endlessly, for lack of permissions:

```bash
oc delete job/canevif-schema --ignore-not-found \
  && oc apply -k kubernetes/our-site -l app.kubernetes.io/name=canevif-schema \
  && oc wait --for=condition=complete --timeout=30m job/canevif-schema \
  && oc scale deployment/canevif --replicas=2
```

Once the restore has been checked, delete the old database: `oc exec canevif-postgres-0 -- dropdb "$avant"`.

The database must belong to `canevif_proprietaire`, otherwise foreign keys are checked without read permission. To go back: stop Canevif and swap the two names.

## Install an optional feature

Some features need additional tables, absent by default: their mere presence turns the features on. They are installed with Canevif stopped and the database backed up, and cannot be removed.

```bash
docker compose stop canevif
docker compose run --rm --no-deps schema node server/postgres/manage.mjs migrate --contract application-administration
docker compose up -d
```

On OpenShift, with one pod, the `schema` step runs at each start of the pod, before Canevif and with the owner account. Changing its command is enough; it can stay that way. Not tried on a real cluster.

```bash
oc patch deployment/canevif --type=json -p '[{"op":"replace","path":"/spec/template/spec/initContainers/0/command",
  "value":["node","server/postgres/manage.mjs","migrate","--contract","application-administration"]}]'
```

With several pods, this step is the `canevif-schema` Job: change `command` there in your overlay, then follow the [update](plusieurs-pods.md#update).

| `--contract` | What it turns on |
|---|---|
| `workspace-administration`, `visitor-options`, `space-openings`, `application-administration` | [Administration](administration-avancee.md); each one brings in the previous ones |
| `organization-sso` | The [required SSO](sso-installation.md#6-make-sso-required-for-an-organization) registry, to be prepared afterwards |
| `sticky-reaction-counters`, `sticky-reaction-compensation`, `visitor-history-v13`, `facilitator-lock-v3` | Only by decision of the owner |

## Required processor

PostgreSQL 16.16 comes from CentOS 10, which requires an **x86-64-v3** processor: Intel Core since 2013, AMD since 2015. Some more recent Pentium and Celeron processors do not qualify, nor does a virtual machine that hides AVX2. On a cluster, check this **before** the update, on the database’s node:

```bash
oc exec canevif-postgres-0 -- bash -c 'for f in avx2 bmi1 bmi2 f16c fma abm movbe; do grep -qw $f /proc/cpuinfo || echo "missing: $f"; done; echo verified'
```

If something is missing, keep the version in place, or put the database on another node. On Windows, `canevif.ps1` and `canevif-kubernetes.ps1` check this before stopping the version in place, and say so.

## When something goes wrong

| Message | Cause and action |
|---|---|
| “Another Canevif already uses this database” | A second service waits 32 s, then refuses. After the abrupt loss of a node, the old session gives up its place in about 25 s |
| “used this database during the interruption: this one stops” | The service has lost its place; it stops in order to start afresh |
| `database_link_lost`, response 503 | Connection lost. The service reconnects on its own. A write cut off during its confirmation is never replayed. On a board or when creating a board, the page requests it again with the same identifier, without a duplicate; elsewhere, check before trying again |
| “has lost protections of its schema” | A trigger, a function, a key, a check, a required column, an index or the tag of a contract is missing or remains disabled, after maintenance or a partial restore. If the names start with `application_`, run the [repair](administration-generale.md#operations-commands), which also closes the accesses kept by a suspended account. Otherwise, restore a complete backup |
| “permission denied” after a restore | Run `manage.mjs migrate` again, or restart the Canevif pod |
| `CPU does not support x86-64-v3`, PostgreSQL log | [Processor too old](#required-processor). Go back to the previous version |
| `postgres_unfit` | Version, encoding or collation of the database: create it again as above |

- **PostgreSQL stopped**, for its update for example: Canevif answers 503, then resumes on its own. With a single database pod, this interruption is unavoidable.
- **Change a password**: edit the Secret, restart `canevif-postgres`, then `canevif`.
- **Certificate**: the cluster renews it about one year before it ends. PostgreSQL rereads it only when it restarts: restart it at least once a year.
- **PostgreSQL image**: the digest is changed in `kubernetes/base/`, `compose.yaml` and `scripts/passage-ancien-nom.sh`; a test checks that they remain equal. The daily monitoring reports a more recent image. Before shipping it, run `scripts/agent/essais/changement-postgres.mjs`, which compares each table and rereads each index. A major version requires a backup then a restore.
- **Internal copy of the images**: since 16.16, the name is `quay.io/sclorg/postgresql-16-c10s`. An overlay that replaces `postgresql-16-c9s` under `images` no longer replaces anything: change the name there.

## Remake the passwords and the certificate

The three key volumes go **together**: removing only one of them prevents Canevif or PostgreSQL from starting. The data stays. The certificate, for its part, is remade on its own if it has expired, or if it was made on a day when the clock was ahead.

```bash
docker compose down   # without -v, with the same -f options as at startup
projet=canevif        # the project name, according to “docker compose ls”
docker volume rm "${projet}_postgres-cles" "${projet}_schema-cles" "${projet}_canevif-cles"
```

Then start Canevif again as usual. On Windows, in PowerShell, then run `canevif.ps1` again:

```powershell
docker compose --project-name canevif-app down
docker volume rm canevif-app_postgres-cles canevif-app_schema-cles canevif-app_canevif-cles
```

## Change the schema

For developers. The PostgreSQL schema is fixed in `server/postgres/schema/`, from the one that `server/store.mjs` declares.

```bash
node scripts/postgres-schema.mjs           # compares; the product test suite checks this too
node scripts/postgres-schema.mjs --write   # writes the steps not yet frozen
node scripts/postgres-schema.mjs --freeze  # freezes what is written, before publishing the version
```

- **The baseline and the nine contracts have been frozen** since 25 December 2026: their digests are in `server/postgres/schema/empreintes.json`. The product test suite refuses any change to one of these files.
- **To evolve the schema**: declare it in `server/store.mjs` as before, write the SQL that leads to it in `evolutions` of `scripts/postgres-schema.mjs`, under the name `0002-…`, add this name to `migrations` in `server/postgres/frozen.mjs`, then run `--write`. The tool refuses if the step does not lead exactly to the declared schema.
- **What only PostgreSQL knows** (`cv_…` tables and functions) is written in the step’s `service` field, like `server/postgres/pods.sql` for `0002-pods`.
- **The steps after the baseline are recorded in `cv_steps`**, not in `cv_schema`: the previous version ignores them and still serves the database. The `needs` column names the oldest step that a version must know; a step that only adds keeps `0001-socle`.
- A step adds tables, indexes, triggers and columns, or replaces a trigger. Startup refuses a database where a step is missing or whose digest differs.
- **A step that only adds alongside is applied while the service runs.** Also name it in `additive` of `server/postgres/frozen.mjs`. `beyondAdding` (`server/postgres/additive.mjs`) rereads its text, and a test refuses the rest:

| While the service runs | Only when stopped |
|---|---|
| New table, sequence, function; indexes and triggers on these tables | Trigger on an existing table, replaced function |
| Column added to an existing table, optional or with a constant default value | Required column without a default, computed default, column removed or changed |
| Rule on the added columns only, which their default value satisfies: `ADD CONSTRAINT cv_0004_nom … NOT VALID`, in the step’s `after` field. A key to another table carries `ON DELETE CASCADE` or `SET NULL`, on an optional column without a default | Rule on an existing column |
| Ordinary index of columns on an existing table | Unique index, or index on an expression, on an existing table |

- **Add, then remove two versions later.** Version N adds the column and writes it, while keeping the old one up to date. Version N+1 no longer reads the old one. Version N+2 removes it, with the service stopped. Between two neighboring versions, each one thus serves the other’s database.
- **What the tool does not see.** The old version copies, restores or recreates a row without the new column: it then takes its default value again. The new version must accept this. Choose a column name that no table uses: the test checks this, but not for query aliases. An ordinary index also refuses a value of more than 2,700 bytes: do not index free text.
- **Indexes and rules are completed after the step**: the index is built by `CREATE INDEX CONCURRENTLY`, then the rule is validated, without holding back a write. Each one waits for the transactions already open, a backup for example. If this fails, `migrate` exits with an error, the old version continues, the new one refuses to start; running `migrate` again completes the work.
- **First added column: no going back to the old versions.** Those from before this rule read `*`, and one more column would shift what they read, including a role. `migrate` therefore refuses the addition while they are serving, then sets the `colonnes-nommees` marker that prevents them from starting.
- While the service runs, `migrate` applies all the requested additive steps or none, without stopping a pod. It waits for a lock for only half a second, then tries again, for one minute at most. If another step is missing, it refuses with code 1 and nothing changes. Run again once the step has been applied, it notes this and ends with code 0.
- `tests/postgres/run.sh <test>` runs a test on a throwaway PostgreSQL, with version 16 installed on the computer.
