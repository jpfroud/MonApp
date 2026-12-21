import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';
import { applyBoardObjectPatch } from '../../src/model.ts';

const note = (text, fields = {}) => ({ id: randomUUID(), type: 'sticky', text, x: -180, y: 0, w: 132, h: 107, ...fields });
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const type = 'op-batch-sticky-style';
const capability = ['stickyStyleBatches', '1'];
const fields = { fill: '#b565ce', stroke: '#613883', strokeWidth: 4, fontWeight: 'bold', fontStyle: 'italic',
  fontSize: 24, textAlign: 'left', textColor: '#492177', opacity: .46 };

function command(scene, items) {
  return { type, id: randomUUID(), draftScope: scene.draftScope, operations: items.map(([object, patch]) => ({
    ...update(object.id, patch),
    expectedStickyStyle: { observedRevision: scene.revision,
      fields: Object.fromEntries(Object.keys(patch).map(field => [field, object[field] ?? null])),
      ...(Object.hasOwn(patch, 'fill') && { legacyColor: object.color ?? null }) },
  })) };
}

async function fixture(t, objects, textFormats = [], classified = false, gridAreas) {
  const database = await temporaryDatabase();
  const options = { staticDir: null, secureCookies: false, authRateLimit: false };
  const apps = [await startServer(database.path, options)], clients = [];
  t.after(async () => {
    try { await Promise.all(clients.map(client => client.close())); }
    finally { try { await Promise.all(apps.map(app => app.close())); } finally { await database.close(); } }
  });
  const [owner, editor, reader] = await Promise.all(['Lou Styles', 'Sacha Édition', 'Mina Lecture'].map(name => account(apps[0].url, name)));
  const call = (actor, path, method = 'GET', body, app = apps[0]) => request(app.url, path, { cookie: actor.cookie, method, body,
    headers: { 'X-MonApp-Account': actor.id, 'X-MonApp-Native-Archive-Version': '2',
      'X-MonApp-Native-Archive-Links': '1', 'X-MonApp-Native-Archive-Shape-Labels': '1' } });
  let board, publishPolicy;
  if (classified) {
    const { organization } = (await call(owner, '/api/organizations', 'POST', { name: 'Styles protégés' })).data;
    const organizationPath = `/api/organizations/${organization.id}`;
    const { space } = (await call(owner, organizationPath + '/spaces', 'POST', { name: 'Atelier styles' })).data;
    for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
      const { token } = (await call(owner, organizationPath + '/invites', 'POST')).data;
      assert.equal((await call(member, '/api/organization-invites/redeem', 'POST', { token })).status, 200);
      assert.equal((await call(owner, `/api/spaces/${space.id}/members/${member.id}`, 'PUT', { role })).status, 200);
    }
    const policy = organizationPath + '/classification';
    publishPolicy = async restrictReplication => {
      const { state: current } = (await call(owner, policy)).data;
      const label = { id: 'team', name: 'Usage équipe', description: '', color: 'teal', guidelineUrl: null,
        ...(restrictReplication && { restrictReplication }) };
      const draft = await call(owner, policy, 'PUT', { expectedVersion: current.version,
        catalog: { labels: [label], defaultId: label.id } });
      assert.equal(draft.status, 200, draft.data.message);
      assert.equal((await call(owner, policy + '/publish', 'POST', { expectedVersion: draft.data.state.version })).status, 200);
    };
    await publishPolicy(false);
    const created = await call(owner, '/api/boards', 'POST', { name: 'Copie du style', spaceId: space.id });
    assert.equal(created.status, 201, created.data.message);
    board = created.data.board;
  } else {
    const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Copie du style', format: 'canevif-board', version: gridAreas ? 3 : 2,
      scene: { objects, textFormats, ...(gridAreas && { gridAreas }) } });
    assert.equal(imported.status, 201, imported.data.message);
    board = imported.data.board;
    for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
      assert.equal((await call(owner, `/api/boards/${board.id}/share`, 'POST', { email: member.email, role })).status, 200);
    }
  }
  const boardId = board.id, path = `/api/boards/${boardId}`;
  async function open(actor = owner, query = [capability], app = apps[0], pin = true) {
    const client = connectBoard(app.url, boardId, actor.cookie, [...(pin ? [['account', actor.id]] : []), ...query]);
    clients.push(client);
    await client.open;
    return { client, snapshot: await client.next(message => message.type === 'snapshot') };
  }
  async function scene(actor = owner, app = apps[0]) {
    const response = await call(actor, path, 'GET', undefined, app);
    assert.equal(response.status, 200);
    return response.data;
  }
  async function replica(modulePath) {
    const { createMonAppServer } = await import(pathToFileURL(modulePath).href);
    const server = createMonAppServer({ dbPath: database.path, ...options, rollingAsset: async () => undefined });
    server.server.listen(0, '127.0.0.1');
    await once(server.server, 'listening');
    const app = { url: 'http://127.0.0.1:' + server.server.address().port, close: server.close };
    apps.push(app);
    return app;
  }
  if (classified) {
    const initial = await open(owner);
    for (const object of objects) {
      await single(initial.client, initial.snapshot.draftScope, { id: randomUUID(), kind: 'create', object });
    }
  }
  return { owner, editor, reader, path, call, open, scene, replica, publishPolicy };
}

