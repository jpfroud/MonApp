# Contribute to Canevif

Thank you. A clear issue helps as much as code, in French or in English.

- **A bug or an idea**: [open an issue](https://github.com/jpfroud/canevif/issues/new/choose). Make up the names and content in your screenshots.
- **A security vulnerability**: never in a public issue. See [SECURITY.md](SECURITY.md).
- **A major change**: discuss it in an issue before writing it.

## Install

You need Node.js 24, pnpm 11 and PostgreSQL 16, on Linux or WSL: the tests go through Bash scripts. Elsewhere, `POSTGRES_BIN` gives the folder of the PostgreSQL programs.

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev          # http://127.0.0.1:5173, with its own database in .local/postgres
```

`docker compose up --build` saves you from installing PostgreSQL.

## Check

| Command | What it checks |
|---|---|
| `pnpm check` | Types |
| `pnpm check:texts` | Interface texts and their translation |
| `pnpm test` | The server, on a throwaway PostgreSQL |
| `pnpm build` | The build |
| `pnpm exec playwright install chromium`, then `pnpm test:e2e` | User journeys in the browser |
| `python3 -m unittest discover -s tests/starter` | The repository structure and the documentation links |

CI runs everything again in Chromium, Firefox and WebKit. `CI Success` must be green before a merge.

## Propose a change

1. Start from a branch, with a single topic.
2. Write a test that fails without the change. No test is removed or weakened to pass.
3. Write the interface texts in French and in English: [instructions](docs/engineering/langues.md). If the help changes, rerun `node scripts/user-guide.mjs`.
4. After updating a shipped dependency, regenerate the notices: `pnpm list --prod --depth Infinity --json | node scripts/third-party-notices.mjs`.
5. Add no secret, no real data and no personal address.
6. Fill in the pull request template with what was really checked.

A structural decision is written in an [ADR](docs/adr/0000-template.md). [Architecture](docs/architecture/overview.md) · [CI contract](docs/engineering/ci-contract.md) · [Change the database schema](docs/operations/postgresql.md)

## With a coding agent

A large part of Canevif was written with AI agents. Their rules are in [AGENTS.md](AGENTS.md). You do not need these tools to contribute.

## License of your contribution

By proposing a change, you place it in the public domain under [The Unlicense](LICENSE), and you confirm that you have the right to do so. A file taken from another project keeps its license: say so, and include it.
