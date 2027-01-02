# Languages

## Which language to write in

**When a text can exist in only one language, it is in English.** Decided by the owner on 1 January 2027: « à chaque fois qu'un texte ne peut être que dans une langue, il faut qu'elle soit en anglais par défaut pour que le plus de monde comprenne » (“whenever a text can only be in one language, it must be in English by default so that as many people as possible understand”).

| Text | Language |
|---|---|
| Interface | English and French, chosen by each person |
| README, user guide, installation guide | English by default: `README.md`, `docs/user-guide.md`, `docs/operations/installation.md`. French beside it: `README.fr.md`, `docs/utilisation.md`, `docs/operations/installation.fr.md`. **Change both in the same commit** |
| Version page, `GUIDE.md` | English, with a link to the French guide |
| Every other document | English only |
| `docs/interne/`, `specs/` | Existing notes stay in French. **Every new document is written in English**, including a batch sheet |
| The owner’s words | Quoted in French, word for word, between « », followed by a translation in parentheses |

`tests/starter/test_english.py`, run by CI, refuses French in the documents that must be in English. `tests/starter/test_guides.py` refuses an installation guide whose two versions no longer have the same commands or the same sections.

File names keep their French form, because published links lead to them.

### One language only: programs

This covers the scripts we ship, the server’s logs, startup and settings errors, administration commands, an answer when the person’s language is unknown, and the interface’s fallback.

- As soon as the language is known, the text follows it: the interface stays in several languages, and French remains the source language of the catalogues.
- What is displayed before the language is known, such as an error page, is said in both, otherwise in English.
- Short and clear, without accents or French quotation marks in a PowerShell script.
- Names are not translated: options, files, volumes, variables, resources. A French option keeps its name and receives an English alias; an answer expected from the keyboard also accepts the old one.
- Before changing an output, look for what reads it, previous versions included.

`tests/product/programs-in-english.test.mjs` refuses French in these outputs. [Old and new text of each message](langues-messages.md).

## Interface

French is written in the code. Each other language is a folder in `src/i18n/`. [Reasons for this choice](../adr/0008-langues-de-l-interface.md).

## Write a text

```tsx
import { plural, t, tc } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

t('Créer un tableau')
t('Tableau « {name} » archivé', { name })
plural(count, '{count} objet choisi', '{count} objets choisis', { count })
tc('verbe', 'Copie')                                  // same word, another meaning
rich('Voir <link>le guide</link>', { link: text => <a href={guide}>{text}</a> })
```

- **One whole sentence per call.** Do not join two pieces: word order changes from one language to another.
- **The text is written in place**, never in a variable: the check must be able to read it.
- **Dates, numbers, sorting**: `locale`, from `src/i18n/text.ts`, instead of `'fr-FR'`.
- **Identifier that looks like a text** (category, storage key): keep it raw, translate it when it is displayed, and excuse it with `// hors traduction : raison`.
- **Zero**: « 1 tableau », which writes its number, is only shown for one; « {count} tableau » is also shown for zero, as French requires.
- **Content of boards**: never translated. A template supplied with Canevif is written in the language of the person who places it, then never changes ([templates](../../server/templates/README.md)).
- **Choice remembered from one visit to the next**: keep it under `frenchSources(libellé)`, not under the displayed text.
- **Help**: a translation of `src/help/topics.ts` cites a command by its French name, `«Partager»`, or `«Tableau ⟦à cases⟧»` with its context. The page shows the current translation. Keys are translated between backquotes.

### On the server

- Sentence without a gap: nothing to do, `new RequestError(409, 'code', 'Ce tableau a changé.')`.
- Sentence with gaps: `phrase('Un salon accepte jusqu’à {count} groupes.', { count })`, from `server/phrase.mjs`. The answer then carries `message`, read by an older page, and `phrase`, translated by the page.
- Reason or label written outside a refusal: `spoken(phrase(…))` sends `message` and `phrase`; `spokenReason` does the same under the name `reason`. A name kept in a table is written `named('Zone')`.
- **Word written on the board by the server** (“Group 1”): `boardWord`, from `server/board-words.mjs`. It follows the page’s `X-Canevif-Language` header. Do not import this module in a file that the page also loads.
- **Word that the server shows to a whole room** (“Visitor 1A2B…”): keep it in French and translate it when it is displayed, like `readName` in `src/visitor/visitor-names.ts`.
- What a gap contains must say nothing more in English than in French.
- In the page, `getApiError` and the live connection already translate. Elsewhere, pass the answer to `serverText`.

