import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { facilitatorLockV2, facilitatorLockV3 } from '../../server/facilitator-lock-contract.mjs';
import { facilitatorLockClaimSchema, inspectFacilitatorLocks } from '../../server/facilitator-locks.mjs';
import { createStore, installAccountColorPaletteMigration } from '../../server/store.mjs';
import { organizationSsoPolicySchema, organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-policy.mjs';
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

test('the bridge keeps V2 unchanged and permits only an authenticated, witnessed V3 removal, even outside the canvas', async t => {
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
  const [owner, editor, viewer, outsider] = await Promise.all(['Nora', 'Sam', 'Ari', 'Lou'].map(name => account(app.url, name)));
  const rect = { id: randomUUID(), type: 'rect', shape: 'diamond', text: 'Rectangle de consigne', x: 500, y: 0, w: 200, h: 120 };
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'V3 bridge', objects: [rect] } });
  assert.equal(imported.status, 201);
  const path = `/api/boards/${imported.data.board.id}`;
  const lockPath = `${path}/object-lock/${rect.id}`;
  const releasePath = `${lockPath}?v3-release=1`;
  const listPath = `${path}/object-lock?v3-release=1`;
  const call = (actor, suffix, method = 'GET', body, headers = {}) => request(app.url, suffix, { cookie: actor.cookie, method, body,
    headers: { 'X-MonApp-Account': actor.id, ...headers } });
  assert.equal((await call(owner, path + '/share', 'POST', { email: editor.email, role: 'editor' })).status, 200);
  assert.equal((await call(owner, path + '/share', 'POST', { email: viewer.email, role: 'viewer' })).status, 200);
  async function connect(actor, capable = true) {
    const socket = connectBoard(app.url, imported.data.board.id, actor.cookie, [['account', actor.id], ...(capable ? [['facilitatorLockV3Release', '1']] : [])]);
    sockets.push(socket);
    await socket.open;
    return { socket, snapshot: await socket.next(message => message.type === 'snapshot') };
  }
  const writer = await connect(owner);
  const collaborator = await connect(editor);
  const legacy = await connect(viewer, false);
  assert.equal(writer.snapshot.facilitatorLockV3Release, true);
  assert.equal(collaborator.snapshot.facilitatorLockV3Release, true);
  assert.equal(legacy.snapshot.facilitatorLockV3Release, undefined);
  const ownerHeaders = { 'X-MonApp-Draft-Scope': writer.snapshot.draftScope };
  const editorHeaders = { 'X-MonApp-Draft-Scope': collaborator.snapshot.draftScope };
  const change = (mode, generation, token) => ({ operationId: randomUUID(), draftScope: writer.snapshot.draftScope,
    expectedGeneration: generation, expectedToken: token, mode });
  const boardId = imported.data.board.id;
  const generationOfRect = (() => {
    using db = new DatabaseSync(database.path, { readOnly: true });
    return db.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(boardId, rect.id).created_revision;
  })();
  assert.equal((await call(owner, lockPath)).data.mode, 'open');
  assert.equal((await call(owner, lockPath, 'PUT', change('facilitator', generationOfRect + 1, null))).status, 409);
  assert.equal((await call(owner, releasePath)).status, 403, 'the current write scope is required even for the owner read');
  assert.deepEqual((await call(owner, releasePath, 'GET', undefined, ownerHeaders)).data,
    { mode: 'open', generation: generationOfRect, token: null });
  assert.equal((await call(owner, releasePath, 'PUT', change('facilitator', generationOfRect, null))).status, 403);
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
  assert.deepEqual((await call(editor, releasePath, 'GET', undefined, editorHeaders)).data, { ordinaryUnlockAllowed: false });
  assert.equal((await call(viewer, releasePath, 'GET', undefined, ownerHeaders)).status, 403);
  assert.equal((await call(outsider, releasePath, 'GET', undefined, ownerHeaders)).status, 404);
  assert.equal((await call(editor, listPath, 'GET', undefined, editorHeaders)).status, 403);
  assert.equal((await call(editor, releasePath, 'PUT', { ...change('open', generationOfRect, token), draftScope: collaborator.snapshot.draftScope })).status, 403);
  const archive = await call(owner, path + '/archive', 'POST');
  assert.equal(archive.status, 409);
  assert.equal(archive.data.code, 'facilitator_lock_archive_blocked');
  assert.equal((await call(owner, path)).data.objects[0].locked, true);
  const bounds = await call(owner, path + '/appearance/canvas-bounds', 'PATCH', { draftScope: writer.snapshot.draftScope,
    expectedVersion: 0, bounds: { width: 320, height: 320 } });
  assert.equal(bounds.status, 200);
  const list = await call(owner, listPath, 'GET', undefined, ownerHeaders);
  assert.deepEqual(list.data, { version: 1, items: [{ id: rect.id, generation: generationOfRect, label: rect.text, x: rect.x, y: rect.y, outside: true }], nextAfter: null });
  assert.doesNotMatch(JSON.stringify(list.data), new RegExp(token));
  const observed = await call(owner, releasePath, 'GET', undefined, ownerHeaders);
  assert.deepEqual(observed.data, { mode: 'facilitator', generation: generationOfRect, token });
  assert.equal((await call(owner, releasePath, 'PUT', change('open', generationOfRect + 1, token))).status, 409);
  assert.equal((await call(owner, releasePath, 'PUT', change('open', generationOfRect, randomUUID()))).status, 409);
  const command = change('open', generationOfRect, token);
  const released = await call(owner, releasePath, 'PUT', command);
  assert.equal(released.status, 200, JSON.stringify(released.data));
  const duplicate = await call(owner, releasePath, 'PUT', command);
  assert.deepEqual(duplicate.data, released.data);
  assert.equal((await call(owner, releasePath, 'PUT', { ...command, expectedToken: randomUUID() })).status, 409);
  assert.deepEqual((await call(owner, listPath, 'GET', undefined, ownerHeaders)).data.items, []);
  assert.equal((await call(owner, path)).data.objects[0].locked, false);
  assert.equal((await call(owner, path)).data.revision, released.data.revision);
  assert.equal((await call(owner, releasePath, 'PUT', change('facilitator', generationOfRect, null))).status, 403);
  assert.equal((await call(owner, path + '/archive', 'POST')).status, 200);
});

