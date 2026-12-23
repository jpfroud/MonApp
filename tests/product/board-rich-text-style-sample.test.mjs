import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBoardRichTextSelectionStyle, sampleBoardRichTextSelectionStyle } from '../../src/board-rich-text-selection.ts';

const label = (basis, fields) => ({ version: 1, label: { basis, ...fields } });
const range = (start, end) => ({ start, end });

test('a homogeneous selection samples only visual styles across separate links and list items', () => {
  const text = 'Aa\nBb';
  const original = label(text, { defaults: { family: 'serif', underline: true },
    list: [{ start: 0, depth: 1, kind: 'bullet' }, { start: 3, depth: 1, kind: 'bullet' }],
    runs: [
      { start: 0, end: 2, bold: false, link: 'https://links.example.test/one' },
      { start: 3, end: 5, bold: false, link: 'https://links.example.test/two', color: '#AABBCC' },
    ],
  });
  const before = structuredClone(original);
  assert.deepEqual(sampleBoardRichTextSelectionStyle(text, original, range(1, 4), { bold: true, italic: true, color: '#AbC' }), {
    ok: true, style: { family: 'serif', color: '#aabbcc', bold: false, italic: true, underline: true, strikethrough: false, highlight: null },
  });
  assert.deepEqual(original, before);
});

test('applying a sampled style preserves the target text, list, links and neighbors', () => {
  const sample = sampleBoardRichTextSelectionStyle('X', label('X', { runs: [{ start: 0, end: 1, family: 'mono',
    color: '#112233', strikethrough: true, link: 'https://links.example.test/source' }] }), range(0, 1));
  assert.equal(sample.ok, true);
  const text = 'Alpha\nBeta';
  const targetLink = 'https://links.example.test/target';
  const { highlight, ...applied } = sample.style;
  assert.equal(highlight, null);
  const list = [{ start: 0, depth: 1, kind: 'ordered' }, { start: 6, depth: 2, kind: 'ordered' }];
  const current = label(text, { list, runs: [{ start: 0, end: 5, link: targetLink, bold: true }] });
  const before = structuredClone(current);
  assert.deepEqual(applyBoardRichTextSelectionStyle(text, current, range(1, 4), sample.style), {
    ok: true, format: label(text, { list, runs: [
      { start: 0, end: 1, link: targetLink, bold: true },
      { start: 1, end: 4, link: targetLink, ...applied },
      { start: 4, end: 5, link: targetLink, bold: true },
    ] }),
  });
  assert.deepEqual(current, before);
});

test('plain and mixed ranges are distinct, and sampling respects UTF-16 grapheme boundaries', () => {
  const text = 'e\u0301🤝a';
  const marked = label(text, { runs: [{ start: 2, end: 4, color: '#001122' }] });
  assert.deepEqual(sampleBoardRichTextSelectionStyle(text, marked, range(1, 4)), { ok: false, reason: 'invalid-selection' });
  assert.deepEqual(sampleBoardRichTextSelectionStyle(text, marked, range(2, 5)), { ok: false, reason: 'mixed-style' });
  assert.deepEqual(sampleBoardRichTextSelectionStyle(text, marked, range(0, 2)), {
    ok: true, style: { family: null, color: null, bold: false, italic: false, underline: false, strikethrough: false, highlight: null },
  });
  assert.deepEqual(sampleBoardRichTextSelectionStyle(text, label('stale', { runs: [{ start: 0, end: 1, bold: true }] }), range(0, 2)),
    { ok: false, reason: 'invalid-format' });
});

test('the visual patch rejects link or list fields and refuses unsupported colors', () => {
  for (const patch of [{ color: 'rgb(11 22 33)' }, { link: 'https://links.example.test/' }, { list: [] }]) {
    assert.deepEqual(applyBoardRichTextSelectionStyle('Texte', null, range(0, 5), patch), { ok: false, reason: 'invalid-style' });
  }
  assert.deepEqual(sampleBoardRichTextSelectionStyle('X', null, range(0, 1), { color: '#11223380' }),
    { ok: false, reason: 'invalid-style' });
  const explicit = label('XY', { runs: [{ start: 0, end: 1, color: '#445566' }] });
  const legacyBase = { color: '#11223380' };
  assert.equal(sampleBoardRichTextSelectionStyle('XY', explicit, range(0, 1), legacyBase).style.color, '#445566');
  assert.deepEqual(sampleBoardRichTextSelectionStyle('XY', explicit, range(0, 2), legacyBase), { ok: false, reason: 'invalid-style' });
});
