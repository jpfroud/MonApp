# Fixed weaknesses, in plain words

What a published version allowed, and what the next one closes. Written after the fix is online, never before. Found by the project itself, by reviewing and trying things out. The severities are proposed by the project: a person still has to review them. Versions before 1.0.5 have not been examined one by one: assume they are affected.

**What to do: install the latest version**, then follow the advice that applies to you.

## Fixed by 1.0.9

Present in 1.0.8 and earlier.

| Weakness | Who, and under what condition | Severity | Advice |
|---|---|---|---|
| A text written before a private round without authors could still, in 1.0.8, be saved after it under the person’s name, when the page did not recognize it: text of three characters at most joined to other words, text transformed by its window when saving, or more than 200 pending entries. It is now also tied to the window it is sent from | Page cut off from the network during the whole round. The text was then saved from the window where it had been typed | Low to medium | — |
| A text saved during a private round, but received by the server just after its end, was shown to the others instead of returning to its author, in three places: cell of a linked copy, subtitles of a video, suggestion in a document | Person who saves in the last moments of the round, with a slow connection | Low | After the update, reload the pages left open: a page from before does not announce the round |

Tests: `open-drafts`, `private-side-doors`, `document-suggestions`, `synced-table-edit`.

## Fixed by 1.0.8

Present in 1.0.7 and 1.0.6. Version 1.0.5 is affected too, more widely: it did not yet have either of these two protections.

