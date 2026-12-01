import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const object = (extra = {}) => ({ id: randomUUID(), type: 'rect', x: 0, y: 0, w: 20, h: 20, ...extra });

function operation(socket, op, draftScope) {
  socket.send({ type: 'op', op, draftScope });
  return socket.next(message => message.type === 'op' && message.op.id === op.id || message.type === 'error' && message.opId === op.id);
}

function batchError(socket, batch) {
  socket.send(batch);
  return socket.next(message => message.type === 'batch-error' && message.id === batch.id);
}

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { secureCookies: false });
  const sockets = [];
  const closeSockets = () => Promise.all(sockets.splice(0).map(socket => socket.close()));
  t.after(async () => { await closeSockets(); await app.close(); await database.close(); });
  const [owner, editor, reader] = await Promise.all(['Lou', 'Camille', 'Nour'].map(name => account(app.url, name)));
  const send = (endpoint, method = 'GET', body, user = owner) => request(app.url, endpoint, { cookie: user.cookie, method, body });
  const created = await send('/api/boards/import', 'POST', { name: 'Brouillons de recette', objects });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const path = `/api/boards/${boardId}`;
  const grant = (user, role) => send(`${path}/share`, 'POST', { email: user.email, role });
  assert.equal((await grant(editor, 'editor')).status, 200);
  assert.equal((await grant(reader, 'viewer')).status, 200);
  async function open(user) {
    const live = connectBoard(app.url, boardId, user.cookie);
    sockets.push(live);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    return { live, snapshot };
  }
  async function restart(beforeStartup) {
    await closeSockets();
    await app.close();
    beforeStartup?.();
    app = await startServer(database.path, { secureCookies: false });
  }
  return { database, owner, editor, reader, path, send, grant, open, restart };
}

test('a definitive single or atomic refusal survives target changes and restart', { timeout: 15_000 }, async (t) => {
  const first = object();
  const locked = object({ locked: true });
  const absent = object();
  const { owner, editor, path, send, open, restart } = await fixture(t, [first, locked]);
  const host = await open(owner);
  const contributor = await open(editor);
  const scope = contributor.snapshot.draftScope;
  const missing = update(absent.id, { x: 88 });
  const rejectedBatch = {
    type: 'op-batch', id: randomUUID(), draftScope: scope,
    operations: [update(first.id, { x: 21 }), update(locked.id, { x: 22 })],
  };
  assert.equal((await operation(contributor.live, missing, scope)).code, 'object_not_found');
  assert.equal((await batchError(contributor.live, rejectedBatch)).code, 'object_locked');
  assert.deepEqual((await send(path)).data.objects, [first, locked]);
  assert.equal((await send(path)).data.revision, 0);

  assert.equal((await operation(host.live, { id: randomUUID(), kind: 'create', object: absent }, host.snapshot.draftScope)).type, 'op');
  assert.equal((await operation(host.live, update(locked.id, { locked: false }), host.snapshot.draftScope)).type, 'op');
  await restart();
  const reconnected = await open(editor);
  assert.equal(reconnected.snapshot.draftScope, scope);
  assert.equal((await operation(reconnected.live, missing, scope)).code, 'object_not_found');
  assert.equal((await batchError(reconnected.live, rejectedBatch)).code, 'object_locked');
  assert.equal((await operation(reconnected.live, rejectedBatch.operations[0], scope)).code, 'object_locked');
  assert.deepEqual((await send(path)).data.objects, [first, { ...locked, locked: false }, absent]);
  assert.equal((await send(path)).data.revision, 2);

  const otherAuthor = await open(owner);
  assert.equal((await operation(otherAuthor.live, missing, otherAuthor.snapshot.draftScope)).type, 'op');
  assert.equal((await operation(reconnected.live, update(first.id, { x: 99 }), scope)).type, 'op');
});

