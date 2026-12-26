import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { boardDocumentLimits, encodeBoardDocument } from '../../server/board-document.mjs';
import { encodePublishedDocumentPdf } from '../../src/board-document-pdf.ts';
import { inspectDocumentPdf } from '../support/document-pdf.mjs';

const font = await readFile(new URL('../../src/assets/noto-sans/NotoSans-Regular.ttf', import.meta.url));
const encode = document => encodePublishedDocumentPdf(encodeBoardDocument(document), font.toString('base64'));

function cmapFromPdf(bytes) {
  const raw = Buffer.from(bytes);
  const reference = /\/ToUnicode (\d+) 0 R/u.exec(raw.toString('latin1'))?.[1];
  assert.ok(reference);
  return streamFromPdf(raw, reference);
}

function streamFromPdf(raw, reference) {
  const object = raw.indexOf('\n' + reference + ' 0 obj\n');
  assert.ok(object >= 0);
  const marker = '\nstream\n';
  const start = raw.indexOf(marker, object);
  assert.ok(start > object);
  const dictionary = raw.toString('latin1', object, start);
  const length = Number(/\/Length (\d+)/u.exec(dictionary)?.[1]);
  assert.ok(length > 0);
  const contents = raw.subarray(start + marker.length, start + marker.length + length);
  return (/\/FlateDecode/u.test(dictionary) ? inflateSync(contents) : contents).toString('ascii');
}

test('published PDF uses embedded selectable text, follows A4 geometry and preserves order across pages', async () => {
  assert.equal(createHash('sha256').update(font).digest('hex'),
    '478c558ea716033cd60c03438f628dfa75694dcf6b5f6d505a2f05fd2b4f3823');
  const title = 'Œuvre publiée «\u00a0A\u202f»';
  const heading = 'Décisions et actions';
  const longWord = 'Longmot'.repeat(32);
  const typography = 'Relevé A‑3 · −12 ℃ · 8 ‰ · № 18 · 30 ₴, 45 ₺, 55 ₽.';
  const blocks = [
    { id: 'fr', kind: 'paragraph', text: 'Étude, été e\u0301, 23 € et œil.\nhttps://exemple.test <balise>&' },
    { id: 'typography', kind: 'paragraph', text: typography },
    { id: 'fill', kind: 'paragraph', text: Array.from({ length: 44 }, (_, index) => 'Ligne de recette ' + (index + 1)).join('\n') },
    { id: 'heading', kind: 'heading', text: heading },
    { id: 'bullet', kind: 'bullet', text: 'Premier élément de liste.\nSuite au même retrait.' },
    { id: 'done', kind: 'checklist', text: 'Valider l’œuvre.', checked: true },
    { id: 'todo', kind: 'checklist', text: 'Relire le compte rendu.', checked: false },
    { id: 'end', kind: 'paragraph', text: longWord + '\nFIN DU DOCUMENT' + '\n'.repeat(54) },
  ];
  const { blob, name } = encode({ title, blocks });
  assert.equal(name, title + '.pdf');
  assert.equal(blob.type, 'application/pdf');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pdfObjects = Buffer.from(bytes).toString('latin1');
  assert.match(pdfObjects, /\/FontFile2\b/u);
  assert.doesNotMatch(pdfObjects, /\/Annots\b|\/Subtype \/Image\b/u);

  const cmap = cmapFromPdf(bytes);
  // Readers can normalize spaces. Verify that all three glyphs carry their own document mapping.
  for (const point of ['0020', '00a0', '202f']) {
    assert.match(cmap, new RegExp('^<[0-9a-f]{4}> *<' + point + '>$', 'imu'));
  }
  const pages = await inspectDocumentPdf(bytes);
  assert.ok(pages.length >= 2);
  for (const page of pages) {
    assert.ok(Math.abs(page.width - 595.28) < 0.1);
    assert.ok(Math.abs(page.height - 841.89) < 0.1);
    assert.ok(page.text, 'No empty page after terminal line breaks');
    for (const { transform, width } of page.items) {
      assert.ok(transform[4] >= 51 && transform[4] + width <= page.width - 50, 'Text within margins');
      assert.ok(transform[5] >= 50 && transform[5] < page.height - 50, 'Text within page height');
    }
  }
  const text = pages.map(page => page.text).join(' ');
  for (const content of ['Œuvre publiée « A »', 'Étude, été é, 23 € et œil.', 'https://exemple.test <balise>&',
    typography, 'Ligne de recette 44', heading, '• Premier élément de liste.', 'Suite au même retrait.',
    '[x] Valider l’œuvre.', '[ ] Relire le compte rendu.', 'FIN DU DOCUMENT']) assert.ok(text.includes(content), content);
  assert.ok(text.replace(/\s+/gu, '').includes(longWord));
  assert.ok(text.indexOf(heading) > text.indexOf('Ligne de recette 44'));
  assert.ok(pages.some(page => page.text.includes(heading) && page.text.includes('Premier élément de liste.')));
  const titleItem = pages[0].items.find(item => item.str.startsWith('Œuvre publiée'));
  const headingItem = pages.flatMap(page => page.items).find(item => item.str === heading);
  const bodyItem = pages[0].items.find(item => item.str.startsWith('Étude'));
  assert.ok(titleItem.height > headingItem.height && headingItem.height > bodyItem.height);
});