async function commit(client, batch, before) {
  client.send(batch);
  for (const [index, { id, objectId, patch }] of batch.operations.entries()) {
    const event = await client.next(message => message.op?.id === id || (message.type === 'batch-error' && message.id === batch.id));
    assert.equal(event.type, 'op', event.code);
    assert.deepEqual(event.op, { id, kind: 'update', objectId, patch });
    assert.equal(event.revision, before + index + 1);
  }
}

async function reject(client, batch, code) {
  client.send(batch);
  const event = await client.next(message => message.type === 'batch-error' && message.id === batch.id);
  if (code) assert.equal(event.code, code);
  return event;
}

async function single(client, scope, op) {
  client.send({ type: 'op', draftScope: scope, op });
  const event = await client.next(message => message.op?.id === op.id || message.opId === op.id || message.type === 'error');
  assert.equal(event.type, 'op', event.code);
  return event;
}

test('sticky style batches negotiate and preserve note content and exact implicit appearance on undo', async t => {
  const a = note('A', { color: '#bde9e1', tags: ['Garder'] }), b = note('B', { x: 10, shape: 'ellipse', linkUrl: 'https://example.test/' });
  const richFormat = { objectId: a.id, format: { version: 1, label: { basis: a.text,
    runs: [{ start: 0, end: 1, italic: true, link: 'https://example.test/a' }] } } };
  const f = await fixture(t, [a, b], [richFormat]);
  const writer = await f.open(), modern = await f.open(f.reader), old = await f.open(f.reader, []);
  const unpinned = await f.open(f.editor, [capability], undefined, false);
  assert.equal(writer.snapshot.stickyStyleBatches, true);
  assert.equal(modern.snapshot.stickyStyleBatches, true);
  assert.equal(old.snapshot.stickyStyleBatches, undefined);
  assert.equal(unpinned.snapshot.stickyStyleBatches, undefined);
  const initial = await f.scene();
  const originals = initial.objects;
  const batch = command(writer.snapshot, originals.map(object => [object, fields]));
  await commit(writer.client, batch, initial.revision);
  for (const op of batch.operations) {
    assert.deepEqual((await modern.client.next(message => message.op?.id === op.id)).op.patch, fields);
    assert.deepEqual((await old.client.next(message => message.op?.id === op.id)).op.patch, fields);
  }
  const styled = await f.scene();
  assert.deepEqual(styled.objects, originals.map(object => ({ ...object, ...fields })));
  writer.client.send(batch);
  for (const op of batch.operations) {
    assert.equal((await writer.client.next(message => message.type === 'ack' && message.opId === op.id)).revision,
      initial.revision + batch.operations.indexOf(op) + 1);
  }
  const changedReceipt = { ...batch, id: randomUUID(), operations: batch.operations.map(op => ({
    ...op, patch: { ...op.patch, opacity: .8 },
  })) };
  await reject(writer.client, changedReceipt, 'operation_id_conflict');
  assert.deepEqual(await f.scene(), styled);
  const reverse = command({ ...writer.snapshot, revision: styled.revision }, styled.objects.map((object, index) =>
    [object, Object.fromEntries(Object.keys(fields).map(field => [field, originals[index][field] ?? null]))]));
  await commit(writer.client, reverse, styled.revision);
  for (const [index, op] of reverse.operations.entries()) {
    assert.deepEqual(applyBoardObjectPatch(styled.objects[index], (await modern.client.next(message => message.op?.id === op.id)).op.patch), originals[index]);
  }
  const reset = await old.client.next(message => message.type === 'snapshot' && message.revision === styled.revision + 2);
  assert.deepEqual(reset.objects, originals);
  const restored = await f.scene();
  assert.deepEqual(restored.objects, originals);
  const exported = await f.call(f.owner, f.path + '/native-archive');
  assert.equal(exported.status, 200, exported.data.message);
  assert.deepEqual(exported.data.textFormats, [richFormat]);
});

