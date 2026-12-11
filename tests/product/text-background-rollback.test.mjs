import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const previous = process.env.MONAPP_TEXT_BACKGROUND_PREVIOUS;

test('a scene field for a text background breaks the previous version’s strict frame projection', {
  skip: previous ? false : 'Set MONAPP_TEXT_BACKGROUND_PREVIOUS to server/index.mjs of e22d832.',
}, async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { staticDir: null });
  let socket;
  t.after(async () => {
    try { await socket?.close(); }
    finally { try { await app?.close(); } finally { await database.close(); } }
  });
  const owner = await account(app.url, 'Anne');
  const call = (path, method = 'GET', body) => request(app.url, path, {
    cookie: owner.cookie, headers: { 'X-MonApp-Account': owner.id }, method, body,
  });
  const frame = { id: 'public-frame', type: 'frame', x: 25, y: 30, w: 400, h: 240 };
  const paragraph = { id: 'paragraph', type: 'text', x: 45, y: 50, w: 160, h: 70,
    text: 'Repère public', frameParentId: frame.id, fill: '#9eabbc' };
  const imported = await call('/api/boards/import', 'POST', { name: 'Retour de version', objects: [frame, paragraph] });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  await app.close();
  app = undefined;

  const { createMonAppServer } = await import(pathToFileURL(previous).href);
  const { projectVersionEmbedFrame } = await import(pathToFileURL(join(dirname(previous), 'version-embed-scene.mjs')).href);
  assert.deepEqual(projectVersionEmbedFrame([frame, paragraph], frame.id), [frame, paragraph]);

  // Model the candidate JSON representation on this synthetic database, with no change to the running server.
  const db = new DatabaseSync(database.path);
  try {
    const changed = db.prepare(`UPDATE board_objects SET payload = json_set(payload, '$.textBackground', ?)
      WHERE board_id = ? AND id = ?`).run('#bde9e1', boardId, paragraph.id);
    assert.equal(changed.changes, 1);
  } finally { db.close(); }

  const old = createMonAppServer({ dbPath: database.path, staticDir: null, authRateLimit: false });
  old.server.listen(0, '127.0.0.1');
  await once(old.server, 'listening');
  app = { url: `http://127.0.0.1:${old.server.address().port}`, close: old.close };
  socket = connectBoard(app.url, boardId, owner.cookie, [['account', owner.id]]);
  await socket.open;
  const snapshot = await socket.next(message => message.type === 'snapshot');
  const background = { textBackground: '#bde9e1' };
  assert.deepEqual(snapshot.objects.find(object => object.id === paragraph.id), { ...paragraph, ...background });
  assert.equal(projectVersionEmbedFrame(snapshot.objects, frame.id), null);

  const move = { id: randomUUID(), kind: 'update', objectId: paragraph.id, patch: { x: 65 } };
  socket.send({ type: 'op', op: move, draftScope: snapshot.draftScope });
  assert.equal((await socket.next(message => message.op?.id === move.id)).revision, snapshot.revision + 1);
  const edited = (await call(path)).data.objects;
  assert.deepEqual(edited.find(object => object.id === paragraph.id), { ...paragraph, x: 65, ...background });
  assert.equal(projectVersionEmbedFrame(edited, frame.id), null);
});
