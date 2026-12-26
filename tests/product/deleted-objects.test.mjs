import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { operationInput } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const halfHour = 30 * 60 * 1000;
const initialTime = Date.UTC(2027, 3, 10, 12, 13, 14, 567);
const pathOf = id => `/api/boards/${id}`;
const note = (id, text = 'Note récupérable') => ({ id, x: 11, y: 21, w: 140, h: 80, type: 'sticky', text });

async function fixture(t, limits) {
  const database = await temporaryDatabase();
  const sockets = [];
  const connections = [];
  let time = initialTime;
  const deletedObjectOptions = { now: () => time, limits };
  let app = await startServer(database.path, { deletedObjectOptions });
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    for (const db of connections) db.close();
    await database.close();
  });
  const [owner, editor, viewer] = await Promise.all(['Aline', 'Nour', 'Maud'].map(name => account(app.url, name)));
  const call = (member, path, method = 'GET', body) => request(app.url, path, { cookie: member.cookie, method, body });
  async function create(name, objects) {
    const response = await call(owner, '/api/boards/import', 'POST', { name, objects });
    assert.equal(response.status, 201);
    return response.data.board;
  }
  async function open(board, user = owner) {
    const live = connectBoard(app.url, board.id, user.cookie);
    sockets.push(live);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    return { live, snapshot };
  }
  async function grant(board, user, role) {
    assert.equal((await call(owner, `${pathOf(board.id)}/share`, 'POST', { email: user.email, role })).status, 200);
  }
  return {
    owner, editor, viewer, create, open, call, grant,
    advance(ms) { time += ms; },
    history(board, user = owner, filter = '') { return call(user, `${pathOf(board.id)}/history${filter}`); },
    restore(board, revision, draftScope, user = owner, operationId = randomUUID()) {
      return call(user, `${pathOf(board.id)}/history/${revision}`, 'POST', { operationId, draftScope });
    },
    database() {
      const db = new DatabaseSync(database.path);
      connections.push(db);
      return db;
    },
    prune() {
      const store = createStore(database.path, undefined, undefined, deletedObjectOptions);
      try { store.pruneDeletedObjects(); } finally { store.close(); }
    },
    async restart() {
      await Promise.all(sockets.map(socket => socket.close()));
      await app.close();
      app = await startServer(database.path, { deletedObjectOptions });
    },
  };
}

async function edit(live, operation) {
  const op = { id: randomUUID(), ...operation };
  live.send({ type: 'op', op });
  return live.next(message => message.type === 'op' && message.op.id === op.id);
}

test('generation guard accepts only nonnegative safe delete preconditions', () => {
  const plain = { id: 'plain', kind: 'delete', objectId: 'asset' };
  assert.deepEqual(operationInput(plain), plain);
  for (const expectedCreatedRevision of [0, 12, Number.MAX_SAFE_INTEGER]) {
    assert.deepEqual(operationInput({ ...plain, expectedCreatedRevision }), { ...plain, expectedCreatedRevision });
  }
  for (const expectedCreatedRevision of [-1, 2.5, null, '2', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => operationInput({ ...plain, expectedCreatedRevision }), { code: 'invalid_request' });
  }
  assert.throws(() => operationInput({ id: 'create', kind: 'create', object: note('asset'), expectedCreatedRevision: 0 }), { code: 'invalid_request' });
  assert.throws(() => operationInput({ id: 'update', kind: 'update', objectId: 'asset', patch: { x: 1 }, expectedCreatedRevision: 1 }), { code: 'invalid_request' });
});

