import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const link = 'https://example.test/fiche';
const note = { id: 'post-it', type: 'sticky', text: 'Note enrichie', x: 10, y: 20, w: 150, h: 100 };
const text = { id: 'texte', type: 'text', text: 'Libellé', x: 180, y: 20, w: 150, h: 100 };
const format = { version: 1, label: { basis: note.text, runs: [{ start: 0, end: 4, underline: true, link }] } };
const textFormats = [{ objectId: note.id, format }];
function create(objects = [note, text], formats = textFormats, expectedDeletions) {
  const operations = objects.map(object => ({ id: randomUUID(), kind: 'create', object }));
  return { type: 'op-batch-create-rich-text', id: operations[0].id, textFormats: formats, operations,
    ...(expectedDeletions && { expectedDeletions }) };
}
function remove({ revision, objects, textFormats: formats }, generations) {
  const operations = objects.map(({ id }, index) => ({ id: randomUUID(), kind: 'delete', objectId: id,
    ...(generations && { expectedCreatedRevision: generations[index] }) }));
  return { type: 'op-batch-delete-rich-text', id: operations[0].id, operations,
    expectedScene: { observedRevision: revision, objects, textFormats: formats } };
}

async function fixture(t, restricted = false) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, reader] = await Promise.all(['Lou', 'Alix'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user.cookie, method, body, headers });
  let space;
  let admitMember;
  if (restricted) {
    const { data: { organization } } = await call(owner, '/api/organizations', 'POST', { name: 'Organisation de recette' });
    const orgPath = '/api/organizations/' + organization.id;
    ({ data: { space } } = await call(owner, orgPath + '/spaces', 'POST', { name: 'Espace de recette' }));
    admitMember = async user => {
      const { data: { token } } = await call(owner, orgPath + '/invites', 'POST', {});
      assert.equal((await call(user, '/api/organization-invites/redeem', 'POST', { token })).status, 200);
    };
    await admitMember(reader);
    const policyPath = orgPath + '/classification';
    const pin = { 'X-Canevif-Account': owner.id };
    const label = { id: 'interne', name: 'Interne', description: '', color: 'teal', guidelineUrl: null, restrictReplication: true };
    const open = { id: 'ouvert', name: 'Diffusion libre', description: '', color: 'blue', guidelineUrl: null };
    const configured = await call(owner, policyPath, 'PUT', {
      expectedVersion: 0, catalog: { labels: [open, label], defaultId: label.id },
    }, pin);
    assert.equal(configured.status, 200, configured.data.message);
    assert.equal((await call(owner, policyPath + '/publish', 'POST', { expectedVersion: configured.data.state.version }, pin)).status, 200);
  }
  const { data: { board } } = await call(owner, '/api/boards', 'POST', { name: 'Recette texte enrichi', ...(space && { spaceId: space.id }) });
  const path = '/api/boards/' + board.id;
  assert.equal((await call(owner, path + '/share', 'POST', { email: reader.email, role: restricted ? 'editor' : 'viewer' })).status, 200);
  async function connect(user, capabilities, expectsCopy = false) {
    const client = connectBoard(app.url, board.id, user.cookie, [['account', user.id], ...capabilities.map(name => [name, '1'])]);
    const frames = [];
    client.socket.on('message', raw => frames.push(JSON.parse(raw.toString())));
    await client.open;
    const snapshot = await client.next(message => message.type === 'snapshot');
    assert.equal(snapshot.richText?.createBatch, expectsCopy ? true : undefined);
    return { client, draftScope: snapshot.draftScope, frames, snapshot };
  }
  async function archive() {
    const response = await call(owner, path + '/native-archive', 'GET', undefined, {
      'X-Canevif-Account': owner.id, 'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1',
      'X-Canevif-Native-Archive-Shape-Labels': '1',
    });
    assert.equal(response.status, 200);
    return response.data;
  }
  return { owner, reader, connect, archive, call, path, database,
    async viewer() {
      const user = await account(app.url, 'Sam lecture');
      await admitMember?.(user);
      assert.equal((await call(owner, path + '/share', 'POST', { email: user.email, role: 'viewer' })).status, 200);
      return user;
    },
    async restart() { await app.close(); app = await startServer(database.path); } };
}

