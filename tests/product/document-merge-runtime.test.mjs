import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const blockId = randomUUID();
const original = encodeBoardDocument({ title: 'Relecture', blocks: [{ id: blockId, kind: 'paragraph', text: 'Version de référence.' }] });
const peerText = encodeBoardDocument({ title: 'Relecture du pair', blocks: [{ id: blockId, kind: 'paragraph', text: 'Version de référence.' }] });
const mergedText = encodeBoardDocument({ title: 'Relecture du pair', blocks: [{ id: blockId, kind: 'paragraph', text: 'Décision éditée.' }] });
const document = { id: 'document-relecture', type: 'document', text: original, x: 30, y: 50, w: 420, h: 270 };
const note = { id: 'note', type: 'sticky', text: 'Une note', x: 450, y: 50, w: 150, h: 100 };

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  let app = await startServer(database.path, { secureCookies: false, staticDir: null });
  async function stop() {
    try { await Promise.all(sockets.splice(0).map(socket => socket.close())); }
    finally { await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Mika', 'Camille'].map(name => account(app.url, name)));
  const call = (path, method, body, actor = owner) => request(app.url, path, {
    method, body, cookie: actor.cookie, headers: { 'X-Canevif-Account': actor.id },
  });
  const imported = await call('/api/boards/import', 'POST', { name: 'Recette de fusion documentaire', objects: [document, note] });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = '/api/boards/' + id;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(path + '/share', 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor = owner) {
    const live = connectBoard(app.url, id, actor.cookie, [['account', actor.id]]);
    sockets.push(live);
    await live.open;
    const initial = await live.next(packet => packet.type === 'snapshot');
    return { live, initial, draftScope: initial.draftScope };
  }
  return {
    owner, editor, viewer, open,
    async snapshot() {
      const current = await call(path, 'GET');
      assert.equal(current.status, 200);
      return current.data;
    },
    async restart() {
      await stop();
      app = await startServer(database.path, { secureCookies: false, staticDir: null });
    },
  };
}

function merge(draftScope, expectedDocumentRevision, expectedText = original, text = mergedText, objectId = document.id) {
  return { type: 'op-document-merge', draftScope, op: {
    id: randomUUID(), kind: 'update', objectId, patch: { text }, expectedText, expectedDocumentRevision,
  } };
}

async function ordinary(client, command) {
  const op = { id: randomUUID(), ...command };
  client.live.send({ type: 'op', draftScope: client.draftScope, op });
  const outcome = await client.live.next(packet => packet.op?.id === op.id || packet.opId === op.id);
  assert.equal(outcome.type, 'op', outcome.code);
  return outcome;
}

async function rejected(client, command, code) {
  client.live.send(command);
  const result = command.operations
    ? await client.live.next(packet => packet.type === 'batch-error' && packet.id === command.id)
    : await client.live.next(packet => packet.type === 'error' && packet.opId === command.op.id);
  assert.equal(result.code, code);
}

test('a guarded merged document persists, projects a public text-only update and replays its durable receipt', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const [writer, witness] = await Promise.all([f.open(f.editor), f.open(f.viewer)]);
  assert.equal(writer.initial.documentMerges, true);
  assert.equal(witness.initial.documentMerges, true);
  assert.equal(writer.initial.revision, 0);
  assert.equal(witness.initial.board.role, 'viewer');
  const unrelated = await ordinary(writer, { kind: 'update', objectId: note.id, patch: { text: 'Note modifiée' } });
  assert.equal(unrelated.revision, 1);
  const command = merge(writer.draftScope, 0);
  writer.live.send(command);
  const commit = await witness.live.next(packet => packet.type === 'op' && packet.op.id === command.op.id);
  assert.deepEqual(commit, { type: 'op', revision: 2, userId: f.editor.id, op: {
    id: command.op.id, kind: 'update', objectId: document.id, patch: { text: mergedText },
  } });
  writer.live.send(command);
  const receipt = { type: 'ack', opId: command.op.id, revision: 2 };
  assert.deepEqual(await writer.live.next(packet => packet.type === 'ack' && packet.opId === command.op.id), receipt);
  await rejected(writer, { ...command, op: { ...command.op, expectedDocumentRevision: 1 } }, 'operation_id_conflict');
  assert.equal((await f.snapshot()).revision, 2);

  await f.restart();
  const reopened = await f.open(f.editor);
  assert.equal(reopened.draftScope, writer.draftScope);
  assert.equal(reopened.initial.revision, 2);
  assert.equal(reopened.initial.objects.find(object => object.id === document.id).text, mergedText);
  reopened.live.send(command);
  assert.deepEqual(await reopened.live.next(packet => packet.type === 'ack' && packet.opId === command.op.id), receipt);
  const ordinaryEdit = await ordinary(reopened, { kind: 'update', objectId: document.id, expectedText: mergedText, patch: { text: peerText } });
  assert.equal(ordinaryEdit.revision, 3);
  assert.equal((await f.snapshot()).objects.find(object => object.id === document.id).text, peerText);
});

