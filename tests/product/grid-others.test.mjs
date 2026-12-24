import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { areaLayoutPlan } from '../../src/area-layout.ts';
import { areaScene, createArea, joinAreas, placedMembers, prepareAreaDrag, releaseAreas, resizeArea, resolveAreaDrag } from '../../src/frame-layout.ts';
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

const blocks = { gridOthers: true, gridBlocks: true, carryGrids: true };
const node = (id, x, y, parent, fields) => ({ id, type: 'rect', text: id, x, y, w: 60, h: 40, mindMapParentId: parent, ...fields });
/** Deux nœuds : 140 × 90 depuis (x, y). */
const map = (x, y, fields) => [node('sujet', x, y, null, fields), node('idee', x + 80, y + 50, 'sujet', fields)];
const frame = (id, x, y, w, h, fields) => ({ id, type: 'frame', text: id, x, y, w, h, ...fields });

test('a mind map enters a grid as one block, its branches move inside, and it leaves whole', () => {
  const { objects, below } = gridWith(2);
  const free = [...objects, ...map(1000, 0)];
  const drop = drag(free, ['sujet', 'idee'], -900, 40, blocks);
  assert.deepEqual([...drop.parents], [['sujet', 'grille'], ['idee', 'grille']]);
  assert.deepEqual([...drop.places], [['sujet', { x: 100, y: below }], ['idee', { x: 180, y: below + 50 }]]);
  assert.equal(drag(free, ['sujet', 'idee'], -900, 40).parents.size, 0, 'un serveur plus ancien ne la garde pas');
  const held = gridWith(2, map(60, 200)).objects;
  assert.equal(drag(held, ['idee'], 20, 30, blocks).parents.size, 0);
  // Tirée sur les post-it, la branche s’arrête sous eux ; tirée au loin, elle sort la carte entière.
  assert.deepEqual([...drag(held, ['idee'], 20, -200, blocks).places], [['idee', { x: 160, y: below }]]);
  assert.deepEqual([...drag(held, ['idee'], 3000, 0, blocks).parents], [['sujet', null], ['idee', null]]);
  const added = node('neuf', 220, 300, 'idee');
  assert.equal(joinAreas(areaScene([...held, added], blocks), [added])[0].frameParentId, 'grille');
});

test('an area enters a grid with its content, except when it carries a grid itself', () => {
  const { objects, below } = gridWith(2);
  const zone = [frame('libre', 1000, 0, 200, 150), text('dedans', 1020, 60, { frameParentId: 'libre' }), text('pose', 1020, 100)];
  const drop = drag([...objects, ...zone], ['libre'], -950, 20, blocks);
  assert.deepEqual([...drop.parents], [['pose', 'libre'], ['libre', 'grille']].sort((a, b) => [...drop.parents.keys()].indexOf(a[0]) - [...drop.parents.keys()].indexOf(b[0])));
  assert.deepEqual(Object.fromEntries(drop.places), { libre: { x: 50, y: below }, dedans: { x: 70, y: below + 60 }, pose: { x: 70, y: below + 100 } });
  const carrier = [frame('porte', 1000, 0, 250, 200), { ...frame('autre', 1010, 10, 128, 80), gridArea: { version: 1, noteIds: [] } }];
  assert.equal(drag([...objects, ...carrier], ['porte'], -980, 20, blocks).parents.size, 0);
  // Dessinée sous les post-it, une zone entre et prend ce qu’elle entoure.
  const { objects: tall } = gridWith(2, [text('bas', 40, 200)], { h: 600 });
  const drawn = createArea(areaScene(tall, blocks), frame('neuve', 20, 180, 200, 100));
  assert.deepEqual([drawn.parentId, [...drawn.parents]], ['grille', [['bas', 'neuve']]]);
  // Réduite, elle rend à la grille ce qui en sort ; supprimée seule, tout son contenu sauf les post-it.
  const nested = [...gridWith(2, [frame('libre', 20, 180, 250, 200)], { h: 600 }).objects, text('dedans', 40, 330, { frameParentId: 'libre' }), note('mot', { x: 40, y: 200, frameParentId: 'libre' })];
  assert.deepEqual([...resizeArea(areaScene(nested, blocks), nested.find(({ id }) => id === 'libre'), frame('libre', 20, 180, 250, 130)).parents], [['dedans', 'grille']]);
  assert.deepEqual(releaseAreas(nested, new Set(['libre'])).operations.map(({ objectId, patch }) => [objectId, patch.frameParentId]).sort(), [['dedans', 'grille'], ['mot', null]]);
});

