import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { DatabaseSync, watchLeaving } from 'node:sqlite';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { deletedObjectRecoveryWindowMs } from '../../server/deleted-objects.mjs';
import { createStore } from '../../server/store.mjs';
import { newFrameStyle } from '../../server/frame-appearance.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const capabilities = ['richText', 'richTextLists', 'richTextLinks', 'richCopy'];
const cutCapabilities = [...capabilities, 'gridAreaCopy', 'gridAreaCut'];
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

async function fixture(t, { source, now } = {}) {
  const db = await temporaryDatabase();
  const options = { staticDir: null, ...(now && { versionOptions: { now }, deletedObjectOptions: { now } }) };
  let app = await startServer(db.path, options);
  t.after(async () => { try { await app.close(); } finally { await db.close(); } });
  const [owner, reader] = await Promise.all(['Lou Grille', 'Camille Lecture'].map(name => account(app.url, name)));
  const callAs = (actor, path, method, body, headers) => request(app.url, path, {
    cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id, ...headers },
  });
  const call = (...args) => callAs(owner, ...args);
  const created = source ? await call('/api/boards/import', 'POST', { format: 'canevif-board', version: 3,
    name: 'Source synthétique', scene: source }) : await call('/api/boards', 'POST', { name: 'Destination synthétique' });
  assert.equal(created.status, 201, created.data.message);
  const { board } = created.data;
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
      'X-Canevif-Account': owner.id, 'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1',
    });
    assert.equal(status, 200);
    return data;
  }
  return { board, database: db, owner, reader, connect, archive, call, callAs, path, async restart() { await app.close(); app = await startServer(db.path, options); } };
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

function cut(scope, revision, scene) {
  const operations = scene.objects.toReversed().map(({ id }) => ({ id: randomUUID(), kind: 'delete', objectId: id }));
  return { type: 'op-batch-cut-grid-areas', id: operations[0].id, draftScope: scope, operations,
    expectedScene: { observedRevision: revision, objects: scene.objects, textFormats: scene.textFormats, gridAreas: scene.gridAreas } };
}

const deletionReceipts = commits => commits.map(({ op, revision }) => ({ objectId: op.objectId, revision }));

