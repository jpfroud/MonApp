import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderObjects } from '../../src/canvas-object-style.ts';

const at = { x: 0, y: 0, w: 100, h: 100 };
const area = (id, fields) => ({ id, type: 'frame', text: id, ...at, ...fields });
const note = (id, fields) => ({ id, type: 'sticky', text: id, ...at, ...fields });
const names = objects => objects.map(object => object.id);

test('an area is painted after the area that holds it, whatever their creation order and layer', () => {
  const objects = [note('note', { layer: -3 }), area('leaf', { frameParentId: 'middle' }), area('middle', { frameParentId: 'root', layer: -9 }),
    area('root', { layer: 5 }), area('other'), note('front', { layer: 2 })];
  assert.deepEqual(names(orderObjects(objects)), ['other', 'root', 'middle', 'leaf', 'note', 'front']);
  assert.deepEqual(names(objects), ['note', 'leaf', 'middle', 'root', 'other', 'front'], 'the given list is left as it is');
  assert.deepEqual(names(orderObjects([area('b', { frameParentId: 'gone' }), area('a', { layer: -1 })])), ['a', 'b']);
});

test('a grid is painted after the free areas, even one drawn around it later', () => {
  const grid = area('grid', { gridArea: { version: 1, noteIds: [] } });
  const objects = [grid, area('around'), area('inner', { frameParentId: 'around' }), area('front', { layer: 9 }), note('note')];
  assert.deepEqual(names(orderObjects(objects)), ['around', 'front', 'inner', 'grid', 'note']);
  const second = area('second', { gridArea: { version: 1, noteIds: [] }, layer: -1 });
  assert.deepEqual(names(orderObjects([grid, second, area('around')])), ['around', 'second', 'grid'], 'entre deux grilles, le calque décide');
});
