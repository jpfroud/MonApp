import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followRecreatedNotes, gridOfNote, gridPlaces, orderGridReturns, pendingGridLayout } from '../../src/grid-note-history.ts';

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

test('the author sees the layout the server will return, before its answer', () => {
  const area = { id: 'g', type: 'frame', x: 0, y: 0, w: 268, h: 184, gridArea: { version: 1, noteIds: ['a', 'b', 'c'] } };
  const sticky = (id, x, y) => ({ id, type: 'sticky', frameParentId: 'g', x, y, w: 100, h: 60 });
  const notes = [sticky('a', 20, 20), sticky('b', 144, 20), sticky('c', 20, 104)];
  const confirmed = new Map([area, ...notes, { id: 'libre', type: 'sticky' }].map(object => [object.id, object]));
  const removal = objectId => ({ id: `o-${objectId}`, kind: 'delete', objectId });
  // Le premier part : le deuxième et le troisième avancent, et la grille perd une ligne.
  assert.deepEqual([...pendingGridLayout([removal('a')], confirmed, [area, notes[1], notes[2]])],
    [['g', { h: 100 }], ['b', { x: 20, y: 20 }], ['c', { x: 144, y: 20 }]]);
  // Il revient en tête : ses voisins lui rendent la place.
  const short = { ...area, h: 100, gridArea: { version: 1, noteIds: ['b', 'c'] } };
  const closed = [{ ...notes[1], x: 20 }, { ...notes[2], x: 144, y: 20 }];
  const back = { id: 'o-b', kind: 'create', object: notes[0], gridPlace: { after: null, index: 0 } };
  assert.deepEqual([...pendingGridLayout([back], new Map([short, ...closed].map(object => [object.id, object])), [short, ...closed, notes[0]])],
    [['g', { h: 184 }], ['b', { x: 144, y: 20 }], ['c', { x: 20, y: 104 }]]);
  // Rien à prévoir pour un post-it libre, une modification, ou une grille qui part avec ses post-it.
  assert.equal(pendingGridLayout([removal('libre'), { id: 'o-u', kind: 'update', objectId: 'a', patch: { color: '#fff' } }], confirmed, [...confirmed.values()]), undefined);
  assert.equal(pendingGridLayout([], confirmed, [...confirmed.values()]), undefined);
});
