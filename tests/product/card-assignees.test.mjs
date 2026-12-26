import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';
import { stripCardAssignee } from '../../src/card-fields.ts';
import { copyObjects, readSelection, writeSelection } from '../../src/clipboard.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const card = { id: 'card', type: 'card', x: 10, y: 20, w: 228, h: 125, text: 'Préparer la recette', cardPriority: 'high' };

test('board assignees are optional validated UUIDs and are stripped from clipboard encodings and copies', () => {
  const assigned = { ...card, cardAssigneeId: randomUUID() };
  assert.deepEqual(boardObjectInput({ ...assigned, cardAssigneeId: assigned.cardAssigneeId.toUpperCase() }), assigned);
  assert.deepEqual(boardObjectInput({ ...card, cardAssigneeId: null }), { ...card, cardAssigneeId: null });
  assert.throws(() => boardObjectInput({ ...card, cardAssigneeId: 'outside' }), { code: 'invalid_request' });
  assert.throws(() => boardObjectInput({ ...assigned, type: 'rect' }), { code: 'invalid_request' });
  assert.deepEqual(stripCardAssignee(assigned), card);

  const transfers = new Map();
  const data = { setData: (type, value) => transfers.set(type, value), getData: (type) => transfers.get(type) ?? '' };
  writeSelection(data, [assigned]);
  assert.equal(transfers.size, 2);
  for (const encoded of transfers.values()) assert.ok(!encoded.includes('cardAssigneeId'));
  assert.deepEqual(readSelection(data, ''), [card]);
  transfers.clear();
  assert.deepEqual(readSelection(data, `Canevif/1\n${JSON.stringify([{ ...card, cardAssigneeId: 'legacy-value' }])}`), [card]);
  const [copied] = copyObjects([assigned]);
  assert.equal(copied.cardPriority, card.cardPriority);
  assert.ok(!Object.hasOwn(copied, 'cardAssigneeId'));
});

