# Internal documents

Working notes for the people and agents who develop Canevif. Nothing here is needed to use, install or operate it: see the [documentation](../README.md).

**The existing notes are in French and stay in French. Every new document is written in English.** [Language rules](../engineering/langues.md)

| Document (in French) | Content |
|---|---|
| [Pending decisions and tests](en-attente.md) | Options that are off, rules to settle, risks to accept, environments never tried |
| [Functional gaps](ecarts-fonctionnels.md) | What is missing or different compared with Mural |
| [Functional scope](perimetre-fonctionnel.md) | What is covered, deferred or absent |
| [Product brief](brief.md) | Vision, users, constraints and success criteria |
| [Current plan](plan-en-cours.md) | State of the work, and how to resume it |
| [Decision log](decisions.md) | Validated choices, and choices made by agents on their own |
| [Test journal](journal-des-essais.md) | Dated records, version by version |
| [Browser probes](sondes-navigateur.md) | How to measure the browser with several computers on one board |

## The essentials, in English

A summary written on 1 January 2027. The documents above are authoritative.

### Scope

- **Goal**: a self-hosted collaborative whiteboard that someone used to Mural can pick up at once: same functions, same gestures, same places. Name, logo, icons, drawings and texts are original.
- **Covered**, which means delivered and tested automatically, not accepted by a person: canvas and objects, diagrams and mind maps, live collaboration, comments, sharing and visitors, workshops (timer, voting, private mode, presentation), templates, imports and exports, workspaces and rooms, single sign-on, directory and audit log, an optional AI connected by the operator.
- **Deferred or absent**: emails, web image search, previews of Word, Excel and PowerPoint files, third-party integrations, permanent deletion of an account or a board. Calls and screen sharing are delivered but off, never tried with a real relay.

### Structuring decisions

- The server orders and stores every change before confirming it, and checks permissions on every action.
- PostgreSQL is the only database ([ADR 0007](../adr/0007-postgresql-et-plusieurs-pods.md)). One pod is the rule; several pods are a choice of the operator.
- The code is in the public domain under The Unlicense, decided by the owner on 26 December 2026.
- No external service is connected by default, and no text leaves the server without a setting.
- Votes show totals, never names, decided by the owner on 22 December 2026.
- Since 22 December 2026, agents take the recommended choice and record it; the owner has not validated those lines. Merging, publishing, deploying, real data, switching on an option that is off, spending and accepting a risk remain the owner’s decisions.

### Open gaps

- **No person has reviewed the security.** Only AI agents have. [Threat model](../security/threat-model.md)
- **Never tried**: a real OpenShift, a cluster of several real machines, a real Safari or phone, a screen reader, a real identity provider, a real AI model.
- **Accepted vulnerabilities** in the images, until 24 March 2027, or as soon as a fix exists if that comes first: EXC-06 to EXC-11 in the [controls register](../security/controls.md).
- **Risks and rules waiting for the owner**: visitor links, guests and administrators, kept content, general administration. The list is in [Pending decisions and tests](en-attente.md).
- **Moving from Mural**: a single real export tried, without any image, arrow or rotated object.
- **The English** of the interface and of this documentation has not been reviewed by a native speaker.
