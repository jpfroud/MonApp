import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { connectedShapeBatchType, connectedShapePair } from '../../server/connected-shape.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const frame = (id, fields = {}) => ({ id, type: 'frame', x: 40, y: 40, w: 640, h: 420, ...fields });
const sticky = (id, fields = {}) => ({ id, type: 'sticky', x: 150, y: 155, w: 150, h: 110, text: id, ...fields });
const create = object => ({ id: randomUUID(), kind: 'create', object });
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const remove = (objectId, expectedCreatedRevision) => ({ id: randomUUID(), kind: 'delete', objectId, expectedCreatedRevision });
const revisions = (first, length) => Array.from({ length }, (_, index) => first + index);

function subtree(prefix, offset = 0) {
  const parent = frame(`${prefix}-root`, { x: offset + 40 });
  const child = frame(`${prefix}-nested`, { frameParentId: parent.id, x: offset + 80, y: 80, w: 450, h: 310 });
  const first = sticky(`${prefix}-first`, { frameParentId: child.id, x: offset + 150 });
  const second = sticky(`${prefix}-second`, { frameParentId: child.id, x: offset + 330 });
  const connector = { id: `${prefix}-connector`, type: 'connector', x: offset + 200, y: 205, w: 130, h: 0,
    fromId: first.id, toId: second.id, frameParentId: child.id };
  return { first, objects: [parent, child, first, second, connector] };
}

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  const sockets = [];
  const closeSockets = () => Promise.all(sockets.splice(0).map(live => live.close()));
  let app;
  t.after(async () => {
    try { await closeSockets(); await app?.close(); }
    finally { await database.close(); }
  });
  const start = () => startServer(database.path, { secureCookies: false });
  app = await start();
  const [owner, editor, reader] = await Promise.all(['Iris', 'Alix', 'Camille'].map(name => account(app.url, name)));
  const call = (path, method = 'GET', body, user = owner, headers) => request(app.url, path, { cookie: user.cookie, method, body, headers });
  const imported = await call('/api/boards/import', 'POST', { name: 'Copies des groupes de recette', objects });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  const grant = (user, role) => call(`${path}/share`, 'POST', { email: user.email, role });
  assert.equal((await grant(editor, 'editor')).status, 200);
  assert.equal((await grant(reader, 'viewer')).status, 200);

  async function open(user) {
    const live = connectBoard(app.url, boardId, user.cookie);
    sockets.push(live);
    await live.open;
    const initial = await live.next(message => message.type === 'snapshot');
    return { live, scope: initial.draftScope };
  }

  async function snapshot() {
    const response = await call(path, 'GET', undefined, reader);
    assert.equal(response.status, 200);
    return response.data;
  }

  return { owner, editor, reader, path, call, grant, open, snapshot,
    async restart() { await closeSockets(); await app.close(); app = await start(); },
  };
}

function batch(type, scope, operations) {
  return { type, id: randomUUID(), draftScope: scope, operations };
}

function rejectBatch(client, command) {
  client.live.send(command);
  return client.live.next(message => message.type === 'batch-error' && message.id === command.id);
}

async function applyBatch(client, witness, command) {
  client.live.send(command);
  return Promise.all(command.operations.map(op => witness.live.next(event => event.type === 'op' && event.op.id === op.id)));
}

async function applySingle(client, op) {
  client.live.send({ type: 'op', op, draftScope: client.scope });
  return client.live.next(event => event.type === 'op' && event.op.id === op.id || event.type === 'error' && event.opId === op.id);
}

function observeOperations(witness) {
  const packets = [];
  witness.live.socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    if (message.type === 'op' || message.type === 'ops') packets.push(message);
  });
  return packets;
}

