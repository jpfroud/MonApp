import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { on, once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const frame = text => ({ id: randomUUID(), type: 'frame', text, x: 100, y: 20, w: 360, h: 220 });
const box = text => ({ id: randomUUID(), type: 'rect', text, x: 25, y: 40, w: 80, h: 40 });
const checkbox = (text, parent, x = 120) => ({
  ...box(text), x, y: 42, frameParentId: parent.id, shape: 'rounded-rectangle', prototypeControl: 'checkbox',
});
const operation = input => ({ id: randomUUID(), ...input });
const link = (source, previous, target) => operation({
  kind: 'update', objectId: source.id, expectedPrototypeTargetId: previous, patch: { prototypeTargetId: target },
});
const routing = (source, expectedPrototypeTargetId, expectedPrototypeBranch, prototypeTargetId, prototypeBranch, expectedPrototypeRevision = 0) => operation({
  kind: 'update', objectId: source.id, expectedPrototypeTargetId, expectedPrototypeBranch, expectedPrototypeRevision,
  patch: { prototypeTargetId, prototypeBranch },
});

async function fixture(t, memberNames = []) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, ...members] = await Promise.all(['Nora', ...memberNames].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers) =>
    request(app.url, path, { cookie: user.cookie, method, body, headers });
  const importBoard = objects => call(owner, '/api/boards/import', 'POST', { name: 'Prototype de recette', objects });
  async function importObjects(objects) {
    const response = await importBoard(objects);
    assert.equal(response.status, 201);
    return response.data.board;
  }
  async function snapshot(board, user = owner) {
    const response = await call(user, boardPath(board.id));
    assert.equal(response.status, 200);
    return response.data;
  }
  async function open(board, user = owner) {
    const live = connectBoard(app.url, board.id, user.cookie);
    await live.open;
    const state = await live.next(event => event.type === 'snapshot');
    return { live, draftScope: state.draftScope, prototypeBranchAnd: state.prototypeBranchAnd };
  }
  const share = (board, user, role) => call(owner, `${boardPath(board.id)}/share`, 'POST', { email: user.email, role });
  const restore = (board, revision, draftScope) => call(owner, `${boardPath(board.id)}/history/${revision}`, 'POST', {
    operationId: randomUUID(), draftScope,
  });
  return { database, owner, members, call, importBoard, importObjects, snapshot, open, share, restore };
}

function submit({ live, draftScope }, op) {
  live.send({ type: 'op', op, draftScope });
  return live.next(event => event.opId === op.id || (event.type === 'op' && event.op.id === op.id));
}

async function commit(client, op) {
  const event = await submit(client, op);
  assert.equal(event.type, 'op', event.message);
  return event;
}

async function nextLivePacket(client, predicate) {
  for await (const [raw] of on(client.live.socket, 'message', { signal: AbortSignal.timeout(4_000) })) {
    const packet = JSON.parse(raw.toString());
    if (predicate(packet)) return packet;
  }
}

test('prototype links require an editor, a current comparison and a live frame on the same board', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['Salomé', 'Victor']);
  const [editor, reader] = f.members;
  const source = box('Ouvrir');
  const ordinary = box('Annotation');
  const first = frame('Écran A');
  const next = frame('Écran B');
  const foreign = frame('Écran privé');
  const board = await f.importObjects([source, ordinary, first, next]);
  await f.importObjects([foreign]);
  assert.equal((await f.share(board, editor, 'editor')).status, 200);
  assert.equal((await f.share(board, reader, 'viewer')).status, 200);
  const [host, contributor, observer] = await Promise.all([f.open(board), f.open(board, editor), f.open(board, reader)]);

  assert.equal((await submit(observer, link(source, null, first.id))).code, 'forbidden');
  for (const invalid of [foreign, ordinary]) {
    assert.equal((await submit(host, link(source, null, invalid.id))).code, 'prototype_target_unavailable');
  }
  assert.equal((await submit(host, link(first, null, next.id))).code, 'invalid_request');
  assert.equal((await submit(host, link(first, null, null))).code, 'invalid_request');
  for (const prototypeTargetId of [next.id, null]) {
    assert.equal((await submit(host, operation({ kind: 'create', object: { ...frame('Zone incompatible'), prototypeTargetId } }))).code,
      'invalid_request');
  }
  assert.equal((await submit(host, operation({ kind: 'update', objectId: source.id, patch: { prototypeTargetId: first.id } }))).code,
    'invalid_request');
  assert.equal((await submit(host, operation({ kind: 'update', objectId: source.id, expectedPrototypeTargetId: null, patch: { x: 7 } }))).code,
    'invalid_request');
  assert.equal((await f.snapshot(board)).revision, 0);

  const firstCommit = await commit(host, link(source, null, first.id));
  assert.equal(firstCommit.revision, 1);
  assert.equal((await submit(contributor, link(source, null, next.id))).code, 'prototype_target_changed');
  const redirect = link(source, first.id, next.id);
  const broadcast = await commit(contributor, redirect);
  const applied = { id: redirect.id, kind: 'update', objectId: source.id, patch: { prototypeTargetId: next.id } };
  assert.deepEqual(broadcast.op, applied);
  assert.deepEqual((await observer.live.next(event => event.type === 'op' && event.op.id === redirect.id)).op, applied);
  assert.equal(broadcast.revision, 2);

  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const row = db.prepare('SELECT payload FROM board_operations WHERE board_id = ? AND operation_id = ?').get(board.id, redirect.id);
    assert.deepEqual(JSON.parse(row.payload), { ...applied,
      expectedPrototypeTargetIdHash: createHash('sha256').update(JSON.stringify(first.id)).digest('hex') });
  } finally { db.close(); }
  contributor.live.send({ type: 'op', draftScope: contributor.draftScope, op: redirect });
  const replayed = await contributor.live.next(event => event.type === 'ack' && event.opId === redirect.id);
  assert.equal(replayed.revision, broadcast.revision);
  contributor.live.send({ type: 'op', draftScope: contributor.draftScope, op: { ...redirect, expectedPrototypeTargetId: null } });
  assert.equal((await contributor.live.next(event => event.type === 'error' && event.opId === redirect.id)).code, 'operation_id_conflict');
  assert.equal((await submit(host, link(source, first.id, null))).code, 'prototype_target_changed');
  assert.equal((await submit(host, operation({ kind: 'update', objectId: source.id, patch: { prototypeTargetId: null } }))).code,
    'invalid_request');
  const detached = await commit(host, link(source, next.id, null));
  assert.equal(detached.revision, 3);
  assert.equal((await f.snapshot(board, reader)).objects.find(object => object.id === source.id).prototypeTargetId, null);
});

