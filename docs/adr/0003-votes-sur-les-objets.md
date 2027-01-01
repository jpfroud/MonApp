# ADR-0003 — Voting on objects without linking a voter to their choice

Status: applied on the `codex/canevif-suite-v3` branch, to be validated by the owner
Date: 2026-12-22; author: development agent; approver: to be filled in

## Context and constraints

The facilitator starts a voting session; each person clicks the objects of their choice. The vote is anonymous to everyone, including the owner. The SQLite schema is frozen: the update from one image to another compares the exact schema.

## Options and trade-offs

- **Dedicated tables**: clearer, but refused by the continuous update.
- **An ordinary activity of type `text`**: no schema change, and transactions and limits already proven. It must be excluded from every read of activities.
- **Ballots without an account**: the server could no longer stop a member from voting twice, or give them back their ballot after a reload.

## Decision

1. A session is a `board_activities` row of type `text` with `settings.voting`. The `server/voting.mjs` module is the only one that reads it; `server/activities.mjs` ignores it and refuses to open an activity during a voting session.
2. A ballot is the list of chosen objects, separated by spaces. The previous image (`856a63a`) reads it as a free-form answer.
3. A dedicated route, `/api/boards/:id/voting`, replaces the `?voting=1` parameter planned earlier. An older server answers 404 and the command stays hidden.
4. During the voting session, a ballot is returned only to its author. The others read only the number of voters. Below three, this number counts only the ballots with at least one object that still exists, like the result: deleting objects does not isolate a ballot without the warning appearing. From three on, it is the number of ballots cast, which is cheaper to read. A person who is voting sends no cursor, no laser and no view.
5. Closing the session writes the totals and erases the ballots in the same transaction. Ties are broken by the object’s identifier, never by order of arrival.
6. **Totals are written and shown from one voter on**, including on the board and in the CSV. With one voter, the result is that person’s choice; with two, each can deduce the other’s. The interface gives a warning in the settings, in the bar before voting, for visitors too, then before ending, even if nobody has voted yet. Owner’s decision, 2026-12-22: it replaces a threshold of three voters, below which nothing was written. A session closed below that threshold keeps `withheld` in its result and still says why it has no totals.
7. A visitor votes through a contribution link. Their identifier depends on the voting session and on their visit, with no recorded link to their notes.
8. A vote cast by a person who later loses access is still counted. Excluding it would make it possible to isolate a ballot by excluding the others.

## Consequences and remaining risks

- Ballots are linked to the account **in the database during the session**. A person who administers the server, or a backup taken at that moment, can read them. After closing, remnants may persist in SQLite’s write log or free pages.
- With one or two voters, the result points to a choice, and the person who ends the session can do so from the first vote. The warning says so; nothing prevents it.
- A voting session opened before this rule promised three voters; its totals now appear from one. End the voting sessions in progress before the update.
- A unanimous vote reveals everyone’s choice. Voters acting together can deduce the last person’s choice.
- A visitor who reopens the link in another browser can vote again.
- Screens update by reading again, every two to three seconds. The load of 2,000 voters has not been measured; the test covers 120 simultaneous votes.

## Validation and rollback

`tests/product/voting*.test.mjs` and `tests/browser/voting.spec.mjs`: permissions, limits, concurrency, anonymity in the API, the export, the live channel, the database and the log.

Before a rollback to the previous image, end the open voting sessions: it would show them as free-form questions, ballots included, without names but with the object identifiers. A session that it closed would have no result; its ballots are erased at the next facilitation action.

## Links

[Plan](../../specs/018-experience-mural/plan.md), choices 5 and 7 · [Batch 06](../../specs/018-experience-mural/lots/06-vote.md) · [Threats](../security/threat-model.md), TM-047
