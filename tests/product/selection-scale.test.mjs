import assert from 'node:assert/strict';
import test from 'node:test';
import { scaledFromMiddle, scaledSelection, selectionBounds } from '../../src/selection-scale.ts';

const note = (id, x, y, w = 160, h = 160) => ({ id, type: 'sticky', x, y, w, h });
const grid = [note('a', 100, 100), note('b', 284, 100), note('c', 100, 284)];
const boundsOf = boxes => selectionBounds([...boxes.values()]);

test('a pulled corner scales notes and gaps together while the opposite corner stays in place', () => {
  const whole = selectionBounds(grid);
  assert.deepEqual(whole, { x: 100, y: 100, w: 344, h: 344 });
  for (const [handle, end, fixed] of [
    ['se', { x: 616, y: 616 }, ['x', 'y']], ['nw', { x: -72, y: -72 }, ['right', 'bottom']],
    ['ne', { x: 616, y: -72 }, ['x', 'bottom']], ['sw', { x: -72, y: 616 }, ['right', 'y']],
  ]) {
    const boxes = scaledSelection(grid, handle, end);
    const after = boundsOf(boxes);
    const sides = box => ({ x: box.x, y: box.y, right: box.x + box.w, bottom: box.y + box.h });
    for (const side of fixed) assert.equal(sides(after)[side], sides(whole)[side], `${handle} ${side}`);
    assert.deepEqual([after.w, after.h], [516, 516], handle);
    for (const box of boxes.values()) assert.deepEqual([box.w, box.h], [240, 240]);
    assert.equal(boxes.get('b').x - boxes.get('a').x - 240, 36, 'the gap grows in the same proportion');
  }
});

test('a pointer away from the diagonal still commands one scale', () => {
  const flat = [note('a', 0, 0), note('b', 184, 0)];
  const boxes = scaledSelection(flat, 'se', { x: 344 * 1.5, y: 160 * 1.5 });
  assert.deepEqual(boxes.get('b'), { x: 276, y: 0, w: 240, h: 240 });
  const aside = scaledSelection(flat, 'se', { x: 344, y: 260 });
  assert.equal(aside.get('a').w, aside.get('a').h);
  assert.ok(aside.get('a').w > 160 && aside.get('a').w < 260);
});

test('the scale stops at the smallest note, the largest note and the edge of the board', () => {
  const mixed = [note('small', 0, 0, 32, 32), note('large', 100, 0, 320, 160)];
  for (const boxes of [scaledSelection(mixed, 'se', { x: -5_000, y: -5_000 }), scaledFromMiddle(mixed, 0.001)]) {
    assert.deepEqual([boxes.get('small').w, boxes.get('large').w, boxes.get('large').h], [16, 160, 80]);
  }
  const huge = scaledSelection(mixed, 'se', { x: 1e9, y: 1e9 });
  assert.ok(Math.abs(huge.get('large').w - 1e6) < 1e-3);
  const edge = [note('a', 1e8 - 400, 0), note('b', 1e8 - 200, 0)];
  for (const boxes of [scaledSelection(edge, 'se', { x: 2e8, y: 1e8 }), scaledFromMiddle(edge, 50)]) {
    for (const { x, w } of boxes.values()) assert.ok(x + w <= 1e8 + 1e-3, `${x + w}`);
  }
  const west = scaledSelection([note('a', -1e8 + 100, 0), note('b', -1e8 + 300, 0)], 'nw', { x: -2e8, y: -1e8 });
  for (const { x } of west.values()) assert.ok(x >= -1e8 - 1e-3, `${x}`);
});

test('a note already at its smallest size does not grow by itself', () => {
  const tiny = [note('a', 0, 0, 12, 12), note('b', 40, 0, 40, 40)];
  assert.deepEqual(scaledSelection(tiny, 'se', { x: -100, y: -100 }).get('a'), { x: 0, y: 0, w: 12, h: 12 });
});

test('the keyboard scales around the middle of the selection', () => {
  const boxes = scaledFromMiddle(grid, 1.5);
  assert.deepEqual(boundsOf(boxes), { x: 14, y: 14, w: 516, h: 516 });
});