test('cutting an existing grid is recoverable as a whole and an old receipt cannot cut its restored incarnation', { timeout: 15000 }, async t => {
  const source = { objects, gridAreas, textFormats };
  const secondGrid = { ...frame, id: 'remain-grid', y: 430, h: 80 };
  const remain = { objects: [secondGrid], gridAreas: [{ objectId: secondGrid.id, noteIds: [] }], textFormats: [] };
  const f = await fixture(t, { source: { objects: [...objects, secondGrid], gridAreas: [...gridAreas, ...remain.gridAreas], textFormats } });
  const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
  assert.equal(snapshot.gridAreaCutBatches, true);
  const before = await f.archive();
  const packet = cut(snapshot.draftScope, before.revision, source);
  const deleted = await publish(author, packet);
  assert.equal(deleted.length, objects.length);
  assert.ok(deleted.every(({ op }) => !Object.hasOwn(op, 'expectedCreatedRevision') && !Object.hasOwn(op, 'gridAreaClipboard')));
  assert.deepEqual((await f.archive()).objects, remain.objects);
  assert.deepEqual((await f.call(f.path + '/history?kind=deleted')).data.history, []);

  const opened = await f.call(f.path + '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(opened.status, 200);
  const duringWorkshop = await f.connect(undefined, cutCapabilities);
  duringWorkshop.client.send(packet);
  const workshopAcks = await Promise.all(packet.operations.map(({ id }) => duringWorkshop.client.next(reply => reply.type === 'ack' && reply.opId === id)));
  assert.deepEqual(workshopAcks.map(ack => ack.revision), deleted.map(({ revision }) => revision));
  await rejected(duringWorkshop.client, cut(snapshot.draftScope, deleted.at(-1).revision, remain), 'rich_copy_private_workshop');
  assert.deepEqual((await f.archive()).objects, remain.objects);
  const closed = await f.call(f.path + '/private-workshop', 'POST', { action: 'close', roundId: opened.data.round.id });
  assert.equal(closed.status, 200);

  await f.restart();
  const { client: reconnected } = await f.connect(undefined, cutCapabilities);
  const restore = await publish(reconnected, create(snapshot.draftScope, source, deletionReceipts(deleted)));
  const after = await f.archive();
  assert.deepEqual(after.gridAreas, [...gridAreas, ...remain.gridAreas]);
  assert.deepEqual(after.textFormats, textFormats);
  reconnected.send(packet);
  const acks = await Promise.all(packet.operations.map(({ id }) => reconnected.next(reply => reply.type === 'ack' && reply.opId === id)));
  assert.deepEqual(acks.map(ack => ack.revision), deleted.map(({ revision }) => revision));
  assert.deepEqual(await f.archive(), after);
  await rejected(reconnected, cut(snapshot.draftScope, before.revision, source), 'object_replaced');
  assert.deepEqual(await f.archive(), after);
  const redo = await publish(reconnected, cut(snapshot.draftScope, restore.at(-1).revision, source));
  assert.equal(redo[0].revision, after.revision + 1);
  assert.deepEqual((await f.archive()).objects, remain.objects);
});

test('cut refuses unsupported clients, external dependencies and a lock without changing the source', { timeout: 15000 }, async t => {
  const source = { objects, gridAreas, textFormats };
  const f = await fixture(t, { source });
  const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
  const { client: legacy, snapshot: legacySnapshot } = await f.connect();
  const { client: reader } = await f.connect(f.reader, cutCapabilities);
  const scope = snapshot.draftScope;
  const revision = (await f.archive()).revision;
  assert.equal(legacySnapshot.gridAreaCutBatches, undefined);
  await rejected(legacy, cut(scope, revision, source), 'invalid_request');
  await rejected(reader, cut(scope, revision, source), 'write_scope_changed');
  await rejected(author, cut(scope, revision, { ...source, objects: [frame, first],
    gridAreas: [{ objectId: frame.id, noteIds: [first.id] }] }), 'rich_text_changed');
  const connector = { id: 'outside-connector', type: 'connector', x: 120, y: 120, w: 114, h: 10, fromId: first.id, toId: second.id };
  const write = async command => {
    const op = { id: randomUUID(), ...command };
    author.send({ type: 'op', draftScope: scope, op });
    await author.next(reply => reply.type === 'op' && reply.op.id === op.id);
  };
  await write({ kind: 'create', object: connector });
  const withConnector = await f.archive();
  await rejected(author, cut(scope, revision, source), 'rich_copy_referenced');
  assert.deepEqual(await f.archive(), withConnector);
  await write({ kind: 'delete', objectId: connector.id });
  await write({ kind: 'update', objectId: frame.id, patch: { locked: true } });
  const locked = await f.archive();
  await rejected(author, cut(scope, revision, source), 'object_locked');
  assert.deepEqual(await f.archive(), locked);
});

test('a full cut recovers 199 notes and its frame before the deadline and expires as one unit', { timeout: 15000 }, async t => {
  // Une seule requête hors du tableau ferait attendre tous les autres, et multiplie les allers-retours par mille.
  const left = [];
  watchLeaving(sql => left.push(sql));
  t.after(() => watchLeaving());
  let time = Date.now();
  const source = fullGrid();
  const f = await fixture(t, { source, now: () => time });
  const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
  const scope = snapshot.draftScope;
  const firstCut = await publish(author, cut(scope, snapshot.revision, source));
  assert.equal(firstCut.length, 200);
  assert.deepEqual((await f.archive()).objects, []);
  time += 30 * 60 * 1000 - 1;
  const restored = await publish(author, create(scope, source, deletionReceipts(firstCut)));
  assert.equal(restored.length, 200);
  assert.deepEqual((await f.archive()).gridAreas, source.gridAreas);

  await f.restart();
  const { client: reconnected } = await f.connect(undefined, cutCapabilities);
  const secondCut = await publish(reconnected, cut(scope, restored.at(-1).revision, source));
  time += 30 * 60 * 1000;
  await rejected(reconnected, create(scope, source, deletionReceipts(secondCut)), 'grid_cut_recovery_expired');
  assert.deepEqual((await f.archive()).objects, []);
  assert.deepEqual(left, []);
  // Témoin : un sondage quitte encore son tableau ; sans lui, une écoute cassée passerait pour un geste sain.
  await f.call(f.path + '/workshop', 'POST', { action: 'vote-start', title: 'Témoin', options: ['Oui', 'Non'] });
  assert.notDeepEqual(left, []);
});

test('a mixed cut retains nonportable layouts and only the original editing scope can restore the cut', { timeout: 15000 }, async t => {
  const free = { id: 'outside-note', type: 'sticky', text: 'Note libre', x: -160, y: 120, w: 90, h: 65 };
  const mixed = { objects: [...objects, free], gridAreas, textFormats };
  const typed = { id: 'outside-table', type: 'table', x: -500, y: 120, w: 240, h: 140,
    text: serializeTableText([['Montant'], ['1,25']]) };
  const source = { ...mixed, objects: [...mixed.objects, typed], tableFields: [{ objectId: typed.id, fields: [{ id: randomUUID(), kind: 'decimal' }] }] };
  const f = await fixture(t, { source });
  const grant = async role => assert.equal((await f.call(f.path + '/share', 'POST', { email: f.reader.email, role })).status, 200);
  await grant('editor');
  const { client: editor, snapshot } = await f.connect(f.reader, cutCapabilities);
  const before = await f.archive();
  await rejected(editor, cut(snapshot.draftScope, snapshot.revision, source), 'grid_cut_nonportable_object');
  assert.deepEqual(await f.archive(), before);
  const removed = await publish(editor, cut(snapshot.draftScope, snapshot.revision, mixed));
  const remainder = await f.archive();
  assert.equal(removed.length, mixed.objects.length);
  assert.deepEqual(remainder.objects, [typed]);
  assert.deepEqual(remainder.tableFields, before.tableFields);

  const { client: owner, snapshot: ownerBoard } = await f.connect(undefined, cutCapabilities);
  await rejected(owner, create(ownerBoard.draftScope, mixed, deletionReceipts(removed)), 'object_replaced');
  await grant('viewer');
  await grant('editor');
  const { client: renewed, snapshot: renewedBoard } = await f.connect(f.reader, cutCapabilities);
  assert.notEqual(renewedBoard.draftScope, snapshot.draftScope);
  await rejected(renewed, create(renewedBoard.draftScope, mixed, deletionReceipts(removed)), 'object_replaced');
  assert.deepEqual(await f.archive(), remainder);
});

test('cut and its exact undo keep presenter notes and cleared versions private after restart', async t => {
  const source = { objects, gridAreas, textFormats };
  const f = await fixture(t, { source });
  const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
  const { client: observer } = await f.connect(f.reader, cutCapabilities);
  const endpoint = f.path + '/presenter-notes/' + frame.id;
  const read = async actor => (await f.callAs(actor, endpoint)).data.note;
  const initial = await f.callAs(f.reader, endpoint);
  assert.equal(initial.status, 200);
  const privateText = 'Repère oral privé';
  const save = await f.callAs(f.reader, endpoint, 'PUT', {
    text: privateText, expectedVersion: null, frameRevision: initial.data.note.frameRevision,
  });
  assert.equal(save.status, 200);
  const ownFirst = await f.call(endpoint, 'PUT', {
    text: 'Repère effacé', expectedVersion: null, frameRevision: initial.data.note.frameRevision,
  });
  const ownCleared = await f.call(endpoint, 'PUT', {
    text: null, expectedVersion: ownFirst.data.note.version, frameRevision: initial.data.note.frameRevision,
  });
  assert.equal(ownCleared.status, 200);

  const firstCut = cut(snapshot.draftScope, snapshot.revision, source);
  const deleted = await publish(author, firstCut);
  await observer.next(message => message.type === 'op' && message.revision === deleted.at(-1).revision);
  for (const actor of [undefined, f.reader]) {
    const response = actor ? await f.callAs(actor, endpoint) : await f.call(endpoint);
    assert.equal(response.status, 404);
  }
  assert.deepEqual((await f.archive()).objects, []);
  assert.deepEqual((await f.call(f.path + '/history?kind=deleted')).data.history, []);
  function noPrivateFields(...values) {
    for (const value of values) {
      const encoded = JSON.stringify(value);
      for (const secret of [privateText, save.data.note.version, ownCleared.data.note.version]) {
        assert.ok(!encoded.includes(secret));
      }
    }
  }
  noPrivateFields(author.frames, observer.frames, await f.archive(), (await f.call(f.path + '/history')).data);
  await f.restart();
  const { client: resumed, snapshot: resume } = await f.connect(undefined, cutCapabilities);
  assert.equal(resume.draftScope, snapshot.draftScope);
  const restored = await publish(resumed, create(resume.draftScope, source, deletionReceipts(deleted)));
  const restoredFrameRevision = restored.find(({ op }) => op.object.id === frame.id).revision;
  assert.deepEqual(await read(f.reader), { ...save.data.note, frameRevision: restoredFrameRevision });
  assert.deepEqual((await f.call(endpoint)).data.note, { ...ownCleared.data.note, frameRevision: restoredFrameRevision });
  assert.equal((await f.callAs(f.reader, endpoint, 'PUT', {
    text: 'Ancien brouillon', expectedVersion: save.data.note.version, frameRevision: initial.data.note.frameRevision,
  })).data.code, 'presenter_frame_changed');
  noPrivateFields(resumed.frames, await f.archive(), (await f.call(f.path + '/history')).data);

  const recut = await publish(resumed, cut(resume.draftScope, restored.at(-1).revision, source));
  assert.equal((await f.call(f.path + '/share?email=' + encodeURIComponent(f.reader.email), 'DELETE')).status, 200);
  const undone = await publish(resumed, create(resume.draftScope, source, deletionReceipts(recut)));
  const nextFrameRevision = undone.find(({ op }) => op.object.id === frame.id).revision;
  assert.equal((await f.call(f.path + '/share', 'POST', { email: f.reader.email, role: 'viewer' })).status, 200);
  assert.deepEqual(await read(f.reader), { text: null, version: null, frameRevision: nextFrameRevision });
  assert.deepEqual((await f.call(endpoint)).data.note, { ...ownCleared.data.note, frameRevision: nextFrameRevision });
  noPrivateFields(resumed.frames, await f.archive(), (await f.call(f.path + '/history')).data);
});

test('cut presenter notes reserve their existing slots and are pruned on expiry', async t => {
  let time = Date.now();
  const now = () => time;
  const extras = Array.from({ length: 256 }, (_, index) => ({ ...frame, id: 'plain-' + index, y: 430 + index * 200 }));
  const source = { objects, gridAreas, textFormats };
  const f = await fixture(t, { source: { ...source, objects: [...objects, ...extras] }, now });
  const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
  const note = id => f.path + '/presenter-notes/' + id;
  const version = (await f.call(note(frame.id))).data.note;
  const saved = await f.call(note(frame.id), 'PUT', {
    text: 'Repère à échéance', expectedVersion: null, frameRevision: version.frameRevision,
  });
  assert.equal(saved.status, 200);
  const sql = new DatabaseSync(f.database.path);
  try {
    const insert = sql.prepare(`INSERT INTO board_presenter_notes (board_id, user_id, frame_id, version, text)
      VALUES (?, ?, ?, ?, NULL)`);
    sql.exec('BEGIN IMMEDIATE');
    for (const extra of extras.slice(1)) insert.run(f.board.id, f.owner.id, extra.id, randomUUID());
    sql.exec('COMMIT');
    const deleted = await publish(author, cut(snapshot.draftScope, snapshot.revision, source));
    const present = sql.prepare('SELECT COUNT(*) AS count FROM board_presenter_note_cuts WHERE board_id = ?');
    assert.equal(present.get(f.board.id).count, 1);
    const free = (await f.call(note(extras[0].id))).data.note;
    const body = { text: 'Nouvelle note de zone', expectedVersion: null, frameRevision: free.frameRevision };
    const limited = await f.call(note(extras[0].id), 'PUT', body);
    assert.equal(limited.data.code, 'presenter_note_limit');

    time += deletedObjectRecoveryWindowMs;
    const store = createStore(f.database.path, { now }, { now }, { now });
    try { store.pruneDeletedObjects(); } finally { store.close(); }
    assert.equal(present.get(f.board.id).count, 0);
    assert.equal((await f.call(note(extras[0].id), 'PUT', body)).status, 200);
    await rejected(author, create(snapshot.draftScope, source, deletionReceipts(deleted)), 'grid_cut_recovery_expired');
    assert.equal((await f.call(note(frame.id))).status, 404);
  } finally {
    sql.close();
  }
});

test('cut preserves the presentation manifest for included and omitted frames', async t => {
  const remainder = { ...frame, id: 'remain-grid', y: 430, h: 80 };
  const source = { objects, gridAreas, textFormats };
  const sequence = [{ id: remainder.id, omitted: false }, { id: frame.id, omitted: true }];
  const f = await fixture(t, { source: { objects: [...objects, remainder],
    gridAreas: [...gridAreas, { objectId: remainder.id, noteIds: [] }], textFormats, presentationSequence: sequence } });
  const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
  const endpoint = f.path + '/presentation-sequence';
  const before = await f.call(endpoint);
  assert.deepEqual(before.data.sequence.frames, sequence);
  await rejected(author, cut(snapshot.draftScope, snapshot.revision, source), 'grid_cut_nonportable_object');
  await rejected(author, cut(snapshot.draftScope, snapshot.revision, {
    objects: [remainder], gridAreas: [{ objectId: remainder.id, noteIds: [] }], textFormats: [],
  }), 'grid_cut_nonportable_object');
  assert.deepEqual(await f.call(endpoint), before);
  assert.deepEqual((await f.archive()).gridAreas, [...gridAreas, { objectId: remainder.id, noteIds: [] }]);
});

test('cut leaves document suggestions intact while a document with no suggestions remains portable', async t => {
  const document = { id: 'document-work', type: 'document', x: -300, y: 20, w: 240, h: 140,
    text: encodeBoardDocument({ title: 'Revue', blocks: [] }) };
  const plain = { ...document, id: 'document-plain', y: 180 };
  const source = { objects: [...objects, document, plain], gridAreas, textFormats };
  const f = await fixture(t, { source });
  const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
  const scope = snapshot.draftScope;
  const endpoint = f.path + '/document-suggestions/' + document.id;
  const read = () => f.call(endpoint, 'GET', undefined, { 'X-Canevif-Draft-Scope': scope });
  const initial = await read();
  assert.equal(initial.status, 200);
  const proposed = await f.call(endpoint, 'POST', { id: randomUUID(), draftScope: scope, generation: initial.data.generation,
    action: 'propose', target: { kind: 'title' }, expectedText: 'Revue', text: 'Relecture' });
  assert.equal(proposed.status, 201, proposed.data.message);
  const before = await read();
  await rejected(author, cut(scope, snapshot.revision, source), 'grid_cut_nonportable_object');
  assert.deepEqual(await read(), before);
  await publish(author, cut(scope, snapshot.revision, { objects: [...objects, plain], gridAreas, textFormats }));
  assert.deepEqual((await f.archive()).objects, [document]);
  assert.deepEqual(await read(), before);
});

test('cut requires the reverse of a valid prototype restoration order', async t => {
  const destination = { ...frame, id: 'target-screen', y: 430, h: 80 };
  const hotspot = { id: 'forward', type: 'rect', x: -180, y: 120, w: 70, h: 40, prototypeTargetId: destination.id };
  const source = { objects: [...objects, hotspot, destination], gridAreas, textFormats };
  const f = await fixture(t, { source });
  const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
  const before = await f.archive();
  await rejected(author, cut(snapshot.draftScope, snapshot.revision, source), 'invalid_request');
  assert.deepEqual(await f.archive(), before);
  const ordered = { ...source, objects: [...objects, destination, hotspot] };
  const removed = await publish(author, cut(snapshot.draftScope, snapshot.revision, ordered));
  assert.deepEqual(removed.map(({ op }) => op.objectId), ordered.objects.toReversed().map(({ id }) => id));
  await publish(author, create(snapshot.draftScope, ordered, deletionReceipts(removed)));
  assert.deepEqual((await f.archive()).objects.find(({ id }) => id === hotspot.id), hotspot);
});

test('cut preserves a selection whose external prototype destination has disappeared', async t => {
  const destination = { ...frame, id: 'target-screen', y: 430, h: 80 };
  const hotspot = { id: 'forward', type: 'rect', x: -180, y: 120, w: 70, h: 40, prototypeTargetId: destination.id };
  const selected = { objects: [...objects, hotspot], gridAreas, textFormats };
  const f = await fixture(t, { source: { ...selected, objects: [...selected.objects, destination] } });
  const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
  const op = { id: randomUUID(), kind: 'delete', objectId: destination.id };
  author.send({ type: 'op', draftScope: snapshot.draftScope, op });
  const deleted = await author.next(reply => reply.type === 'op' && reply.op.id === op.id);
  const before = await f.archive();
  await rejected(author, cut(snapshot.draftScope, deleted.revision, selected), 'grid_cut_nonportable_object');
  assert.deepEqual(await f.archive(), before);
});

test('cut leaves a planning dependency intact when restoring the selected cards would invalidate it', async t => {
  const a = { id: 'card-a', type: 'card', text: 'Préparer', x: -420, y: 120, w: 200, h: 100 };
  const b = { ...a, id: 'card-b', text: 'Publier', y: 270 };
  const connector = { id: 'planning-edge', type: 'connector', cardDependency: true, fromId: a.id, toId: b.id,
    x: -320, y: 220, w: 0, h: 50 };
  const source = { objects: [...objects, a, b, connector], gridAreas, textFormats };
  const f = await fixture(t, { source });
  const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
  const before = await f.archive();
  await rejected(author, cut(snapshot.draftScope, snapshot.revision, source), 'grid_cut_nonportable_object');
  assert.deepEqual(await f.archive(), before);
});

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

test('a grid copy whose note got then lost a link is undone, redone, cut and brought back', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
  const scope = snapshot.draftScope;
  const scene = { objects, gridAreas, textFormats: [] };
  const relink = async () => {
    for (const patch of [{ linkUrl: 'https://exemple.test/' }, { linkUrl: null }, { layer: 0.5 }]) {
      const id = randomUUID();
      author.send({ type: 'op', draftScope: scope, op: { id, kind: 'update', objectId: second.id, patch } });
      await author.next(message => message.op?.id === id);
    }
  };
  const packet = create(scope, scene);
  const committed = await publish(author, packet);
  await relink();
  const deleted = await publish(author, undo(scope, packet, committed));
  await publish(author, create(scope, scene, deletionReceipts(deleted)));
  await relink();
  // La page qui coupe voit encore le champ vidé : son reçu le garde, et le retour se compare à lui.
  const { revision } = await f.archive();
  const emptied = { ...scene, objects: objects.map(object => object.id === second.id ? { ...object, linkUrl: null, layer: 0.5 } : object) };
  const removed = await publish(author, cut(scope, revision, emptied));
  await publish(author, create(scope, emptied, deletionReceipts(removed)));
  assert.deepEqual((await f.archive()).objects.map(({ id }) => id).toSorted(), objects.map(({ id }) => id).toSorted());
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

  const other = { ...frame, ...newFrameStyle, id: 'existing-grid', h: 80 };
  const { status, data } = await f.call(f.path + '/grid-areas', 'POST', {
    id: randomUUID(), draftScope: scope, observedRevision: before.revision,
    areas: [{ id: other.id, expected: null, next: { x: other.x, y: other.y, w: other.w, text: other.text, noteIds: [] } }], notes: [],
  });
  assert.equal(status, 200, data.message);
  const ordinaryGrid = create(scope, { objects: [other], textFormats: [], gridAreas: [{ objectId: other.id, noteIds: [] }] });
  await rejected(author, undo(scope, ordinaryGrid, [{ op: { object: other }, revision: data.receipt.lastRevision }]), 'object_replaced');
  assert.equal((await f.archive()).revision, data.receipt.lastRevision);
});

