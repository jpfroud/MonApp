import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const note = { id: 'sticky-group-fixture', type: 'sticky', text: 'Origine', x: 0, y: 0, w: 150, h: 130 };
const create = { id: 'create-fixture-note', kind: 'create', object: note };
const update = (id, patch, extra) => ({ id, kind: 'update', objectId: note.id, patch, ...extra });

async function storeFixture(t) {
  const database = await temporaryDatabase();
  let store = createStore(database.path);
  const peer = new DatabaseSync(database.path);
  t.after(async () => { peer.close(); store.close(); await database.close(); });
  const actor = name => {
    const user = store.createUser(name, randomUUID() + '@example.test', 'synthetic');
    const sessionHash = randomUUID().replaceAll('-', '').repeat(2);
    const now = Date.now();
    store.replaceSession(null, sessionHash, user.id, now, now + 60_000, 'password');
    return { userId: user.id, sessionHash, email: user.email };
  };
  const owner = actor('Propriétaire');
  const boardId = store.createBoard(owner.userId, 'Groupe SQLite synthétique').id;
  const snapshot = () => store.snapshot(boardId, owner.userId);
  const scope = snapshot().draftScope;
  store.applyOperation(boardId, owner.userId, create, scope);
  const forActor = (author, operation, draftScope = scope) => ({
    boardId, userId: author.userId, sessionHash: author.sessionHash, scope: draftScope, operation,
  });
  return {
    store: () => store,
    actor, boardId, owner, peer, snapshot, forActor,
    batch: requests => store.commitCanvasOperations(requests),
    grant: (user, role) => {
      store.grant(boardId, owner.userId, user.email, role);
      return store.snapshot(boardId, user.userId).draftScope;
    },
    restart() { store.close(); store = createStore(database.path); },
  };
}

test('FIFO keeps an idempotent terminal rejection and later revisions in a FULL batch', async t => {
  const f = await storeFixture(t);
  const first = f.forActor(f.owner, update('fresh-text', { text: 'Courant' }, { expectedText: 'Origine' }));
  const stale = f.forActor(f.owner, update('stale-text', { text: 'Périmé' }, { expectedText: 'Origine' }));
  const last = f.forActor(f.owner, update('after-stale', { x: 12 }));
  const outcomes = f.batch([first, stale, last]);
  assert.deepEqual(outcomes.map(row => row.ok), [true, true, true]);
  assert.equal(outcomes[0].value.revision, 2);
  assert.equal(outcomes[1].value.rejection.code, 'text_changed');
  assert.equal(outcomes[2].value.revision, 3);
  assert.equal(f.snapshot().objects[0].text, 'Courant');
  assert.equal(f.snapshot().objects[0].x, 12);
  f.restart();
  const retried = { ...stale, operation: { ...stale.operation, expectedText: 'Courant' } };
  const replay = f.batch([first, retried, last]);
  assert.deepEqual(replay[0], { ok: true, value: { duplicate: true, revision: 2 } });
  assert.equal(replay[1].ok, false);
  assert.equal(replay[1].error.code, 'text_changed');
  assert.deepEqual(replay[2], { ok: true, value: { duplicate: true, revision: 3 } });
  assert.equal(f.snapshot().revision, 3);
});

