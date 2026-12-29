import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const previous = process.env.CANEVIF_TEXT_BACKGROUND_PREVIOUS;

test('member snapshot advertises only the text backgrounds of live object incarnations', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const owner = await account(app.url, 'Anne');
  const viewer = await account(app.url, 'Benoît');
  const call = (path, method = 'GET', body, actor = owner) => request(app.url, path, {
    cookie: actor.cookie, headers: { 'X-Canevif-Account': actor.id }, method, body,
  });
  const frame = { id: 'public-frame', type: 'frame', x: 25, y: 30, w: 400, h: 240 };
  const paragraph = { id: 'paragraph', type: 'text', x: 45, y: 50, w: 160, h: 70,
    text: 'Repère public', frameParentId: frame.id, fill: '#9eabbc' };
  const untouched = { ...paragraph, id: 'historical-fill' };
  const imported = await call('/api/boards/import', 'POST', { name: 'Fonds de texte', objects: [frame, paragraph, untouched] });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  const { data: { token } } = await call(`${path}/invite`, 'POST', { role: 'viewer' });
  assert.equal((await call('/api/invites/redeem', 'POST', { token }, viewer)).status, 200);

  const db = new DatabaseSync(database.path);
  try {
    const seed = db.prepare(`INSERT INTO board_text_backgrounds (board_id, object_id, generation, applied_revision, color)
      SELECT board_id, id, created_revision, 0, ? FROM board_objects WHERE board_id = ? AND id = ?`);
    assert.throws(() => seed.run('transparent', boardId, paragraph.id), /constraint/iu);
    assert.equal(seed.run('#bde9e1', boardId, paragraph.id).changes, 1);
    assert.equal(seed.run('#e7c2ef', boardId, frame.id).changes, 1);
  } finally { db.close(); }
  async function snapshot(actor, query) {
    const socket = connectBoard(app.url, boardId, actor.cookie, [['account', actor.id], ...query]);
    sockets.push(socket);
    await socket.open;
    return { socket, snapshot: await socket.next(message => message.type === 'snapshot') };
  }
  const { socket, snapshot: current } = await snapshot(owner, [['textBackgrounds', '1']]);
  const { snapshot: reader } = await snapshot(viewer, [['textBackgrounds', '1']]);
  const { snapshot: legacy } = await snapshot(owner, []);
  const { snapshot: ambiguous } = await snapshot(owner, [['textBackgrounds', '1'], ['textBackgrounds', '1']]);
  assert.deepEqual(current.textBackgrounds, [{ objectId: paragraph.id, color: '#bde9e1' }]);
  assert.deepEqual(reader.textBackgrounds, current.textBackgrounds);
  assert.equal(legacy.textBackgrounds, undefined);
  assert.equal(ambiguous.textBackgrounds, undefined);
  assert.deepEqual(reader.objects, legacy.objects);
  assert.deepEqual((await call(path)).data.objects, legacy.objects);
  const rawWrite = { id: randomUUID(), kind: 'update', objectId: paragraph.id, patch: { textBackground: '#ffffff' } };
  socket.send({ type: 'op', op: rawWrite, draftScope: current.draftScope });
  assert.equal((await socket.next(message => message.opId === rawWrite.id)).code, 'invalid_request');
  assert.equal((await call(path)).data.revision, current.revision);

  // Remis tel quel, le texte retrouve son fond ; un autre texte sous le même identifiant n’en hérite pas.
  for (const [fields, backgrounds] of [[{ kind: 'delete', objectId: paragraph.id }, []], [{ kind: 'create', object: paragraph }, current.textBackgrounds],
    [{ kind: 'delete', objectId: paragraph.id }, []], [{ kind: 'create', object: { ...paragraph, text: 'Un autre texte' } }, []]]) {
    const op = { id: randomUUID(), ...fields };
    socket.send({ type: 'op', op, draftScope: current.draftScope });
    await socket.next(message => message.op?.id === op.id);
    assert.deepEqual((await snapshot(owner, [['textBackgrounds', '1']])).snapshot.textBackgrounds, backgrounds);
  }
});

