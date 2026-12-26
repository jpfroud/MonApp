import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { snappedAngle, turnedSelection } from '../../src/turn-selection.ts';
import { applyBoardObjectPatch } from '../../src/model.ts';
import { rotatedShapeBounds, sceneBounds, shapeRotationDegrees } from '../../server/shape-rotation.mjs';
import { atomicUpdateOperations, boardObjectInput, operationInput } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer } from './support.mjs';

const triangle = { id: 'triangle', type: 'rect', shape: 'triangle', x: 0, y: 0, w: 100, h: 60, text: 'A' };
const pen = { id: 'pen', type: 'pen', x: 200, y: 0, w: 100, h: 0, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], strokeWidth: 4 };
const link = { id: 'link', type: 'arrow', x: 0, y: 100, w: 300, h: 0, points: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 1, y: 0 }, { x: -1, y: 0 }] };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} au lieu de ${expected}`);

test('une sélection tourne comme un seul dessin et revient à sa place', () => {
  const objects = [triangle, pen, link], middle = { x: 150, y: 50 };
  for (const degrees of [15, 45, 90, 200]) {
    const turned = objects.map(object => applyBoardObjectPatch(object, turnedSelection(objects, middle, degrees).get(object.id)));
    const [shape, stroke, arrow] = turned;
    assert.equal(shapeRotationDegrees(shape), degrees > 180 ? degrees - 360 : degrees);
    assert.equal(stroke.rotation, undefined, 'un trait tourne par ses points');
    near(Math.hypot(stroke.points[1].x - stroke.points[0].x, stroke.points[1].y - stroke.points[0].y), 100);
    assert.deepEqual(arrow.points.slice(2), link.points.slice(2), 'les côtés d’attache ne sont pas des positions');
    const back = turnedSelection(turned, middle, -degrees);
    for (const object of objects) for (const field of ['x', 'y', 'w', 'h']) near(back.get(object.id)[field], object[field]);
    assert.equal(back.get('triangle').turned, false);
  }
  assert.equal(snappedAngle(52), 45);
  assert.equal(snappedAngle(-8), -15);
  const straight = sceneBounds([{ ...triangle, rotation: 90, turned: true }]);
  near(straight.w, 60);
  near(rotatedShapeBounds({ ...triangle, rotation: 90 }).w, 100);
});

test('l’angle écrit est borné et réservé aux objets qui tournent', () => {
  assert.equal(boardObjectInput({ ...triangle, rotation: 30, turned: true }).turned, true);
  assert.equal(Object.hasOwn(boardObjectInput({ ...triangle, turned: false }), 'turned'), false);
  for (const object of [{ ...triangle, turned: true }, { ...triangle, rotation: 200, turned: true }, { ...pen, rotation: 30, turned: true },
    { ...triangle, type: 'frame', shape: undefined, rotation: 30, turned: true }]) {
    if (object.shape === undefined) delete object.shape;
    assert.throws(() => boardObjectInput(object), { code: 'invalid_request' });
  }
  const update = patch => operationInput({ id: 'x', kind: 'update', objectId: 'triangle', patch });
  assert.deepEqual(update({ rotation: 30, turned: true, rotationActive: false }).patch, { rotation: 30, turned: true, rotationActive: false });
  for (const patch of [{ turned: true }, { rotation: 0, turned: true }, { rotation: 30, turned: false }, { rotation: 30, turned: true, rotationActive: true },
    { rotation: 30, rotationActive: true }]) assert.throws(() => update(patch), { code: 'invalid_request' });
});

test('le serveur tourne un groupe d’un bloc, garde l’angle et refuse les autres', async t => {
  const app = await startServer(':memory:', { staticDir: null });
  const peers = [];
  t.after(async () => { await Promise.all(peers.map(peer => peer.close())); await app.close(); });
  const owner = await account(app.url, 'Tour propriétaire'), reader = await account(app.url, 'Tour lecture');
  const call = (actor, path, method = 'GET', body) => request(app.url, path, { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id } });
  const square = { id: 'square', type: 'rect', shape: 'rectangle', x: 0, y: 200, w: 80, h: 80, rotation: 20, rotationActive: true };
  const zone = { id: 'zone', type: 'frame', x: 900, y: 0, w: 300, h: 300, text: 'Zone' };
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Tour', objects: [triangle, pen, square, { ...square, id: 'legacy', x: 600 }, { ...square, id: 'last', x: 100 }, zone] });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id, path = `/api/boards/${boardId}`;
  await call(owner, `${path}/share`, 'POST', { email: reader.email, role: 'viewer' });
  const connect = async actor => {
    const peer = connectBoard(app.url, boardId, actor.cookie, [['account', actor.id]]);
    peers.push(peer);
    await peer.open;
    const { draftScope, drawingChoices } = await peer.next(message => message.type === 'snapshot');
    assert.equal(drawingChoices, true);
    return Object.assign(async (objectId, patch) => {
      const op = { id: randomUUID(), kind: 'update', objectId, patch };
      peer.send({ type: 'op', draftScope, op });
      return peer.next(message => message.op?.id === op.id || message.opId === op.id);
    }, { scope: draftScope });
  };
  const send = await connect(owner), refused = await connect(reader);
  const batch = async (peer, draftScope, operations) => {
    const id = randomUUID();
    const written = operations.map(([objectId, patch]) => ({ id: randomUUID(), kind: 'update', objectId, patch }));
    peer.send({ type: 'op-batch', id, draftScope, operations: written });
    return peer.next(message => message.id === id || message.op?.id === written.at(-1).id);
  };
  const read = async id => (await call(owner, path)).data.objects.find(object => object.id === id);
  assert.equal((await refused('triangle', { rotation: 30, turned: true })).code, 'forbidden');
  assert.equal((await send('triangle', { rotation: 30, turned: true })).type, 'op');
  // Un carré déjà tourné entre dans un groupe en changeant d’écriture, puis revient droit.
  assert.equal((await send('square', { groupId: 'g', rotation: 20, turned: true, rotationActive: false })).type, 'op');
  assert.deepEqual([shapeRotationDegrees(await read('square')), (await read('square')).rotationActive], [20, undefined]);
  for (const id of ['triangle', 'square']) assert.equal((await send(id, { x: 40, y: 40, text: 'B' })).type, 'op', 'il se modifie comme un autre');
  // Tout un groupe en un seul envoi : la fenêtre d’angle et « Grouper » passent par là.
  const operations = [['triangle', { rotation: -30, turned: true }], ['pen', { x: 0, y: 0, w: 0, h: 100, points: [{ x: 0, y: 0 }, { x: 0, y: 100 }] }]]
    .map(([objectId, patch]) => ({ id: randomUUID(), kind: 'update', objectId, patch }));
  assert.equal(atomicUpdateOperations(operations).length, 2);
  assert.throws(() => atomicUpdateOperations([{ ...operations[1], patch: { points: [{ x: 0, y: 0 }] } }]), { code: 'invalid_request' });
  assert.equal((await send('triangle', { rotation: 50 })).code, 'invalid_request');
  assert.equal((await send('pen', { rotation: 30, turned: true })).code, 'invalid_request');
  assert.equal((await send('zone', { rotation: 30, turned: true })).code, 'invalid_request');
  // La page de l’auteur ne savait pas que l’autre venait d’écrire l’ancien champ : un seul des deux reste.
  assert.equal((await send('legacy', { rotation: 40, turned: true })).type, 'op');
  assert.deepEqual([(await read('legacy')).turned, (await read('legacy')).rotationActive], [true, undefined]);
  assert.equal((await send('legacy', { x: 700 })).type, 'op');
  assert.equal(applyBoardObjectPatch({ ...square, rotationActive: true }, { rotation: 40, turned: true }).rotationActive, undefined);
  assert.equal((await send('legacy', { locked: true })).type, 'op');
  assert.equal((await send('legacy', { rotation: 50, turned: true })).code, 'object_locked');
  const owned = peers[0];
  assert.ok(!(await batch(owned, send.scope, [['triangle', { rotation: 25, turned: true }], ['square', { rotation: 45, turned: true }]])).code);
  assert.deepEqual([(await read('triangle')).rotation, (await read('square')).rotation], [25, 45]);
  assert.ok((await batch(owned, send.scope, [['triangle', { rotation: 70, turned: true }], ['legacy', { rotation: 70, turned: true }]])).code);
  assert.equal((await read('triangle')).rotation, 25, 'un refus annule tout le lot');
  assert.equal((await send('triangle', { rotation: 0, turned: false })).type, 'op');
  assert.equal(Object.hasOwn(await read('triangle'), 'turned'), false);
  // Canevas borné : rien n’y tourne, mais un objet déjà tourné entre encore dans un groupe.
  assert.equal((await send('last', { x: 100, y: 100 })).type, 'op');
  const bounded = await request(app.url, `${path}/appearance/canvas-bounds`, { cookie: owner.cookie, method: 'PATCH',
    body: { draftScope: send.scope, expectedVersion: 0, bounds: { width: 6000, height: 6000 } }, headers: { 'X-Canevif-Account': owner.id } });
  assert.equal(bounded.status, 200);
  assert.equal((await send('last', { rotation: 20, turned: true, rotationActive: false, groupId: 'g' })).type, 'op');
  assert.equal((await send('last', { rotation: 35, turned: true })).code, 'invalid_request');
});
