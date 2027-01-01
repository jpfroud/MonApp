# Batch 149 — English by default: programs

**Goal.** Owner’s request, 1 January 2027: « à chaque fois qu'un texte ne peut être que dans une langue, il faut qu'elle soit en anglais par défaut pour que le plus de monde comprenne » (“whenever a text can only be in one language, it must be in English by default so that as many people as possible understand”). The app stays in several languages. [Batch 150](150-english-documentation.md) does the documentation.

## Result

| Point | Result |
|---|---|
| Windows, Linux and Kubernetes scripts | English only, ASCII in PowerShell. Each French option has an English alias; `OUI`, `EFFACER`, `ANCIENNE`, `NOUVELLE` still work. No file, volume, resource or variable changes its name. [Every message, before and after](../../../docs/engineering/langues-messages.md) |
| Between versions | The scripts still read what an earlier version says in French: a database too recent for it, accesses closed by a restore |
| Server | Logs, startup and settings errors, administration commands, SCIM answers in English. An API answer to a program that gives no language, and a board created that way, are in English |
| Interface | Neither French nor English in the browser: English. Waiting page, offline page, title, manifest: English, with French beside it where there is room |
| MCP connector | Its tools, answers and errors in English |
| Repository | Image description, workflow names, daily watch issue, publication tools |
| Check | `tests/product/programs-in-english.test.mjs` refuses French in scripts, logs and errors |

## A test that failed in Firefox

`loose-ends.spec.mjs:111` failed once on `main`: “Invalid image request” while decoding a thumbnail. The suspected cause, an image replaced during its decoding, is wrong: Firefox decodes it anyway, 25 times out of 25, even removed from the page. **The cause: Firefox refuses to decode an image with `loading="lazy"` that has not started to load**, 25 times out of 25. Coming back to the home page places a new thumbnail, and the test could ask for it too early. The test now waits for the image to be loaded, then decodes it, and still fails on a damaged image. `board-thumbnails.spec.mjs` had the same weakness.

## A result that could hide another

Two pairs of server tests have the same file name in two folders: `pod-relay` and `pod-rights`. When both fell in the same part of the CI, the second result replaced the first, so a failure could go unseen. This is older than this batch. In the full run of the frozen commit, one of the two `pod-relay` results was hidden this way. Played one by one, the four files pass: 17, 15, 20 and 27 tests. Each result now has its own name.

## A dragged tool that places nothing

`drag-from-toolbar.spec.mjs:74` failed once in WebKit, in the last run before delivery: a tool dragged from the toolbar showed no preview. This is T113, closed too early in batch 98 on a probable cause. Reproduced once in 360 tries, with every event recorded: the drag was never cancelled. **The cause: its last point was on the bar of the selected object.** That bar hides only once the preview is displayed. The test crosses the board in a few milliseconds, so it could arrive before that, and nothing can be placed on a bar. Going straight to the bar gives no preview in all three browsers; crossing the board first gives one.

A person sees this only if the whole drag over the board lasts less than one screen refresh; otherwise the bar is already hidden. The product is therefore unchanged in this version, and the fix is T172. The test now aims above the bar, with the same checks.

## A button that moves under the pointer

`board-files.spec.mjs:131` failed once in Firefox. The recording shows it: the test aimed at “Extract pages” while the PDF was still opening. The first page then appeared and pushed the button 230 pixels down, so the click fell beside it. The test now waits for the first page. A person who clicks at that very moment also misses the button and has to click again: T173. The product is unchanged in this version.

## A guide whose button moves

`visitor-presence.spec.mjs:211` failed in Firefox, for the second time since 1.0.11, whose cause was unknown: a guest stays guided although the guide releases the views. **The cause: the click misses the button.** When the guest comes back after a cut, the guide’s bar gets wider and “Release them” moves by 77 pixels. Measured over 100 runs, the test clicked as little as 9 milliseconds after the move. Clicking at the former place gives the same failure every time in all three browsers; the server is not involved. The test now waits for the guest to be back in the bar. For a person, the click does nothing and the button is still there: T174. The product is unchanged in this version.

## A part of the CI that was cut off

In the same run, one of the nine WebKit parts was stopped at its 60-minute limit, with no failed test: it carried all the tests of the 118 templates added in 1.0.11. The parts are now cut from the durations measured in two full runs: 36 minutes of tests at most, instead of 59. Same 3,960 tests, each played once; same limit.

## Fixed after 1.0.12

On the branch, for the next useful version. Each test fails without its fix in all three browsers, and passes with it.

- **T172**: the selected object’s bar hides at the first movement of the drag, before the preview, for every panel and for visitors. A drag that goes straight to the bar places its object there.
- **T173**: the PDF window keeps the page’s place from the start, so “Extract pages” and “Download” stay still when the first page arrives, and from one page to the next. Same for a sound. A wide page leaves blank space around it. An opening error is shown in that place.
- **T174**: the bar of the person guiding has a fixed width, up to the width of a small screen. Its sentence takes two lines at most; the full names are still read by a screen reader, and shown when hovering the faces.
- **Windows scripts**: they announce the real size of the download, about 84 MB as Windows counts it, instead of “a few hundred MB”. This number is written by hand in `installer.ps1` and `mise-a-jour.ps1`; the last three versions weigh 84 MB.
- **A test that was unstable in WebKit**: `board-files`, “cut then pasted back”. It selected everything before the tile was on screen. Reproduced in three series of 60; 180 successes out of 180 once it waits for the tile.

## Decisions made autonomously

In the [decision log](../../../docs/interne/decisions.md), A-149.1 to A-149.7.
