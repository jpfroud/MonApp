import assert from 'node:assert/strict';
import test from 'node:test';
import { alignMovement, buildAlignmentTargets } from '../../src/alignment-guides.ts';

test('opposite edges snap on both axes without changing the layout of a group', () => {
  const group = { x: -20, y: 10, w: 10, h: 6 };
  const delta = { x: 3, y: -2 };
  const targets = buildAlignmentTargets([
    { x: -6, y: 40, w: 8, h: 6 },
    { x: 60, y: 15, w: 8, h: 12 },
  ]);
  const aligned = alignMovement(group, delta, targets, 2);
  assert.deepEqual(aligned, {
    delta: { x: 4, y: -1 },
    guides: [
      { axis: 'x', position: -6, from: 9, to: 46 },
      { axis: 'y', position: 15, from: -16, to: 68 },
    ],
  });
  const move = object => ({ x: object.x + aligned.delta.x, y: object.y + aligned.delta.y });
  assert.deepEqual(move({ x: -20, y: 10 }), { x: -16, y: 9 });
  assert.deepEqual(move({ x: -15, y: 14 }), { x: -11, y: 13 });
  assert.deepEqual(delta, { x: 3, y: -2 });
});

test('centers align across negative coordinates with an inclusive tolerance', () => {
  const box = { x: -25, y: -61, w: 14, h: 8 };
  const delta = { x: 1, y: 5 };
  const targets = buildAlignmentTargets([{ x: -27, y: -32, w: 22, h: 6 }]);
  const snapped = {
    delta: { x: 2, y: 5 },
    guides: [{ axis: 'x', position: -16, from: -56, to: -26 }],
  };
  assert.deepEqual(alignMovement(box, delta, targets, 0.99), { delta, guides: [] });
  assert.deepEqual(alignMovement(box, delta, targets, 1), snapped);
  assert.deepEqual(alignMovement(box, snapped.delta, targets, 0), snapped);
});

test('equal corrections favor the closest perpendicular range, then the lower position', () => {
  const point = { x: 0, y: 0, w: 0, h: 0 };
  const delta = { x: 10, y: 0 };
  const farther = { x: 9, y: 30, w: 0, h: 5 };
  const nearest = { x: 11, y: 4, w: 0, h: 1 };
  const tied = { x: 9, y: -5, w: 0, h: 1 };
  assert.deepEqual(alignMovement(point, delta, buildAlignmentTargets([farther, nearest]), 1), {
    delta: { x: 11, y: 0 }, guides: [{ axis: 'x', position: 11, from: 0, to: 5 }],
  });
  const winner = { delta: { x: 9, y: 0 }, guides: [{ axis: 'x', position: 9, from: -5, to: 0 }] };
  assert.deepEqual(alignMovement(point, delta, buildAlignmentTargets([nearest, farther, tied]), 1), winner);
  assert.deepEqual(alignMovement(point, delta, buildAlignmentTargets([tied, farther, nearest]), 1), winner);
});

test('equal source-anchor corrections keep the leading anchor', () => {
  const source = { x: 2, y: 0, w: 4, h: 1 };
  const targets = buildAlignmentTargets([{ x: 4, y: 20, w: 0, h: 1 }]);
  const delta = { x: 1, y: 0 };
  assert.deepEqual(alignMovement(source, delta, targets, 1), {
    delta: { x: 2, y: 0 }, guides: [{ axis: 'x', position: 4, from: 0, to: 21 }],
  });
});

test('a dense repeated edge uses its nearest perpendicular range, including earlier overlapping spans', () => {
  const columns = Array.from({ length: 5000 }, (_, index) => ({ x: 50, y: 500 + index * 24, w: 0, h: 4 }));
  const targets = buildAlignmentTargets([
    ...columns,
    { x: 50, y: -10, w: 0, h: 3 },
    { x: 50, y: -500, w: 0, h: 600 },
    { x: 50, y: 94, w: 0, h: 5 },
  ]);
  assert.equal(targets.x.length, 1);
  assert.deepEqual(alignMovement({ x: 48, y: 25, w: 1, h: 2 }, { x: 0, y: 0 }, targets, 1), {
    delta: { x: 1, y: 0 }, guides: [{ axis: 'x', position: 50, from: -500, to: 100 }],
  });
});

test('invalid tolerances, geometry and overflow preserve the requested move', () => {
  const box = { x: 0, y: 0, w: 8, h: 8 };
  const point = { x: 2, y: -2 };
  const invalid = [
    { ...box, w: -1 }, { ...box, h: NaN }, { ...box, x: Infinity },
    { ...box, x: Number.MAX_VALUE, w: Number.MAX_VALUE },
  ];
  const targets = buildAlignmentTargets([{ x: 3, y: 0, w: 0, h: 0 }, ...invalid]);
  for (const tolerance of [-1, NaN, Infinity, -Infinity]) {
    assert.deepEqual(alignMovement(box, point, targets, tolerance), { delta: point, guides: [] });
  }
  for (const rejected of invalid) {
    assert.deepEqual(alignMovement(rejected, point, targets, 10), { delta: point, guides: [] });
  }
  assert.deepEqual(alignMovement(box, point, buildAlignmentTargets(invalid), 10), { delta: point, guides: [] });
  const huge = { x: Number.MAX_VALUE, y: 0 };
  assert.deepEqual(alignMovement({ ...box, x: Number.MAX_VALUE / 2 }, huge, targets, 1), { delta: huge, guides: [] });
  const nonfinite = { x: 0, y: NaN };
  assert.deepEqual(alignMovement(box, nonfinite, targets, 1), { delta: nonfinite, guides: [] });
});
