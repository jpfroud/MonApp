import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeBoardTextFormat } from '../../server/board-rich-text.mjs';
import { parseBoardRichTextMarkdownLine } from '../../src/board-rich-text-markdown.ts';

test('clipboard Markdown converts local emphasis and monospace with UTF-16 offsets', () => {
  const line = '**C’est** _e\u0301quipe_ ~~fini~~ `👩‍💻` ***deux***';
  const { value, runs } = parseBoardRichTextMarkdownLine(line);
  assert.equal(value, 'C’est e\u0301quipe fini 👩‍💻 deux');
  assert.deepEqual(runs.map(({ start, end, ...style }) => [value.slice(start, end), style]), [
    ['C’est', { bold: true }], ['e\u0301quipe', { italic: true }], ['fini', { strikethrough: true }],
    ['👩‍💻', { family: 'mono' }], ['deux', { bold: true, italic: true }],
  ]);
  assert.deepEqual(normalizeBoardTextFormat({ version: 1, label: { basis: value, runs } }, { kind: 'label', text: value })
    .label.runs, runs);
});

test('literal content remains text and monospace does not apply nested markup', () => {
  const line = '<b>Texte</b> x_y_z 2*3*4 [document](https://example.test/) \\*mot\\*';
  assert.deepEqual(parseBoardRichTextMarkdownLine(line), { value: line, runs: [] });
  assert.deepEqual(parseBoardRichTextMarkdownLine('`**partie**`'), {
    value: '**partie**', runs: [{ start: 0, end: 10, family: 'mono' }],
  });
  const nested = parseBoardRichTextMarkdownLine('**garder _ici_**');
  assert.deepEqual(nested, { value: 'garder ici', runs: [
    { start: 0, end: 7, bold: true }, { start: 7, end: 10, bold: true, italic: true },
  ] });
});

test('Markdown links are native only with the link capability and an authorized destination', () => {
  const text = 'Lire [**le guide**](https://example.test/a_(fr)) ou [l’index](http://example.test).';
  const { value, runs } = parseBoardRichTextMarkdownLine(text, { links: true });
  assert.equal(value, 'Lire le guide ou l’index.');
  assert.deepEqual(runs.map(({ start, end, ...style }) => [value.slice(start, end), style]), [
    ['le guide', { bold: true, link: 'https://example.test/a_(fr)' }],
    ['l’index', { link: 'http://example.test/' }],
  ]);
  assert.deepEqual(normalizeBoardTextFormat({ version: 1, label: { basis: value, runs } }, { kind: 'label', text: value })
    .label.runs, runs);
  const original = 'Voir [le guide](https://example.test/a).';
  assert.deepEqual(parseBoardRichTextMarkdownLine(original), { value: original, runs: [] });
  const literal = '[contact](mailto:contact@example.test) [local](/guide) [accès](https://compte@example.test/) <strong>texte</strong> ![illustration](https://example.test/image.png)';
  assert.deepEqual(parseBoardRichTextMarkdownLine(literal, { links: true }), { value: literal, runs: [] });
});
