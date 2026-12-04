import assert from 'node:assert/strict';
import test from 'node:test';
import { applyBoardRichTextSelectionStyle } from '../../src/board-rich-text-selection.ts';

const apply = (text, previous, start, end, patch) => applyBoardRichTextSelectionStyle(text, previous, { start, end }, patch);
const format = (basis, fields) => ({ version: 1, label: { basis, ...fields } });

test('a selection crosses existing runs and gaps without changing links, lists, or styles outside it', () => {
  const text = 'abcd\nefgh';
  const first = { start: 0, end: 4, link: 'https://example.test/guide', color: '#334455', bold: true };
  const second = { start: 6, end: 9, italic: true };
  const list = [{ start: 0, kind: 'bullet', depth: 1 }, { start: 5, kind: 'bullet', depth: 2 }];
  const defaults = { family: 'sans', underline: true };
  const previous = format(text, { defaults, runs: [first, second], list });
  const before = structuredClone(previous);
  const style = { family: 'serif', underline: false, strikethrough: true };

  const result = apply(text, previous, 2, 8, style);

  assert.deepEqual(result, { ok: true, format: format(text, { defaults, list, runs: [
    { ...first, end: 2 },
    { ...first, start: 2, ...style },
    { start: 4, end: 6, ...style },
    { ...second, end: 8, ...style },
    { ...second, start: 8 },
  ] }) });
  assert.deepEqual(previous, before);
  assert.notEqual(result.format.label.defaults, previous.label.defaults);
  assert.notEqual(result.format.label.list[0], previous.label.list[0]);
});

test('newly equal adjacent runs are recombined, including formerly plain space in the selection', () => {
  const text = 'abcde';
  const previous = format(text, { runs: [{ start: 0, end: 1, bold: true }, { start: 4, end: 5, bold: true }] });
  assert.deepEqual(apply(text, previous, 1, 4, { bold: true }), {
    ok: true, format: format(text, { runs: [{ start: 0, end: 5, bold: true }] }),
  });
});

test('removing an override inherits the object default while explicit false keeps overriding it', () => {
  const text = 'abcd';
  const previous = format(text, { defaults: { underline: true }, runs: [{ start: 0, end: 4, underline: false }] });
  assert.deepEqual(apply(text, previous, 1, 4, { underline: null }), { ok: true, format: format(text, {
    defaults: { underline: true }, runs: [{ start: 0, end: 1, underline: false }],
  }) });
  assert.deepEqual(apply(text, previous, 0, 4, { underline: null }), {
    ok: true, format: format(text, { defaults: { underline: true } }),
  });
  const onlyRun = format(text, { runs: [{ start: 0, end: 4, family: 'mono' }] });
  assert.deepEqual(apply(text, onlyRun, 0, 4, { family: null }), { ok: true, format: null });
  assert.deepEqual(apply(text, null, 0, 4, { family: null }), { ok: true, format: null });
});

test('selection follows textarea LF offsets and cannot split combining or joined emoji graphemes', () => {
  const text = 'A\r\ne\u0301👩‍💻Z';
  const basis = 'A\ne\u0301👩‍💻Z';
  assert.deepEqual(apply(text, null, 2, 9, { italic: true }), {
    ok: true, format: format(basis, { runs: [{ start: 2, end: 9, italic: true }] }),
  });
  for (const [start, end] of [[3, 9], [2, 3], [2, 5], [6, 9], [2, 8], [2, 2], [4, 2], [-1, 4], [1.5, 4], [2, 11]]) {
    assert.deepEqual(apply(text, null, start, end, { bold: true }), { ok: false, reason: 'invalid-selection' });
  }
});

test('unsupported style declarations or a stale format yield distinct validation failures', () => {
  for (const patch of [{}, { family: 'other' }, { family: undefined }, { italic: 1 }, { bold: true, link: 'https://example.test/guide' }]) {
    assert.deepEqual(apply('Test', null, 0, 1, patch), { ok: false, reason: 'invalid-style' });
  }
  const stale = format('Autre', { runs: [{ start: 0, end: 1, bold: true }] });
  assert.deepEqual(apply('Test', stale, 0, 1, { bold: true }), { ok: false, reason: 'invalid-format' });
});

test('the codec limit applies after recombination and refuses a split that would exceed it', () => {
  const text = 'a'.repeat(384);
  const runs = Array.from({ length: 128 }, (_, i) => ({ start: i * 3, end: (i + 1) * 3, bold: i % 2 === 0 }));
  const previous = format(text, { runs });
  assert.deepEqual(apply(text, previous, 1, 2, { bold: true }), { ok: true, format: previous });
  assert.deepEqual(apply(text, previous, 1, 2, { italic: true }), { ok: false, reason: 'invalid-format' });
  assert.equal(previous.label.runs.length, 128);
  assert.deepEqual(previous.label.runs[0], { start: 0, end: 3, bold: true });
});
