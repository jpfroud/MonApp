# Rigor profiles
The profile is chosen at creation and recorded in starter.project.json. The active-profile.md file is generated from the matching profile below. Changing an existing profile requires an ADR and explicit agreement; this launcher never modifies an existing project.

| Control | Light | Production | Enterprise |
|---|---|---|---|
| GStack, Git, locked versions, CI, SCA, secrets, critical tests | Mandatory | Mandatory | Mandatory |
| Spec Kit | Short specification for a significant change | SDD cycle for significant features | Complete SDD cycle and traceability |
| Independent review | High risk | Significant changes | Significant changes + dedicated security |
| E2E | Critical journeys | Critical + errors | Critical, permissions, integrity, concurrency |
| SAST, SBOM, provenance, periodic scans | According to risk and artifact | SAST, SBOM and periodic scans; suitable provenance | SAST, SBOM, provenance, authorized DAST according to surface |
| Operations | Suitable minimum | Pre-production, rollback, backup if there is data | Separation, SLO/RTO/RPO, restore, audit and alerts |
| Production approval | Mandatory | Mandatory | Mandatory |

An exposed, sensitive or critical product requires the appropriate controls whatever the profile; do not use Light to get around security. If the risk exceeds the profile, recommend moving up a profile and ask for agreement. No profile guarantees zero CVEs.