test('what waits for a cut grid is unreadable, leaves no trace outside, returns with it and expires with its receipt', { timeout: 20_000 }, async t => {
  const source = { objects, gridAreas, textFormats: [] };
  for (const outcome of ['returned', 'expired', 'archived']) {
    let time = Date.now();
    const f = await fixture(t, { source, now: () => time });
    const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
    const scope = snapshot.draftScope;
    const inspect = read => { const sql = new DatabaseSync(f.database.path); try { return read(sql); } finally { sql.close(); } };
    inspect(sql => {
      const { created_revision: generation } = sql.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(f.board.id, first.id);
      sql.prepare('INSERT INTO board_presentation_outlines (board_id, steps) VALUES (?, ?)').run(f.board.id, JSON.stringify([{ id: first.id, generation }]));
      sql.prepare('INSERT INTO board_outline_instructions (board_id, object_id, generation, version, text) VALUES (?, ?, ?, ?, ?)').run(f.board.id, first.id, generation, randomUUID(), 'Consigne en attente');
    });
    const kept = () => inspect(sql => sql.prepare('SELECT generation, text FROM board_outline_instructions WHERE board_id = ?').all(f.board.id));
    const deleted = await publish(author, cut(scope, snapshot.revision, source));
    assert.equal(kept().length, 1);
    const outside = [await f.archive(), (await f.call(f.path)).data, (await f.connect(undefined, cutCapabilities)).snapshot,
      (await f.call(f.path + '/versions', 'POST', { name: 'Pendant' })).data, (await f.call(f.path + '/duplicate', 'POST')).data];
    assert.doesNotMatch(JSON.stringify(outside), /Consigne en attente|:cut:/u);
    if (outcome === 'returned') {
      const back = await publish(author, create(scope, source, deletionReceipts(deleted)));
      assert.deepEqual(kept().map(row => ({ ...row })), [{ generation: back.find(({ op }) => op.object.id === first.id).revision, text: 'Consigne en attente' }]);
      assert.equal(inspect(sql => sql.prepare("SELECT count(*) AS n FROM board_objects WHERE id LIKE ':cut:%'").get().n), 0);
    } else {
      if (outcome === 'archived') assert.equal((await f.call(f.path, 'DELETE')).status, 200);
      else time += deletedObjectRecoveryWindowMs + 1;
      for (let tries = 0; tries < 60 && kept().length; tries++) await new Promise(done => setTimeout(done, 200));
      assert.deepEqual(kept(), []);
    }
  }
});

