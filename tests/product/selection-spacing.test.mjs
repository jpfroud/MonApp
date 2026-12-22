import assert from 'node:assert/strict';
import test from 'node:test';
import { bandGap, draggedGap, largestSpacing, spacedPositions, spacingGrid, spacingIntervals, spacingLineAt, steppedGap } from '../../src/selection-spacing.ts';

const note = (id, x, y, w = 160, h = 160) => ({ id, type: 'sticky', x, y, w, h });
const pasted = [note('a', 100, 100), note('b', 284, 100), note('c', 100, 284)];

test('pasted notes form two columns and two rows, even with an empty cell', () => {
  const grid = spacingGrid(pasted);
  assert.deepEqual([grid.x.length, grid.y.length], [2, 2]);
  assert.deepEqual([bandGap(grid.x, 0), bandGap(grid.y, 0)], [24, 24]);
  assert.deepEqual(spacingIntervals(grid, 'x'), [{ x: 260, y: 100, width: 24, height: 344 }]);
  assert.deepEqual(spacingIntervals(grid, 'y'), [{ x: 100, y: 260, width: 344, height: 24 }]);
});

test('the first column stays and the others take one same gap', () => {
  const row = [note('c', 700, 0, 80), note('a', 0, 0), note('b', 200, 0, 240)];
  const { x, y } = spacingGrid(row);
  assert.equal(y.length, 1);
  assert.deepEqual([bandGap(x, 0), bandGap(x, 1)], [40, 260]);
  assert.deepEqual([...spacedPositions(x, 'x', 48)], [['b', 208], ['c', 496]]);
  assert.deepEqual([...spacedPositions(x, 'x', 0)], [['b', 160], ['c', 400]]);
  const regular = spacingGrid([note('a', 0, 0), note('b', 184, 0), note('c', 368, 0)]).x;
  assert.equal(spacedPositions(regular, 'x', 24).size, 0, 'the current gap changes nothing');
});

test('objects of different sizes keep their place in a column aligned by its middle', () => {
  const { x } = spacingGrid([note('a', 0, 0, 200), note('b', 50, 200, 100), note('c', 300, 0, 200), note('d', 350, 200, 100)]);
  assert.deepEqual([...spacedPositions(x, 'x', 24)], [['c', 224], ['d', 274]]);
});

test('a selection that is not a grid has no spacing', () => {
  for (const [reason, objects] of Object.entries({
    'one object': [note('a', 0, 0)],
    'shifted rows': [note('a', 0, 0), note('b', 184, 0), note('c', 60, 184)],
    'overlapping notes': [note('a', 0, 0), note('b', 10, 10)],
    'stacked notes': [note('a', 0, 0), note('b', 0, 0)],
    'notes on a diagonal': [note('a', 0, 0), note('b', 300, 300)],
    'two separate blocks': [note('a', 0, 0), note('b', 184, 0), note('c', 500, 500), note('d', 684, 500)],
  })) assert.equal(spacingGrid(objects), undefined, reason);
});

test('a small misalignment left by a mouse move is accepted', () => {
  assert.equal(spacingGrid([note('a', 0, 0), note('b', 184, 0.6), note('c', 0.4, 184)])?.x.length, 2);
});

test('the gap follows the pointer in steps of 24 and never goes below zero', () => {
  const { x } = spacingGrid(pasted);
  assert.deepEqual([0, 5, 12, 36, 48, 60, -200, 1e7].map(distance => draggedGap(x, 0, distance)), [24, 24, 48, 96, 120, 144, 0, largestSpacing]);
  // Avec plusieurs colonnes, chaque intervalle précédent s’élargit aussi : le trait tiré reste sous le pointeur.
  const wide = spacingGrid([0, 1, 2, 3].map(column => note(`n${column}`, column * 184, 0))).x;
  for (const [index, distance] of [[0, 36], [1, 108], [2, 180]]) {
    const gap = draggedGap(wide, index, distance);
    assert.equal(gap, 96);
    const line = (index + 1) * 160 + (index + 0.5) * gap;
    assert.equal(line, (index + 1) * 160 + (index + 0.5) * 24 + distance);
  }
});

test('a keyboard step first joins the nearest multiple of 24', () => {
  assert.deepEqual([[24, 1], [24, -1], [30, 1], [30, -1], [0, -1], [24, 5], [largestSpacing, 1], [30, -Infinity]].map(([gap, steps]) => steppedGap(gap, steps)),
    [48, 0, 48, 24, 0, 144, largestSpacing, 0]);
});

test('a line is caught near its middle, without covering a small note', () => {
  const grid = spacingGrid(pasted);
  assert.deepEqual(spacingLineAt(grid, { x: 272, y: 180 }, 6), { axis: 'x', index: 0 });
  assert.deepEqual(spacingLineAt(grid, { x: 180, y: 268 }, 6), { axis: 'y', index: 0 });
  assert.equal(spacingLineAt(grid, { x: 280, y: 180 }, 6), undefined);
  assert.equal(spacingLineAt(grid, { x: 272, y: 90 }, 6), undefined, 'outside the selection');
  const touching = spacingGrid([note('a', 0, 0, 30, 30), note('b', 30, 0, 30, 30)]);
  assert.deepEqual(spacingLineAt(touching, { x: 36, y: 15 }, 16), { axis: 'x', index: 0 });
  assert.equal(spacingLineAt(touching, { x: 40, y: 15 }, 16), undefined, 'three quarters of the note stay free');
});
