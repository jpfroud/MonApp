import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { attachmentPagesInput } from '../../server/attachment-pages.mjs';

const segment = (marker, data) => Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255, ...data]);
const imageUrl = bytes => `data:image/jpeg;base64,${bytes.toString('base64')}`;
const soi = Buffer.from([0xff, 0xd8]);
const eoi = Buffer.from([0xff, 0xd9]);
const jfif = segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);

function jpeg({ width = 320, height = 240, metadata = [jfif], quantizers = true, huffman = true, scanComponent = 1 } = {}) {
  const codes = [1, ...Array(15).fill(0), 0];
  // This grayscale image has one zero DC code and one end-of-block code per block.
  const bits = Math.ceil(width / 8) * Math.ceil(height / 8) * 2;
  const data = Buffer.alloc(Math.ceil(bits / 8));
  if (bits % 8) data[data.length - 1] = (1 << (8 - bits % 8)) - 1;
  return Buffer.concat([
    soi, ...metadata,
    ...(quantizers ? [segment(0xdb, [0, ...Array(64).fill(1)])] : []),
    segment(0xc0, [8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]),
    ...(huffman ? [segment(0xc4, [0, ...codes, 0x10, ...codes])] : []),
    segment(0xda, [1, scanComponent, 0, 0, 63, 0]), data, eoi,
  ]);
}

function placement(bytes, count = 1) {
  const url = imageUrl(bytes);
  return { requestId: randomUUID(), x: 0, y: 0,
    pages: Array.from({ length: count }, (_, index) => ({ number: index + 1, w: 720, h: 540, url })) };
}

test('PDF pages accept structurally valid JPEG and preserve bounded canvas metadata and URL bytes', () => {
  const exif = segment(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const icc = segment(0xe2, [...Buffer.from('ICC_PROFILE\0', 'ascii'), 1, 1, ...Buffer.alloc(512)]);
  const input = placement(jpeg({ metadata: [exif, jfif, icc] }));
  assert.deepEqual(attachmentPagesInput(input), input);
  assert.equal(attachmentPagesInput(placement(jpeg({ metadata: [] }))).pages[0].number, 1);
  const oversizedIcc = segment(0xe2, [...Buffer.from('ICC_PROFILE\0', 'ascii'), 1, 1, ...Buffer.alloc(32 * 1024)]);
  for (const bytes of [
    jpeg({ quantizers: false }), jpeg({ huffman: false }), jpeg({ scanComponent: 2 }), jpeg({ width: 1601 }),
    jpeg({ metadata: [segment(0xfe, Buffer.from('Texte de recette'))] }),
    jpeg({ metadata: [segment(0xe1, Buffer.from('Métadonnées inconnues'))] }),
    jpeg({ metadata: [oversizedIcc] }),
    Buffer.concat([jpeg(), Buffer.of(0)]),
  ]) assert.throws(() => attachmentPagesInput(placement(bytes)), { code: 'invalid_request' });
});

test('PDF page selection bounds decoded pixels independently of its JPEG bytes', () => {
  assert.equal(attachmentPagesInput(placement(jpeg({ width: 960, height: 1280 }), 30)).pages.length, 30);
  const atLimit = jpeg({ width: 1600, height: 1250 });
  assert.equal(attachmentPagesInput(placement(atLimit, 20)).pages.length, 20);
  assert.throws(() => attachmentPagesInput(placement(atLimit, 21)), { code: 'attachment_pages_too_large', status: 413 });
});
