# ADR-0008 — Interface languages: the French sentence is the key, with no library

Status: accepted for the foundation, to be confirmed by the project owner
Date: 2026-12-24; author: development agent; approver: to be filled in

## Context and constraints

The owner asks for several languages, « au moins l’anglais » (“at least English”). The interface has about 13,500 French texts written in 716 files, page and server. French remains the source language and does not change by a single word. Several sessions change the same files at the same time. The SQLite schema does not change, and a page open during an update talks for a while to a server of another version.

## Options and trade-offs

Weights measured on 24 December 2026, minified then compressed, without React:

| Option | Minified | Compressed | Remark |
|---|---|---|---|
| i18next 27.2.16 and react-i18next 18.0.4 | 69.7 KB | 23.8 KB | Keys to invent, plurals by suffix; placeholders checked after configuring the types |
| react-intl 13.0.0 | 51.6 KB | 15.0 KB | ICU sentences, parsed in the page |
| @lingui/core 6.13.0 and @lingui/react | 10.9 KB | 4.5 KB | Source sentence as the key, but an extra compilation step and macro |
| **In-house solution** | 2.9 KB | 1.3 KB | Source sentence as the key, placeholders checked by TypeScript, nothing to compile |

- **Plurals.** They all rely on `Intl.PluralRules`, provided by the browser. So does the in-house solution.
- **Sentences with placeholders.** `t('{count} objets', { count })`: a missing or extra placeholder does not compile. `rich` places a link or a name in bold where the language wants it.
- **Only one language loaded.** In French, no catalog is sent. In English, the browser loads only the files in `src/i18n/en/`.
- **Third language.** One more folder in `src/i18n/`, without a line of code.

## Decision

1. The French sentence stays in the code and serves as the key: `t`, `tc`, `plural` and `rich`, in `src/i18n/`. An invented key would mean moving 13,500 sentences, and everyone would have to open a second file to review a screen.
2. The language is set before the application loads. Changing it reloads the page: no text already written stays in the old language, and modules can read their labels while loading.
3. The choice is kept in a browser cookie. It applies before sign-in and without an account, and the server can read it. It does not follow the person to another device: a column will allow that with PostgreSQL.
4. The server always sends `message`, the French sentence filled in, and adds `phrase`: the template and its values. An old page reads `message`; a new page facing an old server translates `message`. The existing error `code` is not enough: one code carries several sentences.
5. An unfinished language says so. It is never displayed based on the browser; only operations can impose it as a fallback. It carries “(in progress)” in the list, and a notice says what is still in French.
6. A check run by CI refuses a new hard-coded text, a missing translation and placeholders that differ. The list of pending files can only shrink.

## Consequences

- Correcting a French sentence changes its key: the translation is updated at the same time, and the check is a reminder of this.
- Two meanings for the same French word require `tc('contexte', …)`.
- The date format follows the browser’s region when it exists for the language (`en-US`), otherwise `en-GB`.
- The check reads the code, not the screen: a single lowercase word outside a tag can escape it. The browser test in English covers this gap for the translated journeys.

## Rollback

Removing `src/i18n/en/` makes the interface entirely French again, without touching the code or the data. The catalogs are simple pairs of sentences: they can be converted to a library if the need changes.

[Instructions](../engineering/langues.md) · [Batch sheet](../../specs/018-experience-mural/lots/69-langues.md)
