import assert from 'node:assert/strict';
import test from 'node:test';
import { scaledAreaContent, scaledAreaMembers } from '../../src/area-scale.ts';
import { boardAreaScene } from '../../src/board-areas.ts';

const make = (id, type, x, y, w, h, extra = {}) => ({ id, type, x, y, w, h, ...extra });
const area = make('area', 'frame', 0, 0, 400, 300);
const inside = make('inside', 'sticky', 20, 20, 100, 100, { frameParentId: 'area' });
const beside = make('beside', 'sticky', 500, 20, 100, 100);
const half = ({ id, x, y, w, h }) => [id, { x: x / 2, y: y / 2, w: w / 2, h: h / 2 }];

test('an area brings its content, unless some of it would stay behind', () => {
  assert.deepEqual(scaledAreaContent([area, inside, beside], ['area', 'beside']).map(({ id }) => id), ['area', 'inside', 'beside']);
  assert.equal(scaledAreaContent([area, { ...inside, locked: true }], ['area']), undefined);
  assert.equal(scaledAreaContent([area, make('grid', 'frame', 20, 20, 200, 200, { gridArea: { columns: 2 } })], ['area']), undefined);
});

test('a neighbour that lands where the area used to be stays out of it', () => {
  const places = new Map([area, inside, beside].map(half));
  assert.deepEqual([...scaledAreaMembers(boardAreaScene([area, inside, beside]), places).parents], []);
});

test('an area that shrinks into another one joins it with its content', () => {
  const outer = make('outer', 'frame', -10, -10, 300, 300);
  const { parents } = scaledAreaMembers(boardAreaScene([outer, area, inside]), new Map([area, inside].map(half)));
  assert.deepEqual([...parents], [['area', 'outer']]);
});