test('conditional routing compares both modes, rejects stale writes and scopes all three references', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['Éditeur', 'Lectrice']);
  const [editor, reader] = f.members;
  const first = frame('Départ');
  const last = frame('Suite');
  const control = checkbox('Choix', last);
  const source = { ...box('Continuer'), prototypeTargetId: first.id };
  const altered = { ...box('Autre objet') };
  const foreignFrame = frame('Autre tableau');
  const foreignCase = checkbox('Case étrangère', foreignFrame);
  const board = await f.importObjects([source, altered, control, first, last]);
  await f.importObjects([foreignFrame, foreignCase]);
  await f.share(board, editor, 'editor');
  await f.share(board, reader, 'viewer');
  const [host, contributor, observer] = await Promise.all([f.open(board), f.open(board, editor), f.open(board, reader)]);
  const branch = { checkboxId: control.id, checkedTargetId: last.id, uncheckedTargetId: first.id };
  const switchToBranch = routing(source, first.id, null, null, branch);
  assert.equal((await submit(observer, switchToBranch)).code, 'forbidden');

  for (const invalid of [
    { ...branch, checkedTargetId: first.id }, { ...branch, checked: true }, { ...branch, checkboxId: [] },
  ]) {
    assert.equal((await submit(host, routing(source, first.id, null, null, invalid))).code, 'invalid_request');
  }
  assert.equal((await submit(host, routing(source, first.id, null, first.id, branch))).code, 'invalid_request');
  const unguarded = { ...switchToBranch, id: randomUUID() };
  delete unguarded.expectedPrototypeBranch;
  assert.equal((await submit(host, unguarded)).code, 'invalid_request');
  const withoutRevision = { ...switchToBranch, id: randomUUID() };
  delete withoutRevision.expectedPrototypeRevision;
  assert.equal((await submit(host, withoutRevision)).code, 'invalid_request');
  for (const badRevision of [null, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await submit(host, { ...switchToBranch, id: randomUUID(), expectedPrototypeRevision: badRevision })).code, 'invalid_request');
  }
  assert.equal((await submit(host, { ...link(source, first.id, last.id), expectedPrototypeRevision: 0 })).code, 'invalid_request');
  const half = { ...switchToBranch, id: randomUUID(), patch: { prototypeBranch: branch } };
  assert.equal((await submit(host, half)).code, 'invalid_request');
  for (const invalid of [{ ...branch, checkboxId: altered.id }, { ...branch, checkboxId: foreignCase.id },
    { ...branch, checkedTargetId: foreignFrame.id }, { ...branch, uncheckedTargetId: control.id }]) {
    assert.equal((await submit(host, routing(source, first.id, null, null, invalid))).code, 'prototype_branch_unavailable');
  }
  for (const object of [control, first]) {
    assert.equal((await submit(host, routing(object, null, null, null, branch))).code, 'invalid_request');
  }
  assert.equal((await f.snapshot(board)).revision, 0);

  const accepted = await commit(host, { ...switchToBranch, id: randomUUID() });
  const applied = { id: accepted.op.id, kind: 'update', objectId: source.id, patch: { prototypeTargetId: null, prototypeBranch: branch } };
  assert.deepEqual(accepted.op, applied);
  assert.deepEqual((await observer.live.next(event => event.type === 'op' && event.op.id === applied.id)).op, applied);
  assert.equal((await submit(contributor, link(source, null, first.id))).code, 'prototype_branch_changed');
  const reversed = { checkboxId: control.id, checkedTargetId: first.id, uncheckedTargetId: last.id };
  const next = routing(source, null, branch, null, reversed);
  const switched = await commit(contributor, next);
  assert.equal((await submit(host, routing(source, null, branch, last.id, null))).code, 'prototype_branch_changed');
  const reordered = { uncheckedTargetId: branch.uncheckedTargetId, checkboxId: branch.checkboxId, checkedTargetId: branch.checkedTargetId };
  contributor.live.send({ type: 'op', draftScope: contributor.draftScope, op: { ...next, expectedPrototypeBranch: reordered } });
  const replay = await contributor.live.next(event => event.type === 'ack' && event.opId === next.id);
  assert.equal(replay.revision, switched.revision);
  contributor.live.send({ type: 'op', draftScope: contributor.draftScope, op: { ...next, expectedPrototypeBranch: reversed } });
  assert.equal((await contributor.live.next(event => event.type === 'error' && event.opId === next.id)).code, 'operation_id_conflict');
  const revisionConflict = nextLivePacket(contributor, event => event.type === 'error' && event.opId === next.id);
  contributor.live.send({ type: 'op', draftScope: contributor.draftScope, op: { ...next, expectedPrototypeRevision: switched.revision } });
  assert.equal((await revisionConflict).code, 'operation_id_conflict');

  await commit(host, operation({ kind: 'update', objectId: source.id, patch: { text: 'Continuer ici', locked: true } }));
  assert.equal((await submit(host, routing(source, null, reversed, last.id, null))).code, 'object_locked');
  await commit(host, operation({ kind: 'update', objectId: source.id, patch: { locked: false } }));
  await commit(host, routing(source, null, reversed, last.id, null));
  const final = (await f.snapshot(board, reader)).objects.find(object => object.id === source.id);
  assert.equal(final.prototypeTargetId, last.id);
  assert.equal(final.text, 'Continuer ici');
  assert.equal(Object.hasOwn(final, 'prototypeBranch'), false);
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const row = db.prepare('SELECT payload FROM board_operations WHERE board_id = ? AND operation_id = ?').get(board.id, next.id);
    assert.deepEqual(JSON.parse(row.payload), { id: next.id, kind: next.kind, objectId: source.id, patch: next.patch,
      expectedPrototypeTargetIdHash: createHash('sha256').update('null').digest('hex'),
      expectedPrototypeBranchHash: createHash('sha256').update(JSON.stringify(branch)).digest('hex'),
      expectedPrototypeRevisionHash: createHash('sha256').update('0').digest('hex') });
  } finally { db.close(); }
});

