import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { noteClusterInput } from '../../server/note-clusters.mjs';
import { account, connectBoard, designate, request, startServer, temporaryDatabase } from './support.mjs';

const capabilities = ['parentAreas', 'presentationOutline', 'presentationOutlineParagraphs', 'presentationOutlineFrames', 'parentAreaOutline'];
const outlineHeaders = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1',
  'X-Canevif-Outline-Instructions': '1', 'X-Canevif-Outline-Titles': '1' };
const objects = ['sticky', 'text', 'frame', 'hidden', 'outside'].map((id, index) => ({
  id, type: index < 3 ? id : 'sticky', text: id, x: index * 190, y: 120, w: 140, h: 90,
}));
const intent = draftScope => ({ draftScope, requestId: randomUUID(), noteIds: ['sticky', 'text', 'frame'],
  title: 'Une étape', parentArea: true, addToOutline: true });

async function status(promise, expected, code) {
  const { status, data } = await promise;
  assert.equal(status, expected, data?.code);
  if (code) assert.equal(data.code, code);
  return data;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); await app.close(); }
    finally { await database.close(); }
  });
  const [owner, editor, reader] = await Promise.all(['Lou', 'Jo', 'Ari'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path,
    { method, body, cookie: user.cookie, headers: { 'X-Canevif-Account': user.id, ...headers } });
  const { board } = await status(call(owner, '/api/boards/import', 'POST', { name: 'Présentation', objects }), 201);
  const path = `/api/boards/${board.id}`;
  for (const [user, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    await status(call(owner, path + '/share', 'POST', { email: user.email, role }), 200);
  }
  const animate = facilitator => designate(app.url, board.id, owner, editor, facilitator);
  await animate(true);
  async function open(user, features = capabilities, pin = true) {
    const query = features.map(name => [name, '1']);
    if (pin) query.push(['account', user.id]);
    const socket = connectBoard(app.url, board.id, user.cookie, query);
    sockets.push(socket);
    await socket.open;
    const snapshot = await socket.next(packet => packet.type === 'snapshot');
    const packets = [];
    socket.socket.on('message', raw => {
      const packet = JSON.parse(raw.toString());
      if (['ops', 'op', 'presentation-outline-changed'].includes(packet.type)) packets.push(packet);
    });
    return { snapshot, socket, async flush() {
      const pong = once(socket.socket, 'pong', { signal: AbortSignal.timeout(4000) });
      socket.socket.ping();
      await pong;
      return packets.splice(0);
    } };
  }
  const client = await open(editor);
  const { draftScope } = client.snapshot;
  const scene = () => status(call(editor, path), 200);
  const outlinePath = path + '/presentation-outline';
  const read = async (headers = outlineHeaders) => (await status(call(reader, outlinePath, 'GET', undefined, headers), 200)).outline;
  async function edit(action, objectId, fields = {}) {
    const body = { action, objectId, observedRevision: (await scene()).revision, draftScope, expectedVersion: (await read()).version, ...fields };
    return (await status(call(editor, outlinePath, 'PATCH', body, outlineHeaders), 200)).outline;
  }
  const add = id => edit('add', id, { kind: objects.find(o => o.id === id).type });
  async function annotate({ id, generation }) {
    const common = { objectId: id, generation, draftScope, observedRevision: (await scene()).revision };
    const body = { ...common, expectedVersion: null, text: 'Consigne ' + id, expectedOutlineVersion: (await read()).version };
    await status(call(editor, outlinePath + '/instructions', 'PATCH', body, outlineHeaders), 200);
    await edit('rename', id, { generation, text: 'Titre ' + id, expectedTitleVersion: null });
  }
  async function write(change) {
    const op = { id: randomUUID(), ...change };
    client.socket.send({ type: 'op', op, draftScope });
    const commit = await client.socket.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(commit.type, 'op', commit.code);
  }
  const update = (objectId, patch) => write({ kind: 'update', objectId, patch });
  const cluster = (body, action = '', user = editor) => call(user, path + '/note-clusters' + action, 'POST', body);
  const preview = async body => (await status(cluster(body, '/preview'), 200)).preview;
  return { database, board, call, path, owner, reader, editor, animate, open, scene, client, read, edit, add, annotate, update, write,
    cluster, preview, input: intent(draftScope) };
}

test('the outline option is strictly confined to creating manual parent areas', () => {
  const input = intent('draft');
  const { parentArea, ...plain } = input;
  const invalid = { code: 'invalid_request' };
  assert.deepEqual(noteClusterInput(input, 'preview'), input);
  assert.throws(() => noteClusterInput(plain, 'preview'), invalid);
  for (const addToOutline of [false, null, 1, 'true']) {
    assert.throws(() => noteClusterInput({ ...input, addToOutline }, 'preview'), invalid);
  }
  const { title, ...color } = plain;
  assert.throws(() => noteClusterInput({ ...color, titles: null }, 'preview', 'color'), invalid);
  assert.throws(() => noteClusterInput({ draftScope: 'draft', requestId: 'undo', previousRequestId: 'apply',
    direction: 'undo', addToOutline: true }, 'history'), invalid);
});

test('direct pinning requires every negotiated capability, once, and an account pin', async t => {
  const f = await fixture(t);
  assert.equal(f.client.snapshot.parentAreaOutline, true);
  for (const omitted of capabilities) {
    const { snapshot } = await f.open(f.editor, capabilities.filter(name => name !== omitted));
    assert.equal(snapshot.parentAreaOutline, undefined);
  }
  assert.equal((await f.open(f.editor, capabilities, false)).snapshot.parentAreaOutline, undefined);
  assert.equal((await f.open(f.editor, [...capabilities, 'parentAreaOutline'])).snapshot.parentAreaOutline, undefined);
});

test('one commit preserves mixed pins and hidden metadata, replays once and requires unpinning before undo', async t => {
  const f = await fixture(t);
  const { input, cluster, read } = f;
  for (const id of ['text', 'outside', 'hidden', 'frame', 'sticky']) await f.add(id);
  for (const step of (await read()).steps.filter(s => s.id !== 'outside')) await f.annotate(step);
  const original = await read();
  await f.update('hidden', { opacity: 0 });
  const before = await f.scene();
  const watcher = await f.open(f.reader);
  const preview = await f.preview(input);
  assert.deepEqual(Object.keys(preview).sort(), ['addToOutline', 'frame', 'members', 'nestedStepCount', 'noteCount', 'token']);
  assert.equal(preview.addToOutline, true);
  assert.equal(preview.nestedStepCount, 1, 'only an area moves under the new one, notes keep their place');
  assert.doesNotMatch(JSON.stringify(preview), /Consigne|Titre|hidden|outside/u);
  assert.deepEqual(await f.scene(), before);
  const confirmation = { ...input, previewToken: preview.token };
  const responses = await Promise.all([cluster(confirmation), cluster(confirmation)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 201]);
  const { receipt } = responses[0].data;
  assert.deepEqual(responses[1].data, { receipt });
  assert.deepEqual(receipt, { requestId: input.requestId, frameId: input.requestId,
    firstRevision: before.revision + 1, lastRevision: before.revision + 4 });
  const packets = await watcher.flush();
  assert.deepEqual(packets.map(p => p.type), ['ops', 'presentation-outline-changed']);
  assert.equal(packets[0].operations.length, 4);
  assert.deepEqual(packets[1], { type: 'presentation-outline-changed' });
  assert.deepEqual((await read()).steps, [original.steps[0], original.steps[1], original.steps[4], { id: input.requestId, generation: receipt.firstRevision, kind: 'frame' }]);
  const tree = await read({ ...outlineHeaders, 'X-Canevif-Outline-Nesting': '1' });
  assert.deepEqual(tree.steps, [original.steps[0], original.steps[1], original.steps[4], { id: input.requestId, generation: receipt.firstRevision, kind: 'frame' },
    { ...original.steps[3], parentId: input.requestId }]);
  assert.deepEqual((await read({})).steps.map(step => step.id), ['outside', 'sticky']);
  const { addToOutline, ...plain } = confirmation;
  await status(cluster(plain), 409, 'note_cluster_request_changed');
  const undo = { draftScope: input.draftScope, requestId: randomUUID(), previousRequestId: input.requestId, direction: 'undo' };
  await status(cluster(undo, '/history'), 409, 'note_cluster_referenced');
  await f.edit('remove', input.requestId);
  await watcher.flush();
  await status(cluster(undo, '/history'), 200);
  assert.deepEqual((await watcher.flush()).map(p => p.type), ['ops', 'presentation-outline-changed']);
  await status(cluster(undo, '/history'), 200);
  assert.deepEqual(await watcher.flush(), []);
  await f.update('hidden', { opacity: 1 });
  assert.deepEqual(await read(), original);
  const redo = { ...undo, requestId: randomUUID(), previousRequestId: undo.requestId, direction: 'redo' };
  await watcher.flush();
  await status(cluster(redo, '/history'), 200);
  assert.deepEqual((await watcher.flush()).map(p => p.type), ['ops', 'presentation-outline-changed']);
  assert.deepEqual((await read()).steps, original.steps.filter(step => step.id !== 'frame'));
  assert.ok((await f.scene()).objects.some(o => o.id === redo.requestId && o.type === 'frame'));
});

test('tokens bind the choice, all step kinds and their visibility, and recheck workshop and access', async t => {
  const f = await fixture(t);
  const { input, cluster, preview } = f;
  const { addToOutline, ...plain } = input;
  await status(cluster(input, '/preview', f.reader), 403, 'forbidden');
  const first = await preview(input);
  assert.equal(first.nestedStepCount, 0);
  const confirmation = { ...input, previewToken: first.token };
  await status(cluster(confirmation, '', f.reader), 403, 'forbidden');
  await status(cluster({ ...plain, previewToken: first.token }), 409, 'note_cluster_changed');
  const legacy = await preview(plain);
  assert.equal('addToOutline' in legacy, false);
  assert.equal('nestedStepCount' in legacy, false);
  await status(cluster({ ...input, previewToken: legacy.token }), 409, 'note_cluster_changed');
  const before = await f.scene();
  await f.add('text');
  await status(cluster(confirmation), 409, 'note_cluster_changed');
  const publicVersion = (await f.read()).version;
  const beforeHidden = { ...input, previewToken: (await preview(input)).token };
  await f.add('hidden');
  const pending = { ...input, previewToken: (await preview(input)).token };
  await f.update('hidden', { opacity: 0 });
  assert.equal((await f.read()).version, publicVersion);
  await status(cluster(beforeHidden), 409, 'note_cluster_changed');
  await status(cluster(pending), 409, 'note_cluster_changed');
  const latest = { ...input, previewToken: (await preview(input)).token };
  await status(f.call(f.owner, f.path + '/private-workshop', 'POST',
    { action: 'start', anonymous: true, allowOthersToClose: false }), 200);
  await status(cluster(input, '/preview'), 409, 'frame_drop_private_workshop');
  await status(cluster(latest), 409, 'frame_drop_private_workshop');
  assert.equal((await f.scene()).revision, before.revision + 1);
});

test('grouping into the plan follows the facilitator role, grouping alone stays open to editors', async t => {
  const f = await fixture(t);
  const { addToOutline, ...plain } = f.input;
  const ready = { ...f.input, previewToken: (await f.preview(f.input)).token };
  const { revision, objects: before } = await f.scene();
  await f.animate(false);
  await status(f.cluster(f.input, '/preview'), 403, 'presentation_outline_facilitator_required');
  await status(f.cluster(ready), 403, 'presentation_outline_facilitator_required');
  const after = await f.scene();
  assert.deepEqual([after.revision, after.objects], [revision, before]);
  assert.deepEqual((await f.read()).steps, []);
  await status(f.cluster({ ...plain, previewToken: (await f.preview(plain)).token }), 201);
});

test('an outline failure rolls back the frame, its roots, permits, receipt and notifications', async t => {
  const f = await fixture(t);
  const { input, cluster } = f;
  const outline = await f.add('sticky');
  const before = await f.scene();
  const watcher = await f.open(f.reader);
  const confirmation = { ...input, previewToken: (await f.preview(input)).token };
  const sql = new DatabaseSync(f.database.path);
  try {
    sql.exec(`CREATE TRIGGER fail_pin BEFORE UPDATE ON board_presentation_outlines
      BEGIN SELECT RAISE(ABORT, 'Outline failpoint'); END;`);
    await status(cluster(confirmation), 500, 'internal_error');
    assert.deepEqual(await f.scene(), before);
    assert.deepEqual(await f.read(), outline);
    for (const table of ['board_operations', 'board_note_cluster_receipts', 'board_presentation_outline_paragraph_writes',
      'board_presentation_outline_frame_writes']) {
      assert.equal(sql.prepare(`SELECT count(*) AS total FROM ${table}`).get().total, 0, table);
    }
    assert.deepEqual(await watcher.flush(), []);
    sql.exec('DROP TRIGGER fail_pin');
  } finally { sql.close(); }
  await status(cluster(confirmation), 201);
  assert.equal((await f.read()).steps.at(-1).id, input.requestId);
});

async function convert(f, id, target, previousId) {
  const { objects, draftScope, revision } = await f.scene();
  const currentObject = objects.find(o => o.id === id);
  const input = { currentObject, currentFormat: null, requestId: randomUUID(), draftScope, observedRevision: revision, target, previousId };
  const { receipt } = await status(f.call(f.editor, f.path + '/object-conversion/' + id, 'POST', input), 201);
  return receipt.requestId;
}

for (const action of ['area', 'move']) {
  test(`a converted pin keeps its original place and metadata across an unrelated ${action}`, async t => {
    const f = await fixture(t);
    const pin = (await f.add('outside')).steps[0];
    await f.annotate(pin);
    await f.add('hidden');
    const { steps: [original, hidden, sticky] } = await f.add('sticky');
    const converted = await convert(f, pin.id, 'text');
    assert.deepEqual((await f.read()).steps, [hidden, sticky]);
    const instructionPath = f.path + '/presentation-outline/instructions?objectId=' + pin.id + '&generation=' + pin.generation;
    const instruction = () => f.call(f.reader, instructionPath, 'GET', undefined, outlineHeaders);
    await status(instruction(), 409, 'presentation_outline_object_changed');
    if (action === 'area') {
      const input = { ...f.input, noteIds: ['text', 'frame'] };
      const preview = await f.preview(input);
      assert.equal(preview.nestedStepCount, 0);
      assert.doesNotMatch(JSON.stringify(preview), /Consigne|Titre|outside/u);
      await status(f.cluster({ ...input, previewToken: preview.token }), 201);
      await f.edit('remove', input.requestId);
    } else {
      await f.edit('move', hidden.id, { anchorId: sticky.id, side: 'after' });
    }
    await status(instruction(), 409, 'presentation_outline_object_changed');
    await convert(f, pin.id, 'sticky', converted);
    assert.deepEqual((await f.read()).steps, action === 'area' ? [original, hidden, sticky] : [original, sticky, hidden]);
    assert.equal((await status(instruction(), 200)).instruction.text, 'Consigne outside');
  });
}

test('explicitly pinning a new type replaces the dormant pin without inheriting its metadata', async t => {
  const f = await fixture(t);
  const pin = (await f.add('outside')).steps[0];
  await f.annotate(pin);
  const other = (await f.add('sticky')).steps[1];
  const converted = await convert(f, pin.id, 'text');
  const repinned = await f.edit('add', pin.id, { kind: 'text' });
  assert.deepEqual(repinned.steps, [other, { ...pin, kind: 'text' }]);
  await f.annotate(repinned.steps[1]);
  await convert(f, pin.id, 'sticky', converted);
  assert.deepEqual((await f.read()).steps, [other]);
  assert.deepEqual((await f.add(pin.id)).steps, [other, pin]);
});

// Avant la 1.0.6, la suppression perdait l’étape : remis tel quel, l’objet la retrouve, avec le type qu’elle attendait.
test('a restored object keeps the pin it had before its conversion and its removal', async t => {
  const f = await fixture(t);
  const pin = (await f.add('outside')).steps[0];
  await f.annotate(pin);
  await convert(f, pin.id, 'text');
  const op = { id: randomUUID(), kind: 'delete', objectId: pin.id };
  const { draftScope } = f.input;
  f.client.socket.send({ type: 'op', op, draftScope });
  const deleted = await f.client.socket.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(deleted.type, 'op', deleted.code);
  await status(f.call(f.owner, f.path + '/history/' + deleted.revision, 'POST',
    { draftScope: (await status(f.call(f.owner, f.path), 200)).draftScope, operationId: randomUUID() }), 200);
  await convert(f, pin.id, 'sticky');
  const { steps } = await f.read();
  assert.ok(steps[0].generation > pin.generation);
  assert.deepEqual(steps.map(step => step.id), [pin.id]);
  assert.equal(steps[0].instructionPreview, 'Consigne outside');
});

test('the full order counts hidden and converted steps toward the limit and permits one-for-one replacement', async t => {
  const f = await fixture(t);
  const { input, cluster, board } = f;
  const pending = { ...input, previewToken: (await f.preview(input)).token };
  const sql = new DatabaseSync(f.database.path);
  try {
    sql.exec('BEGIN IMMEDIATE');
    const insert = sql.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, ?)');
    const steps = Array.from({ length: 9_999 }, (_, i) => {
      const id = 'hidden-' + i;
      const generation = -100 - i;
      insert.run(board.id, id, JSON.stringify({ ...objects[0], id, opacity: 0 }), generation);
      return { id, generation };
    });
    const { generation } = sql.prepare('SELECT created_revision AS generation FROM board_objects WHERE board_id = ? AND id = ?')
      .get(board.id, 'outside');
    steps.push({ id: 'outside', generation, kind: 'text' });
    sql.prepare('INSERT INTO board_presentation_outlines (board_id, steps) VALUES (?, ?)').run(board.id, JSON.stringify(steps));
    sql.exec('COMMIT');
    await status(cluster(pending), 409, 'presentation_outline_limit');
    await status(cluster(input, '/preview'), 409, 'presentation_outline_limit');
    assert.equal(sql.prepare('SELECT id FROM board_objects WHERE board_id = ? AND id = ?').get(board.id, input.requestId), undefined);
    assert.deepEqual((await f.add('outside')).steps, [{ id: 'outside', generation }]);
    assert.equal(sql.prepare('SELECT json_array_length(steps) AS total FROM board_presentation_outlines').get().total, 10_000);
    // Supprimée, une étape masquée garde sa place : un plan plein ne lui coûte pas son rideau.
    const freed = sql.prepare('UPDATE board_objects SET deleted = 1 WHERE board_id = ? AND id = ?');
    freed.run(board.id, 'hidden-0');
    sql.prepare(`UPDATE board_presentation_outlines SET steps = json_set(steps, '$[0].hidden', json('true')) WHERE board_id = ?`).run(board.id);
    await status(cluster(input, '/preview'), 409, 'presentation_outline_limit');
    freed.run(board.id, 'hidden-1');
    await status(cluster(input, '/preview'), 200);
  } finally { sql.close(); }
});

