# Security and privacy policy

**Multi-profile application:** read `docs/engineering/active-profile.md` and `starter.project.json`. The explicit adaptations of the active profile take precedence over Enterprise requirements that are not relevant; the minimum security controls and the approvals remain mandatory. For Codex, follow `docs/engineering/codex.md` for installations, skills and reviews; do not carry out the Claude instructions literally.

Initial target for an Enterprise web application: OWASP ASVS level 2, adjusted to the threat model (higher level if necessary). NIST SSDF for the life cycle, SLSA for the supply chain. Do not claim a certification. Define regulations, jurisdiction, DPA, classification, retention and data residency with the person responsible; this kit does not settle any specific legal obligation.

## Agent and data

Use only synthetic data in development, demos and tests. Code, tickets, documents, dumps, photos, logs, screenshots and metadata can be confidential. Send the AI provider only what the client authorizes; configure retention and the appropriate options. Turn off optional telemetry, memory sharing between projects, unnecessary connectors and unauthorized external integrations. Set boundaries for workspaces and networks. Never make a production token, password, key, real .env file, kubeconfig or real browser session available to the agent. The starter’s Read rules help against mistakes but do not replace isolation and the shell sandbox. The agent does not read a secret to “verify” its value; validate by presence/configuration without disclosure.

## Product

- Authentication through a proven and suitable system; avoid homemade crypto/auth. MFA/SSO, expiration, revocation and session according to risk.
- Check all actions on the server side by role, object, scope and context; negative tests for direct access, escalation, changed identifiers, and tenant separation only if the product needs it. UI filters are not authorizations.
- Input validation/sanitization, parameterized queries, output encoding, suitable CSRF/CORS/CSP, SSRF protection, uploads with limits/scan, rate limiting, TLS, secrets kept out of the repository and logs. Use safe defaults.
- Integrations: dedicated accounts/reduced scopes, webhook signatures if applicable, idempotence, bounded retries, error handling, secret rotation, no unauthorized transfer. Minimal data processing and logs.
- Business integrity: transactions, constraints, concurrency, idempotence and audit of sensitive operations. Export, retention and erasure defined before real data. Audit logs are protected against modification and undue access.

## Vulnerability management

Use the `controls.md` register for objectives, tools, evidence, scope and exceptions. SCA on direct and transitive dependencies, SAST, secrets, artifact/runtime scan, DAST in an authorized environment, permission and invariant tests, SBOM. Critical/high vulnerabilities that are not accepted block promotion; moderate ones are triaged according to exploitability/exposure. Even without a fix: explicit decision, compensating measures and due date. Do not use `ignore-unfixed` as a global mechanism to make alerts disappear.

Define the person responsible and the time allowed for fixes before production. Periodically scan what is deployed and trigger a PR/rebuild/security qualification. An alert is resolved only when the fix or an approved mitigation is actually applied on the instances concerned. If a secret is exposed, immediate revocation/rotation and incident procedure; removing the text from a commit is not enough.