test('generation guard rejects stale recovery undo after another recovery and persists the refusal through restart', { timeout: 15_000 }, async (t) => {
  const { owner, editor, create, open, grant, restore, restart, call } = await fixture(t);
  const board = await create('Récupérations successives', [note('asset')]);
  await grant(board, editor, 'editor');
  const [{ live: first, snapshot: firstSnapshot }, { live: second, snapshot: secondSnapshot }] = await Promise.all([open(board), open(board, editor)]);
  const removed = await edit(first, { kind: 'delete', objectId: 'asset' });
  const firstRecovery = await restore(board, removed.revision, firstSnapshot.draftScope);
  assert.equal(firstRecovery.status, 200);
  assert.equal(firstRecovery.data.revision, 2);

  const removedAgain = await edit(second, { kind: 'delete', objectId: 'asset' });
  const secondRecovery = await restore(board, removedAgain.revision, secondSnapshot.draftScope, editor);
  assert.equal(secondRecovery.status, 200);
  assert.equal(secondRecovery.data.revision, 4);
  const stale = { id: randomUUID(), kind: 'delete', objectId: 'asset', expectedCreatedRevision: firstRecovery.data.revision };
  first.send({ type: 'op', op: stale });
  const refusal = await first.next(message => message.type === 'error' && message.opId === stale.id);
  assert.equal(refusal.code, 'object_replaced');
  let current = (await call(owner, pathOf(board.id))).data;
  assert.equal(current.revision, 4);
  assert.equal(current.objects[0].id, 'asset');

  await restart();
  const { live: connected } = await open(board);
  const nowApplicable = { ...stale, expectedCreatedRevision: 4 };
  connected.send({ type: 'op', op: nowApplicable });
  assert.deepEqual(await connected.next(message => message.type === 'error' && message.opId === stale.id), refusal);
  const accepted = await edit(connected, { kind: 'delete', objectId: 'asset', expectedCreatedRevision: 4 });
  assert.equal(accepted.revision, 5);
  assert.equal(Object.hasOwn(accepted.op, 'expectedCreatedRevision'), false);
  connected.send({ type: 'op', op: { ...accepted.op, expectedCreatedRevision: 4 } });
  assert.equal((await connected.next(message => message.type === 'ack' && message.opId === accepted.op.id)).revision, 5);
  current = (await call(owner, pathOf(board.id))).data;
  assert.equal(current.revision, 5);
  assert.deepEqual(current.objects, []);
});

