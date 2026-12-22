import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followRecreatedNotes, gridOfNote, gridPlaces, orderGridReturns } from '../../src/grid-note-history.ts';

const grid = { id: 'g', type: 'frame', gridArea: { version: 1, noteIds: ['a', 'b', 'c', 'd'] } };
const note = id => ({ id, type: 'sticky', frameParentId: 'g' });
const scene = (...ids) => {
  const objects = new Map([grid, ...ids.map(note), { id: 'libre', type: 'sticky' }, { id: 'zone', type: 'frame' },
    { id: 'range', type: 'sticky', frameParentId: 'zone' }].map(object => [object.id, object]));
  return id => objects.get(id);
};

test('a removed note remembers the neighbour on its left and its rank', () => {
  const read = scene('a', 'b', 'c', 'd');
  assert.deepEqual([...gridPlaces(['a', 'c', 'd', 'libre', 'range', 'g', 'absent'], read)], [
    ['a', { after: null, index: 0 }], ['c', { after: 'b', index: 2 }], ['d', { after: 'c', index: 3 }]]);
  assert.equal(gridOfNote(read('a'), read), grid);
  for (const id of ['libre', 'range', 'g']) assert.equal(gridOfNote(read(id), read), undefined);
});

test('notes already gone on this page no longer count', () => {
  assert.deepEqual([...gridPlaces(['c', 'd'], scene('a', 'c', 'd'))], [['c', { after: 'a', index: 1 }], ['d', { after: 'c', index: 2 }]]);
});

test('separate returns bring areas first, then notes from left to right', () => {
  const back = (id, index) => ({ id, kind: 'create', object: note(id), ...(index !== undefined && { gridPlace: { after: null, index } }) });
  assert.deepEqual(orderGridReturns([back('d', 3), back('zone'), back('b', 1), back('libre')]).map(({ id }) => id), ['zone', 'libre', 'b', 'd']);
});

test('an older layout step follows the notes this page removed and restored since', () => {
  const plan = { id: 'p', draftScope: 's', observedRevision: 10, areas: [], notes: [
    { id: 'a', expected: {} }, { id: 'b', expected: {}, expectedCreatedRevision: 14 }, { id: 'c', expected: {} },
    { id: 'd', expected: {}, remove: { requestId: 'r', createdRevision: 9 } }, { id: 'e', create: {} }] };
  const created = new Map([['a', 12], ['b', 20], ['c', 8], ['d', 30], ['e', 31]]);
  assert.deepEqual(followRecreatedNotes(plan, created).notes.map(({ expectedCreatedRevision }) => expectedCreatedRevision),
    [12, 20, undefined, undefined, undefined]);
  assert.equal(followRecreatedNotes(plan, new Map([['c', 8]])), plan);
});