test('undo carries the content of an area kept by a grid', () => {
  const at = y => [frame('libre', 20, y, 200, 150), note('mot', { x: 40, y: y + 20, w: 60, h: 60, frameParentId: 'libre' })];
  const scene = (count, y) => { const [area, inside] = at(y); return index([...gridWith(count, [area]).objects, inside]); };
  const before = scene(3, 300);
  const lines = gridLinesOf([{ kind: 'update', objectId: 'mot', patch: { x: 90 } }], id => before.get(id));
  assert.deepEqual([...lines], [['grille', { x: 0, below: 268 }]]);
  const after = scene(2, 176);
  const undo = [{ kind: 'update', objectId: 'mot', patch: { x: 30, y: 320 }, expectedFrameLayout: { x: 40, y: 320, parentId: 'libre' } }];
  assert.deepEqual(carryGridLines(undo, lines, id => after.get(id)), [{ ...undo[0], patch: { x: 30, y: 196 }, expectedFrameLayout: { x: 40, y: 196, parentId: 'libre' } }]);
});

test('a wide map stays in its grid when one node moves, and its branches keep between the sides', () => {
  const wide = [node('sujet', 20, 200, null), node('loin', 700, 200, 'sujet')];
  const { objects } = gridWith(2, wide);
  assert.equal(drag(objects, ['loin'], 4, 0, blocks).parents.size, 0);
  assert.equal(placedMembers(areaScene(objects, blocks), new Map([['loin', { y: 230 }]])).parents.size, 0);
  assert.equal(drag(objects, ['sujet', 'loin'], 5, 0, blocks).parents.size, 2, 'déplacée entière, elle se lit à son milieu');
  const held = gridWith(2, map(60, 200)).objects;
  assert.deepEqual([...drag(held, ['idee'], 90, 0, blocks).places], [['idee', { x: 220, y: 250 }]]);
});

test('an area around a grid carries its content without changing any parent, and a grid never gets under another', () => {
  const inner = [frame('libre', 20, 180, 200, 150), text('dessus', 40, 200, { w: 60 })];
  const { objects } = gridWith(2, inner, { h: 400 });
  const around = [frame('atelier', -100, -100, 900, 900), ...objects];
  const prepared = prepareAreaDrag(areaScene(around, blocks), ['atelier']);
  const drop = resolveAreaDrag(prepared.drag, 40, 0);
  assert.ok(prepared.drag.moving.has('dessus'));
  assert.equal(drop.parents.has('dessus'), false);
  // Une zone qui porte une grille n’entre pas dans la zone que tient une autre grille.
  const { objects: tall } = gridWith(2, [frame('libre', 20, 180, 260, 400)], { h: 700 });
  const carrier = [frame('porte', 1000, 0, 200, 200), { ...frame('autre', 1010, 10, 128, 80), gridArea: { version: 1, noteIds: [] } }];
  assert.equal(drag([...tall, ...carrier], ['porte'], -960, 250, blocks).parents.size, 0);
});

test('what leaves an area kept by a grid goes to the grid, except a locked object and the group of a note', () => {
  const inside = [text('dedans', 40, 330, { frameParentId: 'libre' }), text('fixe', 40, 330, { frameParentId: 'libre', locked: true }),
    note('mot', { x: 40, y: 200, w: 40, h: 40, frameParentId: 'libre', groupId: 'g' }), text('ami', 90, 200, { frameParentId: 'libre', groupId: 'g' })];
  const objects = [...gridWith(2, [frame('libre', 20, 180, 250, 200)], { h: 600 }).objects, ...inside];
  const scene = areaScene(objects, { ...blocks, lockedContent: true });
  assert.deepEqual([...resizeArea(scene, objects.find(({ id }) => id === 'libre'), frame('libre', 20, 180, 250, 130)).parents].sort(), [['dedans', 'grille'], ['fixe', null]]);
  assert.deepEqual([...placedMembers(scene, new Map([['dedans', { y: 390 }]])).parents], [['dedans', 'grille']]);
  const free = objects.filter(({ id }) => id !== 'fixe');
  assert.deepEqual(releaseAreas(free, new Set(['libre'])).operations.map(({ objectId, patch }) => [objectId, patch.frameParentId]).sort(), [['ami', null], ['dedans', 'grille'], ['mot', null]]);
});

