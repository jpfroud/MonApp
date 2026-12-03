import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { boardCoverBodyLimit, boardCoverByteLimit, boardCoversSchema, createBoardCovers,
  decodeBoardCoverBase64, validateBoardCoverJpeg } from '../../server/board-covers.mjs';
import { visioProgressiveColorScansFixture } from '../browser/fixtures/visio.mjs';

function segment(marker, bytes = []) {
  const size = bytes.length + 2;
  return Buffer.from([0xff, marker, size >> 8, size & 255, ...bytes]);
}

const soi = Buffer.from([0xff, 0xd8]);
const eoi = Buffer.from([0xff, 0xd9]);
const jfif = segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const validCodes = [1, ...Array(15).fill(0), 0];
const huffman = segment(0xc4, [0, ...validCodes, 0x10, ...validCodes]);

function jpeg({ progressive = false, width = 480, height = 270, quantizer = 1, table = huffman } = {}) {
  const frame = segment(progressive ? 0xc2 : 0xc0, [8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]);
  const quant = segment(0xdb, [0, ...Array(64).fill(quantizer)]);
  const scan = (first, last, approximation) => segment(0xda, [1, 1, 0, first, last, approximation]);
  // Gray samples with zero DC and AC. Each block has one zero bit for DC and one for end-of-band.
  const blocks = Math.ceil(width / 8) * Math.ceil(height / 8);
  const entropy = Buffer.alloc(Math.ceil(blocks / 8));
  const data = progressive
    ? [scan(0, 0, 1), entropy, scan(1, 63, 0), entropy, scan(0, 0, 0x10), entropy]
    : [scan(0, 63, 0), Buffer.alloc(Math.ceil(blocks * 2 / 8))];
  return Buffer.concat([soi, jfif, quant, frame, table, ...data, eoi]);
}

test('validates 480 × 270 baseline and multipass progressive JPEG structures', () => {
  for (const bytes of [jpeg(), jpeg({ progressive: true })]) {
    assert.equal(validateBoardCoverJpeg(bytes), bytes);
    const encoded = bytes.toString('base64');
    assert.ok(encoded.length + 256 <= boardCoverBodyLimit);
    assert.deepEqual(decodeBoardCoverBase64(encoded), bytes);
  }
});

test('board covers preserve acceptance of existing JPEG progressive quantization streams', () => {
  const bytes = visioProgressiveColorScansFixture({ width: 480, height: 270, firstComponentQuantizers: [2, 1] });
  assert.equal(validateBoardCoverJpeg(bytes), bytes);
});

test('refuses wrong dimensions, malformed segments, unexpected data and oversized JPEG', () => {
  const image = jpeg();
  assert.throws(() => validateBoardCoverJpeg(jpeg({ width: 481 })), /exactement 480 × 270/u);
  const withMarker = marker => Buffer.concat([image.subarray(0, 2 + jfif.length), marker, image.subarray(2 + jfif.length)]);
  const oversized = Buffer.alloc(boardCoverByteLimit + 1);
  soi.copy(oversized);
  eoi.copy(oversized, oversized.length - 2);
  for (const bad of [
    Buffer.from('GIF89a'), Buffer.concat([soi, eoi]), image.subarray(0, -1),
    Buffer.concat([image, Buffer.from([0]), eoi]), Buffer.concat([image, image]),
    withMarker(segment(0xe1, [65, 66])), withMarker(segment(0xfe, [65, 66])),
    withMarker(Buffer.from([0xff, 0xdb, 0xff, 0xff])),
    jpeg({ quantizer: 0 }), jpeg({ table: segment(0xc4, [0, 2, ...Array(15).fill(0), 0, 1]) }),
    oversized,
  ]) assert.throws(() => validateBoardCoverJpeg(bad), { code: 'invalid_request' });
});

test('Base64 decoding requires canonical padding, size and alphabet', () => {
  assert.deepEqual(decodeBoardCoverBase64('AA=='), Buffer.from([0]));
  for (const bad of ['AB==', 'A===', 'AA', 'AA==\n', 'data:image/jpeg;base64,AA==', 'A_==', '', null]) {
    assert.throws(() => decodeBoardCoverBase64(bad), { code: 'invalid_request' });
  }
  const max = Buffer.alloc(boardCoverByteLimit).toString('base64');
  assert.equal(decodeBoardCoverBase64(max).byteLength, boardCoverByteLimit);
  const over = Buffer.alloc(boardCoverByteLimit + 1).toString('base64');
  assert.throws(() => decodeBoardCoverBase64(over), { code: 'invalid_request' });
});

test('matches exact SHA-256, compares current tags and cascades with board deletion', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec("PRAGMA foreign_keys = ON; CREATE TABLE boards (id TEXT PRIMARY KEY) STRICT; INSERT INTO boards VALUES ('alpha'), ('beta');");
    db.exec(boardCoversSchema);
    const covers = createBoardCovers(db);
    const first = jpeg();
    const second = jpeg({ progressive: true });
    const tag = createHash('sha256').update(first).digest('hex');
    const conflict = { code: 'board_cover_changed', status: 409 };
    assert.equal(covers.metadata('alpha'), null);
    assert.deepEqual(covers.clear('alpha', null), { cover: null, changed: false });
    const cover = { tag, width: 480, height: 270, byteLength: first.length };
    assert.throws(() => covers.set('alpha', undefined, first), { code: 'invalid_request' });
    assert.deepEqual(covers.set('alpha', null, first), { cover, changed: true });
    assert.deepEqual(covers.metadata('alpha'), cover);
    assert.deepEqual(Buffer.from(covers.get('alpha').bytes), first);
    assert.equal(covers.get('beta'), null);
    assert.deepEqual(covers.set('alpha', tag, first), { cover, changed: false });
    assert.throws(() => covers.set('alpha', null, first), conflict);
    assert.throws(() => covers.clear('alpha', null), conflict);
    const replacement = covers.set('alpha', tag, second);
    assert.notEqual(replacement.cover.tag, tag);
    assert.ok(replacement.changed);
    assert.deepEqual(Buffer.from(covers.get('alpha').bytes), second);
    assert.throws(() => covers.clear('alpha', tag), conflict);
    assert.deepEqual(covers.clear('alpha', replacement.cover.tag), { cover: null, changed: true });
    assert.throws(() => covers.set('alpha', replacement.cover.tag, first), conflict);

    covers.set('beta', null, first);
    db.exec(boardCoversSchema);
    db.exec("DELETE FROM boards WHERE id = 'beta'");
    assert.equal(covers.get('beta'), null);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
});
