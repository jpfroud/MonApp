import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const sticky = (id, x, extra = {}) => ({ id, type: 'sticky', x, y: 75, w: 150, h: 100, text: id, ...extra });
const first = sticky('first-note', 90, { color: '#fff1a5', tags: ['Atelier'] });
const second = sticky('second-note', 295, { y: 150, w: 180 });
const outside = sticky('outside-note', 510);
const byId = (scene, id) => scene.objects.find(object => object.id === id);

async function fixture(t, objects = [first, second, outside]) {
  const database = await temporaryDatabase();
  const connections = [];
  const start = () => startServer(database.path, { secureCookies: false });
  let app;
  async function close() {
    try { await Promise.all(connections.splice(0).map(live => live.close())); }
    finally { await app?.close(); app = undefined; }
  }
  t.after(async () => {
    try { await close(); } finally { await database.close(); }
  });
  app = await start();
  const [owner, editor, reader] = await Promise.all([
    account(app.url, 'Propriétaire de recette'), account(app.url, 'Éditeur de recette'), account(app.url, 'Lecteur de recette'),
  ]);
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST',
    body: { name: 'Regroupement de recette', objects } });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  for (const [user, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    const grant = await request(app.url, `${path}/share`, { cookie: owner.cookie, method: 'POST', body: { email: user.email, role } });
    assert.equal(grant.status, 200);
  }

  async function snapshot() {
    const response = await request(app.url, path, { cookie: reader.cookie });
    assert.equal(response.status, 200);
    const { objects, revision } = response.data;
    return { objects, revision };
  }

  async function cluster(user, body, { action = '', pin = user.id } = {}) {
    const headers = { Cookie: user.cookie, 'Content-Type': 'application/json' };
    if (pin) headers['X-MonApp-Account'] = pin;
    const response = await fetch(`${app.url}${path}/note-clusters${action ? `/${action}` : ''}`, {
      method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, data: await response.json() };
  }

  async function open(user) {
    const live = connectBoard(app.url, boardId, user.cookie);
    connections.push(live);
    const packets = [];
    live.socket.on('message', raw => {
      const packet = JSON.parse(raw.toString());
      if (packet.type === 'op' || packet.type === 'ops') packets.push(packet);
    });
    await live.open;
    const initial = await live.next(message => message.type === 'snapshot');
    return { live, draftScope: initial.draftScope, packets,
      async barrier() {
        const marker = Buffer.from(randomUUID());
        const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4000) });
        live.socket.ping(marker);
        assert.deepEqual((await pong)[0], marker);
      } };
  }

  return { owner, editor, reader, boardId, database, snapshot, cluster, open,
    call(user, subpath, options) { return request(app.url, path + subpath, { cookie: user.cookie, ...options }); },
    async restart() { await close(); app = await start(); } };
}

function intent(draftScope) {
  return { draftScope, requestId: randomUUID(), noteIds: [first.id, second.id], title: 'Idées à explorer' };
}

function history(draftScope, previousRequestId, direction) {
  return { draftScope, previousRequestId, direction, requestId: randomUUID() };
}

function assertError(response, status, code) {
  assert.equal(response.status, status, JSON.stringify(response.data));
  assert.equal(response.data.code, code);
}

async function preview(f, input) {
  const response = await f.cluster(f.editor, input, { action: 'preview' });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const { frame, noteCount, token } = response.data.preview;
  assert.equal(noteCount, input.noteIds.length);
  assert.equal(frame.id, input.requestId);
  assert.equal(frame.type, 'frame');
  assert.equal(frame.text, input.title);
  assert.ok(typeof token === 'string' && token.length > 0);
  return response.data.preview;
}

async function mutate(client, body) {
  const op = { id: randomUUID(), ...body };
  client.live.send({ type: 'op', op, draftScope: client.draftScope });
  const result = await client.live.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(result.type, 'op', JSON.stringify(result));
}

function update(objectId, patch) { return { kind: 'update', objectId, patch }; }

async function expectBatch(watcher, actor, receipt, operations) {
  await watcher.barrier();
  assert.equal(watcher.packets.length, 1);
  const [packet] = watcher.packets.splice(0);
  assert.equal(packet.type, 'ops');
  assert.equal(receipt.lastRevision, receipt.firstRevision + operations.length - 1);
  assert.deepEqual(packet.operations.map(commit => commit.revision), operations.map((_, index) => receipt.firstRevision + index));
  assert.ok(packet.operations.every(commit => commit.userId === actor.id));
  assert.equal(new Set(packet.operations.map(({ op }) => op.id)).size, operations.length);
  assert.deepEqual(packet.operations.map(({ op: { id, ...op } }) => op), operations);
}