test('sticky style compare-and-set rejects an altered field, locked and stale incarnations and unsafe envelopes atomically', async t => {
  const a = note('A', { color: '#bde9e1' }), b = note('B', { x: 10 }), locked = note('Verrou', { x: 200, locked: true });
  const f = await fixture(t, [a, b, locked]);
  const writer = await f.open(), other = await f.open(f.editor), legacy = await f.open(f.editor, []), viewer = await f.open(f.reader);
  const initial = await f.scene();
  const proposal = command(writer.snapshot, [[a, { fill: fields.fill }], [b, { fill: fields.fill }]]);
  await single(other.client, other.snapshot.draftScope, update(a.id, { color: '#eab068' }));
  await reject(writer.client, proposal, 'sticky_style_changed');
  let state = await f.scene();
  assert.equal(state.objects.find(object => object.id === b.id).fill, undefined);
  assert.equal(state.revision, initial.revision + 1);
  const currentA = state.objects.find(object => object.id === a.id);
  const good = command({ ...writer.snapshot, revision: state.revision }, [[currentA, { fill: fields.fill }], [b, { fill: fields.fill }]]);
  await single(other.client, other.snapshot.draftScope, update(b.id, { x: 44, text: 'Indépendant' }));
  await commit(writer.client, good, state.revision + 1);
  state = await f.scene();
  assert.equal(state.objects.find(object => object.id === b.id).text, 'Indépendant');
  assert.equal(state.objects.find(object => object.id === b.id).x, 44);
  const scene = { ...writer.snapshot, revision: state.revision };
  const toA = state.objects.find(object => object.id === a.id);
  const lockedBatch = command(scene, [[toA, { opacity: .5 }], [locked, { opacity: .5 }]]);
  await reject(writer.client, lockedBatch, 'object_locked');
  await reject(legacy.client, { ...lockedBatch, id: randomUUID(), draftScope: legacy.snapshot.draftScope });
  await reject(viewer.client, { ...lockedBatch, id: randomUUID(), draftScope: viewer.snapshot.draftScope });
  const wrongEnvelope = command(scene, [[toA, { opacity: .5 }]]);
  await reject(writer.client, { ...wrongEnvelope, type: 'op-batch' });
  const wrongField = command(scene, [[toA, { w: 24 }]]);
  await reject(writer.client, wrongField);
  const duplicate = command(scene, [[toA, { opacity: .5 }], [toA, { opacity: .8 }]]);
  await reject(writer.client, duplicate);
  assert.deepEqual(await f.scene(), state);
  const stale = command(scene, [[toA, { opacity: .5 }]]);
  await single(other.client, other.snapshot.draftScope, { id: randomUUID(), kind: 'delete', objectId: a.id });
  await single(other.client, other.snapshot.draftScope, { id: randomUUID(), kind: 'create', object: { ...a, type: 'rect' } });
  await reject(writer.client, stale, 'object_replaced');
  assert.equal((await f.scene()).objects.find(object => object.id === a.id).opacity, undefined);
});

