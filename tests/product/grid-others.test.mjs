import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { areaLayoutPlan } from '../../src/area-layout.ts';
import { areaScene, joinAreas, placedMembers, prepareAreaDrag, resolveAreaDrag } from '../../src/frame-layout.ts';
import { pendingGridLayout } from '../../src/grid-note-history.ts';
import { carryGridLines, gridLinesOf } from '../../src/grid-others.ts';

const note = (id, fields) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: id, ...fields });
const text = (id, x, y, fields) => ({ id, type: 'text', text: id, x, y, w: 120, h: 40, ...fields });

/** Grille de 300 de large à l’origine : deux post-it par rang, objets donnés dessous. */
function gridWith(count, others = [], fields) {
  const noteIds = Array.from({ length: count }, (_, index) => `n${index + 1}`);
  const layout = layoutGridArea({ x: 0, y: 0, w: 300 }, noteIds.map(id => note(id)), others);
  const members = layout.placements.map(({ id, x, y }) => note(id, { x, y, frameParentId: 'grille' }));
  const grid = { id: 'grille', type: 'frame', text: 'Grille', x: 0, y: 0, w: layout.w, h: layout.h, gridArea: { version: 1, noteIds }, ...fields };
  return { objects: [grid, ...members, ...others.map(object => ({ ...object, frameParentId: 'grille' }))], below: layout.below };
}
const index = objects => new Map(objects.map(object => [object.id, object]));
const drag = (objects, ids, dx, dy, options = { gridOthers: true }) => {
  const prepared = prepareAreaDrag(areaScene(objects, options), ids);
  assert.ok(prepared.ok);
  return resolveAreaDrag(prepared.drag, dx, dy);
};

test('a text dropped on the notes goes under the block, between the edges of the grid', () => {
  const { objects, below } = gridWith(3, [text('bas', 20, 268)]);
  assert.equal(below, 268);
  const free = [...objects, text('t', 1000, 0), text('large', 1000, 500, { w: 400 })];
  const onNotes = drag(free, ['t'], -1010, 60);
  assert.equal(onNotes.parents.get('t'), 'grille');
  assert.deepEqual(onNotes.places.get('t'), { x: 20, y: 268 + 40 + 24 });
  // Lâché sous les post-it, il reste à la hauteur choisie.
  assert.deepEqual(drag(free, ['t'], -900, 280).places.get('t'), { x: 100, y: 280 });
  const wide = drag(free, ['large'], -1050, -400);
  assert.deepEqual([wide.wide, wide.parents.size, wide.places], [true, 0, undefined]);
  // Un serveur plus ancien ne propose pas la grille.
  assert.equal(drag(free, ['t'], -1010, 60, {}).parents.size, 0);
});

test('an object moves inside its grid, leaves it, and a stroke over the notes stays an annotation', () => {
  const { objects, below } = gridWith(2, [text('bas', 20, 144), text('autre', 20, 300)]);
  assert.equal(below, 144);
  assert.deepEqual(drag(objects, ['bas'], 30, -100).places.get('bas'), { x: 50, y: 144 });
  assert.equal(drag(objects, ['bas'], 30, -100).parents.size, 0);
  assert.equal(drag(objects, ['bas'], 900, 0).parents.get('bas'), null);
  // Seul sous les post-it, il se déplace encore dans la place qu’il occupe.
  const alone = gridWith(2, [text('seul', 20, 144)]).objects;
  assert.equal(drag(alone, ['seul'], 40, 30).parents.size, 0);
  const pen = { id: 'trait', type: 'pen', x: 1000, y: 0, w: 60, h: 40, points: [] };
  assert.equal(drag([...objects, pen], ['trait'], -950, 40).parents.size, 0);
  assert.equal(drag([...objects, pen], ['trait'], -950, 200).parents.get('trait'), 'grille');
});

test('a smaller free area over the grid wins, and a locked grid takes nothing', () => {
  const { objects } = gridWith(2, [], { h: 600 });
  const small = { id: 'petite', type: 'frame', text: '', x: 10, y: 200, w: 200, h: 100 };
  const free = [...objects, small, text('t', 1000, 0)];
  assert.equal(drag(free, ['t'], -970, 220).parents.get('t'), 'petite');
  assert.equal(drag(gridWith(2, [], { h: 600, locked: true }).objects.concat(text('t', 1000, 0)), ['t'], -970, 220).parents.size, 0);
});

test('a group enters a grid whole, unless one of its members cannot', () => {
  const { objects } = gridWith(2);
  const pair = [text('a', 1000, 0, { groupId: 'g' }), text('b', 1000, 60, { groupId: 'g' })];
  const drop = drag([...objects, ...pair], ['a', 'b'], -980, 50);
  assert.deepEqual([...drop.places], [['a', { x: 20, y: 144 }], ['b', { x: 20, y: 204 }]]);
  const mixed = [pair[0], note('b', { x: 1000, y: 60, groupId: 'g' })];
  assert.equal(drag([...objects, ...mixed], ['a', 'b'], -980, 50).parents.size, 0);
});