const full = ['richText', 'richTextLists', 'richTextLinks', 'richCopy'];
const send = ({ client, draftScope }, packet) => client.send({ ...packet, draftScope });
const rejection = ({ client }, packet) => client.next(message => message.type === 'batch-error' && message.id === packet.id);
const published = ({ client }, packet) => client.next(message =>
  message.type === 'op' && message.op.id === packet.operations.at(-1).id
  || message.type === 'batch-error' && message.id === packet.id).then(message => {
  assert.equal(message.type, 'op', message.message);
  return message.revision;
});
const receipt = ({ client }, operations) => Promise.all(operations.map(operation =>
  client.next(message => message.type === 'ack' && message.opId === operation.id)));
async function memberOperation({ client, draftScope }, command) {
  const op = { id: randomUUID(), ...command };
  client.send({ type: 'op', draftScope, op });
  return client.next(message => message.type === 'op' && message.op.id === op.id);
}

const sketchCapabilities = [...full, 'stickySketchClipboard'];
const sketched = { ...note, stickySketch: [[[50, 180], [620, 480]], [[1000, 1000]]] };

function cutSketch(scene) {
  const packet = remove(scene);
  return { ...packet, type: 'op-batch-cut-with-sketches', expectedScene: { ...packet.expectedScene, requireRecovery: true } };
}

test('sketch cut uses a scoped receipt and restores the exact drawing and text marks over WebSocket', async t => {
  const f = await fixture(t);
  const [owner, legacy, viewer] = await Promise.all([
    f.connect(f.owner, sketchCapabilities, true), f.connect(f.owner, full, true), f.connect(f.reader, sketchCapabilities, true),
  ]);
  assert.equal(owner.snapshot.stickySketchClipboard, true);
  assert.equal(legacy.snapshot.stickySketchClipboard, undefined);

  const start = create([sketched, text], textFormats);
  send(owner, start);
  await published(owner, start);
  await published(legacy, start);
  const before = await f.archive();
  assert.deepEqual(before.objects.find(object => object.id === note.id).stickySketch, sketched.stickySketch);
  async function denied(actor, packet, code) {
    const saved = await f.archive();
    send(actor, packet);
    const error = await rejection(actor, packet);
    assert.equal(error.code, code, error.message);
    assert.deepEqual(await f.archive(), saved);
  }
  await denied(legacy, cutSketch(before), 'invalid_request');
  await denied({ ...viewer, draftScope: owner.draftScope }, cutSketch(before), 'write_scope_changed');
  const outdated = cutSketch(before);
  const change = await memberOperation(legacy, { kind: 'update', objectId: text.id, patch: { x: 200 } });
  assert.equal(change.revision, before.revision + 1);
  await denied(owner, outdated, 'rich_text_changed');
  const current = await f.archive();
  const reactionPath = f.path + '/sticky-reactions/' + note.id;
  const pin = { 'X-Canevif-Account': f.owner.id };
  const watch = await f.call(f.owner, `${reactionPath}?revision=${current.revision}`, 'GET', undefined, pin);
  assert.equal(watch.status, 200);
  const reaction = { kind: 'approve', createdRevision: watch.data.createdRevision, present: true };
  assert.equal((await f.call(f.owner, reactionPath, 'PUT', reaction, pin)).status, 200);
  await denied(owner, cutSketch(current), 'rich_copy_recovery_unavailable');
  const reacted = await f.call(f.owner, `${reactionPath}?revision=${current.revision}`, 'GET', undefined, pin);
  assert.deepEqual(reacted.data.reactions, [{ kind: 'approve', count: 1, mine: true }]);
  assert.equal((await f.call(f.owner, reactionPath, 'PUT', { ...reaction, present: false }, pin)).status, 200);
  const cut = cutSketch(current);
  send(owner, cut);
  const removed = await published(owner, cut);
  await published(viewer, cut);
  assert.equal(removed, current.revision + 2);
  assert.deepEqual((await f.archive()).objects, []);
  assert.deepEqual((await f.archive()).textFormats, []);

  const deletions = cut.operations.map(({ objectId }, index) => ({ objectId, revision: current.revision + index + 1 }));
  const undo = (objects = current.objects) => ({ ...create(objects, current.textFormats, deletions),
    type: 'op-batch-restore-cut-with-sketches' });
  await denied(owner, { ...undo(), type: 'op-batch-restore-removed-with-text-formats' }, 'object_replaced');
  await denied(owner, undo(current.objects.map(object => object.id === note.id
    ? { ...object, stickySketch: [[[500, 500]]] } : object)), 'rich_text_changed');
  await f.restart();
  const reconnected = await f.connect(f.owner, sketchCapabilities, true);
  send(reconnected, cut);
  assert.deepEqual((await receipt(reconnected, cut.operations)).map(({ revision }) => revision), [removed - 1, removed]);
  const restore = undo();
  send(reconnected, restore);
  assert.equal(await published(reconnected, restore), removed + 2);
  assert.deepEqual((await f.archive()).objects, current.objects);
  assert.deepEqual((await f.archive()).textFormats, current.textFormats);
  send(reconnected, restore);
  assert.deepEqual((await receipt(reconnected, restore.operations)).map(({ revision }) => revision), [removed + 1, removed + 2]);
  assert.equal((await f.archive()).revision, removed + 2);
});

