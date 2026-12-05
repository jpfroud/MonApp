import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const allowed = { active: false, images: true, drawing: true };
const prepared = { active: false, images: false, drawing: false };
const running = { ...prepared, active: true };
const object = (type, fields = {}) => ({ id: randomUUID(), x: 90, y: 120, w: 200, h: 140, type, ...fields });
const pen = () => object('pen', { points: [{ x: 0, y: 0 }, { x: 24, y: 35 }, { x: 57, y: 38 }] });
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAScARwcAAAAASUVORK5CYII=';
const create = object => ({ id: randomUUID(), kind: 'create', object });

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
  const image = object('image', { url: pixel });
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Outils de recette', objects: [image] } });
  assert.equal(imported.status, 201);
  const id = imported.data.board.id;
  const board = `/api/boards/${id}`;
  const endpoint = `${board}/workshop/tools`;
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path, { cookie: actor?.cookie, method, body,
    headers: { ...(actor && { 'X-MonApp-Account': actor.id }), ...headers },
  });
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${board}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor, capable = true) {
    const connection = connectBoard(app.url, id, actor.cookie, capable ? [['account', actor.id], ['workshopTools', '1']] : []);
    connections.add(connection);
    await connection.open;
    return { connection, snapshot: await connection.next(item => item.type === 'snapshot') };
  }
  function send(client, op, accept = item => item.op?.id === op.id || item.opId === op.id) {
    const waiting = client.connection.next(accept);
    client.connection.send({ type: 'op', draftScope: client.snapshot.draftScope, op });
    return waiting;
  }
  async function scene() {
    const { data: { revision, objects } } = await call(owner, board);
    return { revision, objects };
  }
  return { owner, editor, viewer, outsider, image, endpoint, call, open, scene, send,
    save: (actor, scope, expectedVersion, settings) => call(actor, endpoint, 'PATCH', { ...settings, expectedVersion, draftScope: scope }),
    async restart(factory = startServer) { await stop(); app = await factory(db.path, { staticDir: null }); },
  };
}

test('workshop tools restrict actual writes, preserve earlier receipts and retain choices between runs', async t => {
  const f = await fixture(t);
  const [owner, editor, viewer, oldClient] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.viewer), f.open(f.editor, false)]);
  const scope = owner.snapshot.draftScope;
  assert.deepEqual(owner.snapshot.workshopTools, { ...allowed, version: 0 });
  assert.deepEqual(viewer.snapshot.workshopTools, { ...allowed, version: 0 });
  assert.equal(Object.hasOwn(oldClient.snapshot, 'workshopTools'), false);
  assert.equal((await f.call(null, f.endpoint)).status, 401);
  assert.equal((await f.call(f.outsider, f.endpoint)).status, 404);
  assert.equal((await f.call(f.owner, f.endpoint, 'GET', undefined, { 'X-MonApp-Account': f.editor.id })).status, 403);
  assert.equal((await f.save(f.editor, editor.snapshot.draftScope, 0, running)).status, 403);
  assert.deepEqual((await f.save(f.owner, scope, 0, prepared)).data.workshopTools, { ...prepared, version: 1 });
  const before = create(pen());
  const first = await f.send(editor, before);
  assert.equal(first.type, 'op', first.code);
  const firstScene = await f.scene();
  assert.deepEqual((await f.save(f.owner, scope, 1, running)).data.workshopTools, { ...running, version: 2 });
  assert.deepEqual(await viewer.connection.next(item => item.type === 'workshop-tools' && item.workshopTools.version === 2),
    { type: 'workshop-tools', workshopTools: { ...running, version: 2 } });
  assert.equal((await f.save(f.owner, scope, 1, allowed)).data.code, 'workshop_tools_changed');
  assert.equal((await f.send(editor, before, item => item.type === 'ack' && item.opId === before.id)).revision, first.revision);
  const rejected = create(pen());
  assert.equal((await f.send(editor, rejected)).code, 'workshop_tool_restricted');
  assert.equal((await f.send(oldClient, create(object('image', { url: pixel })))).code, 'workshop_tool_restricted');
  assert.equal((await f.send(editor, { id: randomUUID(), kind: 'update', objectId: f.image.id, patch: { url: pixel } })).code, 'workshop_tool_restricted');
  const batch = [create(object('sticky', { text: 'Doit rester absent si le lot échoue' })), create(pen())];
  editor.connection.send({ type: 'op-batch-create', id: batch[0].id, draftScope: editor.snapshot.draftScope, operations: batch });
  assert.equal((await editor.connection.next(item => item.type === 'batch-error' && item.id === batch[0].id)).code, 'workshop_tool_restricted');
  assert.deepEqual(await f.scene(), firstScene);
  const move = { id: randomUUID(), kind: 'update', objectId: f.image.id, patch: { x: 140 } };
  assert.equal((await f.send(editor, move)).type, 'op');
  assert.equal((await f.send(owner, create(pen()))).type, 'op');
  assert.equal((await f.send(editor, create(object('sticky', { text: 'Contribution autorisée' })))).type, 'op');
  await f.restart();
  assert.deepEqual((await f.call(f.viewer, f.endpoint)).data.workshopTools, { ...running, version: 2 });
  const currentOwner = await f.open(f.owner);
  const currentEditor = await f.open(f.editor);
  assert.deepEqual((await f.save(f.owner, currentOwner.snapshot.draftScope, 2, prepared)).data.workshopTools, { ...prepared, version: 3 });
  assert.equal((await f.send(currentEditor, rejected)).code, 'workshop_tool_restricted');
  assert.equal((await f.send(currentEditor, create(pen()))).type, 'op');
});

const previous = process.env.MONAPP_WORKSHOP_TOOLS_PREVIOUS;

test('the previous binary cannot commit restricted scene changes while an atelier is active', {
  skip: previous ? false : 'Set MONAPP_WORKSHOP_TOOLS_PREVIOUS to server/index.mjs of the exact predecessor.',
}, async t => {
  const f = await fixture(t);
  const { snapshot } = await f.open(f.owner);
  assert.deepEqual((await f.save(f.owner, snapshot.draftScope, 0, running)).data.workshopTools, { ...running, version: 1 });
  const initial = await f.scene();
  const { createMonAppServer } = await import(pathToFileURL(previous).href);
  await f.restart(async (dbPath, options) => {
    const app = createMonAppServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
  });
  const oldEditor = await f.open(f.editor);
  assert.equal(Object.hasOwn(oldEditor.snapshot, 'workshopTools'), false);
  assert.equal((await f.call(f.owner, f.endpoint)).status, 404);
  assert.equal((await f.send(oldEditor, create(pen()))).type, 'error');
  assert.equal((await f.send(oldEditor, create(object('image', { url: pixel })))).type, 'error');
  const batch = [create(object('sticky', { text: 'Lot historique incomplet' })), create(pen())];
  oldEditor.connection.send({ type: 'op-batch-create', id: batch[0].id, draftScope: oldEditor.snapshot.draftScope, operations: batch });
  assert.equal((await oldEditor.connection.next(item => item.type === 'batch-error' && item.id === batch[0].id)).code, 'internal_error');
  assert.deepEqual(await f.scene(), initial);
  assert.equal((await f.send(oldEditor, create(object('sticky', { text: 'Outil conservé' })))).type, 'op');
  await f.restart();
  assert.deepEqual((await f.call(f.viewer, f.endpoint)).data.workshopTools, { ...running, version: 1 });
  assert.equal((await f.scene()).objects.filter(item => item.type === 'sticky').length, 1);
});
