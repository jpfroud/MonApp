# Batch 153 — Usable from any country

**Goal.** Owner’s request, 2 January 2027: « Imagine vraiment que le produit sera utilisé par des millions de personnes après dans le monde » (“Really imagine that the product will be used by millions of people around the world”). Find and fix what breaks for someone who writes another script, types on another keyboard or lives in another country. No new language is added.

## Fixed

| What went wrong | Now | Test |
|---|---|---|
| Home search: a word inside a Chinese, Japanese or Thai sentence was never found; Hindi, Thai and vocalized Arabic were cut at each vowel | Every sign of a script without spaces is indexed on its own, so any part of a sentence is found. “회의” finds “회의는” | `library-search`, `every-script` |
| Every search: “da nang” missed “Đà Nẵng”, “lodz” missed “Łódź”, “strasse” missed “Straße”; Hindi vowels were ignored, so “दिल” matched “दल” | One folding for all, `server/fold-text.mjs`: letters each keyboard replaces, full-width letters, optional Arabic and Hebrew vowels, and no more than that. Six lists that did not use it now do | `fold-text` |
| Two answers in Hindi that differ by a vowel were counted as the same word in a word cloud | Counted apart | `fold-text` |
| Chinese and Japanese lines began with “。” or ended with “「”, and a Latin word inside a sentence was cut in two | Lines break between signs, never there. Connector labels wrap instead of shrinking | `word-breaks` |
| PDF: Chinese, Arabic, Hebrew, Hindi, Thai and emoji could be neither searched nor copied | They can, for about 3 KB. The 622 KB font is no longer downloaded for a board | `pdf-text` |
| A document in one of these scripts refused to become a PDF | Its pages are painted with the fonts of the device, above searchable text | `board-document-pdf` |
| “1,200” counted as 1.2 in a sum, a sort and the Excel export, even for someone who writes 1.5; “1,200.50” and “$45” were not numbers | Read as each country writes them; a result is written the way the person writes numbers | `table-column-calculations` |
| A CSV saved by Excel in Japan, China, Korea, Russia, Greece, Israel, Poland… was unreadable | Read in the encoding of the person’s language. A French file stays right on those computers | `plain-text` |
| “请@王” did not offer anyone; choosing a name in the middle of a sentence erased what followed | Both work | `every-script` |
| `Esc`, pressed to give up a word being composed, threw away the title around it | It gives up the word only | `every-script` |
| The table timeline opened on tomorrow in America, on yesterday in Asia, at certain hours | The day of the device | `table-timeline` |
| Weeks started on Monday everywhere | The first day of the person’s country, from the browser: Sunday in the United States, Japan and Brazil, Saturday in Egypt. Monday when the browser does not know | `timeline` |
| “Cell colour”, “Word colour”, “Colour of …” | American spelling, as everywhere else | — |
| `pt-BR` beside `pt`, `zh-Hant` beside `zh-Hans`: a browser could not reach them | The closest language offered | `langues` |

## Adding a language, tried for real

Three trial languages were made by following [the instructions](../../../docs/engineering/langues.md#add-a-language), then thrown away. The path works: plural forms of each language are asked for, 1 in Japanese, 4 in Polish, 6 in Arabic.

- **Texts 40% longer**, 1440 and 390 px, 30 screens: nothing cut, nothing outside the page.
- **Right to left**, pseudo-Arabic, 1440 and 390 px: the page now turns over by itself (`dir`), and 19 style sheets name the start and the end instead of left and right. Nothing changes from left to right.

**What an Arabic or Hebrew version still needs**, about two to three days of work, besides 11,500 texts:

| Left | Estimate |
|---|---|
| Arrows of buttons (back, next, open a list) still point to the right | half a day |
| Mini-map, card and table timelines, table editor, image viewer, first steps: placed from the left | one day |
| Tooltips and menus opened by position; gestures with the arrow keys in lists | half a day |
| Full tour on three browsers, and a reader of the language | one day |

## Decisions made autonomously

See [A-153.1 to A-153.5](../../../docs/interne/decisions.md).

## Left, and why

- **Going back to 1.0.12, then forward again to the same version**: a text edited in between gets its new form at its next edit, or at the next version. It is found as before until then.
- **Detection of sensitive content** searches as before: a phrase in Chinese, Japanese or Thai must be a whole run of signs, not a part of a sentence.
- **Grouping notes by keyword** does not see words in Chinese, Japanese or Thai: page and server must cut words the same way, and browsers do not.
- **Transcription** of a video stays in French only, as its button says. Following the language of the person is not simple: the database has no place for the language of a transcript, pages already open accept French only, and the model is chosen by the operator.
- **Two people who write numbers differently** read a lone “1,200” differently, each in their own way.
- **Not tried**: a real input method, a real Mac keyboard, real PowerPoint and Acrobat, a native reader of any of these scripts. Input methods are imitated by the events browsers send.

## Texts indexed by an earlier version

They get their new form in the background, five minutes after the start, so that an update has time to replace the earlier pods.

- Small steps of about 15 ms, with the service idle for at least nine times as long between two. One pod at a time; the place reached is kept in the database, and another pod or the next start goes on from there.
- Nothing changes in the schema. The place is one more row in `sqlite_sequence`, as for the notifications before; 1.0.12 ignores it. The former text stays first in the index, so 1.0.12 finds everything it found.
- Each version goes through the texts once, and writes only those that miss their new form. What an earlier version wrote after a return is so completed.
- Texts are read again under the lock that writes them: a newer one is never replaced.

Measured on PostgreSQL, same machine, one pod, invented data:

| Database | Steps | Longest step | Work | With the pauses | Index |
|---|---|---|---|---|---|
| 300,000 notes in French, 1 in 20 in Chinese | 1,352 | 27 ms | 20 s | 6 min | 49 to 51 MB |
| 30,000 notes, all in Chinese | 267 | 27 ms | 4 s | 1.2 min | 14 to 23 MB |

The start does not wait for it: 0.3 s on these databases.

## Review

One independent review in three passes: one blocking point and ten important ones, all fixed with their tests. The fixes of the third pass were not reviewed again. The blocking one: the detection of sensitive content reads the same index as the home search, and the first version of this batch blinded it to words such as “œuvre” or “Straße”. The index now keeps both forms. Accepted: “1.100.200.150”, which looks like a network address, is not read as a number.

## Checks

- Product suite: one real failure besides the expected gaps, `pod-trials`, on a busy machine; it passes alone. Two failures caused by this batch, fixed.
- Browser: 14 files on three engines, 438 passed; 9 more on Chromium after the merge, 55 passed.
