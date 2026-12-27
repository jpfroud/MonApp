import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { scaledAreaMembers } from '../../src/area-scale.ts';
import {
  areaAround, areaMemberLimit, areaScene, areaUpdates, createArea, frameContentSelection, joinAreas, mapParents, prepareAreaDrag, releaseAreas, resizeArea, placedMembers, resolveAreaDrag,
} from '../../src/frame-layout.ts';

const area = (id, x, y, w, h, fields = {}) => ({ id, type: 'frame', x, y, w, h, ...fields });
const note = (id, x, y, fields = {}) => ({ id, type: 'sticky', x, y, w: 100, h: 100, ...fields });
const link = (id, fromId, toId, fields = {}) => ({ id, type: 'connector', x: 0, y: 0, w: 10, h: 10, fromId, toId, ...fields });
const drag = (objects, ids, options) => {
  const prepared = prepareAreaDrag(areaScene(objects, options), ids);
  assert.equal(prepared.ok, true, prepared.error?.message);
  return prepared.drag;
};
const moved = result => result.objects.map(object => object.id).sort();
const parents = drop => Object.fromEntries([...drop.parents].sort(([a], [b]) => a < b ? -1 : 1));
const apply = (objects, operations) => objects.map(object => {
  const operation = operations.find(item => item.objectId === object.id);
  return operation ? { ...object, ...operation.patch } : object;
});

test('an area carries its content, nested areas and the free objects already on it', () => {
  const objects = [area('zone', 0, 0, 1000, 800), area('nested', 400, 40, 500, 500, { frameParentId: 'zone' }),
    note('inside', 20, 20, { frameParentId: 'zone' }), note('loose', 200, 200), note('deep', 450, 100), note('outside', 950, 100),
    area('free', 20, 600, 300, 150), note('in-free', 40, 620)];
  const gesture = drag(objects, ['zone']);
  assert.deepEqual(moved(gesture), ['deep', 'free', 'in-free', 'inside', 'loose', 'nested', 'zone']);
  assert.deepEqual(parents(resolveAreaDrag(gesture, 5000, 0)), { deep: 'nested', free: 'zone', 'in-free': 'free', loose: 'zone' });
  assert.deepEqual(parents(resolveAreaDrag(gesture, 5000, 0, true)), {}, 'Ctrl keeps every current area');
});

test('what is laid where a dragged area used to be stays there, what now belongs to the area goes with it', () => {
  const before = [area('zone', 0, 0, 500, 400), note('loose', 20, 20)];
  const { moving } = drag(before, ['zone']);
  const grid = area('grid', 150, 150, 200, 200, { gridArea: { noteIds: [] } });
  const now = [...before, note('late', 200, 20), note('given', 350, 20, { frameParentId: 'zone' }), grid];
  const later = known => prepareAreaDrag(areaScene(now, { carryGrids: true }), ['zone'], known).drag;
  assert.deepEqual(moved(later(moving)), ['given', 'loose', 'zone']);
  assert.deepEqual(parents(resolveAreaDrag(later(moving), 5000, 0)), { loose: 'zone' });
  assert.deepEqual(moved(later()), ['given', 'grid', 'late', 'loose', 'zone']);
});

test('a grid area resting on a moved area follows it with its notes, and never gets a parent', () => {
  const grid = area('grid', 100, 100, 300, 300, { gridArea: { noteIds: ['n1'] } });
  const child = (fields = {}) => note('n1', 120, 120, { frameParentId: 'grid', ...fields });
  const objects = [area('zone', 0, 0, 1000, 800), grid, child(), note('over', 220, 220)];
  const carried = (scene, ids = ['zone'], options = { carryGrids: true }) => moved(drag(scene, ids, options));
  assert.deepEqual(carried(objects), ['grid', 'n1', 'over', 'zone']);
  assert.deepEqual(parents(resolveAreaDrag(drag(objects, ['zone'], { carryGrids: true }), 5000, 0)), { over: 'zone' });
  assert.deepEqual(carried(objects, ['zone'], {}), ['over', 'zone'], 'an older server moves the area alone');
  assert.deepEqual(carried([...objects.slice(0, 2), child({ locked: true })]), ['zone'], 'a locked note keeps its grid in place');
  assert.deepEqual(carried([area('zone', 0, 0, 350, 350), grid, child()]), ['zone'], 'a grid that sticks out stays');
  assert.deepEqual(carried([area('outer', -100, -100, 2000, 2000), area('zone', 0, 0, 1000, 800, { frameParentId: 'outer' }), grid, child()], ['outer']),
    ['grid', 'n1', 'outer', 'zone']);
});