async function drain(witness) {
  const pong = once(witness.live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
  witness.live.socket.ping();
  await pong;
}

function assertOnePacket(packets, operations, firstRevision, userId) {
  const ids = new Set(operations.map(op => op.id));
  const matching = packets.filter(packet => packet.type === 'op' ? ids.has(packet.op.id) : packet.operations.some(({ op }) => ids.has(op.id)));
  const applied = operations.map(({ expectedCreatedRevision, ...op }) => op);
  assert.deepEqual(matching, [{ type: 'ops', operations: applied.map((op, index) => ({ op, revision: firstRevision + index, userId })) }]);
}

test('a connected shape requires a live source incarnation and commits one pair or nothing', { timeout: 16_000 }, async t => {
  const source = { id: 'shape-source', type: 'rect', shape: 'diamond', x: -40, y: -70, w: 120, h: 72, text: 'Source' };
  const unrelated = sticky('other');
  const f = await fixture(t, [source, unrelated]);
  const [owner, editor, reader] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.reader)]);
  const observed = (await f.snapshot()).revision;
  const command = (anchor = source, revision = observed, connectorId = randomUUID()) => {
    const operations = connectedShapePair(anchor, 'right', randomUUID(), connectorId).map(create);
    return { ...batch(connectedShapeBatchType, editor.scope, operations),
      connectedShape: { sourceId: source.id, sourceRevision: revision, direction: 'right' } };
  };
  const request = command();
  assert.equal((await rejectBatch(reader, request)).code, 'write_scope_changed');
  assert.equal((await applySingle(owner, update(unrelated.id, { x: 180 }))).type, 'op');
  const wire = observeOperations(reader);
  const before = await f.snapshot();
  const accepted = await applyBatch(editor, reader, request);
  assert.deepEqual(accepted.map(event => event.revision), [before.revision + 1, before.revision + 2]);
  assertOnePacket(wire, request.operations, before.revision + 1, f.editor.id);
  const [target, link] = request.operations.map(op => op.object);
  assert.deepEqual({ x: target.x, y: target.y, type: target.type, shape: target.shape }, { x: 160, y: -70, type: 'rect', shape: 'diamond' });
  assert.equal(target.text, undefined);
  assert.equal(link.fromId, source.id);
  assert.equal(link.toId, target.id);

  editor.live.send(request);
  const replay = await Promise.all(request.operations.map(op => editor.live.next(event => event.type === 'ack' && event.opId === op.id)));
  assert.deepEqual(replay.map(event => event.revision), accepted.map(event => event.revision));
  assert.equal((await f.snapshot()).revision, before.revision + 2);

  const collision = command(source, observed, unrelated.id);
  assert.equal((await rejectBatch(editor, collision)).code, 'object_exists');
  let state = await f.snapshot();
  assert.equal(state.revision, before.revision + 2);
  assert.ok(!state.objects.some(object => object.id === collision.operations[0].object.id));

  const moved = { ...source, x: -80 };
  assert.equal((await applySingle(owner, update(source.id, { x: moved.x }))).type, 'op');
  const staleGeometry = command();
  assert.equal((await rejectBatch(editor, staleGeometry)).code, 'object_replaced');
  state = await f.snapshot();
  assert.equal(state.revision, before.revision + 3);
  assert.ok(!state.objects.some(object => object.id === staleGeometry.operations[0].object.id));

  const disappeared = command(moved, state.revision);
  assert.equal((await applySingle(owner, remove(source.id))).type, 'op');
  assert.equal((await rejectBatch(editor, disappeared)).code, 'object_not_found');
  const replaced = command(moved, state.revision);
  assert.equal((await applySingle(owner, create(moved))).type, 'op');
  assert.equal((await rejectBatch(editor, replaced)).code, 'object_replaced');
  state = await f.snapshot();
  assert.equal(state.revision, before.revision + 5);
  assert.ok(!state.objects.some(object => [disappeared, replaced].some(request => request.operations.some(op => op.object.id === object.id))));
});

