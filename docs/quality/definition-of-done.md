# Definition of Done — Enterprise

**Multi-profile application:** read `docs/engineering/active-profile.md` and `starter.project.json`. The explicit adaptations of the active profile take precedence over Enterprise requirements that are not relevant; the minimum security controls and the approvals remain mandatory. For Codex, follow `docs/engineering/codex.md` for installations, skills and reviews; do not carry out the Claude instructions literally.

For each significant change:

- [ ] Applicable spec/acceptance and business decision identified; no blocking unknown; non-goals respected.
- [ ] Proportionate code, architecture and server-side permissions respected; change documented; ADR if the decision is structural.
- [ ] Suitable unit/integration tests, negative cases and regression; E2E for the modified journeys; no unjustified reduction in protection.
- [ ] GStack review and independent review according to risk; real QA if applicable; blocking findings fixed or exception approved by a human.
- [ ] Full CI on the PR’s SHA, scans, build and required aggregate successful; reports available to consult; no unapproved or expired exception.
- [ ] Migrations/configuration/observability and procedures adapted; no secret or real client data; documentation and plan updated.
- [ ] Result demonstrated, tests/evidence listed, residual risks explicit. Human approvals when required. A PR that is ready is not a production release.

Tick only on evidence. An out-of-scope box requires a justification; human validation is never filled in by an agent. For production, also use release-checklist.md.