test('a new object joins the grid only under its notes; aligning keeps members inside', () => {
  const { objects } = gridWith(2, [text('bas', 20, 144), text('autre', 100, 300)]);
  const under = text('neuf', 60, 210);
  const over = text('dessus', 60, 40);
  const scene = areaScene([...objects, under, over], { gridOthers: true });
  assert.deepEqual(joinAreas(scene, [under, over]), [{ ...under, frameParentId: 'grille' }, over]);
  assert.equal(placedMembers(scene, new Map([['autre', { x: 20 }]])).parents.size, 0);
});

test('undo follows the notes that came or went since', () => {
  const before = index(gridWith(3, [text('t', 40, 300)]).objects);
  const lines = gridLinesOf([{ kind: 'update', objectId: 't', patch: { x: 40 } }], id => before.get(id));
  assert.deepEqual([...lines], [['grille', { x: 0, below: 268 }]]);
  // Le geste l’avait posé à 340 ; depuis, un post-it est parti et le bloc est remonté d’un rang.
  const after = index(gridWith(2, [text('t', 60, 340 - 124)]).objects);
  const undo = [{ kind: 'update', objectId: 't', patch: { x: 40, y: 300 }, expectedFrameLayout: { x: 60, y: 340, parentId: 'grille' } }];
  assert.deepEqual(carryGridLines(undo, lines, id => after.get(id)),
    [{ ...undo[0], patch: { x: 40, y: 176 }, expectedFrameLayout: { x: 60, y: 216, parentId: 'grille' } }]);
  // Bougé par quelqu’un d’autre, il garde sa garde : l’annulation sera refusée.
  const moved = index(gridWith(2, [text('t', 90, 250)]).objects);
  assert.equal(carryGridLines(undo, lines, id => moved.get(id))[0].expectedFrameLayout, undo[0].expectedFrameLayout);
  // Le post-it et le texte reviennent ensemble : la place tient compte du rang retrouvé.
  const gone = index(gridWith(2).objects);
  const back = [{ kind: 'create', object: note('n3', { frameParentId: 'grille' }), gridPlace: { after: 'n2', index: 2 } },
    { kind: 'create', object: text('t', 40, 300, { frameParentId: 'grille' }) }];
  assert.deepEqual(carryGridLines(back, lines, id => gone.get(id)), back);
});

test('undo leaves alone the block of a grid that the same gesture slides', () => {
  const before = index(gridWith(2, [text('t', 40, 200)]).objects);
  const lines = gridLinesOf([{ kind: 'update', objectId: 't', patch: { x: 90 } }], id => before.get(id));
  const after = index([...before.values()].map(object => ({ ...object, x: object.x + 50 })));
  const undo = [...before.values()].map(({ id, x, y }) => ({ kind: 'update', objectId: id, patch: { x, y }, expectedFrameLayout: { x: x + 50, y, parentId: after.get(id).frameParentId ?? null } }));
  assert.deepEqual(carryGridLines(undo, lines, id => after.get(id)), undo);
});

test('the author sees the block settle before the server answers', () => {
  const { objects } = gridWith(3, [text('t', 40, 268)]);
  const confirmed = index(objects);
  const preview = pendingGridLayout([{ id: '1', kind: 'delete', objectId: 'n3' }], confirmed, objects.filter(({ id }) => id !== 'n3'));
  assert.deepEqual(preview.get('t'), { x: 40, y: 144 });
  const taller = objects.map(object => object.id === 't' ? { ...object, h: 90 } : object);
  assert.deepEqual([...pendingGridLayout([{ id: '2', kind: 'update', objectId: 't', patch: { h: 90 } }], confirmed, taller)], [['grille', { h: 268 + 90 + 20 }]]);
});

test('a mixed area is ranged only when the server keeps its other objects', () => {
  const zone = { id: 'zone', type: 'frame', text: '', x: 0, y: 0, w: 300, h: 400 };
  const objects = [zone, note('a', { x: 20, y: 60, frameParentId: 'zone' }), text('t', 20, 200, { frameParentId: 'zone' })];
  assert.throws(() => areaLayoutPlan(index(objects), 1, 'zone'), /seulement des post-it/u);
  const plan = areaLayoutPlan(index(objects), 1, 'zone', true);
  assert.deepEqual([plan.next.noteIds, plan.next.notes.map(({ id }) => id)], [['a'], ['a', 't']]);
  const refused = extra => () => areaLayoutPlan(index([...objects, ...extra]), 1, 'zone', true);
  assert.throws(refused([{ ...zone, id: 'z2', frameParentId: 'zone' }]), /autre zone/u);
  assert.throws(refused([text('v', 0, 0, { frameParentId: 'zone', locked: true })]), /Déverrouillez/u);
  assert.throws(refused([text('g', 0, 0, { frameParentId: 'zone', groupId: 'g' }), text('h', 0, 0, { groupId: 'g' })]), /groupe dépasse/u);
});
