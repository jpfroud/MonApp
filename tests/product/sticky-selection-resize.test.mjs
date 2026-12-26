import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { atomicUpdateOperations, operationInput } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const note = (id, fields = {}) => ({ id, type: 'sticky', text: id, x: 30, y: 40, w: 150, h: 90, ...fields });
const frame = { id: 'zone', type: 'frame', text: 'Zone', x: 0, y: 0, w: 400, h: 300 };
const first = note('premiere', { frameParentId: frame.id });
const second = note('seconde', { x: 450, y: 200, w: 60, h: 80 });
const textFormats = [{ objectId: first.id, format: { version: 1, label: { basis: first.text,
  runs: [{ start: 0, end: 3, family: 'serif', underline: true }] } } }];
const shape = { ...note('rectangle'), type: 'rect' };
const rotated = note('tournee', { rotation: 20 });
const grouped = note('groupee', { groupId: 'regroupement' });
const invalid = { status: 400, code: 'invalid_request' };

const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const resize = (object, patch, observedRevision) => ({ ...update(object.id, patch),
  expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null,
    stickyResize: { w: object.w, h: object.h, observedRevision } } });
const batch = operations => ({ type: 'op-batch', id: randomUUID(), operations });
const byId = (snapshot, id) => snapshot.objects.find(object => object.id === id);
const appearanceBatch = (scene, changes) => batch(changes.map(([objectId, patch]) => {
  const object = byId(scene, objectId);
  return { ...update(objectId, patch), expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null,
    stickyAppearance: { w: object.w, h: object.h, shape: object.shape ?? 'rounded-rectangle', strokeWidth: object.strokeWidth ?? 1,
      observedRevision: scene.revision } } };
}));

test('sticky resize accepts only a distinct homogeneous batch with one observed revision', () => {
  const firstOp = resize(first, { x: 20, w: 160 }, 0);
  const secondOp = resize(second, { x: 440, w: 70 }, 0);
  assert.deepEqual(atomicUpdateOperations([firstOp, secondOp]), [firstOp, secondOp]);
  assert.throws(() => operationInput(firstOp), invalid);
  assert.throws(() => atomicUpdateOperations([firstOp]), invalid);
  assert.throws(() => atomicUpdateOperations([firstOp, resize(first, { h: 95 }, 0)]), invalid);
  assert.throws(() => atomicUpdateOperations([firstOp, resize(second, { h: 95 }, 1)]), invalid);
  assert.throws(() => atomicUpdateOperations([firstOp, update(second.id, { w: 70 })]), invalid);
  assert.throws(() => atomicUpdateOperations([update(second.id, { w: 70 }), firstOp]), invalid);
  assert.throws(() => atomicUpdateOperations([firstOp, resize(second, { w: 70, frameParentId: frame.id }, 0)]), invalid);
  assert.throws(() => atomicUpdateOperations([firstOp, resize(second, { w: 70, layer: 1 }, 0)]), invalid);
  assert.throws(() => atomicUpdateOperations([firstOp, resize(second, { w: 70 }, -1)]), invalid);
  assert.throws(() => atomicUpdateOperations([firstOp, { ...secondOp,
    expectedFrameLayout: { ...secondOp.expectedFrameLayout, stickyResize: { w: 60, h: 80, observedRevision: 0, unknown: true } } }]), invalid);
  const maximum = Array.from({ length: 200 }, (_, index) => resize(note('post-it-' + index), { w: 160 }, 0));
  assert.equal(atomicUpdateOperations(maximum).length, 200);
  assert.throws(() => atomicUpdateOperations([...maximum, resize(note('post-it-200'), { w: 160 }, 0)]), invalid);
  const legacy = { ...update(first.id, { x: 25 }), expectedFrameLayout: { x: first.x, y: first.y, parentId: frame.id } };
  assert.deepEqual(operationInput(legacy), legacy);
  assert.deepEqual(atomicUpdateOperations([legacy]), [legacy]);
});

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => {
    try { await app?.close(); } finally { await database.close(); }
  });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Iris', 'Alix'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user.cookie, method, body, headers });
  const result = await call(owner, '/api/boards/import', 'POST', {
    format: 'canevif-board', version: 2, name: 'Taille de la sélection',
    scene: { objects: [frame, first, second, shape, rotated, grouped], textFormats },
  }, { 'X-Canevif-Account': owner.id });
  assert.equal(result.status, 201);
  const { id } = result.data.board;
  const path = '/api/boards/' + id;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, path + '/share', 'POST', { email: member.email, role })).status, 200);
  }
  async function snapshot() {
    const response = await call(viewer, path);
    assert.equal(response.status, 200);
    return response.data;
  }
  async function open(user) {
    const socket = connectBoard(app.url, id, user.cookie);
    await socket.open;
    const initial = await socket.next(message => message.type === 'snapshot');
    assert.equal(initial.stickyResizeBatches, true);
    return { socket, draftScope: initial.draftScope, initial };
  }
  async function archive() {
    const response = await call(owner, path + '/native-archive', 'GET', undefined,
      { 'X-Canevif-Account': owner.id, 'X-Canevif-Native-Archive-Version': '2' });
    assert.equal(response.status, 200);
    assert.equal(response.data.archiveVersion, 2);
    return response.data;
  }
  async function restart(factory = startServer) {
    await app.close();
    app = await factory(database.path);
  }
  return { owner, editor, viewer, open, snapshot, archive, restart, database, call, path };
}

