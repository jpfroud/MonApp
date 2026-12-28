import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('favorites are private and idempotent for each readable role', { timeout: 15_000 }, async (t) => {
  const app = await startServer(':memory:', { secureCookies: false });
  t.after(() => app.close());
  const [owner, editor, commenter, viewer, outsider] = await Promise.all(['Ana', 'Camille', 'Nora', 'Lou', 'Sam'].map(name => account(app.url, name)));
  const send = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });
  const create = await send(owner, '/api/boards', 'POST', { name: 'Tableau partagé' });
  assert.equal(create.status, 201);
  const board = create.data.board;
  const path = `/api/boards/${board.id}`;
  const favorite = `${path}/favorite`;
  const list = async (user) => (await send(user, '/api/boards')).data.boards;
  const grant = (member, role) => send(owner, `${path}/share`, 'POST', { email: member.email, role });
  for (const [member, role] of [[editor, 'editor'], [commenter, 'commenter'], [viewer, 'viewer']]) {
    assert.equal((await grant(member, role)).status, 200);
  }

  assert.equal((await send(null, favorite, 'PUT')).status, 401);
  assert.equal((await send(outsider, favorite, 'PUT')).status, 404);
  assert.equal((await send(outsider, favorite, 'DELETE')).status, 404);
  assert.deepEqual(await list(outsider), []);
  for (const member of [owner, editor, commenter, viewer]) {
    assert.equal((await list(member))[0].favorite, false);
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await send(member, favorite, 'PUT');
      assert.equal(result.status, 200);
      assert.deepEqual(result.data, { favorite: true });
    }
  }
  assert.deepEqual(await list(owner), [{ ...board, ownerName: 'Ana', favorite: true }]);
  assert.deepEqual((await send(viewer, path)).data.board, { ...board, role: 'viewer', favorite: true });

  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await send(viewer, favorite, 'DELETE');
    assert.equal(result.status, 200);
    assert.deepEqual(result.data, { favorite: false });
  }
  assert.equal((await list(viewer))[0].favorite, false);
  assert.equal((await list(editor))[0].favorite, true);

  const copy = await send(owner, `${path}/duplicate`, 'POST');
  assert.equal(copy.status, 201);
  assert.equal((await list(owner)).find(item => item.id === copy.data.board.id).favorite, false);

  assert.equal((await send(viewer, favorite, 'PUT')).status, 200);
  assert.equal((await send(owner, `${path}/share?email=${encodeURIComponent(viewer.email)}`, 'DELETE')).status, 200);
  assert.deepEqual(await list(viewer), []);
  assert.equal((await send(viewer, favorite, 'DELETE')).status, 404);
  assert.equal((await grant(viewer, 'viewer')).status, 200);
  assert.equal((await list(viewer))[0].favorite, false);

  assert.equal((await send(owner, path, 'DELETE')).status, 200);
  assert.deepEqual(await list(editor), []);
  assert.equal((await send(owner, favorite, 'PUT')).status, 404);
  assert.equal((await send(owner, favorite, 'DELETE')).status, 404);
});

test('a migrated board favorite persists after restart and a fresh login', { timeout: 15_000 }, async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const send = (path, method = 'GET', cookie, body) => request(app.url, path, { method, cookie, body });
  const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  const createdAccount = await send('/api/auth/register', 'POST', undefined, { name: 'Alex', ...credentials });
  assert.equal(createdAccount.status, 201);
  const cookie = createdAccount.cookie;
  const create = await send('/api/boards', 'POST', cookie, { name: 'Tableau existant' });
  assert.equal(create.status, 201);
  const board = create.data.board;

  await app.close();
  const legacy = new DatabaseSync(database.path);
  try {
    // Recreate the previous database schema without altering the existing test board or account.
    legacy.exec('DROP TABLE board_favorites;');
  } finally {
    legacy.close();
  }

  app = await startServer(database.path);
  assert.deepEqual((await send('/api/boards', 'GET', cookie)).data.boards, [{ ...board, ownerName: 'Alex', favorite: false }]);
  assert.deepEqual((await send(`/api/boards/${board.id}/favorite`, 'PUT', cookie)).data, { favorite: true });
  assert.equal((await send('/api/auth/logout', 'POST', cookie)).status, 200);
  await app.close();

  app = await startServer(database.path);
  assert.equal((await send('/api/boards', 'GET', cookie)).status, 401);
  const reauthenticated = await send('/api/auth/login', 'POST', undefined, credentials);
  assert.equal(reauthenticated.status, 200);
  assert.notEqual(reauthenticated.cookie, cookie);
  const boards = await send('/api/boards', 'GET', reauthenticated.cookie);
  assert.deepEqual(boards.data.boards, [{ ...board, ownerName: 'Alex', favorite: true }]);
});
