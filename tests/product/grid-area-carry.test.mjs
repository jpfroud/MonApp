import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gridAreaPlan } from '../../src/grid-area.ts';
import { carriedGridPlan, nextGridPlan } from '../../src/grid-area-carry.ts';
import { carriedOrder } from '../../src/grid-area-order.ts';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';

const order = (seen, wanted, now) => carriedOrder([...seen], [...wanted], [...now]).join('');

test('a carried order moves only what the gesture moved', () => {
  assert.equal(order('abcde', 'bcade', 'abcde'), 'bcade', 'sans rien entre-temps, l’ordre voulu');
  assert.equal(order('abcde', 'bcade', 'abde'), 'bade', 'le voisin supprimé laisse le suivant');
  assert.equal(order('abcde', 'bcade', 'abcxde'), 'bcaxde', 'un ajout garde sa place');
  assert.equal(order('abcde', 'bcade', 'aebcd'), 'ebcad', 'le déplacement de quelqu’un d’autre reste');
  assert.equal(order('abcde', 'bcade', 'bcde'), 'bcde', 'un post-it supprimé ne revient pas');
  assert.equal(order('abcde', 'eabcd', 'xabcde'), 'exabcd', 'sans voisin avant lui, il prend la tête');
  assert.equal(order('abc', 'ac', 'abxc'), 'axc', 'un retrait');
  assert.equal(order('ac', 'abc', 'cxa'), 'cxab', 'une entrée suit son voisin');
  assert.equal(order('ac', 'abc', 'xc'), 'bxc', 'une entrée dont le voisin est parti');
  assert.equal(order('', 'ab', ''), 'ab');
  assert.equal(order('ab', '', 'abx'), 'x');
  // Un seul post-it déplacé, quel que soit son trajet.
  for (const [from, to] of [[0, 5], [5, 0], [1, 4], [4, 1], [2, 3], [3, 2]]) {
    const wanted = [...'abcdef'];
    const [moved] = wanted.splice(from, 1);
    wanted.splice(to, 0, moved);
    assert.equal(order('abcdef', wanted, 'abcdef'), wanted.join(''));
    const others = wanted.filter(id => id !== moved);
    const late = carriedOrder([...'abcdef'], wanted, [...'abcdef', 'x']);
    assert.deepEqual(late.filter(id => id !== moved && id !== 'x'), others);
  }
});

const sticky = (id, fields) => ({ id, type: 'sticky', text: id, x: 0, y: 0, w: 160, h: 160, ...fields });
function scene(noteIds, { grid = {}, others = [] } = {}) {
  const area = { id: 'g', type: 'frame', text: 'Idées', x: 0, y: 0, w: 600, ...grid };
  const { h, placements } = layoutGridArea(area, noteIds.map(id => sticky(id)));
  return new Map([{ ...area, h, gridArea: { version: 1, noteIds } }, ...placements.map(({ id, x, y }) => sticky(id, { x, y, frameParentId: 'g' })), ...others]
    .map(object => [object.id, object]));
}
const move = (objects, id, index) => gridAreaPlan(objects, 5, { kind: 'note', source: objects.get(id), destination: { areaId: 'g', index } });
const ids = plan => plan.areas[0].next.noteIds.join('');

test('a reorder survives the deletion of a neighbour and describes the grid as it is now', () => {
  const plan = move(scene([...'abcde']), 'a', 3);
  assert.equal(ids(plan), 'bcdae');
  const now = scene([...'acde']);
  const carried = carriedGridPlan(plan, now, 9);
  assert.equal(carried.observedRevision, 9);
  assert.equal(ids(carried), 'cdae');
  assert.deepEqual(carried.areas[0].expected, { x: 0, y: 0, w: 600, h: now.get('g').h, text: 'Idées', noteIds: [...'acde'] });
  assert.deepEqual(carried.notes.map(({ id, expected }) => [id, expected.x, expected.y]), [...'acde'].map(id => [id, now.get(id).x, now.get(id).y]));
});

