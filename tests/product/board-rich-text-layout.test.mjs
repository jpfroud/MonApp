import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { boardRichTextFontFamilies } from '../../src/board-rich-text-fonts.ts';
import { normalizeBoardRichTextLines, projectBoardRichTextLine } from '../../src/board-rich-text-layout.ts';

const base = { fontSize: 20, fontWeight: 700, normalWeight: 550, fontStyle: 'italic', textColor: '#29263d' };

test('a visual line clips ranges and measures effective styles on the intact graphemes', () => {
  const text = 'A e\u0301 👩‍💻 Z';
  const { width, segments } = projectBoardRichTextLine(text, {
    basis: text,
    defaults: { family: 'serif', underline: true, strikethrough: true },
    runs: [
      { start: 0, end: 4, family: 'mono', bold: false, italic: false, underline: false, color: '#334455' },
      { start: 5, end: 10, strikethrough: false, link: 'https://example.test/guide' },
    ],
  }, { start: 2, end: 11 }, base, (value, { family }) => ({ 'e\u0301': family === 'mono' ? 8 : 0, ' ': 3, '👩‍💻': 13 })[value]);

  assert.equal(width, 27);
  assert.deepEqual(segments.map(({ start, end, x, width }) => [start, end, x, width]), [[2, 4, 0, 8], [4, 5, 8, 3], [5, 10, 11, 13], [10, 11, 24, 3]]);
  assert.deepEqual(segments.map(({ start, end }) => text.slice(start, end)), ['e\u0301', ' ', '👩‍💻', ' ']);
  assert.deepEqual(segments[0].style, { family: 'mono', fontSize: 20, fontWeight: 550, fontStyle: 'normal', color: '#334455', underline: false, strikethrough: true });
  assert.deepEqual(segments[1].style, { family: 'serif', fontSize: 20, fontWeight: 700, fontStyle: 'italic', color: '#29263d', underline: true, strikethrough: true });
  assert.deepEqual(segments[2].style, { ...segments[1].style, strikethrough: false, link: 'https://example.test/guide' });
  assert.deepEqual(segments[3].style, segments[1].style);
});

test('line offsets follow LF normalization and an unrelated format cannot activate styles or links', () => {
  const text = 'Titre\r\nSuite\rFin';
  const normalized = normalizeBoardRichTextLines(text);
  const range = { start: 6, end: 11 };
  const label = { basis: normalized, runs: [{ start: 6, end: 10, family: 'sans', link: 'https://example.test/notice' }] };
  const measure = value => value.length;
  const current = projectBoardRichTextLine(text, label, range, base, measure);
  assert.equal(normalized, 'Titre\nSuite\nFin');
  assert.deepEqual(current.segments.map(({ start, end }) => normalized.slice(start, end)), ['Suit', 'e']);
  assert.equal(current.segments[0].style.link, label.runs[0].link);

  const stale = projectBoardRichTextLine(text, { ...label, basis: 'Texte passé' }, range, base, measure);
  assert.equal(stale.width, 5);
  assert.equal(stale.segments.length, 1);
  assert.equal(stale.segments[0].style.family, undefined);
  assert.equal(stale.segments[0].style.link, undefined);
  assert.equal(stale.segments[0].style.fontWeight, base.fontWeight);
});

test('identical effective segments are measured together and invalid ranges fail closed', () => {
  const text = 'e\u0301TE';
  const all = { start: 0, end: text.length };
  const label = { basis: text, runs: [{ start: 2, end: 3, bold: true }, { start: 3, end: 4, color: base.textColor }] };
  const measured = [];
  const line = projectBoardRichTextLine(text, label, all, base, value => { measured.push(value); return 19; });
  assert.deepEqual(measured, [text]);
  assert.equal(line.segments.length, 1);
  assert.equal(line.width, 19);

  const brokenRun = { basis: text, runs: [{ start: 1, end: 2, link: 'https://example.test/broken' }] };
  assert.equal(projectBoardRichTextLine(text, brokenRun, all, base, () => 10).segments[0].style.link, undefined);
  assert.equal(projectBoardRichTextLine(text, label, { start: 1, end: 4 }, base, () => 10), undefined);
  assert.equal(projectBoardRichTextLine('a\nb', undefined, { start: 0, end: 3 }, base, () => 10), undefined);
  assert.equal(projectBoardRichTextLine(text, label, all, base, () => Infinity), undefined);
  assert.deepEqual(projectBoardRichTextLine('', undefined, { start: 0, end: 0 }, base, () => 10), { width: 0, segments: [] });
});

test('the installed CSS declares the five pinned local faces', () => {
  const css = readFileSync(new URL('../../src/board-rich-text-fonts.css', import.meta.url), 'utf8');
  const inventory = JSON.parse(readFileSync(new URL('../../public/fonts/Noto-rich-text-manifest.json', import.meta.url), 'utf8'));
  const actual = Array.from(css.matchAll(/@font-face\s*\{([^{}]+)\}/g), ([, face]) => [
    /font-family: "([^"]+)";/.exec(face)?.[1],
    /font-style: (normal|italic);/.exec(face)?.[1],
    /url\("\/fonts\/([^"]+)"\) format\("woff2"\);/.exec(face)?.[1],
    /font-weight: (100 900);/.exec(face)?.[1],
    /font-display: (swap);/.exec(face)?.[1],
  ]);
  assert.doesNotMatch(css, /https?:|@import|\blocal\(/i);
  assert.deepEqual(actual, inventory.fonts.map(({ family, style, file }) => [boardRichTextFontFamilies[family], style, file, '100 900', 'swap']));
});
