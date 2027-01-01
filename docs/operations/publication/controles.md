## Checks of this version

**Automatic user journeys in the browser** ([full run of the commit](https://github.com/jpfroud/canevif/actions/runs/53144290017)), green, without any job replayed.

| Engine | Passed | Not run |
|---|---|---|
| Chromium, the one in Chrome and Edge | 3,957 | 3 |
| Firefox | 3,914 | 46 |
| WebKit, the one in Safari | 3,918 | 42 |

**Server tests**, on a real PostgreSQL, in the same run: 4,579 passed, 58 not run, for lack of certificates or tools in this suite. Five expected differences: these tests, kept from the former database, ask for what PostgreSQL does not have.

**Installation scripts, on a real Windows**, PowerShell 5.1 and 7, with Docker and Kubernetes simulated: passed, with another program holding the files just written.

**Bringing over a Mural board**: a single real export tried, without any image, arrow or rotated object, in Chromium. All its texts are visible, in their place. The rest comes from made-up PDFs, including files designed to freeze the page.

**Templates**: all 118 open, change title and are exported in the three engines, in both languages. The English has not been reviewed by a native speaker.

**Image and ZIP of this commit**: image built by the [repository’s CI](https://github.com/jpfroud/canevif/actions/runs/53144378431). Played on Linux, with PowerShell 7 and a throwaway three-node Kubernetes that imitates Docker Desktop’s. The GitHub address is replaced there by a local server: the page did not exist yet.

| Trial, with the real ZIPs | Docker | One pod | Several pods |
|---|---|---|---|
| From 1.0.11 and 1.0.10 | Passed: 1.0.11 with `-MettreAJour`, 1.0.10 with the line to paste | Passed, in the same way | Passed, in the same way |
| Rollback, then a new update | Passed | Passed | Passed |
| Longest wait without an answer, update and rollback | Not measured | 10 to 11 seconds | 0.2 seconds, no request refused |

- **With one pod**, moving to a made-up next version left up to 14 seconds without an answer.
- **Tokens and visitor links from before**: they still open after the update, then after the next version.
- **Signing in again**: never when updating from 1.0.4 or later. Once from 1.0.3 or earlier, over HTTPS.
- **Image**: start without privileges and read-only; new installation with Docker; Linux update script.
- **The Docker commands of the Windows guide**, in their order, from the ZIP of this version: installation over a version from before PostgreSQL, rollback, backup, restore, opening to the network and closing, sign-up closed, AI with an imitated server.
- **Vulnerabilities**, database of 31 December 2026, read on 1 January 2027: none critical, one high, CVE-2026-146838, accepted by the project owner until 24 March 2027; none in Node.js 24.24.0 according to OSV; no secret. OSV does not report CVE-2026-159452 for Node.js, although its SQLite library is affected: the owner accepts it (EXC-11). The PostgreSQL image is not part of the package; it is the one of 1.0.11, with 20 high or critical vulnerabilities, all accepted in the [register](https://github.com/jpfroud/canevif/blob/38c98ceca596a583e8ea04de9acdbc701e7f6522/docs/security/controls.md) (EXC-07 to EXC-10).
- **Not replayed on this version**: update from 1.0.9 and earlier versions; the 229 tables compared; a disturbed network beyond what CI plays, random gestures, pages and servers of two versions; 120 people writing together; PowerShell killed at each command of the update; HTTPS and visitor link on a new installation; a real, whole update on Windows. The database schema and the exchanges between pages are those of 1.0.9. The English was not reviewed by a native speaker.
- **Security review**: by agents, in the code only. **A human review remains to be done.**

**Never tried**: this version on a real Docker Desktop, a real OpenShift, a cluster of several real machines, a real processor that is too old, a real Safari or a real phone.
