import assert from 'node:assert/strict';
import test from 'node:test';
import { rebaseBoardRichTextDraft } from '../../src/board-rich-text-draft.ts';
import { changeBoardRichTextListWithKey, pasteBoardRichTextList, toggleBoardRichTextList, touchesBoardRichTextList } from '../../src/board-rich-text-list-edit.ts';

const at = (start, end = start) => ({ start, end });
const lines = (starts, kind = 'bullet') => starts.map(start => ({ start, kind, depth: 1 }));
const format = (basis, list, extra = {}) => ({ version: 1, label: { basis, ...(list.length && { list }), ...extra } });

test('a range ending at the next line does not format that line, and same-kind toggle preserves its character styles', () => {
  const text = 'Alpha\nBravo\nGamma';
  const style = { runs: [{ start: 6, end: 9, italic: true, link: 'https://example.test/guide' }] };
  const previous = format(text, lines([12], 'ordered'), style);
  const changed = toggleBoardRichTextList(text, previous, at(1, 6), 'bullet');
  assert.deepEqual(changed, { ok: true, value: text, selection: at(1, 6),
    format: format(text, [...lines([0]), ...lines([12], 'ordered')], style) });
  assert.deepEqual(toggleBoardRichTextList(text, changed.format, at(0), 'bullet').format, previous);
  assert.deepEqual(previous.label.runs, style.runs);
});

test('Shift+Enter continues an item, Enter starts a new item, and Enter on an empty item exits the list', () => {
  const text = 'Un';
  const starting = format(text, lines([0], 'ordered'));
  const continuation = changeBoardRichTextListWithKey(text, starting, at(2), 'Enter', true);
  assert.deepEqual(continuation, { ok: true, value: 'Un\n', selection: at(3), format: format('Un\n', [
    ...lines([0], 'ordered'), { ...lines([3], 'ordered')[0], continuation: true },
  ]) });
  const withContent = rebaseBoardRichTextDraft(continuation.value, 'Un\nSuite', continuation.format);
  assert.equal(withContent.ok, true);
  assert.equal(withContent.format.label.list[1].continuation, true);
  const next = changeBoardRichTextListWithKey('Un\nSuite', withContent.format, at(8), 'Enter');
  assert.deepEqual(next.format.label.list[2], lines([9], 'ordered')[0]);
  const plain = changeBoardRichTextListWithKey(next.value, next.format, next.selection, 'Enter');
  assert.equal(plain.value, 'Un\nSuite\n');
  assert.deepEqual(plain.format.label.list, next.format.label.list.slice(0, 2));
  assert.equal(changeBoardRichTextListWithKey(plain.value, plain.format, plain.selection, 'Enter'), undefined);
});

test('a list line is recognized even where Tab cannot change its level', () => {
  const text = 'Titre\nUn\nDeux\nFin';
  const list = format(text, lines([6, 9]));
  assert.equal(changeBoardRichTextListWithKey(text, list, at(7), 'Tab'), undefined);
  for (const selection of [at(6), at(8), at(13), at(2, 7), at(10, 16)]) assert.equal(touchesBoardRichTextList(text, list, selection), true);
  for (const selection of [at(0), at(5), at(0, 6), at(14), at(17)]) assert.equal(touchesBoardRichTextList(text, list, selection), false);
  assert.equal(touchesBoardRichTextList(text, null, at(6)), false);
});

test('Tab indents up to three levels, keeps continuation lines aligned, and Shift+Tab can leave the first level', () => {
  const text = 'A\nB\nC\nSuite\nD';
  const entries = lines([0, 2, 4, 6, 12]);
  entries[3].continuation = true;
  const original = format(text, entries);
  const firstIndent = changeBoardRichTextListWithKey(text, original, at(2), 'Tab');
  const secondIndent = changeBoardRichTextListWithKey(text, firstIndent.format, at(4), 'Tab');
  const thirdIndent = changeBoardRichTextListWithKey(text, secondIndent.format, at(6), 'Tab');
  assert.deepEqual(thirdIndent.format.label.list.map(({ depth }) => depth), [1, 2, 3, 3, 1]);
  assert.equal(thirdIndent.format.label.list[3].continuation, true);
  assert.deepEqual(changeBoardRichTextListWithKey(text, thirdIndent.format, at(4), 'Tab'), { ok: false, reason: 'depth' });
  const outdent = changeBoardRichTextListWithKey(text, thirdIndent.format, at(4), 'Tab', true);
  assert.deepEqual(outdent.format.label.list.map(({ depth }) => depth), [1, 2, 2, 2, 1]);
  assert.equal(changeBoardRichTextListWithKey(text, outdent.format, at(0), 'Tab', true), undefined);
});