test('a clipboard sketch cut cannot bypass replication or the private workshop guard', async t => {
  const f = await fixture(t, true);
  const [owner, editor] = await Promise.all([f.connect(f.owner, sketchCapabilities, true), f.connect(f.reader, sketchCapabilities, true)]);
  const start = create([sketched], []);
  send(owner, start);
  await published(owner, start);
  const before = await f.archive();
  const denied = async (actor, code) => {
    const cut = cutSketch(before);
    send(actor, cut);
    assert.equal((await rejection(actor, cut)).code, code);
    assert.deepEqual(await f.archive(), before);
  };
  await denied(editor, 'board_replication_restricted');
  const workshop = await f.call(f.owner, f.path + '/private-workshop', 'POST',
    { action: 'start', anonymous: true, allowOthersToClose: false }, { 'X-Canevif-Account': f.owner.id });
  assert.equal(workshop.status, 200);
  await denied(owner, 'rich_copy_private_workshop');
});

test('rich creates commit objects and formats together and project ordered frames by capability', async t => {
  const f = await fixture(t);
  const [author, latest, partial, plain] = await Promise.all([
    f.connect(f.owner, full, true), f.connect(f.reader, full, true),
    f.connect(f.reader, ['richText', 'richCopy']), f.connect(f.reader, []),
  ]);
  const rejected = create([note, text], [{ objectId: note.id, format: { ...format, label: { ...format.label, basis: 'invalide' } } }]);
  const baseline = await f.archive();
  send(author, rejected);
  assert.equal((await rejection(author, rejected)).code, 'invalid_request');
  assert.deepEqual(await f.archive(), baseline);

  const packet = create();
  const unnegotiated = await f.connect(f.owner, ['richText', 'richTextLists', 'richTextLinks']);
  const legacyAttempt = create();
  send(unnegotiated, legacyAttempt);
  assert.equal((await rejection(unnegotiated, legacyAttempt)).code, 'invalid_request');
  const readerAttempt = create();
  send({ ...latest, draftScope: author.draftScope }, readerAttempt);
  assert.equal((await rejection(latest, readerAttempt)).code, 'write_scope_changed');
  send(author, packet);
  const revisions = await Promise.all([author, latest, partial, plain].map(client => published(client, packet)));
  assert.deepEqual(revisions, Array(4).fill(baseline.revision + 2));
  const states = await f.archive();
  assert.deepEqual(states.textFormats, textFormats);
  const entries = latest.frames.find(message => message.type === 'ops').operations;
  assert.deepEqual(entries[0].textFormat, format);
  assert.equal(Object.hasOwn(entries[0].op.object, 'textFormat'), false);
  const legacyRich = partial.frames.filter(message => message.type === 'op');
  assert.deepEqual(legacyRich.map(message => message.revision), [baseline.revision + 1, baseline.revision + 2]);
  assert.equal(legacyRich[0].textFormat.label.runs[0].underline, true);
  assert.equal(Object.hasOwn(legacyRich[0].textFormat.label.runs[0], 'link'), false);
  assert.ok(plain.frames.find(message => message.type === 'ops').operations.every(entry => !Object.hasOwn(entry, 'textFormat')));
  const duplicateObject = create([{ ...note, id: 'pas-de-creation-partielle' }, text], []);
  send(author, duplicateObject);
  assert.equal((await rejection(author, duplicateObject)).code, 'object_exists');
  assert.deepEqual(await f.archive(), states);

  await f.restart();
  const reconnected = await f.connect(f.owner, full, true);
  send(reconnected, packet);
  const receipts = await receipt(reconnected, packet.operations);
  assert.deepEqual(receipts.map(message => message.revision), [baseline.revision + 1, baseline.revision + 2]);
  assert.deepEqual(await f.archive(), states);
  const modified = { ...packet, textFormats: [{ objectId: note.id, format: { ...format, label: {
    ...format.label, runs: [{ ...format.label.runs[0], link: 'https://example.test/autre' }],
  } } }] };
  const sameBatchId = { ...create([{ ...note, id: 'autre' }], []), id: packet.id };
  send(reconnected, sameBatchId);
  assert.equal((await rejection(reconnected, sameBatchId)).code, 'invalid_request');
  await reconnected.client.close();
  const nextClient = await f.connect(f.owner, full, true);
  send(nextClient, modified);
  assert.equal((await rejection(nextClient, modified)).code, 'operation_id_conflict');
  await nextClient.client.close();
  const retryClient = await f.connect(f.owner, full, true);
  send(retryClient, packet);
  const firstReplay = await retryClient.client.next(message => message.type === 'ack' && message.opId === packet.id
    || message.type === 'batch-error' && message.id === packet.id);
  assert.equal(firstReplay.type, 'ack', firstReplay.code);
  const replay = await receipt(retryClient, packet.operations);
  assert.deepEqual(replay.map(message => message.revision), receipts.map(message => message.revision));
  assert.deepEqual(await f.archive(), states);
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const stored = JSON.parse(db.prepare('SELECT payload FROM board_operations WHERE operation_id = ?').get(packet.operations[0].id).payload);
    assert.match(stored.richCopyHash, /^[a-f0-9]{64}$/u);
    assert.ok(!JSON.stringify(stored).includes(link));
  } finally { db.close(); }
});

