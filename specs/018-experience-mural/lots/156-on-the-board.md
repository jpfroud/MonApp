# Batch 156 — On the board, alone and together

**Goal.** Owner’s request, 2 January 2027: « Continue en autonomie à chercher et corriger des défauts. Technique (performance, sécurité, maintenabilité...) mais aussi utilisateur. Imagine vraiment que le produit sera utilisé par des millions de personnes après dans le monde » (“Keep looking for defects and fixing them on your own. Technical (performance, security, maintainability…) but also for users. Really imagine that the product will later be used by millions of people around the world”). This batch covers what people do on the board.

## Defects fixed

Each was reproduced first. Each test fails without its fix.

| Defect | What a person saw | Now | Test |
|---|---|---|---|
| Area with an object sticking out, copied or duplicated, undone, then redone | That object came back outside the area. Every later step that touched it was refused, so a large move could no longer be redone | It comes back in its area, and the next steps redo. Same for a guest, and for an object taken from the deleted objects | `area-batch`, `history-after-return-two`, `visitor-edits` |
| Mind map: long text in a middle branch | The branch below jumped above it | Branches keep their order | `mind-map-layout`, `mind-map-building` |
| Mind map: undo a long text, then press an arrow at once (known since 1.0.8) | The neighbours stayed apart for good | The gesture waits until the map has settled | `mind-map-building` |
| Underline from Word or Google Docs | Lost | Kept. The line that these programs add under a link is ignored | `styled-paste` |
| A line copied with its end | The text had an empty line at the bottom | No empty line | `styled-paste` |
| Content copied as HTML only | Nothing happened, no message | It is pasted, without what the page was hiding. If there is neither text nor image, a message says so | `styled-paste` |
| PDF from Mural with hundreds of images | The whole page was replayed for each image | Only the useful parts are: twice as many images read in the same time | `mural-pdf` |
| PDF from Mural: a shape painted twice in a row | Two objects, one hiding the other | One. Two notes that someone really stacked stay two, if they differ or something lies between them | `mural-pdf`, `mural-start` |
| PDF: short labels side by side | Joined into one text | One text each | `mural-pdf` |
| PDF: an icon made of several shapes, in any order | An ellipse and a separate picture | One picture | `mural-pdf`, `mural-start` |
| PDF: a link painted after the lines that follow it | The note came empty, with its words as two texts on top | The words stay in the note, in reading order | `mural-pdf` |
| PDF: several lines in a transparent frame | Spilled out on the right | They end where they ended, with letters up to 20% smaller | `mural-start` |
| PDF: title of an area | Taken from a small title in a rectangle inside it | The largest text near the corner, never that of an inner rectangle | `mural-pdf` |
| PDF: a link on part of a text | Lost, or on the whole note, whose badge hid the last words | Stays on its words. A shape with words no longer carries a badge | `mural-pdf`, `mural-start` |
| PDF: centred lines, the first ending with a dash | Aligned to the right | Centred | `mural-pdf` |
| PDF: a long single line | Spilled out of its box | Letters up to 20% smaller, then a slightly wider box | `mural-start` |
| PDF: reading time | 7.6 s for an invented board of about 440 objects, on a loaded machine | 5.5 s | measured by hand |

A text written twice at the same place, once without ink, is no longer announced as missing. Labels and icons are told apart by their own block, which only PDFs made by PDFKit give reliably: other files are read as before.

Guests get the same paste fixes.

## Review of T172, T173 and T174

Nobody had reviewed them. One weakness fixed: if placing a dragged tool failed, the selected object’s bar would have stayed hidden.

An independent review of this batch found nothing blocking, four important points and five minor ones. All are fixed, with tests for the four.

## What was played

Every seed can be replayed with `scripts/agent/hasard.mjs`.

| Play | Seeds | Result |
|---|---|---|
| One person, random gestures, three engines | 70001 to 70005, 71001 to 71008, 72001 to 72012, 73001 to 73010, with 0, 30 or 60 objects. Not every seed on every engine | The area defect above, and two rare differences, below |
| Two people on the same board, every kind of object, network cut at random; each undoes and redoes their own steps in turn. **New**: `--personnes 2 --coupures` | 101 to 104 and 201 to 208 in Chromium, 201 to 208 in Firefox | Same board for everyone, nobody’s work undone by someone else |
| Three people and a guest on a network that fails, existing bench | 501 and 502, 40 turns | No loss |
| A version saved, 20 gestures, then the version restored as a copy | 11, 12, 13 | Identical |
| PNG, SVG and PDF exports beside the screen | 1, 2, 3 | Faithful, except for the cut text below |
| PDF from Mural, invented: images placed, turned and cropped, arrows, turned notes and texts; then 14,000 × 14,000 with 2,709 objects | | Everything in its place |

## Left open

- **A false message, seen once**: in Firefox, alone on the board, “someone else has edited this object” with a text not saved (seed 71004, 30 objects). Not seen again in four replays. The bench now reports it at the exact gesture.
- **Long rows of family emojis without spaces**, Firefox: the measured width can differ after a reload, so a node may show one line less (seed 72004).
- **A connection read from a PDF** points to the centre of a shape, where Mural attached it to a side. It is attached to the right shape.
- **SVG export**: a text too long for its shape is cut sharply, where the screen fades it.

## Not checked

A real export from Mural with images, arrows or turned objects; the real clipboard of Word, Excel, Google Docs, Miro and Mural. Their formats were imitated with invented content.

## Decisions made autonomously

In the [decision log](../../../docs/interne/decisions.md), A-156.1 to A-156.3.