test('a dropped selection enters the smallest open area and leaves it when it comes out', () => {
  const objects = [area('zone', 0, 0, 1000, 1000), area('small', 100, 100, 400, 400, { frameParentId: 'zone' }), area('locked', 600, 600, 300, 300, { locked: true }),
    area('grid', 600, 0, 300, 300, { gridArea: { noteIds: [] } }), note('a', 2000, 120), note('turned', 2200, 120, { rotation: 45, rotationActive: true })];
  const gesture = drag(objects, ['a', 'turned']);
  const drop = resolveAreaDrag(gesture, -1850, 100);
  assert.deepEqual(parents(drop), { a: 'small', turned: 'small' });
  assert.deepEqual([...drop.targetIds], ['small']);
  assert.deepEqual(parents(resolveAreaDrag(gesture, -1890, 100)), { a: 'small', turned: 'small' });
  assert.deepEqual(parents(resolveAreaDrag(gesture, -1990, 100)), { a: 'zone', turned: 'small' }, 'a note must be entirely inside');
  // La même note tournée dépasse là où elle tiendrait droite.
  const single = drag(objects, ['turned']);
  assert.deepEqual(parents(resolveAreaDrag(single, -2095, 100)), { turned: 'zone' });
  assert.deepEqual(parents(resolveAreaDrag(gesture, -1350, 530)), { a: 'zone', turned: 'zone' }, 'a locked area takes nothing');
  assert.deepEqual(parents(resolveAreaDrag(gesture, -1350, -70)), { a: 'zone', turned: 'zone' }, 'a grid is filled by its own command');
  const inside = objects.map(object => object.id === 'a' ? { ...object, x: 120, frameParentId: 'small' } : object);
  assert.deepEqual(parents(resolveAreaDrag(drag(inside, ['a']), 5000, 0)), { a: null });
  assert.deepEqual(parents(resolveAreaDrag(drag(inside, ['a']), 20, 0)), {});
});

test('a mixed selection of an area and notes is dropped in one gesture', () => {
  const objects = [area('host', 0, 0, 2000, 2000), area('zone', 3000, 0, 400, 400), note('inside', 3020, 20, { frameParentId: 'zone' }), note('next', 3500, 0)];
  const gesture = drag(objects, ['zone', 'next']);
  assert.deepEqual(moved(gesture), ['inside', 'next', 'zone']);
  assert.deepEqual(parents(resolveAreaDrag(gesture, -2900, 100)), { next: 'host', zone: 'host' });
});

test('a moved area picks up what it covers, except what a smaller area already holds', () => {
  const objects = [area('zone', 0, 0, 600, 600), area('other', 2000, 0, 300, 300), note('held', 2020, 20, { frameParentId: 'other' }),
    note('met', 2400, 50), note('across', 2550, 50), note('locked', 2400, 300, { locked: true }), area('fixed', 2320, 420, 120, 120, { locked: true })];
  const gesture = drag(objects, ['zone']);
  const drop = resolveAreaDrag(gesture, 1980, -10);
  assert.deepEqual(parents(drop), { met: 'zone', other: 'zone' });
  assert.deepEqual([...drop.takenIds].sort(), ['met', 'other']);
  const smaller = [area('zone', 0, 0, 600, 600), area('open', 2000, 0, 5000, 5000), note('member', 2100, 100, { frameParentId: 'open' }), note('free', 2300, 100)];
  assert.deepEqual(parents(resolveAreaDrag(drag(smaller, ['zone']), 2010, 10)), { free: 'zone', member: 'zone', zone: 'open' },
    'an area dropped inside another takes the notes it covers there');
});

test('a group enters whole or stays out, and follows the area it shares', () => {
  const group = { groupId: 'g' };
  const objects = [area('zone', 0, 0, 400, 400), note('a', 20, 20, group), note('b', 350, 20, group), note('c', 1000, 0, { groupId: 'h' }),
    note('d', 1200, 0, { groupId: 'h' }), link('line', 'c', 'd', { groupId: 'h' })];
  assert.deepEqual(moved(drag(objects, ['zone'])), ['zone'], 'half a group stays on the board');
  const gesture = drag(objects, ['c']);
  assert.deepEqual(moved(gesture), ['c', 'd', 'line']);
  assert.deepEqual(parents(resolveAreaDrag(gesture, -950, 50)), { c: 'zone', d: 'zone' }, 'the tied line follows without an area');
  assert.deepEqual(parents(resolveAreaDrag(gesture, -850, 50)), {});
  const shared = objects.map(object => object.id === 'a' ? { ...object, frameParentId: 'zone' } : object);
  const carried = drag(shared, ['zone']);
  assert.deepEqual(moved(carried), ['a', 'b', 'zone']);
  assert.deepEqual(parents(resolveAreaDrag(carried, 100, 0)), {}, 'a group shared with the outside keeps its areas');
});

test('an area carries its locked content, and takes the locked objects it covers when it grows', () => {
  const options = { lockedContent: true };
  const objects = [area('zone', 0, 0, 200, 200), note('inside', 20, 20, { frameParentId: 'zone', locked: true }), note('beside', 220, 20, { locked: true }),
    area('sealed', 220, 220, 100, 100, { locked: true }), note('kept', 230, 230, { frameParentId: 'sealed', w: 20, h: 20 })];
  assert.deepEqual(moved(drag(objects, ['zone'], options)), ['inside', 'zone']);
  // Glissée sur un objet verrouillé, une zone ne le prend pas ; agrandie, si.
  assert.deepEqual(parents(resolveAreaDrag(drag(objects, ['zone'], options), 210, 0)), {});
  assert.deepEqual(parents(resizeArea(areaScene(objects, options), objects[0], { x: 0, y: 0, w: 400, h: 400 })), { beside: 'zone', sealed: 'zone' });
  assert.deepEqual(parents(resizeArea(areaScene(objects, options), objects[0], { x: 0, y: 0, w: 40, h: 40 })), { inside: null });
  assert.deepEqual(parents(resizeArea(areaScene(objects), objects[0], { x: 0, y: 0, w: 400, h: 400 })), {}, 'un serveur plus ancien les laisse dehors');
  // Seul un objet verrouillé reste immobile ; un groupe verrouillé qui dépasse retient sa zone.
  assert.equal(prepareAreaDrag(areaScene(objects, options), ['inside']).error.code, 'frame_layout_locked');
  const split = [...objects.map(object => object.id === 'inside' ? { ...object, groupId: 'g' } : object), note('out', 900, 0, { groupId: 'g' })];
  assert.equal(prepareAreaDrag(areaScene(split, options), ['zone']).error.code, 'frame_layout_locked');
});

