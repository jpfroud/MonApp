import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardRichTextLimits, normalizeBoardTextFormat } from '../../server/board-rich-text.mjs';
import { RequestError } from '../../server/validation.mjs';

const label = (basis, fields) => ({ version: 1, label: { basis, ...fields } });
const source = text => ({ kind: 'label', text });
const invalidInput = error => error instanceof RequestError && error.status === 400 && error.code === 'invalid_request';

test('label formatting is canonical, merges identical neighboring runs and keeps explicit false', () => {
  const raw = { label: { runs: [
    { underline: false, family: 'serif', end: 2, start: 0 },
    { start: 2, end: 4, family: 'serif', underline: false },
    { link: 'https://EXAMPLE.test:443/fiche', color: '#AABBCC', start: 4, end: 8 },
  ], defaults: { strikethrough: true, family: 'mono' }, basis: 'motif  x' }, version: 1 };
  const before = structuredClone(raw);
  const expected = label('motif  x', { defaults: { family: 'mono', strikethrough: true }, runs: [
    { start: 0, end: 4, family: 'serif', underline: false },
    { start: 4, end: 8, color: '#aabbcc', link: 'https://example.test/fiche' },
  ] });
  const actual = normalizeBoardTextFormat(raw, source('motif  x'));
  assert.equal(JSON.stringify(actual), JSON.stringify(expected));
  assert.deepEqual(normalizeBoardTextFormat(actual, source('motif  x')), actual);
  assert.deepEqual(raw, before);
  assert.equal(normalizeBoardTextFormat(null, source('texte historique')), null);
});

test('ranges measure graphemes against the same visible text with normalized line endings', () => {
  const text = 'e\u0301👩🏽‍💻\nfin';
  const firstLineEnd = text.indexOf('\n');
  const valid = label(text, { runs: [
    { start: 0, end: 2, bold: true }, { start: 2, end: firstLineEnd, italic: true },
    { start: firstLineEnd + 1, end: text.length, underline: true },
  ] });
  assert.deepEqual(normalizeBoardTextFormat(valid, source(text.replace('\n', '\r\n'))), valid);
  for (const [start, end] of [[0, 1], [1, 2], [2, 3], [2, firstLineEnd - 1]]) {
    assert.throws(() => normalizeBoardTextFormat(label(text, { runs: [{ start, end, bold: true }] }), source(text)), invalidInput);
  }
  assert.throws(() => normalizeBoardTextFormat(valid, source(text.normalize('NFC'))), invalidInput);
  assert.throws(() => normalizeBoardTextFormat(label('x\r\ny', { defaults: { family: 'serif' } }), source('x\r\ny')), invalidInput);
  assert.throws(() => normalizeBoardTextFormat(label('x\ud800', { defaults: { family: 'serif' } }), source('x\ud800')), invalidInput);
});

test('strict shapes, disjoint ordered ranges and safe links reject the entire format', () => {
  const text = 'abcd';
  const style = { start: 0, end: 2, bold: true };
  const invalid = [
    undefined, {}, { ...label(text, { runs: [style] }), version: 2 }, label(text),
    label(text, { rawHtml: '<b>ab</b>', runs: [style] }), label(text, { defaults: { family: 'url(example.test)' } }),
    label(text, { defaults: { weight: 700 } }), label(text, { runs: [{ ...style, bold: 'true' }] }),
    label(text, { runs: [{ start: 0, end: 2 }] }), label(text, { runs: [{ ...style, end: 0 }] }),
    label(text, { runs: [{ ...style, end: 4.1 }] }), label(text, { runs: [{ ...style, end: 5 }] }),
    label(text, { runs: [style, { start: 1, end: 3, italic: true }] }),
    label(text, { runs: [{ start: 2, end: 3, italic: true }, style] }),
    label(text, { runs: [{ ...style, color: 'rgb(0, 0, 0)' }] }),
    ...['demo.html', 'https://user@example.test/', 'https://example.test/x%2', 'https://example.test/ligne\n'].map(link =>
      label(text, { runs: [style, { start: 2, end: 4, link }] })),
  ];
  for (const value of invalid) assert.throws(() => normalizeBoardTextFormat(value, source(text)), invalidInput);
  assert.throws(() => normalizeBoardTextFormat(label(text, { runs: [style] }), source('ancien')), invalidInput);
});