test('the owner can enumerate all V3 claims in bounded pages without receiving their tokens', async t => {
  const f = await fixture(t);
  const store = createStore(f.path);
  const rects = Array.from({ length: 55 }, (_, index) => ({ id: randomUUID(), type: 'rect', text: `Forme ${index + 1}`,
    locked: true, x: index * 250, y: 0, w: 200, h: 120 }));
  const sessionHash = '1'.repeat(64);
  let owner, board;
  try {
    owner = store.createUser('Nora', 'pagination-v3@example.test', 'fixture');
    board = store.importBoard(owner.id, 'Protections de recette', rects);
    store.replaceSession(null, sessionHash, owner.id, Date.now(), Date.now() + 600_000, 'password');
  } finally { store.close(); }
  const db = f.open(path => new DatabaseSync(path));
  replaceClaim(db, facilitatorLockV3);
  const read = db.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?');
  const insert = db.prepare('INSERT INTO board_facilitator_locks (board_id,object_id,created_revision,token) VALUES (?,?,?,?)');
  for (const rect of rects) insert.run(board.id, rect.id, read.get(board.id, rect.id).created_revision, randomUUID());
  const bridge = f.open(rolling);
  const scope = bridge.snapshot(board.id, owner.id).draftScope;
  const principal = { kind: 'member', accountId: owner.id, sessionHash, accountPins: [owner.id] };
  const first = bridge.facilitatorV3ReleaseList(board.id, owner.id, principal, scope, undefined, false);
  assert.equal(first.items.length, 50);
  assert.equal(first.nextAfter, first.items.at(-1).id);
  const second = bridge.facilitatorV3ReleaseList(board.id, owner.id, principal, scope, first.nextAfter, false);
  assert.equal(second.items.length, 5);
  assert.equal(second.nextAfter, null);
  assert.deepEqual([...first.items, ...second.items].map(item => item.id), rects.map(rect => rect.id).sort());
  assert.doesNotMatch(JSON.stringify([first, second]), /token/);
});

test('a V2 bridge and the exact older server never advertise or serve V3 release', { skip: !process.env.MONAPP_FACILITATOR_V3_PREVIOUS }, async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { staticDir: null });
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const owner = await account(app.url, 'Nora');
  const rect = { id: randomUUID(), type: 'rect', x: 0, y: 0, w: 200, h: 120 };
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'V2', objects: [rect] } });
  assert.equal(imported.status, 201);
  async function verify() {
    const socket = connectBoard(app.url, imported.data.board.id, owner.cookie, [['account', owner.id], ['facilitatorLockV3Release', '1']]);
    try {
      await socket.open;
      const { facilitatorLockV3Release, draftScope } = await socket.next(message => message.type === 'snapshot');
      assert.equal(facilitatorLockV3Release, undefined);
      for (const suffix of ['', '/' + rect.id]) {
        const path = `/api/boards/${imported.data.board.id}/object-lock${suffix}?v3-release=1`;
        const result = await request(app.url, path, { cookie: owner.cookie, headers: { 'X-MonApp-Account': owner.id, 'X-MonApp-Draft-Scope': draftScope } });
        assert.equal(result.status, 404);
      }
    } finally { await socket.close(); }
  }
  await verify();
  await app.close();
  app = undefined;
  const { createMonAppServer } = await import(new URL('./index.mjs', pathToFileURL(process.env.MONAPP_FACILITATOR_V3_PREVIOUS)).href);
  const previous = createMonAppServer({ dbPath: database.path, staticDir: null, authRateLimit: false });
  previous.server.listen(0, '127.0.0.1');
  await once(previous.server, 'listening');
  app = { url: `http://127.0.0.1:${previous.server.address().port}`, close: previous.close };
  await verify();
});

