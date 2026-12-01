import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { boardObjectInput, operationInput } from '../../server/validation.mjs';
import { cardFields, defaultCardFields, isCard } from '../../src/card-fields.ts';
import { copyObjects, readSelection, writeSelection } from '../../src/clipboard.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const card = (id, fields = {}) => ({ id, type: 'card', x: 10, y: 20, w: 228, h: 125, text: 'Préparer la recette', ...fields });

test('card fields have civil dates, legacy defaults and portable scalar metadata', () => {
  const legacy = card('legacy');
  assert.equal(isCard(legacy), true);
  assert.equal(isCard({ type: 'rect' }), false);
  assert.deepEqual(cardFields(legacy), { cardStatus: 'todo', cardPriority: 'normal', cardStartDate: null, cardDueDate: null });
  assert.deepEqual(boardObjectInput(legacy), legacy);
  for (const fields of [
    { cardStatus: 'unknown' }, { cardPriority: 'urgent' }, { cardDueDate: '2026-02-29' },
    { cardDueDate: '2027-04-31' }, { cardDueDate: '0000-01-01' }, { cardDueDate: '2028-02-29T00:00:00Z' },
    { cardDueDate: 42 }, { cardStartDate: '2026-02-29' }, { cardStartDate: '2028-03-01', cardDueDate: '2028-02-29' },
  ]) {
    assert.throws(() => boardObjectInput(card('bad', fields)), { code: 'invalid_request' });
  }
  assert.throws(() => boardObjectInput(card('bad', { type: 'rect', cardDueDate: null })), { code: 'invalid_request' });
  const scheduled = card('scheduled', { cardStatus: 'doing', cardPriority: 'high', cardStartDate: '2028-02-21', cardDueDate: '2028-02-29' });
  const connector = { id: 'connector', type: 'connector', x: 10, y: 10, w: 100, h: 30, fromId: scheduled.id, toId: 'external-card' };
  const transfers = new Map();
  const data = { setData: (type, value) => transfers.set(type, value), getData: (type) => transfers.get(type) ?? '' };
  writeSelection(data, [scheduled, connector]);
  const decoded = readSelection(data, '');
  assert.deepEqual(decoded, [scheduled, connector]);
  const [copy, link] = copyObjects(decoded);
  assert.notEqual(copy.id, scheduled.id);
  assert.deepEqual(cardFields(copy), cardFields(scheduled));
  assert.equal(link.fromId, copy.id);
  assert.equal(link.toId, undefined);
});

