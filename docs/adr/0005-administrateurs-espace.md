# ADR-0005 — Several administrators for one workspace

Status: proposed, applied on the `codex/canevif-suite-v3` branch, off by default, to be validated by the owner
Date: 2026-12-23; author: development agent; approver: to be filled in

## Context and constraints

Only the owner administers a workspace. Mural allows several people to be put in charge of it. The versions already published rely on a single owner (index `organization_owner`), and `organization_members.role` accepts only `owner` and `member`. The rolling update compares the exact schema.

## Options and trade-offs

- **Several owners**: breaks the index and the rule of the published versions.
- **A third role value in the existing table**: a table to rebuild, and rollback impossible without a migration.
- **A separate table, in an optional contract**: nothing existing changes, and an old image sees a plain member. It needs a single function that brings the two sources together.

## Decision

1. The owner remains unique. `organization_admins` names the administrators, 20 at most, and is erased along with the membership.
2. `createAdministratorRegister` is the only one to answer “does this person administer this workspace?”. A static test refuses any other comparison in the workspace files.
3. Reserved for the owner: lifting a retention hold, opening the workspace to visitors and to activities, lifting a level’s copy restriction, handing over the workspace.
4. **Administrators do not give themselves an advantage**: no role in a room, no group they belong to, no transferred content, no room emptied into a room where they have access. 403 response.
5. Handing over the workspace requires the agreement of the chosen person, within seven days. Everything is checked again on acceptance; the former owner becomes an administrator.
6. The contract groups from the start the tables for points 5, 6, 7, 9 and 10 of batch 18, for a single activation.

## Consequences and remaining risks

- Rule 4 prevents a direct action, not collusion: an administrator can invite a second account of their own, give it access or appoint it administrator. The log keeps each action, in a reserve that other actions do not empty.
- If required sign-in is active, an owner suspended by the directory closes their workspace at the next restart. The rest of the installation is served.
- An earlier image refuses the database in rolling mode.

## Validation and rollback

Two published versions, `21e63d8` and `e45dd7c`, run on a database with and without the contract; see the [sheet for batch 18](../../specs/018-experience-mural/lots/18-administration-avancee.md) and the [operations guide](../operations/administration-avancee.md).
