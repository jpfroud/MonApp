# Updates and monitoring

Nothing scheduled runs until v3 is in the default branch, and nothing merges until that branch is protected: [GitHub settings](reglages-github.md). Choices and reasons: [ADR 0009](../adr/0009-mises-a-jour-et-surveillance.md).

## What runs

| When | What | Where |
|---|---|---|
| Every PR | All the checks, summed up by `CI Success` | `product.yml` |
| Every day | Vulnerabilities and outdated versions, even without a commit | `surveillance.yml` |
| On Saturdays | Full CI run: three browsers, server, Kubernetes, Windows | `product.yml` |
| On Sundays, and each time something enters `main` | Deeper code analysis, non-blocking, with private results in the **Security** tab | `codeql.yml` |
| On Mondays | Updates proposed by Dependabot | `dependabot.yml` |
| After each green CI run of a Dependabot PR | Merging of patches | `fusion-correctifs.yml` |

GitHub stops the scheduled workflows of a public repository after 60 days without activity. They can be restarted in the **Actions** tab.

The time of a scheduled run is not guaranteed: GitHub delays it, and sometimes skips it, when its servers are busy ([documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)). On 27 December 2026, the day’s three runs started six to seven hours late; the monitoring run, scheduled for 3:41 UTC, started at 10:41. Before calling a run lost, wait until the end of the day.

## What merges on its own

Only npm patches (x.y.**Z**) from Dependabot, published at least seven days ago, when **all** of CI is green on their exact commit and the branch has not moved.

| Left to a person | Why |
|---|---|
| Minor and major versions, even hidden in a group | They can change a behavior |
| Everything the server runs (`jose`, `openid-client`, `@peculiar/x509`, `reflect-metadata`, `pg`, `ws`, `fflate`), `livekit-client`, and everything they depend on | Sign-in, encryption, database, live connections, calls |
| Test and build tools: `@playwright/test`, `@axe-core/playwright`, `typescript`, `vite`, `@vitejs/plugin-react` | They judge or make what is shipped |
| Docker images, GitHub workflows, Semgrep | What runs, or what checks |
| Any doubtful or unreadable case | No merge without certainty |

So what remains automatic is the page’s packages and their types: React, PDF, icons.

A patch enters `main`. A version is published from `codex/canevif-suite-v3`: bring `main` into it before preparing one.

After an automatic merge, `THIRD-PARTY-NOTICES.txt` keeps the old version numbers until the notices are next updated; the image, however, regenerates it at every build.

Delay before a new version is proposed: 7 days for a patch, 14 for a minor version, 30 for a major version, 3 for an image. A security fix is proposed without delay; if it is less than seven days old, a person merges it.

Dependabot’s PRs go through CI one after the other: each takes more than an hour, and together they were blocking a person’s work. **A security fix therefore waits its turn.** If it is urgent: **Actions**, **Canevif product checks**, cancel the Dependabot runs ahead of it, then rerun them afterwards.

Dependabot does not propose what should not be taken now. Each refusal has its reason and a date in `dependabot.yml`; once the date has passed, the monitoring issue brings it up again. A fixed vulnerability in an npm package is still proposed.

| Set aside | Until | Why |
|---|---|---|
| `livekit-client` and the LiveKit image | 31 January 2027 | To be changed together, after task T103. The relay’s vulnerabilities are still read every day |
| Minor versions of `lucide-react` | 31 March 2027 | Almost one a week, which redraws icons without fixing anything |
| Major version of Node in the images | 31 October 2027 | Decided together with `engines` in `package.json` |

The list of reserved packages is in `scripts/ci/correctifs.mjs`. To find out why a PR is waiting: **Actions**, **Automatic merge of fixes**, latest run. **To stop everything**: in the same place, **…** menu, **Disable workflow**.

## The monitoring issue

A single issue, kept by `github-actions`. It opens at the first alert, is updated every day, and closes when all the checks have run without finding anything. A comment gives notice when there is something new.

- Only **high and critical** vulnerabilities are in it. The others are counted in the run.
- “Internal check”: a possible defect in Canevif’s code, or a possible secret. The issue is public and says no more about it. A session finds the details with `scripts/ci/semgrep.sh` and `scripts/agent/secrets.sh --tout`; a real secret is revoked first.
- “already studied by an agent”: vulnerabilities in the database’s system, read one by one by an agent, with no path found through Canevif ([batch 87](../../specs/018-experience-mural/lots/87-postgresql-16-16.md), list in `scripts/ci/failles-etudiees.json`). **This is not an approval**: without one, they keep the issue open. Another version of the package, or a published fix, puts them back among the ordinary alerts.
- **Check not run**: nothing proves that all is well. Rerun the workflow, then look for the cause.
- An accepted vulnerability disappears from the issue until the date of its approval, for the exact version and image. Today: EXC-06 for versions 1.0.x, EXC-07 for 17 vulnerabilities in the PostgreSQL image shipped with them, EXC-08 and EXC-09 for two more in `vim`, EXC-10 for one more in `sqlite`; EXC-11, for the same one in Node, sets no alert aside, and EXC-02 for the earlier trial versions. The rebuilt image is covered when `package.json` has a 1.0.x version; the relay never is ([register](../security/controls.md#exceptions)).

| Check | What it reads | What it does not see |
|---|---|---|
| Dependencies | The whole lockfile, including dependencies of dependencies | |
| Secrets | The whole history | |
| Code analysis | `server` and `src`, with Semgrep | |
| Rebuilt image, latest published version, call relay | System, packages and Node program of the exact image | |
| Database | The images written in `compose.yaml` and `kubernetes/base`: PostgreSQL with OSV, the system with Grype, and whether a more recent image exists | |
| CI tools | How far behind Gitleaks, Trivy, pnpm and Node are | |

Rerun a check: `node scripts/ci/surveillance.mjs <contrôle> releve.json`. State of the settings: `node scripts/ci/reglages.mjs`.
