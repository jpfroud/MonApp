import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const previous = process.env.CANEVIF_STICKY_FILL_PREVIOUS_SERVER;
const previousTextSize = process.env.CANEVIF_STICKY_TEXT_SIZE_PREVIOUS_SERVER;
const note = (text, fields) => ({ id: randomUUID(), type: 'sticky', text, x: -130, y: 30, w: 160, h: 100, ...fields });

function batch(scene, changes) {
  return { type: 'op-batch', id: randomUUID(), draftScope: scene.draftScope, operations: changes.map(([object, fill]) => ({
    id: randomUUID(), kind: 'update', objectId: object.id, patch: { fill },
    expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null,
      stickyFill: { observedRevision: scene.revision, fill: object.fill ?? null, color: object.color ?? null } },
  })) };
}

function textSizeBatch(scene, changes) {
  return { type: 'op-batch', id: randomUUID(), draftScope: scene.draftScope, operations: changes.map(([object, fontSize]) => ({
    id: randomUUID(), kind: 'update', objectId: object.id, patch: { fontSize },
    expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null,
      stickyTextSize: { observedRevision: scene.revision, fontSize: object.fontSize ?? null } },
  })) };
}

function typography(scene, objects, field, values) {
  return { type: 'op-batch', id: randomUUID(), draftScope: scene.draftScope, operations: objects.map((object, index) => ({
    id: randomUUID(), kind: 'update', objectId: object.id, patch: { [field]: values[index] },
    expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null,
      stickyTypography: { observedRevision: scene.revision, field, value: object[field] ?? null } },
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
    { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id } });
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

async function restartWithServer(fixture, serverPath) {
  const { createCanevifServer } = await import(pathToFileURL(serverPath).href);
  await fixture.restart(async (dbPath, options) => {
    const app = createCanevifServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: 'http://127.0.0.1:' + app.server.address().port, close: app.close };
  });
}

test('sticky typography applies one property at a time and restores implicit values without exposing guards', async t => {
  const first = note('A', { fontWeight: 'bold', textAlign: 'left', stickySketch: [[[200, 300], [750, 300]]] });
  const second = note('B', { x: 90, fontStyle: 'italic', fontSize: 24 });
  const f = await fixture(t, [first, second]);
  const { client: author, snapshot } = await f.open();
  const { client: reader } = await f.open(f.reader);
  assert.equal(snapshot.stickyTypographyBatches, true);
  for (const [field, value] of [['fontWeight', 'bold'], ['fontStyle', 'italic'], ['textAlign', 'right']]) {
    const initial = await f.scene();
    const command = typography(initial, initial.objects, field, [value, value]);
    const read = command.operations.map(({ id }) => reader.next(message => message.op?.id === id));
    const result = await commit(author, command, initial.revision);
    assert.deepEqual(await Promise.all(read), result);
    author.send(command);
    for (const [index, operation] of command.operations.entries()) {
      const ack = await author.next(message => message.type === 'ack' && message.opId === operation.id);
      assert.equal(ack.revision, initial.revision + index + 1);
    }
    await rejected(author, { ...command, id: randomUUID(), operations: command.operations.toReversed() }, 'operation_id_conflict');
    const changed = await f.scene();
    assert.deepEqual(changed.objects, initial.objects.map(object => ({ ...object, [field]: value })));
    const undo = typography(changed, changed.objects, field, initial.objects.map(object => object[field] ?? null));
    await commit(author, undo, changed.revision);
    assert.deepEqual((await f.scene()).objects, initial.objects);
  }
});

test('sticky typography rejects mixed properties, locks, stale values and read-only access without partial writes', async t => {
  const first = note('A', {});
  const second = note('B', { x: 60 });
  const locked = note('C', { x: 240, locked: true });
  const paragraph = { ...note('D', { x: 430 }), type: 'text' };
  const f = await fixture(t, [first, second, locked, paragraph]);
  const [{ client: author }, { client: remote }, { client: reader }] = await Promise.all([f.open(), f.open(), f.open(f.reader)]);
  const before = await f.scene();
  const stale = typography(before, [first, second], 'fontStyle', ['italic', 'italic']);
  const op = { id: randomUUID(), kind: 'update', objectId: second.id, patch: { fontStyle: 'normal' } };
  remote.send({ type: 'op', draftScope: before.draftScope, op });
  await author.next(message => message.op?.id === op.id);
  const scene = await f.scene();
  const make = (target = second) => typography(scene, [first, target], 'fontWeight', ['bold', 'bold']);
  await rejected(author, stale, 'sticky_typography_changed');
  await rejected(author, stale, 'sticky_typography_changed');
  await rejected(author, make(locked), 'object_locked');
  await rejected(author, make(paragraph), 'frame_layout_changed');
  await rejected(reader, make(), 'write_scope_changed');
  const unscoped = make();
  delete unscoped.draftScope;
  await rejected(author, unscoped, 'invalid_request');
  await rejected(reader, unscoped, 'forbidden');
  const mixed = make();
  mixed.operations[1] = typography(scene, [second], 'textAlign', ['right']).operations[0];
  await rejected(author, mixed, 'invalid_request');
  const mismatched = make();
  mismatched.operations[1].patch = { fontStyle: 'italic' };
  await rejected(author, mismatched, 'invalid_request');
  const wrongValue = make();
  wrongValue.operations[1].expectedFrameLayout.stickyTypography.value = 'italic';
  await rejected(author, wrongValue, 'invalid_request');
  await rejected(author, typography(scene, [first, second], 'locked', [true, true]), 'invalid_request');
  await rejected(author, typography(scene, [first, second], 'fontStyle', [null, 'bold']), 'invalid_request');
  assert.deepEqual(await f.scene(), scene);

  const reset = typography(scene, scene.objects.slice(0, 2), 'fontStyle', [null, null]);
  await commit(remote, reset, scene.revision);
  const restored = await f.scene();
  assert.deepEqual(restored.objects, before.objects);
  await rejected(author, stale, 'sticky_typography_changed');
  assert.deepEqual(await f.scene(), restored);
});

test('a sticky formatting batch must still cover every current member of each group', async t => {
  const first = note('A', {});
  const second = note('B', { x: 60 });
  const third = note('C', { x: 260 });
  const f = await fixture(t, [first, second, third]);
  const [{ client: author }, { client: remote }] = await Promise.all([f.open(), f.open()]);
  const before = await f.scene();
  const bold = typography(before, [first, second], 'fontWeight', ['bold', 'bold']);
  const groupId = randomUUID();
  const grouping = { type: 'op-batch', id: randomUUID(), draftScope: before.draftScope,
    operations: [second, third].map(({ id }) => ({ id: randomUUID(), kind: 'update', objectId: id, patch: { groupId } })) };
  await commit(remote, grouping, before.revision);
  const grouped = await f.scene();
  await rejected(author, bold, 'frame_layout_changed');
  await rejected(author, textSizeBatch(before, [[first, 24], [second, 24]]), 'frame_layout_changed');
  await rejected(author, batch(before, [[first, '#fceed8'], [second, '#fceed8']]), 'frame_layout_changed');
  assert.deepEqual(await f.scene(), grouped);
  await commit(author, typography(grouped, grouped.objects, 'fontWeight', ['bold', 'bold', 'bold']), grouped.revision);
  assert.deepEqual((await f.scene()).objects, grouped.objects.map(object => ({ ...object, fontWeight: 'bold' })));
});

test('one text-size batch sets exact sizes, restores Auto, and replays its receipts', async t => {
  const first = note('Ajustement automatique', { fill: '#f5eff2' });
  const second = note('Taille manuelle', { x: 85, fontSize: 24, textAlign: 'left', textColor: '#29263d' });
  const f = await fixture(t, [first, second]);
  const { client: author, snapshot } = await f.open();
  const { client: reader } = await f.open(f.reader);
  assert.equal(snapshot.stickyTextSizeBatches, true);
  const initial = await f.scene();
  const command = textSizeBatch(initial, [[first, 42], [second, 42]]);
  const read = command.operations.map(({ id }) => reader.next(message => message.op?.id === id));
  const result = await commit(author, command, initial.revision);
  assert.deepEqual(await Promise.all(read), result);
  const fixed = await f.scene();
  assert.deepEqual(fixed.objects, [{ ...first, fontSize: 42 }, { ...second, fontSize: 42 }]);
  const clear = textSizeBatch(fixed, fixed.objects.map(object => [object, null]));
  await commit(author, clear, fixed.revision);
  const automatic = await f.scene();
  const { fontSize, ...secondAutomatic } = second;
  assert.equal(automatic.revision, initial.revision + 4);
  assert.deepEqual(automatic.objects, [first, secondAutomatic]);
  author.send(clear);
  for (const [index, operation] of clear.operations.entries()) {
    const ack = await author.next(message => message.type === 'ack' && message.opId === operation.id);
    assert.equal(ack.revision, fixed.revision + index + 1);
  }
  await rejected(author, { ...clear, id: randomUUID(), operations: clear.operations.toReversed() }, 'operation_id_conflict');
  assert.deepEqual(await f.scene(), automatic);
});

test('text-size batches refuse stale, non-sticky, locked, unscoped and mixed cohorts atomically', async t => {
  const first = note('Première idée', {});
  const second = note('Deuxième idée', { x: 60, fontSize: 24 });
  const locked = note('Note verrouillée', { x: 210, locked: true });
  const paragraph = { ...note('Paragraphe', { x: 380 }), type: 'text' };
  const f = await fixture(t, [first, second, locked, paragraph]);
  const [{ client: author }, { client: remote }, { client: reader }] = await Promise.all([f.open(), f.open(), f.open(f.reader)]);
  const before = await f.scene();
  const stale = textSizeBatch(before, [[first, 42], [second, 42]]);
  const op = { id: randomUUID(), kind: 'update', objectId: second.id, patch: { fontSize: 38 } };
  remote.send({ type: 'op', draftScope: before.draftScope, op });
  await author.next(message => message.op?.id === op.id);
  const current = await f.scene();
  const currentSecond = current.objects.find(({ id }) => id === second.id);
  await rejected(author, stale, 'sticky_text_size_changed');
  await rejected(author, stale, 'sticky_text_size_changed');
  await rejected(author, textSizeBatch(current, [[first, 42], [locked, 42]]), 'object_locked');
  await rejected(author, textSizeBatch(current, [[first, 42], [paragraph, 42]]), 'frame_layout_changed');
  const unscoped = textSizeBatch(current, [[first, 42], [currentSecond, 42]]);
  delete unscoped.draftScope;
  await rejected(author, unscoped, 'invalid_request');
  await rejected(reader, unscoped, 'forbidden');
  const mixed = textSizeBatch(current, [[first, 42], [currentSecond, 42]]);
  mixed.operations[1] = batch(current, [[currentSecond, '#fceed8']]).operations[0];
  await rejected(author, mixed, 'invalid_request');
  assert.deepEqual(await f.scene(), current);
});

const previousTypography = process.env.CANEVIF_STICKY_TYPOGRAPHY_PREVIOUS_SERVER;
test('the previous server reads mixed typography including a reset and refuses a guarded batch', {
  skip: previousTypography ? false : 'Set CANEVIF_STICKY_TYPOGRAPHY_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const f = await fixture(t, [note('A', { fontStyle: 'italic' }), note('B', { x: 90 })]);
  const { client } = await f.open();
  const before = await f.scene();
  await commit(client, typography(before, before.objects, 'fontStyle', [null, 'italic']), before.revision);
  const current = await f.scene();
  await restartWithServer(f, previousTypography);
  const legacy = await f.open();
  const { stickyTypographyBatches, ...legacyScene } = current;
  assert.equal(stickyTypographyBatches, true);
  assert.equal(legacy.snapshot.stickyTypographyBatches, undefined);
  assert.deepEqual(legacy.snapshot.objects, current.objects);
  assert.deepEqual(await f.scene(), legacyScene);
  const command = typography(current, current.objects, 'fontWeight', ['bold', 'bold']);
  await rejected(legacy.client, command, 'invalid_request');
  assert.deepEqual(await f.scene(), legacyScene);
  await f.restart();
  assert.deepEqual(await f.scene(), current);
});

test('a predecessor reads the committed size and refuses a guarded text-size batch', {
  skip: previousTextSize ? false : 'Set CANEVIF_STICKY_TEXT_SIZE_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const first = note('Première idée', {});
  const second = note('Deuxième idée', { x: 65, fontSize: 24 });
  const f = await fixture(t, [first, second]);
  const { client } = await f.open();
  const initial = await f.scene();
  await commit(client, textSizeBatch(initial, [[first, 42], [second, 42]]), initial.revision);
  const fixed = await f.scene();
  await restartWithServer(f, previousTextSize);
  const legacy = await f.open();
  assert.equal(legacy.snapshot.stickyTextSizeBatches, undefined);
  assert.deepEqual(legacy.snapshot.objects, fixed.objects);
  assert.equal(legacy.snapshot.revision, fixed.revision);
  const legacyScene = await f.scene();
  await rejected(legacy.client, textSizeBatch(fixed, fixed.objects.map(object => [object, 35])), 'invalid_request');
  assert.deepEqual(await f.scene(), legacyScene);
  await f.restart();
  assert.deepEqual(await f.scene(), fixed);
});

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
  skip: previous ? false : 'Set CANEVIF_STICKY_FILL_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const first = note('Fond confirmé', { color: '#f2e4a6' });
  const second = note('Retour au repli', { x: 170, fill: '#b5dbc9' });
  const f = await fixture(t, [first, second]);
  const { client } = await f.open();
  const before = await f.scene();
  await commit(client, batch(before, [[first, '#b9d1f6'], [second, null]]), before.revision);
  const confirmed = await f.scene();

  await restartWithServer(f, previous);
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