test('historical server on shared SQLite cannot reinterpret the dedicated style envelope', {
  skip: !process.env.MONAPP_STICKY_STYLE_PREVIOUS,
}, async t => {
  const a = note('A');
  const f = await fixture(t, [a]);
  const oldApp = await f.replica(process.env.MONAPP_STICKY_STYLE_PREVIOUS);
  const writer = await f.open(), legacy = await f.open(f.editor, [capability], oldApp);
  assert.equal(legacy.snapshot.stickyStyleBatches, undefined);
  const oldCommand = command(legacy.snapshot, [[a, fields]]);
  legacy.client.send(oldCommand);
  const error = await legacy.client.next(message => message.type === 'error' || message.type === 'batch-error');
  assert.ok(error.code);
  assert.equal((await f.scene()).revision, writer.snapshot.revision);
  const batch = command(writer.snapshot, [[a, fields]]);
  await commit(writer.client, batch, writer.snapshot.revision);
  const fromOld = await f.scene(f.editor, oldApp);
  assert.deepEqual(fromOld.objects[0], { ...a, ...fields });
  const undo = command({ ...writer.snapshot, revision: fromOld.revision }, [[fromOld.objects[0], Object.fromEntries(Object.keys(fields).map(field => [field, null]))]]);
  await commit(writer.client, undo, fromOld.revision);
  assert.deepEqual((await f.scene(f.owner, oldApp)).objects[0], a);
});