test('rich cut verifies every preimage and its exact replay leaves a later restoration intact', async t => {
  const f = await fixture(t);
  const [a, b] = await Promise.all([f.connect(f.owner, full, true), f.connect(f.owner, full, true)]);
  const first = create();
  send(a, first);
  const revision = await published(a, first);
  const initial = await f.archive();
  async function refused(packet, code) {
    const before = await f.archive();
    send(a, packet);
    const error = await a.client.next(message => message.type === 'batch-error' && message.id === packet.id
      || message.type === 'op' && message.op.id === packet.operations[0].id);
    assert.equal(error.type, 'batch-error', 'An incompatible copy changed the scene');
    assert.equal(error.code, code, error.message);
    assert.deepEqual(await f.archive(), before);
  }

  await refused(remove({ ...initial, textFormats: [] }), 'rich_text_changed');
  await refused(remove(initial, [revision, revision]), 'object_replaced');
  const moveStale = remove(initial);
  await memberOperation(b, { kind: 'update', objectId: text.id, patch: { x: 200 } });
  await refused(moveStale, 'rich_text_changed');
  await memberOperation(b, { kind: 'update', objectId: text.id, patch: { locked: true } });
  await refused(remove(await f.archive()), 'object_locked');
  await memberOperation(b, { kind: 'update', objectId: text.id, patch: { locked: false } });

  const before = await f.archive();
  const held = remove(before);
  const packet = remove(before, [revision - 1, revision]);
  packet.expectedScene.requireRecovery = true;
  send(a, packet);
  const deletedRevision = await published(a, packet);
  const removed = await f.archive();
  assert.equal(deletedRevision, before.revision + 2);
  assert.deepEqual(removed.objects, []);
  assert.deepEqual(removed.textFormats, []);
  const deletions = packet.operations.map(({ objectId }, index) => ({ objectId, revision: before.revision + index + 1 }));
  await refused(create(before.objects, textFormats), 'object_replaced');
  await refused(create(before.objects, [], deletions), 'rich_text_changed');
  await refused(create(before.objects.map(object => ({ ...object, w: object.w + 1 })), textFormats, deletions), 'rich_text_changed');
  await refused(create(before.objects, textFormats, deletions.slice(1)), 'invalid_request');

  const restore = create(before.objects, textFormats, deletions);
  send(a, restore);
  await published(a, restore);
  const recovered = await f.archive();
  assert.equal(recovered.revision, deletedRevision + 2);
  assert.deepEqual(recovered.objects, before.objects);
  assert.deepEqual(recovered.textFormats, textFormats);
  await refused(held, 'object_replaced');
  await f.restart();
  const reopened = await f.connect(f.owner, full, true);
  send(reopened, packet);
  assert.deepEqual((await receipt(reopened, packet.operations)).map(message => message.revision), [deletedRevision - 1, deletedRevision]);
  assert.deepEqual(await f.archive(), recovered);

  const collaborator = await f.connect(f.owner, full, true);
  const anotherDeletion = remove(recovered);
  send(collaborator, anotherDeletion);
  const laterRevision = await published(collaborator, anotherDeletion);
  const afterLaterDeletion = await f.archive();
  const obsoleteUndo = create(before.objects, textFormats, deletions);
  send(reopened, obsoleteUndo);
  assert.equal((await rejection(reopened, obsoleteUndo)).code, 'object_replaced');
  assert.deepEqual(await f.archive(), afterLaterDeletion);
  send(reopened, restore);
  assert.deepEqual((await receipt(reopened, restore.operations)).map(message => message.revision), [deletedRevision + 1, deletedRevision + 2]);
  assert.deepEqual(await f.archive(), afterLaterDeletion);
  assert.equal(laterRevision, recovered.revision + 2);
});

