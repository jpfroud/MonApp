import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { noteClusterInput, noteClusterLayoutDigest } from '../../server/note-clusters.mjs';
import { createStore } from '../../server/store.mjs';
import { account, connectBoard, designate, request, startServer, temporaryDatabase } from './support.mjs';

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
    if (pin) headers['X-Canevif-Account'] = pin;
    const response = await fetch(`${app.url}${path}/note-clusters${action ? `/${action}` : ''}`, {
      method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, data: await response.json() };
  }

  async function open(user, query) {
    const live = connectBoard(app.url, boardId, user.cookie, query);
    connections.push(live);
    const packets = [];
    live.socket.on('message', raw => {
      const packet = JSON.parse(raw.toString());
      if (packet.type === 'op' || packet.type === 'ops') packets.push(packet);
    });
    await live.open;
    const initial = await live.next(message => message.type === 'snapshot');
    return { live, draftScope: initial.draftScope, parentAreas: initial.parentAreas, packets,
      async barrier() {
        const marker = Buffer.from(randomUUID());
        const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4000) });
        live.socket.ping(marker);
        assert.deepEqual((await pong)[0], marker);
      } };
  }

  return { owner, editor, reader, boardId, database, snapshot, cluster, open, animate: person => designate(app.url, boardId, owner, person),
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
    const secondConnection = { ...f.editor, cookie: `canevif_session=${secondToken}` };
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
  const comment = await f.call(f.owner, '/comments', { method: 'POST', body: { text: 'Retour sur la zone', objectId: frame.id } });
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

const freeFrame = { id: 'libre', type: 'frame', x: 0, y: 0, w: 300, h: 220, text: 'Étape' };
const nestedFrame = { ...freeFrame, id: 'petit', x: 30, y: 35, w: 240, h: 160, frameParentId: freeFrame.id };
const child = sticky('enfant', 60, { frameParentId: nestedFrame.id });
const roots = [freeFrame, second, ...['rect', 'ellipse', 'text', 'image'].map((type, i) => ({
  id: type, type, x: 500 + i * 120, y: 60, w: 100, h: 70,
}))];
const areaIntent = (draftScope, objects = roots) => ({ ...intent(draftScope), parentArea: true, noteIds: objects.map(o => o.id) });

test('only manual preview and apply accept the explicit parent area flag', () => {
  const input = areaIntent('scope');
  assert.deepEqual(noteClusterInput(input, 'preview'), input);
  for (const parentArea of [false, 1, 'true', null]) {
    assert.throws(() => noteClusterInput({ ...input, parentArea }, 'preview'), { code: 'invalid_request' });
  }
  for (const mode of ['tags', 'color', 'authors', 'keywords']) {
    const { title, ...fields } = input;
    if (mode === 'color') fields.titles = null;
    if (mode === 'authors') fields.publishNames = false;
    assert.throws(() => noteClusterInput(fields, 'preview', mode), { code: 'invalid_request' });
  }
  assert.throws(() => noteClusterInput({ ...history('scope', input.requestId, 'undo'), parentArea: true }, 'history'),
    { code: 'invalid_request' });
});

test('parent areas preserve mixed roots and descendants in one batch, including replay, undo and redo', async t => {
  const f = await fixture(t, [...roots, nestedFrame, child]);
  const accountPin = ['account', f.editor.id];
  const option = ['parentAreas', '1'];
  const editor = await f.open(f.editor, [accountPin, option]);
  const watcher = await f.open(f.reader);
  assert.equal(editor.parentAreas, true);
  assert.equal(watcher.parentAreas, undefined);
  assert.equal((await f.open(f.editor, [accountPin, option, option])).parentAreas, undefined);
  assert.equal((await f.open(f.editor, [option])).parentAreas, undefined);
  const input = areaIntent(editor.draftScope);
  const before = await f.snapshot();
  assertError(await f.cluster(f.reader, input, { action: 'preview' }), 403, 'forbidden');
  const { parentArea, ...legacy } = input;
  assertError(await f.cluster(f.editor, legacy, { action: 'preview' }), 400, 'invalid_request');
  const { frame, token, members } = await preview(f, input);
  assert.deepEqual(members, [freeFrame, nestedFrame, child, ...roots.slice(1)].map(({ id, type, frameParentId = null, x, y, w, h }) =>
    ({ id, type, frameParentId, x, y, w, h })));
  assert.deepEqual(frame, { type: 'frame', id: input.requestId, text: input.title, shape: 'rectangle', fill: '#ffffff', fontSize: 36, fontWeight: 'bold',
    x: -32, y: -84 - 22, w: 1024, h: 366 + 22 }, 'la place du titre neuf, et du titre d’une zone d’avant, resté au-dessus d’elle');
  const confirmation = { ...input, previewToken: token };
  assertError(await f.cluster(f.reader, confirmation), 403, 'forbidden');
  assertError(await f.cluster({ ...f.editor, cookie: '' }, confirmation), 401, 'unauthorized');
  assert.deepEqual(await f.snapshot(), before);
  const applied = await f.cluster(f.editor, confirmation);
  assert.equal(applied.status, 201, JSON.stringify(applied.data));
  await expectBatch(watcher, f.editor, applied.data.receipt, [{ kind: 'create', object: frame },
    ...roots.map(o => update(o.id, { frameParentId: frame.id }))]);
  async function checkScene(parent) {
    const scene = await f.snapshot();
    assert.equal(scene.objects.length, before.objects.length + Number(Boolean(parent)));
    if (parent) assert.deepEqual(byId(scene, parent), { ...frame, id: parent });
    for (const original of before.objects) {
      const { frameParentId, ...rest } = byId(scene, original.id);
      const { frameParentId: previous, ...source } = original;
      assert.deepEqual(rest, source);
      assert.equal(frameParentId ?? null, previous ?? parent);
    }
  }
  await checkScene(frame.id);
  await f.restart();
  assert.deepEqual(await f.cluster(f.editor, confirmation), { status: 200, data: applied.data });
  const undo = history(editor.draftScope, input.requestId, 'undo');
  const undone = await f.cluster(f.editor, undo, { action: 'history' });
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  await checkScene(null);
  const redo = history(editor.draftScope, undo.requestId, 'redo');
  const redone = await f.cluster(f.editor, redo, { action: 'history' });
  assert.equal(redone.status, 200, JSON.stringify(redone.data));
  await checkScene(redo.requestId);
});

test('a change inside a branch invalidates preview, undo and redo, including a replacement with identical geometry', async t => {
  const f = await fixture(t, [freeFrame, nestedFrame, child, second]);
  const { draftScope } = await f.open(f.editor);
  const owner = await f.open(f.owner);
  const input = areaIntent(draftScope, [freeFrame, second]);
  const { token } = await preview(f, input);
  const rejected = async (body, action) => {
    const before = await f.snapshot();
    const records = counts(f);
    assertError(await f.cluster(f.editor, body, { action }), 409, 'note_cluster_changed');
    assert.deepEqual(await f.snapshot(), before);
    assert.deepEqual(counts(f), records);
  };
  await mutate(owner, { kind: 'delete', objectId: child.id });
  await mutate(owner, { kind: 'create', object: child });
  await rejected({ ...input, previewToken: token });
  const fresh = await preview(f, input);
  assert.equal((await f.cluster(f.editor, { ...input, previewToken: fresh.token })).status, 201);
  const undo = history(draftScope, input.requestId, 'undo');
  // The frame deletion fails after the roots were detached. The entire batch must roll back.
  await mutate(owner, { kind: 'create', object: { ...outside, frameParentId: input.requestId } });
  const protectedScene = await f.snapshot();
  assertError(await f.cluster(f.editor, history(draftScope, input.requestId, 'undo'), { action: 'history' }), 409, 'frame_has_children');
  assert.deepEqual(await f.snapshot(), protectedScene);
  await mutate(owner, { kind: 'delete', objectId: outside.id });
  await mutate(owner, update(child.id, { x: child.x + 10 }));
  await rejected(undo, 'history');
  await mutate(owner, update(child.id, { x: child.x }));
  assert.equal((await f.cluster(f.editor, undo, { action: 'history' })).status, 200);
  await mutate(owner, { kind: 'create', object: { ...outside, frameParentId: freeFrame.id } });
  await rejected(history(draftScope, undo.requestId, 'redo'), 'history');
});

test('even a sticky-only parent area is distinct from legacy previews and compact history', async t => {
  const f = await fixture(t);
  const { draftScope } = await f.open(f.editor);
  const legacy = intent(draftScope);
  const input = { ...legacy, parentArea: true };
  const { token } = await preview(f, input);
  const old = await preview(f, legacy);
  assert.ok(!Object.hasOwn(old, 'members'));
  assertError(await f.cluster(f.editor, { ...input, previewToken: old.token }), 409, 'note_cluster_changed');
  assertError(await f.cluster(f.editor, { ...legacy, previewToken: token }), 409, 'note_cluster_changed');
  assert.equal((await f.cluster(f.editor, { ...input, previewToken: token })).status, 201);
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const row = db.prepare('SELECT state FROM board_note_cluster_receipts WHERE request_id = ?').get(input.requestId);
    const state = JSON.parse(row.state);
    assert.deepEqual(state.notes, [{ id: first.id }]);
    assert.deepEqual(state.noteIds, input.noteIds);
    const legacyAnchors = [first, second].map(({ id, type, x, y, w, h }) => ({
      id, type, x, y, w, h, parentId: input.requestId, groupId: null, locked: false,
      generation: db.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(f.boardId, id).created_revision,
    }));
    assert.notEqual(state.layoutDigest, noteClusterLayoutDigest(legacyAnchors));
  } finally { db.close(); }
});