test('the step of a sketch cut with its grid returns with its instruction', async t => {
  const stroke = (id, x) => ({ id, type: 'pen', x, y: 300, w: 60, h: 40, groupId: 'sketch', frameParentId: frame.id, points: [{ x: 0, y: 0 }, { x: 60, y: 40 }] });
  const strokes = [stroke('stroke-1', 120), stroke('stroke-2', 200)];
  const source = { objects: [{ ...frame, h: 260 }, ...strokes, first, second], gridAreas, textFormats: [] };
  for (const planned of strokes) {
    const f = await fixture(t, { source });
    const { client: author, snapshot } = await f.connect(undefined, cutCapabilities);
    const inspect = read => { const sql = new DatabaseSync(f.database.path); try { return read(sql); } finally { sql.close(); } };
    inspect(sql => {
      const { created_revision: generation } = sql.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(f.board.id, planned.id);
      sql.prepare('INSERT INTO board_presentation_outlines (board_id, steps) VALUES (?, ?)').run(f.board.id, JSON.stringify([{ id: planned.id, generation }]));
      sql.prepare('INSERT INTO board_outline_instructions (board_id, object_id, generation, version, text) VALUES (?, ?, ?, ?, ?)').run(f.board.id, planned.id, generation, randomUUID(), 'Consigne du croquis');
    });
    const deleted = await publish(author, cut(snapshot.draftScope, snapshot.revision, source));
    const back = await publish(author, create(snapshot.draftScope, source, deletionReceipts(deleted)));
    const [step] = inspect(sql => JSON.parse(sql.prepare('SELECT steps FROM board_presentation_outlines WHERE board_id = ?').get(f.board.id).steps));
    assert.ok(strokes.some(({ id }) => id === step?.id), planned.id);
    assert.equal(step.generation, back.find(({ op }) => op.object.id === step.id).revision);
    const kept = inspect(sql => sql.prepare('SELECT object_id, generation, text FROM board_outline_instructions WHERE board_id = ?').all(f.board.id));
    assert.deepEqual(kept.map(row => ({ ...row })), [{ object_id: step.id, generation: step.generation, text: 'Consigne du croquis' }]);
  }
});