test('locks keep free objects in place and block the content of an area', () => {
  const free = [area('zone', 0, 0, 400, 400), note('locked', 20, 20, { locked: true }), note('a', 200, 200)];
  assert.deepEqual(moved(drag(free, ['zone', 'locked'])), ['a', 'zone']);
  const member = free.map(object => object.id === 'locked' ? { ...object, frameParentId: 'zone' } : object);
  assert.equal(prepareAreaDrag(areaScene(member), ['zone']).error.code, 'frame_layout_locked');
  assert.equal(prepareAreaDrag(areaScene(free), ['locked']).error.code, 'frame_layout_locked');
  assert.equal(prepareAreaDrag(areaScene(free), ['unknown']).error.code, 'frame_layout_changed');
  const sealed = [area('zone', 0, 0, 400, 400, { locked: true }), note('a', 20, 20, { frameParentId: 'zone' })];
  assert.deepEqual(parents(resolveAreaDrag(drag(sealed, ['a']), 50, 50)), {}, 'moving inside a locked area keeps it');
  assert.deepEqual(parents(resolveAreaDrag(drag(sealed, ['a']), 900, 50)), { a: null });
});

test('tied lines and linked copies never take an area', () => {
  const objects = [area('zone', 0, 0, 800, 800), note('a', 20, 20), note('b', 220, 20), link('tied', 'a', 'b'), link('half', 'a', undefined, { x: 300, y: 300 }),
    note('copy', 500, 500)];
  const gesture = drag(objects, ['zone'], { fixed: object => object.id === 'copy' });
  assert.deepEqual(moved(gesture), ['a', 'b', 'half', 'zone']);
  assert.deepEqual(frameContentSelection([area('zone', 0, 0, 800, 800), note('a', 0, 0, { frameParentId: 'zone' }), note('b', 0, 0, { frameParentId: 'zone' }),
    note('c', 0, 0), link('tied', 'a', 'b'), link('away', 'a', 'c')], ['zone']).map(object => object.id), ['zone', 'a', 'b', 'tied']);
});

const node = (id, x, y, parentId = null, fields = {}) => ({ id, type: 'rect', x, y, w: 100, h: 40, mindMapParentId: parentId, ...fields });
/** Une racine, une branche de deux nœuds et une autre idée : 340 × 140 depuis (x, y). */
const mindMap = (x, y, fields = {}) => [node('root', x, y, null, fields), node('a', x + 120, y, 'root', fields), node('a1', x + 240, y, 'a', fields), node('b', x + 120, y + 100, 'root', fields)];
const mapIn = zone => ({ a: zone, a1: zone, b: zone, root: zone });

test('a whole mind map enters an area, follows it, and stays out when it straddles the edge', () => {
  const objects = [area('zone', 0, 0, 500, 400), ...mindMap(50, 50)];
  assert.deepEqual(moved(drag(objects, ['zone'])), ['a', 'a1', 'b', 'root', 'zone']);
  assert.deepEqual(parents(resolveAreaDrag(drag(objects, ['zone']), 5000, 0)), mapIn('zone'));
  assert.deepEqual(parents(createArea(areaScene(mindMap(50, 50)), area('new', 0, 0, 500, 400))), mapIn('new'));
  assert.deepEqual(parents(createArea(areaScene(mindMap(50, 50)), area('new', 0, 0, 300, 400))), {}, 'à cheval, rien n’entre');
  const straddling = [area('zone', 0, 0, 300, 400), ...mindMap(50, 50)];
  assert.deepEqual(moved(drag(straddling, ['zone'])), ['zone']);
  assert.deepEqual(parents(resizeArea(areaScene(straddling), straddling[0], { x: 0, y: 0, w: 600, h: 400 })), mapIn('zone'));
  const held = [area('zone', 0, 0, 500, 400), ...mindMap(50, 50, { frameParentId: 'zone' })];
  assert.deepEqual(parents(resizeArea(areaScene(held), held[0], { x: 0, y: 0, w: 300, h: 400 })), mapIn(null));
  assert.deepEqual(areaAround(areaScene(mindMap(50, 50)), ['a'], 0), { x: 50, y: 50, w: 340, h: 140 }, 'une zone autour d’un nœud entoure sa carte');
});

