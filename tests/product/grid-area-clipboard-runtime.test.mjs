import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const capabilities = ['richText', 'richTextLists', 'richTextLinks', 'richCopy'];
const first = { id: 'b', type: 'sticky', x: 120, y: 120, w: 90, h: 65, text: 'Première note', frameParentId: 'grid' };
const second = { id: 'a', type: 'sticky', x: 234, y: 120, w: 90, h: 65, text: 'Seconde note', frameParentId: 'grid' };
const frame = { id: 'grid', type: 'frame', x: 100, y: 100, w: 250, h: 105, text: 'Zone de recette' };
const objects = [frame, first, second];
const gridAreas = [{ objectId: frame.id, noteIds: [first.id, second.id] }];
const textFormats = [{ objectId: first.id, format: { version: 1, label: { basis: first.text,
  runs: [{ start: 0, end: 8, underline: true, link: 'https://grid.example.test/ressource' }] } } }];

function create(scope, scene = { objects, gridAreas, textFormats }, expectedDeletions) {
  const operations = scene.objects.map(object => ({ id: randomUUID(), kind: 'create', object }));
  return { type: 'op-batch-create-grid-areas', id: operations[0].id, draftScope: scope, operations,
    textFormats: scene.textFormats, gridAreas: scene.gridAreas, ...(expectedDeletions && { expectedDeletions }) };
}

function undo(scope, created, commits) {
  const operations = commits.toReversed().map(({ op, revision }) => ({
    id: randomUUID(), kind: 'delete', objectId: op.object.id, expectedCreatedRevision: revision,
  }));
  return { type: 'op-batch-delete-grid-areas', id: operations[0].id, draftScope: scope, operations,
    expectedScene: { observedRevision: commits.at(-1).revision,
      objects: created.operations.map(({ object }) => object), textFormats: created.textFormats, gridAreas: created.gridAreas } };
}

