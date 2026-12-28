import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rotatedShapeBounds } from '../../server/shape-rotation.mjs';
import { painted, returnRanks } from '../../src/paint-order.ts';
import { fitsAreaBatch, freeSteps, locksOf, outsideLockedAreas, stepLost } from '../../src/stuck-step.ts';

const box = (id, x = 0, fields = {}) => ({ id, type: 'sticky', x, y: 0, w: 100, h: 100, ...fields });

test('un refus définitif retire l’étape, un refus passager la garde', () => {
  for (const code of ['frame_layout_changed', 'invalid_request', 'text_changed', 'frame_parent_unavailable', 'object_replaced', 'paste_form_changed', 'prototype_target_unavailable']) assert.equal(stepLost(code), true, code);
  for (const code of [undefined, 'object_locked', 'rate_limited', 'text_private_workshop', 'sticky_private_workshop', 'text_background_unavailable', 'workshop_tool_restricted', 'attachment_transfer_busy', 'prototype_branch_interrupted', 'write_scope_changed', 'internal_error', 'organization_sso_required']) {
    assert.equal(stepLost(code), false, code);
  }
});

test('l’étape arrêtée par un verrou laisse passer celles qui ne touchent pas aux mêmes objets', () => {
  const step = (order, ...ids) => ({ order, undo: ids.map(objectId => ({ kind: 'update', objectId, patch: { x: 0 } })), redo: [] });
  const history = [step(1, 'a'), step(2, 'b'), step(3, 'b', 'c'), step(4, 'c', 'd')];
  const scene = locked => id => ({ id, locked: id === 'd' && locked });
  const held = new Map([[4, { locks: ['d'], revision: 7 }]]);
  assert.deepEqual(freeSteps(history, held, 7, scene(true)).map(({ order }) => order), [1], 'b suit c, qui attend');
  assert.deepEqual(freeSteps(history, held, 7, scene(false)).map(({ order }) => order), [1, 2, 3, 4]);
  assert.deepEqual(freeSteps(history.slice(3), held, 7, scene(true)).map(({ order }) => order), [4], 'seule, elle se redit');
});

test('la zone créée avant attend l’objet verrouillé qu’elle contient ; sans verrou visible, l’étape attend un changement', () => {
  const objects = { z: { id: 'z', type: 'frame' }, a: box('a', 0, { frameParentId: 'z', locked: true }), b: box('b', 0, { frameParentId: 'z' }) };
  const history = [{ order: 1, undo: [{ kind: 'delete', objectId: 'z' }], redo: [{ kind: 'create', object: objects.z }] },
    { order: 2, undo: [{ kind: 'update', objectId: 'b', patch: { x: 1 } }], redo: [] }, { order: 3, undo: [{ kind: 'update', objectId: 'a', patch: { x: 1 } }], redo: [] }];
  const orders = (held, revision) => freeSteps(history, new Map([[3, held]]), revision, id => objects[id]).map(({ order }) => order);
  assert.deepEqual(orders({ locks: ['a'], revision: 5 }, 9), [2]);
  assert.deepEqual(orders({ locks: [], revision: 5 }, 5), [2]);
  assert.deepEqual(orders({ locks: [], revision: 5 }, 6), [1, 2, 3]);
});

test('le verrou de l’objet passe avant celui de sa zone, et un objet sorti de l’étape ne l’arrête plus', () => {
  const objects = { z: { id: 'z', type: 'frame', locked: true }, a: box('a', 0, { frameParentId: 'z', locked: true }), parti: box('parti', 0, { locked: true }) };
  const step = { order: 1, undo: [{ kind: 'update', objectId: 'a', patch: { x: 1 } }], redo: [] };
  const read = id => objects[id];
  assert.deepEqual(locksOf(step, read), ['a']);
  const other = { order: 2, undo: [{ kind: 'update', objectId: 'b', patch: { x: 1 } }], redo: [] };
  assert.deepEqual(freeSteps([other, step], new Map([[1, { locks: ['parti'], revision: 0 }]]), 0, read).map(({ order }) => order), [2, 1]);
});

test('un lot de zone ne prend que des places gardées ', () => {
  const guard = { x: 0, y: 0, parentId: null };
  const move = (objectId, patch = { x: 1 }, expectedFrameLayout = guard) => ({ kind: 'update', objectId, patch, ...(expectedFrameLayout && { expectedFrameLayout }) });
  assert.equal(fitsAreaBatch([move('a'), move('b')]), true);
  for (const other of [move('b', { rotation: 4 }), move('b', { x: 1 }, null), move('b', { x: 1 }, { ...guard, drop: {} }), { kind: 'delete', objectId: 'b' }]) assert.equal(fitsAreaBatch([move('a'), other]), false);
  assert.equal(fitsAreaBatch([move('a')]), false);
});

