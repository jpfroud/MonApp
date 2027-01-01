# ADR-0004 — Several facilitators on one board

Status: proposed, applied on the `codex/canevif-suite-v3` branch, to be validated by the owner
Date: 2026-12-22; author: development agent; approver: to be filled in

## Context and constraints

Only the owner facilitates: timer, voting sessions, facilitator locks, participant tools, groups. Mural lets the owner give this role to other members. On 22 December 2026 the owner agreed to add a role and fields, without migrating real data.

The update from one image to another compares the exact SQLite schema. `board_members.role` accepts only four values. The trigger for the workshop tools knows only the owner.

## Options and trade-offs

- **A fifth role value, or a dedicated table**: the clearest, with cascading deletion. But it needs an explicit migration and a transition image, and it ends the simple rollback to the previous prerelease.
- **A mark in the member’s write scope**: same lifetime as the permission to edit. But changing this value would cause the appointed person’s changes in progress to be refused, and a role hidden in an identifier is hard to review.
- **A JSON record in `board_activities`**: the table for facilitation, already used this way by ADR-0003. No schema change. It must be excluded from the lists of activities, and the lifetime of the role must be protected by our own code.

## Decision

1. A closed row, with a negative rank, carries `settings = { "voting": false, "facilitation": … }`. `server/facilitation.mjs` is the only one that reads and writes it. The lists of activities and voting sessions already ignore it.
2. **Being a facilitator means being the owner, or an appointed editor.** The appointment keeps the SHA-256 digest of the member’s write scope at that moment. A scope is destroyed as soon as the person loses the permission to edit; the appointment falls with it, whatever image is in service. It also falls when access given directly to the person is withdrawn, even if a group maintains the permission to edit. Transferring the board withdraws the role from the two people concerned and leaves it to the others. The record keeps the number of the last known transfer: after a transfer made by a previous version, which does not update it, no appointment is valid any more, even if the board goes back to its first owner.
3. **Commands reserved for facilitators**, the rule in Mural’s public help applied command by command: timer and its shared control, voting sessions and questions, participant tools, facilitator lock, breakout groups, private mode, summon, hold the group’s view, hide participants’ cursors, laser, changes to the outline and to the order of the presented areas. Still open according to role: present, activities, offer one’s view, follow, react, vote, read the results. An editor therefore loses four commands they had: private mode, summon, laser and outline. Each one depends on a separate check.
4. Only the owner appoints and withdraws. A facilitator does not share, sees no email address, reads no private text, and neither archives nor transfers. A visitor cannot be one.
5. Each command checks the role in its own transaction, never from a value kept in memory or sent by the page.
6. The trigger for the tools stays in place. For a write allowed beyond its three cells, the server suspends the board’s limit around a single insert, in the same transaction, and always restores it.
7. The role is announced by `facilitator` in the list of members and by a flag in the `snapshot` message. Without it, the interface behaves as before.

## Consequences and remaining risks

- A database administrator can change the record, like any other row.
- In the `856a63a` image, the record appears among the activities under the name “Facilitation settings”: last activity shown if the board has no other, otherwise at the end of the history. It has no effect there, but its settings reach the members: identifiers, digests and hidden tools, no secrets.
- As long as the table contains only such records, SQLite may give an ordinary activity a zero or negative rank. The order stays correct; only the content says what a row is, never its rank.
- After a rollback to the previous prerelease, only the owner can remove the locks set by a facilitator.
- A facilitator can disrupt a workshop: hide the tools, stop the timer or a voting session, set locks that the owner will have to remove before archiving. The owner withdraws the role from them in one action.
- **To be validated by the owner**: a facilitator can close a voting session from the first ballot, and so let a choice be guessed, and can end someone else’s private round, and so reveal everyone’s notes. Mural opens the same commands.
- A private round opened before the update by a person who is not a facilitator can no longer be ended by that person, unless they had left this option to everyone: the owner or a facilitator ends it.

## Validation and rollback

Negative tests by command and by role, permission withdrawn during the action, two simultaneous facilitators, schema compared byte for byte, previous image run on data written by the new one, then back. Results in the [sheet for batch 14](../../specs/018-experience-mural/lots/14-droits-animation.md).

To roll back: put the previous image back, with no action on the database. To withdraw the role everywhere, delete the `board_activities` rows whose `settings` contains a `facilitation` object, never by their rank: `DELETE FROM board_activities WHERE json_type(settings, '$.facilitation') = 'object'`.

## Links

[Sheet for batch 14](../../specs/018-experience-mural/lots/14-droits-animation.md) · [ADR-0003](0003-votes-sur-les-objets.md) · [Threats](../security/threat-model.md)