test('restoring an imported object reuses its identity, preserves attachments, and gives an idempotent ordered commit', { timeout: 15_000 }, async (t) => {
  const { owner, editor, viewer, create, open, call, grant, history, restore, restart } = await fixture(t);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvyoAAAAASUVORK5CYII=', 'base64');
  const url = `data:image/png;base64,${Buffer.concat([png, Buffer.alloc(500 * 1024)]).toString('base64')}`;
  const image = { id: 'asset', type: 'image', url, x: 30, y: 20, w: 120, h: 75, linkUrl: 'https://documentation.example.test/guide' };
  const nearby = note('nearby');
  const board = await create('Contenu récupérable', [image, nearby]);
  const path = pathOf(board.id);
  await grant(board, editor, 'editor');
  await grant(board, viewer, 'viewer');
  const [{ live: host, snapshot: initial }, { live: writer, snapshot: editorView }, { live: observer }] = await Promise.all([
    open(board), open(board, editor), open(board, viewer),
  ]);
  const comment = (await call(viewer, `${path}/comments`, 'POST', { objectId: image.id, text: 'Observation' }));
  assert.equal(comment.status, 403);
  const attached = (await call(editor, `${path}/comments`, 'POST', { objectId: image.id, text: 'Observation conservée' })).data.comment;
  assert.ok(attached);
  const deletion = await edit(writer, { kind: 'delete', objectId: image.id });
  assert.equal(deletion.revision, 1);
  const ownerHistory = (await history(board)).data.history;
  assert.deepEqual(ownerHistory.map(({ revision, kind, objectId, restorable }) => ({ revision, kind, objectId, restorable })), [
    { revision: 1, kind: 'delete', objectId: image.id, restorable: true },
  ]);
  assert.ok(!JSON.stringify(ownerHistory).includes('documentation.example.test'));
  assert.equal((await history(board, viewer)).data.history[0].restorable, undefined);
  assert.equal((await history(board, viewer, '?kind=deleted')).status, 403);
  assert.equal((await history(board, editor, '?kind=deleted')).data.history[0].restorable, true);
  assert.equal((await restore(board, 1, initial.draftScope, viewer)).status, 403);
  assert.equal((await restore(board, 1, initial.draftScope, editor)).data.code, 'write_scope_changed');
  assert.equal((await restore(board, 0, initial.draftScope)).status, 400);
  assert.equal((await history(board, owner, '?kind=deleted&kind=deleted')).status, 400);
  await edit(host, { kind: 'update', objectId: nearby.id, patch: { x: 70 } });

  const operationId = randomUUID();
  const [first, parallel] = await Promise.all([
    restore(board, 1, editorView.draftScope, editor, operationId), restore(board, 1, editorView.draftScope, editor, operationId),
  ]);
  assert.equal(first.status, 200);
  assert.deepEqual(parallel, first);
  assert.deepEqual(first.data, { op: { id: operationId, kind: 'create', object: image }, revision: 3, userId: editor.id });
  assert.deepEqual(await observer.next(message => message.type === 'op' && message.op.id === operationId), { type: 'op', ...first.data });
  const updated = (await call(viewer, path)).data;
  assert.equal(updated.revision, 3);
  assert.equal(updated.objects.find(object => object.id === nearby.id).x, 70);
  // Le fil a quitté l’image supprimée, puis l’a retrouvée : deux changements de place, rien d’autre.
  assert.deepEqual(updated.comments, [{ ...attached, version: attached.version + 2 }]);
  const after = (await history(board, viewer)).data.history;
  assert.equal(after[0].restoredFromRevision, 1);
  assert.equal(after.find(entry => entry.revision === 1).restorable, undefined);
  assert.deepEqual((await history(board, editor, '?kind=deleted')).data.history, []);

  const again = await edit(host, { kind: 'delete', objectId: image.id });
  assert.equal(again.revision, 4);
  await restart();
  assert.deepEqual(await restore(board, 1, editorView.draftScope, editor, operationId), first);
  assert.equal((await restore(board, 1, initial.draftScope)).data.code, 'object_restore_unavailable');
  assert.equal((await restore(board, 4, editorView.draftScope, editor, operationId)).data.code, 'operation_id_conflict');
  assert.deepEqual((await history(board, editor, '?kind=deleted')).data.history.map(entry => entry.revision), [4]);
  const { live: reopened } = await open(board);
  await edit(reopened, { kind: 'create', object: image });
  assert.equal((await restore(board, 4, initial.draftScope)).data.code, 'object_restore_unavailable');
  assert.equal((await call(owner, path)).data.revision, 5);
});

test('recovery stays listed beyond ordinary activity and expires exactly 30 minutes after deletion', { timeout: 15_000 }, async (t) => {
  const { owner, create, open, history, restore, advance, database, prune } = await fixture(t);
  const board = await create('Atelier chargé', [note('to-delete'), note('active')]);
  const { live, snapshot } = await open(board);
  await edit(live, { kind: 'delete', objectId: 'to-delete' });
  for (let x = 20; x < 120; x++) await edit(live, { kind: 'update', objectId: 'active', patch: { x } });
  assert.equal((await history(board)).data.history.some(entry => entry.revision === 1), false);
  advance(halfHour - 1);
  assert.deepEqual((await history(board, owner, '?kind=deleted')).data.history.map(entry => entry.revision), [1]);
  advance(1);
  assert.deepEqual((await history(board, owner, '?kind=deleted')).data.history, []);
  assert.equal((await restore(board, 1, snapshot.draftScope)).data.code, 'object_restore_unavailable');
  prune();
  const db = database();
  assert.deepEqual({ ...db.prepare('SELECT item_count, bytes FROM board_object_recovery_totals').get() }, { item_count: 0, bytes: 0 });
  assert.equal(db.prepare('SELECT deleted FROM board_objects WHERE board_id = ? AND id = ?').get(board.id, 'to-delete').deleted, 1);
});