const sendBatch = (client, value) => client.socket.send({ ...value, draftScope: client.draftScope });
const batchError = (client, value) => client.socket.next(message => message.type === 'batch-error' && message.id === value.id);
async function delivered(client, value) {
  const message = await client.socket.next(message => message.type === 'op' && message.op.id === value.operations[0].id
    || message.type === 'batch-error' && message.id === value.id);
  assert.equal(message.type, 'op', message.message);
  return message;
}

async function memberOperation(client, op) {
  client.socket.send({ type: 'op', draftScope: client.draftScope, op });
  await client.socket.next(message => (message.type === 'op' || message.type === 'ops') && (message.op?.id === op.id
    || message.operations?.some(({ op: operation }) => operation.id === op.id)));
}

test('a sticky appearance batch changes one family, preserves formats and replays its complete receipt', async t => {
  const f = await fixture(t);
  const member = await f.open(f.editor);
  const reader = await f.open(f.viewer);
  assert.equal(member.initial.stickyAppearanceBatches, true);
  const before = await f.snapshot();
  const forward = appearanceBatch(before, [[first.id, { strokeWidth: 2 }], [second.id, { strokeWidth: 2 }]]);
  assert.deepEqual(atomicUpdateOperations(forward.operations), forward.operations);
  assert.throws(() => atomicUpdateOperations([forward.operations[0]]), invalid);
  const wrongFamily = appearanceBatch(before, [[first.id, { strokeWidth: 2 }], [second.id, { shape: 'ellipse' }]]);
  assert.throws(() => atomicUpdateOperations(wrongFamily.operations), invalid);
  assert.throws(() => atomicUpdateOperations(appearanceBatch(before, [[first.id, { strokeWidth: 2, shape: 'ellipse' }], [second.id, { strokeWidth: 2, shape: 'ellipse' }]]).operations), invalid);
  assert.throws(() => atomicUpdateOperations([forward.operations[0], { ...forward.operations[1], id: forward.operations[0].id }]), invalid);
  const readerAttempt = batch(forward.operations.map(op => ({ ...op, id: randomUUID() })));
  sendBatch(reader, readerAttempt);
  assert.equal((await batchError(reader, readerAttempt)).code, 'forbidden');
  assert.deepEqual(await f.snapshot(), before);
  sendBatch(member, forward);
  await delivered(member, forward);
  await delivered(reader, forward);
  const bordered = await f.snapshot();
  assert.equal(bordered.revision, before.revision + 2);
  assert.deepEqual(bordered.objects, before.objects.map(object => [first.id, second.id].includes(object.id) ? { ...object, strokeWidth: 2 } : object));
  assert.deepEqual((await f.archive()).textFormats, textFormats);

  await f.restart();
  const reopened = await f.open(f.editor);
  sendBatch(reopened, forward);
  const revisions = await Promise.all(forward.operations.map(op => reopened.socket.next(message => message.type === 'ack' && message.opId === op.id)));
  assert.deepEqual(revisions.map(message => message.revision), [before.revision + 1, before.revision + 2]);
  assert.deepEqual(await f.snapshot(), bordered);
  const circles = appearanceBatch(bordered, [[first.id, { shape: 'ellipse', w: 90, h: 90 }], [second.id, { shape: 'ellipse', w: 60, h: 60 }]]);
  sendBatch(reopened, circles);
  await delivered(reopened, circles);
  const rounded = await f.snapshot();
  assert.deepEqual(byId(rounded, first.id), { ...byId(bordered, first.id), ...circles.operations[0].patch });
  assert.deepEqual(byId(rounded, second.id), { ...byId(bordered, second.id), ...circles.operations[1].patch });
  const restore = appearanceBatch(rounded, [[first.id, { shape: 'rounded-rectangle', w: first.w, h: first.h }],
    [second.id, { shape: 'rounded-rectangle', w: second.w, h: second.h }]]);
  sendBatch(reopened, restore);
  await delivered(reopened, restore);
  const restored = await f.snapshot();
  for (const id of [first.id, second.id]) assert.deepEqual(byId(restored, id), { ...byId(bordered, id), shape: 'rounded-rectangle' });
  assert.deepEqual((await f.archive()).textFormats, textFormats);
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const stored = JSON.parse(db.prepare('SELECT payload FROM board_operations WHERE operation_id = ?').get(circles.operations[0].id).payload);
    assert.match(stored.stickyAppearanceBatchHash, /^[a-f0-9]{64}$/u);
    assert.match(stored.expectedFrameLayoutHash, /^[a-f0-9]{64}$/u);
    assert.equal(stored.expectedFrameLayout, undefined);
  } finally { db.close(); }
});

