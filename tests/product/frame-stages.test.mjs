import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { frameStageLayout, frameStageRevealInput, frameStageSaveInput } from '../../server/frame-stages.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const pathOf = id => `/api/boards/${id}`;
const makeFrame = (fields = {}) => ({ id: randomUUID(), type: 'frame', text: 'Prochaine étape', x: 20, y: 40, w: 560, h: 420, ...fields });
const note = text => ({ id: randomUUID(), type: 'sticky', x: 32, y: 56, w: 120, h: 100, text });

async function fixture(t, names = []) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, ...members] = await Promise.all(['Iris', ...names].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });
  const make = async objects => (await call(owner, '/api/boards/import', 'POST', { name: 'Atelier de saison', objects })).data.board;
  const share = (board, user, role) => call(owner, `${pathOf(board.id)}/share`, 'POST', { email: user.email, role });
  const snapshot = async (board, user = owner) => (await call(user, pathOf(board.id))).data;
  const search = async (user, query) => (await call(user, '/api/search', 'POST', { query })).data.results;
  const stage = async (board, frame, { user = owner, expectedAccount = user?.id, method = 'GET', body } = {}) => {
    const headers = new Headers();
    if (user) headers.set('Cookie', user.cookie);
    if (expectedAccount != null) headers.set('X-Canevif-Account', expectedAccount);
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    const response = await fetch(`${app.url}${pathOf(board.id)}/frame-stages/${frame.id}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json(), cacheControl: response.headers.get('cache-control') };
  };
  const open = async (board, user = owner) => {
    const socket = connectBoard(app.url, board.id, user.cookie);
    await socket.open;
    await socket.next(event => event.type === 'snapshot');
    return socket;
  };
  return { database, owner, members, call, make, share, snapshot, search, stage, open,
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

function write(scope, frame, current, notes) {
  return { draftScope: scope, frameRevision: frame, expectedVersion: current?.version ?? null, notes };
}

function reveal(scope, frameRevision, stage, operationId = randomUUID()) {
  return { draftScope: scope, frameRevision, expectedVersion: stage.version, operationId };
}

function send(socket, body) {
  const op = { id: randomUUID(), ...body };
  socket.send({ type: 'op', op });
  return socket.next(event => event.opId === op.id || (event.type === 'op' && event.op.id === op.id));
}

test('private frame stages validate strict bodies and fit bounded notes in canonical frame coordinates', () => {
  const body = write('current-scope', -2, null, ['  Essai\r\nLigne suivante  ', '🗒'.repeat(1000)]);
  assert.deepEqual(frameStageSaveInput(body).notes, ['Essai\nLigne suivante', '🗒'.repeat(1000)]);
  for (const notes of [[''], ['\u0000'], ['\ud800'], ['🗒'.repeat(1001)], Array(17).fill('Texte'), [123]]) {
    assert.throws(() => frameStageSaveInput({ ...body, notes }), { status: 400 });
  }
  assert.throws(() => frameStageSaveInput({ ...body, frameRevision: Number.MAX_SAFE_INTEGER + 1 }), { status: 400 });
  assert.throws(() => frameStageSaveInput({ ...body, visible: true }), { status: 400 });
  assert.throws(() => frameStageRevealInput({ ...body, notes: undefined, operationId: randomUUID() }), { status: 400 });
  assert.equal(frameStageRevealInput(reveal('current-scope', -2, { version: randomUUID() })).frameRevision, -2);
  const framed = makeFrame({ x: 1e8 - 260, y: -1e8, w: 540 });
  const laid = frameStageLayout(framed, 16);
  assert.deepEqual(laid, frameStageLayout(framed, 16));
  assert.equal(laid.length, 16);
  for (const box of laid) {
    assert.ok(box.x > framed.x && box.y > framed.y && box.x + box.w < 1e8 && box.y + box.h < framed.y + framed.h);
    assert.ok(box.w >= 36 && box.h >= 36);
  }
  assert.throws(() => frameStageLayout(makeFrame({ h: 25 }), 1), { status: 409, code: 'frame_stage_no_room' });
});

test('a saved preparation stays owner-only and outside projections, copies, search and version content', async t => {
  const f = await fixture(t, ['Étienne', 'Hawa', 'Zélie']);
  const [editor, reader, outsider] = f.members;
  const frame = makeFrame();
  const board = await f.make([frame, note('Une consigne déjà publique')]);
  const { id } = board;
  await f.share(board, editor, 'editor');
  await f.share(board, reader, 'viewer');
  const before = await f.snapshot(board);
  const current = await f.stage(board, frame);
  assert.deepEqual(current.data, { frameRevision: -2, stage: null });
  assert.equal(current.cacheControl, 'no-store');
  assert.equal((await f.stage(board, frame, { user: null })).status, 401);
  for (const user of [editor, reader]) assert.equal((await f.stage(board, frame, { user })).status, 403);
  assert.equal((await f.stage(board, frame, { user: outsider })).status, 404);

  const pastReader = await f.open(board, reader);
  const observed = [];
  pastReader.socket.on('message', raw => observed.push(raw.toString()));
  const secret = 'Aubépine inédite\nAide-mémoire confidentiel';
  const body = write(before.draftScope, -2, null, [secret]);
  for (const expectedAccount of [null, editor.id]) {
    assert.equal((await f.stage(board, frame, { expectedAccount })).data.code, 'frame_stage_account_changed');
    assert.equal((await f.stage(board, frame, { expectedAccount, method: 'PUT', body })).data.code, 'frame_stage_account_changed');
  }
  const editorScope = (await f.snapshot(board, editor)).draftScope;
  assert.equal((await f.stage(board, frame, { user: editor, method: 'PUT', body: { ...body, draftScope: editorScope } })).status, 403);
  assert.equal((await f.stage(board, frame, { method: 'PUT', body: { ...body, draftScope: 'périmètre-invalide' } })).status, 400);
  const saved = (await f.stage(board, frame, { method: 'PUT', body })).data;
  assert.deepEqual(saved.stage.notes, [secret]);
  assert.equal((await f.stage(board, frame, { method: 'PUT', body })).data.code, 'frame_stage_changed');
  assert.deepEqual((await f.stage(board, frame, { method: 'PUT', body: { ...body, expectedVersion: saved.stage.version } })).data, saved);
  assert.deepEqual(await f.snapshot(board), before);

  const freshReader = await f.open(board, reader);
  const durable = await freshReader.next(event => event.type === 'snapshot');
  assert.equal(JSON.stringify(durable).includes('Aubépine'), false);
  assert.deepEqual(await f.search(f.owner, 'aubepine'), []);
  assert.deepEqual(await f.search(reader, 'aubepine'), []);
  const path = pathOf(id);
  assert.deepEqual((await f.call(reader, `${path}/history`)).data.history, []);
  const { version } = (await f.call(f.owner, `${path}/versions`, 'POST', { name: 'Encore privée' })).data;
  const preview = (await f.call(f.owner, `${path}/versions/${version.id}`)).data;
  assert.deepEqual(preview.objects, before.objects);
  for (const copyPath of [`${path}/duplicate`, `${path}/versions/${version.id}`]) {
    const copy = (await f.call(f.owner, copyPath, 'POST')).data.board;
    assert.deepEqual((await f.snapshot(copy)).objects, before.objects);
    assert.equal((await f.stage(copy, frame)).data.stage, null);
  }
  freshReader.send({ type: 'presence', x: 52, y: 90, active: true });
  await pastReader.next(event => event.type === 'presence' && event.peers.some(peer => peer.x === 52));
  assert.equal(observed.some(payload => payload.includes('Aubépine')), false);
  assert.equal(JSON.stringify(before).includes('Aubépine'), false);
});

test('prepared frames reject movement, deletion and transfer and stay private across archive recovery', async t => {
  const f = await fixture(t, ['Bruno']);
  const [editor] = f.members;
  const frame = makeFrame();
  const board = await f.make([frame]);
  await f.share(board, editor, 'editor');
  const { draftScope } = await f.snapshot(board);
  const saved = (await f.stage(board, frame, { method: 'PUT', body: write(draftScope, -1, null, ['Carex sous scellés']) })).data;
  const collaborator = await f.open(board, editor);
  const ownerSocket = await f.open(board);
  for (const patch of [{ x: 200 }, { w: 140 }, { groupId: 'ensemble' }]) {
    assert.equal((await send(collaborator, { kind: 'update', objectId: frame.id, patch })).code, 'frame_stage_protected');
  }
  // Le lot qui groupe des centaines d’objets garde le même refus, renvoi compris.
  const grouping = { id: randomUUID(), kind: 'update', objectId: frame.id, patch: { groupId: 'ensemble' }, expectedGroupId: null };
  const { draftScope: editorScope } = await f.snapshot(board, editor);
  for (let round = 0; round < 2; round++) {
    const answered = collaborator.next(event => event.type === 'batch-error' && event.id === grouping.id);
    collaborator.send({ type: 'op-batch-group', id: grouping.id, draftScope: editorScope, operations: [grouping] });
    assert.equal((await answered).code, 'frame_stage_protected');
  }
  assert.equal((await send(ownerSocket, { kind: 'delete', objectId: frame.id })).code, 'frame_stage_protected');
  const path = pathOf(board.id);
  const transfer = () => f.call(f.owner, `${path}/ownership`, 'POST', { userId: editor.id });
  assert.equal((await transfer()).data.code, 'frame_stage_transfer_blocked');
  assert.deepEqual((await f.snapshot(board)).objects, [frame]);
  assert.equal((await f.call(f.owner, path, 'DELETE')).status, 200);
  assert.equal((await f.stage(board, frame)).status, 404);
  await f.restart();
  assert.equal((await f.call(f.owner, `${path}/restore`, 'POST')).status, 200);
  assert.deepEqual((await f.stage(board, frame)).data, saved);
  assert.equal((await f.stage(board, frame, { method: 'PUT', body: write(draftScope, -1, saved.stage, []) })).data.code, 'write_scope_changed');
  await f.share(board, editor, 'editor');
  assert.equal((await f.stage(board, frame, { user: editor })).status, 403);
  const currentScope = (await f.snapshot(board)).draftScope;
  const cleared = (await f.stage(board, frame, { method: 'PUT', body: write(currentScope, -1, saved.stage, []) })).data;
  assert.deepEqual(cleared.stage.notes, []);
  assert.notEqual(cleared.stage.version, saved.stage.version);
  assert.equal((await transfer()).status, 200);
  assert.equal((await f.stage(board, frame)).status, 403);
  assert.deepEqual((await f.stage(board, frame, { user: editor })).data, cleared);
});

test('one atomic reveal publishes sticky notes exactly once after SQLite commit and survives retries and restart', async t => {
  const f = await fixture(t, ['Fatima']);
  const [reader] = f.members;
  const frame = makeFrame();
  const board = await f.make([frame]);
  await f.share(board, reader, 'viewer');
  const before = await f.snapshot(board);
  const texts = ['Phalène prête à publier', 'Orchidée prête à publier'];
  const saved = (await f.stage(board, frame, { method: 'PUT', body: write(before.draftScope, -1, null, texts) })).data.stage;
  const body = reveal(before.draftScope, -1, saved);
  const watcher = await f.open(board, reader);
  const batches = [];
  watcher.socket.on('message', raw => {
    const event = JSON.parse(raw);
    if (event.type === 'ops') batches.push(event.operations);
  });
  const sql = new DatabaseSync(f.database.path);
  try {
    sql.exec(`CREATE TRIGGER test_fail_frame_publication BEFORE INSERT ON board_operations
      WHEN NEW.revision = 2 BEGIN SELECT RAISE(ABORT, 'Frame publication failpoint'); END;`);
    assert.equal((await f.stage(board, frame, { method: 'POST', body })).status, 500);
    assert.deepEqual(await f.snapshot(board), before);
    assert.deepEqual((await f.stage(board, frame)).data.stage, saved);
    assert.deepEqual(await f.search(reader, 'phalene'), []);
    assert.deepEqual(batches, []);
  } finally {
    sql.exec('DROP TRIGGER IF EXISTS test_fail_frame_publication');
    sql.close();
  }

  const outcomes = await Promise.all(Array.from({ length: 2 }, () => f.stage(board, frame, { method: 'POST', body })));
  const payload = { receipt: { operationId: body.operationId, firstRevision: 1, lastRevision: 2, publishedCount: 2 } };
  for (const reply of outcomes) assert.deepEqual({ status: reply.status, data: reply.data }, { status: 200, data: payload });
  const last = await watcher.next(event => event.type === 'op' && event.revision === 2);
  assert.equal(last.op.object.text, texts[1]);
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0].map(commit => commit.op.object.text), texts);
  assert.ok(batches[0].every(commit => commit.userId === f.owner.id && commit.op.kind === 'create'));
  assert.equal((await f.snapshot(board, reader)).revision, 2);
  const knownObjects = (await f.snapshot(board, reader)).objects;
  assert.deepEqual(knownObjects.filter(object => object.type === 'sticky').map(object => object.text), texts);
  for (const object of knownObjects.filter(object => object.type === 'sticky')) {
    assert.ok(object.x > frame.x && object.y > frame.y && object.x + object.w < frame.x + frame.w && object.y + object.h < frame.y + frame.h);
  }
  assert.equal((await f.search(reader, 'phalene'))[0].sourceId, knownObjects[1].id);
  await f.restart();
  assert.deepEqual((await f.stage(board, frame, { method: 'POST', body })).data, payload);
  assert.equal((await f.stage(board, frame, { method: 'POST', body: { ...body, expectedVersion: randomUUID() } })).data.code, 'frame_stage_operation_conflict');
  assert.equal((await f.stage(board, frame, { method: 'POST', body: { ...body, operationId: randomUUID() } })).data.code, 'frame_stage_changed');
  const empty = (await f.stage(board, frame)).data.stage;
  assert.deepEqual(empty.notes, []);
  assert.notEqual(empty.version, saved.version);
  assert.equal((await f.stage(board, frame, { method: 'POST', body: reveal(before.draftScope, -1, empty) })).data.code, 'frame_stage_empty');
  assert.equal((await f.snapshot(board)).revision, 2);

  const socket = await f.open(board);
  assert.equal((await send(socket, { kind: 'delete', objectId: frame.id })).type, 'op');
  assert.equal((await send(socket, { kind: 'create', object: frame })).type, 'op');
  assert.deepEqual((await f.stage(board, frame)).data, { frameRevision: 4, stage: null });
  assert.equal((await f.stage(board, frame, { method: 'POST', body })).data.code, 'frame_stage_frame_changed');
});

test('active stage slots are bounded, and clearing a stage releases capacity without weakening its revision guard', async t => {
  const f = await fixture(t);
  const frames = Array.from({ length: 9 }, () => makeFrame());
  const board = await f.make(frames);
  const { draftScope } = await f.snapshot(board);
  const attempts = frames.map((_, index) => write(draftScope, index - frames.length, null, ['Une note prête']));
  const states = [];
  for (const [index, frame] of frames.slice(0, -1).entries()) {
    const result = await f.stage(board, frame, { method: 'PUT', body: attempts[index] });
    assert.equal(result.status, 200);
    states.push(result.data.stage);
  }
  const last = frames.at(-1);
  assert.equal((await f.stage(board, last, { method: 'PUT', body: attempts.at(-1) })).data.code, 'frame_stage_limit');
  const empty = await f.stage(board, frames[0], { method: 'PUT', body: write(draftScope, -9, states[0], []) });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.data.stage.notes, []);
  assert.equal((await f.stage(board, frames[0], { method: 'PUT', body: attempts[0] })).data.code, 'frame_stage_changed');
  assert.equal((await f.stage(board, last, { method: 'PUT', body: attempts.at(-1) })).status, 200);
  assert.equal((await f.snapshot(board)).revision, 0);
});