function assignNotes(frameParentId) {
  return [first, second].map(note => update(note.id, { frameParentId }));
}

function counts(f) {
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    return ['board_objects', 'board_operations', 'board_note_cluster_receipts'].map(table =>
      db.prepare(`SELECT count(*) AS count FROM ${table} WHERE board_id = ?`).get(f.boardId).count);
  } finally { db.close(); }
}

test('preview leaves the board untouched and confirmation emits one atomic batch despite disjoint edits and replay', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const [editor, owner, watcher] = await Promise.all([f.open(f.editor), f.open(f.owner), f.open(f.reader)]);
  const before = await f.snapshot();
  const input = intent(editor.draftScope);
  const initialCounts = counts(f);
  assertError(await f.cluster(f.editor, input, { action: 'preview', pin: null }), 403, 'note_cluster_account_changed');
  assertError(await f.cluster(f.editor, input, { action: 'preview', pin: f.owner.id }), 403, 'note_cluster_account_changed');
  assertError(await f.cluster(f.reader, input, { action: 'preview' }), 403, 'forbidden');
  const { frame, token } = await preview(f, input);
  assert.ok(frame.x < first.x && frame.y < first.y);
  assert.ok(frame.x + frame.w > second.x + second.w && frame.y + frame.h > second.y + second.h);
  const confirmation = { ...input, previewToken: token };
  assertError(await f.cluster(f.reader, confirmation), 403, 'forbidden');
  assertError(await f.cluster(f.editor, { ...confirmation, title: 'Autre titre' }), 409, 'note_cluster_changed');
  assert.deepEqual(await f.snapshot(), before);
  assert.deepEqual(counts(f), initialCounts);
  await watcher.barrier();
  assert.deepEqual(watcher.packets, []);

  await mutate(owner, update(outside.id, { x: outside.x + 42 }));
  const disjoint = await f.snapshot();
  await watcher.barrier();
  watcher.packets.length = 0;
  const replies = await Promise.all([f.cluster(f.editor, confirmation), f.cluster(f.editor, confirmation)]);
  assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 201]);
  const data = { receipt: { requestId: input.requestId, frameId: frame.id,
    firstRevision: disjoint.revision + 1, lastRevision: disjoint.revision + 3 } };
  assert.deepEqual(replies.map(reply => reply.data), [data, data]);
  await expectBatch(watcher, f.editor, data.receipt, [{ kind: 'create', object: frame }, ...assignNotes(frame.id)]);
  const committed = await f.snapshot();
  assert.equal(committed.revision, data.receipt.lastRevision);
  assert.equal(committed.objects.length, before.objects.length + 1);
  assert.deepEqual(byId(committed, frame.id), frame);
  for (const note of [first, second]) assert.deepEqual(byId(committed, note.id), { ...byId(before, note.id), frameParentId: frame.id });
  assert.deepEqual(byId(committed, outside.id), byId(disjoint, outside.id));

  await f.restart();
  const reopened = await f.open(f.reader);
  assert.deepEqual(await f.cluster(f.editor, confirmation), { status: 200, data });
  assertError(await f.cluster(f.editor, { ...confirmation, title: 'Tentative différente' }), 409, 'note_cluster_request_changed');
  assert.deepEqual(await f.snapshot(), committed);
  await reopened.barrier();
  assert.deepEqual(reopened.packets, []);
});

test('a preview rejects a moved note or a new generation with the same geometry', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const [editor, owner, watcher] = await Promise.all([f.open(f.editor), f.open(f.owner), f.open(f.reader)]);
  const older = intent(editor.draftScope);
  const beforeMove = await preview(f, older);
  await mutate(owner, update(first.id, { x: first.x + 16 }));
  const moved = await f.snapshot();
  await watcher.barrier();
  watcher.packets.length = 0;
  assertError(await f.cluster(f.editor, { ...older, previewToken: beforeMove.token }), 409, 'note_cluster_changed');
  assert.deepEqual(await f.snapshot(), moved);
  await watcher.barrier();
  assert.deepEqual(watcher.packets, []);

  const newer = intent(editor.draftScope);
  const beforeReplacement = await preview(f, newer);
  const note = byId(moved, first.id);
  await mutate(owner, { kind: 'delete', objectId: note.id });
  await mutate(owner, { kind: 'create', object: note });
  const replaced = await f.snapshot();
  assert.deepEqual(byId(replaced, note.id), note);
  await watcher.barrier();
  watcher.packets.length = 0;
  assertError(await f.cluster(f.editor, { ...newer, previewToken: beforeReplacement.token }), 409, 'note_cluster_changed');
  assert.deepEqual(await f.snapshot(), replaced);
  await watcher.barrier();
  assert.deepEqual(watcher.packets, []);
});