test('sticky appearance conflicts, replaced targets and locks leave the complete selection intact', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const member = await f.open(f.editor);
  const initial = await f.snapshot();
  const stale = appearanceBatch(initial, [[first.id, { strokeWidth: 2 }], [second.id, { strokeWidth: 2 }]]);
  await memberOperation(owner, appearanceBatch(initial, [[second.id, { strokeWidth: 3 }]]).operations[0]);
  const concurrent = await f.snapshot();
  sendBatch(member, stale);
  assert.equal((await batchError(member, stale)).code, 'frame_layout_changed');
  assert.deepEqual(await f.snapshot(), concurrent);
  const staleIncarnation = appearanceBatch(concurrent, [[first.id, { strokeWidth: 0 }], [second.id, { strokeWidth: 0 }]]);
  await memberOperation(owner, { id: randomUUID(), kind: 'delete', objectId: second.id });
  await memberOperation(owner, { id: randomUUID(), kind: 'create', object: byId(concurrent, second.id) });
  const replaced = await f.snapshot();
  sendBatch(member, staleIncarnation);
  assert.equal((await batchError(member, staleIncarnation)).code, 'object_replaced');
  assert.deepEqual(await f.snapshot(), replaced);
  await memberOperation(owner, update(second.id, { locked: true }));
  const locked = await f.snapshot();
  const lockedBatch = appearanceBatch(locked, [[first.id, { strokeWidth: 0 }], [second.id, { strokeWidth: 0 }]]);
  sendBatch(member, lockedBatch);
  assert.equal((await batchError(member, lockedBatch)).code, 'object_locked');
  assert.deepEqual(await f.snapshot(), locked);
  const mixed = appearanceBatch(locked, [[first.id, { strokeWidth: 0 }], [shape.id, { strokeWidth: 0 }]]);
  sendBatch(member, mixed);
  assert.equal((await batchError(member, mixed)).code, 'frame_layout_changed');
  assert.deepEqual(await f.snapshot(), locked);
});