test('classified editors and a private workshop cannot create or cut rich copies', async t => {
  const f = await fixture(t, true);
  const [admin, editor] = await Promise.all([f.connect(f.owner, full, true), f.connect(f.reader, full, true)]);
  const packet = create();
  send(admin, packet);
  await published(admin, packet);
  const before = await f.archive();
  const paste = () => create([{ ...note, id: 'autre-post-it' }], [{ objectId: 'autre-post-it', format }]);
  async function check(actor, pending, code) {
    send(actor, pending);
    const error = await rejection(actor, pending);
    assert.equal(error.code, code, error.message);
    assert.deepEqual(await f.archive(), before);
  }
  const table = { id: 'tableau', type: 'table', text: serializeTableText([['Tâche'], ['Relire']]), x: 400, y: 20, w: 200, h: 120 };
  const typed = () => ({ ...create([table], []), tables: [{ objectId: table.id, fields: [{ id: randomUUID(), kind: 'text' }] }] });
  await check(editor, typed(), 'board_replication_restricted');
  await check(editor, paste(), 'board_replication_restricted');
  await check(editor, remove(before), 'board_replication_restricted');
  const response = await f.call(f.owner, f.path + '/private-workshop', 'POST',
    { action: 'start', anonymous: true, allowOthersToClose: false }, { 'X-Canevif-Account': f.owner.id });
  assert.equal(response.status, 200);
  await check(admin, typed(), 'rich_copy_private_workshop');
  await check(admin, paste(), 'rich_copy_private_workshop');
  await check(admin, remove(before), 'rich_copy_private_workshop');
});