test('an unapplied preview belongs to the exact session and current editing scope', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { draftScope } = await f.open(f.editor);
  const input = intent(draftScope);
  const { token } = await preview(f, input);
  const initial = await f.snapshot();
  const secondToken = randomBytes(32).toString('base64url');
  const digest = value => createHash('sha256').update(value).digest('hex');
  const sessions = createStore(f.database.path);
  try {
    const time = Date.now();
    sessions.replaceSession(null, digest(secondToken), f.editor.id, time, time + 30_000);
    const secondConnection = { ...f.editor, cookie: `monapp_session=${secondToken}` };
    assertError(await f.cluster(secondConnection, { ...input, previewToken: token }), 409, 'note_cluster_changed');
    sessions.deleteSession(digest(f.editor.cookie.split('=')[1]));
    assertError(await f.cluster(f.editor, { ...input, previewToken: token }), 401, 'unauthorized');
    assert.deepEqual(await f.snapshot(), initial);
  } finally { sessions.close(); }
});

test('undo preserves a renamed frame or new child, then redo creates a fresh frame for the original notes', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const [editor, owner, watcher] = await Promise.all([f.open(f.editor), f.open(f.owner), f.open(f.reader)]);
  const input = intent(editor.draftScope);
  const initial = await f.snapshot();
  const { frame, token } = await preview(f, input);
  const applied = await f.cluster(f.editor, { ...input, previewToken: token });
  assert.equal(applied.status, 201, JSON.stringify(applied.data));
  await expectBatch(watcher, f.editor, applied.data.receipt, [{ kind: 'create', object: frame }, ...assignNotes(frame.id)]);

  async function rejectsUndo(code) {
    const before = await f.snapshot();
    await watcher.barrier();
    watcher.packets.length = 0;
    const response = await f.cluster(f.editor, history(editor.draftScope, input.requestId, 'undo'), { action: 'history' });
    assertError(response, 409, code);
    assert.deepEqual(await f.snapshot(), before);
    await watcher.barrier();
    assert.deepEqual(watcher.packets, []);
  }

  await mutate(owner, update(frame.id, { text: 'Nom donné par une autre personne' }));
  await rejectsUndo('note_cluster_changed');
  await mutate(owner, update(frame.id, { text: frame.text }));
  const adopted = sticky('new-child', 120, { frameParentId: frame.id });
  await mutate(owner, { kind: 'create', object: adopted });
  await rejectsUndo('frame_has_children');
  await mutate(owner, { kind: 'delete', objectId: adopted.id });
  const link = { id: 'existing-link-to-cluster', type: 'connector', x: 200, y: 200, w: 100, h: 0, fromId: frame.id, toId: outside.id };
  await mutate(owner, { kind: 'create', object: link });
  await rejectsUndo('note_cluster_referenced');
  await mutate(owner, { kind: 'delete', objectId: link.id });
  const hotspot = { id: 'external-prototype-to-cluster', type: 'rect', x: 580, y: 230, w: 120, h: 60, prototypeTargetId: frame.id };
  await mutate(owner, { kind: 'create', object: hotspot });
  await rejectsUndo('note_cluster_referenced');
  await mutate(owner, { kind: 'delete', objectId: hotspot.id });
  const comment = await f.call(f.owner, '/comments', { method: 'POST', body: { text: 'Retour sur le cadre', objectId: frame.id } });
  assert.equal(comment.status, 201);
  await rejectsUndo('note_cluster_referenced');
  const removed = await f.call(f.owner, `/comments/${comment.data.comment.id}?expectedVersion=0`, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  const beforeUndo = await f.snapshot();
  await watcher.barrier();
  watcher.packets.length = 0;

  const undo = history(editor.draftScope, input.requestId, 'undo');
  assertError(await f.cluster(f.reader, undo, { action: 'history' }), 403, 'forbidden');
  const undone = await f.cluster(f.editor, undo, { action: 'history' });
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  assert.deepEqual(undone.data.receipt, { requestId: undo.requestId, frameId: frame.id,
    firstRevision: beforeUndo.revision + 1, lastRevision: beforeUndo.revision + 3 });
  await expectBatch(watcher, f.editor, undone.data.receipt, [...assignNotes(null), { kind: 'delete', objectId: frame.id }]);
  const ungrouped = await f.snapshot();
  assert.equal(ungrouped.objects.length, initial.objects.length);
  assert.equal(byId(ungrouped, frame.id), undefined);
  for (const note of [first, second]) {
    const { frameParentId, ...rootNote } = byId(ungrouped, note.id);
    const { frameParentId: initialParentId, ...initialNote } = byId(initial, note.id);
    assert.equal(frameParentId ?? null, initialParentId ?? null);
    assert.deepEqual(rootNote, initialNote);
  }

  const redo = history(editor.draftScope, undo.requestId, 'redo');
  const redone = await f.cluster(f.editor, redo, { action: 'history' });
  assert.equal(redone.status, 200, JSON.stringify(redone.data));
  const restoredFrame = { ...frame, id: redo.requestId };
  assert.notEqual(restoredFrame.id, frame.id);
  assert.deepEqual(redone.data.receipt, { requestId: redo.requestId, frameId: restoredFrame.id,
    firstRevision: ungrouped.revision + 1, lastRevision: ungrouped.revision + 3 });
  await expectBatch(watcher, f.editor, redone.data.receipt, [{ kind: 'create', object: restoredFrame }, ...assignNotes(restoredFrame.id)]);
  const regrouped = await f.snapshot();
  assert.equal(regrouped.revision, redone.data.receipt.lastRevision);
  assert.equal(regrouped.objects.length, initial.objects.length + 1);
  assert.deepEqual(byId(regrouped, restoredFrame.id), restoredFrame);
  assert.equal(byId(regrouped, frame.id), undefined);
  for (const note of [first, second]) assert.deepEqual(byId(regrouped, note.id), { ...byId(initial, note.id), frameParentId: restoredFrame.id });
});

