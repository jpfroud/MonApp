import assert from 'node:assert/strict';
import { test } from 'node:test';
import { besideSelection, roomOf } from '../../src/copy-place.ts';

const sticky = (id, x, y, fields) => ({ id, type: 'sticky', text: id, x, y, w: 100, h: 100, ...fields });
const reader = (...objects) => id => objects.find(object => object.id === id);

test('in a breakout area, a copy never leaves the area the group is held in', () => {
  const room = { id: 'salle', type: 'frame', x: 1000, y: 500, w: 400, h: 230 };
  let note = sticky('note', 1010, 510);
  const seen = new Set();
  for (let turn = 0; turn < 12; turn++) {
    seen.add(`${note.x} ${note.y}`);
    // Dans un sous-groupe, une copie n’a pas de zone parente : seul le cadre du groupe la retient.
    const { x, y } = besideSelection([note], reader(room, note), roomOf(room));
    note = { ...note, x: note.x + x, y: note.y + y };
    assert.ok(note.x >= room.x && note.y >= room.y && note.x + note.w <= room.x + room.w && note.y + note.h <= room.y + room.h, `${note.x} ${note.y}`);
  }
  assert.ok(seen.size > 6);
});

test('a grid note that nothing ranges is copied beside its grid, not over its neighbour', () => {
  const grid = { id: 'grille', type: 'frame', x: 0, y: 0, w: 300, h: 400, gridArea: { version: 1, noteIds: ['a', 'b'] } };
  const a = sticky('a', 20, 40, { frameParentId: 'grille' }), b = sticky('b', 144, 40, { frameParentId: 'grille' });
  const read = reader(grid, a, b);
  assert.equal(a.x + besideSelection([{ ...a, frameParentId: null }], read).x, 324);
  // Copiée avec son contenu, la grille compte pour elle-même.
  assert.deepEqual(besideSelection([grid, a, b], read), { x: 324, y: 0 });
});
