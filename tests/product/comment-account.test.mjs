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

test('modifier, déplacer, résoudre ou supprimer un commentaire vaut pour le compte affiché, jamais pour un autre', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [anne, bruno] = await Promise.all(['Anne', 'Bruno'].map(name => account(app.url, name)));
  const { data: { board: { id } } } = await request(app.url, '/api/boards', { cookie: anne.cookie, method: 'POST', body: { name: 'À deux' } });
  assert.equal((await request(app.url, `/api/boards/${id}/share`, { cookie: anne.cookie, method: 'POST', body: { email: bruno.email, role: 'editor' } })).status, 200);
  const { data: { comment } } = await request(app.url, `/api/boards/${id}/comments`, { cookie: anne.cookie, method: 'POST', body: { text: 'D’Anne', x: 0, y: 0, requestId: randomUUID() } });
  const path = `/api/boards/${id}/comments/${comment.id}`;
  const changes = [['PATCH', path, { resolved: true }], ['PATCH', path, { text: 'Récrit', expectedVersion: comment.version ?? 0 }],
    ['PATCH', path, { place: { x: 5, y: 5 }, expectedVersion: comment.version ?? 0 }], ['DELETE', `${path}?expectedVersion=${comment.version ?? 0}`]];
  for (const [method, address, body] of changes) {
    const { status, data } = await request(app.url, address, { cookie: anne.cookie, method, body, headers: { 'X-Canevif-Account': bruno.id } });
    assert.deepEqual([status, data.code], [403, 'board_account_changed']);
  }
  const [kept] = (await request(app.url, `/api/boards/${id}`, { cookie: anne.cookie })).data.comments;
  assert.deepEqual([kept.text, Boolean(kept.resolved)], ['D’Anne', false]);
  assert.equal((await request(app.url, path, { cookie: anne.cookie, method: 'PATCH', body: { resolved: true }, headers: { 'X-Canevif-Account': anne.id } })).status, 200);
  // Une page ouverte avant la mise à jour ne nomme pas son compte.
  assert.equal((await request(app.url, path, { cookie: anne.cookie, method: 'PATCH', body: { resolved: false } })).status, 200);
});
