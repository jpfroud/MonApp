import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { cardDependencyLimit, validateCardDependencyArchive } from '../../server/card-dependencies.mjs';
import { boardObjectInput, operationInput } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const pathOf = boardId => `/api/boards/${boardId}`;
const card = (text, id = randomUUID()) => ({ id, type: 'card', text, x: 20, y: 20, w: 200, h: 100 });
const edge = (from, to, id = randomUUID()) => ({ id, type: 'connector', cardDependency: true, fromId: from.id, toId: to.id,
  x: 10, y: 10, w: 150, h: 40, lineEndArrow: 'arrow', linePattern: 'dashed' });
const operation = body => ({ id: randomUUID(), ...body });

async function fixture(t, names = []) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, ...members] = await Promise.all(['Hélène', ...names].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });
  const make = objects => call(owner, '/api/boards/import', 'POST', { name: 'Dépendances de travail', objects });
  const snapshot = async (id, user = owner) => (await call(user, pathOf(id))).data;
  const share = (id, user, role) => call(owner, `${pathOf(id)}/share`, 'POST', { email: user.email, role });
  const open = async (id, user = owner) => {
    const socket = connectBoard(app.url, id, user.cookie);
    await socket.open;
    await socket.next(event => event.type === 'snapshot');
    return socket;
  };
  const recover = (id, rev, draftScope) => call(owner, `${pathOf(id)}/history/${rev}`, 'POST', { draftScope, operationId: randomUUID() });
  return { database, owner, members, call, make, snapshot, share, open, recover,
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

function send(socket, op) {
  socket.send({ type: 'op', op });
  return socket.next(event => event.opId === op.id || (event.type === 'op' && event.op.id === op.id));
}

async function commit(socket, input) {
  const op = operation(input);
  const result = await send(socket, op);
  assert.equal(result.type, 'op', result.message);
  return result;
}

test('only an explicitly marked connector can carry two distinct dependency endpoints', () => {
  const from = card('Préparer', 'card-prepare');
  const to = card('Publier', 'card-publish');
  const link = edge(from, to);
  assert.deepEqual(boardObjectInput(link), link);
  for (const invalid of [{ ...link, cardDependency: false }, { ...link, type: 'arrow' },
    { ...link, fromId: undefined }, { ...link, toId: from.id }, { ...link, toId: '/another' },
  ]) assert.throws(() => boardObjectInput(invalid), { status: 400 });
  assert.throws(() => operationInput(operation({ kind: 'update', objectId: link.id, patch: { cardDependency: true } })), { status: 400 });
  const { cardDependency, ...ordinary } = link;
  assert.equal(boardObjectInput({ ...ordinary, toId: from.id }).toId, from.id);
  assert.equal(operationInput(operation({ kind: 'update', objectId: link.id, patch: { toId: to.id } })).patch.toId, to.id);
  assert.throws(() => validateCardDependencyArchive(Array(cardDependencyLimit + 1).fill(link)), { status: 400 });
});

test('concurrent editors preserve unique acyclic edges, scope and durable rejected retries', async t => {
  const a = card('Analyser');
  const b = card('Construire');
  const c = card('Publier');
  const sticky = { ...card('Annotation'), type: 'sticky' };
  const outside = card('Sur un autre tableau');
  const f = await fixture(t, ['Rémi', 'Lina']);
  const [editor, reader] = f.members;
  const { id } = (await f.make([a, b, c, sticky])).data.board;
  await f.make([outside]);
  assert.equal((await f.share(id, editor, 'editor')).status, 200);
  assert.equal((await f.share(id, reader, 'viewer')).status, 200);
  let [host, contributor, observer] = await Promise.all([f.open(id), f.open(id, editor), f.open(id, reader)]);
  const forbidden = await send(observer, operation({ kind: 'create', object: edge(a, b) }));
  assert.equal(forbidden.code, 'forbidden');
  for (const missing of [sticky, outside, { id: randomUUID() }]) {
    assert.equal((await send(host, operation({ kind: 'create', object: edge(a, missing) }))).code, 'card_dependency_endpoint');
  }
  assert.equal((await f.snapshot(id)).revision, 0);

  const candidates = [edge(a, b), edge(b, a)];
  const competing = candidates.map(object => operation({ kind: 'create', object }));
  const results = await Promise.all([host, contributor].map((socket, index) => send(socket, competing[index])));
  assert.deepEqual(results.map(result => result.type).sort(), ['error', 'op']);
  const index = results.findIndex(result => result.type === 'op');
  const [first, second] = index ? [b, a] : [a, b];
  const winner = candidates[index];
  const loser = competing[1 - index];
  assert.equal(results[1 - index].code, 'card_dependency_cycle');
  assert.deepEqual((await observer.next(event => event.type === 'op' && event.op.id === competing[index].id)).op.object, winner);
  assert.equal((await f.snapshot(id)).revision, 1);
  assert.equal((await send(host, operation({ kind: 'create', object: edge(first, second) }))).code, 'card_dependency_exists');
  await commit(host, { kind: 'create', object: edge(second, c) });
  assert.equal((await send(host, operation({ kind: 'create', object: edge(c, first) }))).code, 'card_dependency_cycle');
  assert.equal((await send(host, operation({ kind: 'update', objectId: winner.id, patch: { fromId: c.id } }))).code, 'card_dependency_immutable');
  assert.equal((await send(host, operation({ kind: 'delete', objectId: second.id }))).code, 'card_has_dependencies');

  const { cardDependency, ...ordinary } = edge(c, { id: 'ordinary-open-end' });
  await commit(host, { kind: 'create', object: ordinary });
  await commit(host, { kind: 'update', objectId: ordinary.id, patch: { toId: sticky.id } });
  await commit(host, { kind: 'update', objectId: first.id, patch: { x: 33, cardPriority: 'high' } });
  await commit(host, { kind: 'delete', objectId: winner.id });
  await f.restart();
  [host, contributor] = await Promise.all([f.open(id), f.open(id, editor)]);
  assert.equal((await send([host, contributor][1 - index], loser)).code, 'card_dependency_cycle');
  await commit(host, { kind: 'create', object: edge(second, first) });
  assert.equal((await f.snapshot(id)).objects.some(object => object.id === winner.id), false);
});

test('edge locks, ordinary undo and history recovery cannot bind a newer endpoint generation', async t => {
  const a = card('Brief');
  const b = card('Proposition');
  const link = edge(a, b);
  const f = await fixture(t);
  const { id } = (await f.make([link, a, b])).data.board;
  const host = await f.open(id);
  const { draftScope } = await f.snapshot(id);
  await commit(host, { kind: 'update', objectId: a.id, patch: { locked: true } });
  assert.equal((await send(host, operation({ kind: 'delete', objectId: link.id }))).code, 'object_locked');
  assert.equal((await send(host, operation({ kind: 'create', object: edge(b, a) }))).code, 'object_locked');
  await commit(host, { kind: 'update', objectId: a.id, patch: { locked: false } });
  await commit(host, { kind: 'update', objectId: link.id, patch: { locked: true } });
  assert.equal((await send(host, operation({ kind: 'delete', objectId: link.id }))).code, 'object_locked');
  assert.equal((await send(host, operation({ kind: 'update', objectId: link.id, patch: { locked: false, text: 'Combiné' } }))).code, 'object_locked');
  await commit(host, { kind: 'update', objectId: link.id, patch: { locked: false } });

  let removed = await commit(host, { kind: 'delete', objectId: link.id });
  assert.equal((await f.recover(id, removed.revision, draftScope)).status, 200);
  await commit(host, { kind: 'delete', objectId: link.id });
  await commit(host, { kind: 'create', object: link });
  removed = await commit(host, { kind: 'delete', objectId: link.id });
  const deletedCard = await commit(host, { kind: 'delete', objectId: a.id });
  assert.equal((await f.recover(id, removed.revision, draftScope)).data.code, 'card_dependency_endpoint');
  assert.equal((await f.recover(id, deletedCard.revision, draftScope)).status, 200);
  assert.equal((await f.recover(id, removed.revision, draftScope)).data.code, 'card_dependency_endpoint');
  assert.equal((await send(host, operation({ kind: 'create', object: link }))).code, 'card_dependency_endpoint');
  await commit(host, { kind: 'create', object: edge(a, b) });
});

test('portable import, duplication and historical copies keep only complete, valid graphs in the original drawing order', async t => {
  const a = card('Entrée');
  const b = { ...card('Sortie'), locked: true };
  const link = edge(a, b);
  const f = await fixture(t);
  const imported = await f.make([link, b, a]);
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const importedObjects = [link, b, a];
  assert.deepEqual((await f.snapshot(id)).objects, importedObjects);
  const before = (await f.call(f.owner, '/api/boards')).data.boards;
  for (const objects of [[link, a], [a, b, link, edge(a, b)], [a, b, link, edge(b, a)], [a, link, { ...b, type: 'sticky' }]]) {
    assert.equal((await f.make(objects)).status, 400);
  }
  assert.deepEqual((await f.call(f.owner, '/api/boards')).data.boards, before);
  const duplicate = (await f.call(f.owner, `${pathOf(id)}/duplicate`, 'POST')).data.board;
  assert.deepEqual((await f.snapshot(duplicate.id)).objects, importedObjects);
  const { version } = (await f.call(f.owner, `${pathOf(id)}/versions`, 'POST', { name: 'Avec dépendance' })).data;
  assert.deepEqual((await f.call(f.owner, `${pathOf(id)}/versions/${version.id}`)).data.objects, importedObjects);
  const historical = (await f.call(f.owner, `${pathOf(id)}/versions/${version.id}`, 'POST')).data.board;
  assert.deepEqual((await f.snapshot(historical.id)).objects, importedObjects);

  const sql = new DatabaseSync(f.database.path);
  try {
    const condition = "deleted = 0 AND board_id = ? AND json_type(payload, '$.cardDependency') = 'true'";
    for (const [direction, index] of [['from', 'board_card_dependencies_pair'], ['to', 'board_card_dependencies_target']]) {
      const details = sql.prepare(`EXPLAIN QUERY PLAN SELECT 1 FROM board_objects INDEXED BY ${index} WHERE ${condition}
        AND json_extract(payload, '$.${direction}Id') = ?`).all(id, a.id).map(row => row.detail).join('\n');
      assert.ok(details.includes(`SEARCH board_objects USING INDEX ${index} (board_id=? AND <expr>=?)`), details);
    }
  } finally {
    sql.close();
  }
});
