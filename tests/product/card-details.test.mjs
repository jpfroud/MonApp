import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { atomicUpdateOperations, boardObjectInput, operationInput } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const pathOf = id => `/api/boards/${id}`;
const card = (details = {}) => ({ id: randomUUID(), type: 'card', x: 15, y: 21, w: 200, h: 140, ...details });
const operation = body => ({ id: randomUUID(), ...body });
const update = (id, patch, expectedCardDetails) => operation({ kind: 'update', objectId: id, patch,
  ...(expectedCardDetails !== undefined ? { expectedCardDetails } : {}),
});

async function fixture(t, names = []) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, ...members] = await Promise.all(['Maud', ...names].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });
  const make = objects => call(owner, '/api/boards/import', 'POST', { name: 'Coordination Projet', objects });
  const snapshot = async (id, user = owner) => (await call(user, pathOf(id))).data;
  const share = (id, user, role) => call(owner, `${pathOf(id)}/share`, 'POST', { email: user.email, role });
  const search = async (user, query) => (await call(user, '/api/search', 'POST', { query })).data.results;
  const open = async (id, user = owner) => {
    const socket = connectBoard(app.url, id, user.cookie);
    await socket.open;
    await socket.next(event => event.type === 'snapshot');
    return socket;
  };
  return { database, owner, members, call, make, snapshot, share, search, open,
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

function send(socket, op, type) {
  socket.send({ type: 'op', op });
  return socket.next(event => (type === undefined || event.type === type)
    && (event.opId === op.id || (event.type === 'op' && event.op.id === op.id)));
}

test('card metadata uses normalized multiline text, exact nonnegative estimates and same-key comparisons', () => {
  const object = card({ cardDescription: '  Réunion\r\nSuivi\rIndicateurs\t  ', cardEstimate: 0 });
  assert.deepEqual(boardObjectInput(object), { ...object, cardDescription: 'Réunion\nSuivi\nIndicateurs' });
  assert.equal(boardObjectInput(card({ cardDescription: '  \n\t' })).cardDescription, null);
  assert.equal(boardObjectInput(card({ cardDescription: '🎯'.repeat(2048) })).cardDescription.length, 4096);
  assert.equal(boardObjectInput(card({ cardEstimate: 10000 })).cardEstimate, 10000);
  for (const cardDescription of ['🎯'.repeat(2049), '\ud800', 'Texte\u0000', 'Texte\u202e', 42]) {
    assert.throws(() => boardObjectInput(card({ cardDescription })), { status: 400 });
  }
  for (const cardEstimate of [-1, 10001, 1.5, '1', true, NaN, undefined]) {
    assert.throws(() => boardObjectInput(card({ cardEstimate })), { status: 400 });
  }
  assert.throws(() => boardObjectInput({ ...object, type: 'sticky' }), { status: 400 });
  for (const bad of [update(object.id, { cardEstimate: 0 }), update(object.id, { cardEstimate: 0 }, {}),
    update(object.id, { cardEstimate: 0 }, { cardDescription: null }), update(object.id, { x: 10 }, { cardEstimate: 0 }),
    update(object.id, { cardEstimate: 0 }, { cardEstimate: null, cardDescription: null }),
    operation({ kind: 'create', object, expectedCardDetails: { cardEstimate: null } }),
  ]) assert.throws(() => operationInput(bad), { status: 400 });
  const change = update(object.id, { cardDescription: '', cardEstimate: null }, { cardEstimate: 0, cardDescription: ' Première\r\nligne ' });
  assert.deepEqual(operationInput(change), {
    ...change, patch: { cardDescription: null, cardEstimate: null }, expectedCardDetails: { cardDescription: 'Première\nligne', cardEstimate: 0 },
  });
  assert.throws(() => atomicUpdateOperations([change]), { status: 400 });
  assert.deepEqual(atomicUpdateOperations([update(object.id, { x: 10 })])[0].patch, { x: 10 });
});

test('separately guarded metadata merges, combined conflicts are durable and applied messages omit comparison values', async t => {
  const f = await fixture(t, ['Alex', 'Jeanne', 'Théo']);
  const [editor, viewer, outsider] = f.members;
  const task = card({ text: 'Élévation' });
  const otherObject = { ...card(), type: 'sticky' };
  const { id } = (await f.make([task, otherObject])).data.board;
  assert.equal((await f.share(id, editor, 'editor')).status, 200);
  assert.equal((await f.share(id, viewer, 'viewer')).status, 200);
  let [host, writer, reader] = await Promise.all([f.open(id), f.open(id, editor), f.open(id, viewer)]);
  const description = update(task.id, { cardDescription: '  Sarbacane\r\nPartagée  ' }, { cardDescription: null });
  const estimate = update(task.id, { cardEstimate: 0 }, { cardEstimate: null });
  assert.equal((await send(reader, estimate)).code, 'forbidden');
  assert.equal((await send(host, update(otherObject.id, { cardEstimate: 4 }, { cardEstimate: null }))).code, 'invalid_request');

  const independent = await Promise.all([send(host, description), send(writer, estimate)]);
  assert.ok(independent.every(result => result.type === 'op' && !Object.hasOwn(result.op, 'expectedCardDetails')));
  assert.equal((await reader.next(event => event.type === 'op' && event.op.id === description.id)).op.patch.cardDescription, 'Sarbacane\nPartagée');
  const included = (await f.snapshot(id)).objects.find(object => object.id === task.id);
  assert.equal(included.cardEstimate, 0);
  assert.equal(included.cardDescription, 'Sarbacane\nPartagée');
  assert.equal((await f.search(viewer, 'elevation sarbacane'))[0].sourceId, task.id);
  assert.deepEqual(await f.search(outsider, 'sarbacane'), []);
  assert.equal((await send(writer, estimate, 'ack')).revision, independent[1].revision);
  assert.equal((await send(writer, { ...estimate, expectedCardDetails: { cardEstimate: 0 } }, 'error')).code, 'operation_id_conflict');

  const stale = update(task.id, { cardDescription: 'Réécriture', cardEstimate: 5 }, { cardDescription: null, cardEstimate: 0 });
  const beforeConflict = await f.snapshot(id);
  assert.equal((await send(host, stale)).code, 'card_details_changed');
  assert.deepEqual(await f.snapshot(id), beforeConflict);
  assert.equal((await send(host, { ...update(task.id, { text: 'Titre et champ', cardEstimate: 5 }, { cardEstimate: 0 }), expectedText: 'Titre ancien' })).code, 'text_changed');
  assert.deepEqual(await f.snapshot(id), beforeConflict);

  const next = update(task.id, { cardDescription: 'Microscope', cardEstimate: 17 }, { cardEstimate: 0, cardDescription: 'Sarbacane\nPartagée' });
  assert.equal((await send(host, next)).type, 'op');
  const sql = new DatabaseSync(f.database.path);
  try {
    const stored = JSON.parse(sql.prepare('SELECT payload FROM board_operations WHERE board_id = ? AND operation_id = ?').get(id, next.id).payload);
    assert.match(stored.expectedCardDetailsHash, /^[a-f0-9]{64}$/u);
    assert.equal(Object.hasOwn(stored, 'expectedCardDetails'), false);
    assert.equal(JSON.stringify(stored).includes('Sarbacane'), false);
  } finally { sql.close(); }
  assert.deepEqual(await f.search(viewer, 'sarbacane'), []);
  assert.equal((await f.search(viewer, 'microscope'))[0].sourceId, task.id);

  assert.equal((await send(host, update(task.id, { locked: true }))).type, 'op');
  assert.equal((await send(writer, update(task.id, { cardEstimate: null }, { cardEstimate: 17 }))).code, 'object_locked');
  assert.equal((await send(host, update(task.id, { locked: false }))).type, 'op');
  assert.equal((await send(writer, update(task.id, { cardEstimate: null }, { cardEstimate: 17 }))).type, 'op');
  assert.equal((await send(host, update(task.id, { cardDescription: '  ' }, { cardDescription: 'Microscope' }))).type, 'op');
  await f.restart();
  host = await f.open(id);
  assert.equal((await send(host, stale)).code, 'card_details_changed');
  assert.deepEqual(await f.search(viewer, 'microscope'), []);
  assert.deepEqual((await f.snapshot(id)).objects.find(object => object.id === task.id), { ...task, cardEstimate: null, cardDescription: null, locked: false });
});

test('card description-only records rebuild a stale derived index and retain portable values across copies', async t => {
  const f = await fixture(t, ['Nils', 'Leïla']);
  const [viewer, outsider] = f.members;
  const imported = card({ cardDescription: 'Cicérone\r\nConsigne', cardEstimate: 0 });
  const live = card({ cardDescription: 'Baromètre emporté', cardEstimate: 31 });
  const received = await f.make([imported]);
  assert.equal(received.status, 201);
  const { id } = received.data.board;
  const path = pathOf(id);
  assert.equal((await f.share(id, viewer, 'viewer')).status, 200);
  const host = await f.open(id);
  assert.equal((await send(host, operation({ kind: 'create', object: live }))).type, 'op');
  for (const [text, source] of [['cicerone', imported], ['barometre', live]]) {
    assert.equal((await f.search(viewer, text))[0].sourceId, source.id);
    assert.deepEqual(await f.search(outsider, text), []);
  }
  const before = await f.snapshot(id);
  const old = new DatabaseSync(f.database.path);
  try {
    old.exec(`BEGIN IMMEDIATE;
      INSERT INTO library_search_fts(library_search_fts) VALUES ('delete-all');
      DELETE FROM library_search_documents;
      UPDATE library_search_state SET version = 2 WHERE id = 1;
      COMMIT;`);
  } finally { old.close(); }
  await f.restart();
  for (const text of ['cicerone', 'barometre']) assert.equal((await f.search(viewer, text)).length, 1);
  const direct = (await f.call(f.owner, `${path}/duplicate`, 'POST')).data.board;
  const { version } = (await f.call(f.owner, `${path}/versions`, 'POST', { name: 'Détails durables' })).data;
  const preview = (await f.call(f.owner, `${path}/versions/${version.id}`)).data;
  assert.deepEqual(preview.objects, before.objects);
  const historical = (await f.call(f.owner, `${path}/versions/${version.id}`, 'POST')).data.board;
  const portable = (await f.make(JSON.parse(JSON.stringify(before.objects)))).data.board;
  for (const board of [direct, historical, portable]) {
    assert.deepEqual((await f.snapshot(board.id)).objects, before.objects);
    assert.equal((await f.call(viewer, pathOf(board.id))).status, 404);
  }
  assert.equal((await f.search(f.owner, 'cicerone')).length, 4);
  assert.deepEqual((await f.search(viewer, 'cicerone')).map(hit => hit.boardId), [id]);
  await f.call(f.owner, `${path}/share?email=${encodeURIComponent(viewer.email)}`, 'DELETE');
  assert.deepEqual(await f.search(viewer, 'cicerone'), []);
});
