# Move to resources named “canevif”

**Applies to anyone coming from `4b48470` or earlier.** Up to that version, the pods, volumes and services are called `monapp`. Since `17b1daa`, they are called `canevif`. Kubernetes and Docker cannot rename a volume: `scripts/passage-ancien-nom.sh` copies it, verifies the copy, then starts the new version.

| Kept | Changed |
|---|---|
| Accounts, passwords, boards, versions, visitor links, connector tokens, backups, keys | Everyone signs in again once |
| The old volumes, never modified; erased only [if you ask for it](#erase-what-remains-of-the-old-name) | The `MONAPP_*` settings become `CANEVIF_*`; a forgotten old name prevents startup and the message gives the new one |

A single interruption, for the time of the copy. Later updates do not need it. `52b40a9` and earlier: nothing is carried over, the data was not in PostgreSQL.

## Docker

With the new version’s files and the `.env` using the new names, in the same project folder:

```bash
scripts/passage-ancien-nom.sh docker verifier
scripts/passage-ancien-nom.sh docker passer
```

Add the usual `docker compose` options at the end (`-p`, `-f`, `--env-file`). `SANS_CONSTRUCTION=1` if the image is already loaded. The database is not copied: only two small volumes change names.

`docker compose up` run without the migration is refused and says so. The database then stops: run `passer`, which restarts it.

## Windows

Nothing special: `canevif.ps1` and `canevif-kubernetes.ps1` do the migration during the update, then the rollback with their usual command. Everyone signs in again, and a closed sign-up stays closed.

To roll back, use **the new version’s script**: the old one does not know the new names. With Kubernetes, each change of direction puts the replaced database away in a `.avant-…` folder of the volume: allow for the space, and erase it yourself later. Those in the old volumes go with them.

With Kubernetes, if the new version does not start, the previous one is put back, with whatever may have been written in the meantime. If the new database no longer answers, the script displays **WARNING** and the name of the volume to look at, then asks for approval: rolling back without this data would also bring back access removed since. Do not erase this volume. If the old version does not start either, today’s data remains the reference: nothing is copied over it. A database that was only cut off abruptly is restarted and repairs itself, without a question.

## Kubernetes and OpenShift

You need `bash`, `jq`, `kubectl` or `oc`, permission to create volumes, Jobs and network rules in the project, and room for a second set of volumes.

1. Change your overlay to the new names. The script refuses if any `monapp` is left in it: kustomize would ignore the line without saying anything.
2. Check. Nothing changes, and the likely duration is displayed:

   ```bash
   KUBECTL=oc scripts/passage-ancien-nom.sh verifier chemin/de/la/surcouche
   ```

3. Warn the users, then run the same command with `passer`.

`CONTEXTE=` chooses the cluster, `ESPACE=` the project if it is not in the overlay. The script displays the cluster and keeps it until the end.

The new volumes, the new image and a backup that has been read back are ready **before** the interruption. If a copy fails or the new version does not answer (`ATTENTE=300` seconds), the old one resumes on its own. If the new version has served, even for a moment, what was written in it is brought back into the old one before it resumes. If its database no longer answers, nothing can be: the script stops and says what to run. If the computer shuts down in the middle of a migration or a rollback, run `revenir`: it starts again from the step reached.

| The script stops on | Do |
|---|---|
| A network rule or a service of your project | Add the new name to it next to the old one, then run again with `REGLES_VUES=1` |
| Settings that differ between the overlay and the installation in place | Check the overlay; if this is intended, run again with `REGLAGES_VUS=1` |
| A `monapp-postgres-tls` certificate supplied by your organization | Ask for `canevif-postgres-tls`, issued for the name `canevif-postgres.<projet>.svc` |
| A `canevif-…` volume that already exists | Look at it; if it comes from an undone attempt, erase it yourself |
| An address (Ingress or Route) that also serves another application | Give Canevif its own address |
| `monapp` in the overlay, when only the address of your site or your database is left | Run again with `NOMS_VUS=1` |
| The image that does the copying | Give one that your cluster can load and that contains `bash`: `IMAGE_COPIE=…`. Especially with a database supplied by the organization |
| The quota | Ask for room for both sets of volumes, for the duration of the migration |

## Roll back

```bash
scripts/passage-ancien-nom.sh docker revenir
ESPACE=mon-projet KUBECTL=oc scripts/passage-ancien-nom.sh revenir
```

The script first compares the settings. If one of them has changed since the migration, for example a closed sign-up, it gives its name and asks for a written approval.

With Docker, it is the same database: nothing is lost, but the address of a visitor link created since may no longer be displayed again. With Kubernetes, today’s data is returned to the old database; the data from the migration stays next to it, under `canevif_avant_<date>`.

`revenir --donnees-du-passage` takes the data back as it was on the day of the migration. **This reopens what has been closed since**: removed members, revoked links and tokens, old passwords, suspensions. The script counts these differences and asks for a written approval.

Text not yet sent, kept by the browser, is not found by the old version: let everyone sign in to the new one again before rolling back.

Roll back to `4b48470`, not to `aa058e7`: the latter would show as raw text the tables and charts modified since.

## Erase what remains of the old name

**Do not start the old version again by hand**, or with a tool that reapplies an old overlay: it does not know that the new one is already serving. Update that tool before the migration.

### What goes on its own, on Windows

**From 1.0.0 on.** As soon as an update or a rollback has succeeded, the script removes what is no longer of any use, and says so. From `17b1daa`, this happens when moving to 1.0.0.

| Installation | Goes on its own | Stays |
|---|---|---|
| Kubernetes | The old settings (ConfigMaps `monapp-postgres-…`, `monapp-postgres-sauvegarde-…`, and the `canevif-…` ones of past versions), the `monapp-postgres-tls` certificate | The volumes `monapp-data`, `monapp-postgres` and `monapp-postgres-sauvegarde`. On several pods, the last two |
| Docker | The old stopped container, `canevif-app-monapp-1` | The volumes `canevif-app_monapp-data` and `canevif-app_monapp-cles` |

`-Rollback` still works: it recreates what has gone.

### Erase the volumes too

With Kubernetes, the old volumes contain all the accounts, all the boards and the backups from the day of the migration. With Docker, they keep a password and a key; your boards are not in them.

**After this, rolling back to `4b48470` is no longer possible.** Wait until you are sure of the new version.

| Installation | Command |
|---|---|
| Windows, Kubernetes | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -EraseOldName`, with `-MultiplePods` if you had used it |
| Windows, Docker | `powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -EraseOldName` |
| OpenShift, Kubernetes | `ESPACE=mon-projet KUBECTL=oc scripts/passage-ancien-nom.sh effacer` |
| Docker on Linux | `scripts/passage-ancien-nom.sh docker effacer` |

1. The script checks that Canevif is indeed serving, from its own volumes, and that nothing is missing.
2. It makes a backup of today’s data and reads it back.
3. It writes the list of what will go, and how many accounts and boards are in use. **Read these numbers**: if they surprise you, do not continue.
4. It waits for the word `ERASE`, in capitals. Any other answer erases nothing.

Canevif keeps serving in the meantime. At the slightest doubt, the script refuses and says why: a rollback that was cut off, an empty or incomplete database, a program still using an old volume. Do not erase by hand to get around it.

**If the old version has served on its own side after the migration**, what was written there exists only there: with Kubernetes, the script compares the dates and refuses.

- On Windows: run `-Rollback`, look, run `-Rollback` again to come back. The old database is then set aside in its volume, and will go with it. If another version has been installed since, `-Rollback` no longer leads to the old one: the script says so, and these volumes stay. They do not get in Canevif’s way.
- Elsewhere: once sure there is nothing to keep, run again with `ANCIENNE_VUE=1`.
- If the script cannot compare, it displays the date the old database was last stopped. If that is after the date of your update, do not continue.

On OpenShift and Docker on Linux, nothing goes before this command: as long as a rollback is possible, the stopped old installation is used to do it.

## Measured durations

Throwaway single-node cluster, database of 73 to 90 MB. A large database takes longer: `verifier` gives a range.

| Installation | Migration | Rollback |
|---|---|---|
| Kubernetes, one pod | 24 to 25 s | 10 to 14 s |
| Kubernetes, several pods | 31 to 43 s | 18 to 23 s |
| Kubernetes, database supplied by the organization | 22 s | 14 s |
| OpenShift overlay, simulated cluster | 26 to 29 s | 11 to 12 s |
| Docker | 6 to 8 s | 2 s |

With a database supplied by the organization, only `canevif-data` is copied. No real OpenShift cluster was used for these trials.