test('each queued request rechecks expiry, session identity and edit scope at the transaction', async t => {
  const f = await storeFixture(t);
  const editor = f.actor('Éditeur');
  const scope = f.grant(editor, 'editor');
  const first = f.forActor(editor, update('expired-ws', { x: 7 }), scope);
  f.peer.prepare('UPDATE sessions SET expires_at = 0 WHERE token_hash = ?').run(editor.sessionHash);
  const expired = f.batch([first])[0];
  assert.equal(expired.ok, false);
  assert.equal(expired.error.code, 'unauthorized');
  const replacement = f.actor('Autre éditeur');
  const secondScope = f.grant(replacement, 'editor');
  const otherSession = { ...f.forActor(replacement, update('changed-session', { x: 8 }), secondScope), sessionHash: f.owner.sessionHash };
  assert.equal(f.batch([otherSession])[0].error.code, 'unauthorized');
  f.grant(replacement, 'viewer');
  const wrongRole = f.batch([f.forActor(replacement, update('revoked-role', { x: 9 }), secondScope)])[0];
  assert.equal(wrongRole.ok, false);
  assert.equal(wrongRole.error.code, 'forbidden');
  const newScope = f.grant(replacement, 'editor');
  assert.notEqual(newScope, secondScope);
  assert.equal(f.batch([f.forActor(replacement, update('revoked-scope', { x: 9 }), secondScope)])[0].error.code, 'write_scope_changed');
  assert.equal(f.snapshot().revision, 1);
});

test('a busy writer yields no acceptance and a local SQLite error rolls back only its savepoint', { timeout: 10_000 }, async t => {
  const f = await storeFixture(t);
  const entry = name => f.forActor(f.owner, update(name, { text: name }));
  f.peer.exec('BEGIN IMMEDIATE');
  try {
    assert.throws(() => f.batch([entry('retour-autorise')]), { code: 'ERR_SQLITE_ERROR', errcode: 5 });
  } finally { f.peer.exec('ROLLBACK'); }
  assert.equal(f.snapshot().revision, 1);
  f.peer.exec("CREATE TRIGGER fixture_abort_note BEFORE INSERT ON board_operations WHEN NEW.operation_id = 'abort-note' BEGIN SELECT RAISE(ABORT, 'fixture note abort'); END");
  const results = f.batch(['retour-autorise', 'abort-note', 'after-abort'].map(entry));
  assert.deepEqual(results.map(outcome => outcome.ok), [true, false, true]);
  assert.match(results[1].error.message, /fixture note abort/u);
  assert.equal(results[2].value.revision, 3);
  assert.equal(f.snapshot().objects[0].text, 'after-abort');
  const installed = f.peer.prepare('SELECT operation_id FROM board_operations WHERE board_id = ? ORDER BY revision').all(f.boardId);
  assert.deepEqual(installed.map(row => row.operation_id), [create.id, 'retour-autorise', 'after-abort']);
});

test('failure of the outer COMMIT rolls back all successful savepoints and allows the same IDs to retry', async t => {
  const f = await storeFixture(t);
  f.peer.exec(
    "CREATE TABLE fixture_commit_parent (id INTEGER PRIMARY KEY) STRICT;" +
    "CREATE TABLE fixture_commit_child (id INTEGER REFERENCES fixture_commit_parent(id) DEFERRABLE INITIALLY DEFERRED) STRICT;" +
    "CREATE TRIGGER fixture_commit_fail AFTER INSERT ON board_operations WHEN NEW.operation_id = 'fail-commit' BEGIN INSERT INTO fixture_commit_child VALUES (1); END;",
  );
  const commands = ['before-commit', 'fail-commit', 'after-commit'].map((id, index) => f.forActor(f.owner, update(id, { x: index + 10 })));
  assert.throws(() => f.batch(commands), /FOREIGN KEY constraint failed/u);
  assert.equal(f.snapshot().revision, 1);
  assert.equal(f.snapshot().objects[0].x, 0);
  assert.equal(f.peer.prepare('SELECT count(*) AS total FROM fixture_commit_child').get().total, 0);
  f.peer.exec('DROP TRIGGER fixture_commit_fail');
  assert.deepEqual(f.batch(commands).map(outcome => outcome.value.revision), [2, 3, 4]);
  f.restart();
  assert.equal(f.snapshot().objects[0].x, 12);
  assert.ok(f.batch(commands).every(outcome => outcome.value.duplicate));
});