test('compound routing requires explicit versioned intent even with an exact historical comparison', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['Éditeur', 'Lectrice']);
  const [editor, reader] = f.members;
  const first = frame('Entrée');
  const last = frame('Sortie');
  const control = checkbox('Premier choix', first);
  const second = checkbox('Second choix', last);
  const alternate = checkbox('Autre choix', last);
  const foreign = checkbox('Case étrangère', last);
  const source = box('Continuer');
  const legacy = { checkboxId: control.id, checkedTargetId: last.id, uncheckedTargetId: first.id };
  const compound = { ...legacy, andCheckboxId: second.id };
  const board = await f.importObjects([first, last, control, second, alternate, { ...source, prototypeBranch: legacy }]);
  await f.importObjects([last, foreign]);
  assert.equal((await f.share(board, editor, 'editor')).status, 200);
  assert.equal((await f.share(board, reader, 'viewer')).status, 200);
  const [host, contributor, observer] = await Promise.all([f.open(board), f.open(board, editor), f.open(board, reader)]);
  const add = routing(source, null, legacy, null, compound);
  assert.equal((await submit(host, add)).code, 'prototype_branch_version_required');
  assert.equal(contributor.prototypeBranchAnd, true);
  const versioned = (op, version = 2) => ({ ...op, prototypeBranchVersion: version });
  assert.equal((await submit(observer, versioned({ ...add, id: randomUUID() }))).code, 'forbidden');
  assert.equal((await submit(host, versioned({ ...add, id: randomUUID() }, '2'))).code, 'invalid_request');
  for (const andCheckboxId of [control.id, null]) {
    assert.equal((await submit(host, versioned(routing(source, null, legacy, null, { ...compound, andCheckboxId })))).code, 'invalid_request');
  }
  for (const andCheckboxId of [foreign.id, first.id]) {
    assert.equal((await submit(host, versioned(routing(source, null, legacy, null, { ...compound, andCheckboxId })))).code, 'prototype_branch_unavailable');
  }
  assert.equal((await f.snapshot(board)).revision, 0);

  const command = versioned({ ...add, id: randomUUID() });
  const committed = await commit(contributor, command);
  const publicOp = { id: command.id, kind: 'update', objectId: source.id, patch: command.patch };
  assert.deepEqual(committed.op, publicOp);
  assert.deepEqual((await observer.live.next(event => event.type === 'op' && event.op.id === command.id)).op, publicOp);
  assert.deepEqual((await f.snapshot(board)).objects.find(object => object.id === source.id).prototypeBranch, compound);

  const old = routing(source, null, compound, null, legacy, committed.revision);
  assert.equal((await submit(host, old)).code, 'prototype_branch_version_required');
  assert.equal((await submit(host, routing(source, null, compound, first.id, null, committed.revision))).code, 'prototype_branch_version_required');
  assert.equal((await submit(host, link(source, null, first.id))).code, 'prototype_branch_version_required');
  assert.equal((await submit(host, versioned(link(source, null, first.id)))).code, 'invalid_request');
  assert.equal((await f.snapshot(board)).revision, committed.revision);
  await commit(host, operation({ kind: 'update', objectId: source.id, patch: { text: 'Continuer ici', locked: true } }));
  assert.equal((await submit(host, versioned({ ...old, id: randomUUID() }))).code, 'object_locked');
  await commit(host, operation({ kind: 'update', objectId: source.id, patch: { locked: false } }));
  const updatedBranch = { ...compound, andCheckboxId: alternate.id };
  const updated = await commit(host, versioned(routing(source, null, compound, null, updatedBranch, committed.revision)));
  assert.equal((await submit(host, versioned({ ...old, id: randomUUID() }))).code, 'prototype_branch_changed');

  contributor.live.socket.close();
  const reconnected = await f.open(board, editor);
  const replay = await submit(reconnected, { ...command, expectedPrototypeBranch: {
    uncheckedTargetId: first.id, checkboxId: control.id, checkedTargetId: last.id,
  } });
  assert.equal(replay.type, 'ack');
  assert.equal(replay.revision, committed.revision);
  const { prototypeBranchVersion, ...unmarkedReplay } = command;
  const conflict = nextLivePacket(reconnected, event => event.type === 'error' && event.opId === command.id);
  reconnected.live.send({ type: 'op', op: unmarkedReplay, draftScope: reconnected.draftScope });
  assert.equal((await conflict).code, 'operation_id_conflict');
  const refusedReplay = nextLivePacket(host, event => event.type === 'error' && event.opId === old.id);
  host.live.send({ type: 'op', op: versioned(old), draftScope: host.draftScope });
  assert.equal((await refusedReplay).code, 'prototype_branch_version_required');
  const removed = await commit(host, versioned(routing(source, null, updatedBranch, first.id, null, updated.revision)));
  const final = await f.snapshot(board);
  assert.equal(final.revision, removed.revision);
  assert.deepEqual(final.objects.find(object => object.id === source.id), { ...source, text: 'Continuer ici', locked: false, prototypeTargetId: first.id });
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const row = db.prepare('SELECT payload FROM board_operations WHERE board_id = ? AND operation_id = ?').get(board.id, command.id);
    const stored = JSON.parse(row.payload);
    assert.equal(stored.prototypeBranchVersionHash, createHash('sha256').update('2').digest('hex'));
    assert.equal(Object.hasOwn(stored, 'prototypeBranchVersion'), false);
  } finally { db.close(); }
});

