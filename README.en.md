<div align="center">

<img src="public/icons/canevif-192.png" width="72" alt="">

# Canevif

**The collaborative whiteboard your team hosts itself.**

[![Checks](https://github.com/jpfroud/canevif/actions/workflows/product.yml/badge.svg?branch=codex/canevif-suite-v3)](https://github.com/jpfroud/canevif/actions/workflows/product.yml)
[![License: Unlicense](https://img.shields.io/badge/license-Unlicense-blue)](LICENSE)

[Try it](#try-it) · [User guide](docs/user-guide.md) · [Documentation (French)](docs/README.md) · [Releases](https://github.com/jpfroud/canevif/releases) · [Français](README.md)

</div>

![A Canevif board: sticky notes sorted by theme, three people with live cursors, and the toolbar](docs/images/tableau.en.png)

## What you do with it

- **Think together.** Sticky notes, shapes, arrows, drawing, images, tables and mind maps on a boundless canvas. Everyone sees the others type.
- **Facilitate.** Timer, voting, private mode, polls and quizzes, and presentations everyone follows.
- **Share.** One permission per person, links for visitors without an account (over HTTPS), comments with mentions.
- **Start fast.** 118 templates; imports from PDF, Excel, Word, PowerPoint, Visio, Draw.io and Mermaid; exports to PNG, PDF, SVG, PowerPoint and CSV.
- **Administer.** Workspaces and rooms, OpenID Connect single sign-on, SCIM directory, audit log. Sign-on and directory are off until configured.
- **Optional.** An OpenAI-compatible AI that you connect yourself. Without that setting, no text leaves the server.

The interface comes in English and French, on computers and phones.

| Vote | Map a process |
|---|---|
| ![Voting results shown on the sticky notes](docs/images/vote.en.png) | ![A process drawn in three swimlanes](docs/images/schema.en.png) |

## Try it

**On Windows**, with Docker Desktop running. Open PowerShell and paste:

```powershell
irm https://github.com/jpfroud/canevif/releases/latest/download/installer.ps1 | iex
```

It downloads the [latest version](https://github.com/jpfroud/canevif/releases/latest), checks its checksum, then asks how to install it: with **Docker**, or with Docker Desktop’s **Kubernetes**, on one or several pods. For Kubernetes, first enable it in Docker Desktop’s settings. If Canevif is already there, it updates it and keeps your data. The address, usually `https://localhost:8443`, is shown at the end. The Windows scripts speak French. [Read the script](scripts/windows/installer.ps1)

**On x86-64 Linux**, with Docker:

```bash
git clone https://github.com/jpfroud/canevif.git canevif && cd canevif && docker compose up --build
```

Canevif opens at <http://127.0.0.1:4173>.

On Windows, the browser warns about an unknown certificate: it is made on your PC. Then create an account. PostgreSQL is included, and your data survives a stop. [Install, update and roll back](docs/operations/installation.md) (in French)

## Deploy

One Kustomize base works everywhere.

1. Push the image to a registry the cluster can read, and create the `canevif` namespace.
2. Copy `kubernetes/exemple/` to `kubernetes/our-site/`, then fill in the image, address and storage. The example targets OpenShift; elsewhere, replace `../overlays/openshift` with `../base` and enable `ingress`.
3. Apply:

```bash
kubectl apply -k kubernetes/our-site    # on OpenShift: oc apply -k
```

The operations guides are in French: [Kubernetes and OpenShift](kubernetes/README.md) · [Several pods](docs/operations/plusieurs-pods.md) · [Back up and restore](docs/operations/postgresql.md) · [Operate](docs/operations/runbook.md)

## How it works

```mermaid
flowchart LR
    N[Browsers] <-->|HTTPS and WebSocket| C[Canevif<br>Node.js 24, one or more pods]
    C <--> P[(PostgreSQL 16)]
    P --> S[(Nightly backup<br>on Kubernetes)]
    C -.-> O[Single sign-on]
    C -.-> I[AI server]
    C -.-> L[LiveKit call relay]
```

The interface uses React and Canvas 2D. The server orders and stores every change before confirming it. Dotted lines are optional services. [Architecture](docs/architecture/overview.md) · [Technical decisions](docs/adr/) (in French)

## Security

The server checks permissions on every action. The image has no shell and runs without an administrator account. CI looks for known vulnerabilities in npm dependencies, secrets and code flaws; the image is scanned when a release is published.

Found a vulnerability? Follow [SECURITY.md](SECURITY.md#english) and do not open a public issue. [Threat model](docs/security/threat-model.md) · [Controls and exceptions](docs/security/controls.md) (in French)

## Known limits and verified environments

**Checked automatically**: user journeys in Chromium, Firefox and WebKit; the server on a real PostgreSQL 16; the image and Docker setup on Linux; manifests accepted by a real Kubernetes API; the scripts on real Windows, with Docker and Kubernetes simulated.

**Checked by hand**: one and several pods on a throwaway Kubernetes, with 120 simulated people and induced failures; update and rollback from the previous version, 1.0.10, with Docker, one pod and several pods, on Linux. One person installed `17b1daa` on Docker Desktop’s Kubernetes, on Windows; nobody has done so with 1.0.11 yet.

**Never tried**: a real OpenShift, a cluster of several real machines (three simulated nodes have been), a real Safari or phone, a screen reader, a real identity provider, a real AI model.

**To do before real use**: a security review by a person, and acceptance of the [remaining risks](docs/security/threat-model.md) by whoever runs the service. Reviews so far were done by AI agents. No native English speaker has reviewed the English translation.

**Known vulnerabilities**: CVE-2026-146838, high, in the image’s C library, with no Debian fix. The files that contain it are removed from the image. [Details and deadline](docs/security/controls.md) (in French). The system of the PostgreSQL image, made by a third party, still has 18, one of them critical, that its publisher has not fixed yet. An AI agent read them one by one ([17](specs/018-experience-mural/lots/87-postgresql-16-16.md), then [`vim`](specs/018-experience-mural/lots/100-version-1-0-3.md#faille-cve-2026-155333-vim-de-limage-postgresql)) and found no path through Canevif. The project owner accepts them for versions 1.0.x, until 24 March 2027 or until a fixed image exists.

**Good to know**: an [x86-64-v3](docs/operations/postgresql.md#processeur-nécessaire) processor is required (Intel Core since 2013, AMD since 2015, with AVX2), so no Apple Silicon or ARM; no automatic PostgreSQL failover; group calls need a single pod; no email is sent; uploaded files are not scanned for viruses.

## Contribute

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev                                # http://127.0.0.1:5173
```

You need Node.js 24, pnpm 11 and PostgreSQL 16, on Linux or WSL. More in [CONTRIBUTING.md](CONTRIBUTING.md) (in French; issues and pull requests in English are welcome).

## License

Canevif is in the public domain under [The Unlicense](LICENSE): use, change and share it without conditions. Icons, emoji, fonts and libraries keep [their own licenses](THIRD-PARTY-NOTICES.txt).
