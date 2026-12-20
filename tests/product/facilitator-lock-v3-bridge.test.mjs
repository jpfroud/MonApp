import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { facilitatorLockV2, facilitatorLockV3 } from '../../server/facilitator-lock-contract.mjs';
import { facilitatorLockClaimSchema, inspectFacilitatorLocks } from '../../server/facilitator-locks.mjs';
import { createStore, installAccountColorPaletteMigration } from '../../server/store.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const incompatible = { code: 'rolling_schema_incompatible' };
const rolling = path => createStore(path, {}, {}, undefined, { rolling: true });
const generation = db => db.prepare('PRAGMA schema_version').get().schema_version;

// Test-only activation of the exact trigger, on a synthetic SQLite database.
function replaceClaim(db, contract) {
  db.exec(`BEGIN IMMEDIATE; DROP TRIGGER facilitator_lock_claim_checked; ${facilitatorLockClaimSchema(contract)} COMMIT;`);
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const open = [];
  t.after(async () => {
    try { for (const resource of open.reverse()) resource.close(); }
    finally { await database.close(); }
  });
  const read = connect => {
    const resource = connect(database.path);
    open.push(resource);
    return resource;
  };
  createStore(database.path).close();
  return { path: database.path, open: read };
}

test('bridge observes the two individual schema transitions and preserves both the database and account palette', async t => {
  const f = await fixture(t);
  const db = f.open(path => new DatabaseSync(path));
  assert.equal(inspectFacilitatorLocks(db).contract, facilitatorLockV2);
  db.exec('DROP TABLE account_color_palettes');
  const legacy = generation(db);
  const first = f.open(rolling);
  const second = f.open(rolling);
  assert.equal(first.isDatabaseReady(), true);
  assert.equal(second.isDatabaseReady(), true);
  assert.equal(generation(db), legacy);
  const owner = first.createUser('Recette', 'bridge-v3@example.test', 'fixture');
  const board = second.createBoard(owner.id, 'Transition V3');
  const scope = second.snapshot(board.id, owner.id).draftScope;
  const write = store => store.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'create',
    object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 200, h: 120 } }, scope);
  assert.equal(write(first).revision, 1);
  assert.equal(installAccountColorPaletteMigration(db), true);
  assert.equal(generation(db), legacy + 1);
  assert.equal(first.isDatabaseReady(), true);
  assert.equal(second.isDatabaseReady(), true);
  db.prepare('INSERT INTO account_color_palettes (user_id, colors, revision) VALUES (?, ?, ?)').run(owner.id, '["#11aa22"]', 1);
  assert.equal(write(second).revision, 2);
  const before = generation(db);
  replaceClaim(db, facilitatorLockV3);
  assert.equal(generation(db), before + 2);
  assert.deepEqual(inspectFacilitatorLocks(db), { contract: facilitatorLockV3, state: 'empty', requiresV2: false, requiresV3: false });
  assert.equal(first.isDatabaseReady(), true);
  assert.equal(write(second).revision, 3);
  const newcomer = f.open(rolling);
  assert.equal(newcomer.isDatabaseReady(), true);
  assert.equal(write(newcomer).revision, 4);
  assert.equal(installAccountColorPaletteMigration(db), false, 'palette migration stays idempotent on V3');
  assert.equal(db.prepare('SELECT colors FROM account_color_palettes WHERE user_id = ?').get(owner.id).colors, '["#11aa22"]');
  const reopened = f.open(createStore);
  assert.equal(reopened.isDatabaseReady(), true);
  assert.equal(inspectFacilitatorLocks(db).contract, facilitatorLockV3, 'classic bridge must never downgrade V3');
  assert.equal(generation(db), before + 2);
  assert.equal(reopened.snapshot(board.id, owner.id).revision, 4);
  replaceClaim(db, facilitatorLockV2);
  assert.equal(first.isDatabaseReady(), false, 'an admitted V3 cannot silently roll back its SQL guard');
  assert.throws(() => write(newcomer), incompatible);
});

test('rolling bridge rejects skipped transitions, extra DDL, counterfeit definitions and V3 without the palette', async t => {
  const scenarios = [
    { name: 'palette absent', before: db => db.exec('DROP TABLE account_color_palettes'), change: db => replaceClaim(db, facilitatorLockV3), fresh: false },
    { name: 'skipped palette observation', before: db => db.exec('DROP TABLE account_color_palettes'), change: db => {
      assert.equal(installAccountColorPaletteMigration(db), true);
      replaceClaim(db, facilitatorLockV3);
    }, fresh: true },
    { name: 'extra DDL', change: db => {
      db.exec('CREATE TABLE future (id INTEGER)');
      replaceClaim(db, facilitatorLockV3);
    }, fresh: false },
    { name: 'counterfeit V3 claim', change: db => db.exec('DROP TRIGGER facilitator_lock_claim_checked; CREATE TRIGGER facilitator_lock_claim_checked BEFORE INSERT ON board_facilitator_locks BEGIN SELECT 1; END;'), fresh: false },
    { name: 'wrong schema generation', change: db => {
      db.exec('CREATE TABLE future (id INTEGER); DROP TABLE future;');
      replaceClaim(db, facilitatorLockV3);
    }, fresh: true },
  ];
  for (const { name, before, change, fresh } of scenarios) await t.test(name, async child => {
    const f = await fixture(child);
    const db = f.open(path => new DatabaseSync(path));
    before?.(db);
    const service = f.open(rolling);
    change(db);
    assert.equal(service.isDatabaseReady(), false);
    if (fresh) assert.equal(f.open(rolling).isDatabaseReady(), true);
    else assert.throws(() => rolling(f.path), incompatible);
    if (name === 'palette absent') assert.throws(() => createStore(f.path), incompatible);
  });
});