test('a classification change between preview and apply reserves the operation to the owner', async t => {
  const { call, editor, owner } = await fixture(t);
  const { organization } = await status(call(owner, '/api/organizations', 'POST', { name: 'Équipe' }), 201);
  const org = `/api/organizations/${organization.id}`;
  const { space } = await status(call(owner, org + '/spaces', 'POST', { name: 'Atelier' }), 201);
  const { token } = await status(call(owner, org + '/invites', 'POST'), 201);
  await status(call(editor, '/api/organization-invites/redeem', 'POST', { token }), 200);
  await status(call(owner, `/api/spaces/${space.id}/members/${editor.id}`, 'PUT', { role: 'editor' }), 200);
  const open = { id: 'open', name: 'Ouvert', description: '', color: 'blue', guidelineUrl: null };
  const restricted = { ...open, id: 'restricted', name: 'Restreint', restrictReplication: true };
  const { state } = await status(call(owner, org + '/classification', 'PUT',
    { expectedVersion: 0, catalog: { labels: [open, restricted], defaultId: open.id } }), 200);
  await status(call(owner, org + '/classification/publish', 'POST', { expectedVersion: state.version }), 200);
  const { boards } = await status(call(owner, '/api/boards/import-batch', 'POST',
    { spaceId: space.id, importId: randomUUID(), boards: [{ name: 'Plan', objects }] }), 201);
  const path = `/api/boards/${boards[0].id}`;
  await status(call(owner, `${path}/facilitators/${editor.id}`, 'PUT', { facilitator: true }), 200);
  const command = (user, body, action = '/preview') => call(user, path + '/note-clusters' + action, 'POST', body);
  const input = intent((await status(call(editor, path), 200)).draftScope);
  const { preview } = await status(command(editor, input), 200);
  const ownerInput = intent((await status(call(owner, path), 200)).draftScope);
  const { classification } = await status(call(owner, path + '/classification'), 200);
  await status(call(owner, path + '/classification', 'PUT', { expectedVersion: classification.version,
    catalogVersion: classification.catalogVersion, draftScope: ownerInput.draftScope, labelId: restricted.id }), 200);
  await status(command(editor, { ...input, previewToken: preview.token }, ''), 403, 'presentation_outline_replication_restricted');
  await status(command(editor, input), 403, 'presentation_outline_replication_restricted');
  const ownerPreview = await status(command(owner, ownerInput), 200);
  await status(command(owner, { ...ownerInput, previewToken: ownerPreview.preview.token }, ''), 201);
});