const previousAppearance = process.env.CANEVIF_STICKY_APPEARANCE_PREVIOUS_SERVER;
test('an exact historical server reads the batch results and keeps the individual appearance command', {
  skip: previousAppearance ? false : 'Set CANEVIF_STICKY_APPEARANCE_PREVIOUS_SERVER to the historical server/index.mjs',
}, async t => {
  const f = await fixture(t);
  const member = await f.open(f.editor);
  const before = await f.snapshot();
  const initial = appearanceBatch(before, [[first.id, { strokeWidth: 2 }], [second.id, { strokeWidth: 2 }]]);
  sendBatch(member, initial);
  await delivered(member, initial);
  const confirmed = await f.snapshot();
  const { createCanevifServer } = await import(pathToFileURL(previousAppearance).href);
  await f.restart(async dbPath => {
    const app = createCanevifServer({ dbPath, staticDir: null, secureCookies: false, authRateLimit: false });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: 'http://127.0.0.1:' + app.server.address().port, close: app.close };
  });
  const old = await f.open(f.editor);
  assert.equal(old.initial.stickyAppearanceBatches, undefined);
  assert.deepEqual(await f.snapshot(), confirmed);
  const refused = appearanceBatch(confirmed, [[first.id, { strokeWidth: 0 }], [second.id, { strokeWidth: 0 }]]);
  sendBatch(old, refused);
  assert.equal((await batchError(old, refused)).code, 'invalid_request');
  await memberOperation(old, appearanceBatch(confirmed, [[second.id, { strokeWidth: 3 }]]).operations[0]);
  const edited = await f.snapshot();
  assert.equal(byId(edited, second.id).strokeWidth, 3);
  await f.restart();
  const current = await f.open(f.editor);
  sendBatch(current, initial);
  await Promise.all(initial.operations.map(op => current.socket.next(message => message.type === 'ack' && message.opId === op.id)));
  assert.deepEqual(await f.snapshot(), edited);
});

test('sticky appearance guards the observed note and preserves the exact receipt and rich text', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const [member, reader] = await Promise.all([f.open(f.editor), f.open(f.viewer)]);
  assert.equal(member.initial.stickyAppearance, true);
  const appearance = ({ revision, objects }, objectId, patch) => {
    const object = objects.find(candidate => candidate.id === objectId);
    return { ...update(objectId, patch), expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null,
      stickyAppearance: { w: object.w, h: object.h, shape: object.shape ?? 'rounded-rectangle', strokeWidth: object.strokeWidth ?? 1,
        observedRevision: revision },
    } };
  };
  const send = (client, op) => client.socket.send({ type: 'op', draftScope: client.draftScope, op });
  const reject = (client, op) => client.socket.next(message => message.type === 'error' && message.opId === op.id);
  const before = await f.snapshot();
  const forward = appearance(before, first.id, { w: 142, h: 142, shape: 'ellipse', strokeWidth: 2 });
  const stale = appearance(before, first.id, { strokeWidth: 0 });
  assert.throws(() => operationInput(appearance(before, first.id, { text: 'Autre texte' })), invalid);
  assert.throws(() => atomicUpdateOperations([forward]), invalid);
  send(reader, forward);
  assert.equal((await reject(reader, forward)).code, 'forbidden');
  send(member, appearance(before, shape.id, { strokeWidth: 2 }));
  const wrongType = await member.socket.next(message => message.type === 'error');
  assert.equal(wrongType.code, 'invalid_request');
  assert.deepEqual(await f.snapshot(), before);

  await memberOperation(member, forward);
  const event = await reader.socket.next(message => message.type === 'op' && message.op.id === forward.id);
  assert.deepEqual(event.op, { id: forward.id, kind: 'update', objectId: first.id, patch: forward.patch });
  const changed = await f.snapshot();
  assert.equal(changed.revision, before.revision + 1);
  assert.deepEqual(byId(changed, first.id), { ...byId(before, first.id), ...forward.patch });
  assert.deepEqual((await f.archive()).textFormats, textFormats);
  send(member, stale);
  assert.equal((await reject(member, stale)).code, 'frame_layout_changed');
  assert.deepEqual(await f.snapshot(), changed);

  await f.restart();
  const reconnected = await f.open(f.editor);
  send(reconnected, forward);
  const replay = await reconnected.socket.next(message => message.type === 'ack' && message.opId === forward.id);
  assert.equal(replay.revision, changed.revision);
  const different = { ...forward, expectedFrameLayout: { ...forward.expectedFrameLayout,
    stickyAppearance: { ...forward.expectedFrameLayout.stickyAppearance, strokeWidth: 3 } } };
  send(reconnected, different);
  assert.equal((await reject(reconnected, different)).code, 'operation_id_conflict');
  assert.deepEqual(await f.snapshot(), changed);

  const originalAppearance = { w: first.w, h: first.h, shape: 'rounded-rectangle', strokeWidth: 1 };
  const oldUndo = appearance(changed, first.id, originalAppearance);
  const other = await f.open(f.owner);
  await memberOperation(other, appearance(changed, first.id, { strokeWidth: 0 }));
  const concurrent = await f.snapshot();
  send(reconnected, oldUndo);
  assert.equal((await reject(reconnected, oldUndo)).code, 'frame_layout_changed');
  assert.deepEqual(await f.snapshot(), concurrent);
  await memberOperation(other, appearance(concurrent, first.id, { strokeWidth: 2 }));
  const undo = appearance(await f.snapshot(), first.id, originalAppearance);
  await memberOperation(reconnected, undo);
  assert.deepEqual(byId(await f.snapshot(), first.id), { ...byId(before, first.id), ...undo.patch });
  assert.deepEqual((await f.archive()).textFormats, textFormats);
});

