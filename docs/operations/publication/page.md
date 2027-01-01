**Canevif is a collaborative whiteboard that your team hosts itself**: [what you do with it, in pictures](https://github.com/jpfroud/canevif#readme).

**Useful if English suits you better than French**: scripts, logs and documentation now speak it. Otherwise, nothing changes in the app. **When you update from 1.0.4 or later, nobody signs in again.** The database does not change.

*En français : [présentation](https://github.com/jpfroud/canevif/blob/HEAD/README.fr.md) et [guide d’installation, de mise à jour et de retour](https://github.com/jpfroud/canevif/blob/HEAD/docs/operations/installation.fr.md). L’interface existe aussi en français.*

## Install, or update

**On Windows, with Docker Desktop running.** Open PowerShell, paste this line, then press Enter:

```text
irm https://github.com/jpfroud/canevif/releases/latest/download/installer.ps1 | iex
```

It downloads the latest version, checks its checksum, then recognizes what is on this PC:

- **Canevif is already there**, with Docker or Kubernetes, on one or several pods: it updates it. Accounts, boards, visitor links and settings are kept when you update from `aa058e7`, `4b48470`, `17b1daa` or any later version;
- **it is not there**: it asks how to install it. For Kubernetes, first enable it in Docker Desktop’s settings.

**On Linux, or on OpenShift**, and for each command step by step: the [installation guide](https://github.com/jpfroud/canevif/releases/download/v1.0.12/GUIDE.md).

**To go back** to the previous version: the command of your installation followed by `-Rollback`, in the folder `Canevif\canevif-1.0.12`. Today’s data is kept.

## Good to know before updating

- **From 1.0.5 or earlier: as soon as you update, an editor can invite people to their board, and any member can create a room.** To reserve these permissions: “Workspace administration”, “Sharing and visitors”, “What members can do”.
- **From 1.0.5 or earlier, if the AI is set up with `CANEVIF_AI_PERSONAL_BOARDS=0`**, first name the authorized workspaces in `CANEVIF_AI_SPACES`. Without this list, the AI closes everywhere. [AI settings](https://github.com/jpfroud/canevif/blob/224fe07a8c57b46fe907ef6cc89db4825cc519d1/docs/operations/ia-installation.md#limites)
- **From 1.0.3 or earlier, over HTTPS, everyone signs in again once**, with the same account; twice at most with several pods. **From 1.0.4, no.** What was done during the stop is then saved, unless someone else changed the same thing: the page says so.
- **The database has not changed since 1.0.6.** From an earlier version, a step is added to it while the service runs. Going back to the previous version remains possible.
- **Restoring a backup closes the access it contains**: sessions, visitor links, tokens, embeds and invitations. The command announces it first. Plan to recreate the links you need. `-Rollback`, on the other hand, keeps links and tokens.
- **From 1.0.0 and later**, `-MettreAJour` also works, in the folder of your version, for example `Canevif\canevif-1.0.11`. Before 1.0.12, options only have their French names. From an earlier version, use the line above. **If it stops on “Access to the path… is denied”**, or « L’accès au chemin… est refusé » on a French Windows, use that line too: it is a defect of 1.0.9 and earlier versions.
- **The repository has changed its name**: `jpfroud/canevif`. Versions 1.0.0 to 1.0.2 still look for the old one, and GitHub redirects them. Seen on 28 December 2026 [on a real Windows](https://github.com/jpfroud/canevif/actions/runs/52250633130): list of versions read, file downloaded, nothing installed. If the update stops, nothing has changed on your side: use the line above.
- **A short stop**: 15 to 25 seconds with Docker, 7 to 30 seconds with one pod. With several pods, the service continues.
- **A recent processor is required**: Intel Core since 2013, AMD since 2015 (x86-64-v3, with AVX2). The script checks it before stopping the version in place.
- **Never delete** the Docker volumes `canevif-app_…`, or the Kubernetes namespace `canevif` or `canevif-pods`: your data is there.

## Changed since 1.0.11

- **English wherever only one language is possible**: installation scripts, server logs, administration commands, documentation. The app stays in English and in French, and everyone keeps the language they chose.
- **A browser set to neither French nor English opens Canevif in English**, no longer in French. To keep French for them: `CANEVIF_DEFAULT_LANGUAGE=fr`.
- **English names for the script options**, such as `-Update` and `-Rollback`. The French names and answers you already use still work.

[Everything new](https://github.com/jpfroud/canevif/blob/224fe07a8c57b46fe907ef6cc89db4825cc519d1/CHANGELOG.md)

## Known limits

- **Move from Mural**: tried on a single real export, without any image, arrow or rotated object. Compare with the original. Comments, votes and authors are not in the PDF. A very heavy file can hold the page for a few seconds.
- **Before real use, a person must review the security** and accept the [remaining risks](https://github.com/jpfroud/canevif/blob/224fe07a8c57b46fe907ef6cc89db4825cc519d1/docs/security/threat-model.md). Reviews so far were done by AI agents.
- **One known vulnerability, high, with no fix**: CVE-2026-146838, in the image’s C library. The files that contain it are removed. The project owner accepts it for versions 1.0.x, until 24 March 2027.
- **The system of the PostgreSQL image**, CentOS Stream 10, still has 17 vulnerabilities, 16 high and one critical (CVE-2026-144304), that its publisher has not fixed yet. An agent read them one by one and found no path through Canevif. The project owner accepts them for versions 1.0.x, until 24 March 2027, or as soon as a fixed image exists, whichever comes first. The database is not open outside Docker or the cluster; on Kubernetes, check that your network rules are enforced.
- **One more vulnerability in this PostgreSQL image**, CVE-2026-155333, high, in `vim`, with no fix. The faulty file is not there. The project owner accepts it on the same conditions.
- **Another, very recent, in the same `vim`**, CVE-2026-160591, high, with no fix. It requires a setting that is off in this image, and a terminal already open in the container. 1.0.5 has it too. The project owner accepts it on the same conditions.
- **CVE-2026-159452**, high, in the SQLite library, with no fix: in the PostgreSQL image, which does not use it, and in Node.js 24.24.0, in Canevif’s image. According to the code, Canevif only opens an empty, in-memory database there, never a file. No path found. 1.0.11 is in the same situation. The project owner accepts it for versions 1.0.x, until 24 March 2027, or as soon as a fixed version exists, whichever comes first.
- **110 visitors all writing at the same time**: the server can pause for a moment, 0.4 seconds at most as measured with 1.0.4. Nothing is lost.
- **Two people rewriting the same word of a formatted text, or of the same cell**: your text is given back to you, to copy. Elsewhere, your two texts are merged.
- **Text background**: missing from board versions saved before 1.0.5. An older version of Canevif refuses a JSON archive that contains one.
- **Kubernetes with a single pod, first update from 1.0.5 or earlier**: a request sent at that moment can stay without an answer for one to two minutes. Reload the page.
- **Classified board**: its owner can change its classification, then move it to another of their workspaces. To keep it, set its retention.
- **JSON archive with hidden steps**: an older version of Canevif refuses it.
- **Never tried**: a real OpenShift, a cluster of several real machines, a real Safari, a real phone, a screen reader, a real identity provider, a real AI model. This version has not been tried on a real Docker Desktop.
- **Group calls**: with a single pod. **Emails**: none is sent. **Viruses**: uploaded files are not scanned.
- **Visitor links are allowed by default.** Nothing opens before an owner creates a link; the guide says how to refuse them.

The guide gives the known defects and the installation size that was measured.

## Checks

- **Automatic user journeys** in the browser: 3,957 passed with Chromium, 3,914 with Firefox, 3,918 with WebKit. [Full run of the commit](https://github.com/jpfroud/canevif/actions/runs/53144290017), green, without any job replayed.
- **Server tests**, on a real PostgreSQL: 4,579 passed in the same run. Five expected differences: they ask for what PostgreSQL does not have.
- **Installation on a real Windows**, PowerShell 5.1 and 7, with another program holding the files: it always completes.
- **Update from 1.0.11 and 1.0.10**, with their real ZIPs, then rollback, then a new update: successful with Docker and with Kubernetes, on one and several pods. From 1.0.11 with `-MettreAJour`, from 1.0.10 with the line to paste.
- **With several pods, no request refused** during the update and the rollback: 0.2 seconds of waiting at most.
- **The Docker commands of the Windows guide**, played one after the other from the ZIP of this version: installation, rollback, backup, restore, opening to the network, AI.
- **Not replayed**: random gestures, the load with 120 people, pages and servers of two versions and the comparison of tables date from [1.0.9](https://github.com/jpfroud/canevif/releases/tag/v1.0.9). The database and the exchanges between pages have not changed since. An old defect, without loss, remains open: in a mind map, undoing a long text then pushing the selection at the same instant can leave nodes apart.
- **Reviews** by AI agents: no blocking point; the important points are fixed. The last corrections, and the MCP connector’s messages, were not reviewed again. **The English has not been reviewed by a native speaker.**
- **The updates were played on Linux**, with PowerShell 7 and a throwaway Kubernetes. A local server stands in for GitHub there. On a real Windows, PowerShell 5.1 and 7, the scripts are played with Docker and Kubernetes simulated.
- **Image**: the only high or critical alert is CVE-2026-146838; no secret; no Node.js vulnerability known to OSV on 1 January 2027.

## Files

| File | Content |
|---|---|
| `canevif-1.0.12.zip` | The Linux x86-64 image, the Windows scripts, the Compose and Kubernetes files, the guide, the license and those of the components |
| `installer.ps1` | The script read by the line to paste |
| `GUIDE.md` | Install, update, go back, known defects |
| `SBOM-CANEVIF.cdx.json` | The components of the image, in CycloneDX format |
| `SHA256SUMS.txt` | The SHA-256 checksums of the other four |

Check them yourself, in the folder of the files: `sha256sum --strict -c SHA256SUMS.txt`.

[License](https://github.com/jpfroud/canevif/blob/224fe07a8c57b46fe907ef6cc89db4825cc519d1/LICENSE) · [Third-party components](https://github.com/jpfroud/canevif/blob/224fe07a8c57b46fe907ef6cc89db4825cc519d1/THIRD-PARTY-NOTICES.txt) · [Report a vulnerability](https://github.com/jpfroud/canevif/blob/224fe07a8c57b46fe907ef6cc89db4825cc519d1/SECURITY.md)

Commit 224fe07a8c57b46fe907ef6cc89db4825cc519d1