test('a guarded document refuses obsolete text, a recreated document with identical text and a future revision', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const [owner, writer] = await Promise.all([f.open(), f.open(f.editor)]);
  const staleText = merge(writer.draftScope, 0);
  await ordinary(owner, { kind: 'update', objectId: document.id, expectedText: original, patch: { text: peerText } });
  await rejected(writer, staleText, 'text_changed');
  const delayed = merge(writer.draftScope, 1, peerText);
  await ordinary(owner, { kind: 'delete', objectId: document.id });
  await ordinary(owner, { kind: 'create', object: { ...document, text: peerText } });
  await rejected(writer, delayed, 'object_replaced');
  await rejected(writer, merge(writer.draftScope, 4, peerText), 'object_replaced');
  assert.equal((await f.snapshot()).revision, 3);

  await f.restart();
  const reopened = await f.open(f.editor);
  await rejected(reopened, staleText, 'text_changed');
  await rejected(reopened, delayed, 'object_replaced');
  assert.equal(reopened.initial.objects.find(object => object.id === document.id).text, peerText);
  const remain = await f.snapshot();
  assert.equal(remain.revision, 3);
  assert.equal(remain.objects.find(object => object.id === document.id).text, peerText);
});

test('guarded document writes require the dedicated envelope, a matching editor scope and a document', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const [owner, writer, reader] = await Promise.all([f.open(), f.open(f.editor), f.open(f.viewer)]);
  const before = await f.snapshot();
  await rejected(reader, merge(writer.draftScope, 0), 'forbidden');
  await rejected(writer, merge(owner.draftScope, 0), 'write_scope_changed');
  await rejected(writer, merge(undefined, 0), 'invalid_request');
  const command = merge(writer.draftScope, 0);
  await rejected(writer, { ...command, type: 'op' }, 'invalid_request');
  const { expectedDocumentRevision, ...ordinaryOp } = command.op;
  await rejected(writer, { ...command, op: ordinaryOp }, 'invalid_request');
  await rejected(writer, { ...command, type: 'op', op: ordinaryOp, expectedDocumentRevision }, 'invalid_request');
  await rejected(writer, { type: 'op-batch', draftScope: writer.draftScope, id: randomUUID(), operations: [command.op] }, 'invalid_request');
  await rejected(writer, { type: 'op-batch', draftScope: writer.draftScope, id: randomUUID(), operations: [ordinaryOp], expectedDocumentRevision },
    'invalid_request');
  await rejected(writer, { ...command, op: { ...command.op, patch: { text: mergedText, x: 300 } } }, 'invalid_request');
  await rejected(writer, merge(writer.draftScope, -1), 'invalid_request');
  await rejected(writer, merge(writer.draftScope, 0, 'Une note', mergedText, note.id), 'invalid_request');
  assert.deepEqual(await f.snapshot(), before);
});

