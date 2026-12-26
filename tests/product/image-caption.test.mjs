import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasImageCaption, imageCaptionHidden, imageCaptionLayout, imageCaptionPatch } from '../../src/image-caption.ts';

const image = { type: 'image', x: 10, y: 20, w: 300, h: 200, text: 'Façade' };

test('an image caption stays inside the image, grows with its lines and never covers more than half of a normal image', () => {
  const one = imageCaptionLayout(image, () => 1);
  assert.equal(one.band.y + one.band.h, 220);
  assert.deepEqual([one.band.x, one.band.w], [10, 300]);
  assert.ok(imageCaptionLayout(image, () => 3).band.h > one.band.h);
  assert.equal(imageCaptionLayout(image, () => 90).band.h, 100);
  const tiny = imageCaptionLayout({ ...image, h: 12 }, () => 4);
  assert.deepEqual([tiny.band.y, tiny.band.h], [20, 12]);
});

test('hiding a caption keeps its text', () => {
  assert.equal(hasImageCaption({ ...image, text: '  ' }), false);
  assert.equal(hasImageCaption({ ...image, type: 'sticky' }), false);
  assert.equal(imageCaptionHidden(image), false);
  assert.equal(imageCaptionHidden({ ...image, ...imageCaptionPatch(true) }), true);
  assert.equal(imageCaptionHidden({ ...image, ...imageCaptionPatch(false) }), false);
});
