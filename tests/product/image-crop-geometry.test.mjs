import assert from 'node:assert/strict';
import { test } from 'node:test';
import { imageCropAfterDrag, isImageCropRect } from '../../src/image-crop-geometry.ts';

const image = { width: 100, height: 80 };
const initial = { left: 30, top: 24, width: 40, height: 20 };

test('moves the crop without resizing it and clamps each independent edge', () => {
  assert.deepEqual(imageCropAfterDrag(initial, image, 'move', -31, 99),
    { left: 0, top: 60, width: 40, height: 20 });
  assert.deepEqual(imageCropAfterDrag(initial, image, 'nw', -40, 100),
    { left: 0, top: 43, width: 70, height: 1 });
  assert.deepEqual(imageCropAfterDrag(initial, image, 'e', 20.25, 30),
    { ...initial, width: 60 });
});

test('preserves the ratio at a corner or around a side midpoint within the image bounds', () => {
  assert.deepEqual(imageCropAfterDrag(initial, image, 'se', 20, 10, true),
    { ...initial, width: 60, height: 30 });
  assert.deepEqual(imageCropAfterDrag(initial, image, 'nw', -100, -50, true),
    { left: 0, top: 9, width: 70, height: 35 });
  assert.deepEqual(imageCropAfterDrag(initial, image, 's', 100, 10, true),
    { left: 20, top: 24, width: 60, height: 30 });
  const odd = { left: 23, top: 11, width: 15, height: 31 };
  for (const handle of ['n', 'e', 's', 'w', 'nw', 'ne', 'sw', 'se', 'move']) {
    for (const [dx, dy] of [[-1e4, 1e4], [1e4, -1e4], [0, 0], [1.25, 3.75]]) {
      for (const preserveRatio of [false, true]) {
        assert.ok(isImageCropRect(imageCropAfterDrag(odd, image, handle, dx, dy, preserveRatio), image));
      }
    }
  }
});

test('only accepts integer pixel rectangles fully inside the original image', () => {
  assert.ok(isImageCropRect({ left: 0, top: 0, ...image }, image));
  for (const patch of [{ left: -1 }, { top: 0.3 }, { width: 71 }, { height: 0 }, { width: NaN }]) {
    assert.equal(isImageCropRect({ ...initial, ...patch }, image), false);
  }
});