test('a busy WebSocket room flushes before a REST snapshot and publishes in FIFO before the next atomic batch', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { groupCanvasWrites: true });
  const connections = [];
  t.after(async () => {
    await Promise.all(connections.map(connection => connection.close()));
    await app.close();
    await database.close();
  });
  const owner = await account(app.url, 'Propriétaire');
  const created = await request(app.url, '/api/boards', { method: 'POST', cookie: owner.cookie, body: { name: 'FIFO WebSocket' } });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const path = '/api/boards/' + boardId;
  for (let index = 0; index < 24; index++) connections.push(connectBoard(app.url, boardId, owner.cookie));
  const snapshots = await Promise.all(connections.map(connection => connection.next(message => message.type === 'snapshot')));
  const scope = snapshots[0].draftScope;
  const sender = connections[0];
  const send = op => sender.send({ type: 'op', op, draftScope: scope });
  const op = id => message => message.type === 'op' && message.op.id === id;
  send(create);
  assert.equal((await sender.next(op(create.id))).revision, 1);
  const readRevision = () => {
    const sql = new DatabaseSync(database.path, { readOnly: true });
    try { return sql.prepare('SELECT revision FROM boards WHERE id = ?').get(boardId).revision; }
    finally { sql.close(); }
  };
  const known = [];
  sender.socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    const commits = message.type === 'op' ? [message] : message.type === 'ops' ? message.operations : [];
    known.push(...commits.map(entry => entry.op.id));
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    send(update('before-rest', { x: 10 }));
    sender.send({ type: 'reaction', kind: 'approve' });
    await sender.next(message => message.type === 'reactions');
    assert.equal(readRevision(), 1, 'The edit must still be queued before the REST barrier.');
    const snapshot = await request(app.url, path, { cookie: owner.cookie });
    assert.equal(snapshot.status, 200);
    assert.equal(snapshot.data.revision, 2);
    assert.equal(snapshot.data.objects[0].x, 10);
    send(update('first-queued', { x: 20 }));
    send(update('second-queued', { y: 30 }));
    sender.send({ type: 'op-batch', id: 'next-atomic', draftScope: scope,
      operations: [update('atomic-update', { groupId: randomUUID() })] });
    assert.equal((await sender.next(op('atomic-update'))).revision, 5);
    assert.deepEqual(known, ['before-rest', 'first-queued', 'second-queued', 'atomic-update']);
  } finally { t.mock.timers.reset(); }
});

