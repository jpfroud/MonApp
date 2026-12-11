import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const update = (objectId, patch, id = randomUUID()) => ({ id, kind: 'update', objectId, patch });

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  const sockets = [];
  async function stop() {
    await Promise.all(sockets.splice(0).map(socket => socket.close()));
    await app.close();
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, reader, outsider] = await Promise.all([
    account(app.url, 'Nour atelier'), account(app.url, 'Ciel édition'), account(app.url, 'Sacha lecture'), account(app.url, 'Léo extérieur'),
  ]);
  const note = { id: randomUUID(), type: 'sticky', text: 'Consigne de recette', x: 10, y: 20, w: 200, h: 120, color: '#aabbcc' };
  const sibling = { ...note, id: randomUUID(), x: 300, text: 'Autre note' };
  const rectangle = { ...note, id: randomUUID(), type: 'rect', x: 600 };
  const text = { ...note, id: randomUUID(), type: 'text', x: 900, text: 'Instruction de recette' };
  const ellipse = { ...note, id: randomUUID(), type: 'ellipse', x: 1200, text: 'Repère de recette' };
  const imported = await request(app.url, '/api/boards/import', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Tableau atelier', objects: [note, sibling, rectangle, text, ellipse] },
  });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const call = (user, suffix = '', method = 'GET', body, headers = { 'X-MonApp-Account': user.id }) =>
    request(app.url, `/api/boards/${boardId}${suffix}`, { cookie: user.cookie, method, body, headers });
  assert.equal((await call(owner, '/share', 'POST', { email: editor.email, role: 'editor' })).status, 200);
  assert.equal((await call(owner, '/share', 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  async function connect(user, batch = false) {
    const live = connectBoard(app.url, boardId, user.cookie, batch ? [['account', user.id], ['stickyLockBatches', '1']] : []);
    sockets.push(live);
    await live.open;
    const snapshot = await live.next(frame => frame.type === 'snapshot');
    assert.equal(snapshot.facilitatorLockShapes, true);
    return { ...live, scope: snapshot.draftScope, snapshot };
  }
  const [ownerLive, editorLive] = await Promise.all([connect(owner), connect(editor)]);
  const lock = `/object-lock/${note.id}`;
  async function write(live, op) {
    live.send({ type: 'op', draftScope: live.scope, op });
    return live.next(frame => frame.op?.id === op.id || frame.opId === op.id);
  }
  async function objectState(id = note.id) {
    const result = await call(owner, `/object-lock/${id}`);
    assert.equal(result.status, 200, result.data?.code);
    return result.data;
  }
  const change = (state, mode, draftScope = ownerLive.scope) => ({
    operationId: randomUUID(), draftScope, expectedGeneration: state.generation, expectedToken: state.token, mode,
  });
  const editorRead = (suffix = lock, headers = {}) => call(editor, suffix, 'GET', undefined, {
    'X-MonApp-Account': editor.id, 'X-MonApp-Draft-Scope': editorLive.scope, ...headers,
  });
  return { get app() { return app; }, owner, editor, reader, outsider, note, sibling, rectangle, text, ellipse, ownerLive, editorLive, call, lock,
    connect, write, objectState, change, editorRead, async restart() { await stop(); app = await startServer(database.path); } };
}

test('ordinary sticky lock batches apply minimally with a durable receipt and preserve every facilitator lock', async t => {
  const f = await fixture(t);
  const reader = await f.connect(f.reader, true);
  assert.equal(reader.snapshot.stickyLockBatches, true);
  assert.equal(f.editorLive.snapshot.stickyLockBatches, undefined);
  const scene = async () => (await f.call(f.owner)).data;
  const apply = (input, actor = f.editor, headers) => f.call(actor, '/object-lock', 'POST', input, headers);
  const item = (note, locked, expectedLocked = !locked) => ({ objectId: note.id, locked, expectedLocked });
  const input = (observedRevision, items, actor = f.editorLive) =>
    ({ requestId: randomUUID(), draftScope: actor.scope, observedRevision, items });
  const original = await scene();
  const lock = input(original.revision, [item(f.note, true), item(f.sibling, true)]);
  assert.equal((await apply(lock, f.reader)).status, 403);
  assert.equal((await apply(lock, f.outsider)).status, 404);
  assert.equal((await apply(lock, f.editor, { 'X-MonApp-Account': f.owner.id })).data.code, 'facilitator_lock_account_changed');
  assert.equal((await apply({ ...lock, draftScope: randomUUID() })).data.code, 'write_scope_changed');
  assert.equal((await apply({ ...lock, observedRevision: original.revision + 1 })).data.code, 'sticky_lock_changed');
  assert.equal((await apply({ ...lock, items: [lock.items[0], lock.items[0]] })).status, 400);
  assert.equal((await apply({ ...lock, items: [lock.items[0], { ...lock.items[1], patch: { x: 200 } }] })).status, 400);
  assert.equal((await apply({ ...lock, items: Array.from({ length: 33 }, () => item({ id: randomUUID() }, true)) })).status, 400);
  assert.equal((await apply({ ...lock, items: [item(f.note, true), item(f.rectangle, true)] })).data.code, 'sticky_lock_changed');
  assert.deepEqual(await scene(), original);

  const placed = f.change(await f.objectState(), 'facilitator');
  assert.equal((await f.call(f.owner, f.lock, 'PUT', placed)).status, 200);
  const protectedScene = await scene();
  const protectedItems = [item(f.sibling, true), item(f.note, false)];
  assert.equal((await apply(input(protectedScene.revision, protectedItems))).data.code, 'object_locked');
  assert.equal((await apply(input(protectedScene.revision, protectedItems, f.ownerLive), f.owner)).data.code, 'object_locked');
  assert.deepEqual(await scene(), protectedScene);
  assert.equal((await f.call(f.owner, f.lock, 'PUT', f.change(await f.objectState(), 'open'))).status, 200);
  assert.equal((await apply(lock)).data.code, 'sticky_lock_changed');

  assert.equal((await f.write(f.ownerLive, update(f.note.id, { groupId: 'regroupement' }))).type, 'op');
  await f.write(f.ownerLive, update(f.rectangle.id, { groupId: 'regroupement' }));
  const incomplete = await scene();
  assert.equal((await apply(input(incomplete.revision, lock.items))).data.code, 'sticky_lock_incomplete_group');
  assert.deepEqual(await scene(), incomplete);
  await f.write(f.ownerLive, update(f.note.id, { groupId: null }));

  const ready = await scene();
  await f.write(f.ownerLive, update(f.note.id, { text: 'Autre texte' }));
  const published = reader.next(frame => frame.op?.objectId === f.sibling.id && frame.op?.patch?.locked === true);
  const current = input(ready.revision, lock.items);
  const [first, repeated] = await Promise.all([apply(current), apply(current)]);
  assert.deepEqual([first.status, repeated.status].sort(), [200, 201]);
  const receipt = first.data.receipt;
  assert.deepEqual(receipt, repeated.data.receipt);
  assert.equal(receipt.firstRevision, ready.revision + 2);
  assert.equal(receipt.lastRevision, receipt.firstRevision + 1);
  const last = await published;
  assert.deepEqual(last.op, update(f.sibling.id, { locked: true }, last.op.id));
  assert.equal((await apply({ ...current, items: [item(f.sibling, true), item(f.note, true)] })).data.code, 'operation_id_conflict');
  assert.equal((await f.objectState()).mode, 'ordinary');

  const partial = input(receipt.lastRevision, [item(f.note, false), item(f.sibling, true, true)]);
  const released = await apply(partial);
  assert.equal(released.status, 201);
  assert.equal(released.data.receipt.firstRevision, released.data.receipt.lastRevision);
  const liveScene = await scene();
  assert.deepEqual(liveScene.objects.filter(({ type }) => type === 'sticky').map(({ id, locked }) => [id, locked]),
    [[f.note.id, false], [f.sibling.id, true]]);
  assert.equal(liveScene.objects.find(({ id }) => id === f.note.id).text, 'Autre texte');
  await f.restart();
  const retried = await apply(current);
  assert.deepEqual(retried, { status: 200, data: { receipt }, cookie: undefined });
  assert.deepEqual(await scene(), liveScene);
  const closePartial = input(liveScene.revision, [item(f.note, true), item(f.sibling, true, true)]);
  const workshop = await f.call(f.owner, '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(workshop.status, 200);
  assert.equal((await apply(closePartial)).data.code, 'sticky_lock_workshop');
  assert.equal((await scene()).revision, liveScene.revision);
  assert.equal((await f.call(f.owner, '/private-workshop', 'POST', { action: 'close', roundId: workshop.data.round.id })).status, 200);

  const activeOwner = await f.connect(f.owner);
  const removed = await f.write(activeOwner, { id: randomUUID(), kind: 'delete', objectId: f.note.id });
  assert.equal(removed.type, 'op');
  const restored = await f.call(f.owner, `/history/${removed.revision}`, 'POST', { draftScope: activeOwner.scope, operationId: randomUUID() });
  assert.equal(restored.status, 200);
  const recoveredScene = await scene();
  assert.equal((await apply(closePartial)).data.code, 'sticky_lock_changed');
  assert.deepEqual(await scene(), recoveredScene);

  assert.equal((await f.call(f.owner, '/share', 'POST', { email: f.editor.email, role: 'viewer' })).status, 200);
  assert.equal((await apply(current)).status, 403);
});

test('only the owner can read the complete state or change the facilitator lock; the editor reads only the ordinary unlock', async t => {
  const f = await fixture(t);
  const initial = await f.objectState();
  assert.equal(initial.mode, 'open');
  assert.equal(initial.token, null);
  assert.ok(initial.generation < 0, 'an imported note has a negative generation');
  const place = f.change(initial, 'facilitator');
  assert.equal((await f.call(f.owner, f.lock, 'GET', undefined, {})).data.code, 'facilitator_lock_account_changed');
  assert.equal((await f.call(f.owner, f.lock, 'PUT', place, { 'X-MonApp-Account': f.editor.id })).data.code, 'facilitator_lock_account_changed');
  assert.equal((await f.call(f.owner, f.lock, 'PUT', place, { 'X-MonApp-Account': [f.owner.id, f.owner.id] })).data.code, 'facilitator_lock_account_changed');
  assert.deepEqual((await f.editorRead()).data, { ordinaryUnlockAllowed: false });
  assert.equal((await f.call(f.editor, f.lock)).data.code, 'write_scope_changed');
  assert.equal((await f.editorRead(f.lock, { 'X-MonApp-Draft-Scope': randomUUID() })).data.code, 'write_scope_changed');
  assert.equal((await f.editorRead(f.lock, { 'X-MonApp-Draft-Scope': [f.editorLive.scope, f.editorLive.scope] })).data.code, 'write_scope_changed');
  assert.equal((await f.editorRead(f.lock, { 'X-MonApp-Account': f.owner.id })).data.code, 'facilitator_lock_account_changed');
  assert.equal((await f.call(f.reader, f.lock, 'GET', undefined, {
    'X-MonApp-Account': f.reader.id, 'X-MonApp-Draft-Scope': f.editorLive.scope,
  })).status, 403);
  for (const actor of [f.editor, f.reader]) assert.equal((await f.call(actor, f.lock, 'PUT', place)).status, 403);
  assert.equal((await f.call(f.outsider, f.lock)).status, 404);
  assert.equal((await f.call(f.owner, f.lock, 'PUT', { ...place, draftScope: randomUUID() })).data.code, 'write_scope_changed');
  assert.equal((await f.call(f.owner, f.lock, 'PUT', { ...place, expectedGeneration: initial.generation - 1 })).data.code, 'facilitator_lock_changed');
  assert.equal((await f.call(f.owner, f.lock, 'PUT', { ...place, unexpected: true })).status, 400);
  assert.equal((await f.call(f.owner, `/object-lock/${f.rectangle.id}`)).data.code, 'facilitator_lock_target_unavailable');

  assert.equal((await f.write(f.editorLive, update(f.sibling.id, { groupId: 'regroupement' }))).type, 'op');
  assert.equal((await f.call(f.owner, `/object-lock/${f.sibling.id}`)).data.code, 'facilitator_lock_target_unavailable');
  assert.equal((await f.editorRead(`/object-lock/${f.sibling.id}`)).data.code, 'facilitator_lock_target_unavailable');
  const ordinary = await f.write(f.ownerLive, update(f.note.id, { locked: true }));
  assert.equal(ordinary.type, 'op');
  assert.deepEqual(await f.objectState(), { ...initial, mode: 'ordinary' });
  assert.deepEqual((await f.editorRead()).data, { ordinaryUnlockAllowed: true });
  assert.equal((await f.call(f.owner, f.lock, 'PUT', place)).data.code, 'facilitator_lock_changed');
  assert.equal((await f.call(f.owner)).data.revision, ordinary.revision);
  assert.equal((await f.write(f.editorLive, update(f.note.id, { locked: false }))).type, 'op');
  assert.deepEqual(await f.objectState(), initial);
});

test('the lock is transactional, rejects legacy mutations, and publishes only the native bit once', async t => {
  const f = await fixture(t);
  const initial = await f.objectState();
  const place = f.change(initial, 'facilitator');
  const broadcasts = [];
  f.editorLive.socket.on('message', raw => {
    const frame = JSON.parse(raw.toString());
    const entries = frame.type === 'ops' ? frame.operations : [frame];
    for (const { op, revision } of entries) if (op?.id === place.operationId) broadcasts.push({ op, revision });
  });
  const [applied, replay] = await Promise.all([
    f.call(f.owner, f.lock, 'PUT', place), f.call(f.owner, f.lock, 'PUT', place),
  ]);
  assert.equal(applied.status, 200);
  assert.deepEqual(replay, applied);
  const commit = await f.editorLive.next(frame => frame.op?.id === place.operationId);
  assert.deepEqual(commit.op, update(f.note.id, { locked: true }, place.operationId));
  assert.equal(commit.revision, applied.data.revision);
  const held = await f.objectState();
  assert.equal(held.mode, 'facilitator');
  assert.deepEqual((await f.editorRead()).data, { ordinaryUnlockAllowed: false });
  assert.equal(held.generation, initial.generation);
  assert.equal(typeof held.token, 'string');
  assert.equal((await f.call(f.owner, f.lock, 'PUT', { ...place, expectedGeneration: initial.generation - 1 })).data.code, 'operation_id_conflict');
  for (const [live, operation] of [
    [f.editorLive, update(f.note.id, { locked: false })], [f.ownerLive, update(f.note.id, { locked: false })],
    [f.editorLive, update(f.note.id, { x: 44 })], [f.editorLive, update(f.note.id, { groupId: 'regroupement' })],
    [f.editorLive, { id: randomUUID(), kind: 'delete', objectId: f.note.id }],
  ]) assert.equal((await f.write(live, operation)).code, 'object_locked');

  const batch = randomUUID();
  f.editorLive.send({ type: 'op-batch', id: batch, draftScope: f.editorLive.scope,
    operations: [update(f.sibling.id, { x: 440 }), update(f.note.id, { x: 55 })] });
  const denial = await f.editorLive.next(frame => frame.type === 'batch-error' && frame.id === batch);
  assert.equal(denial.code, 'object_locked');
  const snapshot = (await f.call(f.owner)).data;
  assert.equal(snapshot.revision, commit.revision);
  assert.deepEqual(snapshot.objects.find(object => object.id === f.note.id), { ...f.note, locked: true });
  assert.deepEqual(snapshot.objects.find(object => object.id === f.sibling.id), f.sibling);
  const history = (await f.call(f.owner, '/history')).data.history;
  assert.equal(history.filter(row => row.revision === commit.revision).length, 1);
  assert.equal(JSON.stringify(history).includes(held.token), false);

  const release = f.change(held, 'open');
  const result = await f.call(f.owner, f.lock, 'PUT', release);
  assert.deepEqual(result.data, { revision: commit.revision + 1 });
  const unlocked = await f.editorLive.next(frame => frame.op?.id === release.operationId);
  assert.deepEqual(unlocked.op, update(f.note.id, { locked: false }, release.operationId));
  assert.equal(unlocked.revision, commit.revision + 1);
  assert.deepEqual(broadcasts, [{ op: commit.op, revision: commit.revision }]);
  assert.deepEqual(await f.objectState(), initial);
  assert.equal((await f.write(f.editorLive, update(f.note.id, { x: 44 }))).type, 'op');
});

test('private workshop, ownership transfer and consecutive claims recheck current authority', async t => {
  const f = await fixture(t);
  const initial = await f.objectState();
  const place = f.change(initial, 'facilitator');
  const round = await f.call(f.owner, '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  assert.equal((await f.call(f.owner, f.lock)).data.code, 'facilitator_lock_private_workshop');
  assert.equal((await f.editorRead()).data.code, 'facilitator_lock_private_workshop');
  assert.equal((await f.call(f.owner, f.lock, 'PUT', place)).data.code, 'facilitator_lock_private_workshop');
  assert.equal((await f.call(f.owner, '/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  assert.equal((await f.call(f.owner, f.lock, 'PUT', place)).status, 200);
  const first = await f.objectState();

  assert.equal((await f.call(f.owner, '/ownership', 'POST', { userId: f.editor.id })).status, 200);
  assert.equal((await f.call(f.owner, f.lock, 'PUT', place)).status, 403);
  const successor = await f.connect(f.editor);
  assert.deepEqual((await f.call(f.editor, f.lock)).data, first);
  const release = f.change(first, 'open', successor.scope);
  assert.equal((await f.call(f.editor, f.lock, 'PUT', release)).status, 200);
  const replace = f.change(initial, 'facilitator', successor.scope);
  assert.equal((await f.call(f.editor, f.lock, 'PUT', replace)).status, 200);
  const second = (await f.call(f.editor, f.lock)).data;
  assert.notEqual(second.token, first.token);
  assert.equal((await f.call(f.editor, f.lock, 'PUT', { ...release, operationId: randomUUID() })).data.code, 'facilitator_lock_changed');
  assert.deepEqual((await f.call(f.editor, f.lock)).data, second);

  const response = await request(f.app.url, '/api/auth/logout', { cookie: f.editor.cookie, method: 'POST' });
  assert.equal(response.status, 200);
  assert.equal((await f.call(f.editor, f.lock, 'PUT', replace)).status, 401);
});


test('root text and ellipse locks use native updates and prevent archival until their owner releases them', async t => {
  const f = await fixture(t);
  const claims = [];
  for (const object of [f.text, f.ellipse]) {
    const path = `/object-lock/${object.id}`;
    const open = await f.objectState(object.id);
    assert.ok(open.generation < 0);
    const change = f.change(open, 'facilitator');
    assert.equal((await f.call(f.editor, path, 'PUT', change)).status, 403);
    const placed = await f.call(f.owner, path, 'PUT', change);
    assert.equal(placed.status, 200);
    const op = await f.editorLive.next(frame => frame.op?.id === change.operationId);
    assert.deepEqual(op.op, update(object.id, { locked: true }, change.operationId));
    assert.deepEqual((await f.editorRead(path)).data, { ordinaryUnlockAllowed: false });
    assert.equal((await f.write(f.editorLive, update(object.id, { locked: false }))).code, 'object_locked');
    claims.push({ path, held: await f.objectState(object.id) });
  }
  const lastRevision = (await f.call(f.owner)).data.revision;
  for (const [path, method] of [['', 'DELETE'], ['/archive', 'POST']]) {
    const denied = await f.call(f.owner, path, method);
    assert.equal(denied.status, 409);
    assert.equal(denied.data.code, 'facilitator_lock_archive_blocked');
  }
  assert.equal((await f.call(f.owner)).data.revision, lastRevision);
  for (const { path, held } of claims) {
    const release = await f.call(f.owner, path, 'PUT', f.change(held, 'open'));
    assert.equal(release.status, 200);
  }
  // Existing note locks retain their previous archival behavior.
  assert.equal((await f.call(f.owner, f.lock, 'PUT', f.change(await f.objectState(), 'facilitator'))).status, 200);
  assert.equal((await f.call(f.owner, '/archive', 'POST')).status, 200);
});
