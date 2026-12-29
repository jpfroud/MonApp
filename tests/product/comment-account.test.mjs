import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('un commentaire renvoyé après un changement de compte ne paraît pas sous l’autre nom', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [anne, bruno] = await Promise.all(['Anne', 'Bruno'].map(name => account(app.url, name)));
  const { data: { board: { id } } } = await request(app.url, '/api/boards', { cookie: anne.cookie, method: 'POST', body: { name: 'À deux' } });
  assert.equal((await request(app.url, `/api/boards/${id}/share`, { cookie: anne.cookie, method: 'POST', body: { email: bruno.email, role: 'editor' } })).status, 200);
  const send = (cookie, headers) => request(app.url, `/api/boards/${id}/comments`, { cookie, method: 'POST', headers, body: { text: 'D’Anne', x: 0, y: 0, requestId: randomUUID() } });
  const { status, data } = await send(bruno.cookie, { 'X-Canevif-Account': anne.id });
  assert.deepEqual([status, data.code], [403, 'board_account_changed']);
  assert.deepEqual((await request(app.url, `/api/boards/${id}`, { cookie: anne.cookie })).data.comments, []);
  assert.equal((await send(anne.cookie, { 'X-Canevif-Account': anne.id })).status, 201);
  // Une page ouverte avant la mise à jour ne nomme pas son compte.
  assert.equal((await send(bruno.cookie)).status, 201);
});