test('a replaced hotspot refuses a previously observed route even when both modes are identical', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['Éditeur détaché']);
  const [editor] = f.members;
  const first = frame('Entrée');
  const last = frame('Sortie');
  const control = checkbox('Choix', first);
  const source = { ...box('Bouton natif'), prototypeTargetId: first.id };
  const branch = { checkboxId: control.id, checkedTargetId: last.id, uncheckedTargetId: first.id };
  const board = await f.importObjects([first, last, control, source]);
  assert.equal((await f.share(board, editor, 'editor')).status, 200);
  const [owner, contributor] = await Promise.all([f.open(board), f.open(board, editor)]);
  const accepted = routing(source, first.id, null, null, branch, 0);
  const previous = await commit(contributor, accepted);
  const delayed = routing(source, null, branch, first.id, null, previous.revision);
  const removed = await commit(owner, operation({ kind: 'delete', objectId: source.id }));
  const missing = await submit(contributor, routing(source, null, branch, first.id, null, removed.revision));
  assert.equal(missing.code, 'object_replaced');
  assert.equal((await f.restore(board, removed.revision, owner.draftScope)).status, 200);
  const restored = await f.snapshot(board);
  assert.equal(restored.revision, removed.revision + 1);
  assert.deepEqual(restored.objects.find(object => object.id === source.id).prototypeBranch, branch);
  assert.equal((await submit(contributor, delayed)).code, 'object_replaced');
  assert.equal((await submit(contributor, routing(source, null, branch, first.id, null, restored.revision + 1))).code, 'object_replaced');

  contributor.live.send({ type: 'op', op: accepted, draftScope: contributor.draftScope });
  const receipt = await contributor.live.next(event => event.type === 'ack' && event.opId === accepted.id);
  assert.equal(receipt.revision, previous.revision);
  assert.equal((await f.snapshot(board)).revision, restored.revision);
  const fresh = await commit(contributor, routing(source, null, branch, first.id, null, restored.revision));
  assert.equal(fresh.revision, restored.revision + 1);
});

test('a private workshop refuses new conditional routing while replaying confirmed receipts', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['Éditeur atelier', 'Lectrice atelier']);
  const [editor, reader] = f.members;
  const first = frame('Entrée');
  const last = frame('Sortie');
  const control = checkbox('Choix', first);
  const branch = { checkboxId: control.id, checkedTargetId: last.id, uncheckedTargetId: first.id };
  const source = { ...box('Bouton natif'), prototypeTargetId: first.id };
  const ordinary = box('Lien ordinaire');
  const board = await f.importObjects([first, last, control, source, ordinary]);
  assert.equal((await f.share(board, editor, 'editor')).status, 200);
  assert.equal((await f.share(board, reader, 'viewer')).status, 200);
  const [client, observer] = await Promise.all([f.open(board, editor), f.open(board, reader)]);
  const accepted = routing(source, first.id, null, null, branch);
  const committed = await commit(client, accepted);
  const seen = await observer.live.next(event => event.type === 'op' && event.op.id === accepted.id);
  assert.deepEqual(seen.op, { id: accepted.id, kind: 'update', objectId: source.id, patch: accepted.patch });
  const mixed = { type: 'op-batch-create', id: randomUUID(), draftScope: client.draftScope, operations: [
    operation({ kind: 'create', object: box('Création ordinaire acceptée') }),
    operation({ kind: 'create', object: { ...box('Condition acceptée'), prototypeBranch: branch } }),
  ] };
  const packets = [];
  observer.live.socket.on('message', raw => {
    const packet = JSON.parse(raw.toString());
    if (packet.type === 'ops') packets.push(packet);
  });
  client.live.send(mixed);
  await Promise.all(mixed.operations.map(op => observer.live.next(event => event.type === 'op' && event.op.id === op.id)));
  const readerPacket = { type: 'ops', operations: mixed.operations.map((op, index) => ({
    op, revision: committed.revision + index + 1, userId: editor.id,
  })) };
  assert.deepEqual(packets, [readerPacket]);
  const initial = await f.snapshot(board);

  const workshop = `${boardPath(board.id)}/private-workshop`;
  const headers = { 'X-Canevif-Account': f.owner.id };
  const started = await f.call(f.owner, workshop, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false }, headers);
  assert.equal(started.status, 200);
  const roundId = started.data.round.id;

  client.live.send({ type: 'op', op: accepted, draftScope: client.draftScope });
  const replay = await client.live.next(event => event.type === 'ack' && event.opId === accepted.id);
  assert.equal(replay.revision, committed.revision);
  client.live.send(mixed);
  const batchReceipts = await Promise.all(mixed.operations.map(op => client.live.next(event => event.type === 'ack' && event.opId === op.id)));
  assert.deepEqual(batchReceipts.map(event => event.revision), readerPacket.operations.map(event => event.revision));
  const refused = routing(source, null, branch, first.id, null);
  const rejection = await submit(client, refused);
  assert.equal(rejection.code, 'prototype_branch_private_workshop');

  const batch = { type: 'op-batch-create', id: randomUUID(), draftScope: client.draftScope, operations: [
    operation({ kind: 'create', object: box('Création ordinaire dans le lot') }),
    operation({ kind: 'create', object: { ...box('Autre condition'), prototypeBranch: branch } }),
  ] };
  client.live.send(batch);
  assert.equal((await client.live.next(event => event.type === 'batch-error' && event.id === batch.id)).code, 'prototype_branch_private_workshop');
  const afterRefusals = await f.snapshot(board);
  assert.equal(afterRefusals.revision, initial.revision);
  assert.deepEqual(afterRefusals.objects, initial.objects);
  const pong = once(observer.live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
  observer.live.socket.ping();
  await pong;
  assert.deepEqual(packets, [readerPacket]);
  const compatible = await commit(client, link(ordinary, null, last.id));
  assert.equal(compatible.revision, initial.revision + 1);

  const closed = await f.call(f.owner, workshop, 'POST', { action: 'close', roundId }, headers);
  assert.equal(closed.status, 200);
  const refusalReceipt = nextLivePacket(client, event => event.type === 'error' && event.opId === refused.id);
  client.live.send({ type: 'op', op: refused, draftScope: client.draftScope });
  const replayedRefusal = await refusalReceipt;
  assert.equal(replayedRefusal.code, rejection.code);
  assert.equal(replayedRefusal.message, rejection.message);
  const fresh = await commit(client, routing(source, null, branch, first.id, null));
  assert.equal(fresh.revision, compatible.revision + 1);
});