test('recovery quotas exclude old and oversized preimages and journal failure rolls back restoration', { timeout: 15_000 }, async (t) => {
  const limits = { boardCount: 2, boardBytes: 300, totalCount: 3, totalBytes: 400 };
  const { owner, create, open, history, restore, database, call } = await fixture(t, limits);
  const board = await create('Quota par tableau', ['a', 'b', 'c'].map(id => note(id)));
  const other = await create('Quota commun', [note('d'), note('e'), note('oversize', 'x'.repeat(500))]);
  const { live, snapshot } = await open(board);
  for (const objectId of ['a', 'b', 'c']) await edit(live, { kind: 'delete', objectId });
  assert.deepEqual((await history(board, owner, '?kind=deleted')).data.history.map(entry => entry.objectId), ['c', 'b']);
  const { live: second, snapshot: scope } = await open(other);
  for (const objectId of ['d', 'e', 'oversize']) await edit(second, { kind: 'delete', objectId });
  assert.deepEqual((await history(other, owner, '?kind=deleted')).data.history.map(entry => entry.objectId), ['e', 'd']);
  assert.equal((await restore(other, 3, scope.draftScope)).status, 404);
  assert.deepEqual((await history(board, owner, '?kind=deleted')).data.history.map(entry => entry.objectId), ['c']);

  const sql = database();
  const usage = () => ({ ...sql.prepare('SELECT item_count, bytes FROM board_object_recovery_totals').get() });
  const before = usage();
  assert.equal(before.item_count, 3);
  assert.ok(before.bytes <= limits.totalBytes);
  sql.exec(`CREATE TRIGGER fail_recovery_journal BEFORE INSERT ON board_operations WHEN NEW.payload LIKE '%"restoredFromRevision":%'
    BEGIN SELECT RAISE(ABORT, 'Synthetic recovery journal failure'); END;`);
  const id = randomUUID();
  assert.equal((await restore(board, 3, snapshot.draftScope, owner, id)).status, 500);
  assert.deepEqual(usage(), before);
  assert.equal((await call(owner, pathOf(board.id))).data.revision, 3);
  assert.deepEqual((await history(board, owner, '?kind=deleted')).data.history.map(entry => entry.objectId), ['c']);
  sql.exec('DROP TRIGGER fail_recovery_journal;');
  const restored = await restore(board, 3, snapshot.draftScope, owner, id);
  assert.equal(restored.status, 200);
  assert.equal(restored.data.revision, 4);
  assert.equal(usage().item_count, 2);
});

test('mind map parent recovery is explicit and archive recovery discards deleted object preimages', { timeout: 15_000 }, async (t) => {
  const { owner, create, open, history, restore, call, database } = await fixture(t);
  const parent = { ...note('parent'), type: 'rect', mindMapParentId: null };
  const child = { ...note('child'), type: 'rect', mindMapParentId: parent.id };
  const board = await create('Carte récupérée', [parent, child]);
  const path = pathOf(board.id);
  const { live, snapshot } = await open(board);
  await edit(live, { kind: 'delete', objectId: child.id });
  await edit(live, { kind: 'delete', objectId: parent.id });
  const id = randomUUID();
  assert.equal((await restore(board, 1, snapshot.draftScope, owner, id)).data.code, 'restore_dependency_missing');
  assert.equal((await restore(board, 2, snapshot.draftScope)).status, 200);
  assert.equal((await restore(board, 1, snapshot.draftScope, owner, id)).data.op.object.mindMapParentId, parent.id);
  const removed = await edit(live, { kind: 'delete', objectId: child.id });
  assert.equal((await history(board, owner, '?kind=deleted')).data.history[0].revision, removed.revision);
  assert.equal((await call(owner, path, 'DELETE')).status, 200);
  assert.equal(database().prepare('SELECT COUNT(*) AS count FROM board_object_preimages WHERE board_id = ?').get(board.id).count, 0);
  assert.equal((await call(owner, `${path}/restore`, 'POST')).status, 200);
  const recovered = (await call(owner, path)).data;
  assert.notEqual(recovered.draftScope, snapshot.draftScope);
  assert.deepEqual(recovered.objects, [parent]);
  assert.deepEqual((await history(board, owner, '?kind=deleted')).data.history, []);
  assert.equal((await restore(board, removed.revision, recovered.draftScope)).data.code, 'object_restore_unavailable');
});

