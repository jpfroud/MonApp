import assert from 'node:assert/strict';
import { test } from 'node:test';
import { oversizedPicture } from '../../server/picture-size.mjs';
import { boardObjectInput } from '../../server/validation.mjs';
import { checkDrawioXml } from '../../src/drawio-xml.ts';
import { prepareExternalBoardPaste } from '../../src/external-board-paste.ts';
import { vectorFromText } from '../../src/image-formats.ts';
import { parseMermaidClass } from '../../src/mermaid-class.ts';
import { parseMermaidEr } from '../../src/mermaid-er.ts';
import { parseMermaidState } from '../../src/mermaid-state.ts';
import { plainLabelFormat, readRichCanvasTextLayout } from '../../src/board-rich-text-canvas.ts';
import { plainCanvasLines } from '../../src/plain-text-lines.ts';
import { outsideLabelBounds } from '../../src/shape-geometry.ts';
import { stickyTextLayout } from '../../src/sticky-text-layout.ts';
import { frameOutlineDash, mostDashes } from '../../server/frame-appearance.mjs';
import { connectionGeometry } from '../../src/connection-line.ts';

const url = (bytes, type = 'png') => `data:image/${type};base64,${Buffer.from(bytes).toString('base64')}`;
const u16 = value => [value >> 8, value & 255], le16 = value => [value & 255, value >> 8], le24 = value => [value & 255, value >> 8 & 255, value >> 16];
const u32 = value => [...u16(value >>> 16), ...u16(value & 0xffff)];
const text = value => [...Buffer.from(value, 'latin1')];
const zeros = count => Array(count).fill(0);
/** Les en-têtes seuls : c’est là que chaque format annonce sa taille. */
const headers = {
  png: (w, h) => [...text('\x89PNG\r\n\x1a\n'), ...u32(13), ...text('IHDR'), ...u32(w), ...u32(h), 1, 0, 0, 0, 0],
  gif: (w, h) => [...text('GIF89a'), ...le16(w), ...le16(h), 0, 0, 0],
  jpeg: (w, h) => [0xff, 0xd8, 0xff, 0xe0, ...u16(4), 1, 2, 7, 7, 0xff, 0xff, 0xc2, ...u16(11), 8, ...u16(h), ...u16(w), 1, 0, 0, 0],
  webp: (w, h) => [...text('RIFF'), ...zeros(4), ...text('WEBPVP8X'), ...zeros(8), ...le24(w - 1), ...le24(h - 1)],
  avif: (w, h) => [...u32(16), ...text('ftypavif'), ...zeros(4), ...u32(20), ...text('ispe'), ...zeros(4), ...u32(w), ...u32(h)],
};
headers['gif à l’écran minuscule'] = (w, h) => [...text('GIF89a'), 1, 0, 1, 0, 0x80, 0, 0, ...zeros(6), 0x21, 0xf9, 4, 0, 0, 0, 0, 0, 0x2c, ...zeros(4), ...le16(w), ...le16(h), 0];
headers['avif animé'] = (w, h) => [...u32(16), ...text('ftypavis'), ...zeros(4), ...text('av01'), ...zeros(6), ...u16(1), ...zeros(16), ...u16(w), ...u16(h)];
headers['webp sans perte'] = (w, h) => { const packed = (w - 1 | (h - 1) << 14) >>> 0; return [...text('RIFF'), ...zeros(4), ...text('WEBPVP8L'), ...zeros(4), 0x2f, ...u32(packed).reverse(), ...zeros(6)]; };
headers['webp simple'] = (w, h) => [...text('RIFF'), ...zeros(4), ...text('WEBPVP8 '), ...zeros(4), ...zeros(3), 0x9d, 1, 0x2a, ...le16(w), ...le16(h)];

test('a picture that announces too many pixels is refused, whatever type its address claims', () => {
  for (const [format, header] of Object.entries(headers)) {
    assert.equal(oversizedPicture(url(header(4000, 5000))), false, format);
    assert.equal(oversizedPicture(url(header(16_000, 16_000))), true, `${format}, annoncé en PNG`);
  }
  for (const start of ['BM', '\0\0\x01\0', 'II*\0', 'MM\0*', '\xff\x0a']) assert.equal(oversizedPicture(url([...text(start), ...zeros(40)])), true);
  for (const type of ['png', 'jpeg', 'gif', 'webp', 'avif']) assert.equal(oversizedPicture(url([0], type)), false, 'un contenu illisible ne se décode pas');
  const image = (w, h) => ({ id: 'image', type: 'image', x: 0, y: 0, w: 100, h: 100, url: url(headers.png(w, h)) });
  assert.equal(boardObjectInput(image(400, 300)).url, image(400, 300).url);
  assert.throws(() => boardObjectInput(image(16_000, 16_000)), /trop grande/u);
});