test('a connector dropped on the background creates a blank styled target and replays one receipt', async t => {
  const source = sticky('round-source', { shape: 'ellipse', w: 132, h: 132, strokeWidth: 3, color: '#b2efe1',
    textColor: '#223355', fontWeight: 'bold', fontSize: 24, tags: ['À relire'], linkUrl: 'https://example.org/' });
  const unrelated = sticky('other');
  const f = await fixture(t, [source, unrelated]);
  const [owner, editor, reader] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.reader)]);
  const sourceRevision = (await f.snapshot()).revision;
  const drop = { x: -220, y: 120, target: 'same' };
  const pair = connectedShapePair(source, drop, randomUUID(), randomUUID());
  const request = { ...batch(connectedShapeBatchType, editor.scope, pair.map(create)),
    connectedShape: { sourceId: source.id, sourceRevision, drop } };
  assert.equal((await rejectBatch(reader, request)).code, 'write_scope_changed');
  assert.equal((await applySingle(owner, update(unrelated.id, { x: 920 }))).type, 'op');
  const wire = observeOperations(reader);
  const accepted = await applyBatch(editor, reader, request);
  assertOnePacket(wire, request.operations, sourceRevision + 2, f.editor.id);
  const after = await f.snapshot();
  const [note, line] = after.objects.slice(-2);
  assert.deepEqual(note, { id: pair[0].id, type: 'sticky', text: '', x: -286, y: 54, w: 132, h: 132,
    shape: 'ellipse', strokeWidth: 3, color: '#b2efe1', textColor: '#223355', fontWeight: 'bold', fontSize: 24 });
  assert.equal(line.fromId, source.id);
  assert.equal(line.toId, note.id);
  assert.equal(line.lineAnchors, 'outline');
  assert.equal(line.lineEndArrow, 'arrow');
  editor.live.send(request);
  const replay = await Promise.all(request.operations.map(op => editor.live.next(event => event.type === 'ack' && event.opId === op.id)));
  assert.deepEqual(replay.map(event => event.revision), accepted.map(event => event.revision));
  assert.equal((await f.snapshot()).revision, after.revision);
});

test('a stale, altered or restricted connector drop cannot leave an orphan note', async t => {
  const source = { id: 'rect-source', type: 'rect', shape: 'diamond', x: -40, y: -70, w: 120, h: 72, text: 'Départ' };
  const f = await fixture(t, [source]);
  const [owner, editor] = await Promise.all([f.open(f.owner), f.open(f.editor)]);
  const before = await f.snapshot();
  function command(sourceRevision = before.revision) {
    const drop = { x: 400, y: -50, target: 'sticky' };
    const pair = connectedShapePair(source, drop, randomUUID(), randomUUID());
    return { ...batch(connectedShapeBatchType, editor.scope, pair.map(create)),
      connectedShape: { sourceId: source.id, sourceRevision, drop } };
  }
  const invalid = command();
  invalid.connectedShape.direction = 'right';
  assert.equal((await rejectBatch(editor, invalid)).code, 'invalid_request');
  const altered = command();
  altered.operations[0].object.text = 'Insertion inattendue';
  assert.equal((await rejectBatch(editor, altered)).code, 'object_replaced');
  assert.equal((await applySingle(owner, update(source.id, { text: 'Revu' }))).type, 'op');
  const stale = command();
  assert.equal((await rejectBatch(editor, stale)).code, 'object_replaced');
  assert.equal((await applySingle(owner, update(source.id, { text: source.text }))).type, 'op');
  assert.equal((await rejectBatch(editor, command())).code, 'object_replaced');
  const headers = { 'X-Canevif-Account': f.owner.id };
  const tools = (version, shapes) => f.call(f.path + '/workshop/tools?shapeTools=1', 'PATCH',
    { draftScope: owner.scope, expectedVersion: version, active: true, images: true, drawing: true, shapes }, f.owner, headers);
  const restricted = command(before.revision + 2);
  assert.equal((await tools(0, false)).status, 200);
  assert.equal((await rejectBatch(editor, restricted)).code, 'workshop_tool_restricted');
  assert.equal((await tools(1, true)).status, 200);
  assert.equal((await rejectBatch(editor, restricted)).code, 'workshop_tool_restricted');
  const workshop = f.path + '/private-workshop';
  const started = await f.call(workshop, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false }, f.owner, headers);
  assert.equal(started.status, 200);
  assert.equal((await rejectBatch(editor, command(before.revision + 2))).code, 'connected_shape_private_workshop');
  const after = await f.snapshot();
  assert.equal(after.revision, before.revision + 2);
  assert.deepEqual(after.objects, before.objects);
});