test('a branch moves alone, and takes its whole map in or out of the area', () => {
  const objects = [area('zone', 0, 0, 500, 400), ...mindMap(50, 50, { frameParentId: 'zone' })];
  const branch = drag(objects, ['a', 'a1']);
  assert.deepEqual(moved(branch), ['a', 'a1']);
  assert.deepEqual(parents(resolveAreaDrag(branch, 0, 100)), {});
  assert.deepEqual(parents(resolveAreaDrag(branch, 0, 2000)), mapIn(null));
  // Un nœud qui dépassait déjà n’en chasse pas la carte au premier geste.
  const wide = objects.map(object => object.id === 'a1' ? { ...object, x: 450 } : object);
  assert.deepEqual(parents(resolveAreaDrag(drag(wide, ['b']), 0, 20)), {});
  const locked = objects.map(object => object.id === 'b' ? { ...object, locked: true } : object);
  assert.deepEqual(moved(drag(locked, ['a', 'a1'])), ['a', 'a1'], 'un voisin verrouillé ne retient pas la branche');
  assert.equal(prepareAreaDrag(areaScene(locked), ['b']).error.code, 'frame_layout_locked');
  assert.deepEqual(moved(drag(locked, ['zone'], { lockedContent: true })), ['a', 'a1', 'b', 'root', 'zone']);
});

test('a map joined to a group stays whole with it, and a table under a map leaves it free', () => {
  const objects = [area('zone', 0, 0, 600, 400), ...mindMap(50, 50).map(object => object.id === 'b' ? { ...object, groupId: 'g' } : object), note('mate', 420, 200, { groupId: 'g' })];
  assert.deepEqual(parents(resolveAreaDrag(drag(objects, ['zone']), 5000, 0)), { ...mapIn('zone'), mate: 'zone' });
  assert.deepEqual(moved(drag(objects, ['b'])), ['b', 'mate']);
  const table = { id: 'table', type: 'table', x: 0, y: 0, w: 600, h: 400, text: '' };
  assert.deepEqual(moved(drag([table, ...mindMap(50, 50)], ['table'], { tableContent: true })), ['table']);
});

test('a new or attached node joins the area of its map', () => {
  const held = mindMap(50, 50, { frameParentId: 'zone' });
  const zone = area('zone', 0, 0, 500, 400);
  const join = (frame, map) => joinAreas(areaScene([frame, ...map, node('new', 700, 50, 'a1')]), [node('new', 700, 50, 'a1')])[0].frameParentId;
  assert.equal(join(zone, held), 'zone', 'même s’il dépasse');
  assert.equal(join(zone, mindMap(50, 50)), undefined);
  assert.equal(join({ ...zone, locked: true }, held), undefined);
  // Resté sans zone, il suit quand même la carte.
  const partial = [zone, ...held, node('new', 200, 200, 'a1')];
  assert.deepEqual(moved(drag(partial, ['zone'])), ['a', 'a1', 'b', 'new', 'root', 'zone']);
  assert.deepEqual(frameContentSelection(partial, ['zone']).map(({ id }) => id).sort(), ['a', 'a1', 'b', 'new', 'root', 'zone']);
  const other = [zone, ...held, node('far', 900, 0), node('leaf', 1050, 0, 'far')];
  assert.deepEqual([...mapParents(areaScene(other), 'a', { branch: new Set(['leaf']) })], [['leaf', 'zone']]);
  assert.deepEqual([...mapParents(areaScene(other), 'far', { branch: new Set(['a', 'a1']) })], [['a', null], ['a1', null]]);
  assert.deepEqual(Object.fromEntries(mapParents(areaScene(other), 'root', { areaId: null })), mapIn(null));
});

test('a node left without area keeps its map where it is, and joins it as soon as it can', () => {
  const zone = area('zone', 0, 0, 500, 400);
  const map = [...mindMap(50, 50, { frameParentId: 'zone' }), node('new', 200, 200, 'a1')];
  const step = (frame, options) => parents(resolveAreaDrag(drag([frame, ...map], ['b'], options), 5, 5));
  assert.deepEqual(step({ ...zone, locked: true }), {}, 'zone verrouillée');
  assert.deepEqual(step(zone, { limit: 5 }), {}, 'zone pleine');
  assert.deepEqual(step(zone), { new: 'zone' });
  assert.deepEqual(parents(resolveAreaDrag(drag([zone, ...map], ['zone']), 5000, 0)), { new: 'zone' });
  assert.deepEqual(parents(resizeArea(areaScene([zone, ...map]), zone, { ...zone, w: 600 })), { new: 'zone' });
  const locked = map.map(object => object.id === 'b' ? { ...object, locked: true } : object);
  assert.equal(moved(drag([zone, ...locked], ['zone'], { lockedContent: true })).length, 6, 'un nœud verrouillé suit avec les autres');
});

test('a map that already overflows stays in its area when its nodes are spaced or scaled', () => {
  const zone = area('zone', 0, 0, 500, 400);
  const map = mindMap(50, 50, { frameParentId: 'zone' }).map(object => object.id === 'a1' ? { ...object, x: 450 } : object);
  assert.deepEqual(parents(placedMembers(areaScene([zone, ...map]), new Map([['b', { x: 200 }], ['root', { x: 40 }]]))), {});
  const loose = map.map(object => object.id === 'a1' ? { ...object, frameParentId: null } : object);
  const objects = [zone, ...loose];
  const places = new Map(objects.map(({ id, x, y, w, h }) => [id, { x: x * 2, y: y * 2, w: w * 2, h: h * 2 }]));
  assert.deepEqual(parents(scaledAreaMembers(areaScene(objects), places)), {});
});