test('typed opening markers become list metadata with no marker duplicated in the edited text', () => {
  for (const [prefix, kind] of [['-', 'bullet'], ['*', 'bullet'], ['1.', 'ordered']]) {
    const text = `Note\n${prefix}`;
    assert.deepEqual(changeBoardRichTextListWithKey(text, null, at(text.length), ' '), {
      ok: true, value: 'Note\n', selection: at(5), format: format('Note\n', lines([5], kind)),
    });
  }
  assert.equal(changeBoardRichTextListWithKey('Note -', null, at(6), ' '), undefined);
  assert.equal(changeBoardRichTextListWithKey('2.', null, at(2), ' '), undefined);
});

test('moving an item also moves its subtree and rejects changes that would exceed three levels', () => {
  const text = 'Alpha\nBeta\nGamma\nDelta';
  const original = format(text, lines([0, 6, 11, 17], 'ordered').map((line, index) => ({
    ...line, depth: [1, 2, 3, 1][index],
  })));
  const outdent = changeBoardRichTextListWithKey(text, original, at(6), 'Tab', true);
  assert.deepEqual(outdent.format.label.list.map(({ depth }) => depth), [1, 1, 2, 1]);
  const reindent = changeBoardRichTextListWithKey(text, outdent.format, at(6), 'Tab');
  assert.deepEqual(reindent.format, original);

  const exceeding = format(text, lines([0, 6, 11, 17], 'ordered').map((line, index) => ({
    ...line, depth: [1, 1, 2, 3][index],
  })));
  assert.deepEqual(changeBoardRichTextListWithKey(text, exceeding, at(6), 'Tab'), { ok: false, reason: 'depth' });
});

test('paste strips only list markers, rebases remaining text and styles, and refuses broken indentation atomically', () => {
  const text = 'Avant\nAprès';
  const previous = format(text, lines([6]), { runs: [{ start: 6, end: 11, bold: true }] });
  const changed = pasteBoardRichTextList(text, previous, at(0, 6), '- e\u0301\r\n  * 👩‍💻\r\n1. Fin');
  const inserted = 'e\u0301\n👩‍💻\nFin\n';
  assert.deepEqual(changed, { ok: true, value: inserted + 'Après', selection: at(inserted.length), format: format(inserted + 'Après', [
    ...lines([0]), { start: 3, kind: 'bullet', depth: 2 }, ...lines([9], 'ordered'), ...lines([13]),
  ], { runs: [{ start: 13, end: 18, bold: true }] }) });
  assert.deepEqual(pasteBoardRichTextList(text, previous, at(0, 6), '- Premier\n  - Deux\n    - Trois\n      - Trop profond'), { ok: false, reason: 'depth' });
  assert.equal(pasteBoardRichTextList(text, previous, at(2), '- Une liste'), undefined);
  assert.equal(pasteBoardRichTextList(text, previous, at(0, 6), '<ul><li>Corps</li></ul>'), undefined);
});

test('ordinary editing can join item lines without keeping a stale marker in the middle of the merged text', () => {
  const text = 'Un\nDeux\nTrois';
  const previous = format(text, lines([0, 3, 8], 'ordered'), { runs: [{ start: 8, end: 13, underline: true }] });
  const updated = rebaseBoardRichTextDraft(text, 'UnDeux\nTrois', previous, { before: at(2, 3), caret: 2 });
  assert.deepEqual(updated, { ok: true, format: format('UnDeux\nTrois', lines([0, 7], 'ordered'), {
    runs: [{ start: 7, end: 12, underline: true }],
  }) });
});

test('Markdown list paste rebases inline marks onto the unadorned text with exact UTF-16 offsets', () => {
  const text = 'Première\nSeconde';
  assert.deepEqual(pasteBoardRichTextList('', null, at(0), '- **Première**\n- _Seconde_'), {
    ok: true, value: text, selection: at(text.length), format: format(text, lines([0, 9]), { runs: [
      { start: 0, end: 8, bold: true }, { start: 9, end: 16, italic: true },
    ] }),
  });
  const original = 'Alpha Remplacer Omega';
  const styled = format(original, [], { runs: [{ start: 0, end: original.length, underline: true }] });
  assert.deepEqual(pasteBoardRichTextList(original, styled, at(6, 15), '~~mot~~'), {
    ok: true, value: 'Alpha mot Omega', selection: at(9), format: format('Alpha mot Omega', [], { runs: [
      { start: 0, end: 6, underline: true }, { start: 6, end: 9, strikethrough: true }, { start: 9, end: 15, underline: true },
    ] }),
  });
});

test('list commands reject grapheme splits and preserve the codec limit on the number of items', () => {
  assert.deepEqual(toggleBoardRichTextList('e\u0301', null, at(1), 'bullet'), { ok: false, reason: 'invalid' });
  const text = Array(65).fill('Ligne').join('\n');
  assert.deepEqual(toggleBoardRichTextList(text, null, at(0, text.length), 'bullet'), { ok: false, reason: 'invalid' });
  assert.deepEqual(pasteBoardRichTextList('', null, at(0), Array(65).fill('- Ligne').join('\n')), { ok: false, reason: 'invalid' });
});
