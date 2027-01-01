# ADR-0006 — One administration for the whole installation

Status: proposed, applied on the `codex/canevif-suite-v3` branch, off by default, to be validated by the owner
Date: 2026-12-23; author: development agent; approver: to be filled in

## Context and constraints

No role went beyond one workspace ([ADR-0005](0005-administrateurs-espace.md)). Opening a visitor link required scattered settings, and suspending an account without a directory was impossible. The published images compare the exact schema in rolling mode.

## Options and trade-offs

- **An environment variable that lists email addresses**: simple, but no log, no settings, no suspension, and a restart for every change.
- **A role above all workspaces**: would open everyone’s boards. Refused.
- **A separate optional contract, a role without access to content**: chosen.

## Decision

1. Only operations appoints, with a command on the server. No route gives the role.
2. The role reads only numbers about the boards. It can neither give itself a workspace nor open what an owner closes.
3. The visitor rule is a maximum added to the existing conditions, read again each time a link is used.
4. Triggers enforce suspensions, the mode and the lifetime of links under an earlier image.
5. The contract is installed with a separate option, `--application`. If incomplete, it refuses startup; `--repair` puts it back in order.

## Consequences

Four tables and five triggers, to be taken over by the migration in batch 44. Instructions and rollback: [general administration](../operations/administration-generale.md). Risks: TM-079.
