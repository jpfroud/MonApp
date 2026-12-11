import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const previous = process.env.MONAPP_STICKY_FILL_PREVIOUS_SERVER;
const note = (text, fields) => ({ id: randomUUID(), type: 'sticky', text, x: -130, y: 30, w: 160, h: 100, ...fields });

function batch(scene, changes) {
  return { type: 'op-batch', id: randomUUID(), draftScope: scene.draftScope, operations: changes.map(([object, fill]) => ({
    id: randomUUID(), kind: 'update', objectId: object.id, patch: { fill },
    expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null,
      stickyFill: { observedRevision: scene.revision, fill: object.fill ?? null, color: object.color ?? null } },
  })) };
}

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  const options = { staticDir: null, secureCookies: false, authRateLimit: false };
  let app = await startServer(database.path, options);
  const clients = new Set();
  async function stop() {
    await Promise.all([...clients].map(client => client.close()));
    clients.clear();
    const previousApp = app;
    app = undefined;
    await previousApp?.close();
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, reader] = await Promise.all(['Lou Origine', 'Ari Lecture'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path,
    { cookie: actor.cookie, method, body, headers: { 'X-MonApp-Account': actor.id } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Fonds des post-it', objects });
  assert.equal(imported.status, 201, imported.data?.message);
  const boardId = imported.data.board.id;
  const path = '/api/boards/' + boardId;
  assert.equal((await call(owner, path + '/share', 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  async function open(actor = owner) {
    const client = connectBoard(app.url, boardId, actor.cookie, [['account', actor.id]]);
    clients.add(client);
    await client.open;
    return { client, snapshot: await client.next(message => message.type === 'snapshot') };
  }
  async function scene() {
    const response = await call(owner, path);
    assert.equal(response.status, 200);
    return response.data;
  }
  return { owner, reader, path, call, open, scene,
    async restart(factory = startServer) { await stop(); app = await factory(database.path, options); },
  };
}

async function commit(client, command, initialRevision) {
  client.send(command);
  return Promise.all(command.operations.map(async ({ id, objectId, patch }, index) => {
    const event = await client.next(message => message.op?.id === id || message.type === 'batch-error' && message.id === command.id);
    assert.equal(event.type, 'op', event.code);
    assert.deepEqual(event.op, { id, kind: 'update', objectId, patch });
    assert.equal(event.revision, initialRevision + index + 1);
    return event;
  }));
}

async function rejected(client, command, code) {
  client.send(command);
  const result = await client.next(message => message.type === 'batch-error' && message.id === command.id);
  assert.equal(result.code, code, result.message);
}

test('two sticky backgrounds commit, clear and replay with plain legacy-readable scene deltas', async t => {
  const first = note('Repli miel', { color: '#eed383' });
  const second = note('Fond opale', { x: 85, color: '#e5c4c8', fill: '#f5eff2', textColor: '#29263d' });
  const f = await fixture(t, [first, second]);
  const { client: author, snapshot } = await f.open();
  const { client: reader } = await f.open(f.reader);
  assert.equal(snapshot.stickyFillBatches, true);
  const before = await f.scene();
  const command = batch(before, [[first, '#aaffdc'], [second, null]]);
  const readerEvents = command.operations.map(({ id }) => reader.next(message => message.op?.id === id));
  const result = await commit(author, command, before.revision);
  assert.deepEqual(await Promise.all(readerEvents), result);
  const after = await f.scene();
  const { fill, ...secondWithFallback } = second;
  assert.equal(after.revision, before.revision + 2);
  assert.deepEqual(after.objects, [{ ...first, fill: '#aaffdc' }, secondWithFallback]);

  author.send(command);
  for (const [index, operation] of command.operations.entries()) {
    const ack = await author.next(message => message.type === 'ack' && message.opId === operation.id);
    assert.equal(ack.revision, before.revision + index + 1);
  }
  await rejected(author, { ...command, id: randomUUID(), operations: command.operations.toReversed() }, 'operation_id_conflict');
  assert.deepEqual(await f.scene(), after);
});

test('guarded backgrounds reject stale fallback color, locks and malformed cohorts without partial writes', async t => {
  const first = note('Note éditable', { color: '#733b4b' });
  const second = note('Repli initial', { x: 62, color: '#d8deab' });
  const locked = note('Note verrouillée', { x: 240, locked: true });
  const hidden = note('Note masquée', { x: 112, y: 172, opacity: 0 });
  const outside = note('Note hors limites', { x: 840 });
  const empty = note('Note sans surface', { x: 100, y: 170, w: 0 });
  const f = await fixture(t, [first, second, locked, hidden, outside, empty]);
  const [{ client: author }, { client: remote }, { client: reader }] = await Promise.all([f.open(), f.open(), f.open(f.reader)]);
  const initial = await f.scene();
  const stale = batch(initial, [[first, '#fceed8'], [second, '#fceed8']]);
  const op = { id: randomUUID(), kind: 'update', objectId: second.id, patch: { color: '#aed9c3' } };
  remote.send({ type: 'op', draftScope: initial.draftScope, op });
  const colorChange = await author.next(message => message.op?.id === op.id);
  assert.equal(colorChange.type, 'op');
  const current = await f.scene();
  const currentSecond = current.objects.find(({ id }) => id === second.id);

  await rejected(author, stale, 'sticky_fill_changed');
  await rejected(author, batch(current, [[first, '#fceed8'], [locked, '#fceed8']]), 'object_locked');
  await rejected(author, batch(current, [[first, '#fceed8'], [hidden, '#fceed8']]), 'frame_layout_changed');
  await rejected(author, batch(current, [[first, '#fceed8'], [empty, '#fceed8']]), 'frame_layout_changed');
  const readOnly = batch(current, [[first, '#fceed8'], [currentSecond, '#fceed8']]);
  delete readOnly.draftScope;
  await rejected(reader, readOnly, 'forbidden');

  const mixed = batch(current, [[first, '#fceed8'], [currentSecond, '#fceed8']]);
  delete mixed.operations[1].expectedFrameLayout;
  await rejected(author, mixed, 'invalid_request');
  const noScope = batch(current, [[first, '#fceed8'], [currentSecond, '#fceed8']]);
  delete noScope.draftScope;
  await rejected(author, noScope, 'invalid_request');
  const single = batch(current, [[first, '#fceed8']]);
  await rejected(author, single, 'invalid_request');
  assert.deepEqual(await f.scene(), current);

  const limits = await f.call(f.owner, f.path + '/appearance/canvas-bounds', 'PATCH',
    { expectedVersion: 0, bounds: { width: 720, height: 420 }, draftScope: current.draftScope });
  assert.equal(limits.status, 200, limits.data?.message);
  await rejected(author, batch(current, [[first, '#fceed8'], [outside, '#fceed8']]), 'frame_layout_changed');
  assert.deepEqual((await f.scene()).objects, current.objects);

  const lockPath = f.path + '/object-lock/' + currentSecond.id;
  const unlocked = await f.call(f.owner, lockPath);
  assert.equal(unlocked.status, 200);
  const protectedLock = await f.call(f.owner, lockPath, 'PUT', {
    operationId: randomUUID(), draftScope: current.draftScope, expectedGeneration: unlocked.data.generation,
    expectedToken: unlocked.data.token, mode: 'facilitator',
  });
  assert.equal(protectedLock.status, 200, protectedLock.data?.message);
  const protectedScene = await f.scene();
  await rejected(author, batch(protectedScene, [[first, '#fceed8'], [currentSecond, '#fceed8']]), 'object_locked');
  assert.deepEqual(await f.scene(), protectedScene);
});

test('a predecessor reads confirmed fills and refuses the guarded batch', {
  skip: previous ? false : 'Set MONAPP_STICKY_FILL_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const first = note('Fond confirmé', { color: '#f2e4a6' });
  const second = note('Retour au repli', { x: 170, fill: '#b5dbc9' });
  const f = await fixture(t, [first, second]);
  const { client } = await f.open();
  const before = await f.scene();
  await commit(client, batch(before, [[first, '#b9d1f6'], [second, null]]), before.revision);
  const confirmed = await f.scene();

  const { createMonAppServer } = await import(pathToFileURL(previous).href);
  await f.restart(async (dbPath, options) => {
    const app = createMonAppServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: 'http://127.0.0.1:' + app.server.address().port, close: app.close };
  });
  const { client: old, snapshot } = await f.open();
  assert.equal(snapshot.stickyFillBatches, undefined);
  assert.deepEqual(snapshot.objects, confirmed.objects);
  await rejected(old, batch(confirmed, confirmed.objects.map(object => [object, '#f6cdb9'])), 'invalid_request');
  const op = { id: randomUUID(), kind: 'update', objectId: first.id, patch: { text: 'Libellé historique' } };
  old.send({ type: 'op', draftScope: snapshot.draftScope, op });
  const edited = await old.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(edited.type, 'op', edited.code);

  await f.restart();
  const resumed = await f.scene();
  assert.equal(resumed.revision, confirmed.revision + 1);
  assert.deepEqual(resumed.objects, [{ ...confirmed.objects[0], text: 'Libellé historique' }, confirmed.objects[1]]);
});
