import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBoardRichTextFragment, pasteBoardRichTextFragment } from '../../src/board-rich-text-fragment.ts';

const label = (basis, fields) => ({ version: 1, label: { basis, ...fields } });
const fragment = (text, fields) => ({ version: 1, text, format: label(text, fields) });
const range = (start, end = start) => ({ start, end });
const link = 'https://links.example.test/source';
const target = 'https://links.example.test/target';

test('capture clips only the selected UTF-16 graphemes and keeps defaults within the fragment', () => {
  const text = 'A e\u0301🤝 Z';
  const source = label(text, { defaults: { family: 'serif', underline: true }, runs: [
    { start: 0, end: 4, bold: true, link }, { start: 6, end: text.length, italic: true, link: target },
  ] });
  const unchanged = structuredClone(source);
  const selected = text.slice(2, 6);
  assert.deepEqual(createBoardRichTextFragment(text, source, range(2, 6)), {
    ok: true, text: selected, fragment: fragment(selected, { runs: [
      { start: 0, end: 2, bold: true, link },
    ], defaults: { family: 'serif', underline: true } }),
  });
  assert.deepEqual(source, unchanged);
  assert.deepEqual(createBoardRichTextFragment(text, source, range(3, 6)), { ok: false });
  assert.deepEqual(createBoardRichTextFragment(text, source, range(2, 5)), { ok: false });
  assert.deepEqual(createBoardRichTextFragment(text, null, range(2, 6)), { ok: true, text: selected, fragment: null });
});

test('capturing a valid default with many gaps does not inflate the stored run count', () => {
  const text = 'ab'.repeat(65) + 'a';
  const defaults = { family: 'serif' };
  const runs = Array.from({ length: 65 }, (_, i) => ({ start: i * 2 + 1, end: i * 2 + 2, bold: true }));
  const result = createBoardRichTextFragment(text, label(text, { defaults, runs }), range(0, text.length));
  assert.deepEqual(result, { ok: true, text, fragment: fragment(text, { defaults, runs }) });
  assert.deepEqual(pasteBoardRichTextFragment('', null, range(0), result.fragment), {
    ok: true, value: text, format: label(text, { defaults, runs }), selection: range(text.length),
  });
  assert.deepEqual(pasteBoardRichTextFragment('voisin', null, range(3), result.fragment), { ok: false });
});

test('a fragment cannot turn an untouched continuation into a new item or attach it to a different preceding item', () => {
  const text = 'A\nB';
  const list = [{ start: 0, kind: 'bullet', depth: 1 }, { start: 2, kind: 'bullet', depth: 1, continuation: true }];
  const previous = label(text, { list });
  const marks = { runs: [{ start: 0, end: 1, underline: true }] };
  assert.deepEqual(pasteBoardRichTextFragment(text, previous, range(2), fragment('X\n', marks)), { ok: false });
  assert.deepEqual(pasteBoardRichTextFragment(text, previous, range(2), fragment('X\n', {
    ...marks, list: [{ start: 0, kind: 'bullet', depth: 1 }],
  })), { ok: false });
  assert.deepEqual(pasteBoardRichTextFragment(text, previous, range(2), fragment('X', marks)), {
    ok: true, value: 'A\nXB', format: label('A\nXB', { list, runs: [{ start: 2, end: 3, underline: true }] }), selection: range(3),
  });
});

test('capture keeps complete list entries, reroots siblings, and does not create a bullet for an isolated continuation', () => {
  const text = 'Titre\nEnfant\nSuite\nAutre\nPied';
  const [head, child, continuation, sibling] = [0, text.indexOf('Enfant'), text.indexOf('Suite'), text.indexOf('Autre')];
  const source = label(text, { list: [
    { start: head, kind: 'ordered', depth: 1 }, { start: child, kind: 'ordered', depth: 2 },
    { start: continuation, kind: 'ordered', depth: 2, continuation: true }, { start: sibling, kind: 'ordered', depth: 2 },
  ] });
  const selected = 'Enfant\nSuite\nAutre';
  assert.deepEqual(createBoardRichTextFragment(text, source, range(child, sibling + 5)), {
    ok: true, text: selected, fragment: fragment(selected, { list: [
      { start: 0, kind: 'ordered', depth: 1 }, { start: 7, kind: 'ordered', depth: 1, continuation: true },
      { start: 13, kind: 'ordered', depth: 1 },
    ] }),
  });
  assert.deepEqual(createBoardRichTextFragment(text, source, range(child + 1, continuation + 4)),
    { ok: true, text: 'nfant\nSuit', fragment: null });
  assert.deepEqual(createBoardRichTextFragment(text, source, range(continuation, continuation + 5)),
    { ok: true, text: 'Suite', fragment: null });
});

