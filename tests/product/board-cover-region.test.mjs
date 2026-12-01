import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverRegion, coverWorldRegion } from '../../src/board-cover-region.ts';

test('anchors a 16:9 region to the selected corner in each direction', () => {
  const viewport = { width: 800, height: 480 };
  const anchor = { x: 400, y: 240 };
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cursor = { x: anchor.x + sx * 160, y: anchor.y + sy * 90 };
      assert.deepEqual(coverRegion(anchor, cursor, viewport), {
        x: sx < 0 ? 240 : 400, y: sy < 0 ? 150 : 240, w: 160, h: 90,
      });
    }
  }
});

test('uses the dominant drag axis and chooses available space for straight or tiny drags', () => {
  const viewport = { width: 320, height: 240 };
  assert.deepEqual(coverRegion({ x: 80, y: 210 }, { x: 160, y: 210 }, viewport), { x: 80, y: 165, w: 80, h: 45 });
  assert.deepEqual(coverRegion({ x: 290, y: 20 }, { x: 290, y: 110 }, viewport), { x: 130, y: 20, w: 160, h: 90 });
  assert.deepEqual(coverRegion({ x: 10, y: 20 }, { x: 90, y: 21 }, viewport), { x: 10, y: 20, w: 80, h: 45 });
  assert.deepEqual(coverRegion({ x: 10, y: 20 }, { x: 10.25, y: 20 }, viewport), { x: 10, y: 20, w: 0.25, h: 0.140625 });
});

test('stays within the viewport at the edges and recalculates after resizing', () => {
  const anchor = { x: 980, y: 580 };
  const cursor = { x: 5000, y: 1700 };
  assert.deepEqual(coverRegion(anchor, cursor, { width: 1000, height: 600 }), { ...anchor, w: 20, h: 11.25 });
  assert.deepEqual(coverRegion(anchor, cursor, { width: 990, height: 600 }), { ...anchor, w: 10, h: 5.625 });
  assert.equal(coverRegion(anchor, cursor, { width: 970, height: 600 }), undefined);
  assert.equal(coverRegion(anchor, anchor, { width: 1000, height: 600 }), undefined);
  assert.equal(coverRegion(anchor, cursor, { width: 0, height: 600 }), undefined);
  assert.equal(coverRegion(anchor, { ...cursor, x: NaN }, { width: 1000, height: 600 }), undefined);
  assert.equal(coverRegion({ x: 0, y: 10 }, { x: -50, y: 11 }, { width: 100, height: 50 }), undefined);

  const fractionalSize = { width: 201.8, height: 53.4 };
  const clipped = coverRegion({ x: 200.1, y: 53.4 }, { x: -79.7, y: -31.1 }, fractionalSize);
  assert.ok(clipped.x >= 0 && clipped.y >= 0);
  assert.ok(clipped.x + clipped.w <= fractionalSize.width && clipped.y + clipped.h <= fractionalSize.height);
  assert.ok(Math.abs(clipped.w / clipped.h - 16 / 9) < 1e-12);
  assert.doesNotThrow(() => coverWorldRegion(clipped, fractionalSize, { x: -10, y: -20, zoom: 0.7 }));
});

test('maps the CSS-pixel crop from the Canvas world center at the measured zoom', () => {
  const region = { x: 200, y: 150, w: 320, h: 180 };
  const viewport = { width: 800, height: 600 };
  assert.deepEqual(coverWorldRegion(region, viewport, { x: 1200, y: -275, zoom: 2 }), { x: 1100, y: -350, w: 160, h: 90 });
  const wide = coverWorldRegion(region, viewport, { x: -125, y: 90, zoom: 0.125 });
  assert.deepEqual(wide, { x: -1725, y: -1110, w: 2560, h: 1440 });
  const fractional = coverWorldRegion(region, viewport, { x: -1_200, y: -2_750, zoom: 1.37 });
  assert.ok(Math.abs(fractional.w / fractional.h - 16 / 9) < 1e-12);
});

test('rejects stale or unrepresentable conversions before any raster work', () => {
  const region = { x: 200, y: 150, w: 320, h: 180 };
  const viewport = { width: 800, height: 600 };
  const view = { x: -120, y: 68, zoom: 1 };
  const invalid = /zone de couverture est invalide/u;
  assert.throws(() => coverWorldRegion(region, { ...viewport, width: 510 }, view), invalid);
  assert.throws(() => coverWorldRegion({ ...region, h: 180.01 }, viewport, view), invalid);
  assert.throws(() => coverWorldRegion({ ...region, w: Infinity }, viewport, view), invalid);
  assert.throws(() => coverWorldRegion({ ...region, x: NaN }, viewport, view), invalid);
  assert.throws(() => coverWorldRegion(region, viewport, { ...view, x: Infinity }), invalid);
  assert.throws(() => coverWorldRegion(region, viewport, { ...view, x: Number.MAX_VALUE }), invalid);
  for (const zoom of [0, -1, NaN, Infinity, Number.MIN_VALUE]) {
    assert.throws(() => coverWorldRegion(region, viewport, { ...view, zoom }), invalid);
  }
});
