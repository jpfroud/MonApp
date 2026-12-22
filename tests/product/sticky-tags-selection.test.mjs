import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { atomicUpdateMessageLimit, atomicUpdateOperations, operationInput } from '../../server/validation.mjs';
import { stickyTagLimit } from '../../server/sticky-tags.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const note = (text, fields = {}) => ({ id: randomUUID(), type: 'sticky', text, x: -130, y: 30, w: 160, h: 100, ...fields });
const update = (objectId, patch, extra = {}) => ({ id: randomUUID(), kind: 'update', objectId, patch, ...extra });
const batch = (scene, changes) => ({
  type: 'op-batch', id: randomUUID(), draftScope: scene.draftScope,
  operations: changes.map(([object, tags]) => update(object.id, { tags }, {
    expectedTags: object.tags ?? [], expectedFrameLayout: {
      x: object.x, y: object.y, parentId: object.frameParentId ?? null,
      stickyTags: { observedRevision: scene.revision },
    },
  })),
});

async function historicalFactory(modulePath) {
  const { createMonAppServer } = await import(pathToFileURL(modulePath).href);
  return async (dbPath, options) => {
    const app = createMonAppServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: 'http://127.0.0.1:' + app.server.address().port, close: app.close };
  };
}

async function fixture(t, objects, initialFactory = startServer) {
  const database = await temporaryDatabase();
  const options = { staticDir: null, secureCookies: false, authRateLimit: false };
  let app = await initialFactory(database.path, options);
  const clients = new Set();
  const companions = new Set();
  async function stop() {
    await Promise.all([...clients].map(client => client.close()));
    clients.clear();
    await Promise.all([...companions].map(server => server.close()));
    companions.clear();
    const stopped = app;
    app = undefined;
    await stopped?.close();
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, reader] = await Promise.all(['Lou Origine', 'Ari Édition', 'Noa Lecture'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, server = app) => request(server.url, path,
    { cookie: actor.cookie, method, body, headers: { 'X-MonApp-Account': actor.id } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Étiquettes d’une sélection', objects });
  assert.equal(imported.status, 201, imported.data?.message);
  const boardId = imported.data.board.id;
  const path = '/api/boards/' + boardId;
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(owner, path + '/share', 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor = owner, server = app) {
    const client = connectBoard(server.url, boardId, actor.cookie, [['account', actor.id]]);
    clients.add(client);
    await client.open;
    return { client, snapshot: await client.next(message => message.type === 'snapshot') };
  }
  async function scene(actor = owner, server = app) {
    const response = await call(actor, path, 'GET', undefined, server);
    assert.equal(response.status, 200);
    return response.data;
  }
  return { owner, editor, reader, path, call, open, scene,
    async alongside(factory) {
      const server = await factory(database.path, { ...options, rollingAsset: async () => undefined });
      companions.add(server);
      return { open: actor => open(actor, server), scene: actor => scene(actor, server) };
    },
    async restart(factory = startServer, rolling = false) {
      await stop();
      app = await factory(database.path, { ...options, ...(rolling && { rollingAsset: async () => undefined }) });
    },
  };
}

async function commit(client, command, initialRevision) {
  client.send(command);
  const events = [];
  for (const [index, { id, objectId, patch }] of command.operations.entries()) {
    const event = await client.next(message => message.op?.id === id || (message.type === 'batch-error' && message.id === command.id));
    assert.equal(event.type, 'op', event.code);
    assert.deepEqual(event.op, { id, kind: 'update', objectId, patch });
    assert.equal(event.revision, initialRevision + index + 1);
    events.push(event);
  }
  return events;
}

async function rejected(client, command, code) {
  const pending = futureMessage(client, message => message.type === 'batch-error' && message.id === command.id);
  client.send(command);
  const result = await pending;
  assert.equal(result.code, code, result.message);
}

async function single(client, scope, op) {
  const pending = futureMessage(client, message => message.op?.id === op.id || message.opId === op.id);
  client.send({ type: 'op', draftScope: scope, op });
  return pending;
}

// Reusing an operation ID must observe the next response, not the response retained by the fixture.
function futureMessage(client, predicate) {
  return new Promise((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer);
      client.socket.off('message', receive);
    }
    function receive(raw) {
      const message = JSON.parse(raw.toString());
      const messages = message.type === 'ops' ? message.operations.map(operation => ({ type: 'op', ...operation })) : [message];
      const found = messages.find(predicate);
      if (!found) return;
      cleanup();
      resolve(found);
    }
    const timer = setTimeout(() => { cleanup(); reject(new Error('WebSocket response timed out')); }, 4000);
    client.socket.on('message', receive);
  });
}

async function replay(client, command, revision) {
  client.send(command);
  for (const [index, operation] of command.operations.entries()) {
    const acknowledgement = await client.next(message => message.type === 'ack' && message.opId === operation.id);
    assert.equal(acknowledgement.revision, revision + index + 1);
  }
}

test('one tag batch confirms mixed initial lists, broadcasts plain deltas and replays exact receipts', async t => {
  const a = note('A', { tags: ['Équipe'] });
  const b = note('B', { x: 90, tags: ['Autre'] });
  const f = await fixture(t, [a, b]);
  const [{ client: author, snapshot }, { client: reader }] = await Promise.all([f.open(f.editor), f.open(f.reader)]);
  assert.equal(snapshot.stickyTagBatches, true);
  const before = await f.scene(f.editor);
  const command = batch(before, [[a, a.tags], [b, [...b.tags, 'Équipe']]]);
  const observed = command.operations.map(operation => reader.next(message => message.op?.id === operation.id));
  const committed = await commit(author, command, before.revision);
  assert.deepEqual(await Promise.all(observed), committed);
  const after = await f.scene(f.editor);
  assert.deepEqual(after.objects, [a, { ...b, tags: ['Autre', 'Équipe'] }]);
  assert.equal(after.revision, before.revision + 2);
  await replay(author, command, before.revision);
  await rejected(author, { ...command, id: randomUUID(), operations: command.operations.toReversed() }, 'operation_id_conflict');
  await rejected(author, { ...command, id: randomUUID(), operations: [command.operations[0], { ...command.operations[1], id: randomUUID() }] }, 'operation_id_conflict');
  const { expectedFrameLayout, ...individual } = command.operations[0];
  assert.equal((await single(author, snapshot.draftScope, individual)).code, 'operation_id_conflict');
  assert.deepEqual(await f.scene(f.editor), after);
  const reverse = batch(after, after.objects.map((object, index) => [object, before.objects[index].tags]));
  await commit(author, reverse, after.revision);
  const restored = await f.scene(f.editor);
  assert.equal(restored.revision, after.revision + 2);
  assert.deepEqual(restored.objects, before.objects);
  await f.restart();
  assert.deepEqual((await f.scene()).objects, before.objects);
  const { client: reopened } = await f.open(f.editor);
  await replay(reopened, reverse, after.revision);
  assert.equal((await f.scene()).revision, restored.revision);
});

test('tag cohorts reject malformed or stale commands and keep every note unchanged', async t => {
  const a = note('A', { tags: ['Origine'] });
  const b = note('B', { x: 90, tags: ['Autre'] });
  const full = note('Pleine', { x: 270, tags: Array.from({ length: stickyTagLimit }, (_, index) => `Étiquette ${index}`) });
  const f = await fixture(t, [a, b, full]);
  const [{ client: author }, { client: remote, snapshot: remoteView }, { client: reader, snapshot: readerView }] = await Promise.all([f.open(), f.open(f.editor), f.open(f.reader)]);
  const before = await f.scene();
  const stale = batch(before, [[a, [...a.tags, 'Nouveau']], [b, [...b.tags, 'Nouveau']]]);
  const changed = await single(remote, remoteView.draftScope, update(b.id, { tags: ['Distant'] }, { expectedTags: b.tags }));
  assert.equal(changed.type, 'op');
  const scene = await f.scene();
  const bCurrent = scene.objects.find(object => object.id === b.id);
  await rejected(author, stale, 'tags_changed');
  await rejected(author, stale, 'tags_changed');
  const command = () => batch(scene, [[a, [...a.tags, 'Nouveau']], [bCurrent, [...bCurrent.tags, 'Nouveau']]]);
  const invalid = [batch(scene, [[a, ['Nouveau']], [full, [...full.tags, 'Nouveau']]]), batch(scene, [[a, ['Nouveau']]]),
    batch(scene, Array.from({ length: 201 }, () => [a, ['Nouveau']]))];
  const duplicateObject = command();
  duplicateObject.operations[1].objectId = a.id;
  invalid.push(duplicateObject);
  const duplicateId = command();
  duplicateId.operations[1].id = duplicateId.operations[0].id;
  invalid.push(duplicateId);
  const absentComparison = command();
  delete absentComparison.operations[1].expectedTags;
  invalid.push(absentComparison);
  const absentGuard = command();
  delete absentGuard.operations[1].expectedFrameLayout;
  invalid.push(absentGuard);
  const anotherField = command();
  anotherField.operations[1].patch.x = 100;
  invalid.push(anotherField);
  const anotherRevision = command();
  anotherRevision.operations[1].expectedFrameLayout.stickyTags.observedRevision--;
  invalid.push(anotherRevision);
  const noScope = command();
  delete noScope.draftScope;
  invalid.push(noScope);
  const invalidLabel = command();
  invalidLabel.operations[1].patch.tags = ['🚀'];
  invalid.push(invalidLabel);
  for (const item of invalid) await rejected(author, item, 'invalid_request');
  assert.throws(() => atomicUpdateOperations(absentComparison.operations), { code: 'invalid_request' });
  assert.throws(() => operationInput(command().operations[0]), { code: 'invalid_request' });
  const direct = await single(author, scene.draftScope, command().operations[0]);
  assert.equal(direct.code, 'invalid_request');
  await rejected(reader, command(), 'write_scope_changed');
  await rejected(reader, { ...command(), draftScope: readerView.draftScope }, 'forbidden');
  assert.deepEqual(await f.scene(), scene);
  const replaced = command();
  assert.equal((await single(author, scene.draftScope, { id: randomUUID(), kind: 'delete', objectId: b.id })).type, 'op');
  assert.equal((await single(author, scene.draftScope, { id: randomUUID(), kind: 'create', object: bCurrent })).type, 'op');
  const reincarnated = await f.scene();
  await rejected(author, replaced, 'object_replaced');
  assert.deepEqual(await f.scene(), reincarnated);
});

test('tag batches obey composition, visibility, locks, linked copies and workshop rights', async t => {
  const groupId = randomUUID();
  const a = note('A');
  const b = note('B', { x: 90, groupId });
  const grouped = note('C', { x: 170, groupId });
  const locked = note('Verrouillée', { x: 230, locked: true });
  const hidden = note('Masquée', { x: 100, y: 170, opacity: 0 });
  const outside = note('Hors limites', { x: 840 });
  const empty = note('Sans surface', { x: 100, y: 170, w: 0 });
  const text = note('Texte', { x: 220, y: 170, type: 'text' });
  const rooms = [note('Salle A', { type: 'frame', x: -220, y: -320, w: 220, h: 200 }),
    note('Salle B', { type: 'frame', x: 50, y: -320, w: 220, h: 200 })];
  const f = await fixture(t, [a, b, grouped, locked, hidden, outside, empty, text, ...rooms]);
  const { client: author } = await f.open();
  let scene = await f.scene();
  const make = target => batch(scene, [[a, ['Nouveau']], [target, ['Nouveau']]]);
  await rejected(author, make(locked), 'object_locked');
  for (const target of [b, hidden, empty, text]) await rejected(author, make(target), 'frame_layout_changed');
  assert.deepEqual(await f.scene(), scene);

  const lockPath = f.path + '/object-lock/' + a.id;
  const state = await f.call(f.owner, lockPath);
  assert.equal(state.status, 200);
  const protection = await f.call(f.owner, lockPath, 'PUT', {
    operationId: randomUUID(), draftScope: scene.draftScope, expectedGeneration: state.data.generation,
    expectedToken: state.data.token, mode: 'facilitator',
  });
  assert.equal(protection.status, 200, protection.data.code);
  scene = await f.scene();
  const targets = scene.objects.filter(object => [a.id, b.id, grouped.id].includes(object.id));
  await rejected(author, batch(scene, targets.map(object => [object, ['Nouveau']])), 'object_locked');
  assert.deepEqual(await f.scene(), scene);
  const protectedState = await f.call(f.owner, lockPath);
  assert.equal((await f.call(f.owner, lockPath, 'PUT', {
    operationId: randomUUID(), draftScope: scene.draftScope, expectedGeneration: protectedState.data.generation,
    expectedToken: protectedState.data.token, mode: 'open',
  })).status, 200);
  scene = await f.scene();

  const linkedSource = note('Source', { tags: ['Origine'] });
  const sourceBoard = await f.call(f.owner, '/api/boards/import', 'POST', { name: 'Source liée', objects: [linkedSource] });
  assert.equal(sourceBoard.status, 201);
  const copyId = randomUUID();
  const linked = await f.call(f.owner, `${f.path}/synced-copies`, 'POST', {
    id: copyId, sourceBoardId: sourceBoard.data.board.id, sourceObjectId: linkedSource.id,
    x: -260, y: 170, draftScope: scene.draftScope,
  });
  assert.equal(linked.status, 201, linked.data.code);
  scene = await f.scene();
  const copy = scene.objects.find(object => object.id === copyId);
  const projection = await f.call(f.owner, `${f.path}/synced-copies`);
  assert.equal(projection.status, 200);
  assert.equal(projection.data.copies.find(item => item.id === copy.id).content.type, 'sticky');
  await rejected(author, make(copy), 'synced_copy_read_only');
  const fixed = await f.call(f.owner, `${f.path}/appearance/canvas-bounds`, 'PATCH', {
    expectedVersion: 0, bounds: { width: 720, height: 900 }, draftScope: scene.draftScope,
  });
  assert.equal(fixed.status, 200, fixed.data.code);
  scene = await f.scene();
  await rejected(author, make(outside), 'frame_layout_changed');
  const cohort = () => batch(scene, scene.objects.filter(object => [a.id, b.id, grouped.id].includes(object.id)).map(object => [object, ['Nouveau']]));
  const presentation = await f.open(f.owner);
  presentation.client.send({ type: 'shared-presentation-start', draftScope: scene.draftScope });
  const presented = await presentation.client.next(message => message.type === 'shared-presentation' && message.presentation);
  await rejected(author, cohort(), 'sticky_tags_unavailable');
  presentation.client.send({ type: 'shared-presentation-stop', draftScope: scene.draftScope, id: presented.presentation.id });
  await presentation.client.next(message => message.type === 'shared-presentation' && !message.presentation);
  author.send({ type: 'breakout-start', draftScope: scene.draftScope, rooms: rooms.map(room => ({ frameId: room.id, name: room.text })), assignments: [] });
  const breakout = await author.next(message => message.type === 'breakout-state' && message.session);
  await rejected(author, cohort(), 'sticky_tags_unavailable');
  author.send({ type: 'breakout-stop', draftScope: scene.draftScope, id: breakout.session.id });
  await author.next(message => message.type === 'breakout-state' && !message.session);
  const privateRound = await f.call(f.owner, `${f.path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(privateRound.status, 200);
  await rejected(author, cohort(), 'sticky_appearance_private_workshop');
  assert.equal((await f.call(f.owner, `${f.path}/private-workshop`, 'POST', { action: 'close', roundId: privateRound.data.round.id })).status, 200);
  assert.deepEqual((await f.scene()).objects, scene.objects);
  scene = await f.scene();
  await commit(author, cohort(), scene.revision);
  assert.deepEqual((await f.scene()).objects.filter(object => [a.id, b.id, grouped.id].includes(object.id)).map(object => object.tags),
    [['Nouveau'], ['Nouveau'], ['Nouveau']]);
});

test('the 200-note tag batch carries full-length Unicode labels in a single atomic message', { timeout: 20_000 }, async t => {
  const existing = Array.from({ length: 7 }, (_, index) => '議'.repeat(31) + index);
  const added = '會'.repeat(32);
  const objects = Array.from({ length: 200 }, (_, index) => note(`Note ${index + 1}`, {
    x: index * 190, tags: [...existing],
  }));
  const f = await fixture(t, objects);
  const { client } = await f.open();
  const before = await f.scene();
  const command = batch(before, before.objects.map(object => [object, [...object.tags, added]]));
  assert.ok(Buffer.byteLength(JSON.stringify(command)) > atomicUpdateMessageLimit);
  assert.ok(Buffer.byteLength(JSON.stringify(command)) <= 512 * 1024);
  await commit(client, command, before.revision);
  const applied = await f.scene();
  assert.equal(applied.revision, before.revision + 200);
  assert.equal(applied.objects.length, 200);
  assert.ok(applied.objects.every(object => object.tags.length === 8 && object.tags.at(-1) === added));
  const undo = batch(applied, applied.objects.map(object => [object, existing]));
  await commit(client, undo, applied.revision);
  assert.deepEqual((await f.scene()).objects, before.objects);
});

for (const variable of ['MONAPP_STICKY_TAGS_PREVIOUS_FE4', 'MONAPP_STICKY_TAGS_PREVIOUS_B101']) {
  test(`tag batch survives a shared-volume rolling downgrade through ${variable}`, {
    timeout: 20_000, skip: process.env[variable] ? false : `Set ${variable} to the exact historical server/index.mjs`,
  }, async t => {
    const predecessor = await historicalFactory(process.env[variable]);
    const a = note('A', { tags: ['Origine'] });
    const b = note('B', { x: 90, tags: ['Autre'] });
    const f = await fixture(t, [a, b], predecessor);
    assert.equal((await f.open()).snapshot.stickyTagBatches, undefined);
    await f.restart(startServer, true);
    const { client, snapshot } = await f.open();
    assert.equal(snapshot.stickyTagBatches, true);
    const historical = await f.alongside(predecessor);
    assert.equal((await historical.open()).snapshot.stickyTagBatches, undefined);
    const before = await f.scene();
    const command = batch(before, [[a, [...a.tags, 'Nouveau']], [b, [...b.tags, 'Nouveau']]]);
    await commit(client, command, before.revision);
    const applied = await f.scene();
    const historicalRead = await historical.scene();
    assert.equal(historicalRead.revision, applied.revision);
    assert.deepEqual(historicalRead.objects, applied.objects);
    const historicalWriter = await historical.open(f.editor);
    const remote = update(a.id, { tags: ['Historique parallèle'] }, { expectedTags: applied.objects.find(object => object.id === a.id).tags });
    const historicalWrite = await single(historicalWriter.client, historicalWriter.snapshot.draftScope, remote);
    assert.equal(historicalWrite.type, 'op');
    assert.equal(historicalWrite.revision, applied.revision + 1);
    const coexisting = await f.scene();
    assert.equal(coexisting.revision, historicalWrite.revision);
    assert.deepEqual(coexisting.objects.find(object => object.id === a.id).tags, remote.patch.tags);
    await f.restart(predecessor, true);
    const { client: old, snapshot: oldSnapshot } = await f.open();
    assert.equal(oldSnapshot.stickyTagBatches, undefined);
    assert.deepEqual(oldSnapshot.objects, coexisting.objects);
    await rejected(old, command, 'invalid_request');
    const { expectedFrameLayout, ...individual } = command.operations[0];
    assert.equal((await single(old, oldSnapshot.draftScope, individual)).code, 'operation_id_conflict');
    assert.equal((await f.scene()).revision, coexisting.revision);
    const second = applied.objects.find(object => object.id === b.id);
    const compatible = update(b.id, { tags: [...second.tags, 'Historique'] }, { expectedTags: second.tags });
    assert.deepEqual((await single(old, oldSnapshot.draftScope, compatible)).op, { id: compatible.id, kind: 'update', objectId: b.id, patch: compatible.patch });
    const olderEdit = await f.scene();
    await f.restart(startServer, true);
    const { client: current } = await f.open();
    await replay(current, command, before.revision);
    assert.deepEqual(await f.scene(), olderEdit);
  });
}
