import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';
import { isCardMirror, isPlanningCard, resolveCardMirror } from '../../src/card-mirrors.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const pathOf = id => `/api/boards/${id}`;
const operation = fields => ({ id: randomUUID(), ...fields });
const frame = (text, x) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w: 590, h: 430 });
const card = (text, fields = {}) => ({ id: randomUUID(), type: 'card', text, x: 40, y: 60, w: 210, h: 125, ...fields });
const mirror = (source, fields = {}) => ({ id: randomUUID(), type: 'card', cardMirrorOf: source.id,
  x: 720, y: 80, w: 200, h: 120, ...fields });

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  const sockets = [];
  async function stop() {
    await Promise.all(sockets.splice(0).map(socket => socket.close()));
    await app?.close();
    app = undefined;
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, reader] = await Promise.all(['Nora', 'Sam', 'Noé'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path, { cookie: actor.cookie, method, body });
  const importBoard = (objects, name = 'Tableau des cartes liées') => call(owner, '/api/boards/import', 'POST', { name, objects });
  async function make(objects, name) {
    const created = await importBoard(objects, name);
    assert.equal(created.status, 201);
    return created.data.board.id;
  }
  async function share(id, actor, role) {
    assert.equal((await call(owner, `${pathOf(id)}/share`, 'POST', { email: actor.email, role })).status, 200);
  }
  async function snapshot(id, actor = owner) {
    const result = await call(actor, pathOf(id));
    assert.equal(result.status, 200);
    return result.data;
  }
  async function open(id, actor = owner) {
    const socket = connectBoard(app.url, id, actor.cookie);
    sockets.push(socket);
    await socket.open;
    const opening = await socket.next(message => message.type === 'snapshot');
    return { ...socket, opening };
  }
  function recover(id, revision, ownerSocket, operationId = randomUUID()) {
    return call(owner, `${pathOf(id)}/history/${revision}`, 'POST', { operationId, draftScope: ownerSocket.opening.draftScope });
  }
  return { owner, editor, reader, call, importBoard, make, share, snapshot, open, recover,
    async restart() { await stop(); app = await startServer(database.path); },
  };
}

function send(client, op) {
  client.send({ type: 'op', op, draftScope: client.opening.draftScope });
  return client.next(event => event.opId === op.id || (event.type === 'op' && event.op.id === op.id));
}

async function commit(client, fields) {
  const result = await send(client, operation(fields));
  assert.equal(result.type, 'op', result.message);
  return result;
}

async function refused(client, fields, code) {
  const result = await send(client, operation(fields));
  assert.equal(result.type, 'error');
  assert.equal(result.code, code);
}