test('a grid keeps both a move and a rename, but not two moves', () => {
  const before = scene([...'abc']);
  const plan = gridAreaPlan(before, 5, { kind: 'geometry', source: before.get('g'), geometry: { x: 50, y: 40, w: 600 } });
  const renamed = carriedGridPlan(plan, scene([...'ab'], { grid: { text: 'Pistes' } }), 9);
  assert.deepEqual(renamed.areas[0].next, { x: 50, y: 40, w: 600, text: 'Pistes', noteIds: [...'ab'] });
  for (const grid of [{ x: 10 }, { y: 10 }, { locked: true }]) assert.equal(carriedGridPlan(plan, scene([...'abc'], { grid }), 9), undefined);
  assert.equal(carriedGridPlan(plan, new Map(), 9), undefined, 'une grille supprimée');
  // Ce que le geste ne change pas suit la grille : on range un post-it pendant que quelqu’un la déplace.
  assert.deepEqual(carriedGridPlan(move(before, 'a', 2), scene([...'abc'], { grid: { x: 300 } }), 9).areas[0].next,
    { x: 300, y: 0, w: 600, text: 'Idées', noteIds: [...'bca'] });
});

test('a gesture without its note, or on a locked one, is not carried', () => {
  const plan = move(scene([...'abcd']), 'a', 2);
  assert.equal(carriedGridPlan(plan, scene([...'bcd']), 9), undefined, 'le post-it visé a disparu');
  const locked = scene([...'abd']);
  locked.set('b', { ...locked.get('b'), locked: true });
  assert.equal(carriedGridPlan(plan, locked, 9), undefined, 'un voisin verrouillé refuse comme avant');
  assert.equal(carriedGridPlan(plan, scene([...'bcad']), 9), undefined, 'déjà à sa place');
});

test('a note dropped from the board comes in only if it stayed where it was', () => {
  const free = fields => sticky('n', { x: 900, y: 50, ...fields });
  const before = scene([...'abc'], { others: [free()] });
  const plan = move(before, 'n', 1);
  const now = scene([...'bcx'], { others: [free()] });
  assert.equal(ids(carriedGridPlan(plan, now, 9)), 'nbcx');
  assert.equal(carriedGridPlan(plan, scene([...'bc'], { others: [free({ x: 950 })] }), 9), undefined);
  assert.equal(carriedGridPlan(plan, scene([...'bc']), 9), undefined);
});

test('leaving a grid keeps its destination, and undoing a new grid leaves later notes in place', () => {
  const before = scene([...'abc']);
  const out = gridAreaPlan(before, 5, { kind: 'note', source: before.get('b'), destination: { outside: { x: 700, y: 0, parentId: null } } });
  const carried = carriedGridPlan(out, scene([...'bc']), 9);
  assert.equal(ids(carried), 'c');
  assert.deepEqual(carried.notes.find(({ id }) => id === 'b').outside, { x: 700, y: 0, parentId: null });

  const inverse = { observedRevision: 5, areas: [{ id: 'g', expected: out.areas[0].expected, next: null }],
    notes: [...'abc'].map((id, index) => ({ id, expected: null, outside: { x: index * 200, y: 900, parentId: null } })) };
  const now = scene([...'acx']);
  assert.deepEqual(carriedGridPlan(inverse, now, 9).notes.map(({ id, outside }) => [id, outside.x, outside.y]),
    [['a', 0, 900], ['c', 400, 900], ['x', now.get('x').x, now.get('x').y]]);
  assert.equal(carriedGridPlan(inverse, scene([...'abc'], { grid: { text: 'Pistes' } }), 9), undefined, 'quelqu’un s’en sert');
});

