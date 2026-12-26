import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor] = await Promise.all([account(app.url, 'Nour versions'), account(app.url, 'Ciel édition')]);
  const note = { id: randomUUID(), type: 'sticky', text: 'Historique intégral', x: 10, y: 20, w: 200, h: 120, color: '#aabbcc' };
  const sibling = { ...note, id: randomUUID(), text: 'Autre note inchangée', x: 280 };
  const imported = await request(app.url, '/api/boards/import', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Historique ciblé', objects: [note, sibling] },
  });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = '/api/boards/' + boardId;
  const call = (user, suffix = '', method = 'GET', body, headers = { 'X-Canevif-Account': user.id }) =>
    request(app.url, path + suffix, { cookie: user.cookie, method, body, headers });
  assert.equal((await call(owner, '/share', 'POST', { email: editor.email, role: 'editor' })).status, 200);
  const version = await call(owner, '/versions', 'POST', { name: 'Version de départ' });
  assert.equal(version.status, 201);
  const suffix = '/versions/' + version.data.version.id;
  const [ownerLive, editorLive] = [connectBoard(app.url, boardId, owner.cookie), connectBoard(app.url, boardId, editor.cookie)];
  t.after(async () => { await Promise.all([ownerLive.close(), editorLive.close()]); });
  await Promise.all([ownerLive.open, editorLive.open]);
  const [own, peer] = await Promise.all([ownerLive.next(item => item.type === 'snapshot'), editorLive.next(item => item.type === 'snapshot')]);
  async function write(live, scope, fields) {
    const id = randomUUID();
    live.send({ type: 'op', draftScope: scope, op: { id, ...fields } });
    const commit = await live.next(item => item.op?.id === id || item.opId === id);
    assert.equal(commit.type, 'op');
    return commit;
  }
  const input = (expectedText, changes = {}) => ({ operationId: randomUUID(), draftScope: own.draftScope, objectId: note.id, expectedText, ...changes });
  return { owner, editor, note, sibling, ownerLive, editorLive, call, suffix, own, peer, input, write };
}

test('the owner restores only confirmed note text and a replay keeps the original receipt and broadcast', async t => {
  const f = await fixture(t);
  const changedText = 'Texte courant modifié';
  const moved = await f.write(f.editorLive, f.peer.draftScope, { kind: 'update', objectId: f.note.id, patch: { x: 90, text: changedText } });
  const input = f.input(changedText);
  assert.equal((await f.call(f.editor, f.suffix, 'PATCH', { ...input, draftScope: f.peer.draftScope })).status, 403);
  assert.equal((await f.call(f.owner, f.suffix, 'PATCH', input, {})).data.code, 'version_account_changed');
  assert.equal((await f.call(f.owner, f.suffix, 'PATCH', { ...input, draftScope: randomUUID() })).data.code, 'write_scope_changed');
  assert.equal((await f.call(f.owner, f.suffix, 'PATCH', f.input('Périmé'))).data.code, 'text_changed');
  assert.equal((await f.call(f.owner, f.suffix, 'PATCH', { ...input, text: 'valeur fournie au client' })).status, 400);
  assert.equal((await f.call(f.owner)).data.revision, moved.revision);

  const observed = [];
  f.editorLive.socket.on('message', raw => {
    const event = JSON.parse(raw.toString());
    const batch = event.type === 'ops' ? event.operations : [event];
    for (const item of batch) if (item.op?.id === input.operationId) observed.push(item.op);
  });
  const [applied, replay] = await Promise.all([
    f.call(f.owner, f.suffix, 'PATCH', input), f.call(f.owner, f.suffix, 'PATCH', input),
  ]);
  assert.equal(applied.status, 200);
  assert.equal(replay.status, 200);
  assert.deepEqual(applied.data, { revision: moved.revision + 1 });
  assert.deepEqual(replay.data, applied.data);
  const receipt = await f.editorLive.next(item => item.op?.id === input.operationId);
  assert.deepEqual(receipt.op, { id: input.operationId, kind: 'update', objectId: f.note.id, patch: { text: f.note.text } });
  const snapshot = (await f.call(f.owner)).data;
  assert.equal(snapshot.revision, applied.data.revision);
  assert.deepEqual(snapshot.objects.find(object => object.id === f.note.id), { ...f.note, x: 90 });
  assert.deepEqual(snapshot.objects.find(object => object.id === f.sibling.id), f.sibling);
  assert.equal((await f.call(f.owner, f.suffix, 'PATCH', { ...input, expectedText: f.note.text })).data.code, 'operation_id_conflict');
  const autre = await f.call(f.owner, '/versions', 'POST', { name: 'Autre version' });
  assert.equal((await f.call(f.owner, '/versions/' + autre.data.version.id, 'PATCH', input)).data.code, 'operation_id_conflict');

  const later = await f.write(f.editorLive, f.peer.draftScope, { kind: 'update', objectId: f.note.id, patch: { text: 'Une saisie ultérieure' } });
  assert.deepEqual((await f.call(f.owner, f.suffix, 'PATCH', input)).data, applied.data);
  assert.equal((await f.call(f.owner)).data.revision, later.revision);
  assert.deepEqual(observed, [receipt.op]);
  const history = (await f.call(f.owner, '/history')).data.history;
  assert.equal(JSON.stringify(history).includes(f.note.text), false);
  assert.equal(JSON.stringify(history).includes(changedText), false);
  assert.equal(JSON.stringify(history).includes('versionNoteRestoreHash'), false);
});

test('locked, deleted and recreated notes and private workshop never commit a restoration', async t => {
  const f = await fixture(t);
  const write = fields => f.write(f.ownerLive, f.own.draftScope, fields);
  await write({ kind: 'update', objectId: f.note.id, patch: { text: 'Courant', locked: true } });
  assert.equal((await f.call(f.owner, f.suffix, 'PATCH', f.input('Courant'))).data.code, 'object_locked');
  await write({ kind: 'update', objectId: f.note.id, patch: { locked: false } });
  const round = await f.call(f.owner, '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  assert.equal((await f.call(f.owner, f.suffix, 'PATCH', f.input('Courant'))).data.code, 'version_note_private_workshop');
  const stop = await f.call(f.owner, '/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id });
  assert.equal(stop.status, 200);
  await write({ kind: 'delete', objectId: f.note.id });
  assert.equal((await f.call(f.owner, f.suffix, 'PATCH', f.input('Courant'))).data.code, 'object_not_found');
  const created = await write({ kind: 'create', object: { ...f.note, text: 'Courant' } });
  assert.equal((await f.call(f.owner, f.suffix, 'PATCH', f.input('Courant'))).data.code, 'object_replaced');
  assert.equal((await f.call(f.owner)).data.revision, created.revision);
});