test('a map spread over two areas keeps its nodes in each of them', () => {
  const [root, a, a1, b] = mindMap(50, 50, { frameParentId: 'one' });
  const objects = [area('one', 0, 0, 500, 400), area('two', 1000, 0, 500, 400), root, a, ...[a1, b].map(object => ({ ...object, x: object.x + 1000, frameParentId: 'two' }))];
  assert.deepEqual(moved(drag(objects, ['one'])), ['a', 'one', 'root']);
  assert.deepEqual(frameContentSelection(objects, ['one']).map(({ id }) => id).sort(), ['a', 'one', 'root']);
});

// Lue dans le modèle : un type ajouté plus tard passe ici sans qu’on y pense.
const everyType = [.../ObjectType = ([^;]+);/u.exec(readFileSync(new URL('../../src/model.ts', import.meta.url), 'utf8'))[1].matchAll(/'(\w+)'/gu)].map(([, type]) => type);

test('every type of object enters an area and follows it, whatever brought them together', () => {
  assert.ok(everyType.length >= 16);
  for (const type of everyType) {
    const thing = (x, fields = {}) => ({ id: 'thing', type, x, y: 100, w: 120, h: 90, points: [{ x: 0, y: 0 }, { x: 120, y: 90 }], ...fields });
    const zone = area('zone', 0, 0, 600, 400);
    const scene = areaScene([thing(100)]);
    assert.deepEqual(parents(createArea(scene, zone)), { thing: 'zone' }, `${type} : zone dessinée`);
    assert.deepEqual(parents(createArea(scene, zone, ['thing'])), { thing: 'zone' }, `${type} : ajouté à une zone`);
    assert.deepEqual(parents(resolveAreaDrag(drag([zone, thing(1100)], ['zone']), 1000, 0)), { thing: 'zone' }, `${type} : zone posée dessus`);
    assert.deepEqual(parents(resolveAreaDrag(drag([zone, thing(1100)], ['thing']), -1000, 0)), { thing: 'zone' }, `${type} : glissé dedans`);
    assert.deepEqual(parents(resizeArea(areaScene([zone, thing(1100)]), zone, { ...zone, w: 1400 })), { thing: 'zone' }, `${type} : zone agrandie`);
    assert.equal(joinAreas(areaScene([zone, thing(100)]), [thing(100)])[0].frameParentId, 'zone', `${type} : créé dedans`);
    assert.deepEqual(moved(drag([zone, thing(100, { frameParentId: 'zone' })], ['zone'])), ['thing', 'zone'], `${type} : suit la zone`);
    const locked = thing(1100, { locked: true });
    assert.deepEqual(parents(resizeArea(areaScene([zone, locked], { lockedContent: true }), zone, { ...zone, w: 1400 })), { thing: 'zone' }, `${type} verrouillé : zone agrandie`);
    assert.deepEqual(moved(drag([zone, { ...locked, x: 100, frameParentId: 'zone' }], ['zone'], { lockedContent: true })), ['thing', 'zone'], `${type} verrouillé : suit la zone`);
  }
});

test('resizing an area takes what it covers and releases what comes out to the area above', () => {
  const objects = [area('host', -1000, -1000, 5000, 5000), area('zone', 0, 0, 400, 400, { frameParentId: 'host' }), note('stay', 20, 20, { frameParentId: 'zone' }),
    note('out', 280, 20, { frameParentId: 'zone' }), note('spill', 350, 350, { frameParentId: 'zone' }), note('near', 20, 500, { frameParentId: 'host' }), note('free', 200, 500)];
  const scene = areaScene(objects);
  const [, zone] = objects;
  assert.deepEqual(parents(resizeArea(scene, zone, { x: 0, y: 0, w: 300, h: 700 })), { free: 'zone', near: 'zone', out: 'host' });
  assert.deepEqual(parents(resizeArea(scene, zone, { x: 0, y: 0, w: 410, h: 410 })), {}, 'an object that already crossed the edge does not change');
  assert.deepEqual(parents(resizeArea(scene, objects[0], { x: -1000, y: -1000, w: 6000, h: 6000 })), { free: 'host' });
  assert.deepEqual(parents(resizeArea(scene, zone, { x: -2000, y: -2000, w: 9000, h: 9000 })), {}, 'an area never takes the area that holds it, which stays the smallest around its objects');
});

