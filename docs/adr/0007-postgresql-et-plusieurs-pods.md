# ADR-0007 — PostgreSQL and several pods: an open board belongs to one pod

Status: accepted. The owner gave their approval on 24 December 2026, in writing: « je donne bien sûr mon accord pour PostgreSQL dès maintenant » (“of course I give my approval for PostgreSQL right now”). The lease is chosen. The loss and recovery durations remain assumptions
Date: 2026-12-24; author: development agent; approver: project owner

> **Done**: PostgreSQL is the service’s only database (step B2). Earlier SQLite databases are not migrated. The lease and several pods are still to do (step D).

## Context and constraints

Canevif fits in one process and one SQLite file. The owner asks for PostgreSQL in its own pod, pods added or removed during use, and updates without interruption. Target to be confirmed: 3,000 people connected, 500 boards open, 120 editors on one board. No confirmed change must be lost.

## Options and trade-offs

- **A. Channel.** Any pod serves any board; the pods announce their writes to each other.
- **B. Lease.** An open board belongs to one pod, for a few seconds at a time, renewed. The other pods relay to it the connections and requests for that board.

In both cases, the board’s row is locked during the write, and one receipt per operation prevents duplicates.

Measurements on a [mock-up](../../specs/018-experience-mural/lots/44-maquette/README.md): real PostgreSQL 16, 120 editors, 240 writes and 1,200 cursor positions per second, 4 processors shared with the test bench. **They do not count as measurements on the owner’s OpenShift.**

| Trial | A. Channel | B. Lease |
|---|---|---|
| Confirmation in steady state, p95 | 18 ms | 20 ms |
| Pod killed | half of the people, 0.3 s | the whole board, 0.4 s; 4.1 s if it has to wait for the lease to end |
| Pod frozen for 7 s | its 81 to 91 people out of 117, max confirmation 3.8 s | the whole board, max confirmation 5.7 s |
| One pod cut off from the database | it closes its connections in 3.6 s | in 4.9 s at most |
| Database stopped abruptly for 2 s | nobody disconnected, max confirmation 2.4 s | same, 2.3 s |
| Permission withdrawn or account suspended from another pod | tabs closed in 12 ms at most | in 9 ms at most |
| Rolling update of two pods | max recovery 0.35 s | max recovery 0.38 s |
| Pod added, 60 boards, 1,500 writes/s | takes only new connections | takes only new boards; handing some over relieves the others, 0.4 s of recovery |
| Same load, 3 pods | p95 54 ms, PostgreSQL 2.1 cores | p95 30 ms, PostgreSQL 1.4 cores |
| Confirmed operations lost | 0 out of 21,343 | 0 out of 43,494 |

The check itself is put to the test: a confirmation sent before the save makes it report 6 losses, and removing one of the lease’s protections makes it fail.

## Proposed decision

**B, the lease, with a small channel** for what goes beyond one board: permissions, sessions, accounts, notifications.

A copes better with the loss of a pod, and can spread a giant board. B wins because the workshop lives in memory: presentation, breakout groups, private round, laser, following, calls, that is more than 200 uses of the room’s state. A would require spreading each of them across pods. B keeps them in a single process and puts less load on the database. In return, **a board never goes beyond one process**.

1. **The board’s lock and the receipt protect the log**; they are enough even without a lease. The lease number, checked in the same transaction, stops a former pod from continuing to write.
2. A 5 s lease, renewed every 1.5 s, given back on shutdown, taken over at once if the pod refuses the connection. **A pod with no answer from the database for 5 s closes its rooms by itself.** A transaction opened by a frozen pod is cut off by PostgreSQL after 2 s.
3. A loaded pod hands over boards to an added pod. Without this, adding a pod brings no relief for what is already open.
4. Voting, timer, presentation and private round are saved in PostgreSQL; the next pod takes them over. Cursors and laser may be lost.
5. An announcement is only a hint. Each pod reads permissions and revisions again every 2 s: if the announcement is lost, a silent tab closes in about 2 s, or at the 5 s deadline if the database no longer answers.
6. Membership, account and session are read with a shared lock (`FOR SHARE`) in the write transaction: after the response to the withdrawal, no more writes. Tested for a permission and an account, not yet for a session or SSO.
7. Announcements are sent outside the write transactions: inside them, the database throughput drops from 14,900 to 4,700 transactions per second.
8. The relay between pods uses an internal port, closed to the Route, with authentication between pods. The board’s pod checks the session again itself.
9. In the end, a single database: PostgreSQL. Small installations get it in `compose.yaml`. Two dialects maintained forever would cost more.
10. **The schema is extended while the service runs: add, then remove two versions later.** Two neighboring versions always serve the same database. A step adds only what the previous version can ignore; what is no longer used is removed two versions later, with the service stopped. Exact rules: [changing the schema](../operations/postgresql.md#change-the-schema).

## What can make everything fail

1. **Chatty transactions.** Moving a sticky note makes 16 SQL calls; a batch of 200 makes 1,412. SQLite answers in 2 µs, PostgreSQL in 110 µs on the same machine, without a network. With 14 calls per action and 1 ms per call, the mock-up drops to **40 to 45 writes per second out of 240 requested**. With the calls grouped, it sustains the 240. They must be grouped **before** switching over.
2. **Waits in the middle of a rule.** The code checks, writes and broadcasts with nothing getting in between, and keeps the transaction’s state in variables shared by the whole process. With waits, two boards would get mixed up. Remedy: a context specific to each transaction, and one queue per board.
3. **Rules across boards** (last owner, quotas, admissions) rely on a single writer. Outside a board: `SERIALIZABLE` transactions replayed in case of conflict.
4. **The 135 triggers**, which carry permission rules, have to be rewritten by hand.
5. **Permissions read again for each recipient** when company sign-in is required: 120 reads per message.
6. **An HTTP write without a receipt.** If the connection drops during `COMMIT`, replaying may write twice: every route has to be checked.
7. **Parallel work.** These slices touch almost the whole server: no other server batch at the same time.

## Migration, backup and rollback

- **Migration**: service stopped, SQLite backup verified, copy table by table, then comparison of counts, digests and revisions. A text containing a null character, which PostgreSQL refuses, stops the migration and is reported. Duration to be measured on the 2.1 GiB test database.
- **Backup**: daily `pg_dump` outside the volume, with the restore replayed. It loses up to one day of writes; continuous archiving of the logs reduces this loss and depends on operations. RPO and RTO are to be set by the owner.
- **Working assumptions, to be confirmed by the owner**: no confirmed operation lost if a pod goes down; daily backup plus continuous log, so a few minutes of loss at worst if the database is destroyed; recovery in less than one hour.
- **Rollback**: the original SQLite file stays intact. As long as nobody has written anything, restarting the old image is enough. After that, a tool copies PostgreSQL back to SQLite, tested by a round trip with no differences. It stays available for one version after the switch; beyond that, there is no rollback.
- **Limit**: a single PostgreSQL pod remains a point of interruption, and its own update interrupts writes.

## Validation

The owner chooses between A and B, accepts the end of SQLite, and sets RPO and RTO. Slice 2 then decides whether to continue: if the test suite does not pass on PostgreSQL, the batch stops and SQLite stays.

[Sheet and slices](../../specs/018-experience-mural/lots/44-plusieurs-pods.md) · [Capacity of one instance](../operations/capacite.md) · [ADR-0002](0002-architecture-tableau-local.md), which this one will replace for storage
