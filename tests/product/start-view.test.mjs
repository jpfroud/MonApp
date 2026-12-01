import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('the board opening view is readable only with board access and writable only by its owner', async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, reader, outsider] = await Promise.all([
    account(app.url, 'Karim'), account(app.url, 'Anne'), account(app.url, 'Dominique'),
  ]);
  const send = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const { board } = (await send(owner, '/api/boards', 'POST', { name: 'Vue durable' })).data;
  const path = `/api/boards/${board.id}`;
  const edit = `${path}/start-view`;
  const state = { x: 3400.25, y: -1660.5, zoom: 1.25 };
  assert.equal((await send(owner, `${path}/share`, 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  assert.equal((await send(owner, path)).data.startView, null);
  assert.equal((await send(reader, edit, 'PUT', state)).status, 403);
  assert.equal((await send(reader, edit, 'DELETE')).status, 403);
  assert.equal((await send(outsider, edit, 'PUT', state)).status, 404);
  assert.equal((await send(outsider, path)).status, 404);
  for (const invalid of [{ ...state, x: '3400' }, { ...state, y: -1e9 }, { ...state, zoom: 0 }, { ...state, zoom: 5 }]) {
    assert.equal((await send(owner, edit, 'PUT', invalid)).status, 400);
  }
  assert.deepEqual((await send(owner, edit, 'PUT', state)).data.startView, state);
  assert.deepEqual((await send(owner, edit, 'PUT', state)).data.startView, state);
  assert.deepEqual((await send(reader, `${path}?metadata=1`)).data.startView, state);

  await app.close();
  app = await startServer(database.path);
  const snapshot = (await send(reader, path)).data;
  assert.deepEqual(snapshot.startView, state);
  assert.equal(snapshot.revision, 0);
  assert.deepEqual(snapshot.objects, []);
  assert.equal((await send(owner, edit, 'DELETE')).data.startView, null);
  assert.equal((await send(reader, path)).data.startView, null);
  await send(owner, path, 'DELETE');
  assert.equal((await send(owner, edit, 'PUT', state)).status, 404);
});
