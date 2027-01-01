# ADR-0001 — Adopting the Enterprise profile

The change of profile was accepted at the user’s request on 2026-11-29.

## Context and constraints

Canevif was generated with the Production profile for Codex. The project is at the scoping stage.
The starter records a change of profile in an ADR and applies the rules of the active profile.

## Options and trade-offs

- Production applies the Enterprise formalities when the risk justifies them.
- Enterprise requires, from the scoping stage, the complete specification and traceability cycle, the
  register of controls, service and recovery objectives, and a dedicated security review
  for sensitive changes. These requirements add validation and operations work.

## Decision and reasons

Adopt Enterprise for Canevif at the user’s request. The active profile is recorded
in `starter.project.json`, and the Spec Kit constitution includes the matching requirements.

## Consequences, risks and compensating measures

GStack routing in Codex on native Windows remains advisory. Scoping can move forward.
Before business development starts, the person responsible must explicitly accept this limit.
CI, the sandbox and the permissions of the remote repository will have to be checked separately.

## Validation and rollback

The structure check verifies that the configuration and the active profile are consistent.
Going back to Production requires an approved decision, and the constitution and the
profile must be aligned with that decision. The protections required by the risk continue to apply.

[Starter profiles](../engineering/profiles.md) · [Codex integration](../engineering/codex.md)