test('a connector drop checks the current canvas bounds inside the transaction and retains rejections', async t => {
  const source = sticky('root', { x: -180 });
  const f = await fixture(t, [source]);
  const [owner, editor] = await Promise.all([f.open(f.owner), f.open(f.editor)]);
  const before = await f.snapshot();
  const drop = { x: 390, y: 0, target: 'sticky' };
  const request = { ...batch(connectedShapeBatchType, editor.scope, connectedShapePair(source, drop, randomUUID(), randomUUID()).map(create)),
    connectedShape: { sourceId: source.id, sourceRevision: before.revision, drop } };
  const resize = (expectedVersion, bounds) => f.call(f.path + '/appearance/canvas-bounds', 'PATCH',
    { draftScope: owner.scope, expectedVersion, bounds }, f.owner, { 'X-Canevif-Account': f.owner.id });
  assert.equal((await resize(0, { width: 900, height: 600 })).status, 200);
  editor.live.send(request);
  const verdict = await editor.live.next(frame => frame.id === request.id || frame.op?.id === request.operations[0].id);
  assert.equal(verdict.type, 'batch-error');
  assert.equal(verdict.code, 'connector_drop_out_of_bounds');
  assert.equal((await resize(1, null)).status, 200);
  assert.deepEqual(await rejectBatch(editor, request), verdict);
  const after = await f.snapshot();
  assert.equal(after.revision, before.revision);
  assert.deepEqual(after.objects, before.objects);
});

test('a connected shape can replay a receipt while a private workshop blocks new pairs', { timeout: 16_000 }, async t => {
  const source = { id: 'public-shape', type: 'rect', x: -40, y: -70, w: 120, h: 72 };
  const f = await fixture(t, [source]);
  const [editor, reader] = await Promise.all([f.open(f.editor), f.open(f.reader)]);
  const observed = (await f.snapshot()).revision;
  function command(direction) {
    return { ...batch(connectedShapeBatchType, editor.scope, connectedShapePair(source, direction, randomUUID(), randomUUID()).map(create)),
      connectedShape: { sourceId: source.id, sourceRevision: observed, direction } };
  }
  const accepted = command('right');
  const delayed = command('left');
  const commits = await applyBatch(editor, reader, accepted);
  const before = await f.snapshot();

  const workshop = f.path + '/private-workshop';
  const headers = { 'X-Canevif-Account': f.owner.id };
  const started = await f.call(workshop, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false }, f.owner, headers);
  assert.equal(started.status, 200);
  assert.ok(started.data.round.id);
  assert.equal((await rejectBatch(editor, delayed)).code, 'connected_shape_private_workshop');

  editor.live.send(accepted);
  const acks = await Promise.all(accepted.operations.map(op => editor.live.next(event => event.type === 'ack' && event.opId === op.id)));
  assert.deepEqual(acks.map(event => event.revision), commits.map(event => event.revision));
  const during = await f.snapshot();
  assert.equal(during.revision, before.revision);
  assert.deepEqual(during.objects, before.objects);

  const closed = await f.call(workshop, 'POST', { action: 'close', roundId: started.data.round.id }, f.owner, headers);
  assert.equal(closed.status, 200);
  assert.equal(closed.data.round, null);
  assert.equal((await rejectBatch(editor, delayed)).code, 'connected_shape_private_workshop');
  const fresh = command('left');
  const restored = await applyBatch(editor, reader, fresh);
  const after = await f.snapshot();
  assert.deepEqual(restored.map(event => event.revision), [after.revision - 1, after.revision]);
  assert.ok(fresh.operations.every(op => after.objects.some(object => object.id === op.object.id)));
  assert.ok(delayed.operations.every(op => after.objects.every(object => object.id !== op.object.id)));
});