test('objects resized together leave the area they outgrow and enter the smallest one around them', () => {
  const objects = [area('host', 0, 0, 1000, 1000), area('zone', 0, 0, 400, 400, { frameParentId: 'host' }), area('sealed', 0, 500, 300, 300, { locked: true }),
    note('a', 20, 20, { frameParentId: 'zone' }), note('b', 220, 20, { frameParentId: 'zone' }), note('kept', 20, 520, { frameParentId: 'sealed' })];
  const scene = areaScene(objects);
  const box = (x, y, side) => ({ x, y, w: side, h: side });
  const resized = boxes => parents(placedMembers(scene, new Map(Object.entries(boxes))));
  assert.deepEqual(resized({ a: box(20, 20, 150), b: box(200, 20, 150) }), {}, 'still inside');
  assert.deepEqual(resized({ a: box(20, 20, 200), b: box(300, 20, 200) }), { b: 'host' });
  assert.deepEqual(resized({ a: box(20, 20, 2000), b: box(3000, 20, 2000) }), { a: null, b: null });
  assert.deepEqual(resized({ kept: box(20, 520, 200) }), {}, 'a locked area keeps what still fits in it');
  assert.deepEqual(resized({ kept: box(20, 520, 400) }), { kept: 'host' });
  // Un groupe change de zone tout entier, même si un seul de ses objets dépasse.
  const grouped = areaScene(objects.map(object => ['a', 'b'].includes(object.id) ? { ...object, groupId: 'g' } : object));
  const together = boxes => parents(placedMembers(grouped, new Map(Object.entries(boxes))));
  assert.deepEqual(together({ a: box(20, 20, 150), b: box(200, 20, 150) }), {});
  assert.deepEqual(together({ a: box(20, 20, 200), b: box(300, 20, 200) }), { a: 'host', b: 'host' });
  const full = areaScene([area('zone', 0, 0, 400, 400), note('one', 10, 10, { frameParentId: 'zone' }), note('a', 350, 0), note('b', 350, 200)], { limit: 3 });
  const drop = placedMembers(full, new Map([['a', box(200, 0, 50)], ['b', box(200, 200, 50)]]));
  assert.deepEqual([parents(drop), drop.crowded], [{ a: 'zone' }, true], 'an area never takes more than it can hold');
});

test('a new area takes what it surrounds and joins the area around it', () => {
  const objects = [area('host', 0, 0, 2000, 2000), note('member', 100, 100, { frameParentId: 'host' }), note('loose', 300, 100), note('beside', 900, 100)];
  const created = createArea(areaScene(objects), area('new', 50, 50, 600, 400));
  assert.equal(created.parentId, 'host');
  assert.deepEqual(parents(created), { loose: 'new', member: 'new' });
  assert.equal(createArea(areaScene(objects), area('wide', -50, -50, 4000, 4000)).parentId, null);
  assert.deepEqual(parents(createArea(areaScene(objects), area('wide', -50, -50, 4000, 4000))), { beside: 'host', host: 'wide', loose: 'host' });
  const fresh = [note('fresh', 50, 50), note('edge', 1950, 50), link('tied', 'member', 'loose'), note('held', 60, 60, { frameParentId: 'other' }),
    note('pair', 60, 60, { groupId: 'g' }), note('mate', 1950, 60, { groupId: 'g' })];
  assert.deepEqual(joinAreas(areaScene([...objects, ...fresh]), fresh).map(object => object.frameParentId), ['host', undefined, undefined, 'other', undefined, undefined]);
  // Le déplacement de cette zone attend : elle n’est plus à l’écran là où le tableau la croit, et l’objet va à celle d’en dessous.
  const nested = [...objects, area('near', 0, 0, 500, 500, { frameParentId: 'host' })];
  assert.deepEqual([undefined, new Set(['near']), new Set(['near', 'host'])]
    .map(moving => joinAreas(areaScene([...nested, fresh[0]]), [fresh[0]], moving)[0].frameParentId), ['near', 'host', undefined]);
  // Une zone dessinée à cette place n’y entre pas non plus, et ne prend pas les objets dont le déplacement attend.
  const drawn = createArea(areaScene(nested), area('new', 50, 50, 420, 400), undefined, new Set(['near', 'member']));
  assert.deepEqual([drawn.parentId, parents(drawn)], ['host', { loose: 'new' }]);
});

test('a new area drawn around a selection takes it whole, even from another area, and leaves out what cannot enter one', () => {
  const grid = area('grid', 1000, 100, 300, 200, { gridArea: { version: 1, noteIds: ['ranged'] } });
  const objects = [area('host', 0, -100, 3000, 3100), area('left', 50, 50, 300, 300, { frameParentId: 'host' }), note('inside', 100, 100, { frameParentId: 'left' }),
    note('pair', 500, 100, { groupId: 'g' }), note('mate', 700, 100, { groupId: 'g' }), link('tied', 'inside', 'pair'), note('between', 380, 120),
    grid, note('ranged', 1020, 120, { frameParentId: 'grid' }), note('kept', 100, 2000, { locked: true })];
  const scene = areaScene(objects, { carryGrids: true });
  assert.deepEqual(areaAround(scene, ['inside', 'pair', 'mate', 'tied'], 32), { x: 68, y: 68, w: 764, h: 164 });
  const around = (ids, margin = 32) => {
    const { x, y, w, h } = areaAround(scene, ids, margin);
    const created = createArea(scene, area('new', x, y, w, h), ids);
    return [created.parentId, parents(created), created.crowded];
  };
  // Le post-it laissé entre les deux est recouvert : il entre aussi.
  assert.deepEqual(around(['inside', 'pair', 'mate', 'tied']), ['host', { between: 'new', inside: 'new', mate: 'new', pair: 'new' }, false]);
  assert.deepEqual(around(['inside']), ['left', { inside: 'new' }, false], 'la zone neuve tient dans celle de l’objet');
  // Une zone choisie entre avec son contenu, qui lui reste attaché ; une grille se pose dedans sans lui être rattachée.
  assert.deepEqual(around(['left', 'inside', 'between']), ['host', { between: 'new', left: 'new' }, false]);
  assert.deepEqual(around(['grid', 'ranged', 'mate', 'pair'])[1], { mate: 'new', pair: 'new' });
  assert.deepEqual(areaAround(scene, ['grid'], 0), { x: 1000, y: 78, w: 300, h: 222 }, 'le titre au-dessus d’une grille ancienne compte');
  for (const ids of [[], ['tied'], ['ranged'], ['kept'], ['kept', 'between'], ['absent']]) assert.equal(areaAround(scene, ids, 32), undefined, ids.join());
  assert.equal(areaAround(areaScene(objects), ['grid'], 32), undefined, 'un serveur qui ne déplace pas les grilles avec leur zone');
  // Le titre d’une zone neuve a sa place au-dessus du contenu ; celui d’une zone plus ancienne, au-dessus de son bord, reste visible dessous.
  assert.deepEqual(areaAround(scene, ['inside'], 32, undefined, 84), { x: 68, y: 16, w: 164, h: 216 });
  assert.deepEqual(areaAround(scene, ['left', 'inside'], 32, undefined, 84), { x: 18, y: -56, w: 364, h: 438 });
  assert.deepEqual(areaAround(areaScene([area('new', 50, 50, 300, 300, { shape: 'rectangle', fontSize: 36 })]), ['new'], 32, undefined, 84), { x: 18, y: -34, w: 364, h: 416 });
  // Au bord d’un canevas limité, la marge cède, jamais le contenu.
  assert.deepEqual(areaAround(scene, ['inside'], 32, { x: 90, y: 0, w: 120, h: 210 }), { x: 90, y: 68, w: 120, h: 142 });
  assert.deepEqual(areaAround(scene, ['inside'], 32, { x: 120, y: 120, w: 40, h: 40 }), { x: 100, y: 100, w: 100, h: 100 });
});