test('unsupported characters stop the whole export and empty documents have a safe title', async () => {
  for (const [value, code] of [
    ['🧪', '1F9EA'], ['日', '65E5'], ['א', '05D0'], ['ع', '0639'], ['\u202e', '202E'], ['\u200D', '200D'],
    ['\u00ad', '00AD'], ['q\u0301', '0301'], ['A\ufe0f', 'FE0F'], ['Ϣ', '03E2'], ['\u0483', '0483'], ['\t', '0009'],
    ['≤', '2264'], ['→', '2192'], ['☑', '2611'],
  ]) {
    assert.throws(() => encode({ title: 'Avant', blocks: [{ id: 'text', kind: 'paragraph', text: value + ' ensuite' }] }),
      error => error.message.includes('U+' + code) && error.message.includes('Markdown'));
  }
  const empty = encode({ title: '', blocks: [] });
  assert.equal(empty.name, 'Document.pdf');
  assert.deepEqual((await inspectDocumentPdf(await empty.blob.arrayBuffer())).map(page => page.text), ['Document sans titre']);
  assert.equal(encode({ title: 'CON', blocks: [] }).name, 'Document.pdf');
});

function sequence(first, last) {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

function hexadecimal(point) {
  return point.toString(16).padStart(4, '0');
}

function repertoire() {
  const historical = [...sequence(0x20, 0x7e), ...sequence(0xa0, 0xac), ...sequence(0xae, 0xff),
    0x0152, 0x0153, 0x0178, 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x202f, 0x20ac];
  const alphabetBlocks = [[0x0100, 0x024f], [0x0370, 0x03ff], [0x0400, 0x052f], [0x1e00, 0x1fff]];
  const letters = alphabetBlocks.flatMap(([first, last]) => sequence(first, last)).filter(point => {
    const character = String.fromCodePoint(point);
    return /\p{L}/u.test(character) && !/\p{Script=Coptic}/u.test(character) && character.normalize('NFC') === character;
  });
  const typography = Array.from('‐‑‒―‚‛„‟†‡‰‱′″‴‹›⁄₴₺₽℃℉№™−', character => character.codePointAt(0));
  return [...new Set([...historical, ...letters, ...typography])].sort((a, b) => a - b);
}

test('PDF text preserves the exact NFC repertoire, spaces and casing at the published document limit', async () => {
  const points = repertoire();
  assert.equal(points.length, 1429);
  assert.equal(createHash('sha256').update(points.map(point => hexadecimal(point) + '\n').join('')).digest('hex'),
    '914334d9c2a5a908adc1e11982d984d1fe8192a91bd3eb50c3fe089c36337318');

  const census = [];
  for (let start = 0; start < points.length; start += 35) {
    census.push('[' + String.fromCodePoint(...points.slice(start, start + 35)) + ']');
  }
  const title = 'ČESKÝ — Ω Ёлка';
  const heading = 'Άλφα µ μ Σ σ ς Ω ά';
  const sample = '  Ёё е\u0308 Іі Її Ӏӏ\u00a0B C\u202fD E  F  ';
  const longWord = 'Календарь'.repeat(30);
  function maximalBlock(id, seed) {
    return { id, kind: 'paragraph', text: seed.repeat(Math.ceil(boardDocumentLimits.block / seed.length)).slice(0, boardDocumentLimits.block) };
  }
  const last = { id: 'tail', kind: 'paragraph', text: '' };
  const blocks = [
    { id: 'all', kind: 'paragraph', text: census.join('\n') },
    { id: 'heading', kind: 'heading', text: heading },
    { id: 'checked', kind: 'checklist', text: sample + '\n' + longWord, checked: true },
    maximalBlock('el', '  Καλημέρα κόσμε\u202f!  '),
    maximalBlock('uk', '  Чіткий план роботи  '),
    { id: 'mix', kind: 'paragraph', text: ' Latin ελληνικά кирилиця '.repeat(24) },
    last,
  ];
  const limit = boardDocumentLimits.encoded;
  const padding = limit - encodeBoardDocument({ title, blocks }).length;
  assert.ok(padding > 0 && padding <= boardDocumentLimits.block);
  last.text = 'ą'.repeat(padding);
  assert.equal(encodeBoardDocument({ title, blocks }).length, limit);
  const bytes = Buffer.from(await encode({ title, blocks }).blob.arrayBuffer());
  const pdfObjectText = bytes.toString('latin1');
  assert.match(pdfObjectText, /\/FontFile2\b/u);
  assert.doesNotMatch(pdfObjectText, /\/Subtype \/Image\b/u);
  assert.equal([...pdfObjectText.matchAll(/\/ToUnicode (\d+) 0 R/gu)].length, 1);

  const mappings = [...cmapFromPdf(bytes).matchAll(/\bbeginbfchar\s*([\s\S]*?)\s*endbfchar\b/gu)];
  const pairs = mappings.flatMap(([, mapping]) => [...mapping.matchAll(/^<([0-9a-f]{4})> *<([0-9a-f]{4})>$/gimu)]
    .map(([, glyph, unicode]) => [Number.parseInt(glyph, 16), Number.parseInt(unicode, 16)]));
  const byGlyph = new Map(pairs);
  const byPoint = new Map(pairs.map(([glyph, unicode]) => [unicode, glyph]));
  assert.equal(pairs.length, points.length);
  assert.equal(byGlyph.size, pairs.length);
  assert.equal(byPoint.size, pairs.length);
  assert.ok(!byGlyph.has(0));
  const canonicalPairs = points.map(point => {
    assert.ok(byPoint.has(point), 'Missing PDF mapping for U+' + hexadecimal(point));
    return hexadecimal(point) + ':' + hexadecimal(byPoint.get(point)) + '\n';
  }).join('');
  // Independent pin of code point → GID pairs from the embedded TTF cmap, without jsPDF.
  assert.equal(createHash('sha256').update(canonicalPairs).digest('hex'),
    '1ef66c83d0276cf1b8f8a089e047d65898423fc0943224b1bb38b70a2678dcbe');

  const pageStreams = [...pdfObjectText.matchAll(/\/Contents (\d+) 0 R/gu)]
    .map(([, reference]) => streamFromPdf(bytes, reference));
  assert.ok(pageStreams.length > 1);
  assert.ok(pageStreams.every(page => / Tj\b/u.test(page)));
  const glyphs = pageStreams.flatMap(page => [...page.matchAll(/<([0-9a-f]+)> Tj/gimu)]
    .flatMap(([, encoded]) => {
      assert.equal(encoded.length % 4, 0);
      return encoded.match(/.{4}/gu).map(glyph => {
        const point = byGlyph.get(Number.parseInt(glyph, 16));
        assert.ok(point, 'Fallback glyph or missing mapping');
        return String.fromCodePoint(point);
      });
    }));
  const expectedText = [title, ...blocks.map(block => (block.checked ? '[x]' : '') + block.text)]
    .join('').normalize('NFC').replaceAll('\n', '');
  assert.equal(glyphs.join(''), expectedText);
});