test('a sticky sketch travels with the note and can be reverted without changing its text or format', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const [member, reader] = await Promise.all([f.open(f.editor), f.open(f.viewer)]);
  assert.equal(member.initial.stickySketches, true);
  const sharp = [[[200, 300], [720, 340]], [[640, 800]]];
  const note = (snapshot) => byId(snapshot, first.id);
  const expected = (scene, strokes, previous = note(scene).stickySketch ?? null) => ({
    ...update(first.id, { stickySketch: strokes }), expectedFrameLayout: {
      x: note(scene).x, y: note(scene).y, parentId: note(scene).frameParentId ?? null,
      stickySketch: { observedRevision: scene.revision, strokes: previous },
    },
  });
  const send = (client, op) => client.socket.send({ type: 'op', draftScope: client.draftScope, op });
  const refused = (client, op) => client.socket.next(message => message.type === 'error' && message.opId === op.id);
  const powerpoint = () => f.call(f.owner, f.path + '/presentation-sequence/editable-export', 'GET', undefined,
    { 'X-Canevif-Account': f.owner.id, 'X-Canevif-Pptx-Text-Formats': '1' });
  const before = await f.snapshot();
  assert.equal((await powerpoint()).status, 200);
  const draw = expected(before, sharp);
  assert.throws(() => operationInput(update(first.id, { stickySketch: sharp })), invalid);
  assert.throws(() => operationInput(expected(before, [[[-1, 25]]])), invalid);
  assert.throws(() => operationInput(expected(before, [Array.from({ length: 97 }, () => [0, 0])])), invalid);
  assert.throws(() => operationInput({ ...draw, patch: { ...draw.patch, text: 'Texte interdit' } }), invalid);
  send(reader, draw);
  assert.equal((await refused(reader, draw)).code, 'forbidden');
  assert.deepEqual(await f.snapshot(), before);

  await memberOperation(member, draw);
  const delivered = await reader.socket.next(message => message.type === 'op' && message.op.id === draw.id);
  assert.deepEqual(delivered.op.patch, { stickySketch: sharp });
  assert.equal(Object.hasOwn(delivered.op, 'expectedFrameLayout'), false);
  const drawn = await f.snapshot();
  assert.deepEqual(note(drawn), { ...note(before), stickySketch: sharp });
  assert.deepEqual((await f.archive()).textFormats, textFormats);
  assert.deepEqual(note(await f.archive()).stickySketch, sharp);
  assert.equal((await powerpoint()).data.code, 'editable_presentation_object');
  const { archiveVersion, ...scene } = await f.archive();
  const restored = await f.call(f.owner, '/api/boards/import', 'POST', { format: 'canevif-board', version: archiveVersion,
    name: 'Copie du croquis', scene }, { 'X-Canevif-Account': f.owner.id });
  assert.equal(restored.status, 201);
  const duplicated = await f.call(f.owner, f.path + '/duplicate', 'POST', {});
  assert.equal(duplicated.status, 201);
  for (const boardId of [restored.data.board.id, duplicated.data.board.id]) {
    const copy = await f.call(f.owner, `/api/boards/${boardId}/native-archive`, 'GET', undefined,
      { 'X-Canevif-Account': f.owner.id, 'X-Canevif-Native-Archive-Version': '2' });
    assert.equal(copy.status, 200);
    assert.deepEqual(note(copy.data), note(drawn));
    assert.deepEqual(copy.data.textFormats, textFormats);
  }
  const competing = expected(drawn, [[[800, 900]]], null);
  send(member, competing);
  assert.equal((await refused(member, competing)).code, 'sticky_sketch_changed');

  await memberOperation(member, update(first.id, { x: 64, w: 230, h: 130 }));
  const positioned = await f.snapshot();
  assert.deepEqual(note(positioned), { ...note(drawn), x: 64, w: 230, h: 130 });
  await f.restart();
  const reopened = await f.open(f.editor);
  send(reopened, draw);
  assert.equal((await reopened.socket.next(message => message.type === 'ack' && message.opId === draw.id)).revision, drawn.revision);
  assert.deepEqual(await f.snapshot(), positioned);

  await memberOperation(reopened, expected(positioned, null));
  const erased = await f.snapshot();
  assert.equal(Object.hasOwn(note(erased), 'stickySketch'), false);
  assert.equal(note(erased).text, note(before).text);
  assert.deepEqual((await f.archive()).textFormats, textFormats);
  await memberOperation(reopened, expected(erased, sharp));
  assert.deepEqual(note(await f.snapshot()), note(positioned));

  const liveScene = await f.snapshot();
  const replacement = byId(liveScene, second.id);
  const obsolete = { ...update(second.id, { stickySketch: sharp }), expectedFrameLayout: {
    x: replacement.x, y: replacement.y, parentId: null,
    stickySketch: { observedRevision: liveScene.revision, strokes: null },
  } };
  await memberOperation(reopened, { id: randomUUID(), kind: 'delete', objectId: second.id });
  await memberOperation(reopened, { id: randomUUID(), kind: 'create', object: replacement });
  const replaced = await f.snapshot();
  send(reopened, obsolete);
  assert.equal((await refused(reopened, obsolete)).code, 'object_replaced');
  assert.deepEqual(await f.snapshot(), replaced);
});