test('a drawing or a diagram made to freeze the page is read in one pass', t => {
  const parsed = [];
  globalThis.DOMParser = class { parseFromString(source) { parsed.push(source); return { documentElement: { namespaceURI: /<svg[^>]* xmlns=/u.test(source.slice(0, 200)) ? 'http://www.w3.org/2000/svg' : null, localName: 'svg' }, querySelector: () => null }; } };
  t.after(() => { delete globalThis.DOMParser; });
  const started = performance.now();
  vectorFromText('<svg '.repeat(400_000) + ' xmlns=</svg>');
  assert.throws(() => checkDrawioXml('<mxfile>' + '<!--'.repeat(500_000)), /invalide/u);
  assert.ok(performance.now() - started < 1000);
  vectorFromText('<svg width="1"><g/></svg>');
  assert.equal(parsed.at(-1), '<svg xmlns="http://www.w3.org/2000/svg" width="1"><g/></svg>');
  vectorFromText('<?xml version="1.0"?><!-- <svg xmln> --><svg width="1"><g/></svg>');
  assert.equal(parsed.at(-1), '<?xml version="1.0"?><!-- <svg xmln> --><svg xmlns="http://www.w3.org/2000/svg" width="1"><g/></svg>');
  const named = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
  vectorFromText(named);
  assert.equal(parsed.at(-1), named);
  assert.doesNotThrow(() => checkDrawioXml('<mxfile><!-- <refusé/> --><diagram/></mxfile>'));
});

test('a pasted text or a Mermaid label made of blanks is read in one pass', () => {
  const blanks = ' '.repeat(65_000);
  const started = performance.now();
  prepareExternalBoardPaste('a\nb' + '\n'.repeat(200_000) + 'c');
  assert.throws(() => parseMermaidClass(`classDiagram\nA:${blanks}\u2028x`));
  assert.throws(() => parseMermaidEr(`erDiagram\nA||--||B:${blanks}a"`));
  assert.throws(() => parseMermaidState(`stateDiagram\na:${blanks}\u2028x`));
  assert.ok(performance.now() - started < 1500);
});

test('a long text that fits on one line is not measured again for each of its words', () => {
  for (const text of ['a '.repeat(4096), 'a ? ? '.repeat(1365), `a${' ?'.repeat(4095)}`, 'x'.repeat(8192), `${'x'.repeat(8000)} b`]) for (const width of [20, 30_000, 1e6]) {
    let measured = 0;
    plainCanvasLines(text, { width, height: 1e9 }, 10, value => { measured += value.length; return value.length * 5; });
    assert.ok(measured < 600_000, `${text.slice(0, 6)}… sur ${width} : ${measured} caractères mesurés`);
  }
});

test('the label under a BPMN symbol is estimated once, not at every frame', () => {
  let read = 0;
  const { toLowerCase } = String.prototype;
  String.prototype.toLowerCase = function counted() { read++; return toLowerCase.call(this); };
  const symbol = extra => ({ id: 'symbole', type: 'rect', shape: 'bpmn-start', x: 0, y: 0, w: 88, h: 88, text: 'a '.repeat(4096), fontSize: 0.01, ...extra });
  try {
    const object = symbol(), first = outsideLabelBounds(object);
    assert.ok(read > 0);
    read = 0;
    assert.deepEqual(outsideLabelBounds(object), first);
    assert.equal(read, 0);
    Object.assign(object, { text: 'Un libellé plus long que son symbole', fontSize: 17 });
    assert.deepEqual(outsideLabelBounds(object), outsideLabelBounds({ ...object }));
  } finally { String.prototype.toLowerCase = toLowerCase; }
});

test('a sticky or a rich label of any shape is laid out without measuring its text over and over', t => {
  let measured = 0;
  const context = { font: '', measureText(text) { measured += text.length; const size = Number(/([\d.e+-]+)px/u.exec(this.font)?.[1] ?? 16); return { width: text.length * size * 0.55, fontBoundingBoxAscent: size * 0.8, fontBoundingBoxDescent: size * 0.2 }; } };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => { delete globalThis.document; });
  const texts = ['a '.repeat(4096), 'a ? '.repeat(2048), 'x'.repeat(8192)];
  const shapes = [{ w: 1e6, h: 1 }, { w: 1, h: 1e6 }, { w: 300, h: 200, fontSize: 1e-6 }, { w: 300, h: 200 }];
  for (const [rank, text] of texts.entries()) for (const [index, shape] of shapes.entries()) for (const type of ['sticky', 'rect']) {
    const object = { id: `${type}-${rank}-${index}`, type, x: 0, y: 0, text, ...shape };
    measured = 0;
    if (type === 'sticky') stickyTextLayout(object);
    readRichCanvasTextLayout(object, text, plainLabelFormat(text), { x: 0, y: 0, width: object.w, height: object.h }, '#111111');
    assert.ok(measured < 5_000_000, `${type} ${JSON.stringify(shape)}, ${text.slice(0, 4)}… : ${measured} caractères mesurés`);
  }
});

test('a dashed outline of any size keeps a bounded number of dashes', () => {
  const count = (dash, length) => length / dash.reduce((sum, part) => sum + part, 0);
  for (const pattern of ['dashed', 'dotted']) {
    assert.ok(count(frameOutlineDash(pattern, 0.01, 4e6), 4e6) <= mostDashes * 1.001);
    assert.deepEqual(frameOutlineDash(pattern, 2, 40_000), frameOutlineDash(pattern, 2, 100), 'une zone ordinaire garde ses tirets');
    const line = strokeWidth => connectionGeometry({ id: 'trait', type: 'line', x: 0, y: 0, w: 1e6, h: 1e6, linePattern: pattern, strokeWidth }, new Map());
    assert.ok(count(line(0.05).dash, Math.hypot(1e6, 1e6)) <= mostDashes * 1.001);
  }
});