test('card edits share revisions, preserve independent fields, and respect object and board rights', { timeout: 15_000 }, async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, reader] = await Promise.all([
    account(app.url, 'Nour'), account(app.url, 'Camille'), account(app.url, 'Luc'),
  ]);
  const saved = card('saved', { cardStatus: 'done', cardPriority: 'low', cardDueDate: null });
  const legacy = card('legacy');
  const rect = { id: 'rectangle', type: 'rect', x: 0, y: 0, w: 80, h: 80 };
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Cartes', objects: [legacy, saved, rect] });
  assert.equal(imported.status, 201);
  assert.equal((await call(owner, '/api/boards/import', 'POST', {
    name: 'Invalide', objects: [legacy, { ...rect, cardStatus: 'done' }],
  })).status, 400);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  const data = async () => (await call(owner, path)).data;
  assert.deepEqual((await data()).objects, [legacy, saved, rect]);
  assert.equal((await call(owner, '/api/boards')).data.boards.length, 1);
  await call(owner, `${path}/share`, 'POST', { email: editor.email, role: 'editor' });
  await call(owner, `${path}/share`, 'POST', { email: reader.email, role: 'viewer' });
  const first = connectBoard(app.url, boardId, owner.cookie);
  const second = connectBoard(app.url, boardId, editor.cookie);
  const viewer = connectBoard(app.url, boardId, reader.cookie);
  t.after(async () => { await first.close(); await second.close(); await viewer.close(); });
  await Promise.all([first.open, second.open, viewer.open]);
  const [firstOpening, secondOpening] = await Promise.all([first, second].map(client => client.next(({ type }) => type === 'snapshot')));
  const firstScope = firstOpening.draftScope;
  const secondScope = secondOpening.draftScope;
  const change = (patch, objectId = legacy.id) => ({ id: randomUUID(), kind: 'update', objectId, patch });
  const send = (client, op, draftScope) => client.send({ type: 'op', op, draftScope });
  const observe = (client, op) => client.next((message) => message.type === 'op' && message.op.id === op.id);
  const refused = (client, op) => client.next((message) => message.type === 'error' && message.opId === op.id);
  const commit = async (patch) => {
    const operation = change(patch);
    send(first, operation, firstScope);
    return observe(first, operation);
  };

  const state = change({ cardStatus: 'doing' });
  const planning = change({ cardPriority: 'high', cardDueDate: '2028-02-29' });
  send(first, state, firstScope);
  send(second, planning, secondScope);
  const revisions = await Promise.all([observe(viewer, state), observe(viewer, planning)]);
  assert.deepEqual(revisions.map(({ revision }) => revision).sort(), [1, 2]);
  assert.deepEqual((await data()).objects.find(({ id }) => id === legacy.id), { ...legacy, ...state.patch, ...planning.patch });
  send(first, state, firstScope);
  assert.equal((await first.next(({ type, opId }) => type === 'ack' && opId === state.id)).revision, revisions[0].revision);
  assert.equal((await data()).revision, 2);

  const readOnly = change({ cardStatus: 'done' });
  send(viewer, readOnly);
  assert.equal((await refused(viewer, readOnly)).code, 'forbidden');
  const wrongType = change({ cardStatus: 'todo' }, rect.id);
  send(first, wrongType, firstScope);
  assert.equal((await refused(first, wrongType)).code, 'invalid_request');
  const invalidDate = change({ cardDueDate: '2028-02-30' });
  send(first, invalidDate, firstScope);
  assert.equal((await refused(first, invalidDate)).code, 'invalid_request');
  assert.equal((await data()).revision, 2);

  await commit({ x: 82 });
  assert.deepEqual(cardFields((await data()).objects.find(({ id }) => id === legacy.id)), {
    cardStatus: 'doing', cardPriority: 'high', cardStartDate: null, cardDueDate: '2028-02-29',
  });
  await commit({ locked: true });
  const blocked = change({ cardStatus: 'done' });
  send(first, blocked, firstScope);
  assert.equal((await refused(first, blocked)).code, 'object_locked');
  assert.equal((await data()).revision, 4);
  await commit({ locked: false });
  send(first, blocked, firstScope);
  assert.equal((await refused(first, blocked)).code, 'object_locked');
  assert.equal((await data()).revision, 5);

  await commit(defaultCardFields);
  const before = await data();
  assert.deepEqual(cardFields(before.objects.find(({ id }) => id === legacy.id)), defaultCardFields);
  const named = await call(owner, `${path}/versions`, 'POST', { name: 'Capture avec cartes' });
  const copy = await call(owner, `${path}/versions/${named.data.version.id}`, 'POST', { name: 'Copie privée' });
  assert.equal(copy.status, 201);
  assert.equal((await call(reader, `/api/boards/${copy.data.board.id}`)).status, 404);
  assert.deepEqual((await call(owner, `/api/boards/${copy.data.board.id}`)).data.objects, before.objects);
  await app.close();
  app = await startServer(database.path);
  const after = await data();
  assert.equal(after.revision, 6);
  assert.deepEqual(after.objects, before.objects);
});

test('card dates validate the merged range and compare both endpoints before writing', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Nour');
  const call = (path, method = 'GET', body) => request(app.url, path, { cookie: owner.cookie, method, body });
  const source = card('scheduled', { cardDueDate: '2028-02-29' });
  const { data: { board } } = await call('/api/boards/import', 'POST', { name: 'Dates civiles', objects: [source] });
  const path = `/api/boards/${board.id}`;
  const client = connectBoard(app.url, board.id, owner.cookie);
  t.after(() => client.close());
  await client.open;
  const { draftScope } = await client.next(message => message.type === 'snapshot');
  const oldDates = { cardStartDate: null, cardDueDate: source.cardDueDate };
  const newDates = { cardStartDate: '2028-02-27', cardDueDate: '2028-03-02' };
  const change = (patch, expectedCardDates) => ({ id: randomUUID(), kind: 'update', objectId: source.id, patch,
    ...(expectedCardDates ? { expectedCardDates } : {}) });
  const send = (op) => client.send({ type: 'op', op, draftScope });
  const result = (op, type) => client.next(message => message.type === type && (message.opId ?? message.op?.id) === op.id);
  assert.throws(() => operationInput(change({ x: 5 }, oldDates)), { code: 'invalid_request' });
  assert.throws(() => operationInput(change(newDates, { cardStartDate: null })), { code: 'invalid_request' });
  const invalid = change({ cardStartDate: '2028-03-01' });
  send(invalid);
  assert.equal((await result(invalid, 'error')).code, 'invalid_request');
  const applied = change(newDates, oldDates);
  send(applied);
  const committed = await result(applied, 'op');
  assert.equal(committed.revision, 1);
  assert.deepEqual(committed.op.patch, newDates);
  assert.equal('expectedCardDates' in committed.op, false);
  const stale = change({ cardStartDate: '2028-02-23' }, oldDates);
  send(stale);
  assert.equal((await result(stale, 'error')).code, 'card_dates_changed');
  send(applied);
  assert.equal((await result(applied, 'ack')).revision, 1);
  const clear = change(oldDates, newDates);
  send(clear);
  assert.equal((await result(clear, 'op')).revision, 2);
  send(stale);
  assert.equal((await result(stale, 'error')).code, 'card_dates_changed');
  const { data } = await call(path);
  assert.equal(data.revision, 2);
  assert.deepEqual(data.objects, [{ ...source, ...oldDates }]);
});
