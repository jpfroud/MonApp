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
    headers: { ...(actor && { 'X-Canevif-Account': actor.id }), ...headers },
  });
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${board}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor, capable = true, center = false) {
    const connection = connectBoard(app.url, id, actor.cookie, capable
      ? [['account', actor.id], ['canvasBounds', '1'], ...(center ? [['canvasCenter', '1']] : [])] : []);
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
  assert.equal((await f.call(f.owner, f.path, 'GET', undefined, { 'X-Canevif-Account': f.viewer.id })).status, 403);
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

test('un cadre placé sur le contenu garde son centre, et une page qui l’ignore n’en montre aucun', async t => {
  const f = await fixture(t);
  const [owner, former] = await Promise.all([f.open(f.owner, true, true), f.open(f.viewer)]);
  assert.equal(owner.snapshot.canvasCenter, true);
  assert.equal(Object.hasOwn(former.snapshot, 'canvasCenter'), false);
  const { draftScope } = owner.snapshot;
  const around = { width: 640, height: 480, x: 1900, y: 1270 };
  for (const invalid of [{ width: 640, height: 480, x: 1900 }, { ...around, x: 0.5 }, { ...around, y: 1e9 }, { ...around, z: 1 }]) {
    assert.equal((await f.save(f.owner, 0, invalid, draftScope)).status, 400);
  }
  const before = await f.call(f.owner, f.board);
  assert.deepEqual((await f.save(f.owner, 0, around, draftScope)).data.canvasBounds, { version: 1, bounds: around });
  assert.deepEqual((await owner.connection.next(item => item.type === 'board-canvas-bounds')).canvasBounds, { version: 1, bounds: around });
  assert.deepEqual((await former.connection.next(item => item.type === 'board-canvas-bounds')).canvasBounds, { version: 1, bounds: null });
  const after = await f.call(f.owner, f.board);
  assert.deepEqual(after.data.objects, before.data.objects);
  assert.equal(after.data.revision, before.data.revision);

  await f.restart();
  const reopened = await f.open(f.owner, true, true);
  assert.deepEqual(reopened.snapshot.canvasBounds, { version: 1, bounds: around });
  assert.deepEqual((await f.open(f.viewer)).snapshot.canvasBounds, { version: 1, bounds: null });
  const scope = reopened.snapshot.draftScope;
  // Déplacer le cadre sans changer sa taille est un changement ; revenir à l’origine efface le centre.
  assert.deepEqual((await f.save(f.owner, 1, { ...around, x: -40 }, scope)).data.canvasBounds, { version: 2, bounds: { ...around, x: -40 } });
  assert.deepEqual((await f.save(f.owner, 2, { width: 640, height: 480, x: 0, y: 0 }, scope)).data.canvasBounds, { version: 3, bounds: bounded.bounds });
  assert.deepEqual((await f.get(f.owner)).data.canvasBounds, { version: 3, bounds: bounded.bounds });
});

test('le serveur juge la place d’un objet d’après le centre du cadre', async () => {
  const { centeredOnCanvas, fitsOnCanvas } = await import('../../server/canvas-area.mjs');
  const { isSelectionLockTarget } = await import('../../server/sticky-lock-batch.mjs');
  const { imageSizeWithinCanvas } = await import('../../server/image-sizing.mjs');
  const bounds = { width: 640, height: 480, x: 1900, y: 1270 };
  const note = { type: 'sticky', x: 1800, y: 1200, w: 200, h: 140 };
  assert.equal(isSelectionLockTarget(note, bounds), true);
  assert.equal(isSelectionLockTarget(note, { width: 640, height: 480 }), false);
  assert.equal(imageSizeWithinCanvas(note, bounds), true);
  assert.equal(imageSizeWithinCanvas({ ...note, x: 2100 }, bounds), false);
  // Centre sur le bord : dessus, mais pas en entier.
  const edge = { ...note, x: 2220 - 100 };
  assert.deepEqual([centeredOnCanvas(bounds, edge), fitsOnCanvas(bounds, edge)], [true, false]);
  assert.deepEqual([centeredOnCanvas(null, note), fitsOnCanvas(undefined, note)], [true, true]);
});

const previous = process.env.CANEVIF_CANVAS_BOUNDS_PREVIOUS;

test('the previous binary edits the background on the same board without discarding its dimensions', {
  skip: previous ? false : 'Set CANEVIF_CANVAS_BOUNDS_PREVIOUS to server/index.mjs from the exact predecessor.',
}, async t => {
  const f = await fixture(t);
  const { snapshot } = await f.open(f.owner);
  assert.deepEqual((await f.save(f.owner, 0, bounded.bounds, snapshot.draftScope)).data.canvasBounds, bounded);
  const { createCanevifServer } = await import(pathToFileURL(previous).href);
  await f.restart(async (dbPath, options) => {
    const app = createCanevifServer({ dbPath, ...options });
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
