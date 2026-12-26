import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { copyBase } from '../support/copies.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const path = '/api/account/color-palette';
const empty = { colors: [], revision: 0 };
const call = (app, user, method = 'GET', body, headers = { 'X-Canevif-Account': user?.id }) =>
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
    async launch(database) {
      const app = await startServer(database.path);
      closers.push(() => app.close());
      return app;
    },
    onClose(close) { closers.push(close); },
  };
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
    for (const headers of [{}, { 'X-Canevif-Account': other.id }, { 'X-Canevif-Account': `${owner.id}, ${owner.id}` },
      { 'X-Canevif-Account': owner.id, Origin: 'https://ailleurs.example.test' }]) {
      assert.equal((await call(first, owner, method, body, headers)).status, 403);
    }
  }
  assert.equal((await request(first.url, `${path}?account=${other.id}`, { cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id } })).status, 404);
  assert.equal((await fetch(first.url + path, { headers: { Cookie: owner.cookie, 'X-Canevif-Account': owner.id } })).headers.get('cache-control'), 'no-store');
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
  await copyBase(db.path, backup.path);
  const restored = await launch(backup);
  assert.deepEqual((await call(restored, same)).data, cleared);
  assert.deepEqual((await call(restored, other)).data, viewerPalette);
});
