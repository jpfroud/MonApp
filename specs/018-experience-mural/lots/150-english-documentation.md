# Batch 150 — English by default: documentation

**Goal.** Owner’s request, 1 January 2027: « à chaque fois qu'un texte ne peut être que dans une langue, il faut qu'elle soit en anglais par défaut pour que le plus de monde comprenne » (“whenever a text can only be in one language, it must be in English by default so that as many people as possible understand”), then « Si la documentation dans le repo est en français uniquement, soit on fait une version en anglais, soit on fait en sorte que l'anglais soit le seul par défaut » (“If the documentation in the repo is in French only, either we make an English version, or we make English the only default”).

Batch 149, at the same time, does the programs: messages, options and the 1.0.12 release. No schema, no option, no change to what programs do here.

## Result

| Point | Result |
|---|---|
| Two languages, English first | `README.md` and `README.fr.md`; `docs/operations/installation.md` and `installation.fr.md`; the user guide already had both. `README.en.md` only points to `README.md`, because published links lead to it |
| English only | `CHANGELOG`, `CONTRIBUTING`, `SECURITY`, `CODE_OF_CONDUCT`, `AGENTS.md`, `CLAUDE.md`, `docs/README.md`, operations, security, architecture, ADRs, quality, engineering, `kubernetes/README.md`, `server/templates/README.md`, the pull request template. Issue forms give English first, then French |
| Kept in French | Existing notes in `docs/interne/` and `specs/`, each folder with an English README: what it is, the essentials, the rule for new documents |
| Version page and `GUIDE.md` | English first, with a link to the French guide |
| Links | French anchors replaced everywhere, including in `docs/interne/` and `specs/` |

## Decisions made autonomously

In the [decision log](../../../docs/interne/decisions.md), A-150.1 to A-150.5.

## Checks

- **Mechanical comparison** of each translated file with its original: sections, tables, lists, commands, links, code between backquotes, numbers and dates. Each difference was explained or fixed.
- **Links**: every relative link and anchor leads somewhere (`tests/starter/test_links.py`), and no link of `docs/interne/` or `specs/` that worked before is broken.
- **New CI checks**: `test_english.py` refuses French in the documents that must be in English; `test_guides.py` refuses two installation guides whose commands or sections differ.
- **English guide replayed**: its OpenShift commands, in order, with `oc`, `skopeo` and the image simulated and the manifests rendered by a real `kubectl`: 5 checks out of 5. Restore and update blocks: `tests/kubernetes/guides.test.mjs`. Publish button, daily monitoring, ZIP links: their tests pass.
- **Three independent reviews** by AI agents, French against English, line by line: threat model and working rules; controls, backup, restore, rollback and runbook; installation and the rest. No lost negation, date, version or scope. About twenty misleading phrases fixed.

## Left

- **Not reviewed by a native English speaker.** The changelog before 1.0.7, the measured capacity, the reading API and the move from Mural were only compared mechanically and by their translator.
- The PowerShell blocks of the guide were not replayed here: that needs the ZIP of 1.0.12.
- The message table of batch 149, `langues-messages.md`, is kept: the changelog sends readers there.
- Comments in the code, the Kubernetes files and the workflows, and the tool files in `.claude/`, `.agents/` and `.specify/`, remain in French.
- Some French originals looked outdated and were translated as they are, for example mentions of SQLite in `sso-installation.md` and `runbook.md`.