test('parent areas count all descendants and reserve one level and one object for the new frame', async t => {
  const chain = (prefix, length) => Array.from({ length }, (_, i) => ({ ...freeFrame, id: prefix + i,
    ...(i && { frameParentId: prefix + (i - 1) }) }));
  const full = chain('niveau-', 12);
  const deep = chain('profondeur-', 13);
  const children = Array.from({ length: 186 }, (_, i) => sticky('objet-' + i, 50, { frameParentId: full[0].id }));
  const f = await fixture(t, [...full, ...children, ...deep, second, outside]);
  const { draftScope } = await f.open(f.editor);
  const before = await f.snapshot();
  for (const [objects, code] of [[[deep[0], second], 'frame_hierarchy_depth'], [[full[0], second, outside], 'frame_hierarchy_limit']]) {
    assertError(await f.cluster(f.editor, areaIntent(draftScope, objects), { action: 'preview' }), 409, code);
  }
  assert.deepEqual(await f.snapshot(), before);
  const input = areaIntent(draftScope, [full[0], second]);
  const { token } = await preview(f, input);
  const result = await f.cluster(f.editor, { ...input, previewToken: token });
  assert.equal(result.status, 201, JSON.stringify(result.data));
  assert.equal(result.data.receipt.lastRevision, before.revision + 3);
  const undo = history(draftScope, input.requestId, 'undo');
  assert.equal((await f.cluster(f.editor, undo, { action: 'history' })).status, 200);
});

