# Production release checklist

**Multi-profile application:** read `docs/engineering/active-profile.md` and `starter.project.json`. The explicit adaptations of the active profile take precedence over Enterprise requirements that are not relevant; the minimum security controls and the approvals remain mandatory. For Codex, follow `docs/engineering/codex.md` for installations, skills and reviews; do not carry out the Claude instructions literally.

Version / SHA / digest: to be defined. Environment, date, person responsible and approver: to be defined.

- [ ] Release scope validated; release notes, migration and compatibility documented.
- [ ] CI Success actually blocking, full checks successful for the commit/artifact; SBOM, provenance, scans and evidence kept.
- [ ] No unaccepted high/critical vulnerabilities according to the defined tools and scopes; exceptions still valid; risks without a patch addressed.
- [ ] Preproduction tests the same artifact as production, synthetic data; critical journeys, permissions, authorized DAST, accessibility, applicable perf/SLO validated.
- [ ] Authentication, access, secrets, egress, TLS and permissions compliant; no unauthorized third-party service.
- [ ] Backup/restore actually tested if there is data; migration rehearsed and rollback compatible with the data.
- [ ] Runbook, alerts, maintenance responsibility, periodic scans and incident channel operational.
- [ ] Explicit human authorization for production (date, identity and version); no AI self-approval.
- [ ] After deployment: smoke test, health, logs, actual version/digest, alerts and risk verification; rollback if criteria are not met.

No item is deemed validated by the presence of this file.