test('a whole group, a card, a grid and a drawing enter the plan together, and a split group is refused', async t => {
  const f = await fixture(t);
  assert.equal(f.client.snapshot.parentAreaObjects, true);
  assert.equal((await f.open(f.editor, [])).snapshot.parentAreaObjects, undefined);
  const groupId = randomUUID();
  const added = [{ id: 'card', type: 'card', text: 'Budget' }, { id: 'grid', type: 'table', text: 'canevif/table\n[["Idée","Coût"]]' },
    { id: 'drawing', type: 'pen', points: [{ x: 380, y: 320 }, { x: 520, y: 410 }] },
  ].map((object, index) => ({ ...object, x: index * 190, y: 320, w: 140, h: 90, ...(index < 2 && { groupId }) }));
  for (const object of added) await f.write({ kind: 'create', object });
  await status(f.cluster({ ...f.input, noteIds: ['card', 'drawing'] }, '/preview'), 409, 'frame_layout_changed');
  const input = { ...f.input, noteIds: added.map(({ id }) => id) };
  const preview = await f.preview(input);
  assert.deepEqual(preview.members.map(({ id, type }) => [id, type]), [['card', 'card'], ['grid', 'table'], ['drawing', 'pen']]);
  const before = await f.scene();
  const { receipt } = await status(f.cluster({ ...input, previewToken: preview.token }), 201);
  const { objects } = await f.scene();
  for (const { id, groupId } of added) {
    const object = objects.find(candidate => candidate.id === id);
    assert.equal(object.frameParentId, input.requestId);
    assert.equal(object.groupId, groupId);
  }
  assert.deepEqual((await f.read()).steps, [{ id: input.requestId, generation: receipt.firstRevision, kind: 'frame' }]);
  await f.edit('remove', input.requestId);
  const undo = { draftScope: input.draftScope, requestId: randomUUID(), previousRequestId: input.requestId, direction: 'undo' };
  await status(f.cluster(undo, '/history'), 200);
  const free = list => list.map(({ frameParentId = null, ...object }) => ({ ...object, frameParentId }));
  assert.deepEqual(free((await f.scene()).objects), free(before.objects));
});