test('an area added around content near the edge of its area stays in it, or tells that they parted', () => {
  const titled = { shape: 'rectangle', fontSize: 36 };
  const added = (holder, at, canvas) => {
    const scene = areaScene([holder, note('near', at.x, at.y, { frameParentId: holder.id })]);
    const box = areaAround(scene, ['near'], 32, canvas, 84);
    const { parentId, parted } = createArea(scene, area('new', box.x, box.y, box.w, box.h, titled), ['near']);
    return { box, parentId, parted };
  };
  const host = area('host', 0, 0, 600, 400, titled);
  // Les marges cèdent tant que le titre tient au-dessus du contenu.
  assert.deepEqual(added(host, { x: 12, y: 76 }), { box: { x: 0, y: 0, w: 144, h: 208 }, parentId: 'host', parted: false });
  assert.deepEqual(added(host, { x: 490, y: 290 }), { box: { x: 458, y: 206, w: 142, h: 194 }, parentId: 'host', parted: false });
  assert.deepEqual(added(host, { x: 12, y: 63 }), { box: { x: -20, y: -21, w: 164, h: 216 }, parentId: null, parted: true });
  assert.equal(added(area('host', 0, 0, 120, 200, titled), { x: 10, y: 80 }).parted, true, 'une zone de même taille n’entre pas dans l’autre');
  assert.equal(added({ ...host, locked: true }, { x: 200, y: 200 }).parted, true, 'une zone verrouillée ne prend rien');
  assert.deepEqual(added(host, { x: 12, y: 76 }, { x: -50, y: 8, w: 900, h: 900 }).box, { x: 0, y: 8, w: 144, h: 200 });
  // Un arrondi ne fait jamais dépasser la zone neuve.
  for (let step = 1; step <= 400; step += 1) {
    const holder = { ...host, x: step * 977.1 + step / 7, y: -step * 13.3 - step / 9, w: 600 + step / 3, h: 400 + step / 11 };
    assert.equal(added(holder, { x: holder.x + holder.w - 101.3, y: holder.y + holder.h - 100.7 }).parentId, 'host', String(step));
  }
});

test('an area stops at 600 objects and says so', () => {
  const crowd = Array.from({ length: areaMemberLimit }, (_, index) => note(`n${index}`, 20 + index % 30 * 120, 20 + Math.floor(index / 30) * 120));
  const created = createArea(areaScene(crowd), area('zone', 0, 0, 4000, 4000));
  assert.equal(created.parents.size, areaMemberLimit - 1);
  assert.equal(created.crowded, true);
  const full = [area('zone', 0, 0, 4000, 4000), ...crowd.map((object, index) => index ? { ...object, frameParentId: 'zone' } : object), note('next', 5000, 0)];
  assert.equal(drag(full, ['zone']).objects.length, areaMemberLimit);
  const drop = resolveAreaDrag(drag(full, ['next']), -4000, 20);
  assert.deepEqual([drop.parents.size, drop.crowded], [0, true]);
  const over = [...full, note('extra', 3000, 3000, { frameParentId: 'zone' })];
  assert.match(prepareAreaDrag(areaScene(over), ['zone']).error.message, /600/);
});