test('card assignments follow effective board membership, survive restart, and stay off portable copies', { timeout: 15000 }, async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, reader, other] = await Promise.all([
    account(app.url, 'Nour'), account(app.url, 'Camille'), account(app.url, 'Robin'),
  ]);
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });

  const imported = await call(owner, '/api/boards/import', 'POST', {
    name: 'Copie importée', objects: [{ ...card, cardAssigneeId: reader.id }, { ...card, id: 'legacy', cardAssigneeId: 'legacy' }],
  });
  assert.equal(imported.status, 201);
  const importedBoard = (await call(owner, `/api/boards/${imported.data.board.id}`)).data;
  assert.deepEqual(importedBoard.objects, [card, { ...card, id: 'legacy' }]);

  const org = (await call(owner, '/api/organizations', 'POST', { name: 'Organisation de recette' })).data.organization;
  const space = (await call(owner, `/api/organizations/${org.id}/spaces`, 'POST', { name: 'Planification' })).data.space;
  const token = (await call(owner, `/api/organizations/${org.id}/invites`, 'POST')).data.token;
  assert.equal((await call(reader, '/api/organization-invites/redeem', 'POST', { token })).status, 200);
  const roster = `/api/spaces/${space.id}/members/${reader.id}`;
  assert.equal((await call(owner, roster, 'PUT', { role: 'viewer' })).status, 200);
  const { board } = (await call(owner, '/api/boards', 'POST', { name: 'Cartes de travail', spaceId: space.id })).data;
  const path = `/api/boards/${board.id}`;
  const snapshot = async (user = owner) => (await call(user, path)).data;

  let editor = connectBoard(app.url, board.id, owner.cookie);
  const observer = connectBoard(app.url, board.id, reader.cookie);
  t.after(async () => { await editor.close(); await observer.close(); });
  await Promise.all([editor.open, observer.open]);
  let { draftScope } = await editor.next(({ type }) => type === 'snapshot');
  assert.equal((await observer.next(({ type }) => type === 'snapshot')).board.role, 'viewer');
  const create = (object) => ({ id: randomUUID(), kind: 'create', object });
  const update = (patch) => ({ id: randomUUID(), kind: 'update', objectId: card.id, patch });
  const send = (op) => editor.send({ type: 'op', op, draftScope });
  const observed = (operation, target = editor) => target.next(({ type, op }) => type === 'op' && op.id === operation.id);
  const refused = (operation, target = editor) => target.next(({ type, opId }) => type === 'error' && opId === operation.id);
  const mutate = async (operation) => { send(operation); return observed(operation); };

  const foreignCreate = create({ ...card, cardAssigneeId: other.id });
  send(foreignCreate);
  assert.equal((await refused(foreignCreate)).code, 'card_assignee_unavailable');
  assert.deepEqual((await snapshot()).objects, []);
  const assigned = { ...card, cardAssigneeId: reader.id };
  const creation = create(assigned);
  assert.equal((await mutate(creation)).revision, 1);
  assert.deepEqual((await observed(creation, observer)).op.object, assigned);
  assert.deepEqual((await snapshot(reader)).objects, [assigned]);
  assert.equal((await call(other, path)).status, 404);

  const readOnly = update({ cardAssigneeId: null });
  observer.send({ type: 'op', op: readOnly });
  assert.equal((await refused(readOnly, observer)).code, 'forbidden');
  await mutate(update({ x: 88 }));
  assert.deepEqual((await snapshot()).objects, [{ ...assigned, x: 88 }]);

  const named = (await call(owner, `${path}/versions`, 'POST', { name: 'Avant livraison' })).data.version;
  const preview = (await call(owner, `${path}/versions/${named.id}`)).data;
  assert.deepEqual(preview.objects, [{ ...card, x: 88 }]);
  const copies = [
    (await call(owner, `${path}/duplicate`, 'POST', {})).data.board,
    (await call(owner, `${path}/versions/${named.id}`, 'POST', { name: 'Copie privée' })).data.board,
  ];
  for (const copy of copies) {
    assert.equal((await call(reader, `/api/boards/${copy.id}`)).status, 404);
    assert.deepEqual((await call(owner, `/api/boards/${copy.id}`)).data.objects, preview.objects);
  }
  const history = await call(owner, `${path}/history`);
  assert.equal(history.status, 200);
  assert.ok(!JSON.stringify(history.data).includes(reader.id));
  const db = new DatabaseSync(database.path, { readOnly: true });
  try {
    const object = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ?').get(board.id, card.id);
    assert.deepEqual(JSON.parse(object.payload), preview.objects[0]);
    const operation = db.prepare('SELECT payload FROM board_operations WHERE board_id = ? AND revision = 1').get(board.id);
    assert.equal(JSON.parse(operation.payload).object.cardAssigneeId, reader.id);
  } finally { db.close(); }

  await app.close();
  app = await startServer(database.path, { secureCookies: true });
  assert.deepEqual((await snapshot()).objects, [{ ...assigned, x: 88 }]);
  editor = connectBoard(app.url, board.id, owner.cookie);
  const reconnectedReader = connectBoard(app.url, board.id, reader.cookie);
  t.after(() => reconnectedReader.close());
  await Promise.all([editor.open, reconnectedReader.open]);
  ({ draftScope } = await editor.next(({ type }) => type === 'snapshot'));
  await reconnectedReader.next(({ type }) => type === 'snapshot');
  const readerClose = once(reconnectedReader.socket, 'close');
  assert.equal((await call(owner, roster, 'DELETE')).status, 200);
  assert.equal((await readerClose)[0], 1008);
  assert.deepEqual((await editor.next(({ type }) => type === 'card-assignees')).assignments, []);
  assert.deepEqual((await snapshot()).objects, preview.objects);
  assert.equal((await call(reader, path)).status, 404);

  send(creation);
  assert.equal((await editor.next(({ type, opId }) => type === 'ack' && opId === creation.id)).revision, 1);
  assert.deepEqual((await snapshot()).objects, preview.objects);
  const denied = update({ cardAssigneeId: reader.id });
  send(denied);
  assert.equal((await refused(denied)).code, 'card_assignee_unavailable');
  await call(owner, roster, 'PUT', { role: 'viewer' });
  assert.deepEqual((await snapshot()).objects, preview.objects);
  await editor.close();
  editor = connectBoard(app.url, board.id, owner.cookie);
  await editor.open;
  ({ draftScope } = await editor.next(({ type }) => type === 'snapshot'));
  send(denied);
  assert.equal((await refused(denied)).code, 'card_assignee_unavailable');
  assert.equal((await snapshot()).revision, 2);

  await mutate(update({ cardAssigneeId: reader.id }));
  await mutate(update({ cardAssigneeId: null }));
  assert.deepEqual((await snapshot()).objects, preview.objects);
  await mutate(update({ cardAssigneeId: reader.id }));
  await mutate({ id: randomUUID(), kind: 'delete', objectId: card.id });
  await mutate(create(card));
  assert.deepEqual((await snapshot()).objects, [card]);
});
