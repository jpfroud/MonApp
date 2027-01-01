# GitHub settings to make once

For the repository owner. Five steps, in order, about ten minutes. None of them deploys Canevif or touches any data.

**Why.** GitHub only runs monitoring and updates from the default branch. Yours dates from before Canevif v3. The recommendation: bring v3 into it, call it `main`, then protect it. Sessions continue on `codex/canevif-suite-v3`, and the publish button is now called “Publish a version”.

## 1. Bring v3 in

Open [PR no. 5](https://github.com/jpfroud/canevif/pull/5). Check at the bottom that **CI Success** is green; if not, wait. Then choose **Create a merge commit** (definitely not “Squash”), then **Merge pull request** and **Confirm merge**. Do not delete the branch afterwards.

## 2. Call it `main`

Open the [branches](https://github.com/jpfroud/canevif/branches). On the `codex/monapp-apercu` row, under **Default**: **…** menu, **Rename branch**, type `main`, confirm.

**For 1.0.0, publish here**, before the next steps: [the button](publier-une-version.md). The `v1.0.0` tag then shows exactly the code of the image. A change to the `.github/workflows` files that came in before publication would prevent it.

## 3. Protect it

1. Open [this file](https://github.com/jpfroud/canevif/raw/main/docs/operations/regle-main.json) and save it (Ctrl + S).
2. Open the [rules](https://github.com/jpfroud/canevif/settings/rules), then **New ruleset**, **Import a ruleset**, and choose this file.
3. Before **Create**, check: **Active**; no row in **Bypass list**; target **Default**; **Require status checks** with **CI Success**, and **Require branches to be up to date** ticked.

From now on, nothing enters `main` without a fully green CI. **This step also turns on the automatic merging of patches.** GitHub’s “Allow auto-merge” option is not needed: leave it off.

## 4. Turn on the alerts

Open [Advanced Security](https://github.com/jpfroud/canevif/settings/security_analysis) and press **Enable** for:

- **Private vulnerability reporting**: `SECURITY.md` already points to it;
- **Dependabot alerts** and **Dependabot security updates**;
- secret detection (**Secret scanning** or **Secret Protection**), then **Push protection**.

Do not press **Set up** next to **CodeQL analysis**: it is already provided by a file, and the **Security** tab will show its 12 alerts, already read, with no real defect.

## 5. Check

In **Actions**, open [Daily monitoring](https://github.com/jpfroud/canevif/actions/workflows/surveillance.yml), then **Run workflow**. After about ten minutes, an issue says what is left to settle. It will have lines from the first day: that is normal.

## What changes afterwards

- A session will open a new PR from `codex/canevif-suite-v3` to `main` for the rest of the work. You merge it with **Create a merge commit**, once CI is green. If a patch has come in meanwhile, GitHub first asks for the PR to be updated, then runs CI again.
- You receive minor and major updates as PRs to accept. Patches come in on their own.
- If GitHub Actions has an outage and you need to act: [rules](https://github.com/jpfroud/canevif/settings/rules), switch **Enforcement status** to **Disabled**, then switch it back right afterwards.
- **Never create a repository named `MonApp` again** on this account. The repository had that name until 27 December 2026, and versions 1.0.0 to 1.0.2 still look there for their updates: GitHub redirects them here as long as the old name stays free.
- The old PR no. 2 can be closed: its update is already in `main`.

Full rules: [updates and monitoring](mises-a-jour.md).