test('a live sticky resize publishes one batch and replays its exact receipt after restart', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const member = await f.open(f.editor);
  const reader = await f.open(f.viewer);
  const initial = await f.snapshot();
  assert.deepEqual((await f.archive()).textFormats, textFormats);
  const baseline = initial.revision;
  const initialFirst = byId(initial, first.id);
  const initialSecond = byId(initial, second.id);
  const forward = batch([resize(initialFirst, { x: first.x - 12, w: first.w + 12 }, baseline),
    resize(initialSecond, { x: second.x - 12, w: second.w + 12 }, baseline)]);
  const frames = [];
  reader.socket.socket.on('message', raw => frames.push(JSON.parse(raw.toString())));

  const denied = batch(forward.operations);
  sendBatch(reader, denied);
  assert.equal((await batchError(reader, denied)).code, 'forbidden');
  assert.deepEqual(await f.snapshot(), initial);
  sendBatch(member, forward);
  await delivered(member, forward);
  await delivered(reader, forward);
  const broadcasts = frames.filter(message => message.type === 'ops');
  assert.equal(broadcasts.length, 1);
  assert.deepEqual(broadcasts[0].operations.map(({ op, revision }) => [op.id, revision]),
    forward.operations.map((op, index) => [op.id, baseline + index + 1]));
  assert.ok(broadcasts[0].operations.every(({ op }) => !Object.hasOwn(op, 'expectedFrameLayout')));
  const resized = await f.snapshot();
  assert.deepEqual((await f.archive()).textFormats, textFormats);
  assert.deepEqual(byId(resized, frame.id), frame);
  assert.deepEqual(byId(resized, first.id), { ...initialFirst, x: first.x - 12, w: first.w + 12 });

  await f.restart();
  const reopened = await f.open(f.editor);
  sendBatch(reopened, forward);
  const acks = await Promise.all(forward.operations.map(op => reopened.socket.next(message => message.type === 'ack' && message.opId === op.id)));
  assert.deepEqual(acks.map(({ revision }) => revision), [baseline + 1, baseline + 2]);
  assert.deepEqual(await f.snapshot(), resized);
  const changedGuard = { ...forward, operations: forward.operations.map((op, index) => index ? op : {
    ...op, expectedFrameLayout: { ...op.expectedFrameLayout, stickyResize: { ...op.expectedFrameLayout.stickyResize, w: first.w - 1 } },
  }) };
  sendBatch(reopened, changedGuard);
  assert.equal((await batchError(reopened, changedGuard)).code, 'operation_id_conflict');
  assert.deepEqual(await f.snapshot(), resized);

  const undo = batch([resize(byId(resized, first.id), { x: first.x, w: first.w }, baseline),
    resize(byId(resized, second.id), { x: second.x, w: second.w }, baseline)]);
  sendBatch(reopened, undo);
  await delivered(reopened, undo);
  const undone = await f.snapshot();
  assert.deepEqual(undone.objects, initial.objects);
  assert.deepEqual((await f.archive()).textFormats, textFormats);
  const redo = batch(forward.operations.map(op => ({ ...op, id: randomUUID() })));
  sendBatch(reopened, redo);
  await delivered(reopened, redo);
  assert.deepEqual((await f.snapshot()).objects, resized.objects);

  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const stored = JSON.parse(db.prepare('SELECT payload FROM board_operations WHERE operation_id = ?').get(forward.operations[0].id).payload);
    assert.match(stored.expectedFrameLayoutHash, /^[a-f0-9]{64}$/u);
    assert.equal(Object.hasOwn(stored, 'expectedFrameLayout'), false);
  } finally { db.close(); }
});