test('une suite automatique attend avec son geste', () => {
  const step = (order, id, follows) => ({ order, ...(follows && { follows }), undo: [{ kind: 'update', objectId: id, patch: { x: 0 } }], redo: [] });
  const history = [step(1, 'x'), { ...step(2, 'g'), undo: [...step(2, 'g').undo, ...step(2, 'a').undo] }, step(3, 'a', 2), step(4, 'g')];
  assert.deepEqual(freeSteps(history, new Map([[4, { locks: ['g'], revision: 0 }]]), 0, id => ({ id, locked: id === 'g' })).map(({ order }) => order), [1]);
  // Et le geste attend sa suite, même s’ils ne touchent pas au même objet.
  const apart = [step(1, 'x'), step(2, 'a'), step(3, 'g', 2)];
  assert.deepEqual(freeSteps(apart, new Map([[3, { locks: ['g'], revision: 0 }]]), 0, id => ({ id, locked: id === 'g' })).map(({ order }) => order), [1]);
});

test('beaucoup d’objets au même rang se calculent vite, et l’objet rendu ne les cache pas', () => {
  const many = Array.from({ length: 5000 }, (_, index) => box(`n${index}`, index * 20));
  const start = performance.now();
  const { layers } = returnRanks(many, new Set(many.slice(1000, 1200).map(({ id }) => id)));
  assert.ok(performance.now() - start < 1500, `${performance.now() - start} ms`);
  assert.ok(Math.max(...layers.values()) <= 0);
});

test('une zone verrouillée ne reprend pas un objet ; une grille garde sa règle', () => {
  const scene = area => id => ({ zone: { id: 'zone', type: 'frame', locked: true, ...area }, a: box('a') })[id];
  const body = { kind: 'update', objectId: 'a', patch: { x: 5, frameParentId: 'zone' }, expectedFrameLayout: { x: 0 } };
  assert.deepEqual(outsideLockedAreas([body], [], scene()).bodies, [{ kind: 'update', objectId: 'a', patch: { x: 5 } }]);
  // Le serveur refuse un rattachement sans la place de départ.
  const elsewhere = id => id === 'a' ? box('a', 0, { frameParentId: 'autre' }) : scene()(id);
  assert.deepEqual(outsideLockedAreas([{ ...body, expectedFrameLayout: { x: 0, y: 0, parentId: 'autre', drop: {} } }], [], elsewhere).bodies[0].expectedFrameLayout, { x: 0, y: 0, parentId: 'autre' });
  const guard = (x, parentId) => ({ x, y: 0, parentId, drop: { w: 1 } });
  const step = outsideLockedAreas([{ ...body, expectedFrameLayout: guard(90, null) }, { kind: 'update', objectId: 'b', patch: { x: 6 }, expectedFrameLayout: guard(91, null) }],
    [{ kind: 'update', objectId: 'a', patch: { x: 90, frameParentId: null }, expectedFrameLayout: guard(5, 'zone') }, { kind: 'update', objectId: 'b', patch: { x: 91 }, expectedFrameLayout: guard(6, null) }], scene());
  assert.deepEqual(step.bodies.map(({ patch, expectedFrameLayout }) => [patch, expectedFrameLayout]), [[{ x: 5 }, { x: 90, y: 0, parentId: null }], [{ x: 6 }, { x: 91, y: 0, parentId: null }]]);
  assert.deepEqual(step.back.map(({ patch, expectedFrameLayout }) => [patch, expectedFrameLayout]), [[{ x: 90 }, { x: 5, y: 0, parentId: null }], [{ x: 91 }, { x: 6, y: 0, parentId: null }]]);
  assert.deepEqual(outsideLockedAreas([body], [], id => id === 'a' ? box('a', 0, { frameParentId: 'autre' }) : scene()(id)).bodies[0].patch, { x: 5, frameParentId: null });
  assert.equal(outsideLockedAreas([body], [], scene({ gridArea: {} })), undefined);
});

test('un objet rendu passe entre ce qu’il couvrait et ce qui le couvrait', () => {
  const scene = [box('bas'), box('milieu', 10), box('haut', 20), box('loin', 900)];
  const back = removed => {
    const { layers, raised, order } = returnRanks(scene, new Set(removed));
    const kept = scene.filter(({ id }) => !removed.includes(id)).map(object => ({ ...object, layer: raised.get(object.id) ?? object.layer }));
    const next = [...kept, ...order.map(id => ({ ...scene.find(object => object.id === id), layer: layers.get(id) }))];
    return painted(next, next).map(({ id }) => id).filter(id => id !== 'loin');
  };
  for (const removed of [['bas'], ['milieu'], ['haut'], ['bas', 'haut'], ['haut', 'milieu'], ['bas', 'milieu', 'haut']]) assert.deepEqual(back(removed), ['bas', 'milieu', 'haut'], removed.join());
});

test('une ellipse changée en rectangle garde ses quatre coins une fois tournée', () => {
  const turned = { x: 0, y: 0, w: 240, h: 160, rotation: 45, rotationActive: true };
  const rect = rotatedShapeBounds({ ...turned, type: 'rect' });
  assert.deepEqual(rotatedShapeBounds({ ...turned, type: 'ellipse', shape: 'rounded-rectangle' }), rect);
  assert.deepEqual(rotatedShapeBounds({ ...turned, type: 'rect', shape: 'ellipse' }), rotatedShapeBounds({ ...turned, type: 'ellipse' }));
  assert.notDeepEqual(rotatedShapeBounds({ ...turned, type: 'ellipse' }), rect);
});