function fullGrid() {
  const notes = Array.from({ length: 199 }, (_, index) => ({ id: `note-${index}`, type: 'sticky', text: '',
    frameParentId: frame.id, x: 120 + 114 * (index % 2), y: 120 + 89 * Math.floor(index / 2), w: 90, h: 65 }));
  return { objects: [{ ...frame, h: 105 + 89 * 99 }, ...notes], textFormats: [],
    gridAreas: [{ objectId: frame.id, noteIds: notes.map(({ id }) => id) }] };
}

test('a complete grid can exceed the ordinary recovery quota while a mixed selection retains its independently editable objects', { timeout: 15000 }, async t => {
  const f = await fixture(t);
  const { client: author, snapshot } = await f.connect();
  const scope = snapshot.draftScope;
  const full = fullGrid();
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

test('a mixed grid batch requires shape negotiation and publishes only the formats each peer understands', async t => {
  const f = await fixture(t);
  const old = await f.connect(f.owner, cutCapabilities);
  const modernOptions = [...cutCapabilities, 'richTextShapeLabels'];
  const writer = await f.connect(f.owner, modernOptions);
  const oldReader = await f.connect(f.reader, cutCapabilities);
  const modernReader = await f.connect(f.reader, modernOptions);
  const shape = { id: 'ellipse-libelle', type: 'ellipse', x: 430, y: 150, w: 90, h: 60, text: 'Étape finale' };
  const shapeFormat = { version: 1, label: { basis: shape.text, runs: [{ start: 0, end: 5, bold: true,
    link: 'https://grid.example.test/forme' }] } };
  const scene = { objects: [...objects, shape], gridAreas,
    textFormats: [...textFormats, { objectId: shape.id, format: shapeFormat }] };
  const archive = async () => {
    const response = await f.call(f.path + '/native-archive', 'GET', undefined, {
      'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1',
      'X-Canevif-Native-Archive-Shape-Labels': '1',
    });
    assert.equal(response.status, 200);
    return response.data;
  };
  const incoming = create(writer.snapshot.draftScope, scene);
  await rejected(old.client, incoming, 'invalid_request');
  assert.deepEqual((await archive()).objects, []);
  const confirmed = await publish(writer.client, incoming);
  assert.deepEqual(confirmed.find(({ op }) => op.object.id === shape.id).textFormat, shapeFormat);

  const oldProjection = await result(oldReader.client, incoming);
  const modernProjection = await result(modernReader.client, incoming);
  assert.deepEqual(oldProjection.operations.find(({ op }) => op.object.id === first.id).textFormat, textFormats[0].format);
  assert.equal(Object.hasOwn(oldProjection.operations.find(({ op }) => op.object.id === shape.id), 'textFormat'), false);
  assert.deepEqual(modernProjection.operations.find(({ op }) => op.object.id === shape.id).textFormat, shapeFormat);
  writer.client.send(incoming);
  for (const { op, revision } of confirmed) {
    const receipt = await writer.client.next(message => message.type === 'ack' && message.opId === op.id);
    assert.equal(receipt.revision, revision);
  }
  const created = await archive();
  assert.equal(created.revision, confirmed.at(-1).revision);

  const removed = cut(writer.snapshot.draftScope, created.revision, scene);
  await rejected(old.client, removed, 'invalid_request');
  assert.deepEqual(await archive(), created);
  const deleted = await publish(writer.client, removed);
  assert.deepEqual((await archive()).objects, []);
  await publish(writer.client, create(writer.snapshot.draftScope, scene, deletionReceipts(deleted)));
  const restored = await archive();
  assert.deepEqual(restored.objects, created.objects);
  assert.deepEqual(restored.gridAreas, created.gridAreas);
  assert.deepEqual(restored.textFormats, created.textFormats);
});

test('ordinary rich copy and its guarded undo preserve the negotiated format of a shape', async t => {
  const f = await fixture(t);
  const old = await f.connect(f.owner, capabilities);
  const writer = await f.connect(f.owner, [...capabilities, 'richTextShapeLabels']);
  const shape = { id: 'rect-libelle', type: 'rect', shape: 'rectangle', x: 10, y: 30, w: 70, h: 40, text: 'Projet' };
  const entry = { objectId: shape.id, format: { version: 1, label: { basis: shape.text, defaults: { underline: true } } } };
  const id = randomUUID();
  const incoming = { type: 'op-batch-create-rich-text', id, draftScope: writer.snapshot.draftScope,
    operations: [{ id, kind: 'create', object: shape }], textFormats: [entry] };
  await rejected(old.client, incoming, 'invalid_request');
  const [created] = await publish(writer.client, incoming);
  assert.deepEqual(created.textFormat, entry.format);
  const drop = format => {
    const id = randomUUID();
    return { type: 'op-batch-delete-rich-text', id, draftScope: writer.snapshot.draftScope,
      operations: [{ id, kind: 'delete', objectId: shape.id, expectedCreatedRevision: created.revision }],
      expectedScene: { observedRevision: created.revision, objects: [shape], textFormats: format } };
  };

  await rejected(writer.client, drop([]), 'rich_text_changed');
  const exact = drop([entry]);
  await rejected(old.client, exact, 'invalid_request');
  await publish(writer.client, exact);
  assert.deepEqual((await f.archive()).objects, []);
});