test('list metadata preserves continuations and accepts three levels with stable line anchors', () => {
  const text = 'a\nb\nc\nd\n\ne';
  const ordered = (start, depth) => ({ start, kind: 'ordered', depth });
  const valid = label(text, { list: [ordered(0, 1), { start: 2, kind: 'bullet', depth: 2 },
    ordered(4, 3), { ...ordered(6, 3), continuation: true }, ordered(9, 1)] });
  assert.deepEqual(normalizeBoardTextFormat(valid, source(text)), valid);
  for (const list of [
    [ordered(0, 2)], [ordered(0, 1), ordered(2, 3)], [ordered(0, 1), ordered(2, 4)],
    [ordered(0, 1), ordered(3, 1)], [ordered(0, 1), ordered(0, 1)], [ordered(0, 1), ordered(9, 2)],
    [{ ...ordered(0, 1), continuation: true }], [ordered(0, 1), { start: 2, kind: 'bullet', depth: 1, continuation: true }],
    [ordered(0, 1), { ...ordered(2, 2), continuation: true }],
  ]) assert.throws(() => normalizeBoardTextFormat(label(text, { list }), source(text)), invalidInput);
});

const uuid = value => `12345678-9abc-4def-8abc-${String(value).padStart(12, '0')}`;

test('cell formats are keyed by authorized stable identities and canonical regardless of traversal order', () => {
  const row = uuid(1);
  const first = uuid(2);
  const last = uuid(3);
  const allowed = { kind: 'cells', cells: new Map([[row, new Map([[last, 'Dernière'], [first, 'Première']])]]) };
  const a = { rowId: row, columnId: first, format: { basis: 'Première', defaults: { family: 'serif' } } };
  const b = { rowId: row, columnId: last, format: { basis: 'Dernière', runs: [{ start: 0, end: 3, underline: true }] } };
  const cells = entries => ({ version: 1, cells: entries });
  assert.deepEqual(normalizeBoardTextFormat(cells([b, a]), allowed), cells([a, b]));
  for (const invalid of [cells([]), cells([a, a]), cells([a, { ...b, columnId: uuid(4) }]),
    cells([{ ...a, rowId: uuid(8) }]), cells([{ ...a, columnId: 2 }]),
    cells([a, { ...b, format: { ...b.format, basis: 'Autre texte' } }]),
    { ...cells([a]), label: a.format },
  ]) assert.throws(() => normalizeBoardTextFormat(invalid, allowed), invalidInput);
  assert.throws(() => normalizeBoardTextFormat(cells([a]), source('Première')), invalidInput);
});

test('code unit, interval, list, link, cell and canonical UTF-8 limits are enforced', () => {
  const marks = length => Array.from({ length }, (_, start) => ({ start, end: start + 1, bold: start % 2 === 0 }));
  const runsAtLimit = marks(boardRichTextLimits.runs);
  const text = 'a'.repeat(boardRichTextLimits.text);
  assert.equal(normalizeBoardTextFormat(label(text, { runs: runsAtLimit }), source(text)).label.runs.length, runsAtLimit.length);
  assert.throws(() => normalizeBoardTextFormat(label(text + 'a', { runs: runsAtLimit }), source(text + 'a')), invalidInput);
  assert.throws(() => normalizeBoardTextFormat(label(text, { runs: marks(runsAtLimit.length + 1) }), source(text)), invalidInput);
  const links = Array.from({ length: boardRichTextLimits.links + 1 }, (_, start) => ({ start, end: start + 1, link: `https://example.test/${start}` }));
  assert.throws(() => normalizeBoardTextFormat(label(text, { runs: links }), source(text)), invalidInput);
  const manyLines = 'a\n'.repeat(boardRichTextLimits.list + 1);
  const list = Array.from({ length: boardRichTextLimits.list + 1 }, (_, index) => ({ start: index * 2, kind: 'bullet', depth: 1 }));
  assert.throws(() => normalizeBoardTextFormat(label(manyLines, { list }), source(manyLines)), invalidInput);
  const wide = '漢'.repeat(boardRichTextLimits.text);
  const longLinks = links.slice(0, 6).map(run => ({ ...run, link: `${run.link}/${'a'.repeat(2_000)}` }));
  assert.ok(normalizeBoardTextFormat(label(wide, { runs: longLinks.slice(0, 1) }), source(wide)));
  assert.throws(() => normalizeBoardTextFormat(label(wide, { runs: longLinks }), source(wide)), invalidInput);
  const row = uuid(1);
  const cells = Array.from({ length: boardRichTextLimits.cells + 1 }, (_, index) => ({ rowId: row, columnId: uuid(index + 2),
    format: { basis: 'x', defaults: { family: 'mono' } } }));
  const table = { kind: 'cells', cells: new Map([[row, new Map(cells.map(cell => [cell.columnId, 'x']))]]) };
  assert.throws(() => normalizeBoardTextFormat({ version: 1, cells }, table), invalidInput);
});
