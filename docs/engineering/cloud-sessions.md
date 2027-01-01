# Sessions and sub-sessions

Owner’s request (22 December 2026): save quota. A long session rereads all its context at each step. The work is therefore done in short sub-sessions, one per batch, archived once the batch is delivered, under a parent session that keeps little context.

## Parent session

It coordinates and does not develop. A message from the owner comes before everything else: correct the sheet of the batch concerned, or write a new one.

1. Read the top of `docs/interne/plan-en-cours.md` and the table of batches in `specs/018-experience-mural/tasks.md`. Do not open `src/App.tsx`, `src/Canvas.tsx` or `server/store.mjs`.
2. Keep one **integration session** open, titled `Canevif · intégration · …`. It subscribes to [PR no. 5](https://github.com/jpfroud/canevif/pull/5) (`subscribe_pr_activity`; only one session at a time receives its events), follows CI, sends each failure to the batch concerned and keeps the branch healthy. The parent session does not subscribe to it.
3. Open one sub-session per ready batch with `create_session`: `source_url` of this repository, `source_revision` and `outcome_branch` set to `codex/canevif-suite-v3`, title `Canevif · lot NN · …`, `effort` always stated (see “Choosing the effort”), without `model`. Seven active sub-sessions at most (see “Parallel work”).
4. The instruction fits in a few lines: the batch file, this page, the parent session’s identifier (`get_session` without an argument) and what has changed since. Everything else is in the repository.
5. End its turn. The sub-session reports through `send_message`. A normal ending may stay silent: plan a `send_later` reminder every hour, then read `get_session` and the last result (`list_events`, `kinds: ["result"]`).
6. On return: check the pushed commit, the result recorded in the batch file, and a screenshot or a test of its choice. If the batch is good, archive the sub-session (`archive_session`), as the owner has asked; otherwise, send it back a precise correction.
7. Update `docs/interne/plan-en-cours.md` and the status of the batch, tell the owner in two or three sentences what is new for them to see, then start the next batch if there is a place left.
8. When its own context exceeds about 150,000 tokens: write down the state, unsubscribe from the PR, open a new parent session with the same instruction, and stop.

## Autonomy

Owner’s instruction, 22 December 2026: « arrête de t’arrêter et de me poser des questions. Je veux que tu continues en autonomie. S’il y a des choix à faire, tu prends le choix recommandé et tu traces ça plus tard. Mais il faut absolument continuer jusqu’à terminer l’application maintenant. Que ce soit un vrai clone de Mural. » (“stop stopping and asking me questions. I want you to continue autonomously. If there are choices to make, you take the recommended choice and you record it later. But you absolutely must continue until the application is finished now. It should be a real clone of Mural.”)

- No questions to the owner. Take the option one would recommend and note it in the batch sheet, under “Decisions made autonomously”: choice, other options, reason, how to go back. The parent session carries them over into `docs/interne/decisions.md`.
- A delivered batch does not stop the work: start the next one, within the limit of “Parallel work”. The only planned stop is the owner’s acceptance testing, after batch 12.
- Autonomy does not lift the “Permanent limits” below. Whatever depends on them is noted and does not stop the rest.

## Parallel work

Owner’s instruction, 22 December 2026 in the evening: seven sessions in parallel at most, so that some batches finish before the quota runs out instead of all staying open.

- Count all active sub-sessions, including integration. Do not interrupt those that are working. When one finishes, open another only if fewer than seven remain, and only if it can finish before the quota pause.
- Let each session go to the end of its batch, with no time limit: owner’s choice, 22 December 2026. It pushes each slice as soon as it is finished and adds nothing beyond its sheet.

- One area per batch, written in the instruction. Outside its area, a session does only the minimum and says so.
- `src/App.tsx`, `src/Canvas.tsx` and `server/store.mjs` are used by everyone: new code in its own files, only the hookup here, no moving or reformatting.
- Only one batch at a time changes the database schema.
- One push per complete, verified slice, after merging the branch. Keep both intentions in case of conflict.
- **Freeze**: only for as long as it takes to choose the commit of a prerelease. Only the designated batches push then, the others commit locally until the “Unfreeze” message. The prerelease is then prepared on that commit, fixed by its tag `recette-canevif-<sha7>`, and the shared branch stays open.
- `docs/interne/plan-en-cours.md`, `docs/interne/decisions.md` and the table of batches in `tasks.md` are written only by the parent session.
- Watch `rate_limit_info` (`get_session`): if a session goes into paid overage (`isUsingOverage`), slow down and do not commit to any spending.

## Prerelease to try

A prerelease is for the owner’s acceptance testing: publish it often, with its limits in writing, rather than wait for a perfect state.

- Required on the published commit: Chromium and all non-browser jobs green, no high or critical alert on the image except for an accepted exception, rollback to the version before verified ([operations](../operations/runbook.md#go-back-to-the-previous-version)), guide reviewed.
- Remaining Firefox and WebKit failures do not prevent publishing. The guide gives their number, those whose cause is not established, and the known defects.
- Having all three engines green becomes mandatory again at closing (batch 12).

## Quota pause

Owner’s instruction, 23 December 2026: continue up to 98% of the week’s quota (95% before), then pause the work cleanly, without losing anything. The quota was reset that day at about 02:35 UTC; the next reset is Sunday 27 December at 22:00 UTC.

1. The parent session reads the percentage (`list_events` on itself, `kinds: ["rate_limit_event"]`, field `unifiedWindows.seven_day.utilization`) and sends “PAUSE” at 97%, with `priority: "now"`. The first pause took thirteen minutes for nine sessions, for less than one point of quota. A session in the middle of a turn reads `next` only at the end of that turn, sometimes hours later; `now` interrupts it at once (observed on 23 December 2026). Start with the sessions that have the most unpushed work. This message is the only signal: the automatic warning displayed above 75% stops nothing.
2. Each sub-session, in ten minutes at most: stops tests, background tasks, subagents and reminders; pushes what compiles and passes its tests; puts the rest, including new files, in `docs/interne/pause/lot-NN.patch`, checked with `git apply --check`; writes a “Resume” section in its sheet; sends one line with the commit and ends.
3. The parent session checks on GitHub that everything has arrived and that nothing is running any more, then tells the owner.
4. On “RESUME”: start again from the up-to-date branch, apply the patch, delete it in the same commit, continue. Seven sessions at most, those closest to the end first.

## Common instruction for batches

Every batch sub-session follows it. The opening instruction adds only the batch, its priorities and the neighboring sessions; in case of conflict, it prevails.

**From the owner.** « Arrête de t’arrêter et de me poser des questions. Je veux que tu continues en autonomie. S’il y a des choix à faire, tu prends le choix recommandé et tu traces ça plus tard. » (“Stop stopping and asking me questions. I want you to continue autonomously. If there are choices to make, you take the recommended choice and you record it later.”) The choices go under “Decisions made autonomously” in the sheet. Same functions, locations and gestures as Mural, according to its public help; original visuals.

**Forbidden.** Merging the PR, deploying, touching real data, enabling an option that is off by default, spending, signing in to Mural. The repository is public: no secret, no personal address. What the sheet reserves for the owner is noted without being built.

**Test passwords.** Always drawn at random (`randomUUID()`, `openssl rand -hex 16`), never hard-coded, even invented ones: secret detection reads the whole history, and an alert that has been pushed stays there. After each commit and before each push, run `scripts/agent/secrets.sh` (a few seconds, same tool as CI). An alert is fixed before the push; add nothing to `.gitleaksignore` without the owner’s written approval.

**Working with the others.** New code in its own files, only the hookup in `src/App.tsx`, `src/Canvas.tsx` and `server/store.mjs`. One push per green slice, after merging the branch, without rebase or force-push, keeping both intentions and the line endings. No push for documentation alone. Changing the SQLite schema requires the parent session’s agreement, by message. Do not touch `current.md`, `decisions.md` or the table of batches; do not subscribe to the PR. On “PAUSE”: commit, push, stop.

**Checks and end.** Read only the useful files. One test per behavior, on all three engines for the files touched; no test weakened; full suites left to CI. Screens looked at in 1440 and 390 px. One review at the end by `enterprise-reviewer`, or `enterprise-security-reviewer` if permissions, private content, visitors or a network transmission are affected: fix what is blocking and what is important, note the rest. Complete the sheet and the task, send eight lines at most to `@parent`, stop. If the batch is not finished at about 150,000 tokens: “Resume” section in the sheet, push, report.

## Choosing the effort

Owner’s rule (22 December 2026): the parent session decides the effort of each batch. It never leaves the default setting for want of having chosen. It records its choice in the “Effort” column of `tasks.md` before opening the sub-session, and tells the owner.

**Instruction in force, owner, 23 December 2026: save quota so as to finish within this week’s quota. `medium` for all new sub-sessions, never `max`.** It prevails over the list below.

To use less:

- seven active sub-sessions at most, and a handover at about 150,000 tokens (measured on 23 December: about one point of quota per hour with five sessions at `medium`);
- targeted tests locally; CI runs the full suites;
- one review per batch, blocking and important fixes only, the rest in the sheet; a security review as soon as permissions, private content or visitors are affected;
- no permanent integration session: the parent session reads CI and opens a short session in case of failure.

- `max`: an error is costly and hard to see. Confidentiality, access permissions, security, closing. Set with the owner for batches 07, 12 and 14.
- `high`: cause to be established, server-side rules, publishing a prerelease.
- `medium`: well-described work, mostly presentation, easy to check on screen.
- `low`: mechanical touch-up, with no decision to make.

A session’s effort is set when it is created. If a batch turns out to be trickier or simpler than expected, correct the column and say so, then apply the new choice to the next sub-session.

## Sub-session

1. `scripts/agent/prepare.sh`, then read **the batch file**, the [code map](../../specs/018-experience-mural/carte-du-code.md) and only the cited sections of the [Mural reference](../../specs/018-experience-mural/reference-mural.md). Read the public pages indicated again if a detail is missing.
2. Develop in small slices, look at every screen, write the tests for the changed behaviors.
3. Before delivering: `pnpm check`, `pnpm build`, `scripts/agent/product-suite.sh`, the browser journeys affected on all three engines (see below), then a review of the diff by the `enterprise-reviewer` agent if the batch is significant.
4. Fill in “Result” and “Decisions made autonomously” in the batch file: what is done, the checks that actually passed, the gaps that remain. Tick its tasks in `tasks.md`.
5. Integrate `origin/codex/canevif-suite-v3`, push to that branch. [PR no. 5](https://github.com/jpfroud/canevif/pull/5) already exists: do not open another one.
6. Send the parent session a message of fifteen lines at most: commit, done, checks, gaps, decisions made.
7. Beyond about 200,000 tokens of context, deliver what is ready, write what remains in the batch file and hand back. A new sub-session will finish.

## Three engines, as in CI

CI runs each journey on Chromium, Firefox and WebKit, and `CI Success` requires them all. Before pushing, run the affected journeys the same way, with the names from `tests/browser` without the extension:

```bash
BROWSERS=all scripts/agent/browser-suite.sh voting board-options:71
```

- `nom:ligne` runs a single scenario: the line is exactly that of its `test(`, as CI displays it. Any other line runs nothing, and the command reports it with a failure.
- Without `BROWSERS`, Chromium only, to work fast. `BROWSERS="firefox webkit"` runs the other two.
- Firefox and WebKit are installed on the first call, in less than a minute, in CI’s versions (`scripts/agent/engines.sh`).
- Text is rendered as in CI (`scripts/agent/fonts.conf`). The container has the Inter font and does not fit letters to the grid: without this setting, differences of one or two pixels appear only in CI.
- The preinstalled Chromium is not exactly the same version as CI’s (revision 1243 instead of 1260, with Playwright 1.66.1). Firefox and WebKit are the same. In case of doubt on Chromium, CI is authoritative.
- `newCDPSession` exists only on Chromium. So does the `clipboard-write` permission, and Firefox also refuses `clipboard-read`: a journey that uses them fails on those engines.

**Only one CI run at a time on the PR.** A push during a run waits for it to finish, and a more recent push takes its place: an intermediate commit can therefore be left without a run. GitHub does not guarantee the order of two pushes very close together: before concluding, check that the run really is for the latest commit. Do not restart an old run: it can take the place of the one that is waiting. A run started by hand (`workflow_dispatch`), like those of a candidate prerelease, does not enter this queue and waits for nobody. `node scripts/agent/ci-report.mjs [passe] [--causes]` summarizes a run, says whether the latest push is waiting for another one, and compares it with the five previous ones: failures that are new, repeated, gone.

## What costs

- Search for a name then read 100 lines, rather than a whole file. Keep command output short: totals and failures only.
- Group independent commands in a single call and run the long ones in parallel.
- Entrust a broad search to a read-only subagent, which returns only its conclusion.
- Do not reread what the code map already says; correct it if it is wrong.

## Permanent limits

- No real data, no secret, no personal address in the repository, which is public.
- No merging of the PR, no deployment, no migration of real data, no enabling of the options that are off by default (V2 of reactions, V13 of visitors, `sqlite-v3` lock). The owner decides.
- Pushing to `codex/canevif-suite-v3` and publishing prereleases on this repository are authorized. The private handover repository stays read-only and its history never comes here.
- No test skipped or weakened to get a green result; say what was not run again.