test('recovered cards omit prior assignments and the original author of a published anonymous note stays masked', { timeout: 15_000 }, async (t) => {
  const { owner, editor, viewer, create, open, grant, history, restore, call, database } = await fixture(t);
  const card = { ...note('card'), type: 'card', cardStatus: 'doing' };
  const board = await create('Atelier confidentiel', [card]);
  const path = pathOf(board.id);
  await grant(board, editor, 'editor');
  await grant(board, viewer, 'viewer');
  const { live, snapshot } = await open(board);
  await edit(live, { kind: 'update', objectId: card.id, patch: { cardAssigneeId: editor.id } });
  const deleted = await edit(live, { kind: 'delete', objectId: card.id });
  const sql = database();
  const preimage = sql.prepare('SELECT payload FROM board_object_preimages WHERE board_id = ? AND delete_revision = ?').get(board.id, deleted.revision);
  assert.equal(Object.hasOwn(JSON.parse(preimage.payload), 'cardAssigneeId'), false);
  const restored = (await restore(board, deleted.revision, snapshot.draftScope)).data.op.object;
  assert.deepEqual(restored, card);
  assert.equal((await call(viewer, path)).data.objects.find(object => object.id === card.id).cardAssigneeId, undefined);

  const workshop = `${path}/private-workshop`;
  const started = await call(owner, workshop, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  const { id: roundId } = started.data.round;
  const text = 'Contribution publiée sans nom';
  assert.equal((await call(editor, workshop, 'POST', { action: 'save-note', roundId, noteId: 'draft', text, x: 0, y: 0 })).status, 200);
  assert.equal((await call(owner, workshop, 'POST', { action: 'close', roundId })).status, 200);
  const published = (await call(viewer, path)).data.objects.find(object => object.text === text);
  assert.ok(published);
  const original = (await history(board, viewer)).data.history.find(entry => entry.kind === 'create' && entry.objectId === published.id);
  assert.notEqual(original.userId, editor.id);
  const removed = await edit(live, { kind: 'delete', objectId: published.id });
  const recovery = await restore(board, removed.revision, snapshot.draftScope);
  assert.equal(recovery.data.userId, owner.id);
  assert.equal(recovery.data.op.object.text, text);
  assert.deepEqual((await history(board, viewer)).data.history.find(entry => entry.revision === original.revision), original);
});

test('the activity log reads a whole board page by page and names what was removed, never its text', { timeout: 20_000 }, async t => {
  const { owner, viewer, create, open, grant, history, call } = await fixture(t);
  const board = await create('Long journal', [note('ancre'), { id: 'noeud', type: 'rect', shape: 'rounded-rectangle', x: 400, y: 0, w: 120, h: 50, text: 'Branche', mindMapParentId: null }]);
  await grant(board, viewer, 'viewer');
  const { live } = await open(board);
  for (let index = 0; index < 102; index++) await edit(live, { kind: 'update', objectId: 'ancre', patch: { x: index } });
  await edit(live, { kind: 'create', object: note('ajout', 'Texte ajouté') });
  await edit(live, { kind: 'delete', objectId: 'ajout' });
  await edit(live, { kind: 'delete', objectId: 'noeud' });

  const first = (await history(board, viewer)).data;
  assert.equal(first.history.length, 100);
  assert.equal(first.more, true);
  assert.deepEqual(first.history.slice(0, 4).map(({ kind, object }) => [kind, object]), [
    ['delete', { type: 'rect', shape: 'rounded-rectangle', mindMap: true }], ['delete', { type: 'sticky' }],
    ['create', { type: 'sticky' }], ['update', undefined],
  ]);
  assert.doesNotMatch(JSON.stringify(first), /Texte ajouté|Branche/u);
  const rest = (await history(board, viewer, `?before=${first.history.at(-1).revision}`)).data;
  assert.equal(rest.more, undefined);
  assert.deepEqual([...first.history, ...rest.history].map(({ revision }) => revision), Array.from({ length: 105 }, (_, index) => 105 - index));

  for (const query of ['?before=0', '?before=-1', '?before=abc', '?before=1&before=2', '?kind=deleted&before=5', '?before=99999999999999999']) {
    assert.equal((await history(board, owner, query)).status, 400, query);
  }
  const outsider = await create('Autre tableau', []);
  assert.equal((await call(viewer, `${pathOf(outsider.id)}/history?before=5`)).status, 404);
});
