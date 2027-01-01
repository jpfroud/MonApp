# Agentic development cycle

**Multi-profile application:** read `docs/engineering/active-profile.md` and `starter.project.json`. The explicit adaptations of the active profile prevail over Enterprise requirements that are not relevant; the minimum security controls and the approvals remain mandatory. For Codex, follow `docs/engineering/codex.md` for installations, skills and reviews; do not execute the Claude instructions literally.

## Responsibilities (no duplication of tools)

- GStack: initial discussion, architecture/design reviews, investigation, code review, real QA, delivery preparation. Native router at each prompt, with explicit selection of skills when necessary. It may generate local artifacts: integrate the validated conclusions into the repository’s docs/specs and do not maintain two truths. Skills may change names; use the installed list.
- Spec Kit: constitution, requirements and clarifications, technical plan, acceptance criteria, task list and convergence. The documented command mode for Claude Code is `/speckit-...` and for Codex `$speckit-...` (adapt to the installed skills). The commands are in the chat, not the terminal. A GStack plan does not replace the spec.
- Claude Code: implements in small slices with tests. Independent, read-only reviewer agent and security agent; the developer does not validate their own work. The AI may propose the results, the person responsible validates the business decisions and the risks.
- CI/CD: mechanical arbiter, checks independent of the AI’s statements. Hooks provide the context; they are not enough to prevent every bad action.

## 0. Initialization (once)

Validated bootstrap → business description → GStack office-hours (scoping) → validated brief. Identify users, measurable objectives, data, constraints, integrations, non-goals. Compare build / buy / reuse to avoid needless re-creation. Distinguish confirmed, assumption, proposal and open question. Write the general architecture and the structuring ADRs (stack, authentication, data, deployment). Do not select hosting or a paid provider without agreement. Validate the first increment and its criteria. Define the environments, non-functional requirements and threat model. The agent prepares the verification commands and the real CI before the first executable increment; do not leave a security debt at the start.

## 1. Loop for a structuring feature

| Step | Tool / result | Gate |
|---|---|---|
| Specify | `/speckit-specify`, Given/When/Then criteria, IDs, non-goals | Need understood |
| Clarify | `/speckit-clarify`, rules and examples with figures, edge cases | No blocking unknown |
| Plan | `/speckit-plan` + GStack plan-eng-review (design if UX) | Validate the risky choices and ADRs |
| Prepare | `/speckit-checklist` → `/speckit-tasks` → `/speckit-analyze` | Consistency, testable criteria; checklists approved according to responsibilities |
| Build | `/speckit-implement` one slice at a time; associated tests and docs | Fast check at each slice |
| Converge | `/speckit-converge`; correct the gaps | Criteria actually demonstrated |
| Review | GStack review + enterprise-reviewer, security-reviewer according to risk | Blocking findings resolved, human review of sensitive changes |
| QA | GStack qa/qa-only + Playwright or equivalent automation | Main journeys, permissions, errors, real rendering |
| PR | CI Success, review, evidence of quality, approvals | No merge without active rules |
| Deliver | GStack ship if explicitly requested, artifact verification, pre-production, prod approval | See release checklist |

GStack conclusions that change a requirement are carried over into the spec and its tests after validation. The Spec Kit commands are separate steps, with the results read between them. No generation of the whole application in a single run. Tasks may be parallelized only when the interfaces are stabilized; a single writer per branch/file, isolated worktrees, integration with tests. Respect the state of Spec Kit’s active feature.

## 2. Variants

- For a bug, reproduce it in isolation and diagnose the cause. Write a failing test if possible, apply a limited fix, then check that the test passes and that review and CI validate the change. If the expected behavior changes, update the spec and ask for a decision. Use Spec Kit’s bug extension if it has been chosen and installed.
- Small change without risk: brief plan, targeted tests + complete CI, proportionate review. No exception for auth, data integrity, CI changes, permissions and secrets.
- Dependencies: bot PR, changelog, vulnerabilities and compatibility, normal CI, safe classification; merge authorized according to policy, then new build and promotion. An urgent CVE follows an accelerated but tested path.
- Resuming: `/enterprise-resume`. Update `docs/interne/plan-en-cours.md` before stopping or changing session. New reviewer session with a bounded context (spec, diff, evidence), not the history of self-justification.

## 3. The points where you ask for human agreement

Scoping and first journey; an architecture choice that is hard to reverse; a change of business rule or scope; permissions and sensitive data; security exception; destructive migrations; financial commitment; promotion to production. Ordinary, reversible decisions may be made by the agent and noted. The agent does not grant itself approvals. Important human validations are logged, without inventing a name or a date.

## 4. Progressive harness

Provide the agent with documented, fast commands, an ephemeral test database, synthetic fixtures, a local browser, test logs, E2E reports and health scripts. Architecture/test rules become executable as soon as they are stabilized. If the agent repeats an error, add a test, a lint rule or a deterministic check; update the rules instead of endlessly lengthening the prompts. Any change to a hook, a policy, a CI or a skill requires its own review and a non-bypass test.