test('a selection taken from an area joins the new one, and undo gives each object back to its own area', async t => {
  const held = { ...first, frameParentId: freeFrame.id };
  const nestedNote = { ...second, frameParentId: nestedFrame.id };
  const f = await fixture(t, [freeFrame, nestedFrame, held, nestedNote, outside]);
  const { draftScope } = await f.open(f.editor);
  const parents = async () => Object.fromEntries((await f.snapshot()).objects.map(object => [object.id, object.frameParentId ?? null]));
  const before = await parents();
  for (const parentArea of [false, true]) {
    const roots = [held, nestedNote, outside];
    const input = parentArea ? areaIntent(draftScope, roots) : { ...intent(draftScope), noteIds: roots.map(({ id }) => id) };
    const { token } = await preview(f, input);
    const applied = await f.cluster(f.editor, { ...input, previewToken: token });
    assert.equal(applied.status, 201, JSON.stringify(applied.data));
    assert.deepEqual(await parents(), { ...before, [input.requestId]: null, ...Object.fromEntries(roots.map(({ id }) => [id, input.requestId])) });
    const history = (direction, previousRequestId) => ({ draftScope, requestId: randomUUID(), previousRequestId, direction });
    const undo = history('undo', input.requestId);
    assert.equal((await f.cluster(f.editor, undo, { action: 'history' })).status, 200);
    assert.deepEqual(await parents(), before);
    const redo = history('redo', undo.requestId);
    assert.equal((await f.cluster(f.editor, redo, { action: 'history' })).status, 200);
    assert.equal((await parents())[held.id], redo.requestId);
    assert.equal((await f.cluster(f.editor, history('undo', redo.requestId), { action: 'history' })).status, 200);
    assert.deepEqual(await parents(), before);
  }
  const overlap = await f.cluster(f.editor, areaIntent(draftScope, [freeFrame, held]), { action: 'preview' });
  assertError(overlap, 409, 'note_cluster_changed');
});

