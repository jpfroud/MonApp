# Advanced workspace administration: activation and rollback

An optional database contract, `sqlite-workspace-administration-v1`, lets several people administer a workspace, lets its owner hand it over, and lets whoever administers it deactivate and then reactivate a member. **It is absent by default.** No startup installs it, in any mode. Without it, the interface shows none of these commands and the server answers 404.

It also allows inviting a person as a “guest”. It allows closing file types to guests. It also stores the workspace’s colors, offered in its boards. No existing table is changed.

`--contract space-openings` installs a second contract with it, `sqlite-organization-visitor-options-v1`: a single table, for [visitors under required sign-in and the duration of their links](#open-visitors-under-required-sign-in). Installing it opens nothing. On a database already activated before this addition, running the command again installs only what is missing.

Finally, it installs a third contract, `sqlite-space-openings-v1`: four tables, for [workspaces to join](#let-people-join-a-workspace) and the notifications that each person turns off. Installing it makes no workspace visible and turns off no notification. It adds three notifications to the bell: first entry into one of your boards, arrival through your invitation, facilitation handed to you.

`--contract application-administration` installs these three contracts and [general administration](administration-generale.md), for the whole installation.

## Activate

It is up to the operator to decide on it and to run it.

1. [Back up](postgresql.md#back-up-and-restore), and try it on a copy first. The rollback image must know these contracts: an older image refuses the database.
2. Stop Canevif.
3. Install the three contracts, with the account that owns the schema. With Compose:

```sh
docker compose run --rm --no-deps schema node server/postgres/manage.mjs migrate --contract space-openings
```

4. Restart. In **Administration › Members**, a person’s menu offers “Make administrator”.

Run again, the command installs only what is missing. It does not back up the database and never removes a contract.

Once the contract is active, the server requires the `X-Canevif-Account` header on administration writes, and the displayed access (`expectedRole`) to change a role in a room. The interface always sends them; a homemade script must add them.

## Deactivate a member

In **Administration › Members**, “Deactivate” removes all the person’s access to the workspace and keeps what is needed to give it back. Their boards stay theirs: the others keep their access to them, the person no longer opens them. The “Deactivated” tab lets you reactivate the person or decline their request; after a refusal, they wait seven days before asking again.

- An account managed by the directory is suspended in the directory.
- To remove a deactivated person for good, reactivate them, then remove them: it is the removal that transfers their boards.
- A deactivated administrator leaves their invitation links valid. Revoke them in the “Invitations” tab if needed.
- In a workspace, one person makes at most 500 appointments, conversions, removals, deactivations and reactivations per 24 hours, and all members except the owner 2,000 together. Beyond that, the server refuses and explains it; each person keeps 50 actions, even when others have filled the shared limit. Removals are counted even without this contract. Leaving a workspace is never refused for this reason, but after five departures in the day the same person waits until the next day to come back to it.

## Invite a person from outside the team

“Invite” offers “Member” or “Guest”. A guest works in the boards of the rooms opened to them. They do not create, duplicate or receive any board of the workspace, do not invite anyone, do not open boards accessible to the whole workspace and do not download a board’s reimportable archive. They can copy content that they read: only a classification level that restricts copying prevents them.

In **Administration › Members**, ⋮ converts a member to a guest, or the reverse. A person who owns a board of the workspace transfers it first; an account managed by the directory stays a member.

## Close files to guests

**Administration › Sharing and visitors › Files open to guests**: all, all except certain types, only certain types, or none. A closed file keeps its name in the list; a guest cannot open it, download it, see its thumbnail or subtitles, or remove it. The rule also applies to the files they added. A member is never affected, and a visitor by link has access to no file.

- An administrator closes types; only the owner reopens them for guests. An administrator can always convert a guest to a member: the log records it.
- The change applies immediately. A file already downloaded cannot be taken back.
- What is placed on the board stays visible, including pages extracted from a PDF and pasted images. A board cover taken from a PDF shows its first page. To protect it, use classification.
- A ZIP archive can contain any document: also close “ZIP archives” to really close a type.

## Open visitors under required sign-in

When organization sign-in is required, all its visitor links are closed. Three steps open them, in this order:

1. **Operator**: `CANEVIF_VISITOR_LINKS=1` for reading, plus `CANEVIF_VISITOR_CONTRIBUTION=1` for writing, and the activation command above. Consequence: the server accepts requests from people without an account. Personal boards can give a link at once; those of an organization stay closed.
2. **Organization owner**, identity verified: **Administration › Sharing and visitors › Visitors and required sign-in**, then choose the classifications in “Organization visitor links”. Consequence: whoever holds a link enters without going through the identity provider, on this board only.
3. **Board owner**: **Share**, “Anyone else with the link”.

- An administrator reads this setting without being able to change it. Each change is recorded in the log, removes the links already given and closes the visits in progress.
- The approval applies to required sign-in as it stands on that day. Configuring it again, or making it required afterward, closes everything again: the owner gives approval again.
- The approval follows the person who gave it. After a workspace is handed over, it lapses and the new owner gives it in turn. If this person is suspended by the directory, the links given under their approval are removed: when they return, new ones must be created.
- Maximum duration of a link, counted from its creation even if it is extended: seven days as long as no one has changed it; from 1 day to 1 year after that. A visit, for its part, closes after seven days at most: the visitor opens the link again.
- A personal board’s link lasts one year at most.
- An archived board, a classification that is restrictive or removed from the list, a suspended organization owner: the link always closes.

## Let people join a workspace

**Administration › Members › Joining the workspace**, for the owner and administrators: by invitation only (at first), visible on request, or visible and open to join.

- “Visible” means visible to **all accounts of the installation**: workspace name, owner’s name, number of members. With password sign-up open, anyone who creates an account sees it, and enters it if joining is open. `CANEVIF_PASSWORD_REGISTRATION=0` closes this sign-up.
- A workspace with required sign-in appears only to a verified identity.
- Entering gives the member role, with no room. A member can create boards, open those whose link access applies to the whole workspace, and read the address of the people they add to their boards.
- A person who was removed, who was declined, or who was invited and then left must ask. The log is used to find removals that predate this contract; it keeps the last 10,000.
- Limits: 100 pending requests per workspace, 10 recent requests per account, 30 days each. Open joining stops at 150 members and at 50 entries per day. Five visible workspaces per owner. Closing the workspace dismisses all requests at once.

## Replace an owner who has left for good

An owner who is present hands over their workspace themselves. If they have left and can no longer do so, the operator assigns the workspace to an active person who is already a member of it. The command works with or without the contract, with the server running or stopped. Nothing in the application offers it.

```sh
docker compose exec canevif node server/manage-accounts.mjs owner --organization <workspace identifier>
docker compose exec canevif node server/manage-accounts.mjs owner --organization <workspace identifier> --from <former owner> --to <member> --owner-gone
```

The first line shows the owner and the members, with what prevents some of them from receiving the workspace. The second changes the owner. `--owner-gone` attests that the departure has been verified with the organization: do not add it at the mere request of a member.

- Refused: a person who is from outside, a guest, deactivated, suspended by the directory, already the owner of 20 workspaces, or not linked to the provider when required sign-in is active.
- The former owner stays a plain member and keeps their boards. The new one can then remove them and choose who receives the boards.
- The workspace log keeps two lines, “Workspace assigned to another person by general administration or server operations”, without an operator’s name: note elsewhere who decided it.
- A workspace closed at startup reopens without a restart.
- To go back, run the command again with the two people swapped. An administrator who became owner and was then replaced becomes a plain member again.

## Roll back

| Rollback image | Result |
|---|---|
| Knows the contract, guests, closed files and the workspace’s colors | Everything continues. |
| Knows guests, but not closed files | It starts and guests remain guests, but **it reopens all files to them**, and the shares of a guest who is an owner work again. |
| Knows closed files, but not colors | Everything continues; the colors stay in the database, without being offered. |
| Knows the contract, but not guests (`43a657c5` when guests were delivered) | It starts. Administrators and deactivations hold; guests become members again as long as it serves, and closed files are reopened to them. |
| Knows the contract, but not the visitor settings | In classic mode, it starts and closes the links given with these settings. In rolling mode, it refuses to start. |
| Knows the first two contracts, but not workspaces to join (`63cd2828` included) | In classic mode, it starts. In rolling mode, **it refuses to start** as soon as these tables exist. |
| Does not know [general administration](administration-generale.md#roll-back), installed with `--contract application-administration` | In classic mode, it starts, and suspensions hold. In rolling mode, it refuses to start. |
| Earlier, classic mode, no other optional contract (V3 locks, V13 visitors, reaction counters or compensation) | It starts and ignores these tables. |
| Earlier, rolling mode, or another optional contract present | It refuses to start, without writing anything. |

When an earlier image serves the database:

- an administrator becomes a plain member again;
- after a handover, the new owner remains the owner: the role is in the original table;
- no visitor link is more open than before: under required sign-in, all of them close; elsewhere, those given after an organization setting close, and must be given again. This image does not know the chosen maximum duration: a link **created under it** can last seven days. First close the organization’s visitor links if its maximum is shorter. Back on an up-to-date image, these links are removed;
- a long link of a personal board keeps opening until its date, and is removed from **Share**;
- a deactivated person stays out, even with a valid invitation link: the database refuses their entry, and their own boards stay closed to them;
- no workspace is offered, no one enters one without an invitation, and the notifications turned off are sent again. Settings, requests and choices wait for an up-to-date image to return;
- a guest link no longer works, so it lets in no member;
- **a guest who has already entered becomes a member again.** Before this rollback, remove the guests who must not become one. Back on an up-to-date image, they are a guest again, but keep the boards they created in the meantime: they write in them, without being able to share them; the links and tokens they had given for them no longer work as long as they are a guest. If they become a member again, those that have not expired work again: remove them first if needed. Transfer the boards by removing the person, or convert them to a member.

Back on an up-to-date image, administrators, guests and deactivations are unchanged.

No command removes the contract. To get rid of it, restore the backup made before the activation: everything written since is lost.

## Required sign-in through an identity provider

Before a handover, the server checks that the future owner is active and linked to the provider. If the directory suspends them **later**, the workspace closes at the next restart, until they are reactivated; the other workspaces are served. See [A workspace closed at startup](runbook.md#a-workspace-closed-at-startup). Have the workspace handed over before suspending its owner in the directory.