test('conditional batch creation is atomic and keeps archive and history scopes distinct', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const first = frame('Entrée');
  const last = frame('Sortie');
  const control = checkbox('Choix dans une autre zone', last);
  const branch = { checkboxId: control.id, checkedTargetId: last.id, uncheckedTargetId: first.id };
  const hotspot = { ...box('Bouton natif'), prototypeBranch: branch };
  const board = await f.importObjects([box('Fond')]);
  const host = await f.open(board);
  const create = object => operation({ kind: 'create', object });
  const batch = (...objects) => ({ type: 'op-batch-create', id: randomUUID(), draftScope: host.draftScope,
    operations: objects.map(create) });
  const initial = await f.snapshot(board);
  const invalid = batch(first, last, control, { ...hotspot, prototypeBranch: { ...branch, checkedTargetId: randomUUID() } });
  host.live.send(invalid);
  assert.equal((await host.live.next(event => event.type === 'batch-error' && event.id === invalid.id)).code, 'prototype_branch_unavailable');
  const afterRejected = await f.snapshot(board);
  assert.equal(afterRejected.revision, initial.revision);
  assert.deepEqual(afterRejected.objects, initial.objects);

  const valid = batch(first, last, control, hotspot);
  host.live.send(valid);
  await Promise.all(valid.operations.map(op => host.live.next(event => event.type === 'op' && event.op.id === op.id)));
  const snapshot = await f.snapshot(board);
  assert.equal(snapshot.revision, initial.revision + 4);
  assert.deepEqual(snapshot.objects.find(object => object.id === hotspot.id), hotspot);
  const exportPath = `${boardPath(board.id)}/native-archive`;
  const archived = await f.call(f.owner, exportPath);
  assert.equal(archived.status, 200);
  assert.deepEqual((await f.snapshot(await f.importObjects(archived.data.objects))).objects, snapshot.objects);
  const duplicated = await f.call(f.owner, `${boardPath(board.id)}/duplicate`, 'POST');
  assert.equal(duplicated.status, 201);
  assert.deepEqual((await f.snapshot(duplicated.data.board)).objects, snapshot.objects);

  for (const invalidObjects of [
    [hotspot, first, last], [hotspot, first, last, { ...box('Fausse case'), id: control.id }],
    [{ ...hotspot, prototypeTargetId: first.id }, control, first, last],
  ]) assert.equal((await f.importBoard(invalidObjects)).status, 400);

  await commit(host, operation({ kind: 'delete', objectId: control.id }));
  assert.deepEqual((await f.snapshot(board)).objects.find(object => object.id === hotspot.id), hotspot);
  const partial = await f.call(f.owner, exportPath);
  assert.equal(partial.status, 200);
  const { prototypeBranch, ...detached } = hotspot;
  assert.deepEqual(partial.data.objects.find(object => object.id === hotspot.id), detached);
  const version = await f.call(f.owner, `${boardPath(board.id)}/versions`, 'POST', { name: 'Case retirée' });
  assert.equal(version.status, 201);
  const restoredVersion = await f.call(f.owner, `${boardPath(board.id)}/versions/${version.data.version.id}`, 'POST');
  assert.equal(restoredVersion.status, 201);
  assert.deepEqual((await f.snapshot(restoredVersion.data.board)).objects.find(object => object.id === hotspot.id), hotspot);

  const removed = await commit(host, operation({ kind: 'delete', objectId: hotspot.id }));
  assert.equal((await f.restore(board, removed.revision, host.draftScope)).status, 200);
  assert.deepEqual((await f.snapshot(board)).objects.find(object => object.id === hotspot.id), detached);
});

test('compound creation is atomic and private, and archives and recovery validate the second reference', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['Lectrice']);
  const [reader] = f.members;
  const first = frame('Entrée');
  const last = frame('Sortie');
  const control = checkbox('Premier choix', first);
  const second = checkbox('Deuxième choix', last);
  const branch = { checkboxId: control.id, checkedTargetId: last.id, uncheckedTargetId: first.id, andCheckboxId: second.id };
  const hotspot = { ...box('Bouton natif'), prototypeBranch: branch };
  const board = await f.importObjects([box('Fond')]);
  assert.equal((await f.share(board, reader, 'viewer')).status, 200);
  const [host, observer] = await Promise.all([f.open(board), f.open(board, reader)]);
  const create = (object, version) => operation({ kind: 'create', object, ...(version ? { prototypeBranchVersion: version } : {}) });
  const batch = (...operations) => ({ type: 'op-batch-create', id: randomUUID(), draftScope: host.draftScope, operations });
  const dependencies = () => [first, last, control, second].map(object => create(object));
  const initial = await f.snapshot(board);
  for (const [invalid, code] of [
    [batch(...dependencies(), create(hotspot)), 'prototype_branch_version_required'],
    [batch(...dependencies().slice(0, -1), create(hotspot, 2)), 'prototype_branch_unavailable'],
    [batch(...dependencies().slice(0, -1), create(hotspot, 2), create(second)), 'prototype_branch_unavailable'],
  ]) {
    host.live.send(invalid);
    assert.equal((await host.live.next(event => event.type === 'batch-error' && event.id === invalid.id)).code, code);
    const snapshot = await f.snapshot(board);
    assert.equal(snapshot.revision, initial.revision);
    assert.deepEqual(snapshot.objects, initial.objects);
  }
  assert.equal((await submit(host, create(hotspot, 2))).code, 'prototype_branch_unavailable');
  const workshopPath = `${boardPath(board.id)}/private-workshop`;
  const headers = { 'X-Canevif-Account': f.owner.id };
  const workshop = await f.call(f.owner, workshopPath, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false }, headers);
  assert.equal(workshop.status, 200);
  const refusedBatch = batch(...dependencies(), create(hotspot, 2));
  host.live.send(refusedBatch);
  assert.equal((await host.live.next(event => event.type === 'batch-error' && event.id === refusedBatch.id)).code, 'prototype_branch_private_workshop');
  assert.equal((await f.snapshot(board)).revision, initial.revision);
  assert.equal((await f.call(f.owner, workshopPath, 'POST', { action: 'close', roundId: workshop.data.round.id }, headers)).status, 200);
  const replayRefusal = nextLivePacket(host, event => event.type === 'batch-error' && event.id === refusedBatch.id);
  host.live.send(refusedBatch);
  assert.equal((await replayRefusal).code, 'prototype_branch_private_workshop');

  const valid = batch(...dependencies(), create(hotspot, 2));
  const packet = nextLivePacket(observer, event => event.type === 'ops' && event.operations[0]?.op.id === valid.operations[0].id);
  host.live.send(valid);
  const received = await packet;
  assert.deepEqual(received.operations.map(({ op }) => op), valid.operations.map(({ prototypeBranchVersion, ...op }) => op));
  const revisions = received.operations.map(({ revision }) => revision);
  assert.deepEqual(revisions, valid.operations.map((_, index) => initial.revision + index + 1));
  const receipts = Promise.all(valid.operations.map(op => nextLivePacket(host, event => event.type === 'ack' && event.opId === op.id)));
  host.live.send(valid);
  assert.deepEqual((await receipts).map(({ revision }) => revision), revisions);
  const accepted = await f.snapshot(board);
  assert.equal(accepted.revision, revisions.at(-1));
  assert.deepEqual(accepted.objects.find(object => object.id === hotspot.id), hotspot);

  const exportPath = `${boardPath(board.id)}/native-archive`;
  const archive = await f.call(f.owner, exportPath);
  assert.equal(archive.status, 200);
  const roundTrip = await f.importObjects(archive.data.objects);
  assert.deepEqual((await f.snapshot(roundTrip)).objects.find(object => object.id === hotspot.id), hotspot);
  const duplicate = await f.call(f.owner, `${boardPath(board.id)}/duplicate`, 'POST');
  assert.equal(duplicate.status, 201);
  assert.deepEqual((await f.snapshot(duplicate.data.board)).objects.find(object => object.id === hotspot.id), hotspot);
  assert.equal((await f.importBoard([first, last, control, hotspot])).status, 400);
  assert.equal((await f.importBoard([first, last, control, { ...box('Pas une case'), id: second.id }, hotspot])).status, 400);

  const deleted = await commit(host, operation({ kind: 'delete', objectId: hotspot.id }));
  assert.equal((await f.restore(board, deleted.revision, host.draftScope)).status, 200);
  assert.deepEqual((await f.snapshot(board)).objects.find(object => object.id === hotspot.id), hotspot);
  await commit(host, operation({ kind: 'delete', objectId: second.id }));
  const { prototypeBranch, ...detached } = hotspot;
  const partial = await f.call(f.owner, exportPath);
  assert.equal(partial.status, 200);
  assert.deepEqual(partial.data.objects.find(object => object.id === hotspot.id), detached);
  const version = await f.call(f.owner, `${boardPath(board.id)}/versions`, 'POST', { name: 'Deuxième case retirée' });
  assert.equal(version.status, 201);
  const restored = await f.call(f.owner, `${boardPath(board.id)}/versions/${version.data.version.id}`, 'POST');
  assert.equal(restored.status, 201);
  assert.deepEqual((await f.snapshot(restored.data.board)).objects.find(object => object.id === hotspot.id), hotspot);
  const deletedAgain = await commit(host, operation({ kind: 'delete', objectId: hotspot.id }));
  assert.equal((await f.restore(board, deletedAgain.revision, host.draftScope)).status, 200);
  assert.deepEqual((await f.snapshot(board)).objects.find(object => object.id === hotspot.id), detached);
});