test('timer coalesces committed edits and a new peer only receives revisions after its snapshot', { timeout: 15_000 }, async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { groupCanvasWrites: true, secureCookies: false });
  const connections = [];
  t.after(async () => {
    await Promise.all(connections.map(connection => connection.close()));
    await app.close();
    await database.close();
  });

  const owner = await account(app.url, 'Propriétaire');
  const created = await request(app.url, '/api/boards', { method: 'POST', cookie: owner.cookie, body: { name: 'FIFO à l’arrivée' } });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const path = '/api/boards/' + boardId;
  const reader = await account(app.url, 'Lecteur');
  const shared = await request(app.url, path + '/share', { method: 'POST', cookie: owner.cookie,
    body: { email: reader.email, role: 'viewer' } });
  assert.equal(shared.status, 200);
  const addConnection = (actor = owner) => {
    const connection = connectBoard(app.url, boardId, actor.cookie);
    connections.push(connection);
    return connection;
  };
  const writer = addConnection();
  const { draftScope } = await writer.next(message => message.type === 'snapshot');
  const send = operation => writer.send({ type: 'op', op: operation, draftScope });
  const op = revision => message => message.type === 'op' && message.revision === revision;
  send(create);
  await writer.next(op(1));
  const otherConnections = Array.from({ length: 23 }, addConnection);
  await Promise.all(otherConnections.map(connection => connection.next(message => message.type === 'snapshot')));

  function recordFrames(connection) {
    const revisions = [];
    connection.socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'op') revisions.push([message.revision]);
      if (message.type === 'ops') revisions.push(message.operations.map(operation => operation.revision));
    });
    return revisions;
  }
  async function waitForInput() {
    const pong = once(writer.socket, 'pong');
    writer.socket.ping();
    await pong;
  }
  async function commitPending() {
    await waitForInput();
    const snapshot = await request(app.url, path, { cookie: owner.cookie });
    assert.equal(snapshot.status, 200);
    return snapshot.data;
  }

  const writerFrames = recordFrames(writer);
  send(update('before-joining-one', { x: 10 }));
  assert.equal((await commitPending()).revision, 2);
  send(update('before-joining-two', { x: 20 }));
  const before = await commitPending();
  assert.equal(before.revision, 3);
  assert.equal(before.objects[0].x, 20);
  await waitForInput();
  assert.deepEqual(writerFrames, [], 'SQLite commits should wait in the publication queue until the next boundary.');

  const newcomer = addConnection(reader);
  const newcomerFrames = recordFrames(newcomer);
  const snapshot = await newcomer.next(message => message.type === 'snapshot');
  assert.equal(snapshot.revision, 3);
  assert.equal(snapshot.objects[0].x, 20);
  await writer.next(op(3));
  assert.deepEqual(writerFrames, [[2, 3]], 'The existing peer receives the waiting revisions in a single frame.');

  send(update('after-joining', { x: 30 }));
  assert.equal((await commitPending()).revision, 4);
  t.mock.timers.tick(12);
  const received = await newcomer.next(op(4));
  assert.equal(received.op.patch.x, 30);
  assert.deepEqual(newcomerFrames, [[4]], 'The newcomer never receives the revisions already present in its snapshot.');

  send(update('before-revocation', { x: 40 }));
  assert.equal((await commitPending()).revision, 5);
  const disconnected = once(newcomer.socket, 'close');
  const revoked = await request(app.url, path + '/share?email=' + encodeURIComponent(reader.email), {
    method: 'DELETE', cookie: owner.cookie,
  });
  assert.equal(revoked.status, 200);
  assert.equal((await disconnected)[0], 1008);
  await writer.next(op(5));
  assert.deepEqual(newcomerFrames, [[4]], 'A queued revision must not be sent after loss of access.');

  send(update('before-shutdown', { x: 50 }));
  await waitForInput();
  await app.close();
  const persisted = new DatabaseSync(database.path, { readOnly: true });
  try { assert.equal(persisted.prepare('SELECT revision FROM boards WHERE id = ?').get(boardId).revision, 6); }
  finally { persisted.close(); }
});

test('an object that cannot be grouped stops the batch without writing it or what follows', async t => {
  const f = await storeFixture(t);
  const scope = f.snapshot().draftScope;
  f.store().applyOperation(f.boardId, f.owner.userId, { id: 'create-shape', kind: 'create', object: { ...note, id: 'shape', type: 'rect' } }, scope);
  const results = f.batch([
    f.forActor(f.owner, update('before-shape', { x: 5 })),
    f.forActor(f.owner, { ...update('move-shape', { x: 6 }), objectId: 'shape' }),
    f.forActor(f.owner, update('after-shape', { x: 7 })),
  ]);
  assert.deepEqual(results.map(({ value }) => value), [{ duplicate: false, revision: 3 }, { alone: true }, { alone: true }]);
  assert.equal(f.snapshot().revision, 3);
  assert.deepEqual(f.snapshot().objects.map(({ id, x }) => [id, x]).sort(), [['shape', 0], [note.id, 5]]);
  const viewer = f.actor('Lecteur');
  f.grant(viewer, 'viewer');
  const refused = f.batch([f.forActor(viewer, { ...update('viewer-shape', { x: 9 }), objectId: 'shape' })])[0];
  assert.equal(refused.error.code, 'forbidden', 'Access is refused before the object says anything.');
});

