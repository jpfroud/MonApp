import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const infinite = { version: 0, bounds: null };
const bounded = { version: 1, bounds: { width: 640, height: 480 } };

async function fixture(t) {
  const db = await temporaryDatabase();
  let app = await startServer(db.path, { staticDir: null });
  const connections = new Set();
  async function stop() {
    await Promise.all([...connections].map(connection => connection.close()));
    connections.clear();
    await app?.close();
    app = undefined;
  }
  t.after(async () => { try { await stop(); } finally { await db.close(); } });
  const [owner, editor, viewer, outsider] = await Promise.all(['Lou', 'Jo', 'Ari', 'Léa'].map(name => account(app.url, name)));
  const object = { id: randomUUID(), type: 'sticky', text: 'À retrouver', x: 1800, y: 1200, w: 200, h: 140 };
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Canevas réglable', objects: [object] } });
  assert.equal(imported.status, 201);
  const id = imported.data.board.id;
  const board = `/api/boards/${id}`;
  const path = `${board}/appearance/canvas-bounds`;
  const call = (actor, endpoint, method = 'GET', body, headers = {}) => request(app.url, endpoint, { cookie: actor?.cookie, method, body,
    headers: { ...(actor && { 'X-MonApp-Account': actor.id }), ...headers },
  });
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${board}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor, capable = true) {
    const connection = connectBoard(app.url, id, actor.cookie, capable ? [['account', actor.id], ['canvasBounds', '1']] : []);
    connections.add(connection);
    await connection.open;
    return { connection, snapshot: await connection.next(item => item.type === 'snapshot') };
  }
  const get = actor => call(actor, path);
  const save = (actor, expectedVersion, bounds, draftScope) => call(actor, path, 'PATCH', { expectedVersion, bounds, draftScope });
  return { owner, editor, viewer, outsider, object, path, board, call, open, get, save,
    async restart(factory = startServer) { await stop(); app = await factory(db.path, { staticDir: null }); },
  };
}

test('only the owner can bound an existing canvas, and opted-in members see the nondestructive change', async t => {
  const f = await fixture(t);
  const [owner, editor, reader, oldClient] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.viewer), f.open(f.viewer, false)]);
  assert.deepEqual(owner.snapshot.canvasBounds, infinite);
  assert.deepEqual(reader.snapshot.canvasBounds, infinite);
  assert.equal(Object.hasOwn(oldClient.snapshot, 'canvasBounds'), false);
  const foreign = [];
  oldClient.connection.socket.on('message', raw => {
    const value = JSON.parse(String(raw));
    if (value.type === 'board-canvas-bounds') foreign.push(value);
  });
  assert.equal((await f.get(f.outsider)).status, 404);
  assert.equal((await f.get(null)).status, 401);
  assert.equal((await f.call(f.owner, f.path, 'GET', undefined, { 'X-MonApp-Account': f.viewer.id })).status, 403);
  assert.equal((await f.save(f.editor, 0, bounded.bounds, editor.snapshot.draftScope)).status, 403);
  assert.equal((await f.save(f.viewer, 0, bounded.bounds, owner.snapshot.draftScope)).status, 403);
  assert.equal((await f.save(f.owner, 0, { width: 60_001, height: 480 }, owner.snapshot.draftScope)).status, 400);
  assert.equal((await f.save(f.owner, 0, { width: 640.5, height: 480 }, owner.snapshot.draftScope)).status, 400);
  assert.equal((await f.save(f.owner, 0, bounded.bounds, randomUUID())).data.code, 'write_scope_changed');
  const initial = await f.call(f.owner, f.board);
  const saved = await f.save(f.owner, 0, bounded.bounds, owner.snapshot.draftScope);
  assert.deepEqual(saved.data.canvasBounds, bounded);
  assert.deepEqual(await reader.connection.next(item => item.type === 'board-canvas-bounds'), { type: 'board-canvas-bounds', canvasBounds: bounded });
  assert.deepEqual((await f.get(f.viewer)).data.canvasBounds, bounded);
  assert.equal((await f.save(f.owner, 0, null, owner.snapshot.draftScope)).data.code, 'board_canvas_bounds_changed');
  assert.deepEqual((await f.save(f.owner, 1, bounded.bounds, owner.snapshot.draftScope)).data.canvasBounds, bounded);

  assert.equal((await f.call(f.owner, `${f.board}/appearance`, 'PATCH', { background: 'mint', draftScope: owner.snapshot.draftScope })).status, 200);
  await oldClient.connection.next(item => item.type === 'board-background' && item.background === 'mint');
  assert.deepEqual(foreign, []);
  const later = await f.call(f.owner, f.board);
  assert.deepEqual(later.data.objects, initial.data.objects);
  assert.equal(later.data.revision, initial.data.revision);
  assert.deepEqual((await f.get(f.viewer)).data.canvasBounds, bounded);
  await f.restart();
  assert.deepEqual((await f.get(f.viewer)).data.canvasBounds, bounded);
  const { snapshot } = await f.open(f.owner);
  assert.deepEqual((await f.save(f.owner, 1, null, snapshot.draftScope)).data.canvasBounds, { version: 2, bounds: null });
  assert.equal((await f.save(f.owner, 0, bounded.bounds, snapshot.draftScope)).data.code, 'board_canvas_bounds_changed');
  const extreme = { width: 60_000, height: 320 };
  assert.deepEqual((await f.save(f.owner, 2, extreme, snapshot.draftScope)).data.canvasBounds, { version: 3, bounds: extreme });
});

const previous = process.env.MONAPP_CANVAS_BOUNDS_PREVIOUS;

test('the previous binary edits the background on the same board without discarding its dimensions', {
  skip: previous ? false : 'Set MONAPP_CANVAS_BOUNDS_PREVIOUS to server/index.mjs from the exact predecessor.',
}, async t => {
  const f = await fixture(t);
  const { snapshot } = await f.open(f.owner);
  assert.deepEqual((await f.save(f.owner, 0, bounded.bounds, snapshot.draftScope)).data.canvasBounds, bounded);
  const { createMonAppServer } = await import(pathToFileURL(previous).href);
  await f.restart(async (dbPath, options) => {
    const app = createMonAppServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
  });
  const legacy = await f.open(f.owner);
  assert.equal(Object.hasOwn(legacy.snapshot, 'canvasBounds'), false);
  assert.equal((await f.get(f.owner)).status, 404);
  const oldWrite = await f.call(f.owner, `${f.board}/appearance`, 'PATCH', { background: 'lilac', draftScope: legacy.snapshot.draftScope });
  assert.deepEqual(oldWrite.data, { background: 'lilac' });
  await f.restart();
  const modern = await f.open(f.viewer);
  assert.deepEqual(modern.snapshot.canvasBounds, bounded);
  assert.equal(modern.snapshot.board.background, 'lilac');
  assert.deepEqual(modern.snapshot.objects, legacy.snapshot.objects);
});
