# Templates shipped with Canevif

One `.json` file per template; its name, in lowercase letters and hyphens, serves as its identifier and never changes again.

The normal way, without a developer, is “Publish as template” in a board’s menu. This folder is only for the templates offered to everyone.

1. Draw the board in Canevif: original content, no real data, 200 objects at most, nothing locked (adding locked objects cannot be undone).
2. Board menu › Export › JSON, then put the file here.
3. Add at the top level:
   - `"description"`: one sentence;
   - `"category"`: a key from `server/template-categories.mjs`, the section where it appears;
   - `"also"`, optional: its other categories;
   - `"guide"`, optional: recommended duration and number of people, “45 min · 4–10 people”;
   - `"keywords"`, optional: related words for search, 200 characters at most. Each language has its own, and all of them work in every language.
4. Write its texts in the other languages: `<langue>/<même nom>.json`, with `name`, `description`, `guide`, `keywords` and `texts`, from French to that language. Tags are translated there like texts. A forgotten text is refused, and so is a template with partial formatting or table fields: translating those is not supported yet.
5. Run `node --test tests/product/template-*.test.mjs`. An invalid file prevents the server from starting: these tests say so beforehand, and report a text that overflows or is hard to read.

## Templates drawn by script

Most of these files are written by `node scripts/templates/build.mjs`, from `scripts/templates/drawings/`. To correct them, edit the drawing and rerun the command, never the file: a test compares the two.

- `scripts/templates/kit.mjs` lays out the grids, attaches the connectors and refuses a text that is too long in either language. A text is written `'français|anglais'`.
- `time` (minutes, `[de, à]` or `'ongoing'`) and `people` give the duration and the number of people, written under the instructions and in the window.
- `scripts/templates/overlaps.mjs` refuses anything that overlaps: hidden text, a sticky note straddling the edge of an area, a line that crosses words.
- `node scripts/templates/captures.mjs <dossier> [nom…]` photographs the templates on a real board, in both languages. Look at each image before shipping: no test judges whether a drawing looks good.

Before naming a method, check that its name is not a trademark and that its layout is not under a restrictive license; otherwise, use a descriptive name and a composition of your own. Examples and sources: [batch 146](../../specs/018-experience-mural/lots/146-bibliotheque-de-modeles.md).