test('sticky style fresh batches respect private and presentation workshops and classification', async t => {
  const a = note('A');
  const frame = { id: randomUUID(), type: 'frame', text: 'Plan', x: -350, y: -120, w: 200, h: 180 };
  const f = await fixture(t, [a, frame], [], true);
  const { client, snapshot } = await f.open(f.editor);
  const before = await f.scene();
  const applied = command(snapshot, [[a, { opacity: .46 }]]);
  await commit(client, applied, before.revision);
  const after = await f.scene();
  const fresh = () => command({ ...snapshot, revision: after.revision }, [[after.objects[0], { opacity: .85 }]]);
  await f.publishPolicy(true);
  await reject(client, fresh(), 'board_replication_restricted');
  client.send(applied);
  const ack = await client.next(message => message.type === 'ack' && message.opId === applied.operations[0].id);
  assert.equal(ack.revision, after.revision);
  await f.publishPolicy(false);
  const owner = await f.open();
  owner.client.send({ type: 'shared-presentation-start', draftScope: owner.snapshot.draftScope });
  const { presentation } = await owner.client.next(message => message.type === 'shared-presentation' && message.presentation || message.type === 'error');
  assert.ok(presentation);
  await reject(client, fresh(), 'sticky_style_unavailable');
  owner.client.send({ type: 'shared-presentation-stop', draftScope: owner.snapshot.draftScope, id: presentation.id });
  await owner.client.next(message => message.type === 'shared-presentation' && !message.presentation);
  const started = await f.call(f.owner, f.path + '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200, started.data.message);
  const reconnected = await f.open();
  await reject(reconnected.client, { ...fresh(), draftScope: reconnected.snapshot.draftScope }, 'sticky_style_unavailable');
  const closed = await f.call(f.owner, f.path + '/private-workshop', 'POST', { action: 'close', roundId: started.data.round.id });
  assert.equal(closed.status, 200, closed.data.message);
  assert.deepEqual((await f.scene()).objects, after.objects);
  assert.equal((await f.scene()).revision, after.revision);
});

test('style transfer supports 200 notes including managed grid notes and preserves their layout', async t => {
  const frame = { id: randomUUID(), type: 'frame', text: 'Plan', x: 100, y: 100, w: 250, h: 105 };
  const gridNote = note('Cellule', { x: 120, y: 120, w: 90, h: 65, frameParentId: frame.id, fontSize: 20 });
  const notes = [gridNote, ...Array.from({ length: 199 }, (_, i) => note('Note ' + i))];
  const f = await fixture(t, [frame, ...notes], [], false, [{ objectId: frame.id, noteIds: [gridNote.id] }]);
  const { client, snapshot } = await f.open(), before = await f.scene();
  const originalNotes = before.objects.filter(object => object.type === 'sticky');
  const batch = command(snapshot, originalNotes.map(object => [object, fields]));
  await commit(client, batch, before.revision);
  const styled = await f.scene();
  assert.deepEqual(styled.objects, before.objects.map(object => object.type === 'sticky' ? { ...object, ...fields } : object));
  const undo = command({ ...snapshot, revision: styled.revision }, styled.objects.filter(object => object.type === 'sticky').map((object, index) =>
    [object, Object.fromEntries(Object.keys(fields).map(field => [field, originalNotes[index][field] ?? null]))]));
  await commit(client, undo, styled.revision);
  assert.deepEqual((await f.scene()).objects, before.objects);
  const extra = command(snapshot, [...originalNotes, originalNotes[0]].map(object => [object, fields]));
  await reject(client, extra, 'invalid_request');
});

test('sticky and connection style envelopes cannot mix and each reset reaches clients with the other capability', async t => {
  const a = note('A');
  const line = { id: randomUUID(), type: 'line', x: 0, y: 120, w: 80, h: 40, text: 'Trait' };
  const connectionCapability = ['connectionStyleBatches', '1'];
  const f = await fixture(t, [a, line]);
  const writer = await f.open(f.owner, [capability, connectionCapability]);
  const stickyReader = await f.open(f.reader, [capability]);
  const connectionReader = await f.open(f.reader, [connectionCapability]);
  const { client, snapshot } = writer;
  assert.equal(snapshot.stickyStyleBatches, true);
  assert.equal(snapshot.connectionStyleBatches, true);
  const sticky = (revision, object, opacity) => command({ ...snapshot, revision }, [[object, { opacity }]]);
  const connection = (revision, object, opacity) => ({
    type: 'op-batch-connection-style', id: randomUUID(), draftScope: snapshot.draftScope,
    operations: [{ ...update(object.id, { opacity }), expectedConnectionStyle: { observedRevision: revision, type: object.type,
      fields: { opacity: object.opacity ?? null } } }],
  });
  const firstSticky = sticky(snapshot.revision, a, .4);
  const firstConnection = connection(snapshot.revision, line, .6);
  for (const envelope of [firstSticky.type, firstConnection.type]) {
    await reject(client, { ...firstSticky, type: envelope, id: randomUUID(),
      operations: [...firstSticky.operations, ...firstConnection.operations] }, 'invalid_request');
  }
  assert.equal((await f.scene()).revision, snapshot.revision);
  await commit(client, firstSticky, snapshot.revision);
  await commit(client, firstConnection, snapshot.revision + 1);
  const styled = await f.scene();
  const stickyUndo = sticky(styled.revision, styled.objects.find(object => object.id === a.id), null);
  await commit(client, stickyUndo, styled.revision);
  const stickyDelta = await stickyReader.client.next(message => message.op?.id === stickyUndo.operations[0].id);
  assert.deepEqual(stickyDelta.op.patch, { opacity: null });
  const stickyReset = await connectionReader.client.next(message => message.type === 'snapshot' && message.revision === styled.revision + 1);
  assert.equal(stickyReset.objects.find(object => object.id === a.id).opacity, undefined);
  const connectionUndo = connection(styled.revision + 1, styled.objects.find(object => object.id === line.id), null);
  await commit(client, connectionUndo, styled.revision + 1);
  const connectionDelta = await connectionReader.client.next(message => message.op?.id === connectionUndo.operations[0].id);
  assert.deepEqual(connectionDelta.op.patch, { opacity: null });
  const connectionReset = await stickyReader.client.next(message => message.type === 'snapshot' && message.revision === styled.revision + 2);
  assert.equal(connectionReset.objects.find(object => object.id === line.id).opacity, undefined);
  assert.deepEqual((await f.scene()).objects, snapshot.objects);
});