test('V3 removal rechecks the owner session and SSO at commit, on list and on receipt replay', async t => {
  const database = await temporaryDatabase();
  t.after(() => database.close());
  const created = Math.floor(Date.now() / 1000) * 1000;
  const expires = created + 600_000;
  const initialHash = '1'.repeat(64);
  const sessionHash = '2'.repeat(64);
  const issuer = 'https://identity.example.test/oidc';
  const subject = 'fixture-owner';
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
  const rect = { id: randomUUID(), type: 'rect', locked: true, x: 0, y: 0, w: 200, h: 120 };
  let owner, board, organization, generationOfRect;
  const token = randomUUID();
  const seed = createStore(database.path);
  try {
    owner = seed.createUser('Animation', 'owner@example.test', 'fixture-unused');
    organization = seed.organizations.create(owner.id, 'Organisation de recette');
    const space = seed.organizations.createSpace(organization.id, owner.id, 'Espace de recette');
    board = seed.importBoard(owner.id, 'Atelier V3', [rect], { placement: { organizationId: organization.id, spaceId: space.id }, auditType: 'board.created' });
    seed.replaceSession(null, initialHash, owner.id, created, expires, 'password');
  } finally { seed.close(); }
  {
    using db = new DatabaseSync(database.path);
    db.exec(organizationSsoPolicySchema);
    db.prepare(`INSERT INTO organization_sso_policies
      (organization_id,enforced,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds) VALUES (?,1,?,?,?,120)`)
      .run(organization.id, issuer, profile.fingerprint, created / 1000);
    db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
      .run(issuer, subject, owner.id, new Date(created).toISOString());
    replaceClaim(db, facilitatorLockV3);
    generationOfRect = db.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(board.id, rect.id).created_revision;
    db.prepare('INSERT INTO board_facilitator_locks (board_id, object_id, created_revision, token) VALUES (?, ?, ?, ?)').run(board.id, rect.id, generationOfRect, token);
  }
  let now = created;
  let expireDuringWrite = false;
  const store = createStore(database.path, undefined, undefined, undefined, {
    organizationSsoProfile: profile, organizationSsoRuntime: true,
    organizationSsoNow() {
      const time = now;
      if (expireDuringWrite) now = created + 121_000;
      return time;
    },
  });
  try {
    assert.ok(store.replaceVerifiedOidcSession(initialHash, sessionHash, owner.id, created, expires, {
      issuer, authTime: created / 1000, verifiedAt: created, profileFingerprint: profile.fingerprint,
      subjectFingerprint: organizationSsoSubjectFingerprint(issuer, subject),
    }));
    const principal = { kind: 'member', accountId: owner.id, sessionHash, accountPins: [owner.id] };
    const before = store.liveAdmission(board.id, principal).snapshot;
    const options = { releaseOnlyV3: true };
    const read = () => store.facilitatorLock(board.id, owner.id, rect.id, principal, undefined, [before.draftScope], options);
    const list = (actor = principal) => store.facilitatorV3ReleaseList(board.id, owner.id, actor, before.draftScope, undefined, false);
    const command = { operationId: randomUUID(), draftScope: before.draftScope, mode: 'open', expectedGeneration: generationOfRect, expectedToken: token };
    const send = () => store.facilitatorLock(board.id, owner.id, rect.id, principal, command, undefined, options);
    assert.equal(store.facilitatorLockV3ReleaseSupported(), true);
    assert.equal(list().items.length, 1);
    assert.throws(() => list({ ...principal, sessionHash: initialHash }));
    assert.throws(() => list({ ...principal, accountPins: ['wrong'] }), { code: 'facilitator_lock_account_changed' });
    expireDuringWrite = true;
    assert.throws(send, { code: 'organization_sso_required' });
    expireDuringWrite = false;
    now = created;
    assert.equal(read().mode, 'facilitator');
    assert.equal(store.liveAdmission(board.id, principal).snapshot.revision, before.revision);
    const released = send();
    assert.equal(released.commit.op.patch.locked, false);
    assert.deepEqual(send(), { revision: released.revision });
    now = created + 121_000;
    assert.throws(list, { code: 'organization_sso_required' });
    assert.throws(send, { code: 'organization_sso_required' });
  } finally { store.close(); }
});