test('the full note selection commits one frame with 199 original notes and respects the branch limit', { timeout: 15_000 }, async t => {
  const objects = Array.from({ length: 200 }, (_, index) => sticky(`recette-${index}`, index % 20 * 210, { y: Math.floor(index / 20) * 160 }));
  const f = await fixture(t, objects);
  const { draftScope } = await f.open(f.editor);
  const input = { ...intent(draftScope), noteIds: objects.slice(0, 199).map(({ id }) => id) };
  assertError(await f.cluster(f.editor, { ...input, noteIds: objects.map(({ id }) => id) }, { action: 'preview' }), 400, 'invalid_request');
  const { frame, token } = await preview(f, input);
  const started = performance.now();
  const confirmation = await f.cluster(f.editor, { ...input, previewToken: token });
  t.diagnostic(`HTTP lot de 199 notes ${Math.round(performance.now() - started)} ms`);
  assert.equal(confirmation.status, 201, JSON.stringify(confirmation.data));
  assert.equal(confirmation.data.receipt.lastRevision - confirmation.data.receipt.firstRevision + 1, 200);
  const scene = await f.snapshot();
  assert.equal(scene.objects.filter(object => object.frameParentId === frame.id).length, 199);
  assert.equal(byId(scene, objects.at(-1).id).frameParentId, undefined);
});

test('a failed receipt rolls back the complete cluster and the same confirmation still works', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const [editor, watcher] = await Promise.all([f.open(f.editor), f.open(f.reader)]);
  const input = intent(editor.draftScope);
  const { frame, token } = await preview(f, input);
  const confirmation = { ...input, previewToken: token };
  const before = await f.snapshot();
  const sql = new DatabaseSync(f.database.path);
  try {
    const initialCounts = counts(f);
    sql.exec(`CREATE TRIGGER fail_note_cluster_receipt BEFORE INSERT ON board_note_cluster_receipts
      BEGIN SELECT RAISE(ABORT, 'Note cluster receipt failpoint'); END;`);
    assertError(await f.cluster(f.editor, confirmation), 500, 'internal_error');
    assert.deepEqual(await f.snapshot(), before);
    assert.deepEqual(counts(f), initialCounts);
    await watcher.barrier();
    assert.deepEqual(watcher.packets, []);
  } finally {
    sql.exec('DROP TRIGGER IF EXISTS fail_note_cluster_receipt');
    sql.close();
  }
  const response = await f.cluster(f.editor, confirmation);
  assert.equal(response.status, 201, JSON.stringify(response.data));
  assert.equal(response.data.receipt.firstRevision, before.revision + 1);
  await expectBatch(watcher, f.editor, response.data.receipt, [{ kind: 'create', object: frame }, ...assignNotes(frame.id)]);
});
