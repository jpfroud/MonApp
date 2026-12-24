import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardPreviewObjects } from '../../server/board-preview.mjs';
import { syncedFramePreview } from '../../server/board-synced-copies.mjs';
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

test('an area kept by a grid is painted over it, with the areas it holds', () => {
  const grid = area('grid', { gridArea: { version: 1, noteIds: [] } });
  const objects = [area('leaf', { frameParentId: 'kept' }), area('kept', { frameParentId: 'grid', layer: -5 }), area('free', { layer: 9 }), grid, note('note')];
  assert.deepEqual(names(orderObjects(objects)), ['free', 'grid', 'kept', 'leaf', 'note']);
  const laid = area('laid', { x: 10, y: 10, w: 50, h: 50, gridArea: { version: 1, noteIds: [] } });
  assert.deepEqual(names(orderObjects([laid, ...objects])), ['free', 'grid', 'kept', 'leaf', 'laid', 'note'], 'une grille posée sur cette zone se voit');
});

test('an area is painted after a larger one drawn around it later, though nothing ties them', () => {
  const box = (x, y, w, h) => ({ x, y, w, h });
  // Verrouillée, une zone reste hors de celle que l’on trace autour d’elle, dont le fond plein la cacherait.
  const locked = area('locked', { ...box(50, 50, 100, 100), locked: true });
  const nested = area('nested', { ...box(20, 20, 300, 300), frameParentId: 'around' });
  const scene = [locked, nested, area('around', box(0, 0, 400, 400)), area('beside', { ...box(300, 300, 400, 400), layer: 4 })];
  assert.deepEqual(names(orderObjects(scene)), ['around', 'beside', 'nested', 'locked']);
  // Devenue plus grande que sa zone, une zone rattachée reste devant elle ; à même place, l’ordre d’avant demeure.
  assert.deepEqual(names(orderObjects([area('child', { ...box(-50, -50, 900, 900), frameParentId: 'parent' }), area('parent', box(0, 0, 400, 400))])), ['parent', 'child']);
  assert.deepEqual(names(orderObjects([area('first'), area('second')])), ['first', 'second']);
});

test('a thumbnail and a linked copy keep a grid or an older area in front of the one around it', () => {
  const grid = area('Idées', { x: 100, y: 200, w: 400, h: 200, shape: 'rectangle', fontSize: 36, gridArea: { version: 1, noteIds: [] } });
  const around = area('Autour', { x: 0, y: 0, w: 900, h: 700, shape: 'rectangle', fontSize: 36 });
  assert.deepEqual(orderObjects(boardPreviewObjects([grid, around])).map(({ text }) => text), ['Autour', 'Idées']);
  const root = area('Racine', { x: -100, y: -100, w: 2_000, h: 2_000 });
  const children = [{ ...area('Dedans', { x: 100, y: 200, w: 300, h: 200 }), generation: 1 }, { ...around, generation: 2 }];
  const { preview } = syncedFramePreview(root, children, 128 * 1024, child => JSON.stringify(child));
  assert.deepEqual(preview.objects.map(({ text }) => text), ['Autour', 'Dedans']);
});