## Translate

```bash
node scripts/texts.mjs list src/Activities.tsx        # what is still hard-coded
node scripts/texts.mjs wrap src/Activities.tsx        # wraps the simple cases, lists the others
node scripts/texts.mjs missing en                     # numbers the sentences without a translation
node scripts/texts.mjs add en animation < textes.tsv  # “number<tab>translation”
node scripts/texts.mjs record                         # lowers the waiting list, also after a merge
pnpm check:texts                                      # the CI check
```

- `list` and `wrap` accept lines: `src/App.tsx:3180-4200`.
- **Review what `wrap` produces.** It reports « zéro ? » when the original code tested `=== 1`: check that the French shown for zero does not change.
- A plural is translated as “one | other”.
- The numbers are valid until the next `missing`.
- **One catalogue per area**, so that two sessions do not write in the same file.

### Long lists of words

Icons and emoji are searched with the words of `src/i18n/<code>/words/<liste>.json`, written “Name|search words”. `loadWords`, from `src/i18n/language.ts`, only loads the list of the displayed language, together with the panel that uses it. In English, the French names still find results.

- `emojis.json` is written by `scripts/generate-emoji-list.mjs`.
- `icons.json` is maintained by hand, from the words of Lucide and Tabler. A test reports an icon without a name.

## What the check refuses

- a new hard-coded text, in a translated file or beyond the number allowed in a waiting file;
- a sentence without an English translation, a translation no longer used, different gaps, a missing plural form;
- a waiting list, `src/i18n/pending.json`, that grows. It is compared with all its versions in the Git history.

**French without accents.** The check recognizes it by its common words (`frenchWords`, in `scripts/texts.mjs`), by the name of a component, by the two words between which a sentence chooses and by the text placed in SVG or XML. If it learns to see more texts, increase `searchRules` then run `record`: the waiting list starts again, once, from what it finds.

**Limits.** A single lowercase word, outside a tag, can escape it. So can a server text stored in a table or a constant: write it with `phrase(…)`. `tests/browser/languages.spec.mjs` looks for French left on screen and in the accessible names of the translated journeys: add each finished journey to it.

## Unfinished language

The `unfinished` field of `language.json` carries the mention in the list and the notice. As long as it is there, the language is chosen by hand and never taken from the browser. English is complete: it no longer has it. `check` refuses a language that calls itself complete with a waiting list.

**Tests.** `playwright.config.mjs` sets `locale: 'fr-FR'`, including for contexts opened by hand. A test in English writes `test.use({ locale: 'en-US' })` or sets the cookie. A tool outside Playwright Test passes `locale` to `newContext`.

## Add a language

1. Create `src/i18n/<code>/language.json`: `name`, `locale`, and `unfinished` as long as it is not complete.
2. `node scripts/texts.mjs missing <code>`, then `add`.

- **Code**: `pl`, or with a region or a script when two versions live side by side: `pt-BR`, `zh-Hans`, `zh-Hant`. A browser gets the closest one.
- **Plural**: one translation per form of the language, separated by “ | ”, in the order of `Intl.PluralRules`: one in Japanese, “one | few | many | other” in Polish, six in Arabic. `add` names them when one is missing.
- **Right to left**: the page turns over by itself for Arabic, Hebrew, Persian and Urdu. In a style sheet, write `inset-inline-start`, `margin-inline-end`, `text-align: start`, never `left` or `right`, except on the board, which keeps its coordinates. [What is left for a complete version](../../specs/018-experience-mural/lots/153-every-country.md#adding-a-language-tried-for-real).

A language other than English can arrive piece by piece: a missing sentence is shown in French.

## Settings

- **Person**: under the sign-in form, or Account settings, Profile. Cookie `canevif_language`, one year, per browser.
- **Operations**: `CANEVIF_DEFAULT_LANGUAGE`, a language code. It is used when the person has chosen nothing and their browser asks for none of the languages offered. Without it, it is English.

[French-English glossary](glossaire-anglais.md)