test('deeper content keeps its parent on the way, and an area drawn around a grid stays out of another grid', () => {
  const inner = [frame('libre', 20, 180, 260, 400), frame('fond', 40, 200, 150, 150, { frameParentId: 'libre' }), text('forme', 50, 240, { w: 60, frameParentId: 'libre' })];
  const { objects } = gridWith(2, inner.slice(0, 1), { h: 700 });
  const around = [frame('atelier', -100, -100, 1200, 1200), ...objects, ...inner.slice(1)];
  const prepared = prepareAreaDrag(areaScene(around, blocks), ['atelier']);
  assert.ok(['fond', 'forme'].every(id => prepared.drag.moving.has(id)));
  assert.deepEqual([...resolveAreaDrag(prepared.drag, 40, 0).parents], []);
  const laid = { ...frame('posee', 60, 400, 128, 80), gridArea: { version: 1, noteIds: [] } };
  const drawn = scene => createArea(areaScene(scene, blocks), frame('neuve', 40, 380, 180, 120)).parentId;
  assert.deepEqual([drawn([...objects, ...inner.slice(1), laid]), drawn([...around, laid]), drawn(around)], [null, 'atelier', 'libre']);
});

test('a wide map aligned as a whole leaves its grid', () => {
  const { objects } = gridWith(2, [node('sujet', 20, 200, null), node('loin', 700, 200, 'sujet')]);
  assert.deepEqual([...placedMembers(areaScene(objects, blocks), new Map([['sujet', { y: 3000 }], ['loin', { y: 3000 }]])).parents], [['sujet', null], ['loin', null]]);
});

test('the order of the selection never pulls an object out of a grid that moves', () => {
  const inner = [frame('libre', 20, 180, 260, 400), text('dessus', 50, 240, { w: 60, frameParentId: 'grille' })];
  const { objects } = gridWith(2, inner, { h: 700 });
  const around = [frame('atelier', -100, -100, 1200, 1200), ...objects];
  for (const ids of [['atelier'], ['atelier', 'libre'], ['libre', 'atelier']]) {
    const { drag } = prepareAreaDrag(areaScene(around, blocks), ids);
    assert.deepEqual([[...drag.picked.keys()].filter(id => id !== 'grille'), [...resolveAreaDrag(drag, 40, 0).parents]], [[], []], ids.join());
  }
  // Un premier nœud resté sans zone ne fait pas oublier la grille des autres.
  const map = [node('sujet', 50, 240, null, { w: 60 }), node('idee', 150, 240, 'sujet', { w: 60 })];
  const mapped = [around[0], ...gridWith(2, [inner[0], ...map], { h: 700 }).objects].map(object => {
    if (object.id !== 'sujet') return object;
    const { frameParentId, ...free } = object;
    return free;
  });
  assert.deepEqual([...prepareAreaDrag(areaScene(mapped, blocks), ['atelier']).drag.picked.keys()].filter(id => id !== 'grille'), []);
});

test('an area drawn where a grid is leaving ignores it', () => {
  const { objects } = gridWith(2, [frame('libre', 20, 180, 260, 400)], { h: 700 });
  const laid = { ...frame('posee', 60, 400, 128, 80), gridArea: { version: 1, noteIds: [] } };
  const drawn = moving => createArea(areaScene([...objects, laid], blocks), frame('neuve', 40, 380, 180, 120), [], moving).parentId;
  assert.deepEqual([drawn(), drawn(new Set(['posee']))], [null, 'libre']);
});
