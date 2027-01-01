# Publish a version

Reserved for the repository owner. No session and no agent presses this button.

## Publish

1. In the repository, **Actions** tab, then **Publish a version** in the list on the left.
2. **Run workflow**, on the right. Leave the proposed branch, then press the green **Run workflow** button.
3. When the run is green, open it: its summary gives the link to the page. The page is also in **Releases**, marked “Latest”.

The button only offers one version: the one whose checks are finished. It takes the checked image, scans it again for vulnerabilities, then puts the `vX.Y.Z` tag and its files online. If there is nothing to publish, it says so and stops.

## If the run is red

Nothing is online, unless the message says otherwise. The error message is at the top of the run.

| Message | What to do |
|---|---|
| No version is ready | Nothing: the checks of the next one are not finished |
| The tag already exists | This version is already online. Nothing was replaced |
| A draft already exists | Delete it in **Releases**, then start again |
| Vulnerability without approval, fix published, approval ended | A decision or a new image is needed |
| The results, the page or the image are not those of the commit | The next version is being prepared |

## Prepare the next version

1. Change `version` in `package.json` and complete [what’s new](../../CHANGELOG.md). Push. All of CI must be green on this commit.
2. Write its identifier in `suivante`, in `scripts/agent/bouton/version.json`, and push: GitHub builds the image and keeps it for 90 days. What the button offers does not change.
3. Check this image: vulnerabilities, and installation, update and rollback trials (`scripts/agent/essais/`).
4. Fill in [the page](publication/page.md) and [the checks](publication/controles.md) with the results of this commit, and enter its digest in the [register](../security/controls.md).
5. Write the same identifier in `publiee`, and push. The button then offers this version.

## Good to know

- GitHub only lets the button put the tag on the exact commit if its workflows are those of the default branch ([GitHub’s rule](https://docs.github.com/en/rest/releases/releases#create-a-release)). Otherwise, the tag goes on that branch, and the page gives the link to the exact code.
- The button runs the scripts of the default branch as they are at the time of the click. Anyone who can write to that branch can therefore change what it publishes.
