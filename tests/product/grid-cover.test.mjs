import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { isPlannerColumn } from '../../server/planner.mjs';
import { coveredByGrid } from '../../src/grid-cover.ts';
import { gridAreaPlan } from '../../src/grid-area.ts';
import { areaScene } from '../../src/frame-layout.ts';

const note = (id, x, y, fields = {}) => ({ id, type: 'sticky', x, y, w: 160, h: 160, ...fields });
const area = (id, x, y, w, h, fields = {}) => ({ id, type: 'frame', x, y, w, h, ...fields });
const grid = (x, y, noteIds = [], fields = {}) => area('grid', x, y, 420, 80, { gridArea: { version: 1, noteIds }, ...fields });
const taken = (objects, placed, options) => [...coveredByGrid(areaScene(objects, options), placed).takenIds].sort();

test('a grid takes the free notes under it, and those it would hide once it has grown', () => {
  const column = [note('one', 0, 0), note('two', 0, 184), note('three', 0, 368), note('far', 900, 0)];
  assert.deepEqual(taken(column, grid(-20, 60)), ['one', 'two']);
  assert.deepEqual(taken(column, grid(-20, -400)), [], 'a grid laid beside the notes takes none');
  assert.deepEqual(coveredByGrid(areaScene(column), grid(-20, 60)).noteIds, ['one', 'two'], 'in reading order');
});

test('an empty grid laid between pasted notes takes them all, a grid with notes only those it reaches the middle of', () => {
  const pasted = [note('one', -142, -100), note('two', 42, -100), note('three', -142, 14)];
  assert.deepEqual(taken(pasted, grid(-210, -8)), ['one', 'three', 'two']);
  assert.deepEqual(taken([...pasted.slice(0, 2), note('own', 0, 0, { frameParentId: 'grid' })], grid(-210, -8, ['own'])), []);
  assert.deepEqual(taken([note('brushed', 0, 60)], grid(-210, -8)), [], 'barely touched, it stays');
});

test('grouped, locked and turned notes, linked copies and the notes of another area stay where they are', () => {
  const other = area('other', -10, -10, 200, 200);
  assert.deepEqual(taken([other, note('held', 0, 0, { frameParentId: 'other' }), note('locked', 0, 0, { locked: true }),
    note('grouped', 0, 0, { groupId: 'g' }), note('turned', 0, 0, { rotation: 20 }), note('copy', 0, 0), note('free', 200, 0)],
  grid(-20, 60), { fixed: ({ id }) => id === 'copy' }), ['free']);
  const zone = area('zone', -500, -500, 2000, 2000);
  assert.deepEqual(taken([zone, note('held', 0, 0, { frameParentId: 'zone' })], grid(-20, 60)), ['held'], 'a grid inside an area takes the notes of that area');
});

test('a note enters a grid that already has some at the place where it was', () => {
  const [left, right] = [note('left', 20, 20, { frameParentId: 'grid' }), note('right', 204, 20, { frameParentId: 'grid' })];
  const before = grid(1000, 1000, ['left', 'right']);
  const objects = [before, left, right, note('between', 100, 40)];
  const placed = { ...before, x: 0, y: 0, h: 200 };
  const cover = coveredByGrid(areaScene(objects), placed);
  assert.deepEqual(cover.noteIds, ['left', 'between', 'right']);
  const plan = gridAreaPlan(new Map(objects.map(object => [object.id, object])), 4,
    { kind: 'geometry', source: before, geometry: { x: 0, y: 0, w: 420 }, noteIds: cover.noteIds });
  assert.deepEqual(plan.areas.map(({ next }) => next), [{ x: 0, y: 0, w: 420, text: '', noteIds: ['left', 'between', 'right'] }]);
  assert.deepEqual(plan.notes.find(({ id }) => id === 'between'), { id: 'between', expected: { x: 100, y: 40, w: 160, h: 160, parentId: null } });
});

test('a full grid takes what still fits and says so', () => {
  const notes = Array.from({ length: 198 }, (_, index) => note(`n${index}`, 0, 0, { frameParentId: 'grid' }));
  const placed = { ...grid(0, 0, notes.map(({ id }) => id)), h: layoutGridArea(grid(0, 0), notes).h };
  const cover = coveredByGrid(areaScene([placed, ...notes, note('a', 20, 20), note('b', 200, 20)]), placed);
  assert.deepEqual([cover.takenIds.size, cover.crowded, cover.noteIds.length], [1, true, 199]);
});

test('a grid given another width takes the notes under the height it will have', () => {
  const own = ['a', 'b', 'c'].map((id, index) => note(id, 20, 20 + index * 184, { frameParentId: 'grid' }));
  const tall = { ...grid(0, 0, ['a', 'b', 'c']), w: 220, h: 568 };
  assert.deepEqual(taken([tall, ...own, note('right', 300, 260)], { ...tall, w: 580 }), [], 'wider, it is only 200 tall');
  const flat = { ...tall, w: 580, h: 200 };
  const row = own.map((item, index) => ({ ...item, x: 20 + index * 184, y: 20 }));
  assert.deepEqual(taken([flat, ...row, note('under', 30, 260)], { ...flat, w: 220 }), ['under'], 'narrower, it goes down over the note');
});

test('a grid also reaches the notes hidden by what it carries under its own, or by a wide note', () => {
  const placed = { ...grid(0, 0), h: 300 };
  const image = { id: 'image', type: 'image', x: 20, y: 100, w: 100, h: 180, frameParentId: 'grid' };
  assert.deepEqual(taken([placed, image, note('in', 200, 40), note('below', 200, 310)], placed), ['below', 'in'], 'the image goes down, the grid too');
  const wide = note('wide', 0, -20, { w: 700, h: 160 });
  assert.deepEqual(taken([grid(0, 0), wide, note('beside', 560, 30, { h: 60 })], grid(0, 0)), ['beside', 'wide']);
});

test('a note hidden by the plan stays under its curtain, and a planner column takes nothing', () => {
  const notes = [note('seen', 0, 0), note('hidden', 200, 0)];
  assert.deepEqual([...coveredByGrid(areaScene(notes), grid(-20, 60), id => id !== 'hidden').takenIds], ['seen']);
  const column = grid(-20, 60, [], { points: [{ x: 39001, y: 440 }] });
  assert.ok(isPlannerColumn(column));
  assert.deepEqual(taken(notes, column), []);
});