test('pasting the same literal text replaces only the selected format and does not extend an existing link', () => {
  const text = 'abcdef';
  const previous = label(text, { defaults: { family: 'mono' }, runs: [{ start: 0, end: 6, link: target, italic: true }] });
  const source = fragment('cd', { runs: [{ start: 0, end: 2, underline: true }] });
  const before = structuredClone([previous, source]);
  assert.deepEqual(pasteBoardRichTextFragment(text, previous, range(2, 4), source), {
    ok: true, value: text, selection: range(4), format: label(text, { defaults: { family: 'mono' }, runs: [
      { start: 0, end: 2, link: target, italic: true }, { start: 2, end: 4, underline: true },
      { start: 4, end: 6, link: target, italic: true },
    ] }),
  });
  assert.deepEqual([previous, source], before);
});

test('a fragment inserts an editable nested list before a complete destination paragraph', () => {
  const text = 'Avant\nAprès';
  const previous = label(text, { runs: [{ start: 6, end: 11, link: target }] });
  const insertion = 'Premier\nEnfant\n';
  const source = fragment(insertion, { list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 8, kind: 'bullet', depth: 2 }],
    runs: [{ start: 0, end: 7, link, family: 'serif' }] });
  const value = 'Avant\nPremier\nEnfant\nAprès';
  assert.deepEqual(pasteBoardRichTextFragment(text, previous, range(6), source), {
    ok: true, value, selection: range(21), format: label(value, { list: [
      { start: 6, kind: 'bullet', depth: 1 }, { start: 14, kind: 'bullet', depth: 2 },
    ], runs: [{ start: 6, end: 13, link, family: 'serif' }, { start: 21, end: 26, link: target }] }),
  });
  // Au milieu d’un mot, ou sans fin de ligne devant la suite, les puces n’ont pas de place : le texte et son style entrent sans elles.
  const inside = pasteBoardRichTextFragment(text, previous, range(2), source);
  assert.equal(inside.value, 'AvPremier\nEnfant\nant\nAprès');
  assert.equal(inside.format.label.list, undefined);
  assert.deepEqual(inside.format.label.runs[0], { start: 2, end: 9, link, family: 'serif' });
  const joined = pasteBoardRichTextFragment(text, previous, range(6), { ...source, text: insertion.trimEnd(),
    format: label(insertion.trimEnd(), { list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 8, kind: 'bullet', depth: 2 }] }),
  });
  assert.deepEqual([joined.value, joined.format.label.list], ['Avant\nPremier\nEnfantAprès', undefined]);
});

test('invalid envelopes, forbidden links, unsupported capabilities and oversized replacements fail atomically', () => {
  const good = fragment('xy', { runs: [{ start: 0, end: 2, link }] });
  const rejected = [
    { ...good, text: 'invalid' }, { ...good, html: '<b>xy</b>' }, { ...good, version: 2 },
    fragment('xy', { runs: [{ start: 0, end: 2, link: 'javascript:alert(1)' }] }),
    fragment('x\n', { list: [{ start: 2, kind: 'bullet', depth: 1 }] }),
  ];
  for (const input of rejected) assert.deepEqual(pasteBoardRichTextFragment('', null, range(0), input), { ok: false });
  assert.deepEqual(pasteBoardRichTextFragment('', null, range(0), good, { lists: true, links: false }), { ok: false });
  assert.deepEqual(pasteBoardRichTextFragment('x'.repeat(8191), null, range(0), good), { ok: false });
  assert.deepEqual(pasteBoardRichTextFragment('e', null, range(1), fragment('\u0301', { runs: [{ start: 0, end: 1, bold: true }] })),
    { ok: false });
});