test('an area gesture frees places first, and deleting an area alone keeps its content', () => {
  const objects = [area('host', 0, 0, 3000, 3000), area('zone', 0, 0, 900, 900, { frameParentId: 'host' }), area('deep', 10, 10, 500, 500, { frameParentId: 'zone' }),
    note('a', 20, 20, { frameParentId: 'deep' }), note('b', 700, 700, { frameParentId: 'zone' })];
  const byId = new Map(objects.map(object => [object.id, object]));
  const updates = areaUpdates(byId, new Map([['a', 'zone'], ['b', null]]), new Map([['a', { x: 60, y: 60 }], ['zone', { x: 1, y: 1 }]]));
  assert.deepEqual(updates.operations.map(operation => operation.objectId), ['b', 'zone', 'a']);
  assert.deepEqual(updates.operations[2], { kind: 'update', objectId: 'a', patch: { x: 60, y: 60, frameParentId: 'zone' }, expectedFrameLayout: { x: 20, y: 20, parentId: 'deep' } });
  assert.equal(areaUpdates(byId, new Map(), new Map([['a', { x: 2e8, y: 0 }]])).error.code, 'frame_layout_coordinates');

  const alone = releaseAreas(objects, new Set(['zone']));
  assert.deepEqual(apply(objects, alone.operations).slice(2).map(object => object.frameParentId), ['host', 'deep', 'host']);
  const chain = releaseAreas(objects, new Set(['zone', 'deep']));
  assert.deepEqual(apply(objects, chain.operations).slice(3).map(object => object.frameParentId), ['host', 'host']);
  assert.equal(releaseAreas(objects.map(object => object.id === 'b' ? { ...object, locked: true } : object), new Set(['zone'])).error.code, 'frame_layout_locked');
});

test('the notes of a removed grid join the area around it, when that area can still take them', () => {
  const grid = area('grid', 100, 100, 300, 300, { gridArea: { version: 1, noteIds: ['n1', 'n2'] } });
  const scene = [area('zone', 0, 0, 1000, 800), note('in', 700, 20, { frameParentId: 'zone' }), grid,
    note('n1', 120, 120, { frameParentId: 'grid' }), note('n2', 240, 120, { frameParentId: 'grid' })];
  const parents = (objects, ids, limit) => {
    const released = releaseAreas(objects, new Set(ids), limit);
    assert.equal(released.ok, true, released.error?.message);
    return apply(objects, released.operations).filter(object => object.id.startsWith('n')).map(object => object.frameParentId);
  };
  assert.deepEqual(parents(scene, ['grid']), ['zone', 'zone']);
  assert.deepEqual(parents(scene, ['grid'], 4), ['zone', 'zone'], 'juste assez de place');
  assert.deepEqual(parents(scene, ['grid'], 3), [null, null], 'zone pleine : ils restent sur le tableau');
  assert.deepEqual(parents(scene, ['zone', 'grid']), [null, null], 'la zone part aussi');
  assert.deepEqual(parents([{ ...scene[0], locked: true }, ...scene.slice(1)], ['grid']), [null, null], 'zone verrouillée');
  assert.deepEqual(parents([{ ...scene[0], w: 350 }, ...scene.slice(1)], ['grid']), [null, null], 'la grille dépasse de la zone');
  // Deux grilles dans la même zone se partagent la place qui reste.
  const second = [area('grid2', 500, 400, 200, 200, { gridArea: { version: 1, noteIds: ['n3'] } }), note('n3', 520, 420, { frameParentId: 'grid2' })];
  assert.deepEqual(parents([...scene, ...second], ['grid', 'grid2'], 4), ['zone', 'zone', null]);
  // Une zone et sa copie superposées : chacune reprend les post-it de sa propre grille, où que soit la copie dans la liste.
  const copy = [area('zone2', 28, 28, 1000, 800), area('grid2', 128, 128, 300, 300, { gridArea: { version: 1, noteIds: ['n3'] } }), note('n3', 148, 148, { frameParentId: 'grid2' })];
  for (const objects of [[...scene, ...copy], [scene[0], copy[0], ...scene.slice(1), ...copy.slice(1)], [...copy.slice(1), ...scene.slice(1), copy[0], scene[0]]]) {
    assert.deepEqual(parents(objects, ['grid']).toSorted(), ['grid2', 'zone', 'zone']);
    assert.deepEqual(parents(objects, ['grid2']).toSorted(), ['grid', 'grid', 'zone2']);
  }
});

test('previewing the move of a full area stays well under one frame', () => {
  const objects = [area('zone', 0, 0, 4000, 4000)];
  for (let index = 0; index < 599; index += 1) objects.push(note(`in${index}`, 20 + index % 30 * 120, 20 + Math.floor(index / 30) * 120, { frameParentId: 'zone' }));
  for (let index = 0; index < 4000; index += 1) objects.push(note(`out${index}`, 9000 + index % 80 * 120, Math.floor(index / 80) * 120));
  const gesture = drag(objects, ['zone']);
  const start = performance.now();
  for (let step = 0; step < 20; step += 1) resolveAreaDrag(gesture, 5200 + step, 0);
  assert.ok((performance.now() - start) / 20 < 16, 'one preview fits in one frame');
});

test('une zone neuve se pose aussi autour d’un cadre dont l’excès se perd dans l’arrondi', () => {
  // L’excès de -287,6 + 314,3 est trop petit pour changer 314,3 : le retrait tournait sans fin et figeait la page.
  const placed = areaAround(areaScene([note('a', -255.6, 0, { w: 250.3 })]), ['a'], 32);
  assert.ok(placed.x + placed.w <= -255.6 + 250.3 + 32 && placed.w > 314.29, JSON.stringify(placed));
});