test('a condition made contradictory by a predecessor requires an intentional guarded repair', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const first = frame('Départ');
  const last = frame('Arrivée');
  const control = checkbox('Choix', first);
  const branch = { checkboxId: control.id, checkedTargetId: last.id, uncheckedTargetId: first.id };
  const hotspot = { ...box('Continuer'), prototypeBranch: branch };
  const board = await f.importObjects([first, last, control, hotspot]);
  const db = new DatabaseSync(f.database.path);
  try {
    // The previous writer can still set the known direct field while retaining the unknown rule.
    assert.equal(db.prepare("UPDATE board_objects SET payload = json_set(payload, '$.prototypeTargetId', ?) WHERE board_id = ? AND id = ?")
      .run(last.id, board.id, hotspot.id).changes, 1);
  } finally { db.close(); }

  const host = await f.open(board);
  await commit(host, operation({ kind: 'update', objectId: hotspot.id, patch: { text: 'Continuer ici' } }));
  const contradictory = (await f.snapshot(board)).objects.find(object => object.id === hotspot.id);
  assert.equal(contradictory.prototypeTargetId, last.id);
  assert.deepEqual(contradictory.prototypeBranch, branch);
  assert.equal((await submit(host, link(hotspot, last.id, first.id))).code, 'prototype_branch_changed');
  assert.equal((await submit(host, routing(hotspot, null, branch, first.id, null))).code, 'prototype_target_changed');
  const external = await f.call(f.owner, `${boardPath(board.id)}/native-archive`);
  const sanitized = external.data.objects.find(object => object.id === hotspot.id);
  assert.equal(Object.hasOwn(sanitized, 'prototypeBranch'), false);
  assert.equal(Object.hasOwn(sanitized, 'prototypeTargetId'), false);

  await commit(host, routing(hotspot, last.id, branch, first.id, null));
  const repaired = (await f.snapshot(board)).objects.find(object => object.id === hotspot.id);
  assert.equal(repaired.prototypeTargetId, first.id);
  assert.equal(repaired.text, 'Continuer ici');
  assert.equal(Object.hasOwn(repaired, 'prototypeBranch'), false);
});