test('the exact predecessor remains compatible before activation and rejects V3 afterward', { skip: !process.env.MONAPP_FACILITATOR_V3_PREVIOUS }, async t => {
  const f = await fixture(t);
  const { createStore: previous } = await import(pathToFileURL(process.env.MONAPP_FACILITATOR_V3_PREVIOUS).href);
  const db = f.open(path => new DatabaseSync(path));
  const old = f.open(path => previous(path, {}, {}, undefined, { rolling: true }));
  const bridge = f.open(rolling);
  const owner = old.createUser('Recette', 'predecessor-v3@example.test', 'fixture');
  const board = bridge.createBoard(owner.id, 'Ancien propriétaire');
  const scope = old.snapshot(board.id, owner.id).draftScope;
  const write = store => store.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'create',
    object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 200, h: 120 } }, scope);
  assert.equal(write(old).revision, 1);
  assert.equal(write(bridge).revision, 2);
  // An old connection intentionally left open on this disposable fixture must fail closed.
  replaceClaim(db, facilitatorLockV3);
  assert.equal(old.isDatabaseReady(), false);
  assert.throws(() => write(old), incompatible);
  assert.throws(() => previous(f.path, {}, {}, undefined, { rolling: true }), incompatible);
  assert.equal(bridge.isDatabaseReady(), true);
  assert.equal(write(bridge).revision, 3);
});

test('the bridge enforces a pre-existing V3 claim while its unchanged V2 API cannot place or release that claim', async t => {
  const database = await temporaryDatabase();
  let app;
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app?.close(); } finally { await database.close(); } }
  });
  createStore(database.path).close();
  {
    using db = new DatabaseSync(database.path);
    replaceClaim(db, facilitatorLockV3);
  }
  app = await startServer(database.path, { staticDir: null });
  const [owner, editor] = await Promise.all([account(app.url, 'Nora'), account(app.url, 'Sam')]);
  const rect = { id: randomUUID(), type: 'rect', shape: 'diamond', x: 0, y: 0, w: 200, h: 120 };
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'V3 bridge', objects: [rect] } });
  assert.equal(imported.status, 201);
  const path = `/api/boards/${imported.data.board.id}`;
  const lockPath = `${path}/object-lock/${rect.id}`;
  const call = (actor, suffix, method = 'GET', body) => request(app.url, suffix, { cookie: actor.cookie, method, body,
    headers: { 'X-MonApp-Account': actor.id } });
  assert.equal((await call(owner, path + '/share', 'POST', { email: editor.email, role: 'editor' })).status, 200);
  async function connect(actor) {
    const socket = connectBoard(app.url, imported.data.board.id, actor.cookie, [['account', actor.id]]);
    sockets.push(socket);
    await socket.open;
    return { socket, snapshot: await socket.next(message => message.type === 'snapshot') };
  }
  const writer = await connect(owner);
  const collaborator = await connect(editor);
  const change = (mode, generation, token) => ({ operationId: randomUUID(), draftScope: writer.snapshot.draftScope,
    expectedGeneration: generation, expectedToken: token, mode });
  const boardId = imported.data.board.id;
  const generationOfRect = (() => {
    using db = new DatabaseSync(database.path, { readOnly: true });
    return db.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(boardId, rect.id).created_revision;
  })();
  assert.equal((await call(owner, lockPath)).status, 404);
  assert.equal((await call(owner, lockPath, 'PUT', change('facilitator', generationOfRect, null))).status, 404);
  async function update(client, locked) {
    const op = { id: randomUUID(), kind: 'update', objectId: rect.id, patch: { locked } };
    client.socket.send({ type: 'op', draftScope: client.snapshot.draftScope, op });
    return client.socket.next(message => message.op?.id === op.id || message.opId === op.id);
  }
  assert.equal((await update(writer, true)).type, 'op');
  const token = randomUUID();
  {
    using db = new DatabaseSync(database.path);
    db.prepare('INSERT INTO board_facilitator_locks (board_id, object_id, created_revision, token) VALUES (?, ?, ?, ?)').run(boardId, rect.id, generationOfRect, token);
    assert.equal(inspectFacilitatorLocks(db).requiresV3, true);
    assert.throws(() => db.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?').run(JSON.stringify(rect), boardId, rect.id), /monapp_facilitator_lock/);
  }
  assert.equal((await call(owner, lockPath, 'PUT', change('open', generationOfRect, token))).status, 404);
  assert.equal((await update(writer, false)).code, 'object_locked');
  assert.equal((await update(collaborator, false)).code, 'object_locked');
  const archive = await call(owner, path + '/archive', 'POST');
  assert.equal(archive.status, 409);
  assert.equal(archive.data.code, 'facilitator_lock_archive_blocked');
  assert.equal((await call(owner, path)).data.objects[0].locked, true);
});
