import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { frameHierarchyLimits } from '../../server/frame-hierarchy.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const frame = (id, fields = {}) => ({ id, type: 'frame', x: 0, y: 0, w: 640, h: 400, text: id, ...fields });
const leaf = (id, fields = {}) => ({ id, type: 'sticky', x: 110, y: 130, w: 150, h: 90, text: id, ...fields });
const byId = (snapshot, id) => snapshot.objects.find(object => object.id === id);
const boardPath = id => `/api/boards/${id}`;
const guard = object => ({ x: object.x, y: object.y, parentId: object.frameParentId ?? null });
const update = (id, patch) => ({ id: randomUUID(), kind: 'update', objectId: id, patch });
const guardedUpdate = (object, patch) => ({ ...update(object.id, patch), expectedFrameLayout: guard(object) });
const batch = operations => ({ type: 'op-batch', id: randomUUID(), operations });
const move = (objects, dx, dy) => objects.map(object => guardedUpdate(object, { x: object.x + dx, y: object.y + dy }));

function nestedScene() {
  const parent = frame('parent');
  const child = frame('child', { frameParentId: parent.id, x: 62, y: 44, w: 380, h: 260 });
  const note = leaf('note', { frameParentId: child.id });
  const destination = frame('destination', { x: 710, y: 10, w: 900, h: 570 });
  return { parent, child, note, destination, objects: [note, child, parent, destination] };
}

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => {
    try { await app?.close(); } finally { await database.close(); }
  });
  app = await startServer(database.path);
  const [owner, editor, reader] = await Promise.all(['Iris', 'Alix', 'Camille'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const importObjects = objects => call(owner, '/api/boards/import', 'POST', { name: 'Atelier emboîté', objects });
  const imported = await importObjects(objects);
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = boardPath(id);
  for (const [user, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  }

  async function open(user) {
    const socket = connectBoard(app.url, id, user.cookie);
    await socket.open;
    const initialSnapshot = await socket.next(message => message.type === 'snapshot');
    return { ...socket, initialSnapshot };
  }

  async function snapshot(user = reader, boardId = id) {
    const result = await call(user, boardPath(boardId));
    assert.equal(result.status, 200);
    return result.data;
  }

  async function stage(frameId, method = 'GET', body) {
    const response = await fetch(`${app.url}${path}/frame-stages/${frameId}`, {
      method, headers: { Cookie: owner.cookie, 'X-Canevif-Account': owner.id, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(response.status, 200);
    return response.json();
  }

  return { database, owner, editor, reader, path, call, importObjects, open, snapshot, stage,
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

const sendOperation = (socket, op) => socket.send({ type: 'op', op });
const applied = (socket, operation) => socket.next(message => message.type === 'op' && message.op.id === operation.id);
const rejected = (socket, operation) => socket.next(message => message.type === 'error' && message.opId === operation.id);
const batchRejection = (socket, batch) => socket.next(message => message.type === 'batch-error' && message.id === batch.id);

test('the live server moves and undoes an entire frame subtree in one guarded batch', { timeout: 16_000 }, async t => {
  const { parent, child, note, destination, objects } = nestedScene();
  const f = await fixture(t, objects);
  const [host, viewer] = await Promise.all([f.open(f.owner), f.open(f.reader)]);
  const wire = [];
  viewer.socket.on('message', data => wire.push(JSON.parse(data.toString())));
  const before = await f.snapshot();

  const oldClient = update(parent.id, { x: 35 });
  sendOperation(host, oldClient);
  assert.equal((await rejected(host, oldClient)).code, 'frame_move_incomplete');
  const operations = move([note, parent, child], 720, 18);
  operations[1].patch.frameParentId = destination.id;
  const action = batch(operations);
  viewer.send(action);
  assert.equal((await batchRejection(viewer, action)).code, 'forbidden');
  assert.deepEqual(await f.snapshot(), before);

  host.send(action);
  const delivered = await Promise.all(operations.map(operation => applied(viewer, operation)));
  assert.deepEqual(delivered.map(message => message.revision), [1, 2, 3]);
  const ordinary = wire.filter(message => message.type === 'ops' && message.operations.some(event => event.op.id === operations[0].id));
  assert.equal(ordinary.length, 1);
  assert.deepEqual(ordinary[0].operations.map(({ op }) => op.id), operations.map(({ id }) => id));
  for (const [index, event] of delivered.entries()) {
    assert.equal(Object.hasOwn(event.op, 'expectedFrameLayout'), false);
    assert.deepEqual(event.op.patch, operations[index].patch);
  }

  const moved = await f.snapshot();
  assert.equal(moved.revision, 3);
  assert.deepEqual(byId(moved, destination.id), destination);
  for (const object of [note, parent, child]) {
    assert.deepEqual(byId(moved, object.id), { ...object, x: object.x + 720, y: object.y + 18,
      ...(object.id === parent.id && { frameParentId: destination.id }) });
  }
  const undoOps = [child, parent, note].map(object => guardedUpdate(byId(moved, object.id), {
    x: object.x, y: object.y, ...(object.id === parent.id && { frameParentId: null }),
  }));
  const undo = batch(undoOps);
  host.send(undo);
  assert.deepEqual((await Promise.all(undoOps.map(operation => applied(viewer, operation)))).map(event => event.revision), [4, 5, 6]);
  const restored = await f.snapshot();
  assert.equal(restored.revision, 6);
  assert.deepEqual(restored.objects, objects.map(object => object.id === parent.id ? { ...object, frameParentId: null } : object));

  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const stored = JSON.parse(db.prepare('SELECT payload FROM board_operations WHERE operation_id = ?').get(operations[1].id).payload);
    assert.match(stored.expectedFrameLayoutHash, /^[a-f0-9]{64}$/u);
    assert.equal(Object.hasOwn(stored, 'expectedFrameLayout'), false);
  } finally { db.close(); }
  await f.restart();
  assert.deepEqual(await f.snapshot(), restored);
  const reopened = await f.open(f.owner);
  reopened.send(action);
  const acknowledgements = await Promise.all(operations.map(operation => reopened.next(message => message.type === 'ack' && message.opId === operation.id)));
  assert.deepEqual(acknowledgements.map(message => message.revision), [1, 2, 3]);
  assert.deepEqual(await f.snapshot(), restored);
});

test('live subtree moves roll back for locks, private preparation and stale geometry or membership', { timeout: 16_000 }, async t => {
  const { parent, child, note, objects } = nestedScene();
  const f = await fixture(t, objects);
  const [host, editor] = await Promise.all([f.open(f.owner), f.open(f.editor)]);
  const { draftScope } = await f.snapshot(f.owner);

  async function commit(socket, op) {
    sendOperation(socket, op);
    await applied(socket, op);
  }

  async function rejectsWithoutChange(action, code) {
    const before = await f.snapshot();
    host.send(action);
    assert.equal((await batchRejection(host, action)).code, code);
    assert.deepEqual(await f.snapshot(), before);
  }

  await commit(editor, update(note.id, { locked: true }));
  await rejectsWithoutChange(batch(move([note, parent, child], 5, 15)), 'object_locked');
  await commit(editor, update(note.id, { locked: false }));

  const { frameRevision } = await f.stage(child.id);
  const { stage } = await f.stage(child.id, 'PUT', { draftScope, frameRevision, expectedVersion: null, notes: ['Consigne privée'] });
  const staged = batch(move([note, parent, child], 5, 15));
  await rejectsWithoutChange(staged, 'frame_stage_protected');
  const cleared = await f.stage(child.id, 'PUT', { draftScope, frameRevision, expectedVersion: stage.version, notes: [] });
  assert.deepEqual(cleared.stage.notes, []);

  const staleGeometry = batch(move([note, parent, child], 5, 15));
  await commit(editor, update(note.id, { x: note.x + 13 }));
  await rejectsWithoutChange(staleGeometry, 'frame_layout_changed');
  const shiftedNote = byId(await f.snapshot(), note.id);
  const staleMembership = batch(move([shiftedNote, parent, child], 5, 15));
  const added = leaf('added-later', { frameParentId: parent.id });
  await commit(editor, { id: randomUUID(), kind: 'create', object: added });
  await rejectsWithoutChange(staleMembership, 'frame_move_incomplete');

  const deleteParent = { id: randomUUID(), kind: 'delete', objectId: child.id };
  sendOperation(host, deleteParent);
  assert.equal((await rejected(host, deleteParent)).code, 'frame_has_children');

  const current = await f.snapshot();
  await f.restart();
  const reopened = await f.open(f.owner);
  reopened.send(staged);
  assert.equal((await batchRejection(reopened, staged)).code, 'frame_stage_protected');
  assert.deepEqual(await f.snapshot(), current);
  const fresh = batch(move([shiftedNote, parent, added, child], 5, 15));
  reopened.send(fresh);
  await Promise.all(fresh.operations.map(operation => applied(reopened, operation)));
  const later = await f.snapshot();
  assert.equal(later.revision, current.revision + 4);
  assert.equal(byId(later, added.id).x, added.x + 5);
  assert.equal(byId(later, child.id).y, child.y + 15);
});

test('whole-board JSON, duplicate and version restoration preserve linked content and reject malformed archives', { timeout: 16_000 }, async t => {
  const { parent, child, note, objects } = nestedScene();
  const secondNote = leaf('end', { frameParentId: child.id, x: 280 });
  const connector = { id: 'notes-link', type: 'connector', x: 0, y: 0, w: 0, h: 0,
    frameParentId: child.id, fromId: note.id, toId: secondNote.id };
  const f = await fixture(t, [connector, secondNote, ...objects]);
  const source = (await f.snapshot()).objects;
  const portable = JSON.parse(JSON.stringify(source)).reverse();
  const imported = await f.importObjects(portable);
  assert.equal(imported.status, 201);
  assert.deepEqual((await f.snapshot(f.owner, imported.data.board.id)).objects, portable);

  const duplicate = await f.call(f.owner, `${f.path}/duplicate`, 'POST');
  assert.equal(duplicate.status, 201);
  assert.deepEqual((await f.snapshot(f.owner, duplicate.data.board.id)).objects, source);

  const saved = await f.call(f.owner, `${f.path}/versions`, 'POST', { name: 'Structure de l’atelier' });
  assert.equal(saved.status, 201);
  const restored = await f.call(f.owner, `${f.path}/versions/${saved.data.version.id}`, 'POST');
  assert.equal(restored.status, 201);
  assert.deepEqual((await f.snapshot(f.owner, restored.data.board.id)).objects, source);

  const missing = await f.importObjects(source.filter(object => object.id !== child.id));
  assert.equal(missing.status, 400);
  const cycle = await f.importObjects(source.map(object => object.id === parent.id ? { ...object, frameParentId: child.id } : object));
  assert.equal(cycle.status, 400);
});

function frameDrop(snapshot, objectId, patch) {
  const object = byId(snapshot, objectId);
  const old = guard(object);
  const frames = [old.parentId, patch.frameParentId].filter(id => id !== null).map(id => {
    const parent = byId(snapshot, id);
    return { id, ...guard(parent), w: parent.w, h: parent.h, locked: Boolean(parent.locked) };
  });
  return { ...update(objectId, patch), expectedFrameLayout: { ...old, drop: {
    observedRevision: snapshot.revision, w: object.w, h: object.h, rotation: object.rotation ?? 0, frames,
  } } };
}

test('live frame drops move and change membership together with privacy and durable replay', { timeout: 16_000 }, async t => {
  const note = leaf('note', { x: -220 });
  const unrelated = leaf('unrelated', { x: -440 });
  const left = frame('left');
  const right = frame('right', { x: 700 });
  const f = await fixture(t, [left, right, note, unrelated]);
  const [host, editor, viewer] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.reader)]);
  assert.equal(editor.initialSnapshot.frameObjectDrops, true);
  const before = await f.snapshot();
  const attach = frameDrop(before, note.id, { x: 120, y: 145, frameParentId: left.id });

  sendOperation(viewer, attach);
  assert.equal((await rejected(viewer, attach)).code, 'forbidden');
  assert.deepEqual(await f.snapshot(), before);

  const unrelatedUpdate = update(unrelated.id, { text: 'Autre note' });
  sendOperation(host, unrelatedUpdate);
  assert.equal((await applied(viewer, unrelatedUpdate)).revision, before.revision + 1);

  async function commitDrop(operation, revision) {
    sendOperation(editor, operation);
    const delivered = await applied(viewer, operation);
    assert.equal(delivered.revision, revision);
    const { expectedFrameLayout: _guard, ...publicOperation } = operation;
    assert.deepEqual(delivered.op, publicOperation);
    const snapshot = await f.snapshot();
    assert.equal(snapshot.revision, revision);
    assert.deepEqual(byId(snapshot, note.id), { ...note, ...operation.patch });
    return snapshot;
  }

  const attached = await commitDrop(attach, before.revision + 2);
  assert.equal(byId(attached, unrelated.id).text, 'Autre note');
  const transfer = frameDrop(attached, note.id, { x: 750, y: 130, frameParentId: right.id });
  const transferred = await commitDrop(transfer, attached.revision + 1);
  const inverse = frameDrop(transferred, note.id, { x: 120, y: 145, frameParentId: left.id });
  const restored = await commitDrop(inverse, transferred.revision + 1);
  const detach = frameDrop(restored, note.id, { x: note.x, y: note.y, frameParentId: null });
  const detached = await commitDrop(detach, restored.revision + 1);

  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const stored = JSON.parse(db.prepare('SELECT payload FROM board_operations WHERE operation_id = ?').get(transfer.id).payload);
    assert.match(stored.expectedFrameLayoutHash, /^[a-f0-9]{64}$/u);
    assert.equal(Object.hasOwn(stored, 'expectedFrameLayout'), false);
  } finally { db.close(); }
  await f.restart();
  assert.deepEqual(await f.snapshot(), detached);
  const reopened = await f.open(f.editor);
  for (const [operation, revision] of [[attach, attached.revision], [transfer, transferred.revision]]) {
    sendOperation(reopened, operation);
    const ack = await reopened.next(message => message.type === 'ack' && message.opId === operation.id);
    assert.equal(ack.revision, revision);
  }
  assert.deepEqual(await f.snapshot(), detached);
});

test('live frame drops reject stale source and destination geometry or incarnations before changing the scene', { timeout: 16_000 }, async t => {
  const left = frame('left');
  const right = frame('right', { x: 700 });
  const note = leaf('note', { frameParentId: left.id, rotation: 17 });
  const f = await fixture(t, [left, right, note]);
  const [host, peer] = await Promise.all([f.open(f.owner), f.open(f.editor)]);
  const buildDrop = snapshot => frameDrop(snapshot, note.id, { x: 850, y: 120, frameParentId: right.id });
  const deleteObject = objectId => ({ id: randomUUID(), kind: 'delete', objectId });
  const createObject = object => ({ id: randomUUID(), kind: 'create', object });

  async function commit(op) {
    sendOperation(peer, op);
    await applied(peer, op);
  }

  async function rejectsWithoutChange(operation, code, label) {
    const before = await f.snapshot();
    sendOperation(host, operation);
    assert.equal((await rejected(host, operation)).code, code, label);
    assert.deepEqual(await f.snapshot(), before, label);
  }

  let proposed = buildDrop(await f.snapshot());
  proposed.expectedFrameLayout.drop.frames.shift();
  await rejectsWithoutChange(proposed, 'invalid_request', 'the source parent must be in the guard');

  for (const [label, change, error] of [
    ['destination movement', update(right.id, { x: 725 }), 'frame_layout_changed'],
    ['destination resizing', update(right.id, { w: 690 }), 'frame_layout_changed'],
    ['source resizing', update(note.id, { w: 180 }), 'frame_layout_changed'],
    ['source rotation', update(note.id, { rotation: 28 }), 'frame_layout_changed'],
    ['source lock', update(note.id, { locked: true }), 'object_locked'],
  ]) {
    proposed = buildDrop(await f.snapshot());
    await commit(change);
    await rejectsWithoutChange(proposed, error, label);
  }
  await commit(update(note.id, { locked: false }));

  let observed = await f.snapshot();
  proposed = buildDrop(observed);
  await commit(deleteObject(right.id));
  await rejectsWithoutChange(proposed, 'frame_layout_changed', 'deleted destination');
  await commit(createObject(byId(observed, right.id)));
  await rejectsWithoutChange(buildDrop(observed), 'frame_layout_changed', 'replacement destination with identical geometry');

  observed = await f.snapshot();
  proposed = buildDrop(observed);
  await commit(deleteObject(note.id));
  await commit(createObject(byId(observed, note.id)));
  await rejectsWithoutChange(proposed, 'object_replaced', 'replacement source with identical geometry');

  const fresh = buildDrop(await f.snapshot());
  sendOperation(host, fresh);
  const success = await applied(host, fresh);
  assert.deepEqual(success.op.patch, fresh.patch);
  assert.equal(byId(await f.snapshot(), note.id).frameParentId, right.id);
});

function frameDropBatch(snapshot, draftScope, items, dx, dy) {
  const operations = items.map(({ objectId, parentId }) => {
    const object = byId(snapshot, objectId);
    return {
      id: randomUUID(), objectId,
      patch: { x: object.x + dx, y: object.y + dy, frameParentId: parentId },
      expected: { ...guard(object), w: object.w, h: object.h, rotation: object.rotation ?? 0, groupId: object.groupId ?? null },
    };
  });
  const parents = new Set(operations.flatMap(({ expected, patch }) => [expected.parentId, patch.frameParentId]));
  parents.delete(null);
  const frames = Array.from(parents, id => {
    const parent = byId(snapshot, id);
    return { id, ...guard(parent), w: parent.w, h: parent.h, locked: Boolean(parent.locked) };
  });
  return { type: 'op-batch-frame-drop', id: operations[0].id, draftScope, observedRevision: snapshot.revision, frames, operations };
}

function publicFrameDropOperations(command) {
  return command.operations.map(({ id, objectId, patch }) => ({ id, kind: 'update', objectId, patch }));
}

test('a live frame drop batch exchanges 200 members between full branches and replays its exact ordered receipts', {
  timeout: 20_000,
}, async t => {
  const left = frame('left', { w: 1000, h: 1200 });
  const right = frame('right', { x: -300, y: -20, w: 1550, h: 1240 });
  const moving = (parent, x) => Array.from({ length: 100 }, (_, index) =>
    leaf(parent.id + '-moving-' + index, { x, y: 30 + index * 10, w: 24, h: 24, frameParentId: parent.id }));
  const { members: capacity } = frameHierarchyLimits;
  const residents = (parent, x) => Array.from({ length: capacity - 101 }, (_, index) => leaf(parent.id + '-resident-' + index, {
    x: x + index % 25 * 7, y: 40 + Math.floor(index / 25) * 45, w: 24, h: 24, frameParentId: parent.id,
  }));
  const leftMoving = moving(left, 955);
  const rightMoving = moving(right, -40);
  const leftResidents = residents(left, 220);
  const rightResidents = residents(right, -265);
  const f = await fixture(t, [left, right, ...leftMoving, ...rightMoving, ...leftResidents, ...rightResidents]);
  const [writer, viewer] = await Promise.all([f.open(f.editor), f.open(f.reader)]);
  assert.equal(writer.initialSnapshot.frameObjectDropBatches, true);
  const { draftScope } = writer.initialSnapshot;
  assert.equal(typeof draftScope, 'string');
  const before = await f.snapshot();
  const members = [...leftMoving.map(({ id }) => ({ objectId: id, parentId: right.id })),
    ...rightMoving.map(({ id }) => ({ objectId: id, parentId: left.id }))];
  const command = frameDropBatch(before, draftScope, members, 65, 0);
  assert.equal(command.operations.length, 200);
  const branchSize = (snapshot, parentId) => 1 + snapshot.objects.filter(object => object.frameParentId === parentId).length;
  assert.deepEqual([branchSize(before, left.id), branchSize(before, right.id)], [capacity, capacity]);

  assert.equal(viewer.initialSnapshot.draftScope, undefined);
  viewer.send(command);
  assert.equal((await batchRejection(viewer, command)).code, 'write_scope_changed');
  assert.deepEqual(await f.snapshot(), before);

  const overflow = frameDropBatch(before, draftScope, members.slice(0, 2), 65, 0);
  writer.send(overflow);
  assert.equal((await batchRejection(writer, overflow)).code, 'frame_hierarchy_limit');
  assert.deepEqual(await f.snapshot(), before);

  const publications = [];
  viewer.socket.on('message', raw => {
    const event = JSON.parse(String(raw));
    if (event.type === 'ops') publications.push(event);
  });
  writer.send(command);
  await applied(viewer, command.operations.at(-1));
  assert.equal(publications.length, 1);
  assert.deepEqual(publications[0].operations.map(({ op }) => op), publicFrameDropOperations(command));
  assert.deepEqual(publications[0].operations.map(({ revision }) => revision),
    Array.from({ length: 200 }, (_, index) => before.revision + index + 1));

  const exchanged = await f.snapshot();
  assert.equal(exchanged.revision, before.revision + 200);
  assert.deepEqual([branchSize(exchanged, left.id), branchSize(exchanged, right.id)], [capacity, capacity]);
  const patches = new Map(command.operations.map(({ objectId, patch }) => [objectId, patch]));
  assert.deepEqual(exchanged.objects, before.objects.map(object => ({ ...object, ...patches.get(object.id) })));

  await f.restart();
  assert.deepEqual(await f.snapshot(), exchanged);
  const reopened = await f.open(f.editor);
  const acknowledgements = [];
  reopened.socket.on('message', raw => {
    const event = JSON.parse(String(raw));
    if (event.type === 'ack') acknowledgements.push({ opId: event.opId, revision: event.revision });
  });
  reopened.send(command);
  await reopened.next(message => message.type === 'ack' && message.opId === command.operations.at(-1).id);
  assert.deepEqual(acknowledgements, command.operations.map(({ id }, index) => ({ opId: id, revision: before.revision + index + 1 })));
  assert.deepEqual(await f.snapshot(), exchanged);
});

test('a live frame drop batch guards unchanged parents and complete groups, then restores heterogeneous parents', {
  timeout: 16_000,
}, async t => {
  const left = frame('left', { w: 320 });
  const middle = frame('middle', { x: 360, w: 320 });
  const right = frame('right', { x: 760, w: 520 });
  const groupId = 'atelier';
  const first = leaf('first', { x: 110, w: 60, frameParentId: left.id, groupId });
  const second = leaf('second', { x: 420, w: 60, frameParentId: middle.id, groupId });
  const independent = leaf('independent', { x: 8, y: 450, w: 52, h: 60 });
  const joiner = leaf('joiner', { x: 180, w: 52, frameParentId: left.id });
  const f = await fixture(t, [left, middle, right, first, second, independent, joiner]);
  const [writer, peer, viewer] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.reader)]);
  const { draftScope } = writer.initialSnapshot;
  const members = [{ objectId: first.id, parentId: right.id }, { objectId: second.id, parentId: right.id },
    { objectId: independent.id, parentId: null }];

  async function commit(operation) {
    sendOperation(peer, operation);
    await applied(viewer, operation);
  }

  async function rejectsWithoutChange(command, label, code = 'frame_layout_changed') {
    const before = await f.snapshot();
    writer.send(command);
    assert.equal((await batchRejection(writer, command)).code, code, label);
    assert.deepEqual(await f.snapshot(), before, label);
  }

  const nonRigid = frameDropBatch(await f.snapshot(), draftScope, members, 700, 0);
  nonRigid.operations[1].patch.x += 1;
  await rejectsWithoutChange(nonRigid, 'all moving members must share one translation', 'invalid_request');

  const staleGeometry = frameDropBatch(await f.snapshot(), draftScope, members, 700, 0);
  await commit(update(independent.id, { w: independent.w + 8 }));
  await rejectsWithoutChange(staleGeometry, 'geometry of an object whose parent would not change');

  const staleGroup = frameDropBatch(await f.snapshot(), draftScope, members, 700, 0);
  await commit(update(joiner.id, { groupId }));
  await rejectsWithoutChange(staleGroup, 'a new group member was not in the original selection');
  await commit(update(joiner.id, { groupId: null }));

  const before = await f.snapshot();
  const moveTogether = frameDropBatch(before, draftScope, members, 700, 0);
  writer.send(moveTogether);
  await applied(viewer, moveTogether.operations.at(-1));
  const moved = await f.snapshot();
  assert.equal(moved.revision, before.revision + members.length);
  for (const { objectId, patch: { x, y, frameParentId } } of moveTogether.operations) {
    const original = byId(before, objectId);
    assert.deepEqual(byId(moved, objectId), { ...original, x, y,
      ...((original.frameParentId ?? null) !== frameParentId && { frameParentId }) });
  }
  assert.deepEqual(byId(moved, joiner.id), byId(before, joiner.id));

  const originalParents = members.map(({ objectId }) => ({ objectId, parentId: byId(before, objectId).frameParentId ?? null }));
  const restore = frameDropBatch(moved, draftScope, originalParents, -700, 0);
  writer.send(restore);
  await applied(viewer, restore.operations.at(-1));
  const restored = await f.snapshot();
  assert.equal(restored.revision, before.revision + members.length * 2);
  assert.deepEqual(restored.objects, before.objects);
});