test('parent area preview checks unsupported roots, locked descendants, private preparations and grids', async t => {
  const [grouped, mate] = ['groupe', 'voisin'].map(id => sticky(id, 60, { groupId: 'objets' }));
  const bad = [sticky('invisible', 30, { opacity: 0 }),
    sticky('carte', 90, { type: 'rect', mindMapParentId: null }), sticky('trait', 120, { type: 'line' })];
  const rotated = sticky('rotation', 90, { rotationActive: true, rotation: 15 });
  const prepared = { ...freeFrame, id: 'atelier' };
  const f = await fixture(t, [...bad, grouped, mate, rotated, freeFrame, nestedFrame, { ...child, locked: true }, first, second, prepared]);
  const { draftScope } = await f.open(f.editor);
  const owner = await f.call(f.owner, '');
  const headers = { 'X-Canevif-Account': f.owner.id };
  const stage = await f.call(f.owner, '/frame-stages/' + prepared.id, { headers });
  const saved = await f.call(f.owner, '/frame-stages/' + prepared.id, { method: 'PUT', headers,
    body: { draftScope: owner.data.draftScope, frameRevision: stage.data.frameRevision, expectedVersion: null, notes: ['À venir'] } });
  assert.equal(saved.status, 200);
  const grid = await f.call(f.owner, '/grid-areas', { method: 'POST', headers,
    body: { id: randomUUID(), draftScope: owner.data.draftScope, observedRevision: owner.data.revision,
      areas: [{ id: 'grille', expected: null, next: { x: 0, y: 0, w: 240, text: 'Grille', noteIds: [first.id] } }],
      notes: [{ id: first.id, expected: { x: first.x, y: first.y, w: first.w, h: first.h, parentId: null } }] } });
  assert.equal(grid.status, 200, JSON.stringify(grid.data));
  const linked = await f.call(f.owner, '/synced-copies', { method: 'POST', headers,
    body: { id: randomUUID(), draftScope: owner.data.draftScope, sourceBoardId: f.boardId, sourceObjectId: second.id, x: 25, y: 30 } });
  assert.equal(linked.status, 201, JSON.stringify(linked.data));
  const before = await f.snapshot();
  const tryRoot = object => f.cluster(f.editor, areaIntent(draftScope, [second, object]), { action: 'preview' });
  for (const object of bad) assertError(await tryRoot(object), 400, 'invalid_request');
  assertError(await tryRoot(grouped), 409, 'frame_layout_changed');
  assertError(await tryRoot(first), 409, 'grid_area_managed');
  assertError(await tryRoot(rotated), 409, 'note_cluster_changed');
  assertError(await tryRoot(freeFrame), 409, 'object_locked');
  assertError(await tryRoot(prepared), 409, 'frame_stage_protected');
  assertError(await tryRoot({ id: 'grille' }), 409, 'grid_area_managed');
  assertError(await tryRoot({ id: linked.data.copyId }), 409, 'synced_copy_read_only');
  assert.deepEqual(await f.snapshot(), before);
});

test('a canvas reduction or a private round blocks both fresh and pending parent areas', async t => {
  const f = await fixture(t);
  const editor = await f.open(f.editor);
  const owner = await f.open(f.owner);
  const input = areaIntent(editor.draftScope, [first, second]);
  const { token } = await preview(f, input);
  const headers = { 'X-Canevif-Account': f.owner.id };
  const resize = (expectedVersion, bounds) => f.call(f.owner, '/appearance/canvas-bounds',
    { method: 'PATCH', headers, body: { draftScope: owner.draftScope, expectedVersion, bounds } });
  const blocked = async code => {
    const before = await f.snapshot();
    assertError(await f.cluster(f.editor, input, { action: 'preview' }), 409, code);
    assertError(await f.cluster(f.editor, { ...input, previewToken: token }), 409, code);
    assert.deepEqual(await f.snapshot(), before);
  };
  assert.equal((await resize(0, { width: 1000, height: 600 })).status, 200);
  await blocked('parent_area_out_of_bounds');
  assert.equal((await resize(1, null)).status, 200);
  const round = await f.call(f.owner, '/private-workshop', { method: 'POST', headers,
    body: { action: 'start', anonymous: true, allowOthersToClose: false } });
  assert.equal(round.status, 200);
  await blocked('frame_drop_private_workshop');
});

