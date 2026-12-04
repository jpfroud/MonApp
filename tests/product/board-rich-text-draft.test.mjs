import assert from 'node:assert/strict';
import test from 'node:test';
import { rebaseBoardRichTextDraft } from '../../src/board-rich-text-draft.ts';

const label = (basis, runs) => ({ version: 1, label: { basis, runs } });

test('adding or removing plain text moves marked ranges without changing their text', () => {
  const text = 'C’est quand même pas mal';
  const start = text.indexOf('même');
  const format = label(text, [{ start, end: start + 'même'.length, family: 'serif', underline: true }]);
  const prefix = 'Oui, ';
  const changed = prefix + text;
  const expected = label(changed, [{ start: start + prefix.length, end: start + prefix.length + 'même'.length, family: 'serif', underline: true }]);
  assert.deepEqual(rebaseBoardRichTextDraft(text, changed, format), { ok: true, format: expected });
  const [range] = expected.label.runs;
  assert.equal(changed.slice(range.start, range.end), 'même');
  assert.deepEqual(rebaseBoardRichTextDraft(changed, text, expected), { ok: true, format });
});

test('editing a combined grapheme preserves the surrounding style and whole emoji', () => {
  const original = 'Équipe 👩‍💻';
  const next = 'E\u0301quipe 👩‍💻';
  const format = label(original, [{ start: 0, end: 6, bold: true }, { start: 7, end: original.length, italic: true }]);
  assert.deepEqual(rebaseBoardRichTextDraft(original, next, format), { ok: true, format: label(next, [
    { start: 0, end: 7, bold: true }, { start: 8, end: next.length, italic: true },
  ]) });
  assert.deepEqual(rebaseBoardRichTextDraft(original, 'Équipe \ud800', format), { ok: false });
});

test('a caret hint distinguishes which repeated character the browser actually removed', () => {
  const format = label('aaaa', [{ start: 3, end: 4, strikethrough: true }]);
  const hint = { before: { start: 0, end: 0 }, caret: 0 };
  assert.deepEqual(rebaseBoardRichTextDraft('aaaa', 'aaa', format, hint), { ok: true,
    format: label('aaa', [{ start: 2, end: 3, strikethrough: true }]) });
});

test('label mismatch and truncation do not confirm an obsolete or split style', () => {
  const format = label('abc', [{ start: 0, end: 3, family: 'mono' }]);
  assert.deepEqual(rebaseBoardRichTextDraft('abd', 'def', format), { ok: false });
  assert.deepEqual(rebaseBoardRichTextDraft('abc', '', format), { ok: true, format: null });
  assert.deepEqual(rebaseBoardRichTextDraft('', '1'.repeat(8193), null), { ok: false });
});