async function fixture(t) {
  const db = await temporaryDatabase();
  let app = await startServer(db.path, { staticDir: null });
  t.after(async () => { try { await app.close(); } finally { await db.close(); } });
  const [owner, reader] = await Promise.all(['Lou Grille', 'Camille Lecture'].map(name => account(app.url, name)));
  const call = (path, method, body, headers) => request(app.url, path, {
    cookie: owner.cookie, method, body, headers: { 'X-MonApp-Account': owner.id, ...headers },
  });
  const { data: { board } } = await call('/api/boards', 'POST', { name: 'Destination synthétique' });
  const path = `/api/boards/${board.id}`;
  assert.equal((await call(`${path}/share`, 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  async function connect(actor = owner, opts = [...capabilities, 'gridAreaCopy'], pin = true) {
    const client = connectBoard(app.url, board.id, actor.cookie, [...(pin ? [['account', actor.id]] : []), ...opts.map(key => [key, '1'])]);
    client.frames = [];
    client.socket.on('message', raw => client.frames.push(JSON.parse(raw.toString())));
    await client.open;
    return { client, snapshot: await client.next(message => message.type === 'snapshot') };
  }
  async function archive() {
    const { status, data } = await call(path + '/native-archive', 'GET', undefined, {
      'X-MonApp-Account': owner.id, 'X-MonApp-Native-Archive-Version': '3', 'X-MonApp-Native-Archive-Links': '1',
    });
    assert.equal(status, 200);
    return data;
  }
  return { reader, connect, archive, call, path, async restart() { await app.close(); app = await startServer(db.path, { staticDir: null }); } };
}

async function result(client, packet) {
  await client.next(message => (message.type === 'op' && message.op.id === packet.id)
    || (message.type === 'batch-error' && message.id === packet.id));
  return client.frames.find(message => (message.type === 'ops' && message.operations[0]?.op.id === packet.id)
    || (message.type === 'batch-error' && message.id === packet.id));
}

async function publish(client, packet) {
  client.send(packet);
  const reply = await result(client, packet);
  assert.equal(reply.type, 'ops', reply.message);
  return reply.operations;
}

async function rejected(client, packet, code) {
  client.send(packet);
  const reply = await result(client, packet);
  assert.equal(reply.type, 'batch-error');
  assert.equal(reply.code, code);
}

test('a clipboard grid publishes atomically, is undone and redone as a complete grid, and replays after restart', { timeout: 15000 }, async t => {
  const f = await fixture(t);
  const { client: author, snapshot } = await f.connect();
  const { client: reader, snapshot: reading } = await f.connect(f.reader, []);
  assert.equal(snapshot.gridAreaCopyBatches, true);
  assert.equal(reading.gridAreaCopyBatches, undefined);
  const packet = create(snapshot.draftScope);
  const committed = await publish(author, packet);
  assert.equal(committed.length, 3);
  assert.deepEqual(committed[0].op.object.gridArea, { version: 1, noteIds: [first.id, second.id] });
  assert.deepEqual(committed[1].textFormat, textFormats[0].format);
  const read = await result(reader, packet);
  assert.deepEqual(read.operations.map(item => item.op), committed.map(item => item.op));
  assert.ok(read.operations.every(item => !Object.hasOwn(item, 'textFormat') && !Object.hasOwn(item, 'gridAreaClipboard')));
  const live = await f.archive();
  assert.deepEqual(live.gridAreas, gridAreas);
  assert.deepEqual(live.textFormats, textFormats);

  const remove = undo(snapshot.draftScope, packet, committed);
  const deleted = await publish(author, remove);
  assert.ok(deleted.every(({ op }) => !Object.hasOwn(op, 'expectedCreatedRevision')));
  assert.deepEqual((await f.archive()).objects, []);
  const redo = create(snapshot.draftScope, { objects, gridAreas, textFormats }, deleted.map(({ op, revision }) => ({ objectId: op.objectId, revision })));
  const restored = await publish(author, redo);
  assert.deepEqual(restored.map(item => item.revision), [7, 8, 9]);
  const after = await f.archive();
  assert.deepEqual(after.gridAreas, gridAreas);
  assert.deepEqual(after.textFormats, textFormats);

  await f.restart();
  const { client: reconnected } = await f.connect();
  reconnected.send(redo);
  const acks = await Promise.all(redo.operations.map(({ id }) => reconnected.next(reply => reply.type === 'ack' && reply.opId === id)));
  assert.deepEqual(acks.map(ack => ack.revision), [7, 8, 9]);
  const different = { ...redo, textFormats: [] };
  await rejected(reconnected, different, 'operation_id_conflict');
  assert.deepEqual(await f.archive(), after);
  const secondUndo = undo(snapshot.draftScope, redo, restored);
  await publish(reconnected, secondUndo);
  await rejected(reconnected, create(snapshot.draftScope, { objects, gridAreas, textFormats }, redo.expectedDeletions), 'object_replaced');
  assert.deepEqual((await f.archive()).objects, []);
});

test('clipboard grids require a capable editor and reject an incomplete scene or concurrent undo without partial changes', { timeout: 15000 }, async t => {
  const f = await fixture(t);
  const { client: author, snapshot } = await f.connect();
  const { client: legacy } = await f.connect(undefined, capabilities);
  const { client: unpinned } = await f.connect(undefined, undefined, false);
  const { client: reader } = await f.connect(f.reader);
  const scope = snapshot.draftScope;
  const initial = await f.archive();
  await rejected(legacy, create(scope), 'invalid_request');
  await rejected(unpinned, create(scope), 'invalid_request');
  await rejected(reader, create(scope), 'write_scope_changed');
  await rejected(author, create(scope, { objects: [{ ...frame, gridArea: { version: 1, noteIds: [first.id, second.id] } }, first, second],
    textFormats, gridAreas }), 'invalid_request');
  await rejected(author, create(scope, { objects, textFormats, gridAreas: [{ objectId: frame.id, noteIds: [first.id] }] }), 'invalid_request');
  assert.deepEqual(await f.archive(), initial);

  const packet = create(scope);
  const committed = await publish(author, packet);
  const connector = { id: 'outside-connector', type: 'connector', x: 120, y: 120, w: 114, h: 10, fromId: first.id, toId: second.id };
  for (const command of [{ kind: 'create', object: connector }, { kind: 'delete', objectId: connector.id }]) {
    const op = { id: randomUUID(), ...command };
    author.send({ type: 'op', draftScope: scope, op });
    await author.next(reply => reply.type === 'op' && reply.op.id === op.id);
    if (command.kind === 'create') {
      const attached = await f.archive();
      await rejected(author, undo(scope, packet, committed), 'rich_copy_referenced');
      assert.deepEqual(await f.archive(), attached);
    }
  }
  const edit = { id: randomUUID(), kind: 'update', objectId: second.id, patch: { text: 'Modifiée après le collage' } };
  author.send({ type: 'op', draftScope: scope, op: edit });
  await author.next(reply => reply.type === 'op' && reply.op.id === edit.id);
  const before = await f.archive();
  await rejected(author, undo(scope, packet, committed), 'rich_text_changed');
  assert.deepEqual(await f.archive(), before);

  const other = { ...frame, id: 'existing-grid', h: 80 };
  const { status, data } = await f.call(f.path + '/grid-areas', 'POST', {
    id: randomUUID(), draftScope: scope, observedRevision: before.revision,
    areas: [{ id: other.id, expected: null, next: { x: other.x, y: other.y, w: other.w, text: other.text, noteIds: [] } }], notes: [],
  });
  assert.equal(status, 200, data.message);
  const ordinaryGrid = create(scope, { objects: [other], textFormats: [], gridAreas: [{ objectId: other.id, noteIds: [] }] });
  await rejected(author, undo(scope, ordinaryGrid, [{ op: { object: other }, revision: data.receipt.lastRevision }]), 'object_replaced');
  assert.equal((await f.archive()).revision, data.receipt.lastRevision);
});

test('a complete grid can exceed the ordinary recovery quota while a mixed selection retains its independently editable objects', { timeout: 15000 }, async t => {
  const f = await fixture(t);
  const { client: author, snapshot } = await f.connect();
  const scope = snapshot.draftScope;
  const notes = Array.from({ length: 199 }, (_, index) => ({ id: `note-${index}`, type: 'sticky', text: '',
    frameParentId: frame.id, x: 120 + 114 * (index % 2), y: 120 + 89 * Math.floor(index / 2), w: 90, h: 65 }));
  const full = { objects: [{ ...frame, h: 105 + 89 * 99 }, ...notes], textFormats: [],
    gridAreas: [{ objectId: frame.id, noteIds: notes.map(({ id }) => id) }] };
  const createFull = create(scope, full);
  const committed = await publish(author, createFull);
  assert.equal(committed.length, 200);
  const removed = await publish(author, undo(scope, createFull, committed));
  assert.equal(removed.length, 200);
  const restore = deleted => deleted.map(({ op, revision }) => ({ objectId: op.objectId, revision }));
  const durable = await f.connect();
  const restored = await publish(durable.client, create(scope, full, restore(removed)));
  assert.equal(restored.length, 200);
  assert.deepEqual((await f.archive()).gridAreas, full.gridAreas);

  const ordinaryFrame = { ...frame, id: 'plain-frame', x: -300, h: 100 };
  const mixed = { objects: [{ ...frame, id: 'empty-grid', h: 80 }, ordinaryFrame, {
    ...first, id: 'plain-note', x: -280, frameParentId: ordinaryFrame.id,
  }], gridAreas: [{ objectId: 'empty-grid', noteIds: [] }], textFormats: [] };
  const packet = create(scope, mixed);
  const published = await publish(durable.client, packet);
  const deleted = await publish(durable.client, undo(scope, packet, published));
  assert.deepEqual((await f.call(f.path + '/history?kind=deleted')).data.history, []);
  const mixedRestore = await publish(durable.client, create(scope, mixed, restore(deleted)));
  assert.equal(mixedRestore.at(-1).op.object.frameParentId, ordinaryFrame.id);
});
