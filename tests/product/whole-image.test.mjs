import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeVector, isWholeImage } from '../../src/images/whole-image.ts';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvyoAAAAASUVORK5CYII=', 'base64');
/** Un JPEG de deux passes : un en-tête dont la vignette a sa propre fin, des données échappées, une reprise. */
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 6, 0xff, 0xda, 0xff, 0xd9, 0xff, 0xda, 0, 4, 1, 1, 9, 0xff, 0, 8, 0xff, 0xd0, 7, 0xff, 0xda, 0, 4, 1, 1, 5, 5, 0xff, 0xd9]);

test('une image coupée se reconnaît, une image entière suivie d’autre chose reste acceptée', () => {
  assert.equal(isWholeImage(jpeg), true);
  assert.equal(isWholeImage(Uint8Array.from([...jpeg, 0, 0xff, 0xda, 3, 4])), true, 'une photo animée porte une vidéo à la suite');
  for (let length = 12; length < jpeg.length; length += 1) assert.equal(isWholeImage(jpeg.subarray(0, length)), false, `JPEG coupé à ${length}`);
  assert.equal(isWholeImage(png), true);
  assert.equal(isWholeImage(Buffer.concat([png, Buffer.from('fin')])), true);
  for (const length of [20, 40, png.length - 5]) assert.equal(isWholeImage(png.subarray(0, length)), false, `PNG coupé à ${length}`);
  assert.equal(isWholeImage(Buffer.from('RIFF....WEBP')), true, 'un autre format n’est pas jugé');
});

test('un dessin SVG garde ses accents, quel que soit son encodage', () => {
  const body = '<svg xmlns="http://www.w3.org/2000/svg"><text>été à Orléans</text></svg>';
  assert.equal(decodeVector(Buffer.from(`<?xml version="1.0" encoding="ISO-8859-1"?>${body}`, 'latin1')), `<?xml version="1.0"?>${body}`);
  assert.equal(decodeVector(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`<?xml version="1.0" encoding="UTF-16"?>${body}`, 'utf16le')])), `<?xml version="1.0"?>${body}`);
  assert.equal(decodeVector(Buffer.from(body)), body);
  assert.equal(decodeVector(Buffer.from(`<?xml version="1.0" encoding="inconnu"?>${body}`)), `<?xml version="1.0"?>${body}`);
});
