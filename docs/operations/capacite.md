# What an instance can handle

Measurements of 23 December 2026. **They do not count as a measurement on the owner’s OpenShift**: session container, 4 Intel Xeon processors at 2.30 GHz, 16 GiB, Node 24.24, local disk whose `fsync` takes 0.16 ms (median). The server, the measuring client and the database share this machine. No network or router between them.

> Measured on SQLite, which Canevif no longer uses. On PostgreSQL, a confirmation with 120 editors takes 0.1 to 0.2 s ([details](postgresql.md)); the number of people connected at the same time is [measured again below](#one-pod-on-postgresql), the rest is still to be measured.

## Run it again

`tests/postgres/with.sh bash` opens a terminal with a throwaway PostgreSQL, where `/tmp/organisation` refers to a database:

```bash
node scripts/organization-fixture.mjs --database /tmp/organisation --accounts 45000 --boards 200000
node scripts/load-organization.mjs --database /tmp/organisation --repeats 6
node scripts/load-organization-live.mjs --database /tmp/organisation --people 1000,2000,4000
```

The database is made up. The measurements add sessions and writes to it: never target a real database. A real database keeps many more writes per board; this one keeps only one, with eight sticky notes per board.

## Reads, before the fix

Median duration, then worst wait of another person at the same moment. The server has only one thread: a slow read delays everyone.

| Read | 5,000 accounts, 20,000 boards | 45,000 accounts, 200,000 boards |
|---|---|---|
| Home, list of boards (busiest account) | 5 ms · 6 ms | 5 ms · 5 ms |
| Open a board with eight sticky notes | 3 ms · 4 ms | 3 ms · 4 ms |
| Share, choose a person | 2 ms · 4 ms | 2 ms · 3 ms |
| Administration, members of a workspace | 4 ms · 4 ms | 5 ms · 7 ms |
| **Search, common word** | 23 to 48 ms · 49 ms | **426 to 581 ms · 749 ms** |
| **Search, start of a word** | 23 to 46 ms · 48 ms | **321 to 611 ms · 631 ms** |
| Search, word not found | 2 ms · 2 ms | 1 to 3 ms · 3 ms |
| **Directory, first page of 100 accounts** | 8 ms · 8 ms | **119 ms · 122 ms** |
| **Directory, last page** | 11 ms · 11 ms | **188 ms · 214 ms** |
| **Directory, find an email address** | 8 ms · 6 ms | **135 ms · 142 ms** |

Startup: 0.2 s and 0.7 s. Database: 283 MiB and 2.1 GiB.

### After the fix, same machine, same database

| Read | 5,000 accounts | 45,000 accounts |
|---|---|---|
| Search, common word | 5 to 6 ms · 7 ms | 20 to 32 ms · 32 ms |
| Search, two common words | 5 to 6 ms · 6 ms | 24 to 34 ms · 36 ms |
| Directory, first and last page | 3 ms · 4 ms | 6 to 8 ms · 9 ms |
| Directory, find an email address | 1 ms · 2 ms | 1 ms · 1 ms |

Search first filters on the person’s documents. An account with access to 180,000 texts, an extreme case, waits 0.12 s instead of 0.04 s.

## Directory and morning sign-ins

Database of 45,000 accounts, traffic limits active. “Others”: p95 wait, then maximum wait, of another person during the step.

| Step | Rate | Others |
|---|---|---|
| Import of 2,000 accounts, eight requests at a time | 1,000 accounts/s | 12 ms · 36 ms |
| Complete rerun of the same accounts | 4,600/s | 5 ms · 12 ms |
| 100 groups of 60 people, eight requests at a time | 280/s | **135 ms · 191 ms** |
| Group of 2,000 people, one request at a time | 18/s | 57 ms · 62 ms |
| 500 SSO sign-ins with the home page, twenty at a time | 114/s | 62 ms · 85 ms |

The 500 sign-ins expected in five minutes therefore fit easily. The test provider signs its tokens inside the server’s own process: a real provider takes that load off the server, but adds its own delay.

**Traffic limit.** One network address can start 510 SSO sign-ins in five minutes (60 previously). The local password keeps its limits: 500 attempts per network address and 12 per account. Linking a local account to SSO stays at 60. Behind the OpenShift router, without `CANEVIF_TRUSTED_PROXY_IPS`, the whole organization counts as a single address: set this parameter. At most 1,024 sign-ins can wait for the provider at the same time, for the whole installation: a single address cannot fill these slots, two hostile addresses can do so in two windows.

## People connected at the same time

Different boards, five people per board, database of 45,000 accounts, 12 s per level. “Confirmation”: time between sending an action and its durable confirmation (p95).

| Profile | People | Writes/s | Confirmation p95 | Other read p95 | Processor | Memory |
|---|---|---|---|---|---|---|
| Ordinary | 1,000 | 200 | 14 ms | 12 ms | 0.42 | 214 MiB |
| Ordinary | 2,000 | 400 | 126 ms | 416 ms | 0.78 | 289 MiB |
| Ordinary | 4,000 | 800 | 161 ms | 707 ms | 0.91 | 354 MiB |
| Ordinary | 6,000 | 1,200 requested | **4,429 ms** | 15,170 ms | 0.86 | 446 MiB |
| Sustained | 250 | 500 | 12 ms | 10 ms | 0.58 | 195 MiB |
| Sustained | 500 | 1,000 | 185 ms | 413 ms | 0.86 | 206 MiB |
| Sustained | 1,000 | 2,000 requested | **5,938 ms** | 14,542 ms | 0.87 | 264 MiB |

- **Ordinary**, an assumption to be confirmed: one write every five seconds and two cursor positions per second, per connected person.
- **Sustained**: two writes and ten positions per second without a pause, the rate of `scripts/load.mjs`.

An instance saturates at around **1,000 writes per second**, all people combined. With the ordinary profile, it is comfortable at 1,000 connected people; other reads already wait 0.4 s at 2,000; it collapses between 4,000 and 6,000. Only one thread is busy: a second processor changes almost nothing. A slower disk lowers this ceiling.

**Beyond 1,000 to 2,000 people connected at the same time, a single instance is no longer enough**, according to the ordinary usage assumed here. What is then needed comes under [service on several pods](../../specs/018-experience-mural/lots/44-plusieurs-pods.md). Before settling on a figure for OpenShift, run these measurements again on its storage: the disk’s write time counts as much as the processor.

## One pod on PostgreSQL

Measured on 25 December 2026: a single Canevif with three desks, “ordinary” profile, four cores shared between Canevif, PostgreSQL and the test bench. One short run per level: orders of magnitude, not a guaranteed capacity.

| People | Confirmation p95 | Other read p95 | Processor | Memory |
|---|---|---|---|---|
| 500 | 18 ms | 13 ms | 0.43 | 324 MiB |
| 750 | 25 ms | 20 ms | 0.53 | 384 MiB |
| 1,000 | 128 ms | 101 ms | 0.60 | 446 MiB |
| 1,500 | **2,264 ms** | 10,654 ms | 0.56 | 452 MiB, 98 requests without a response |

A pod is comfortable up to about 750 people and saturates between 1,000 and 1,500. **When overloaded, it does not consume more**: it waits for its database. This is why adding pods is triggered at 0.4 core, and not at a high share of a core. [Sizing](plusieurs-pods.md#sizing-in-service)

## Several pods on PostgreSQL

Measured on 25 December 2026, with 3,000 accounts, 6,000 boards, five people per board and the same “ordinary” profile. **Four cores carry everything**: the pods, PostgreSQL and the test bench. One 12 s run per level: orders of magnitude.

| Pods | People | Writes/s | Confirmation median · p95 | Other read p95 | Cores used out of 4 |
|---|---|---|---|---|---|
| 1 | 750 | 150 | 11 · 32 ms | 25 ms | 1.2 |
| 1 | 1,000 | 200 | 16 to 199 · 115 to 454 ms | 82 to 1,613 ms | 1.3 |
| 1 | 1,500 | 300 requested | **1,449 · 4,161 ms** | 13,117 ms, 381 writes without a response | 1.3 |
| 2 | 1,000 | 200 | 23 · 82 ms | 27 ms | 2.3 |
| 2 | 1,500 | 300 | 253 · 850 ms | 141 ms | 2.4 |
| 4 | 1,000 | 200 | 13 · 50 ms | 21 ms | 2.7 |
| 4 | 1,500 | 300 | 29 · 141 ms | 32 ms | 3.3 |
| 4 | 2,000 | 400 | 90 · 379 ms | 84 ms | **3.7** |
| 8 | 1,000 | 200 | 9 · 29 ms | 11 ms | 2.9 |
| 8 | 2,000 | 400 | 163 · 474 ms | 185 ms | **4.0** |

**What is measured.**

- Count on **500 people comfortably per pod**, 750 at most. At 1,000 on a single pod, the result changes from one run to the next.
- At 1,500 people, one pod collapses; two save everything, slowly; four keep up. At 4 and 8 pods, it is this machine that lacks cores, not Canevif: 8 pods do no better than 4 at 2,000 people.
- PostgreSQL takes about 0.45 core at 200 writes per second and 0.6 at 300, that is 2 ms per write. The test disk is in memory: a real disk is slower.
- When a pod is clearly busier, it hands over one board every 10 s: its pages reconnect and resend what was waiting. The test bench counts these closures; it saw up to 35 pages out of 2,000, without reconnecting them itself.

**What is extrapolated, never measured.** 11 pods, the most that can be served today while keeping room to update, would carry about **5,500 people at the same time**, that is 1,100 writes per second. This would take roughly eleven times 0.6 core for Canevif and two to three cores for PostgreSQL, on a disk that keeps up. For 45,000 people, this is enough if one in eight is connected at the same moment. **To be checked on the cluster**, with real usage.

### How many pods

The schema allows 64. **Canevif stops at 16**, updates included, as long as operations do not set `CANEVIF_PODS_MAX`: 5 remain free for an update, so 11 serve at most, 10 in the setting provided. The trials and measurements go up to 8 complete pods; at 20, only the entry of the pods, their lease and one write were tried.

| Pods | Connections to PostgreSQL at worst | Requests when idle |
|---|---|---|
| 16 | 256, 250 set for 15 pods at most together | about 75 small requests per second |
| 32 | 512 | about 150 |
| 64 | 1,024: a connection pooler becomes necessary | about 290 |

When idle, a pod makes 4.5 to 5.5 small requests per second, measured at 4 then at 20 pods: one more pod does not give the others any extra work. **Connections are the limit**, then PostgreSQL itself, the only one that writes. [Raise the limit](plusieurs-pods.md#serve-more-than-11-pods).