test('portable copies keep prototype links and a deleted target is inert until recovered', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const target = frame('Destination');
  const source = { ...box('Aller à la destination'), prototypeTargetId: target.id };
  const board = await f.importObjects([source, target]);
  const state = await f.snapshot(board);
  assert.deepEqual(state.objects, [source, target]);
  const roundtrip = await f.importObjects(state.objects);
  assert.deepEqual((await f.snapshot(roundtrip)).objects, state.objects);
  const responses = await Promise.all([
    f.importBoard([source, { ...box('Fausse destination'), id: target.id }]),
    f.importBoard([{ ...frame('Fausse interaction'), prototypeTargetId: target.id }, target]),
    f.importBoard([{ ...frame('Fausse interaction vide'), prototypeTargetId: null }]),
  ]);
  for (const response of responses) {
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_request');
  }
  const duplicated = await f.call(f.owner, `${boardPath(board.id)}/duplicate`, 'POST');
  assert.equal(duplicated.status, 201);
  assert.deepEqual((await f.snapshot(duplicated.data.board)).objects, state.objects);

  const client = await f.open(board);
  const removed = await commit(client, operation({ kind: 'delete', objectId: target.id }));
  assert.deepEqual((await f.snapshot(board)).objects, [source]);
  assert.equal((await submit(client, link(source, target.id, target.id))).code, 'prototype_target_unavailable');
  const inertImport = await f.importObjects((await f.snapshot(board)).objects);
  assert.deepEqual((await f.snapshot(inertImport)).objects, [source]);
  const saved = await f.call(f.owner, `${boardPath(board.id)}/versions`, 'POST', { name: 'Écran retiré' });
  assert.equal(saved.status, 201);
  const versionPath = `${boardPath(board.id)}/versions/${saved.data.version.id}`;
  assert.deepEqual((await f.call(f.owner, versionPath)).data.objects, [source]);
  const restoredVersion = await f.call(f.owner, versionPath, 'POST');
  assert.equal(restoredVersion.status, 201);
  assert.deepEqual((await f.snapshot(restoredVersion.data.board)).objects, [source]);

  const restoredTarget = await f.restore(board, removed.revision, client.draftScope);
  assert.equal(restoredTarget.status, 200);
  const afterRestore = (await f.snapshot(board)).objects;
  assert.deepEqual(afterRestore.find(object => object.id === target.id), target);
  assert.deepEqual(afterRestore.find(object => object.id === source.id), source);
  const removedHotspot = await commit(client, operation({ kind: 'delete', objectId: source.id }));
  await commit(client, operation({ kind: 'delete', objectId: target.id }));
  const recoveredHotspot = await f.restore(board, removedHotspot.revision, client.draftScope);
  assert.equal(recoveredHotspot.status, 200);
  const { prototypeTargetId, ...plainSource } = source;
  assert.deepEqual((await f.snapshot(board)).objects, [plainSource]);
  assert.deepEqual((await f.snapshot(duplicated.data.board)).objects, state.objects);
});

test('restored interactive checkboxes keep the full validation and lock on subsequent edits', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['Laurence']);
  const [reader] = f.members;
  const source = frame('Accueil');
  const target = frame('Confirmation');
  const control = checkbox('Activer les notifications', source);
  const board = await f.importObjects([source, target]);
  assert.equal((await f.share(board, reader, 'viewer')).status, 200);
  const [writer, viewer] = await Promise.all([f.open(board), f.open(board, reader)]);
  const edit = patch => operation({ kind: 'update', objectId: control.id, patch });
  assert.equal((await submit(viewer, operation({ kind: 'create', object: control }))).code, 'forbidden');
  await commit(writer, operation({ kind: 'create', object: control }));
  const deleted = await commit(writer, operation({ kind: 'delete', objectId: control.id }));
  assert.equal((await f.restore(board, deleted.revision, writer.draftScope)).status, 200);

  async function checkFullShape(currentBoard, owner) {
    const restored = await f.snapshot(currentBoard);
    const restoredControl = restored.objects.find(object => object.id === control.id);
    assert.equal(restoredControl?.prototypeControl, 'checkbox');
    for (const patch of [{ text: ' ' }, { shape: 'triangle' }, { prototypeControl: null }, { checked: true }]) {
      assert.equal((await submit(owner, edit(patch))).code, 'invalid_request');
    }
    assert.equal((await submit(owner, link(control, null, target.id))).code, 'invalid_request');
    const afterRejected = await f.snapshot(currentBoard);
    assert.equal(afterRejected.revision, restored.revision);
    assert.deepEqual(afterRejected.objects, restored.objects);
    const text = restoredControl.text === 'Me prévenir' ? 'Choisir les notifications' : 'Me prévenir';
    await commit(owner, edit({ text }));
    await commit(owner, edit({ locked: true }));
    assert.equal((await submit(owner, edit({ text: 'Texte sous verrou' }))).code, 'object_locked');
    await commit(owner, edit({ locked: false }));
    assert.equal((await f.snapshot(currentBoard)).objects.find(object => object.id === control.id).text, text);
  }

  await checkFullShape(board, writer);
  assert.equal((await submit(viewer, edit({ text: 'Changement sans droit' }))).code, 'forbidden');
  const saved = await f.call(f.owner, `${boardPath(board.id)}/versions`, 'POST', { name: 'Avec case à cocher' });
  assert.equal(saved.status, 201);
  const copy = await f.call(f.owner, `${boardPath(board.id)}/versions/${saved.data.version.id}`, 'POST');
  assert.equal(copy.status, 201);
  await checkFullShape(copy.data.board, await f.open(copy.data.board));

  const db = new DatabaseSync(f.database.path);
  try {
    const boards = () => db.prepare('SELECT count(*) AS total FROM boards').get().total;
    const before = boards();
    const rejected = await f.importBoard([source, target, { ...control, prototypeTargetId: target.id }]);
    assert.equal(rejected.status, 400);
    assert.equal(boards(), before);
    // Archive copies validate their serialized objects before opening a destination board.
    const stored = db.prepare('SELECT snapshot FROM board_versions WHERE id = ?').get(saved.data.version.id);
    const badSnapshot = JSON.parse(stored.snapshot).map(object => object.id === control.id
      ? { ...object, shape: 'diamond' } : object);
    db.prepare('UPDATE board_versions SET snapshot = ? WHERE id = ?').run(JSON.stringify(badSnapshot), saved.data.version.id);
    const rejectedCopy = await f.call(f.owner, `${boardPath(board.id)}/versions/${saved.data.version.id}`, 'POST');
    assert.equal(rejectedCopy.status, 400);
    assert.equal(boards(), before);
  } finally { db.close(); }
});

