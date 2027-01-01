# ADR-0009 — Dependabot proposes, a script sorts, CI decides

Status: accepted for the foundation, to be confirmed by the project owner
Date: 2026-12-26; author: development agent; approver: to be filled in

## Context and constraints

The owner asks for a CI that looks for vulnerabilities regularly, a project that is always up to date, and the automatic merging of patches that pass the end-to-end tests. Public repository, no paid service, no new account or secret.

## Options and trade-offs

| | Dependabot | Renovate |
|---|---|---|
| Installation | Already in GitHub | A third-party application to install, or a personal token to create and keep |
| CI runs on its PRs | Yes | Not with GitHub’s token: [a person must approve it every time](https://github.com/renovatebot/github-action) |
| npm, actions, Docker, Compose, Kubernetes, Python | Yes | Yes |
| Tools pinned in a script | No | Yes, with expressions to write |
| Delay before a brand-new version | [Yes, except for security](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference) | Yes |
| Automatic merging | To be written | Provided |

**CodeQL.** Tried here on 26 December with the default rules: 12 reports in the JavaScript, read one by one, no real defect. It follows data from one function to another and also reads GitHub workflows, which Semgrep does not do. Making it blocking would require accepting these 12 reports: that decision is not the agent’s to make. It therefore runs every week and on every entry into `main`, without blocking (`codeql.yml`). Its results go to the Security tab, visible only to people who can write to the repository.

**GitHub dependency review.** Rejected: `pnpm audit` already checks the whole lockfile on every PR, and `scripts/build-record.mjs` already refuses an unplanned license.

## Decision

1. Dependabot, sole driver. Gitleaks, Trivy, pnpm and the CI’s Node, which it does not track, are compared every day with their latest version by the monitoring.
2. Automatic merging trusts neither the title, nor the group, nor the metadata of the PR: `scripts/ci/correctifs.mjs` compares the two lockfiles, including the dependencies of dependencies.
3. The merge goes through the API, with the exact commit, and not through GitHub’s “auto-merge”. That one [would stay armed after a commit added by a person who has write permission](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/automatically-merging-a-pull-request). Branch protection applies in both cases.
4. The workflow that can write starts from `workflow_run`, so from the code of the reference branch, and never fetches the code of the PR.
5. A merge made with a workflow’s token [does not start CI](https://docs.github.com/en/actions/concepts/security/github_token). The script starts it again with `workflow_dispatch`, the only case allowed.
6. Nothing is merged as long as the reference branch does not require “CI Success”: setting this rule is the switch.

## Consequences

- A patch that brings in a hidden minor version waits for a person. So do the test and build tools: they judge what gets merged.
- Only one merge at a time: the branch moves forward, and the other PRs wait for Dependabot to bring them up to date, the following week at the latest.
- A green CI does not prove everything. `livekit-client` 2.26.3, a simple patch, adds a parameter that our server refuses when a call reconnects, and no test saw it. It is reserved for a person.
- Trivy does not recognize the Node program copied into the image, and does not read CentOS Stream vulnerabilities. Node and PostgreSQL are therefore also looked up in [OSV](https://osv.dev), and the system of the PostgreSQL image in Grype. Grype wrongly reports CentOS packages already fixed under another number: only those of the same build are set aside, and counted.

## Rollback

Disable the workflow in the Actions tab, or delete `.github/workflows/fusion-correctifs.yml`. Nothing else depends on it.
