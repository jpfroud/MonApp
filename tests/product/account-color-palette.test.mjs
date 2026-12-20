import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { migrateAccountColorPalette } from '../../scripts/migrate-account-color-palette.mjs';
import { backupMonApp } from '../../scripts/backup.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const path = '/api/account/color-palette';
const empty = { colors: [], revision: 0 };
const call = (app, user, method = 'GET', body, headers = { 'X-MonApp-Account': user?.id }) =>
  request(app.url, path, { cookie: user?.cookie, method, body, headers });

function resources(t) {
  const databases = [];
  const closers = [];
  t.after(async () => {
    try { for (const close of closers.reverse()) await close(); }
    finally { for (const database of databases.reverse()) await database.close(); }
  });
  return {
    async temporary() {
      const database = await temporaryDatabase();
      databases.push(database);
      return database;
    },
    async launch(database, rolling = false) {
      const app = await startServer(database.path, rolling ? { rollingAsset: () => undefined } : {});
      closers.push(() => app.close());
      return app;
    },
    onClose(close) { closers.push(close); },
  };
}

function transform(path, sql) {
  const db = new DatabaseSync(path);
  try { db.exec(sql); }
  finally { db.close(); }
}

test('account palette is private to the pinned active account and has bounded, atomic revisions', async t => {
  const { temporary, launch } = resources(t);
  const db = await temporary();
  const first = await launch(db);
  const second = await launch(db);
  const credentials = { name: 'Palette témoin', email: 'couleur@example.test', password: randomUUID() };
  const registered = await request(first.url, '/api/auth/register', { method: 'POST', body: credentials });
  assert.equal(registered.status, 201);
  const owner = { ...registered.data.user, cookie: registered.cookie };
  const login = await request(second.url, '/api/auth/login', { method: 'POST', body: credentials });
  const same = { ...login.data.user, cookie: login.cookie };
  const other = await account(second.url, 'Autre compte');
  assert.equal((await request(first.url, path)).status, 401);
  for (const method of ['GET', 'PUT']) {
    const body = method === 'PUT' ? empty : undefined;
    for (const headers of [{}, { 'X-MonApp-Account': other.id }, { 'X-MonApp-Account': `${owner.id}, ${owner.id}` },
      { 'X-MonApp-Account': owner.id, Origin: 'https://ailleurs.example.test' }]) {
      assert.equal((await call(first, owner, method, body, headers)).status, 403);
    }
  }
  assert.equal((await request(first.url, `${path}?account=${other.id}`, { cookie: owner.cookie, headers: { 'X-MonApp-Account': owner.id } })).status, 404);
  assert.equal((await fetch(first.url + path, { headers: { Cookie: owner.cookie, 'X-MonApp-Account': owner.id } })).headers.get('cache-control'), 'no-store');
  assert.deepEqual((await call(first, owner)).data, empty);
  assert.deepEqual((await call(second, same)).data, empty);
  const invalid = [
    {}, { colors: [], revision: 0, userId: other.id }, { colors: [], revision: -1 }, { colors: [], revision: 0.5 },
    { colors: [], revision: 9007199254740991 }, { colors: '#112233', revision: 0 },
    ...[['#ABCDEF'], ['#123'], ['#112233\n'], ['#112233ff'], [1], ['#112233', '#112233'],
      Array.from({ length: 25 }, (_, index) => '#' + index.toString(16).padStart(6, '0'))].map(colors => ({ colors, revision: 0 })),
  ];
  for (const body of invalid) assert.equal((await call(first, owner, 'PUT', body)).status, 400);
  assert.equal((await call(first, owner, 'PUT', { ...empty, colors: ['x'.repeat(1500)] })).status, 413);
  const raced = await Promise.all([
    call(first, owner, 'PUT', { colors: ['#112233'], revision: 0 }),
    call(second, same, 'PUT', { colors: ['#334455'], revision: 0 }),
  ]);
  assert.deepEqual(raced.map(r => r.status).sort(), [200, 409]);
  const current = raced.find(r => r.status === 200).data;
  assert.equal(current.revision, 1);
  assert.deepEqual((await call(second, same)).data, current);
  assert.deepEqual((await call(second, other)).data, empty);
  const board = await request(first.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Palette' } });
  const boardPath = `/api/boards/${board.data.board.id}`;
  assert.equal((await request(first.url, boardPath + '/share', { cookie: owner.cookie, method: 'POST', body: { email: other.email, role: 'viewer' } })).status, 200);
  // Read-only board status does not restrict personal account data, nor does changing it affect the board.
  const snapshot = (await request(first.url, boardPath, { cookie: owner.cookie })).data;
  const viewerPalette = { colors: ['#ffffff'], revision: 1 };
  assert.deepEqual((await call(second, other, 'PUT', { ...viewerPalette, revision: 0 })).data, viewerPalette);
  assert.deepEqual((await request(first.url, boardPath, { cookie: owner.cookie })).data, snapshot);
  const replacement = { colors: ['#abcdef', '#fdfdfd'], revision: 2 };
  assert.deepEqual((await call(second, same, 'PUT', { ...replacement, revision: 1 })).data, replacement);
  assert.deepEqual((await call(first, owner)).data, replacement);
  assert.deepEqual((await call(second, other)).data, viewerPalette);
  assert.equal((await call(first, owner, 'PUT', empty)).status, 409);
  const cleared = { colors: [], revision: 3 };
  assert.deepEqual((await call(first, owner, 'PUT', { colors: [], revision: 2 })).data, cleared);
  assert.deepEqual((await call(second, same)).data, cleared);
  assert.equal((await request(first.url, '/api/auth/logout', { cookie: owner.cookie, method: 'POST' })).status, 200);
  assert.equal((await call(first, owner)).status, 401);
  assert.deepEqual((await call(second, same)).data, cleared);
  const backup = await temporary();
  await backupMonApp(db.path, backup.path);
  const restored = await launch(backup);
  assert.deepEqual((await call(restored, same)).data, cleared);
  assert.deepEqual((await call(restored, other)).data, viewerPalette);
});

test('rolling serves boards without palette DDL, activates the API during controlled migration, and retains data after restart', async t => {
  const { temporary, launch } = resources(t);
  const db = await temporary();
  createStore(db.path).close();
  transform(db.path, 'DROP TABLE account_color_palettes');
  const app = await launch(db, true);
  const user = await account(app.url, 'Migration');
  const create = await request(app.url, '/api/boards', { cookie: user.cookie, method: 'POST', body: { name: 'Avant' } });
  assert.equal(create.status, 201);
  assert.equal((await call(app, user)).status, 404);
  assert.equal((await call(app, user, 'PUT', empty)).status, 404);
  const backup = await temporary();
  await assert.rejects(migrateAccountColorPalette(db.path, backup.path), /retrait/);
  assert.equal(existsSync(backup.path), false);
  const occupied = await temporary();
  writeFileSync(occupied.path, 'Sauvegarde de recette existante');
  await assert.rejects(migrateAccountColorPalette(db.path, occupied.path, { legacyDrained: true }), { code: 'EEXIST' });
  assert.equal(readFileSync(occupied.path, 'utf8'), 'Sauvegarde de recette existante');
  assert.equal((await call(app, user)).status, 404);
  assert.equal((await request(app.url, '/api/ready')).status, 200);
  const [migration, ...writes] = await Promise.all([
    migrateAccountColorPalette(db.path, backup.path, { legacyDrained: true }),
    ...Array.from({ length: 6 }, (_, index) => request(app.url, '/api/boards', { cookie: user.cookie, method: 'POST', body: { name: `Pendant ${index}` } })),
  ]);
  assert.deepEqual(migration, { migrated: true });
  assert.ok(writes.every(result => result.status === 201));
  for (const result of writes) assert.equal((await request(app.url, `/api/boards/${result.data.board.id}`, { cookie: user.cookie })).status, 200);
  const old = new DatabaseSync(backup.path, { readOnly: true });
  try { assert.equal(old.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'account_color_palettes'").get(), undefined); }
  finally { old.close(); }
  assert.equal((await request(app.url, '/api/ready')).status, 200);
  assert.deepEqual((await call(app, user)).data, empty);
  const answer = { colors: ['#123456'], revision: 1 };
  assert.deepEqual((await call(app, user, 'PUT', { ...answer, revision: 0 })).data, answer);
  const another = await launch(db, true);
  assert.deepEqual((await call(another, user)).data, answer);
  assert.equal((await request(another.url, `/api/boards/${create.data.board.id}`, { cookie: user.cookie })).status, 200);
  assert.deepEqual(await migrateAccountColorPalette(db.path, backup.path, { legacyDrained: true }), { migrated: false });
  assert.deepEqual((await call(app, user)).data, answer);
});

test('palette migration recognizes the exact SSO registry and ranking variant, and rejects schema drift', async t => {
  const { temporary, onClose } = resources(t);
  const db = await temporary();
  const backup = await temporary();
  const options = { audienceQuizRankingEnabled: true };
  createStore(db.path, {}, {}, undefined, options).close();
  transform(db.path, 'DROP TABLE account_color_palettes;' + organizationSsoPolicySchema);
  const bridge = createStore(db.path, {}, {}, undefined, { ...options, rolling: true });
  onClose(() => bridge.close());
  assert.deepEqual(await migrateAccountColorPalette(db.path, backup.path, { legacyDrained: true }), { migrated: true });
  assert.equal(bridge.isDatabaseReady(), true);
  const reopened = createStore(db.path, {}, {}, undefined, { ...options, rolling: true });
  try { assert.equal(reopened.isDatabaseReady(), true); }
  finally { reopened.close(); }
  const drift = await temporary();
  const untouched = await temporary();
  createStore(drift.path).close();
  transform(drift.path, 'DROP TABLE account_color_palettes; CREATE TABLE future (id INTEGER)');
  await assert.rejects(migrateAccountColorPalette(drift.path, untouched.path, { legacyDrained: true }), { code: 'rolling_schema_incompatible' });
  assert.equal(existsSync(untouched.path), false);
  const check = new DatabaseSync(drift.path, { readOnly: true });
  try { assert.equal(check.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'account_color_palettes'").get(), undefined); }
  finally { check.close(); }
});

test('standalone startup refuses a malformed existing palette table', async t => {
  const { temporary } = resources(t);
  const db = await temporary();
  createStore(db.path).close();
  transform(db.path, 'DROP TABLE account_color_palettes; CREATE TABLE account_color_palettes (user_id TEXT PRIMARY KEY)');
  assert.throws(() => createStore(db.path), /Unsupported account color palette schema/);
});