test('an editable scope is private and invalidates old envelopes after a role break', { timeout: 15_000 }, async (t) => {
  const item = object();
  const { database, editor, reader, path, send, grant, open, restart } = await fixture(t, [item]);
  await restart(() => {
    const legacy = new DatabaseSync(database.path);
    try { legacy.exec('DROP TABLE board_operation_rejections; DROP TABLE board_draft_scopes;'); }
    finally { legacy.close(); }
  });
  const own = (await send(path)).data;
  const editorView = await open(editor);
  const readerView = await open(reader);
  const firstScope = editorView.snapshot.draftScope;
  assert.match(firstScope, /^[a-f0-9]{32}$/);
  assert.notEqual(firstScope, own.draftScope);
  assert.equal(readerView.snapshot.draftScope, undefined);
  assert.equal(own.members.some(member => Object.hasOwn(member, 'draftScope')), false);

  assert.equal((await grant(editor, 'editor')).status, 200);
  assert.equal((await editorView.live.next(message => message.type === 'members')).draftScope, firstScope);
  assert.equal((await grant(editor, 'viewer')).status, 200);
  const downgraded = await editorView.live.next(message => message.type === 'snapshot' && message.board.role === 'viewer');
  assert.equal(downgraded.draftScope, undefined);
  assert.equal((await send(path, 'GET', undefined, editor)).data.draftScope, undefined);

  assert.equal((await grant(editor, 'editor')).status, 200);
  const renewed = await editorView.live.next(message => message.type === 'snapshot' && message.board.role === 'editor' && message.draftScope !== firstScope);
  assert.ok(renewed.draftScope);
  assert.equal((await editorView.live.next(message => message.type === 'members' && message.draftScope === renewed.draftScope)).draftScope, renewed.draftScope);
  assert.equal((await operation(editorView.live, update(item.id, { x: 13 }), firstScope)).code, 'write_scope_changed');
  const staleBatch = { type: 'op-batch', id: randomUUID(), draftScope: firstScope, operations: [update(item.id, { y: 14 })] };
  assert.equal((await batchError(editorView.live, staleBatch)).code, 'write_scope_changed');
  assert.deepEqual((await send(path)).data.objects, [item]);

  const closed = once(editorView.live.socket, 'close');
  assert.equal((await send(`${path}/share?email=${encodeURIComponent(editor.email)}`, 'DELETE')).status, 200);
  await closed;
  assert.equal((await grant(editor, 'editor')).status, 200);
  const regranted = await open(editor);
  assert.notEqual(regranted.snapshot.draftScope, renewed.draftScope);
  assert.equal((await operation(regranted.live, update(item.id, { x: 39 }), renewed.draftScope)).code, 'write_scope_changed');
  assert.equal((await operation(regranted.live, update(item.id, { x: 40 }), regranted.snapshot.draftScope)).type, 'op');
});

test('failure to store a terminal rejection rolls back and reports a transient error', { timeout: 15_000 }, async (t) => {
  const first = object();
  const locked = object({ locked: true });
  const { database, owner, path, send, open } = await fixture(t, [first, locked]);
  const host = await open(owner);
  const scope = host.snapshot.draftScope;
  const batch = { type: 'op-batch', id: randomUUID(), draftScope: scope, operations: [update(first.id, { x: 10 }), update(locked.id, { x: 20 })] };
  const fault = new DatabaseSync(database.path);
  try {
    fault.exec(`CREATE TRIGGER test_rejection_failure BEFORE INSERT ON board_operation_rejections
      BEGIN SELECT RAISE(ABORT, 'Synthetic rejection storage failure'); END;`);
    assert.equal((await batchError(host.live, batch)).code, 'internal_error');
    assert.equal((await send(path)).data.revision, 0);
    assert.deepEqual((await send(path)).data.objects, [first, locked]);
    fault.exec('DROP TRIGGER test_rejection_failure;');
  } finally { fault.close(); }

  assert.equal((await operation(host.live, update(locked.id, { locked: false }), scope)).type, 'op');
  host.live.send(batch);
  await host.live.next(message => message.type === 'op' && message.op.id === batch.operations[1].id);
  assert.equal((await send(path)).data.revision, 3);
});