test('a room keeps the order of mixed edits, answers each one and learns which objects go alone', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { groupCanvasWrites: true });
  const connections = [];
  t.after(async () => {
    await Promise.all(connections.map(connection => connection.close()));
    await app.close();
    await database.close();
  });
  const owner = await account(app.url, 'Propriétaire');
  const created = await request(app.url, '/api/boards', { method: 'POST', cookie: owner.cookie, body: { name: 'Ordre mêlé' } });
  const boardId = created.data.board.id;
  for (let index = 0; index < 24; index++) connections.push(connectBoard(app.url, boardId, owner.cookie));
  const [{ draftScope }] = await Promise.all(connections.map(connection => connection.next(message => message.type === 'snapshot')));
  const [sender] = connections;
  const commits = [], errors = [];
  sender.socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    if (message.type === 'op') commits.push([message.op.id, message.revision]);
    if (message.type === 'ops') commits.push(...message.operations.map(entry => [entry.op.id, entry.revision]));
    if (message.type === 'error') errors.push([message.opId, message.code]);
  });
  const send = op => sender.send({ type: 'op', op, draftScope });
  send(create);
  send({ id: 'create-shape', kind: 'create', object: { ...note, id: 'shape', type: 'rect' } });
  for (const round of ['a', 'b']) {
    send(update(`${round}-note`, { x: 5 }));
    send({ ...update(`${round}-shape`, { x: 6 }), objectId: 'shape' });
    send({ ...update(`${round}-gone`, { x: 7 }), objectId: 'gone' });
    send(update(`${round}-last`, { y: 8 }));
  }
  const last = message => message.type === 'op' && message.op.id === 'b-last' || message.type === 'ops' && message.operations.some(entry => entry.op.id === 'b-last');
  await sender.next(last);
  assert.deepEqual(commits, ['create-fixture-note', 'create-shape', 'a-note', 'a-shape', 'a-last', 'b-note', 'b-shape', 'b-last'].map((id, index) => [id, index + 1]));
  assert.deepEqual(errors.map(([id]) => id), ['a-gone', 'b-gone']);
  assert.equal(errors[0][1], errors[1][1]);
});

test('an earlier page is judged on a table as the waiting edits leave it', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { groupCanvasWrites: true });
  const connections = [];
  t.after(async () => {
    await Promise.all(connections.map(connection => connection.close()));
    await app.close();
    await database.close();
  });
  const owner = await account(app.url, 'Propriétaire');
  const created = await request(app.url, '/api/boards', { method: 'POST', cookie: owner.cookie, body: { name: 'Grand tableau' } });
  for (let index = 0; index < 24; index++) connections.push(connectBoard(app.url, created.data.board.id, owner.cookie, index ? [] : [['largeTables', '1']]));
  const [{ draftScope }] = await Promise.all(connections.map(connection => connection.next(message => message.type === 'snapshot')));
  const [recent, earlier] = connections;
  const text = cell => serializeTableText(Array.from({ length: 20 }, () => Array.from({ length: 8 }, () => cell)));
  const table = { id: 'grille', type: 'table', x: 0, y: 0, w: 1000, h: 1000, text: text('a') };
  const write = (connection, id, value) => connection.send({ type: 'op', draftScope, op: { ...update(id, { text: value }, { expectedText: table.text }), objectId: table.id } });
  recent.send({ type: 'op', draftScope, op: { id: 'create-table', kind: 'create', object: table } });
  await earlier.next(message => message.op?.id === 'create-table');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    write(recent, 'grows', text('b'.repeat(60)));
    const pong = once(recent.socket, 'pong');
    recent.socket.ping();
    await pong;
    write(earlier, 'overwrites', text('c'));
    const refusal = await earlier.next(message => message.type === 'error' && message.opId === 'overwrites');
    assert.equal(refusal.code, 'page_outdated', refusal.message);
  } finally { t.mock.timers.reset(); }
  const { data } = await request(app.url, `/api/boards/${created.data.board.id}`, { cookie: owner.cookie });
  assert.equal(data.objects.find(({ id }) => id === table.id).text, text('b'.repeat(60)));
});