test('a guard failure on the second target rolls back the entire live batch', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const [a, b] = await Promise.all([f.open(f.owner), f.open(f.editor)]);
  async function refused(value, code) {
    const before = await f.snapshot();
    sendBatch(a, value);
    const rejection = await batchError(a, value);
    assert.equal(rejection.code, code, rejection.message);
    assert.deepEqual(await f.snapshot(), before);
  }
  function resizeBoth(state, otherId = second.id, observedRevision = state.revision) {
    return batch([resize(byId(state, first.id), { w: 190 }, observedRevision), resize(byId(state, otherId), { w: 100 }, observedRevision)]);
  }
  const initial = await f.snapshot();
  const single = resize(first, { w: 180 }, initial.revision);
  a.socket.send({ type: 'op', draftScope: a.draftScope, op: single });
  assert.equal((await a.socket.next(message => message.type === 'error' && message.opId === single.id)).code, 'invalid_request');
  assert.deepEqual(await f.snapshot(), initial);

  const stale = resizeBoth(initial);
  await memberOperation(b, update(second.id, { h: second.h + 10 }));
  await refused(stale, 'frame_layout_changed');
  await memberOperation(b, update(second.id, { h: second.h }));

  const forLock = resizeBoth(await f.snapshot());
  await memberOperation(b, update(second.id, { locked: true }));
  await refused(forLock, 'object_locked');
  await memberOperation(b, update(second.id, { locked: false }));
  const forReplaced = resizeBoth(await f.snapshot());
  await memberOperation(b, { id: randomUUID(), kind: 'delete', objectId: second.id });
  await refused(forReplaced, 'object_not_found');
  await memberOperation(b, { id: randomUUID(), kind: 'create', object: second });
  await refused(batch(forReplaced.operations.map(op => ({ ...op, id: randomUUID() }))), 'object_replaced');

  const current = await f.snapshot();
  await refused(resizeBoth(current, second.id, current.revision + 1), 'object_replaced');
  for (const object of [shape, rotated, grouped]) await refused(resizeBoth(current, object.id), 'frame_layout_changed');
  const unrelated = resizeBoth(current);
  await memberOperation(b, update(second.id, { text: 'Texte concurrent conservé' }));
  sendBatch(a, unrelated);
  await delivered(a, unrelated);
  assert.equal(byId(await f.snapshot(), second.id).text, 'Texte concurrent conservé');
});