| Weakness | Who, and under what condition | Severity | Advice |
|---|---|---|---|
| A template remained usable although the board it comes from no longer allowed copying: when that board was personal at the time of publication, then placed in a workspace, or when it moved from one workspace to another | The author of the template, and the members of the workspace where they had published it. It takes a classification level that forbids copying | Medium | These templates are suspended as soon as the update is done. Boards already made from them remain, sometimes outside the workspace: ask the author and the members. The audit log does not always keep a trace of them |
| A text written before a private round without authors could be saved after it under the person’s name | Page cut off from the network during the whole round, with a text left in a field or a window, or formatted and pending. Simple texts already confirmed did return to their author. Some rarer cases were closed only [by 1.0.9](#fixed-by-109) | Low to medium | — |

Tests: `board-templates`, `late-private-writing`, `late-window-writing`, `open-drafts`, `missed-typing`.

## Fixed by 1.0.7

Present in 1.0.5 and 1.0.6.

| Weakness | Who, and under what condition | Severity | Advice |
|---|---|---|---|
| Automatic analysis could, on its own, reopen AI or visitors: it lowered a level it had set, or moved up to a level that was higher but more permissive. Copying, for its part, remained protected | Workspace where automatic classification is on, with levels that close AI or visitors. Visitor links already given out stopped working; a new one became possible again | Medium | Review the level of the boards classified by the analysis |
| An editor could choose a level that reopens AI or visitors | Editor who is not the owner, in a classified workspace. The audit log kept the change | Medium | In the audit log, look for “Classification level changed” |
| An editor could change the group of an object hidden by a hidden step | Editor who cannot reveal. No content came out of it | Low | — |
| Grouping previews requested in a loop made other writes wait | Editor, deliberately. Measured here: 0.6 to 0.85 s with eight people | Low | — |
| Editing, moving, resolving or deleting a comment was sent under the account that had signed in meanwhile in the same browser | Shared computer; that second account itself had to have this permission | Low | — |

Tests: `board-classification-store`, `board-ai`, `outline-covers`, `desks`, `comment-account`. The audit log also gains a line when a restriction is lifted (`lifted-restrictions`).

## Fixed by 1.0.6

Present in 1.0.5.

### Organization sign-in: linking an identity with the password alone

- **What.** On an account that was already a member of a workspace with required organization sign-in, but had no linked identity, the local password was enough to link an identity from the provider.
- **Who.** A person who knew that password **and** had their own account with the provider: they entered the workspace in the member’s place. No effect on an account already linked or managed by the directory.
- **Severity: high** where this sign-in is required; not applicable elsewhere.
- **Fix.** The provider certifies the account’s exact address, or a person who administers each workspace concerned authorizes the link, for one day at most and for one time only, with a line in the audit log. Tests: `oidc`, `identity-removal`.
- **Advice.** Review the links made before 1.0.6. If in doubt, the person removes theirs in “My account”, then makes it again.

### Returning to a workspace after being removed from it

- **What.** A person who administered a workspace could open, without using it up, an invitation created by someone else. Once removed, they could use it one time to return, as a member or as a guest depending on the link, until it expired: 24 hours at most.
- **Who.** Only in a workspace with several administrators, and with a link that was kept and still valid. Their own invitations already closed when they left. Administration did not come back with them.
- **Severity: medium.**
- **Fix.** Opening a workspace invitation without using it up is possible only for one’s own. Test: `invitation-kept`.
- **Advice.** Check the members and cancel pending invitations. In the audit log, look for an invitation used by a person after their removal.

### Boards that a workspace’s administration cannot open

- **What.** The audit log, its export, several counters and the retention list said too much about them: which board, its level, the reason, and the level found by the analysis, which gives information about the content. Removing from the catalog a level still in use was refused, which revealed that a closed board carried it.
- **Who.** The owner and the administrators of the workspace, for boards of which they are not members.
- **Severity: medium** for the audit log and the export, low for the rest.
- **Fix.** The board is no longer named there, only a level chosen by a person remains there, the counters ignore it, and the retention list designates it by a reference that opens nothing. When a level is deleted, these boards move to the next one, without losing a restriction. Tests: `closed-board-levels`, `organization-audit`, `organization-overview`, `board-retention`.
- **Remaining.** The owner of the workspace can still read their name in the retention list. The line of a board taken out of the workspace keeps its identifier.

### Hidden steps in files and copies

- **What.** The JSON archive, the backup of several boards, and the “Whole board” or “By area” exports contained the hidden steps in clear text, for any member. The export window said so. A copy, a reopened version or a re-imported archive **lost their masks**: the content was uncovered for whoever that board was then shared with.
- **Who.** The members of the board, viewers included, unless copying is reserved there. Copying and reopening a version were up to the owner.
- **Severity: low.** This content already reached, and still reaches, the members’ pages: **hiding a step is not an access control**.
- **Fix.** The file of a person who cannot reveal leaves without this content, and the window says so beforehand. A copy keeps its masks. Tests: `covered-elsewhere`, `hidden-step-exports`.
- **Advice.** Review the masks of boards copied, imported or reopened before 1.0.6. Do not hide anything secret.

### Shared computer

- **Text in progress.** When the session ended without a deliberate sign-out, the tab’s sign-in screen showed the texts not yet saved, even if another account had signed in since in another tab. They now carry their account and stay veiled if it is replaced. Tests: `hidden-writing`. **Remaining**: on an ordinary board, if no one has signed in since, the text is still shown, so that it can be copied out.
- **Link or code kept by the tab.** After a language change or a “Try again” on the entry page, if the reload did not succeed, it remained in the tab’s history, with no time limit. It is now forgotten after ten minutes, or at the end of the session.
- **Name typed by a visitor.** It remained in the tab after an account signed out. Signing out erases it.
- **Usage traces.** Signing out left identifiers of recent boards and reading dates. It erases them. Test: `account-traces`.
- **Severity: low.** It takes the same browser on the same computer.
- **Advice.** Sign out, then close the browser.

### Templates, ownership, hidden settings

| Weakness | Who | Severity | Fix and advice |
|---|---|---|---|
| A template published from a workspace board remained usable when that board became reserved | The members of the workspace, or the author of the template | Medium | The template is suspended with its board. Test: `board-templates` |
| Two accounts acting together could pass a board back and forth in a loop and push other lines out of the audit log | Successive owners | Low | Twenty transfers per board per day. Test: `ownership` |
| With a forged request, a visitor could write into a table settings that 1.0.5 did not show: links under words, views, filters. They become visible after the update | Visitor with a “Can edit” link | Low | Since 1.0.6, these settings are ignored. Run once [the command that lists them](../operations/runbook.md), `review-tables`, if visitors could edit before |