test('a scene field for a text background breaks the previous version’s strict frame projection', {
  skip: previous ? false : 'Set CANEVIF_TEXT_BACKGROUND_PREVIOUS to server/index.mjs of e22d832.',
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
    cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id }, method, body,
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

  const { createCanevifServer } = await import(pathToFileURL(previous).href);
  const { projectVersionEmbedFrame } = await import(pathToFileURL(join(dirname(previous), 'version-embed-scene.mjs')).href);
  assert.deepEqual(projectVersionEmbedFrame([frame, paragraph], frame.id), [frame, paragraph]);

  // Model the candidate JSON representation on this synthetic database, with no change to the running server.
  const db = new DatabaseSync(database.path);
  try {
    const changed = db.prepare(`UPDATE board_objects SET payload = json_set(payload, '$.textBackground', ?)
      WHERE board_id = ? AND id = ?`).run('#bde9e1', boardId, paragraph.id);
    assert.equal(changed.changes, 1);
  } finally { db.close(); }

  const old = createCanevifServer({ dbPath: database.path, staticDir: null, authRateLimit: false });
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

test('a separate background survives the previous binary without changing the embedded frame', {
  skip: previous ? false : 'Set CANEVIF_TEXT_BACKGROUND_PREVIOUS to server/index.mjs of e22d832.',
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
    cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id }, method, body,
  });
  const frame = { id: 'public-frame', type: 'frame', x: 25, y: 30, w: 400, h: 240 };
  const paragraph = { id: 'paragraph', type: 'text', x: 45, y: 50, w: 160, h: 70,
    text: 'Repère public', frameParentId: frame.id, fill: '#9eabbc' };
  const standalone = { id: 'standalone', type: 'text', x: 500, y: 50, w: 160, h: 70, text: 'Paragraphe libre' };
  const imported = await call('/api/boards/import', 'POST', { name: 'Retour de version', objects: [frame, paragraph, standalone] });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const db = new DatabaseSync(database.path);
  try {
    db.prepare(`INSERT INTO board_text_backgrounds (board_id, object_id, generation, applied_revision, color)
      SELECT board_id, id, created_revision, 0, '#bde9e1' FROM board_objects WHERE board_id = ? AND id IN (?, ?)`)
      .run(boardId, paragraph.id, standalone.id);
  } finally { db.close(); }
  const readSnapshot = async () => {
    socket = connectBoard(app.url, boardId, owner.cookie, [['account', owner.id], ['textBackgrounds', '1']]);
    await socket.open;
    return socket.next(message => message.type === 'snapshot');
  };
  async function stop() {
    await socket.close();
    socket = undefined;
    await app.close();
    app = undefined;
  }

  const current = await readSnapshot();
  const frameBackground = { objectId: paragraph.id, color: '#bde9e1' };
  assert.deepEqual(current.textBackgrounds, [frameBackground, { objectId: standalone.id, color: '#bde9e1' }]);
  await stop();

  const { createCanevifServer } = await import(pathToFileURL(previous).href);
  const { projectVersionEmbedFrame } = await import(pathToFileURL(join(dirname(previous), 'version-embed-scene.mjs')).href);
  const old = createCanevifServer({ dbPath: database.path, staticDir: null, authRateLimit: false });
  old.server.listen(0, '127.0.0.1');
  await once(old.server, 'listening');
  app = { url: `http://127.0.0.1:${old.server.address().port}`, close: old.close };
  const earlier = await readSnapshot();
  assert.equal(earlier.textBackgrounds, undefined);
  assert.deepEqual(earlier.objects, current.objects);
  assert.deepEqual(projectVersionEmbedFrame(earlier.objects, frame.id), earlier.objects.filter(object => object.id !== standalone.id));
  const move = { id: randomUUID(), kind: 'update', objectId: paragraph.id, patch: { x: 65 } };
  socket.send({ type: 'op', op: move, draftScope: earlier.draftScope });
  assert.equal((await socket.next(message => message.op?.id === move.id)).revision, earlier.revision + 1);
  const path = `/api/boards/${boardId}`;
  const convert = (scene, target, previousId) => call(`${path}/object-conversion/${standalone.id}`, 'POST', {
    requestId: randomUUID(), draftScope: earlier.draftScope, observedRevision: scene.revision,
    currentObject: scene.objects.find(object => object.id === standalone.id), currentFormat: null, target,
    ...(previousId && { previousId }),
  });
  const converted = await convert((await call(path)).data, 'sticky');
  assert.equal(converted.status, 201);
  assert.equal((await convert((await call(path)).data, 'text', converted.data.receipt.requestId)).status, 201);
  const edited = (await call(path)).data.objects;
  assert.deepEqual(projectVersionEmbedFrame(edited, frame.id), edited.filter(object => object.id !== standalone.id));
  assert.deepEqual(edited.find(object => object.id === paragraph.id), { ...paragraph, x: 65 });
  assert.deepEqual(edited.find(object => object.id === standalone.id), standalone);
  await stop();

  app = await startServer(database.path, { staticDir: null });
  const resumed = await readSnapshot();
  assert.deepEqual(resumed.textBackgrounds, [frameBackground]);
  assert.deepEqual(resumed.objects, edited);
});