test('a scoped create lot keeps legacy update-only validation and replays acknowledged creation revisions after restart', { timeout: 16_000 }, async t => {
  const source = subtree('original').objects;
  const copies = subtree('copy', 730).objects;
  const f = await fixture(t, source);
  const [owner, editor, reader] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.reader)]);
  assert.ok(editor.scope && editor.scope !== owner.scope);
  assert.equal(reader.scope, undefined);
  const before = await f.snapshot();
  const wire = observeOperations(reader);
  const command = batch('op-batch-create', editor.scope, copies.map(create));

  assert.equal((await rejectBatch(editor, { ...command, type: 'op-batch' })).code, 'invalid_request');
  assert.equal((await rejectBatch(editor, { ...command, id: randomUUID(), draftScope: owner.scope })).code, 'write_scope_changed');
  assert.equal((await rejectBatch(editor, { ...command, id: randomUUID(), draftScope: undefined })).code, 'invalid_request');
  assert.equal((await rejectBatch(reader, command)).code, 'write_scope_changed');
  const broken = batch('op-batch-create', editor.scope, [create(frame('discard-root')), create(sticky('invalid-child', { frameParentId: 'missing-frame' }))]);
  assert.equal((await rejectBatch(editor, broken)).code, 'frame_parent_unavailable');
  assert.deepEqual(await f.snapshot(), before);
  await drain(reader);
  assert.deepEqual(wire, []);

  const delivered = await applyBatch(editor, reader, command);
  const expected = revisions(before.revision + 1, copies.length);
  assert.deepEqual(delivered.map(event => event.revision), expected);
  assertOnePacket(wire, command.operations, expected[0], f.editor.id);
  const created = await f.snapshot();
  assert.equal(created.revision, expected.at(-1));
  assert.deepEqual(created.objects, [...source, ...copies]);

  await f.restart();
  const [reconnected, witness] = await Promise.all([f.open(f.editor), f.open(f.reader)]);
  const replayWire = observeOperations(witness);
  assert.equal(reconnected.scope, editor.scope);
  reconnected.live.send(command);
  const acknowledgements = await Promise.all(command.operations.map(op => reconnected.live.next(event => event.type === 'ack' && event.opId === op.id)));
  assert.deepEqual(acknowledgements.map(event => event.revision), expected);
  await drain(witness);
  assert.deepEqual(replayWire, []);
  assert.deepEqual(await f.snapshot(), created);
});

test('reverse subtree deletion rolls back on locked or recreated children and preserves definitive refusal and success receipts', { timeout: 16_000 }, async t => {
  const source = subtree('original').objects;
  const copies = subtree('copy', 730);
  const f = await fixture(t, source);
  const [editor, owner] = await Promise.all([f.open(f.editor), f.open(f.owner)]);
  const created = await applyBatch(editor, owner, batch('op-batch-create', editor.scope, copies.objects.map(create)));
  const generations = new Map(created.map(({ op, revision }) => [op.object.id, revision]));
  const deletionOrder = [...copies.objects].reverse();
  const deletion = (scope, order = deletionOrder) => batch('op-batch-delete', scope, order.map(object => remove(object.id, generations.get(object.id))));

  const beforeLock = await f.snapshot();
  assert.equal((await rejectBatch(editor, batch('op-batch-delete', editor.scope, [remove(copies.first.id)]))).code, 'invalid_request');
  assert.equal((await rejectBatch(editor, deletion(editor.scope, copies.objects))).code, 'frame_has_children');
  assert.deepEqual(await f.snapshot(), beforeLock);

  assert.equal((await applySingle(owner, update(copies.first.id, { locked: true }))).type, 'op');
  const locked = await f.snapshot();
  const rejected = deletion(editor.scope);
  const rejectionWire = observeOperations(owner);
  assert.equal((await rejectBatch(editor, rejected)).code, 'object_locked');
  assert.deepEqual(await f.snapshot(), locked);
  await drain(owner);
  assert.deepEqual(rejectionWire, []);
  assert.equal((await applySingle(owner, update(copies.first.id, { locked: false }))).type, 'op');
  const unlocked = await f.snapshot();

  await f.restart();
  const [reconnected, witness] = await Promise.all([f.open(f.editor), f.open(f.reader)]);
  assert.equal(reconnected.scope, editor.scope);
  assert.equal((await rejectBatch(reconnected, rejected)).code, 'object_locked');
  assert.equal((await applySingle(reconnected, rejected.operations[0])).code, 'object_locked');
  assert.deepEqual(await f.snapshot(), unlocked);

  assert.equal((await applySingle(reconnected, remove(copies.first.id, generations.get(copies.first.id)))).type, 'op');
  const replacement = await applySingle(reconnected, create({ ...copies.first, text: 'Remplacement indépendant' }));
  assert.equal(replacement.type, 'op');
  assert.notEqual(replacement.revision, generations.get(copies.first.id));
  const beforeDelete = await f.snapshot();
  const stale = deletion(reconnected.scope);
  assert.equal((await rejectBatch(reconnected, stale)).code, 'object_replaced');
  assert.deepEqual(await f.snapshot(), beforeDelete);

  generations.set(copies.first.id, replacement.revision);
  const fresh = deletion(reconnected.scope);
  const wire = observeOperations(witness);
  const deleted = await applyBatch(reconnected, witness, fresh);
  const expected = revisions(beforeDelete.revision + 1, copies.objects.length);
  assert.deepEqual(deleted.map(event => event.revision), expected);
  assertOnePacket(wire, fresh.operations, expected[0], f.editor.id);
  const final = await f.snapshot();
  assert.equal(final.revision, expected.at(-1));
  assert.deepEqual(final.objects, source);

  reconnected.live.send(fresh);
  const acknowledgements = await Promise.all(fresh.operations.map(op => reconnected.live.next(event => event.type === 'ack' && event.opId === op.id)));
  assert.deepEqual(acknowledgements.map(event => event.revision), expected);
  await drain(witness);
  assertOnePacket(wire, fresh.operations, expected[0], f.editor.id);
  assert.deepEqual(await f.snapshot(), final);
});

