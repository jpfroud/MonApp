import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('a pinned board import is atomic and replays the same board through a restart', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { staticDir: null, secureCookies: false });
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const [owner, other] = await Promise.all([account(app.url, 'Propriétaire'), account(app.url, 'Autre compte')]);
  const id = randomUUID();
  const objects = [
    { id: 'begin', type: 'ellipse', x: 10, y: 20, w: 180, h: 100, text: 'Ouverture' },
    { id: 'loop', type: 'connector', x: 100, y: 70, w: 0, h: 0, fromId: 'begin', toId: 'begin', lineAnchors: 'outline' },
  ];
  const valid = { importId: id, name: 'Décision', objects };
  async function send(body, actor = owner, pin = actor.id) {
    const response = await fetch(`${app.url}/api/boards/import`, {
      method: 'POST', headers: { Cookie: actor.cookie, 'Content-Type': 'application/json', ...(pin && { 'X-Canevif-Account': pin }) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, data: await response.json() };
  }
  const get = (path, actor = owner, method = 'GET') => request(app.url, path, { method, cookie: actor.cookie });
  assert.equal((await send(valid, owner, null)).status, 403);
  assert.equal((await send(valid, other, owner.id)).status, 403);
  const orphan = { id: 'orphan', type: 'frame', x: 0, y: 0, w: 80, h: 80, frameParentId: 'absent' };
  assert.equal((await send({ ...valid, objects: [...objects, orphan] })).status, 400);
  assert.equal((await get('/api/boards')).data.boards.length, 0);

  const [first, second] = await Promise.all([send(valid), send(valid)]);
  assert.equal(first.status, 201);
  assert.deepEqual(second, first);
  const board = first.data.board;
  const path = `/api/boards/${board.id}`;
  assert.equal((await get(path, other)).status, 404);
  assert.equal((await send({ ...valid, name: 'Nom modifié' })).status, 409);
  assert.equal((await get('/api/boards')).data.boards.length, 1);

  await app.close();
  app = undefined;
  app = await startServer(database.path, { staticDir: null, secureCookies: false });
  assert.deepEqual(await send(valid), first);
  const snapshot = await get(path);
  assert.equal(snapshot.data.revision, 0);
  assert.deepEqual(snapshot.data.objects, objects);
  const otherImport = await send(valid, other);
  assert.equal(otherImport.status, 201);
  assert.notEqual(otherImport.data.board.id, board.id);
  assert.equal((await get(path, owner, 'DELETE')).status, 200);
  assert.equal((await send(valid)).status, 404);
  assert.equal((await get('/api/boards')).data.boards.length, 0);

  const db = new DatabaseSync(database.path);
  try {
    assert.equal(db.prepare('SELECT count(*) as n FROM board_import_requests').get().n, 2);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
});