test('native prototype JSON preserves definitions and rejects an invalid object without partially importing the archive', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['Léa', 'Robin']);
  const [reader, outsider] = f.members;
  const source = frame('Accueil');
  const target = { ...frame('Confirmation'), x: 500 };
  const hotspot = { ...box('Continuer'), x: 120, y: 140, frameParentId: source.id, prototypeTargetId: target.id };
  const first = checkbox('Notifications', source);
  const second = checkbox('Rappels', source, 240);
  const board = await f.importObjects([source, target, hotspot, first, second]);
  assert.equal((await f.share(board, reader, 'viewer')).status, 200);
  const writer = await f.open(board);
  const renamed = { ...first, text: 'Activer les notifications' };
  const { revision } = await commit(writer, operation({ kind: 'update', objectId: first.id, patch: { text: renamed.text } }));
  const archivePath = `${boardPath(board.id)}/native-archive`;
  const readArchive = (actor, id = actor.id) => f.call(actor, archivePath, 'GET', undefined, { 'X-Canevif-Account': id });
  const archive = await readArchive(f.owner);
  assert.equal(archive.status, 200);
  assert.deepEqual(archive.data, { revision, objects: [source, target, hotspot, renamed, second] });
  assert.deepEqual((await readArchive(reader)).data, archive.data);
  assert.equal((await readArchive(reader, f.owner.id)).data.code, 'native_archive_account_changed');
  assert.equal((await readArchive(outsider)).status, 404);

  const listIds = async () => {
    const list = await f.call(f.owner, '/api/boards');
    assert.equal(list.status, 200);
    return list.data.boards.map(({ id }) => id).sort();
  };
  const before = await listIds();
  const json = JSON.parse(JSON.stringify({ name: board.name, ...archive.data }));
  const durable = new DatabaseSync(f.database.path, { readOnly: true });
  const counts = durable.prepare('SELECT (SELECT count(*) FROM boards) AS boards, (SELECT count(*) FROM board_objects) AS objects');
  try {
    const initialCounts = counts.get();
    for (const patch of [{ prototypeControl: 'radio' }, { prototypeTargetId: target.id }, { checked: true }]) {
      const objects = [...json.objects.slice(0, -1), { ...second, ...patch }];
      const rejected = await f.call(f.owner, '/api/boards/import', 'POST', { ...json, objects });
      assert.equal(rejected.status, 400);
      assert.equal(rejected.data.code, 'invalid_request');
      assert.deepEqual(await listIds(), before);
      assert.deepEqual(counts.get(), initialCounts);
    }
  } finally { durable.close(); }
  assert.deepEqual((await readArchive(f.owner)).data, archive.data);

  const imported = await f.call(f.owner, '/api/boards/import', 'POST', json);
  assert.equal(imported.status, 201);
  const { board: copy } = imported.data;
  assert.notEqual(copy.id, board.id);
  assert.equal(copy.role, 'owner');
  assert.deepEqual(await listIds(), [...before, copy.id].sort());
  const reexported = await f.call(f.owner, `${boardPath(copy.id)}/native-archive`, 'GET', undefined, { 'X-Canevif-Account': f.owner.id });
  assert.equal(reexported.status, 200);
  assert.deepEqual(reexported.data, { ...archive.data, revision: 0 });
  assert.equal((await f.call(reader, boardPath(copy.id))).status, 404);
});

test('prototype copies and object recovery preserve definitions under the existing board roles', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['Mina', 'Alix', 'Robin']);
  const [editor, reader, outsider] = f.members;
  const parent = frame('Réglages');
  const control = checkbox('Activer les rappels', parent);
  const hotspot = { ...box('Ouvrir les réglages'), prototypeTargetId: parent.id };
  const board = await f.importObjects([parent, hotspot, control]);
  const path = boardPath(board.id);
  assert.equal((await f.share(board, editor, 'editor')).status, 200);
  assert.equal((await f.share(board, reader, 'viewer')).status, 200);
  const saved = await f.call(f.owner, `${path}/versions`, 'POST', { name: 'Définition initiale' });
  assert.equal(saved.status, 201);
  const versionPath = `${path}/versions/${saved.data.version.id}`;

  const editorSocket = await f.open(board, editor);
  const readerSocket = await f.open(board, reader);
  const renamed = { ...control, text: 'Choisir les rappels' };
  const change = await commit(editorSocket, operation({ kind: 'update', objectId: control.id, patch: { text: renamed.text } }));
  assert.equal(change.revision, saved.data.version.revision + 1);
  for (const actor of [editor, reader, outsider]) {
    const status = actor === outsider ? 404 : 403;
    assert.equal((await f.call(actor, `${path}/duplicate`, 'POST')).status, status);
    assert.equal((await f.call(actor, versionPath)).status, status);
    assert.equal((await f.call(actor, versionPath, 'POST')).status, status);
  }
  const preview = await f.call(f.owner, versionPath);
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.data.objects, [parent, hotspot, control]);
  const duplicate = await f.call(f.owner, `${path}/duplicate`, 'POST');
  const version = await f.call(f.owner, versionPath, 'POST');
  for (const [result, scene] of [[duplicate, [parent, hotspot, renamed]], [version, [parent, hotspot, control]]]) {
    assert.equal(result.status, 201);
    const { board: copy } = result.data;
    assert.notEqual(copy.id, board.id);
    assert.equal(copy.role, 'owner');
    const snapshot = await f.snapshot(copy);
    assert.equal(snapshot.revision, 0);
    assert.deepEqual(snapshot.objects, scene);
    for (const actor of [editor, reader, outsider]) assert.equal((await f.call(actor, boardPath(copy.id))).status, 404);
  }
  assert.notEqual(duplicate.data.board.id, version.data.board.id);
  assert.deepEqual((await f.snapshot(board)).objects, [parent, hotspot, renamed]);

  const removed = await commit(editorSocket, operation({ kind: 'delete', objectId: control.id }));
  const endpoint = `${path}/history/${removed.revision}`;
  const recovery = { operationId: randomUUID(), draftScope: editorSocket.draftScope };
  assert.equal((await f.call(reader, endpoint, 'POST', recovery)).status, 403);
  assert.equal((await f.call(outsider, endpoint, 'POST', recovery)).status, 404);
  const afterDenied = await f.snapshot(board, reader);
  assert.equal(afterDenied.revision, removed.revision);
  assert.deepEqual(afterDenied.objects, [parent, hotspot]);
  const recovered = await f.call(editor, endpoint, 'POST', recovery);
  assert.equal(recovered.status, 200);
  assert.equal(recovered.data.revision, removed.revision + 1);
  assert.deepEqual(recovered.data.op, { id: recovery.operationId, kind: 'create', object: renamed });
  const received = await readerSocket.live.next(event => event.type === 'op' && event.op.id === recovery.operationId);
  assert.equal(received.revision, recovered.data.revision);
  assert.deepEqual(received.op, recovered.data.op);
  assert.deepEqual(await f.call(editor, endpoint, 'POST', recovery), recovered);
  const final = await f.snapshot(board, reader);
  assert.equal(final.revision, recovered.data.revision);
  assert.deepEqual(final.objects, [parent, hotspot, renamed]);
});
