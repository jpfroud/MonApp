import assert from 'node:assert/strict';
import { test } from 'node:test';
import { snapGridPoint } from '../../src/grid-settings.ts';
import { isCreationClick, shapeDimensionHint } from '../../src/shape-dimensions.ts';

test('creation uses the raw five-screen-pixel threshold across grid rounding and zoom', () => {
  const snapped = (pointer, rawEnd) => ({
    start: snapGridPoint(pointer, 24),
    end: snapGridPoint(rawEnd, 24),
    snap: { pointer, rawEnd },
  });
  const acrossBoundary = snapped({ x: 11, y: 0 }, { x: 13, y: 0 });
  assert.equal(acrossBoundary.end.x - acrossBoundary.start.x, 24);
  assert.equal(isCreationClick(acrossBoundary, 1), true);

  const insideCell = snapped({ x: 2, y: 0 }, { x: 6, y: 0 });
  assert.deepEqual(insideCell.start, insideCell.end);
  assert.equal(isCreationClick(insideCell, 1), true);
  assert.equal(isCreationClick(insideCell, 1.25), false);
  assert.equal(isCreationClick({ start: { x: 0, y: 0 }, end: { x: 3, y: 4 } }, 1), false);
});

test('the dimension label uses world units while its anchor follows zoom', () => {
  const shape = { x: 10, y: 20, w: 152.5, h: 84.625 };
  const surface = { width: 900, height: 600 };
  assert.deepEqual(shapeDimensionHint(shape, { x: 280, y: 130, zoom: 1 }, surface), {
    text: '152,5 × 84,6', x: 366.25, y: 242.625,
  });
  assert.deepEqual(shapeDimensionHint(shape, { x: 280, y: 130, zoom: 2 }, surface), {
    text: '152,5 × 84,6', x: 452.5, y: 347.25,
  });
});

test('the label stays away from the border and changes side when there is no room below', () => {
  const pose = { x: 0, y: 0, zoom: 1 };
  const shape = { x: -380, y: 260, w: 120, h: 80 };
  assert.deepEqual(shapeDimensionHint(shape, pose, { width: 300, height: 360 }), { text: '120 × 80', x: 88, y: 228 });
  assert.deepEqual(shapeDimensionHint({ ...shape, x: 500, y: -70 }, pose, { width: 120, height: 180 }), {
    text: '120 × 80', x: 60, y: 18,
  });
  assert.equal(shapeDimensionHint(shape, pose, { width: 16, height: 60 }), null);
  assert.equal(shapeDimensionHint(shape, pose, { width: 128, height: 40 }), null);
});
