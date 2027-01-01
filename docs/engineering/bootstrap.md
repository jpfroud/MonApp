# Installing and validating the environment

**Multi-profile application:** read `docs/engineering/active-profile.md` and `starter.project.json`. The explicit adaptations of the active profile prevail over Enterprise requirements that are not relevant; the minimum security controls and the approvals remain mandatory. For Codex, follow `docs/engineering/codex.md` for installations, skills and reviews; do not execute the Claude instructions literally.

This document is a procedure the agent can execute with approval, not a script that blindly runs downloaded code. The reference commands were checked in the official docs on 26 November 2026; read the docs of the chosen version again before any execution.

## A. Diagnosis

- Python >= 3.11, Git, Node.js on PATH, a Bun version compatible with GStack (the current doc recommends 1.4.2+), uv, Claude Code up to date; depending on the OS, Git Bash/WSL or native tools. GStack required needs Node on every OS. The GStack doc states that the fail-closed behavior of its hook on failure is supported from Claude Code 2.1.295 onward; check the current versions and the hooks actually supported.
- Check `claude --version`, `git --version`, `node --version`, `bun --version`, `uv --version`, `python3 --version`. Run `scripts/preflight.py`.
- Examine the local/global configurations without displaying secrets. For an existing project, never initialize by overwriting changes; an approved backup/commit comes first. Check confidentiality rules and permissions. Do not install through `sudo` or a curl→shell pipe without explicit checking.

## B. GStack (global + required at project level)

Reference https://github.com/garrytan/gstack/blob/main/docs/install.md and official README. The canonical path below is that of the standard installation. For a custom configuration, use the detected/documented path.

1. Select an official stable release (tag + verified SHA), examine the `setup` script, the dependencies and hooks. Do not reuse an unknown installation; if already installed, identify the version and check its integrity and the other projects affected. The commands below are for a POSIX shell.

```bash
# Replace TAG_VERIFIE with the real stable tag before execution.
git clone --branch TAG_VERIFIE --single-branch --depth 1 https://github.com/garrytan/gstack.git "$HOME/.claude/skills/gstack"
git -C "$HOME/.claude/skills/gstack" rev-parse HEAD
(cd "$HOME/.claude/skills/gstack" && ./setup --team)
# From the root of a Git repository:
"$HOME/.claude/skills/gstack/bin/gstack-team-init" required
```

Do not clone over an existing folder. The official team mode procedure configures an auto-update from the stable channel; this behavior is global, not a permanent lock on the initial tag. For the Enterprise profile, prefer a tooling update cycle reviewed by the team; confirm with the user whether stable auto-update mode is authorized. If not, choose the opt-out mechanism supported by the installed version, without neutralizing the required hook or the router; do not invent a flag. If no configuration meets the requirements, report the blocker before developing. Keep the actual versions/references at bootstrap and after updates.

2. With agreement for these user settings, use the documented keys:

```bash
"$HOME/.claude/skills/gstack/bin/gstack-config" set telemetry off
"$HOME/.claude/skills/gstack/bin/gstack-config" set cross_project_learnings false
"$HOME/.claude/skills/gstack/bin/gstack-config" set proactive core
(cd "$HOME/.claude/skills/gstack" && ./setup --status)
```

Core mode limits auto-invocation to the core of GStack when it coexists with other packs; the other skills are invoked explicitly according to AGENTS.md. Keep the routing, the skill contracts and the destructive-command guardrail enabled. Examine the other network flows and optional settings according to `docs/privacy.md`. Do not enable personal browser access, shared gbrain, telemetry or cross-project learnings. Do not accept global settings without looking at their effect on other repositories.

3. Check the diff of `.claude/`, `CLAUDE.md`, `AGENTS.md` and the global config (without exposing private content). Keep the `@AGENTS.md` import, the enterprise-context hook, the official hooks and the permission rules. Do not add a second, homemade GStack router. If the team-init tool has replaced a file, merge the JSON entries without overwriting the other handlers. Use the `check-gstack` hook actually generated (name/extension depending on version) and its official configuration.

## C. Spec Kit (versioned specifications)

References https://github.github.com/spec-kit/installation.html and https://github.github.com/spec-kit/integrations/claude.html. Install the chosen official stable version and record its provenance. Documented example:

```bash
# Replace vX.Y.Z with the chosen official stable release.
uv tool install specify-cli --from 'git+https://github.com/github/spec-kit.git@vX.Y.Z'
specify version
# In the starter repository, after backup/commit and review of the options:
specify init --here --force --non-interactive --integration claude --integration-options="--events false"
```

If `specify` exists, do not reinstall it automatically; check version and provenance. `--force` means merging into a non-empty folder: only after a backup and a check of the diff. Disabling the integration events is deliberate, to avoid parallel dispatches; keep the skills model-invocable to orchestrate the cycle automatically. Do not enable additional extensions blindly. Check the `.claude/skills/speckit-*` skills, their content and the rules for resolving the active feature (`.specify/feature.json` or the version’s mechanism). Do not assume that changing branch is enough. The agent must actually invoke the Spec Kit constitution from `constitution.md`; read it again, check that it reflects the Enterprise profile and that it does not generate a second, diverging policy.

## D. Evidence and integration test in Claude

Restart a session if necessary. Use `/memory`, `/hooks`, `/permissions` and the skill catalog; if a name changes, update the map in AGENTS.md without inventing an alias. Run the Python check and the local hook test. Check in a test repository/account, without customer data:

- Test the diagnosis on a fictitious bug, `office-hours` on a scoping prompt, `review` on a review request and Spec Kit on an explicit specification request. Check that simple questions follow the planned exception. Record the results in the current plan and keep these exercises out of the business specifications.
- the contextual hook injects its reminder; the official router injects its advice; check that the Skill call actually happens. The required hook blocks skill calls when the installation is missing, **not all writes**. Test the absence in an isolated environment according to how it actually works; do not move the global working installation. Check that a hook failure does not pass silently. CI/remote permissions remain the delivery barrier.
- access to secret files refused by the file tools; check that the shell and the sandbox do not allow unwanted access. Read rules are not a boundary against all shell reads; isolate the workspace, do not mount secrets, and enable the sandbox/permissions suited to the OS and the company’s rules.
- a `ship` does not push/merge/deploy without agreement; check the configuration and use non-destructive local simulations. Do not invoke a skill that may deploy for an unauthorized test.

Fill in `starter.project.json`. Once the bootstrap is ready, wait for the product description. No business choice, no prod pipeline and no remote repository created automatically.