test('a card mirror stores an independent layout and resolves to one live planning card', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const canonicalFrame = frame('Préparation', 0);
  const mirrorFrame = frame('Synthèse', 650);
  const source = card('Feuille de route', { frameParentId: canonicalFrame.id, cardStatus: 'doing', cardPriority: 'high',
    cardDescription: 'À contrôler.', cardEstimate: 3, cardDueDate: '2028-02-29' });
  const first = mirror(source, { frameParentId: mirrorFrame.id, fill: '#fff2cd' });
  const second = mirror(source, { x: 985, y: 200, frameParentId: mirrorFrame.id, fill: '#e6f7ed' });
  const other = card('Référence d’un autre tableau');
  const foundElsewhere = await f.make([other], 'Autre tableau');
  const id = await f.make([first, mirrorFrame, source, canonicalFrame]);
  await Promise.all([f.share(id, f.editor, 'editor'), f.share(id, f.reader, 'viewer')]);
  const [writer, reader] = await Promise.all([f.open(id, f.editor), f.open(id, f.reader)]);
  assert.equal((await f.call(f.editor, pathOf(foundElsewhere))).status, 404);
  await refused(reader, { kind: 'create', object: second }, 'forbidden');
  for (const missing of [other, first, { id: randomUUID() }]) {
    await refused(writer, { kind: 'create', object: mirror(missing) }, 'card_mirror_source');
  }
  for (const patch of [{ cardMirrorOf: source.id }, { cardMirrorOf: other.id }]) {
    await refused(writer, { kind: 'update', objectId: first.id, patch }, 'card_mirror_immutable');
  }
  for (const patch of [{ text: 'Copie divergente' }, { cardPriority: 'low' }]) {
    await refused(writer, { kind: 'update', objectId: first.id, patch }, 'card_mirror_content');
  }
  await refused(writer, { kind: 'create', object: {
    id: randomUUID(), type: 'connector', cardDependency: true, fromId: source.id, toId: first.id,
    x: 10, y: 10, w: 200, h: 50,
  } }, 'card_dependency_endpoint');
  assert.equal((await f.snapshot(id)).revision, 0);

  const added = await commit(writer, { kind: 'create', object: second });
  assert.equal(added.revision, 1);
  assert.deepEqual((await reader.next(event => event.type === 'op' && event.op.id === added.op.id)).op.object, second);
  const renamed = await commit(writer, { kind: 'update', objectId: source.id,
    patch: { text: 'Feuille de route Mésange', cardStatus: 'done', cardDescription: 'Validée avec les membres.', cardEstimate: 0 },
    expectedCardDetails: { cardDescription: source.cardDescription, cardEstimate: source.cardEstimate },
  });
  assert.equal(renamed.revision, 2);
  assert.deepEqual((await reader.next(event => event.type === 'op' && event.op.id === renamed.op.id)).op.patch, renamed.op.patch);

  const moved = await commit(writer, { kind: 'update', objectId: first.id,
    patch: { x: 945, y: 320, frameParentId: null },
    expectedFrameLayout: { x: first.x, y: first.y, parentId: mirrorFrame.id },
  });
  assert.equal(moved.revision, 3);
  const saved = await f.snapshot(id, f.reader);
  assert.equal(saved.revision, 3);
  const objects = new Map(saved.objects.map(object => [object.id, object]));
  const canonical = objects.get(source.id);
  assert.deepEqual(canonical, { ...source, ...renamed.op.patch });
  assert.deepEqual(objects.get(first.id), { ...first, ...moved.op.patch });
  assert.deepEqual(objects.get(second.id), second);
  assert.deepEqual(saved.objects.filter(isPlanningCard).map(object => object.id), [source.id]);
  assert.deepEqual(saved.objects.filter(isCardMirror).map(object => object.id), [first.id, second.id]);
  for (const original of [first, second]) {
    const raw = objects.get(original.id);
    const displayed = resolveCardMirror(raw, objects);
    for (const key of ['text', 'cardStatus', 'cardEstimate', 'cardDescription', 'cardPriority', 'cardDueDate']) {
      assert.equal(displayed[key], canonical[key], key);
      assert.equal(raw[key], undefined, key);
    }
    assert.deepEqual(displayed, { ...raw, text: canonical.text, cardStatus: 'done', cardPriority: 'high',
      cardDescription: canonical.cardDescription, cardEstimate: 0, cardDueDate: '2028-02-29' });
  }
  const search = await f.call(f.reader, '/api/search', 'POST', { query: 'Mésange' });
  assert.equal(search.status, 200);
  assert.deepEqual(search.data.results.map(result => [result.boardId, result.sourceId]), [[id, source.id]]);
});