test('classified editors can remove and restore an exact rich selection without clipboard privileges', async t => {
  const f = await fixture(t, true);
  const capabilities = [...full, 'richTextShapeLabels'];
  const [admin, editor, viewer, old] = await Promise.all([
    f.connect(f.owner, capabilities, true), f.connect(f.reader, capabilities, true),
    f.viewer().then(user => f.connect(user, capabilities, true)), f.connect(f.reader, []),
  ]);
  assert.equal(editor.snapshot.richText.deleteBatch, true);
  assert.equal(old.snapshot.richText?.deleteBatch, undefined);

  const frame = { id: 'repere-frame', type: 'frame', text: 'Zone', x: 0, y: 0, w: 600, h: 450 };
  const shape = { ...note, id: 'repere-forme', type: 'ellipse', frameParentId: frame.id };
  const label = { objectId: shape.id, format };
  const creation = create([frame, shape, text], [label]);
  send(admin, creation);
  const creationRevision = await published(admin, creation);
  let before = await f.archive();
  assert.deepEqual(before.textFormats, [label]);
  let objects = [text.id, shape.id].map(id => before.objects.find(object => object.id === id));
  let scene = { ...before, objects };
  function localRemove() {
    const packet = remove(scene, [creationRevision, creationRevision - 1]);
    return { ...packet, type: 'op-batch-remove-with-text-formats',
      expectedScene: { ...packet.expectedScene, requireRecovery: true } };
  }
  async function denied(actor, packet, code) {
    send(actor, packet);
    const failure = await rejection(actor, packet);
    assert.equal(failure.code, code, failure.message);
    return failure;
  }
  await denied(editor, create([{ ...shape, id: 'copie-forme' }], [{ ...label, objectId: 'copie-forme' }]), 'board_replication_restricted');
  await denied(editor, remove(scene), 'board_replication_restricted');
  await denied(old, localRemove(), 'invalid_request');
  await denied({ ...editor, draftScope: randomUUID() }, localRemove(), 'write_scope_changed');
  await denied({ ...viewer, draftScope: editor.draftScope }, localRemove(), 'write_scope_changed');
  const noRecovery = localRemove();
  delete noRecovery.expectedScene.requireRecovery;
  await denied(editor, noRecovery, 'invalid_request');

  const lockPath = `${f.path}/object-lock/${text.id}`;
  const pin = { 'X-Canevif-Account': f.owner.id };
  const { status, data: lock } = await f.call(f.owner, lockPath, 'GET', undefined, pin);
  assert.equal(status, 200);
  async function setLock(state, mode) {
    const result = await f.call(f.owner, lockPath, 'PUT', {
      operationId: randomUUID(), draftScope: admin.draftScope, expectedGeneration: state.generation,
      expectedToken: state.token, mode,
    }, pin);
    assert.equal(result.status, 200, result.data?.message);
    const current = await f.call(f.owner, lockPath, 'GET', undefined, pin);
    assert.equal(current.status, 200);
    return current.data;
  }
  const locked = await setLock(lock, 'facilitator');
  await denied(editor, localRemove(), 'object_locked');
  await setLock(locked, 'open');
  before = await f.archive();
  objects = [text.id, shape.id].map(id => before.objects.find(object => object.id === id));
  scene = { ...before, objects };

  await memberOperation(admin, { kind: 'update', objectId: shape.id, patch: { x: 45 } });
  const changed = await f.archive();
  await denied(editor, localRemove(), 'rich_text_changed');
  assert.deepEqual(await f.archive(), changed);
  before = changed;
  objects = [text.id, shape.id].map(id => before.objects.find(object => object.id === id));
  scene = { ...before, objects };

  const removal = localRemove();
  send(editor, removal);
  const lastRemoval = await published(editor, removal);
  await published(viewer, removal);
  const deleted = await f.archive();
  assert.deepEqual(deleted.objects.map(object => object.id), [frame.id]);
  assert.deepEqual(deleted.textFormats, []);
  send(editor, removal);
  assert.deepEqual((await receipt(editor, removal.operations)).map(({ revision }) => revision), [lastRemoval - 1, lastRemoval]);
  const expectedDeletions = removal.operations.map(({ objectId }, index) => ({ objectId, revision: lastRemoval - 1 + index }));
  const localRestore = (restored = objects.toReversed(), formats = [label], deletions = expectedDeletions) =>
    ({ ...create(restored, formats, deletions), type: 'op-batch-restore-removed-with-text-formats' });
  const freshCreation = localRestore();
  delete freshCreation.expectedDeletions;
  await denied(editor, freshCreation, 'invalid_request');
  await denied(editor, localRestore([shape], [label], expectedDeletions.slice(1)), 'object_replaced');
  await denied(admin, localRestore(), 'object_replaced');
  await denied(editor, localRestore(objects.toReversed(), [{ ...label, format: { ...format,
    label: { basis: shape.text, runs: [{ start: 0, end: 4, bold: true }] } } }]), 'rich_text_changed');
  assert.deepEqual(await f.archive(), deleted);

  const restore = localRestore();
  send(editor, restore);
  const restoredRevision = await published(editor, restore);
  assert.equal(await published(viewer, restore), restoredRevision);
  const restored = await f.archive();
  assert.deepEqual(restored.objects.toSorted((a, b) => a.id.localeCompare(b.id)),
    before.objects.toSorted((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(restored.textFormats, before.textFormats);
  const modernDelta = viewer.frames.find(message => message.type === 'ops'
    && message.operations.some(({ op }) => op.id === restore.id));
  assert.deepEqual(modernDelta.operations[0].textFormat, format);
  assert.equal(Object.hasOwn(modernDelta.operations[0].op, 'richRemoval'), false);
  const oldDelta = old.frames.find(message => message.type === 'ops'
    && message.operations.some(({ op }) => op.id === restore.id));
  assert.ok(oldDelta.operations.every(entry => !Object.hasOwn(entry, 'textFormat')));
  send(editor, restore);
  assert.deepEqual((await receipt(editor, restore.operations)).map(({ revision }) => revision), [restoredRevision - 1, restoredRevision]);

  // The local inverse is not a general restore of a deletion from another editing command.
  const ordinary = { ...text, id: 'repere-suppression-ordinaire' };
  await memberOperation(editor, { kind: 'create', object: ordinary });
  const { revision: ordinaryDeletion } = await memberOperation(editor, { kind: 'delete', objectId: ordinary.id });
  await denied(editor, localRestore([ordinary], [], [{ objectId: ordinary.id, revision: ordinaryDeletion }]), 'object_replaced');

  const workshop = await f.call(f.owner, f.path + '/private-workshop', 'POST',
    { action: 'start', anonymous: true, allowOthersToClose: false }, pin);
  assert.equal(workshop.status, 200);
  await denied(editor, localRemove(), 'rich_copy_private_workshop');
  await denied(editor, restore, 'rich_copy_private_workshop');
});

test('a restorable cut rolls back if retention evicts part of its preimages', async t => {
  const f = await fixture(t);
  const author = await f.connect(f.owner, full, true);
  const selection = [note, ...Array.from({ length: 100 }, (_, index) => ({ ...text, id: 'texte-' + index }))];
  const created = create(selection);
  send(author, created);
  await published(author, created);
  const before = await f.archive();
  const cut = remove(before);
  cut.expectedScene.requireRecovery = true;
  send(author, cut);
  assert.equal((await rejection(author, cut)).code, 'rich_copy_recovery_unavailable');
  assert.deepEqual(await f.archive(), before);

  const invalidGuard = remove(before);
  invalidGuard.expectedScene.requireRecovery = false;
  send(author, invalidGuard);
  assert.equal((await rejection(author, invalidGuard)).code, 'invalid_request');
  const withoutRecovery = remove(before);
  send(author, withoutRecovery);
  const revision = await published(author, withoutRecovery);
  assert.equal(revision, before.revision + selection.length);
  assert.deepEqual((await f.archive()).objects, []);
});

test('an area removed with its content comes back with it in one batch, and never into another generation', async t => {
  const f = await fixture(t);
  const owner = await f.connect(f.owner, full, true);
  const outer = { id: 'zone', type: 'frame', text: 'Zone', x: 0, y: 0, w: 800, h: 600 };
  const inner = { id: 'zone-interne', type: 'frame', text: 'Tri', x: 0, y: 0, w: 400, h: 400, frameParentId: outer.id };
  const member = { ...note, frameParentId: inner.id };
  const start = create([outer, inner, member], textFormats);
  send(owner, start);
  await published(owner, start);
  const before = await f.archive();
  const packet = remove({ ...before, objects: before.objects.toReversed() });
  const cut = { ...packet, expectedScene: { ...packet.expectedScene, requireRecovery: true } };
  send(owner, cut);
  const removed = await published(owner, cut);
  assert.deepEqual((await f.archive()).objects, []);
  const deletions = cut.operations.map(({ objectId }, index) => ({ objectId, revision: removed - 2 + index })).toReversed();

  const orphan = create([inner, member], textFormats, deletions.slice(1));
  send(owner, orphan);
  assert.equal((await rejection(owner, orphan)).code, 'frame_parent_unavailable');

  const restore = create([outer, inner, member], textFormats, deletions);
  send(owner, restore);
  await published(owner, restore);
  const after = await f.archive();
  assert.deepEqual(after.objects, before.objects);
  assert.deepEqual(after.textFormats, before.textFormats);
});

test('a restorable rich cut does not discard a card assignment', async t => {
  const f = await fixture(t);
  const author = await f.connect(f.owner, full, true);
  const card = { ...text, id: 'carte', type: 'card', cardAssigneeId: f.reader.id };
  const created = create([note, card]);
  send(author, created);
  await published(author, created);
  const { data: before } = await f.call(f.owner, f.path);
  assert.equal(before.objects.find(object => object.id === card.id).cardAssigneeId, f.reader.id);
  const cut = remove({ ...before, textFormats });
  cut.expectedScene.requireRecovery = true;
  send(author, cut);
  assert.equal((await rejection(author, cut)).code, 'rich_copy_recovery_unavailable');
  assert.deepEqual((await f.call(f.owner, f.path)).data, before);
});

test('undoing a rich copy protects dependencies added by another editor while allowing its own connector', async t => {
  const f = await fixture(t);
  assert.equal((await f.call(f.owner, f.path + '/share', 'POST', { email: f.reader.email, role: 'editor' })).status, 200);
  const [owner, editor] = await Promise.all([f.connect(f.owner, full, true), f.connect(f.reader, full, true)]);
  const connector = { id: 'interne', type: 'connector', x: 10, y: 20, w: 100, h: 10, fromId: note.id, toId: text.id };
  const copied = create([note, text, connector]);
  send(owner, copied);
  await published(owner, copied);
  const copiedScene = await f.archive();
  const independent = { ...text, id: 'hors-selection' };
  const externalConnector = { ...connector, id: 'externe', toId: independent.id };
  await memberOperation(editor, { kind: 'create', object: independent });
  await memberOperation(editor, { kind: 'create', object: externalConnector });

  const before = await f.archive();
  const redo = remove(copiedScene);
  send(owner, redo);
  const signal = await owner.client.next(message => message.type === 'batch-error' && message.id === redo.id
    || message.type === 'op' && message.op.id === redo.operations[0].id);
  assert.equal(signal.code, 'rich_copy_referenced');
  assert.deepEqual(await f.archive(), before);

  await memberOperation(editor, { kind: 'delete', objectId: externalConnector.id });
  const comments = f.path + '/comments';
  const added = await f.call(f.reader, comments, 'POST', { text: 'Commentaire concurrent', objectId: note.id });
  assert.equal(added.status, 201);
  const { comment } = added.data;
  const commented = await f.archive();
  const withComment = remove(copiedScene);
  send(owner, withComment);
  assert.equal((await rejection(owner, withComment)).code, 'rich_copy_referenced');
  assert.deepEqual(await f.archive(), commented);
  assert.equal((await f.call(f.reader, comments + '/' + comment.id + '?expectedVersion=' + comment.version, 'DELETE')).status, 200);

  const undo = remove(copiedScene);
  send(owner, undo);
  await published(owner, undo);
  const remaining = await f.archive();
  assert.deepEqual(remaining.objects, [independent]);
  assert.deepEqual(remaining.textFormats, []);
});

test('sticky clear honors the replication policy of the current member', async t => {
  const f = await fixture(t, true);
  const capabilities = [...full, 'stickyClearBatches'];
  const [owner, editor] = await Promise.all([f.connect(f.owner, capabilities, true), f.connect(f.reader, capabilities, true)]);
  const start = create([note]);
  send(owner, start);
  await published(owner, start);
  const before = await f.archive();
  const clear = () => ({
    type: 'op-batch-sticky-clear', id: randomUUID(),
    operations: [{ id: randomUUID(), kind: 'update', objectId: note.id, patch: { text: '', tags: [], linkUrl: null } }],
    stickyClear: { direction: 'clear', observedRevision: before.revision,
      items: [{ objectId: note.id, text: note.text, tags: [], linkUrl: null, textFormat: format }] },
  });
  const denied = clear();
  send(editor, denied);
  assert.equal((await rejection(editor, denied)).code, 'board_replication_restricted');
  assert.deepEqual(await f.archive(), before);
  const permitted = clear();
  send(owner, permitted);
  await published(owner, permitted);
  assert.equal((await f.archive()).objects[0].text, '');
});
