import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recognizeSmartStroke } from '../../src/smart-stroke.ts';

const trace = (coordinates) => coordinates.map(([x, y]) => ({ x, y }));
const estimate = (coordinates, zoom = 1) => recognizeSmartStroke(trace(coordinates), zoom);

test('assisted drawing recognizes straight marks in either direction at any supported scale', () => {
  const start = { x: 210, y: 120 };
  const end = { x: 100, y: 80 };
  const stroke = [start, { x: 177, y: 107 }, { x: 150, y: 100 }, { x: 123, y: 88 }, end];
  assert.deepEqual(recognizeSmartStroke(stroke, 1), { kind: 'line', start, end });
  assert.deepEqual(recognizeSmartStroke(stroke.toReversed(), 1), { kind: 'line', start: end, end: start });
  assert.equal(estimate([[0, 0], [8, 0]], 1), null);
  assert.equal(estimate([[0, 0], [8, 0]], 3)?.kind, 'line');
});

test('assisted drawing fits a closed box, an upright triangle, a diamond and an ellipse', () => {
  const exact = estimate([[60, 5], [221, 5], [221, 75], [60, 75], [60, 5]]);
  assert.deepEqual(exact, { kind: 'rectangle', start: { x: 60, y: 5 }, end: { x: 221, y: 75 } });
  assert.equal(estimate([[95, 10], [178, 117], [12, 117], [95, 10]])?.kind, 'triangle');
  assert.equal(estimate([[120, 180], [25, 100], [120, 20], [215, 100], [120, 180]])?.kind, 'diamond');
  const oval = Array.from({ length: 41 }, (_, index) => {
    const angle = index * Math.PI / 20;
    return [100 + 80 * Math.cos(angle), 80 + 36 * Math.sin(angle)];
  });
  assert.equal(estimate(oval)?.kind, 'ellipse');
  assert.equal(estimate(oval.toReversed())?.kind, 'ellipse');
});

test('incomplete, crossing and doubled strokes remain freehand', () => {
  assert.equal(estimate([[0, 0], [5, 0], [5, 5], [0, 5], [0, 0]], 4), null);
  const corners = [[0, 0], [100, 0], [100, 80], [0, 80]];
  for (const stroke of [
    corners,
    [corners[0], corners[2], corners[1], corners[3], corners[0]],
    [...corners, ...corners, corners[0]],
    [[0, 0], [60, 0], [0, 0], [110, 0]],
    [[0, 0], [35, 55], [60, 9], [89, 58], [128, 0]],
    [[NaN, 0], [90, 60]],
  ]) assert.equal(estimate(stroke), null);
});