test('portable imports and whole-board copies preserve only valid internal mirror graphs', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const source = card('Documenter la décision');
  const a = mirror(source);
  const b = mirror(source, { x: a.x + 300, y: 170 });
  const objects = [a, b, source];
  assert.deepEqual(boardObjectInput(a), a);
  for (const invalid of [
    { ...a, type: 'rect' }, { ...a, cardMirrorOf: a.id }, { ...a, cardMirrorOf: null },
    { ...a, text: 'Titre interdit' }, { ...a, cardEstimate: 0 }, { ...a, cardDueDate: null },
  ]) assert.throws(() => boardObjectInput(invalid), { code: 'invalid_request' });
  const id = await f.make(JSON.parse(JSON.stringify(objects)));
  const path = pathOf(id);
  assert.deepEqual((await f.snapshot(id)).objects, objects);
  const before = (await f.call(f.owner, '/api/boards')).data.boards.map(board => board.id);
  for (const invalid of [[a], [a, source, mirror(a)], [a, { ...source, type: 'sticky' }], [{ ...a, text: 'Copie brute' }, source]]) {
    const result = await f.importBoard(invalid);
    assert.equal(result.status, 400);
  }
  assert.deepEqual((await f.call(f.owner, '/api/boards')).data.boards.map(board => board.id), before);

  const duplicated = await f.call(f.owner, `${path}/duplicate`, 'POST', { name: 'Copie privée' });
  assert.equal(duplicated.status, 201);
  const duplicate = duplicated.data.board.id;
  assert.notEqual(duplicate, id);
  assert.deepEqual((await f.snapshot(duplicate)).objects, objects);
  const saved = await f.call(f.owner, `${path}/versions`, 'POST', { name: 'Cartes liées au jalon' });
  assert.equal(saved.status, 201);
  const versionPath = `${path}/versions/${saved.data.version.id}`;
  const preview = await f.call(f.owner, versionPath);
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.data.objects, objects);
  const historical = await f.call(f.owner, versionPath, 'POST', { name: 'Copie du jalon' });
  assert.equal(historical.status, 201);
  assert.deepEqual((await f.snapshot(historical.data.board.id)).objects, objects);

  const writer = await f.open(id);
  assert.equal((await commit(writer, { kind: 'update', objectId: source.id, patch: { text: 'Révision courante' } })).revision, 1);
  const beforeArchive = await f.snapshot(id);
  assert.equal((await f.call(f.owner, `${path}/archive`, 'POST')).status, 200);
  assert.equal((await f.call(f.owner, path)).status, 404);
  assert.equal((await f.call(f.owner, `${path}/restore`, 'POST', {})).status, 200);
  const restored = await f.snapshot(id);
  assert.equal(restored.revision, beforeArchive.revision);
  assert.deepEqual(restored.objects, beforeArchive.objects);
  assert.deepEqual((await f.snapshot(duplicate)).objects, objects);
});

test('deleting a source requires removing its mirrors and recovery distinguishes a restored source from a reused ID', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const source = card('Source du jalon');
  const linked = mirror(source);
  const id = await f.make([source, linked]);
  let writer = await f.open(id);
  const blockedDelete = operation({ kind: 'delete', objectId: source.id });
  assert.equal((await send(writer, blockedDelete)).code, 'card_has_mirrors');
  const removedMirror = await commit(writer, { kind: 'delete', objectId: linked.id });
  assert.equal(removedMirror.revision, 1);
  assert.equal((await send(writer, blockedDelete)).code, 'card_has_mirrors');
  const removedSource = await commit(writer, { kind: 'delete', objectId: source.id });
  assert.equal(removedSource.revision, 2);
  const failedRecovery = await f.recover(id, removedMirror.revision, writer);
  assert.equal(failedRecovery.status, 409);
  assert.equal(failedRecovery.data.code, 'card_mirror_source');
  assert.equal((await f.recover(id, removedSource.revision, writer)).status, 200);

  await f.restart();
  writer = await f.open(id);
  assert.equal((await send(writer, blockedDelete)).code, 'card_has_mirrors');
  assert.equal((await f.recover(id, removedMirror.revision, writer)).status, 200);
  const recovered = await f.snapshot(id);
  assert.equal(recovered.revision, 4);
  assert.deepEqual(recovered.objects, [source, linked]);

  const priorMirror = await commit(writer, { kind: 'delete', objectId: linked.id });
  await commit(writer, { kind: 'delete', objectId: source.id });
  const replacement = { ...source, text: 'Nouvelle carte avec le même identifiant' };
  const replacementCreated = await commit(writer, { kind: 'create', object: replacement });
  assert.equal(replacementCreated.revision, 7);
  const old = await f.recover(id, priorMirror.revision, writer);
  assert.equal(old.status, 409);
  assert.equal(old.data.code, 'card_mirror_source');
  await refused(writer, { kind: 'create', object: linked }, 'card_mirror_source');
  const fresh = mirror(replacement);
  assert.equal((await commit(writer, { kind: 'create', object: fresh })).revision, 8);
  assert.deepEqual((await f.snapshot(id)).objects, [replacement, fresh]);
});
