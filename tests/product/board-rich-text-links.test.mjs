import assert from 'node:assert/strict';
import test from 'node:test';
import { boardRichTextLinks } from '../../src/board-rich-text-links.ts';
import { applyBoardRichTextSelectionLink } from '../../src/board-rich-text-selection.ts';

const first = 'https://example.test/first';
const second = 'https://example.test/second';
const text = 'Plan et note';
const format = { version: 1, label: { basis: text, list: [{ start: 0, depth: 1, kind: 'bullet' }], runs: [
  { start: 0, end: 2, bold: true, link: first },
  { start: 2, end: 4, link: first },
  { start: 8, end: 12, italic: true, link: second },
] } };

test('one continuous link spans style boundaries and a second link has a separate accessible label', () => {
  assert.deepEqual(boardRichTextLinks(text, format), [
    { start: 0, end: 4, href: first, label: 'Plan' },
    { start: 8, end: 12, href: second, label: 'note' },
  ]);
  assert.deepEqual(boardRichTextLinks('Autre texte', format), []);
  assert.deepEqual(boardRichTextLinks(text, { version: 1, label: { basis: text, runs: [
    { start: 0, end: 4, link: 'javascript:example' },
  ] } }), []);
  const same = applyBoardRichTextSelectionLink(text, format, { start: 8, end: 12 }, first);
  assert.equal(same.ok, true);
  assert.deepEqual(boardRichTextLinks(text, same.format).map(link => link.label), ['Plan', 'note']);
});

test('application and removal only change the link on the selected range', () => {
  const replaced = applyBoardRichTextSelectionLink(text, format, { start: 0, end: 4 }, 'HTTPS://EXAMPLE.TEST/new');
  assert.equal(replaced.ok, true);
  assert.deepEqual(replaced.format.label.runs, [
    { start: 0, end: 2, bold: true, link: 'https://example.test/new' },
    { start: 2, end: 4, link: 'https://example.test/new' },
    { start: 8, end: 12, italic: true, link: second },
  ]);
  assert.deepEqual(replaced.format.label.list, format.label.list);

  const removed = applyBoardRichTextSelectionLink(text, replaced.format, { start: 0, end: 4 }, null);
  assert.equal(removed.ok, true);
  assert.deepEqual(removed.format.label.runs, [
    { start: 0, end: 2, bold: true },
    { start: 8, end: 12, italic: true, link: second },
  ]);
  assert.deepEqual(boardRichTextLinks(text, removed.format).map(link => link.href), [second]);
});

test('invalid addresses, empty selections and cut graphemes fail before any replacement', () => {
  for (const link of ['javascript:example', 'https://secret@example.test/', 'https://example.test/%f', 'https://example.test/ white']) {
    assert.deepEqual(applyBoardRichTextSelectionLink(text, format, { start: 0, end: 4 }, link),
      { ok: false, reason: 'invalid-style' });
  }
  assert.deepEqual(applyBoardRichTextSelectionLink(text, format, { start: 0, end: 0 }, first),
    { ok: false, reason: 'invalid-selection' });
  assert.deepEqual(applyBoardRichTextSelectionLink('e\u0301mot', null, { start: 1, end: 5 }, first),
    { ok: false, reason: 'invalid-selection' });
  assert.deepEqual(boardRichTextLinks(text, format).map(link => link.href), [first, second]);
});
