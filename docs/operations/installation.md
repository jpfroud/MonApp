# Install and update Canevif

[Français](installation.fr.md)

Since 1.0.12, the scripts write in English. Their former French answers and options (`OUI`, `-MettreAJour`, `-Retour`…) still work.

Version @NUMERO@, commit `@COMMIT@`.

- [With one command, on Windows](#with-one-command-on-windows): install, or update
- [Does your data carry over?](#does-your-data-carry-over)
- Step by step: [Linux with Docker](#linux-with-docker), [Windows with Docker](#windows-with-docker), [Windows with Kubernetes](#windows-with-kubernetes), [OpenShift](#openshift)
- [Roll back to the previous version](#roll-back-to-the-previous-version)
- [Known defects](#known-defects) and [limits](#limits)

**Before real use**, a person must review the security and accept the [remaining risks](../../docs/security/threat-model.md): this has not been done yet.

## With one command, on Windows

You need Docker Desktop, running. Open PowerShell, paste this line, then press Enter:

```text
irm https://github.com/jpfroud/canevif/releases/latest/download/installer.ps1 | iex
```

- **Canevif is not on this PC**: it asks how to install it, with Docker or with Kubernetes, on one or several pods.
- **It is already there**: it recognizes the installation and updates it, with the same settings and the same data. If there are several, it asks which one.

It downloads the latest version into the `Canevif` folder of your Windows account, compares the ZIP’s checksum with the published one, and stops if they differ. **It worked** when “is ready” appears, followed by the address. If a step fails, the previous version serves again, and the script says why. If it cannot bring everything back, it says so and waits for your approval: [what to answer](#if-the-kubernetes-script-asks-a-question).

**“Windows still refuses access to a file”**: nothing to do. Another program, most often the antivirus, is examining what has just been written. The script waits 20 seconds at most; for the version’s files, it then finishes another way. If it stops anyway: wait a few minutes, then run the same command again. Leave the antivirus on. **If `-MettreAJour` stops this way from 1.0.9 or earlier** (“Access to the path… is denied”, or « L’accès au chemin… est refusé »), use the line to paste: it carries the fix.

**The next times**, the same line, or, from the `Canevif\canevif-@NUMERO@` folder:

| Installed with | Download the latest version and install it |
|---|---|
| Docker | `powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Update` |
| Kubernetes, on one or several pods | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Update` |

`-Update` takes only numbered, published and checked versions, never an older one. If already up to date, it says so and changes nothing. **The one from a version before 1.0.0 does not see 1.0.0**: use the line to paste. That line always downloads the whole package; `-Update`, only if there is something new.

**The processor** must be recent: Intel Core since 2013, AMD since 2015 ([x86-64-v3](postgresql.md#required-processor)). The script checks it before stopping the version in place.

## Does your data carry over?

| You have | What happens |
|---|---|
| From 1.0.4 to 1.0.10 | **Everything is kept**, and PostgreSQL does not change. Nobody signs in again. Same stops as below |
| 1.0.0, 1.0.1, 1.0.2 or 1.0.3 | **Everything is kept**, and PostgreSQL does not change. Short stop: 15 to 25 seconds with Docker, 7 to 30 on one pod. On several pods, the service continues. **Over HTTPS, everyone signs in again once**, twice at most on several pods |
| `17b1daa`, from 26 December 2026 | **Everything is kept.** Short stop, the time to change PostgreSQL: about 15 seconds with Docker, 25 on one pod, 7 to 8 on several pods |
| `4b48470` or `aa058e7`, from 25 December 2026 | **Everything is kept.** The volumes also change names: one to two minutes of downtime, more if your database is large, and everyone signs in again once. [The details](passage-ancien-nom.md) |
| `52b40a9` or an older version | Canevif **starts from an empty database**. Your old data stays whole in the old installation, which you can reopen at any time. To take a board with you: export it before, import it afterwards |

## Update by hand

To choose the installation to update yourself. The line to paste has already put this version on this PC: open PowerShell, then go to its folder.

```text
Set-Location $HOME\Canevif\canevif-@NUMERO@
```

Then run **the same option as at installation**. A different option creates one more installation, empty, next to yours.

| Your address | Update |
|---|---|
| Kubernetes on several pods, `https://localhost:8445` | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -MultiplePods` |
| Kubernetes on a single pod, often `https://localhost:8444` | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1` |
| Docker, `https://localhost:8443` | `powershell -ExecutionPolicy Bypass -File .\canevif.ps1` |

- **Do not give `-Port` again**: the script reuses your installation’s port.
- **A page left open** asks to be reloaded, then to sign in again. A member gets back the text they had not sent.
- **Roll back**: the same command with `-Rollback`, **from this folder**. The script of an older version does not know this one.
- **Keep this folder.** The previous version’s folder can go once the update has succeeded, **unless it contains `cle-ia.txt`**: Canevif still reads the AI key there, and does not restart without it.
- **Space**: from `4b48470` or `aa058e7`, the old volumes stay next to the new ones. Do not erase anything as long as a rollback is being considered. [Erase them later](passage-ancien-nom.md#erase-what-remains-of-the-old-name), with a command made for that.

## Before installing

| | Docker on a PC | Kubernetes on a PC | OpenShift |
|---|---|---|---|
| For | Trying Canevif. **Start here** | Trying the Kubernetes installation | A shared service |
| Command | `canevif.ps1` | `canevif-kubernetes.ps1` | `oc apply -k` |
| Address | `https://localhost:8443` | `https://localhost:8444` recommended; `8445` with `-MultiplePods` | Yours |
| Data | `canevif-app_…` volumes | `canevif` namespace of the cluster, or `canevif-pods` with `-MultiplePods` | The project’s volumes |
| Rollback to the previous version | `canevif.ps1 -Rollback` | `canevif-kubernetes.ps1 -Rollback`, with `-MultiplePods` if you had used it | [Put the previous image back](#roll-back-to-the-previous-version) |

**Rules for the agent doing the installation:**

1. Do not delete any volume, namespace or project, even if it looks empty or old. Do not run `-EraseOldName` without the person’s approval: typing the requested word is up to them.
2. **First ask how the version in place was installed**, and reuse the same command with the same options. `kubectl get namespaces` shows `canevif` or `canevif-pods`; `docker volume ls`, the `canevif-app_…` volumes.
3. If the script asks to type `YES`, it starts from an empty database. Before typing it, tell the person that the earlier accounts and boards will not be in the new version, and wait for their approval.
4. Do not put a password or a key in a command, a message or a project file. The scripts generate their own at random.
5. If a command fails, read its message and stop. The script has already put the previous installation back, or said how to resume it.
6. The installation has succeeded when the script shows “is ready”, followed by the address, or when `/api/ready` answers on OpenShift.

## Linux, with Docker

You need Docker Compose 2.24.4 or later, on x86-64. Canevif opens at <http://127.0.0.1:4173>, from this machine only.

| To | Command |
|---|---|
| Install | `git clone https://github.com/jpfroud/canevif.git canevif && cd canevif && docker compose up --build --detach` |
| Update, in this folder, with Canevif running | `git fetch --tags origin && git checkout "$(git tag --sort=-version:refname \| grep -Em1 '^v[0-9.]+$')" && bash scripts/mettre-a-jour.sh` |
| Roll back, for example to 1.0.10 | `bash scripts/mettre-a-jour.sh v1.0.10` |
| Stop, without losing data | `docker compose stop`, then `docker compose start` to start again; **never `down -v`** |

**The update keeps your settings**: organization sign-in, HTTPS, AI, closed sign-up. The script reads them from the running Canevif, backs up the database, builds the new version, then replaces the old one. If it cannot find a setting, it stops without changing anything. **Do not use `docker compose up` alone** if Canevif was started with `-f` options or variables: it would not pick them up.

From `4b48470` or `aa058e7`, first run [the migration script](passage-ancien-nom.md#docker). Each time, a backup stays in the `sauvegardes` volume: setting `CANEVIF_SAUVEGARDES_JOURS=30` erases those older than thirty days, except the last three.

**Opening to other computers** requires HTTPS. Canevif makes its own certificate; the browser warns that it does not know it. Write the machine’s name in lowercase, or its IP address:

```bash
CANEVIF_HOTE=nom-du-pc CANEVIF_ECOUTE=0.0.0.0 docker compose -f compose.yaml -f compose.https.yaml up --build --detach --wait
```

`CANEVIF_PORT` changes the port, 8443 otherwise. Anyone can then create an account. The other settings: [operations](runbook.md).

## Windows, with Docker

You need an up-to-date Docker Desktop, running, with Linux containers, and a PowerShell window. **You need the Internet the first time**: Docker downloads PostgreSQL, about 600 MB. Allow 2 GB of free memory. Canevif opens at <https://localhost:8443>, from this PC only.

**Install or update: the [line to paste](#with-one-command-on-windows) is enough.** The commands on this page are then run from the folder where it put Canevif:

```powershell
Set-Location $HOME\Canevif\canevif-@NUMERO@
powershell -ExecutionPolicy Bypass -File .\canevif.ps1
```

**From `17b1daa`, `4b48470` or `aa058e7`, your data is kept** and no `YES` is expected; if nobody administers Canevif yet, the script may ask who will. From `52b40a9` or an older version, the script reminds you that the database starts empty and waits for you to type `YES`; any other answer changes nothing. **If a step fails, it puts the previous installation back.** After the PC has shut off unexpectedly, run the same command again.

- **The browser warns that the certificate is unknown**: it was made on this PC. Choose **Advanced**, then continue.
- **Who administers?** The script asks at the end. Open Canevif, create your account, then type that account’s email address in the script. This person sees the name and address of all accounts, but no board. To do it later: the same command, followed by `-Admin`.
- **Your settings carry over from one version to the next**: address, opening to the network, sign-up, AI.
- **At the first start, Canevif opens only on this PC**, even if the old version was open to the network. The script says how to open it, once the person who administers has been named.
- **Every update keeps your PostgreSQL data.** A copy is written each time to `%LOCALAPPDATA%\Canevif\copies`; the script gives the path. It contains everything, including accounts and the visitor link key: delete old copies.
- **After a rollback**, a setting changed from this folder also puts this version back: the script says so and waits for `YES`.
- **Keep this folder**: it is used to change a setting, close the network again, back up and roll back.

**Never delete the Docker volumes** `canevif-donnees`, your earlier data, and `canevif-app_…`, today’s data. For those with the old name, [the dedicated command](passage-ancien-nom.md#erase-what-remains-of-the-old-name) checks before erasing.

**Roll back to the previous version.** The same command then brings you back to this one. First read [what the rollback changes](#roll-back-to-the-previous-version).

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Rollback
```

**Copy your data on this PC**, without stopping Canevif:

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Backup
```

**Put one of these copies back.** Give its folder, which the script displayed. It shows what will change and waits for `YES`; today’s database is copied first.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Restore "$env:LOCALAPPDATA\Canevif\copies\canevif-sauvegarde-YYYYMMDD-HHMMSS"
```

### Invite from another PC on the same network

By default, only this PC opens Canevif. This command opens it to the network, under the PC’s name:

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Network $env:COMPUTERNAME
```

A name with “_” or an accent is refused: give the PC’s IPv4 address. The address becomes `https://nom-du-pc:8443`, on this PC too; links already given out must be sent again. If Windows asks for a permission for Docker, accept only **private networks**. If the other PC cannot find this name, run the command again with the PC’s address, for example `-Network 192.168.1.20`; `ipconfig` gives it.

First name the person who administers: once Canevif is open, someone else could create an account with their address, which Canevif does not verify.

**What this exposes:**

- **The whole network reaches the sign-in page, and anyone can create an account there.** Once the accounts you need are created, close sign-up with the command below; `-Registration open` reopens it. Visitors still enter through their link.
- **Everyone will see the certificate warning.** Traffic is encrypted, but nothing proves to the other PC that it is talking to the right one. Do not do this on a public network.
- **Someone on the network can slow Canevif down**, even without an account. Close it again after the workshop.
- **Canevif stays open on every network this PC connects to**, VPN included, even after a restart or an update. Close it before taking a laptop away.
- Do not open any port of the internet box or router to this PC: this installation is not made for the Internet.

The database itself is never open to the network.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Registration closed
```

Close Canevif to other PCs again:

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Network localhost
```

### With an OpenAI-compatible AI

The model can run on this PC, for example with Ollama, or elsewhere on the network. Its key goes in a file, never in the command. If your server does not ask for one, write any word.

**1. Write the key.** It is displayed as you type.

```powershell
Read-Host 'AI server key' | Set-Content -NoNewline -Encoding ascii cle-ia.txt
```

**2. Give the address and the model.** Replace `your-model` with the name the server knows. For an AI **on this PC**, Docker calls it `host.docker.internal`; 11434 is Ollama’s port:

```powershell
$adresse = 'http://host.docker.internal:11434/v1'
$modele = 'your-model'
```

For an AI **elsewhere**, put its address, for example `https://llm.exemple.fr/v1`. Without HTTPS, only an address on the internal network is accepted. The address almost always ends with `/v1`.

**3. Restart Canevif with the AI.** The data stays in place.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -AiAddress $adresse -AiModel $modele -AiKey cle-ia.txt
```

**4. Check.** The answer ends with “The AI is ready.” or says what is missing. No board content is sent.

```powershell
docker exec canevif-app-canevif-1 node server/ai/check.mjs
```

If the connection is refused although the model runs on this PC, it may be listening only to itself: with Ollama, set the Windows variable `OLLAMA_HOST` to `0.0.0.0`, then restart Ollama. **Leave `cle-ia.txt` where it is**: Canevif reads it again for each request, and does not restart without it. To remove the AI, add `-NoAi` to the installation command. [All the settings](ia-installation.md).

## Windows, with Kubernetes

To try the Kubernetes installation on this PC. To try Canevif itself, the previous way is simpler.

**Another database, empty at the first installation.** Already installed? [Updating](#with-one-command-on-windows) keeps everything. Nothing in the Docker installation is read or modified; no account or board passes from one to the other.

In Docker Desktop: **Settings**, **Kubernetes**, **Enable Kubernetes**, and at least 4 GB of memory. Then, from the `Canevif\canevif-@NUMERO@` folder:

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1
```

Canevif opens at <https://localhost:8443>. **If the Docker installation is already running, this port is taken**: the script stops without changing anything. In that case add `-Port 8444` to this command only; the script remembers it afterwards:

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Port 8444
```

Create your account, then give yourself the general administration:

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Admin moi@exemple.fr
```

- `-Rollback` goes back to the previous version, with today’s data.
- `-Uninstall` removes Canevif and keeps its data; running again without an option picks it up.
- **“Reset Kubernetes Cluster”, in Docker Desktop, can erase this data.** No command of the script does so.
- The script warns if other PCs on the network can open Canevif. In that case, close the port in the Windows firewall.

### See Canevif continue when a pod goes down

This is a third installation, separate from the other two, empty the first time. Once installed, it is updated by the same command, with its data. Canevif does not answer for a few seconds if PostgreSQL changes; otherwise, it does not stop. Allow 6 GB of memory for Docker Desktop.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -MultiplePods
```

Canevif opens at <https://localhost:8445>. Create an account and a board, open it in two windows, then:

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -MultiplePods -Demo
```

The demonstration abruptly stops the pod that holds your board, then replaces all the pods, as an update does. Keep writing in the meantime: the page reconnects on its own, most often in less than ten seconds. At the end, everything that was written is there, only once. [Step by step](../../kubernetes/README.md#several-pods-on-docker-desktop).

[The rest, and what is not covered](../../kubernetes/README.md#docker-desktop-on-windows).

## OpenShift

- **From `17b1daa`**: keep the same project and the same address, and follow the three steps below.
- **From `4b48470` or `aa058e7`**: keep the same project and the same address. Do not run step 3: [the migration script](passage-ancien-nom.md#kubernetes-and-openshift) takes over the data and installs this version.
- **First installation, or from `52b40a9`**: use a new project and a different address. The previous installation is then not touched, and rolling back means reopening it.

You need a Bash terminal with `sha256sum`, `unzip`, `jq`, `skopeo` and `oc`. Keep the same terminal from start to finish, and copy the blocks one by one. **Move on to the next only if the last line shows `Verified`.**

### 1. Check and push the image

Download the version’s five files into the same empty folder, then go to it.

```bash
verifier() { if [ "$1" = "$2" ]; then echo 'Verified'; else echo "STOP: $3"; fi; }
oc whoami --show-server
verifier "$(oc project -q)" "${PROJET:?OpenShift project name}" 'another project is open'
```

```bash
sha256sum --strict -c SHA256SUMS.txt && unzip -q canevif-@NUMERO@.zip -d canevif-@NUMERO@ && cd canevif-@NUMERO@ \
  && sha256sum --strict --quiet -c SHA256SUMS && echo 'Verified' || echo 'STOP: a file is missing or has changed'
```

```bash
SOURCE="docker-archive:$PWD/canevif-linux-amd64.tar:canevif:@NUMERO@"
CONFIG='@CONFIG@'
PLATEFORME=(--override-os linux --override-arch amd64)
verifier "$(skopeo "${PLATEFORME[@]}" inspect --raw "$SOURCE" | jq -er .config.digest)" "$CONFIG" 'the image in the package is not the expected one'
```

```bash
: "${IMAGE_REPOSITORY:?Repository path as seen by the pods}"
DEST="docker://${REGISTRY_REPOSITORY:-$IMAGE_REPOSITORY}"
skopeo "${PLATEFORME[@]}" copy --digestfile digest-registre.txt "$SOURCE" "$DEST:@NUMERO@"
DIGEST="$(cat digest-registre.txt)"
verifier "$(skopeo "${PLATEFORME[@]}" inspect --raw "$DEST@$DIGEST" | jq -er .config.digest)" "$CONFIG" 'the image in the registry is not the one in the package'
```

`REGISTRY_REPOSITORY` is for when your computer reaches the registry through a different address than the pods. The cluster must also be able to download the PostgreSQL image, from `quay.io` or an internal copy; otherwise the database team can [provide its own](postgresql.md#openshift).

### 2. Fill in your file

Copy the example, then write the image, the address and the project in it. No secret goes there. **For an update**, also carry over your other choices from the earlier file: storage, organization sign-in, AI, several pods.

```bash
cp -r kubernetes/exemple kubernetes/our-site
sed -i -e "s#registre.example.test/canevif/canevif#$IMAGE_REPOSITORY#" -e "s#sha256:0\{64\}#$DIGEST#" \
  -e "s#canevif.example.test#${ROUTE_HOST:?}#" -e "s#^namespace: canevif#namespace: $PROJET#" kubernetes/our-site/kustomization.yaml
verifier "$(oc kustomize kubernetes/our-site | grep -o -F -e "$IMAGE_REPOSITORY@$DIGEST" -e "host: $ROUTE_HOST" | sort -u | wc -l)" 2 'the image or the address is not in the file'
```

Then open the file to choose the storage class, if the cluster’s does not suit, SSO ([guide](sso-installation.md)) or an AI ([guide](ia-installation.md)). Visitor links are open, for viewing and for editing; setting both settings to `0` refuses them everywhere.

The database passwords are generated at random in the cluster, at the first installation. Nobody sees them.

### 3. Install

**On several pods, an update does not follow this block**: the schema goes before the pods. Follow [Update on several pods](plusieurs-pods.md#update).

**For an update, back up first**, and continue only if “Backup verified” appears:

```bash
copie=sauvegarde-$(date -u +%Y%m%d-%H%M%S)
oc create job --from=cronjob/canevif-postgres-sauvegarde "$copie" \
  && oc wait --for=condition=complete --timeout=30m "job/$copie" && oc logs "job/$copie"
```

```bash
oc apply -k kubernetes/our-site --dry-run=server
oc apply -k kubernetes/our-site
oc -n "$PROJET" rollout status deployment/canevif --timeout=10m
curl --fail --silent --show-error "https://$ROUTE_HOST/api/ready"
```

`52b40a9`, installed by following its guide, keeps its data in SQLite: it cannot be taken over. If PostgreSQL had been added to it, it is updated in place: [the procedure](../../kubernetes/README.md#take-over-an-installation-made-with-the-old-renderings).

**A single Canevif serves the database**, unless you choose [several pods](plusieurs-pods.md). An update of Canevif or PostgreSQL therefore interrupts the service, for up to half a minute: it answers “503”, then resumes on its own.

Back up, restore, change a password, install the general administration: [Canevif on PostgreSQL](postgresql.md). An archive is made every night **in the cluster**; copying it elsewhere is up to you.

## Roll back to the previous version

**To `17b1daa`, today’s data is kept**, after the same interruption as on the way in. **To `4b48470` or `aa058e7`** too, and everyone signs in again. Prefer `4b48470`: `aa058e7` shows as raw text the tables, charts and documents modified since.

- **On Windows**: your installation’s command, followed by `-Rollback`, **from this folder**: the script of an older version does not know this one. The script first copies the database. Running it again brings you back to this version.
- **On Windows with Docker**, if a setting has changed since the update, the script stops, names it and asks you to add `-Reopen`.
- **On OpenShift**: to `17b1daa`, apply its folder again; to an earlier version, [roll back with the migration script](passage-ancien-nom.md#roll-back).

**To `52b40a9` or an older version, no data passes**, in either direction. The old version reopens your data as you had left it; what you did here stays in PostgreSQL and waits for your return.

- **On Windows with Docker**: `canevif.ps1 -Rollback` if you come directly from that version; otherwise, add `-BeforePostgreSQL`. The script asks you to type `YES`. `-Reopen` applies here too.
- **On OpenShift**: reopen the old address. The old project has not been touched.
- A visitor link or an invitation then works only in the version where it was created. Tell everyone which one to use.

### If the Kubernetes script asks a question

Rare: the database itself has to have gone down, or PowerShell has to have been closed at the wrong moment. **Nothing is ever erased, and not answering loses nothing.**

- **“Type YES to go back this way”**: the new version’s database no longer answers. With `YES`, the old version reopens the data from before the update: what was written since is missing from it, and an access removed since (member, link, token, password) works there again. Without `YES`, Canevif stays stopped. Running again with `-Rollback` asks the question again, or takes everything over if the database answers again.
- **“Type OLD or NEW”**: such a rollback was cut off while the old version was starting. Two sets of data exist, and the script says what each contains. When in doubt, do not answer, and open Canevif to look.

## The AI, if it is connected

Canevif talks to an OpenAI-compatible server that you choose. Without this setting, the interface shows no trace of it. [Connect it](ia-installation.md), or [on a PC](#with-an-openai-compatible-ai).

| Where | What | What is sent |
|---|---|---|
| Selected objects, **AI** button in their toolbar | Summarize, group by theme or by tone, suggest a title, correct spelling, rewrite, shorten, translate | The text of these objects |
| A selected mind map node, **AI › Extend the branch** | Sub-ideas | This node, those leading to it and its child nodes |
| **AI assistant**, at the top of the left toolbar; on a phone, in **More tools** | Sticky notes, mind map, diagram, flowchart or table | Your request only |
| **AI assistant › Report** or **Question** | A report to review, or an answer with references to the objects | The text of the whole board that you can see, and the totals of the last three ended voting sessions |

- **Never sent**: private mode content, a step that is hidden from you, a linked card from another board, the author of an object, a comment, an image. A name written in a text is sent with it.
- **The AI is sometimes wrong.** Review before adding. Everything can be removed with `Ctrl+Z`.
- **During private mode**, it is refused.
- **In a workspace**, its owner can turn it off, or forbid it for some classifications, in **Workspace administration › Data and classification**.
- **Outside a workspace**, it is allowed as soon as it is connected. To refuse it, the operator sets `CANEVIF_AI_PERSONAL_BOARDS` to `0` and names the allowed workspaces in `CANEVIF_AI_SPACES`: [AI settings](ia-installation.md#limits).

## Open a visitor link when sign-in is required

A personal board needs nothing more than **Share**. If a workspace requires organization sign-in, the operator, then the workspace owner, then the board owner each have one thing to do, in that order: [the three actions](administration-avancee.md#open-visitors-under-required-sign-in). Whoever holds the link then enters without going through organization sign-in, on that board only.

## General administration

There are two administrations:

- **that of a workspace**, for its owner: open the workspace from the home page, then **Workspace administration**;
- **the general administration**, for the whole installation: workspaces, accounts, visitor link rule, audit log. It is at the bottom of the left column of the home page, for the named people only. **They see the name and address of all accounts**, but no board.

On Windows, both scripts install it and ask who holds it. On OpenShift, it is absent until the operator has [installed](postgresql.md#install-an-optional-feature) it, then [given it to someone](administration-generale.md#activate). Once installed, it cannot be removed.

To try: limit visitor links to viewing, suspend a test account, reactivate it, read the audit log.

## Known defects

There is no need to report them.

**During installation and update**

- **Page left open during a name change**, from `4b48470` or `aa058e7`: it asks to be reloaded, then to sign in again. Do not close it before that: text not yet sent is found again after signing in, in the same browser.
- **After a rollback to these versions**, text not yet sent is not found by the previous version. Send it before rolling back.
- **Kubernetes, installation left stopped**: `-Update` answers that Canevif is not installed. First run the command again with `-Rollback`, or without an option. Do not install a third version at that point: `-Rollback` could no longer go back to the first.
- **Security, minor**: if the database starts answering again just after a failed backup, the rollback may happen without a fresh backup. Nothing is erased.
- **Erasing the old volumes, Windows**: if a rollback to `4b48470` was cut off before moving to 1.0.0, `-EraseOldName` refuses, so as not to lose anything. Leave these volumes: they do not get in Canevif’s way.
- **Classified board**: its owner can change its classification, then move it to another of their workspaces. *In the meantime*: to keep a board in the workspace, set its retention.

**Content is lost**

- **Visitor who moves or draws during a disconnection**: the action is dropped, their text is kept. *In the meantime*: redo the action once “Live” is back.
- **Text background**: absent from board versions saved before 1.0.5. *In the meantime*: put the background back.
- **“Replace image” on a cropped image**: undoing gives back the old image as it was cropped, without the part cut off. *In the meantime*: as long as the part cut off may be useful, add the new image next to the old one rather than replacing it.
- **Object deleted by someone while you are writing in it**: your text is given back to you, but words dictated, or typed on a phone keyboard just after the deletion, may be missing. *In the meantime*: reread the returned text before copying it back.
- **Same account in two tabs**: undoing the creation of an object in one removes it, along with what the other tab added to it. Redoing brings it back.
- **Page reloaded while typing**: a member finds their text again for two hours, in the same browser. This is not the case for a visitor, a board protected by the organization, or a comment not yet sent. *In the meantime*: click outside the object before reloading.

- **Very slow network, new table**: if its creation takes more than eight seconds to arrive, the first cell may reopen with a message. The text is kept.

**A command is surprising**

- **110 visitors all writing at the same time**: the server may pause for up to 0.4 seconds. Nothing is lost.
- **Update on a single pod**: Canevif answers “503” for up to half a minute, then the pages resume on their own. On several pods, the service continues.
- **Kubernetes on a single pod, first update from 1.0.5 or earlier**: a request sent at that moment may stay unanswered for one to two minutes, because it is the old version that is stopping. *In the meantime*: reload the page.
- **Facilitator who does not come back**: the presentation stays displayed, with nobody in control, for 30 seconds at most. The same if their permission is removed while they are disconnected.
- **Session closed from another device at the moment it is being renewed**: the board stays displayed for 7 to 10 seconds. It no longer receives anything and no longer accepts writing.
- **Page frozen when saving a table, with Safari’s engine**: seen only once, in an automatic test, for about twenty seconds. Never reproduced in 120 tests, cause unknown. *In the meantime*: reload the page if it no longer responds; what was not yet saved has to be redone.
- **Browser storage blocked as soon as a board is opened**: the board stays view-only, and a message says so after six seconds. *In the meantime*: close the other Canevif tabs, or restart the browser, then reopen the board.
- **Network reported as present but no longer passing anything**: the page finds out 20 seconds after an unanswered change. If you are not writing anything, it finds out later.
- **Several objects moved together**: for others, some may briefly go back to their old place, then settle in the right one. Nothing is lost.
- **Person whose connection drops while they are moving an object**: for others, it returns to its last saved place, then goes to the new one when the person is back. Nothing is lost.
- **Lock changed just before a disconnection of more than ten seconds**: the object may stay unlocked, with a message. *In the meantime*: check the padlock once you are back.
- **JSON archive with text on a colored background**: an older version of Canevif refuses it, without creating anything. *In the meantime*: import it into 1.0.5 or later.
- **JSON archive with hidden steps**: an older version of Canevif refuses it, without creating anything. *In the meantime*: import it into 1.0.6 or later.
- **Reopened version**: a hidden area added since is not in it, and what it hides today is visible there. *In the meantime*: look at the copy before sharing it.
- **5,000 objects or more**: opening may take about five seconds on a computer without a graphics card.
- **Number of voters**: it updates for others in one to two seconds. The start and end of the voting session, however, arrive almost immediately.
- **Editable PowerPoint**: an area is refused, with a message, if it contains an area, a linked copy, a card, a document, a semi-transparent object other than a drawing, a shape other than a rectangle, rounded rectangle, ellipse, triangle or diamond, or an object that sticks out. A group crossed by another object, or that contains a table, is exported without being grouped. A curved connection, like those of mind maps, does not follow the object you move. *In the meantime*: export to PDF, or to ordinary PowerPoint.
- **Area stretched during a disconnection, then page reloaded before coming back**: its size is kept, but it neither takes in nor releases objects. *In the meantime*: stretch it again.
- **JSON archive made while offline**: it keeps the steps hidden before the disconnection, not those hidden since by someone else.
- **Facilitator lock**: a locked grid cannot be deleted without being unlocked; nor can a document or a table with formatted text.
- **Same account on two devices, offline**: if each writes in the same private table, the last one sent wins.
- **Private images**: beyond 8 MB per person or 32 MB for the whole round, they are refused with a message.
- **Revealing a round full of images**: they arrive in several batches, over a few seconds. If the server stops in the middle, the rest remains private and the round open. *In the meantime*: click **End** again, then **Reveal**; nothing is lost or duplicated.
- **Visitor and very heavy board**: beyond 16 MB of content, a board no longer opens through a visitor link. A round full of images, once revealed, is enough to exceed it.
- **Icon cropped with an earlier version**: it stays blurry. *In the meantime*: crop it again and confirm without changing anything. A copy made with the old version remains an image.
- **Reactions on a very wide view**: beyond 480 sticky notes on screen, the following ones have no badge. *In the meantime*: zoom in.
- **Votes seen through a view-only link**: they follow with a 4-second delay, and a reopened results page closes when another voting session starts.
- **End of a voting session**: a person who joins the voting session in the very second it ends may not be counted.
- **Votes and exported images**: votes appear only in the CSV export, not on an image or a PDF of the board.
- **Comment tool during groups**: it stays grayed out.
- **Sticky notes already stretched into a strip**: they keep their shape, and their text looks larger than before. In a large sticky note, a long text may look about 5% smaller. Nothing is modified in your data.
- **Sticky notes and shapes selected together**: the selection keeps its proportions. This is a Canevif choice.
- **Text fitted to the sticky note on Windows and Mac**: tested with Linux fonts only. Report any word that is cut off.
- **Large cropped SVG**: beyond 1,400 points, widening the frame again later is not possible. `Ctrl+Z` right after gives back the whole image.
- **Very fast typing**: what is typed during a save appears only once the response has arrived. If it cannot go anywhere, it comes back in **Text not added**.
- **Planner in editable PowerPoint**: a column removed from the outline is still exported with its planner.
- **Step instructions**: no list within a list. Instructions already written whose lines start with “1.” are displayed as a list. In Firefox, a style turned off just before Enter may come back on the next line.
- **Long text from a visitor**: beyond about 850 characters, fewer with many accents or emoji, others see it only once saved, not while it is being typed.
- **A visitor’s color**: the one on the entry screen may differ from the one on the board.
- **New paragraph**: on a computer without the Inter font, it may look as bold as a heading, and **Bold** then makes no visible difference.
- **Dynamic table on a phone**: with two views, **Expand** and the table menu may go off screen. *In the meantime*: zoom or move the view.
- **Private mode started while a person is writing**: their text goes into a private object. In a private mode without authors, it is placed elsewhere, and the view follows it: its place would have revealed who wrote it. This is intended. Shortening a shared text or sorting a table is refused until the end of the round.
- **Board created from a saved version**: it is created outside the room. Move it afterwards.
- **Planner**: a locked note prevents its neighbors from leaving their column. Renaming a tag does not rename the column.
- **Frozen row**: once a table has been scrolled, the handles on the edge disappear until you return to the top.
- **Forgotten password**: nobody can get back into their account on their own. The operator gives a temporary password with a [server command](sso-installation.md).
- **Object created or sheet imported on top of a table**: it goes into a cell, and the table grows around it. This is intended, but an imported sheet can double the size of the table. *In the meantime*: go to an empty spot before importing, or undo.
- **Image of more than 20 million pixels**: a file added by hand is reduced; in a JSON archive, it is refused. If the board already contained one, it keeps its place but is no longer displayed. *In the meantime*: reduce it, then place it again.
- **Very large boards**: with 5,000 objects connected to each other, moving the view is less smooth than before in Chrome and Edge (29 thousandths of a second per frame, versus 17), and zooming is slower in Safari. This is the price of text visible from afar.
- **Safari**: moving the view is not very smooth there, according to tests with its engine.

- **English**: a board displayed in another site follows the browser’s language, not your choice.
- **Visitor and planner**: a visitor cannot move an area that surrounds a planner.
- **Visitor and card placed in a grid**: they cannot add an idea to it.
- **AI and large board**: not everything is always read. The panel says how many objects were.
- **AI on a phone**: showing an object closes the panel. **More tools › AI assistant** brings the suggestion back.
- **AI and hidden step**: an answer already received stays readable if the facilitator then hides the step it is about. What it cites no longer opens.

## Not there yet

These points are planned or awaiting a decision. [Full list](../../docs/interne/ecarts-fonctionnels.md).

- **Visitor**: no import or reading of a file other than an image, no reaction on a sticky note, no advanced commands from **More tools**, no templates, no panel gathering all the comments.
- **Imported SVG**: it becomes an image, sharp up to 400% at the size it was placed.
- **Links as cards**: neither image nor title read from the site, no video played in place.
- **Typing in a table cell**: a colleague’s text appears there without its formatting; that arrives when they have finished.
- **Private mode**: in a private table, you write the text of the cells; their colors and links are set after the reveal.
- **Documents**: no preview for Word, Excel and PowerPoint.
- **Invitations**: no email is sent.
- **Versions**: twenty at most under a name. Canevif also keeps some on its own, 90 per board and 90 days at most: deleted content may therefore remain there.
- **PDF**: text can be searched and copied, except text that another object covers or that overflows its frame, and alphabets other than Latin, Greek and Cyrillic: those stay in the image. **Text in the color of the background**, invisible on the board, can still be copied: check for it before sending a PDF.

## Size of an installation

On PostgreSQL, a pod stays comfortable up to about 750 connected people, and saturates between 1,000 and 1,500. With 120 people writing on the same board, a change is confirmed in 0.1 to 0.2 seconds, nineteen times out of twenty. These were test clients, on a single machine and without a network: start with a pilot group. [Measurement details](capacite.md).

A workspace accepts 200 members, 200 active boards and 20 rooms; the directory, 2,000 groups of 2,000 members.

## Limits

- **Taking over boards from `52b40a9` or earlier does not exist**, except by exporting then importing them one by one.
- **A single Canevif pod, unless you choose several**: [when and how](plusieurs-pods.md). Proven on a throwaway Kubernetes, never on OpenShift; group calls require a single pod. PostgreSQL remains alone, without automatic failover.
- **Remain disabled until you decide**: entry of a person from outside the workspace through general access, visitor history V13, facilitator lock V3, the new reaction counter and the style of mind map connections.
- **Group calls**: they require a relay to be installed separately, and a single pod.
- **Shared administration** (administrators, guests, deactivated members): installed with the general administration on Windows; elsewhere, [by decision](administration-avancee.md).
- **Not reviewed by any human**: the security of this version was reviewed by agents, and nobody whose language it is has reviewed the English.
- **Not tried with this version**: Docker Desktop and its firewall, its Kubernetes, a real OpenShift cluster, a cluster with several nodes, a real Safari, a real phone, a real identity provider, a real AI model, a group call with this image. The two Windows scripts were run for real in PowerShell 7 on Linux. On a GitHub Windows machine, they were run only with a simulated `docker` and `kubectl`.

@CONTROLES@
