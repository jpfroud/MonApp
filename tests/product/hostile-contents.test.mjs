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
