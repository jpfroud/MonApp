import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const previousServer = process.env.MONAPP_OBJECT_CONVERSION_PREVIOUS;
const body = 'Réviser le parcours\nAccepter un retour';
const destination = 'https://links.example.test/parcours';
const inlineDestination = 'https://links.example.test/retour';
const format = { version: 1, label: { basis: body, defaults: { family: 'serif' },
  runs: [{ start: 0, end: 7, bold: true, link: inlineDestination }],
  list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 20, kind: 'bullet', depth: 1 }] } };

function intent(snapshot, object, currentFormat = null, changes = {}) {
  return { requestId: randomUUID(), draftScope: snapshot.draftScope, observedRevision: snapshot.revision,
    currentObject: object, currentFormat, target: 'sticky', ...changes };
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const clients = new Set();
  const options = { staticDir: null, secureCookies: false, authRateLimit: false };
  let app = await startServer(database.path, options);
  async function stop() {
    try { await Promise.all([...clients].map(client => client.close())); }
    finally { clients.clear(); await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, reader, outsider] = await Promise.all(['Lou', 'Jo', 'Sami', 'Camille'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path,
    { cookie: actor?.cookie, method, body, headers: { ...(actor && { 'X-MonApp-Account': actor.id }), ...headers } });
  async function createBoard(name) {
    const made = await call(owner, '/api/boards', 'POST', { name });
    assert.equal(made.status, 201);
    return made.data.board;
  }
  const board = await createBoard('Conversion de recette');
  const path = `/api/boards/${board.id}`;
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(owner, path + '/share', 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor, rich = true) {
    const query = [['account', actor.id], ...(rich
      ? [['richText', '1'], ['richTextLinks', '1'], ['richTextLists', '1']] : [])];
    const live = connectBoard(app.url, board.id, actor.cookie, query);
    clients.add(live);
    await live.open;
    return { live, snapshot: await live.next(frame => frame.type === 'snapshot') };
  }
  async function scene(actor = owner) {
    const response = await call(actor, path);
    assert.equal(response.status, 200);
    return response.data;
  }
  async function send(client, op, type = 'op') {
    client.live.send({ type, draftScope: client.snapshot.draftScope, op });
    return client.live.next(frame => frame.op?.id === op.id || frame.opId === op.id);
  }
  async function add(client, fields = {}) {
    const object = { id: randomUUID(), type: 'text', text: body, x: -40, y: 80, w: 190, h: 140,
      color: '#523186', linkUrl: destination, ...fields };
    const accepted = await send(client, { id: randomUUID(), kind: 'create', object });
    assert.equal(accepted.type, 'op', accepted.code);
    return { object: accepted.op.object, generation: accepted.revision };
  }
  function convert(actor, input, headers, id = input.currentObject.id) {
    return call(actor, `${path}/object-conversion/${id}`, 'POST', input, headers);
  }
  return { database, owner, editor, reader, outsider, createBoard, path, call, open, scene, send, add, convert,
    async restart(factory = startServer) { await stop(); app = await factory(database.path, options); } };
}

async function applyRichFormat(f, client, object, revision) {
  const styled = await f.send(client, { id: randomUUID(), kind: 'update', objectId: object.id, observedRevision: revision,
    patch: {}, expectedText: object.text, expectedTextFormat: null, textFormat: format }, 'op-rich-text');
  assert.equal(styled.type, 'op', styled.code);
  return styled.textFormat;
}

async function appliedConversion(f, actor, input, expectedStatus = 201) {
  const response = await f.convert(actor, input);
  assert.equal(response.status, expectedStatus, JSON.stringify(response.data));
  const { receipt } = response.data;
  assert.deepEqual(receipt, { requestId: input.requestId, objectId: input.currentObject.id,
    type: input.target, revision: receipt.revision });
  return receipt;
}

function incarnation(database, objectId) {
  const db = new DatabaseSync(database.path, { readOnly: true });
  try { return db.prepare('SELECT created_revision FROM board_objects WHERE id = ? AND deleted = 0').get(objectId).created_revision; }
  finally { db.close(); }
}

test('a conversion and its inverse keep identity, format, comments and legacy text ink', async t => {
  const f = await fixture(t);
  const [owner, legacy] = await Promise.all([f.open(f.owner), f.open(f.reader, false)]);
  const { object, generation } = await f.add(owner);
  const confirmedFormat = await applyRichFormat(f, owner, object, generation);
  const comment = await f.call(f.editor, f.path + '/comments', 'POST', { objectId: object.id, text: 'À relire' });
  assert.equal(comment.status, 201);
  const before = await f.scene();
  const convert = intent(before, object, confirmedFormat);
  const receipt = await appliedConversion(f, f.owner, convert);
  assert.equal(receipt.revision, before.revision + 1);
  for (const client of [owner, legacy]) {
    const frame = await client.live.next(message => message.op?.id === convert.requestId);
    assert.equal(frame.revision, receipt.revision);
    assert.deepEqual(frame.op, { id: convert.requestId, kind: 'update', objectId: object.id,
      patch: { type: 'sticky', textColor: object.color, fill: '#fff1a5' } });
  }
  assert.deepEqual(await appliedConversion(f, f.owner, convert, 200), receipt);
  const after = await f.scene();
  const note = { ...object, type: 'sticky', textColor: object.color, fill: '#fff1a5' };
  assert.deepEqual(after.objects, [note]);
  assert.equal(incarnation(f.database, object.id), generation);
  const reader = (await f.open(f.reader)).snapshot;
  assert.deepEqual(reader.textFormats, [{ objectId: object.id, format: confirmedFormat }]);
  assert.deepEqual(reader.comments, [comment.data.comment]);

  const undo = intent(after, note, confirmedFormat, { target: 'text', previousId: receipt.requestId });
  const undone = await appliedConversion(f, f.owner, undo);
  assert.equal(undone.revision, receipt.revision + 1);
  const restored = await f.scene();
  assert.deepEqual(restored.objects, [object]);
  assert.equal(incarnation(f.database, object.id), generation);
  const redo = intent(restored, object, confirmedFormat, { previousId: undone.requestId });
  const redone = await appliedConversion(f, f.owner, redo);
  assert.equal(redone.revision, undone.revision + 1);
  const resumed = await f.scene();
  assert.deepEqual(resumed.objects, [note]);
  assert.deepEqual(await appliedConversion(f, f.owner, undo, 200), undone);
  assert.equal((await f.convert(f.owner, intent(resumed, note, confirmedFormat, {
    target: 'text', previousId: receipt.requestId,
  }))).data.code, 'object_conversion_changed');
  const history = await f.call(f.reader, f.path + '/history');
  assert.deepEqual(history.data.history.slice(0, 3).map(({ kind, objectId }) => [kind, objectId]),
    Array.from({ length: 3 }, () => ['update', object.id]));
  const sameFormat = { kind: 'update', objectId: object.id, patch: {}, expectedText: object.text,
    expectedTextFormat: confirmedFormat, textFormat: confirmedFormat };
  const staleEdit = await f.send(owner, { ...sameFormat, id: randomUUID(), observedRevision: before.revision }, 'op-rich-text');
  assert.equal(staleEdit.code, 'object_replaced');
  const currentEdit = await f.send(owner, { ...sameFormat, id: randomUUID(), observedRevision: resumed.revision }, 'op-rich-text');
  assert.equal(currentEdit.type, 'op', currentEdit.code);
  await f.restart();
  assert.deepEqual((await f.open(f.reader)).snapshot.textFormats, [{ objectId: object.id, format: confirmedFormat }]);
  assert.deepEqual((await f.scene()).objects, [note]);
});

test('conversion rejects unauthorized and stale commands and leaves the scene consistent after a rejected inverse', async t => {
  const f = await fixture(t);
  const [owner, editor] = await Promise.all([f.open(f.owner), f.open(f.editor)]);
  const { object } = await f.add(owner);
  const firstScene = await f.scene();
  const first = intent(firstScene, object);
  assert.equal((await f.convert(null, first)).status, 401);
  assert.equal((await f.convert(f.reader, first)).status, 403);
  assert.equal((await f.convert(f.outsider, first)).status, 404);
  assert.equal((await f.convert(f.owner, first, { 'X-MonApp-Account': f.editor.id })).data.code, 'object_conversion_account_changed');
  assert.equal((await f.convert(f.editor, first)).data.code, 'write_scope_changed');
  assert.equal((await f.convert(f.owner, first, undefined, randomUUID())).status, 400);
  const forged = await f.send(owner, { id: randomUUID(), kind: 'update', objectId: object.id, patch: { type: 'sticky' } });
  assert.equal(forged.code, 'invalid_request');
  assert.deepEqual((await f.scene()).objects, [object]);

  for (const text of ['Révision concurrente', object.text]) {
    const updated = await f.send(editor, { id: randomUUID(), kind: 'update', objectId: object.id, patch: { text } });
    assert.equal(updated.type, 'op', updated.code);
  }
  assert.equal((await f.convert(f.owner, first)).data.code, 'object_conversion_changed');
  const fresh = intent(await f.scene(f.editor), object);
  const confirmed = await appliedConversion(f, f.editor, fresh);
  assert.equal((await f.convert(f.owner, intent(await f.scene(), object))).data.code, 'object_conversion_changed');
  const after = await f.scene(f.editor);
  const undo = intent(after, after.objects[0], null, { target: 'text', previousId: confirmed.requestId });
  const lock = await f.send(owner, { id: randomUUID(), kind: 'update', objectId: object.id, patch: { locked: true } });
  assert.equal(lock.type, 'op', lock.code);
  assert.equal((await f.convert(f.editor, undo)).data.code, 'object_locked');
  const locked = await f.scene();
  assert.equal(locked.revision, confirmed.revision + 1);
  assert.equal(locked.objects[0].type, 'sticky');
  assert.equal(locked.objects[0].locked, true);
});

test('active linked origins and private workshops protect an otherwise editable original', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const { object } = await f.add(owner);
  const target = await f.createBoard('Copie de recette');
  const targetPath = `/api/boards/${target.id}`;
  const { data: linkedBoard } = await f.call(f.owner, targetPath);
  const linked = await f.call(f.owner, targetPath + '/synced-copies', 'POST', { id: randomUUID(),
    sourceBoardId: f.path.split('/').at(-1), sourceObjectId: object.id, x: 0, y: 0, draftScope: linkedBoard.draftScope });
  assert.equal(linked.status, 201);
  const before = await f.scene();
  assert.equal((await f.convert(f.owner, intent(before, object))).data.code, 'object_conversion_unavailable');
  const { object: free } = await f.add(owner, { x: 240 });
  const privateStart = await f.call(f.owner, f.path + '/private-workshop', 'POST', {
    action: 'start', anonymous: true, allowOthersToClose: false,
  });
  assert.equal(privateStart.status, 200);
  const privateScene = await f.scene();
  assert.equal((await f.convert(f.owner, intent(privateScene, free))).data.code, 'object_conversion_private_workshop');
  assert.deepEqual((await f.scene()).objects, [object, free]);
});

test('the previous binary reads a converted board and its history and the current binary resumes the inverse', {
  skip: previousServer ? false : 'Set MONAPP_OBJECT_CONVERSION_PREVIOUS to server/index.mjs of the exact predecessor.',
}, async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const { object, generation } = await f.add(owner);
  const confirmedFormat = await applyRichFormat(f, owner, object, generation);
  const convert = intent(await f.scene(), object, confirmedFormat);
  const receipt = await appliedConversion(f, f.owner, convert);
  const current = await f.scene();
  await f.restart(async (dbPath, options) => {
    const { createMonAppServer } = await import(pathToFileURL(previousServer).href);
    const app = createMonAppServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
  });
  assert.deepEqual((await f.scene()).objects, current.objects);
  assert.deepEqual((await f.open(f.owner)).snapshot.textFormats, [{ objectId: object.id, format: confirmedFormat }]);
  const history = await f.call(f.owner, f.path + '/history');
  assert.deepEqual([history.status, history.data.history[0].revision, history.data.history[0].kind], [200, receipt.revision, 'update']);
  assert.equal((await f.convert(f.owner, convert)).status, 404);
  await f.restart();
  await appliedConversion(f, f.owner, intent(await f.scene(), current.objects[0], confirmedFormat, {
    target: 'text', previousId: receipt.requestId,
  }));
  assert.equal(incarnation(f.database, object.id), generation);
  assert.deepEqual((await f.scene()).objects, [object]);
});
