import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { inspectImageCropSource, validateCropBitmap } from '../../server/image-crop-codec.mjs';

const toUrl = (bytes, format = 'png') => `data:image/${format};base64,${bytes.toString('base64')}`;

function pngChunk(type, data) {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length);
  chunk.write(type, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

function png(width, height, otherChunks = []) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const pixels = Buffer.alloc((width * 4 + 1) * height, 0);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header), ...otherChunks,
    pngChunk('IDAT', deflateSync(pixels)), pngChunk('IEND', Buffer.alloc(0))]);
}

const full = { left: 0, top: 0, width: 2, height: 2 };
const right = { left: 1, top: 0, width: 1, height: 2 };

test('requires a bitmap with the exact cropped dimensions and preserves the original at full size', () => {
  const original = toUrl(png(2, 2));
  const cropped = toUrl(png(1, 2));
  assert.deepEqual(validateCropBitmap(original, right, cropped), { source: { width: 2, height: 2 }, output: { width: 1, height: 2 }, full: false });
  assert.deepEqual(validateCropBitmap(original, full, original), { source: { width: 2, height: 2 }, output: { width: 2, height: 2 }, full: true });
  assert.throws(() => validateCropBitmap(original, right, original), { code: 'image_crop_bitmap_mismatch' });
  assert.throws(() => validateCropBitmap(original, full, cropped), { code: 'image_crop_bitmap_mismatch' });
  for (const crop of [undefined, { ...right, left: -1 }, { ...right, width: 1.1 }, { ...right, height: 3 }]) {
    assert.throws(() => validateCropBitmap(original, crop, cropped), { code: 'image_crop_out_of_bounds' });
  }
});

test('rejects mislabeled, animated, excessive or structurally invalid input', () => {
  const original = png(2, 2);
  const animationControl = Buffer.alloc(8);
  animationControl.writeUInt32BE(2);
  const animated = png(2, 2, [pngChunk('acTL', animationControl)]);
  const damaged = Buffer.from(original);
  damaged[20] ^= 0x80;
  for (const url of [toUrl(original, 'webp'), toUrl(animated), toUrl(png(1_401, 1)), toUrl(damaged),
    toUrl(original.subarray(0, 20)), toUrl(original) + '\n', 'data:image/png;base64,' + 'A'.repeat(750_000)]) {
    assert.throws(() => inspectImageCropSource(url), { code: 'image_crop_source_invalid' });
  }
});

test('reads static simple and extended WebP and refuses an animated canvas', () => {
  const lossless = 'UklGRjgAAABXRUJQVlA4TCsAAAAvAUAAEB8gECBTUoTIoaZtAyZ8wh9axykQIGRoE65n/gPgnTvBBRoi+h8BAA==';
  const extended = 'UklGRlYAAABXRUJQVlA4WAoAAAAQAAAAAQAAAQAAQUxQSAUAAAAA////AABWUDggKgAAANABAJ0BKgIAAgAAwBIlnAJ0AQ7+A8gAAP7xtKH9P1vp/D7zbwbJFNdgAA==';
  const animated = 'UklGRsAAAABXRUJQVlA4WAoAAAACAAAAAQAAAAAAQU5JTQYAAAD/////AABBTk1GRAAAAAAAAAAAAAEAAAAAAGQAAANWUDggLAAAANABAJ0BKgIAAQABQCYloAJ0ugACJk9AAP28jfgPn/xaHWh1oaOu7D5aiAAAQU5NRkgAAAAAAAAAAAAAAAAAAABkAAAAVlA4IDAAAADUAQCdASoBAAEAAAAmJaACdLoB+AADsAD+7/3D/3ZP9sn+2T/5NP/mCV+QbrkAAAA=';
  for (const payload of [lossless, extended]) {
    assert.deepEqual(inspectImageCropSource('data:image/webp;base64,' + payload), { width: 2, height: 2 });
  }
  assert.throws(() => inspectImageCropSource('data:image/webp;base64,' + animated), { code: 'image_crop_source_invalid' });
});
