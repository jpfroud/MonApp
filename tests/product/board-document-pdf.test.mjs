import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { encodePublishedDocumentPdf } from '../../src/board-document-pdf.ts';
import { inspectDocumentPdf } from '../support/document-pdf.mjs';

const font = await readFile(new URL('../../src/assets/noto-sans/NotoSans-Regular.ttf', import.meta.url));
const encode = document => encodePublishedDocumentPdf(encodeBoardDocument(document), font.toString('base64'));

function cmapFromPdf(bytes) {
  const raw = Buffer.from(bytes);
  const reference = /\/ToUnicode (\d+) 0 R/u.exec(raw.toString('latin1'))?.[1];
  assert.ok(reference);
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
  const blocks = [
    { id: 'fr', kind: 'paragraph', text: 'Étude, été e\u0301, 23 € et œil.\nhttps://exemple.test <balise>&' },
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
    'Ligne de recette 44', heading, '• Premier élément de liste.', 'Suite au même retrait.',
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
  for (const [value, code] of [['🧪', '1F9EA'], ['日', '65E5'], ['א', '05D0'], ['\u200D', '200D'], ['\u00ad', '00AD'], ['\u0301', '0301'], ['\t', '0009']]) {
    assert.throws(() => encode({ title: 'Avant', blocks: [{ id: 'text', kind: 'paragraph', text: value + ' ensuite' }] }),
      error => error.message.includes('U+' + code) && error.message.includes('Markdown'));
  }
  const empty = encode({ title: '', blocks: [] });
  assert.equal(empty.name, 'Document.pdf');
  assert.deepEqual((await inspectDocumentPdf(await empty.blob.arrayBuffer())).map(page => page.text), ['Document sans titre']);
  assert.equal(encode({ title: 'CON', blocks: [] }).name, 'Document.pdf');
});

test('each documented code point has a unique mapping in the released Noto face', async () => {
  const ranges = [[0x20, 0x7e], [0xa0, 0xac], [0xae, 0xff]];
  const points = ranges.flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, index) => first + index));
  points.push(0x0152, 0x0153, 0x0178, 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x202f, 0x20ac);
  const fields = points.map(value => String.fromCodePoint(value)).join('');
  const pdf = encode({ title: 'Jeu de caractères', blocks: [{ id: 'all', kind: 'paragraph', text: fields }] });
  const cmap = cmapFromPdf(await pdf.blob.arrayBuffer());
  const byUnicode = new Map([...cmap.matchAll(/^<([0-9a-f]{4})> *<([0-9a-f]{4})>$/gimu)]
    .map(([, glyph, unicode]) => [Number.parseInt(unicode, 16), Number.parseInt(glyph, 16)]));
  const glyphs = points.map(point => {
    const glyph = byUnicode.get(point);
    assert.ok(glyph, 'Missing U+' + point.toString(16).toUpperCase());
    return glyph;
  });
  assert.equal(new Set(glyphs).size, points.length);
});