test('lifecycle lots respect object and byte ceilings plus edit-scope rotation and revocation', { timeout: 16_000 }, async t => {
  const existing = sticky('old-object');
  const f = await fixture(t, [existing]);
  const editor = await f.open(f.editor);
  const before = await f.snapshot();
  const oversizedCount = Array.from({ length: 201 }, (_, index) => create(sticky(`count-${index}`)));
  assert.equal((await rejectBatch(editor, batch('op-batch-create', editor.scope, oversizedCount))).code, 'invalid_request');
  const detailed = 'x'.repeat(8_000);
  const oversizedBytes = Array.from({ length: 70 }, (_, index) => create(sticky(`bytes-${index}`, { text: detailed })));
  const tooLarge = batch('op-batch-create', editor.scope, oversizedBytes);
  assert.ok(Buffer.byteLength(JSON.stringify(tooLarge)) > 512 * 1024);
  assert.equal((await rejectBatch(editor, tooLarge)).code, 'invalid_request');

  const command = batch('op-batch-create', editor.scope, [create(sticky('fresh-scope'))]);
  assert.equal((await f.grant(f.editor, 'viewer')).status, 200);
  await editor.live.next(message => message.type === 'snapshot' && message.board.role === 'viewer');
  assert.equal((await rejectBatch(editor, command)).code, 'write_scope_changed');
  const deniedDelete = batch('op-batch-delete', editor.scope, [remove(existing.id, 0)]);
  assert.equal((await rejectBatch(editor, deniedDelete)).code, 'write_scope_changed');
  assert.equal((await rejectBatch(editor, { ...deniedDelete, id: randomUUID(), draftScope: undefined })).code, 'invalid_request');
  const denied = await f.snapshot();
  assert.equal(denied.revision, before.revision);
  assert.deepEqual(denied.objects, before.objects);
  assert.equal(denied.members.find(member => member.userId === f.editor.id)?.role, 'viewer');

  assert.equal((await f.grant(f.editor, 'editor')).status, 200);
  const renewed = await editor.live.next(message => message.type === 'snapshot' && message.board.role === 'editor' && message.draftScope !== editor.scope);
  assert.ok(renewed.draftScope);
  assert.equal((await rejectBatch(editor, { ...command, id: randomUUID() })).code, 'write_scope_changed');
  const accepted = await applyBatch(editor, editor, { ...command, draftScope: renewed.draftScope });
  assert.equal(accepted[0].revision, before.revision + 1);
  const committed = await f.snapshot();

  const closed = once(editor.live.socket, 'close', { signal: AbortSignal.timeout(4_000) });
  assert.equal((await f.call(`${f.path}/share?email=${encodeURIComponent(f.editor.email)}`, 'DELETE')).status, 200);
  assert.equal((await closed)[0], 1008);
  assert.equal((await f.call(f.path, 'GET', undefined, f.editor)).status, 404);
  const after = await f.snapshot();
  assert.equal(after.revision, committed.revision);
  assert.deepEqual(after.objects, committed.objects);
});