test('a creation is carried, a recreation is not', () => {
  const before = scene([...'abc']);
  const create = gridAreaPlan(before, 5, { kind: 'create-note', source: before.get('g'), note: sticky('n'), index: 2 });
  const carried = carriedGridPlan(create, scene([...'acx']), 9);
  assert.equal(ids(carried), 'ancx');
  assert.equal(carried.notes.find(({ id }) => id === 'n').create.w, 160);
  // Le même geste, posé sur une grille qui a changé avant l’envoi.
  assert.equal(ids(gridAreaPlan(scene([...'acx']), 9, { kind: 'create-note', source: before.get('g'), note: sticky('n'), index: 2 })), 'ancx');
  assert.equal(carriedGridPlan({ ...create, notes: create.notes.map(note => note.create ? { ...note, deletedRevision: 4 } : note) }, before, 9), undefined);
  assert.equal(carriedGridPlan({ ...create, areas: [{ ...create.areas[0], expected: null, deletedRevision: 4 }] }, before, 9), undefined);
});

test('a drop follows the neighbour it was shown next to', () => {
  const seen = scene([...'abcde']);
  const { x, y, w, h, text, gridArea } = seen.get('g');
  const drop = now => gridAreaPlan(now, 9, { kind: 'note', source: seen.get('a'),
    destination: { areaId: 'g', index: 3, expectedArea: { x, y, w, h, text, noteIds: gridArea.noteIds } } });
  assert.equal(ids(drop(seen)), 'bcdae');
  assert.equal(ids(drop(scene([...'acde']))), 'cdae');
  assert.equal(ids(drop(scene([...'abce']))), 'bcae');
  assert.throws(() => drop(scene([...'abcde'], { grid: { x: 30 } })), /destination a changé/);
});

test('the gesture on its own grid ignores the arrangement, not a real move', () => {
  const before = scene([...'abcde']);
  const rebuilt = source => gridAreaPlan(scene([...'bcde']), 9, { kind: 'note', source, destination: { areaId: 'g', index: 0 } });
  assert.equal(ids(rebuilt(before.get('e'))), 'ebcd');
  const free = sticky('n', { x: 900 });
  const moved = scene([...'abc'], { others: [{ ...free, x: 901 }] });
  assert.throws(() => gridAreaPlan(moved, 9, { kind: 'note', source: free, destination: { areaId: 'g', index: 0 } }), /L’objet a changé/);
  assert.throws(() => gridAreaPlan(scene([...'abc'], { grid: { y: 5 } }), 9,
    { kind: 'geometry', source: before.get('g'), geometry: { x: 9, y: 9, w: 600 } }), /L’objet a changé/);
});

test('a refused gesture waits for the change that refused it', async () => {
  const before = scene([...'abcd']);
  const plan = move(before, 'a', 2);
  const state = { objects: before, revision: 5 };
  setTimeout(() => Object.assign(state, { objects: scene([...'acd']), revision: 6 }), 80);
  const next = await nextGridPlan(plan, () => state);
  assert.equal(ids(next), 'cad');
  assert.equal(next.observedRevision, 6);
  assert.equal(await nextGridPlan(plan, () => ({ objects: new Map(), revision: 7 })), undefined);
});

test('a moved grid leaves out a note that someone else moved in the meantime', () => {
  const before = scene([...'ab']);
  const loose = id => ({ id, type: 'sticky', text: id, x: 900, y: 10, w: 160, h: 160 });
  for (const id of 'xy') before.set(id, loose(id));
  const plan = gridAreaPlan(before, 5, { kind: 'geometry', source: before.get('g'), geometry: { x: 800, y: 0, w: 600 }, noteIds: [...'axby'] });
  const now = new Map(before).set('x', { ...before.get('x'), x: 2000 });
  const carried = carriedGridPlan(plan, now, 9);
  assert.deepEqual(carried.areas[0].next, { x: 800, y: 0, w: 600, text: 'Idées', noteIds: [...'aby'] });
  assert.deepEqual(carried.notes.map(({ id }) => id).sort(), [...'aby']);
  now.delete('y');
  assert.equal(ids(carriedGridPlan(plan, now, 9)), 'ab', 'or deleted');
});