test('area history preserves shared presentations and breakout rooms while existing receipts remain replayable', async t => {
  const frames = [freeFrame, { ...freeFrame, id: 'suivant', x: 400 }];
  const f = await fixture(t, [...frames, first, second]);
  const owner = await f.open(f.owner);
  const { draftScope } = await f.open(f.editor);
  const input = areaIntent(draftScope, frames);
  const apply = { ...input, previewToken: (await preview(f, input)).token };
  const applied = await f.cluster(f.editor, apply);
  assert.equal(applied.status, 201);
  const change = command => f.cluster(f.editor, command, { action: 'history' });
  const undo = history(draftScope, input.requestId, 'undo');
  owner.live.send({ type: 'shared-presentation-start', draftScope: owner.draftScope });
  const { presentation } = await owner.live.next(event => event.type === 'shared-presentation' && event.presentation?.frameId === input.requestId);
  assertError(await change(undo), 409, 'parent_area_workshop');
  owner.live.send({ type: 'shared-presentation-stop', draftScope: owner.draftScope, id: presentation.id });
  await owner.live.next(event => event.type === 'shared-presentation' && event.presentation === null);
  const undone = await change(undo);
  assert.equal(undone.status, 200);
  const redo = history(draftScope, undo.requestId, 'redo');
  const pending = areaIntent(draftScope, frames);
  const { token } = await preview(f, pending);
  const before = await f.snapshot();
  const rooms = frames.map(({ id }) => ({ frameId: id, name: id }));
  owner.live.send({ type: 'breakout-start', draftScope: owner.draftScope, rooms, assignments: [] });
  const active = event => event.type === 'breakout-state' && event.session;
  const { session } = await owner.live.next(active);
  assertError(await change(redo), 409, 'parent_area_workshop');
  assertError(await f.cluster(f.editor, pending, { action: 'preview' }), 409, 'parent_area_workshop');
  assertError(await f.cluster(f.editor, { ...pending, previewToken: token }), 409, 'parent_area_workshop');
  assert.deepEqual((await f.cluster(f.editor, apply)).data, applied.data);
  assert.deepEqual(await change(undo), undone);
  await preview(f, intent(draftScope));
  assert.deepEqual(await f.snapshot(), before);
  const observer = await f.open(f.editor);
  assert.equal((await observer.live.next(active)).session.id, session.id);
});

test('undo preserves a parent area another editor omitted from the presentation', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const { draftScope } = await f.open(f.editor);
  const input = areaIntent(draftScope, [first, second]);
  const { frame, token } = await preview(f, input);
  assert.equal((await f.cluster(f.editor, { ...input, previewToken: token })).status, 201);
  const read = async () => (await f.call(f.owner, '/presentation-sequence')).data.sequence;
  const current = await read();
  const change = (expectedVersion, omitted) => f.call(f.owner, '/presentation-sequence', { method: 'PATCH',
    body: { expectedVersion, draftScope: owner.draftScope, frames: [{ id: frame.id, omitted }] } });
  const saved = await change(current.version, true);
  assert.equal(saved.status, 200);
  const before = await f.snapshot();
  const undo = () => f.cluster(f.editor, history(draftScope, input.requestId, 'undo'), { action: 'history' });
  assertError(await undo(), 409, 'note_cluster_referenced');
  assert.deepEqual(await read(), saved.data.sequence);
  assert.deepEqual(await f.snapshot(), before);
  assert.equal((await change(saved.data.sequence.version, false)).status, 200);
  assert.equal((await undo()).status, 200);
});

test('undo of a newly created area waits for removal of its outline pin', async t => {
  const f = await fixture(t);
  await f.animate(f.editor);
  const { draftScope } = await f.open(f.editor);
  const input = areaIntent(draftScope, [first, second]);
  const { frame, token } = await preview(f, input);
  assert.equal((await f.cluster(f.editor, { ...input, previewToken: token })).status, 201);
  const before = await f.snapshot();
  const headers = { 'X-Canevif-Account': f.editor.id, 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' };
  const path = '/presentation-outline';
  const edit = (action, expectedVersion) => f.call(f.editor, path, { method: 'PATCH', headers, body: {
    action, expectedVersion, observedRevision: before.revision, draftScope, objectId: frame.id, ...(action === 'add' && { kind: 'frame' }),
  } });
  const initial = await f.call(f.editor, path, { headers });
  const added = await edit('add', initial.data.outline.version);
  assert.equal(added.status, 200);
  const undo = () => f.cluster(f.editor, history(draftScope, input.requestId, 'undo'), { action: 'history' });
  assertError(await undo(), 409, 'note_cluster_referenced');
  assert.deepEqual(await f.snapshot(), before);
  assert.deepEqual((await f.call(f.editor, path, { headers })).data, added.data);
  assert.equal((await edit('remove', added.data.outline.version)).status, 200);
  assert.equal((await undo()).status, 200);
});
