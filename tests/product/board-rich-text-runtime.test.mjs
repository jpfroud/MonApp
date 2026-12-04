import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const object = (type, text, x = 0) => ({ id: randomUUID(), type, text, x, y: 0, w: 188, h: 160 });
const operation = fields => ({ id: randomUUID(), ...fields });
const labelFormat = (basis, fields) => ({ version: 1, label: { basis, ...fields } });
const capability = { version: 1, labelTypes: ['sticky', 'text'] };

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = new Set();
  let app;
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  async function stop() {
    try { await Promise.all([...sockets].map(socket => socket.close())); }
    finally {
      sockets.clear();
      const current = app;
      app = undefined;
      await current?.close();
    }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  app = await start();
  const [owner, editor, viewer] = await Promise.all(['Ariane', 'Lou', 'Salomé'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });

  async function importObjects(objects) {
    const result = await call(owner, '/api/boards/import', 'POST', { name: 'Texte enrichi de recette', objects });
    assert.equal(result.status, 201);
    return result.data.board;
  }

  async function share(board, user, role) {
    assert.equal((await call(owner, `${boardPath(board.id)}/share`, 'POST', { email: user.email, role })).status, 200);
  }

  async function open(board, user, rich = true) {
    const query = [['account', user.id]];
    if (rich) query.push(['richText', '1']);
    const live = connectBoard(app.url, board.id, user.cookie, query);
    sockets.add(live);
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    assert.deepEqual(snapshot.richText, rich ? capability : undefined);
    if (!rich) assert.equal(Object.hasOwn(snapshot, 'textFormats'), false);
    return { live, snapshot, draftScope: snapshot.draftScope };
  }

  async function snapshot(board) {
    const response = await call(owner, boardPath(board.id));
    assert.equal(response.status, 200);
    return response.data;
  }

  return { owner, editor, viewer, database, call, importObjects, share, open, snapshot,
    async restart() { await stop(); app = await start(); } };
}

function normalizedFormats(snapshot) {
  return [...snapshot.textFormats].sort((a, b) => a.objectId.localeCompare(b.objectId));
}

function richEdit(target, observedRevision, expectedTextFormat, textFormat, patch = {}) {
  return operation({ kind: 'update', objectId: target.id, observedRevision, expectedText: target.text,
    expectedTextFormat, patch, textFormat });
}

function send(client, op, type = 'op-rich-text', draftScope = client.draftScope) {
  client.live.send({ type, draftScope, op });
}

function applied(client, op) {
  return client.live.next(event => event.type === 'op' && event.op.id === op.id);
}

function acceptedReceipt(client, op) {
  return client.live.next(event => event.type === 'ack' && event.opId === op.id);
}

async function refused(client, op, code, type = 'op-rich-text', draftScope) {
  send(client, op, type, draftScope);
  const event = await client.live.next(message => message.type === 'error' && message.opId === op.id);
  assert.equal(event.code, code);
}

test('confirmed sticky and text formatting is private to compatible live projections and survives restart and replay', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const sticky = object('sticky', 'C’est quand même pas mal');
  const text = object('text', 'Texte simple', 250);
  const board = await f.importObjects([sticky, text]);
  await f.share(board, f.editor, 'editor');
  await f.share(board, f.viewer, 'viewer');
  const author = await f.open(board, f.editor);
  const reader = await f.open(board, f.viewer);
  const legacy = await f.open(board, f.owner, false);
  assert.deepEqual(author.snapshot.textFormats, []);
  const stickyFormat = labelFormat(sticky.text, { defaults: { family: 'sans' }, runs: [
    { start: 6, end: 11, family: 'serif', underline: true, strikethrough: false },
  ] });
  const nextText = 'Titre confirmé';
  const textFormat = labelFormat(nextText, { runs: [{ start: 0, end: 5, bold: true, italic: true, strikethrough: true, color: '#202060' }] });
  const stickyOp = richEdit(sticky, author.snapshot.revision, null, stickyFormat);
  await refused(reader, stickyOp, 'forbidden');
  await refused(author, { ...stickyOp, id: randomUUID() }, 'write_scope_changed', 'op-rich-text', randomUUID());

  send(author, stickyOp);
  const expectedOp = { id: stickyOp.id, kind: 'update', objectId: sticky.id, patch: {} };
  for (const client of [author, reader]) {
    const event = await applied(client, stickyOp);
    assert.equal(event.revision, 1);
    assert.deepEqual(event.op, expectedOp);
    assert.deepEqual(event.textFormat, stickyFormat);
  }
  const legacySticky = await applied(legacy, stickyOp);
  assert.deepEqual(legacySticky.op, expectedOp);
  assert.equal(Object.hasOwn(legacySticky, 'textFormat'), false);

  const textOp = richEdit(text, 1, null, textFormat, { text: nextText });
  send(author, textOp);
  const edited = await applied(author, textOp);
  assert.equal(edited.revision, 2);
  assert.deepEqual(edited.op, { id: textOp.id, kind: 'update', objectId: text.id, patch: { text: nextText } });
  assert.deepEqual(edited.textFormat, textFormat);
  const legacyText = await applied(legacy, textOp);
  assert.deepEqual(legacyText.op, edited.op);
  assert.equal(Object.hasOwn(legacyText, 'textFormat'), false);
  await refused(author, richEdit(sticky, 2, null, stickyFormat), 'rich_text_changed');
  await refused(legacy, operation({ kind: 'update', objectId: text.id, patch: { text: 'Version héritée' } }), 'rich_text_edit_required', 'op');
  const move = operation({ kind: 'update', objectId: sticky.id, patch: { x: 30 } });
  send(legacy, move, 'op');
  assert.equal((await applied(author, move)).revision, 3);

  const before = await f.snapshot(board);
  assert.equal(before.revision, 3);
  assert.equal(before.objects.find(item => item.id === text.id).text, nextText);
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const rows = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND deleted = 0').all(board.id);
    assert.equal(rows.length, 2);
    for (const row of rows) assert.equal(Object.hasOwn(JSON.parse(row.payload), 'textFormat'), false);
  } finally { db.close(); }

  await f.restart();
  const recovered = await f.open(board, f.editor);
  const recoveredLegacy = await f.open(board, f.owner, false);
  const expected = [{ objectId: sticky.id, format: stickyFormat }, { objectId: text.id, format: textFormat }];
  assert.deepEqual(normalizedFormats(recovered.snapshot), normalizedFormats({ textFormats: expected }));
  assert.deepEqual(recoveredLegacy.snapshot.objects, before.objects);
  send(recovered, textOp);
  assert.deepEqual(await acceptedReceipt(recovered, textOp), {
    type: 'ack', opId: textOp.id, revision: 2, richTextTargetCurrent: true,
  });
  await refused(recovered, { ...textOp, textFormat: labelFormat(nextText, { defaults: { family: 'mono' } }) }, 'operation_id_conflict');
  assert.equal((await f.snapshot(board)).revision, 3);
});

test('legacy notes remain editable and an old rich-text draft cannot edit a replaced object', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const sticky = object('sticky', 'Contenu historique');
  const board = await f.importObjects([sticky]);
  const legacy = await f.open(board, f.owner, false);
  const current = await f.open(board, f.owner);
  const rewritten = { ...sticky, text: 'Nouveau texte simple' };
  const oldUpdate = operation({ kind: 'update', objectId: sticky.id, patch: { text: rewritten.text } });
  send(legacy, oldUpdate, 'op');
  assert.equal((await applied(current, oldUpdate)).revision, 1);
  const initialFormat = labelFormat(rewritten.text, { defaults: { family: 'mono' } });
  const unsupported = [labelFormat(rewritten.text, { runs: [{ start: 0, end: 3, link: 'https://example.test/fiche' }] }),
    labelFormat(rewritten.text, { list: [{ start: 0, kind: 'bullet', depth: 1 }] })];
  for (const format of unsupported) await refused(current, richEdit(rewritten, 1, null, format), 'invalid_request');
  assert.equal((await f.snapshot(board)).revision, 1);

  const stale = richEdit(rewritten, 1, null, initialFormat);
  const remove = operation({ kind: 'delete', objectId: rewritten.id });
  send(legacy, remove, 'op');
  assert.equal((await applied(current, remove)).revision, 2);
  const recreate = operation({ kind: 'create', object: rewritten });
  send(legacy, recreate, 'op');
  assert.equal((await applied(current, recreate)).revision, 3);
  await refused(current, stale, 'object_replaced');
  assert.equal((await f.snapshot(board)).revision, 3);
  const valid = richEdit(rewritten, 3, null, initialFormat);
  send(current, valid);
  assert.equal((await applied(current, valid)).revision, 4);
});

test('restoring an enriched deletion after restart binds the preserved format to the new incarnation only', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const sticky = object('sticky', 'Préimage enrichie');
  const board = await f.importObjects([sticky]);
  await f.share(board, f.viewer, 'viewer');
  const author = await f.open(board, f.owner);
  const legacy = await f.open(board, f.owner, false);
  const format = labelFormat(sticky.text, { runs: [{ start: 0, end: 8, family: 'serif', underline: true }] });
  const style = richEdit(sticky, 0, null, format);
  send(author, style);
  assert.equal((await applied(author, style)).revision, 1);
  const pending = richEdit(sticky, 1, format, labelFormat(sticky.text, { defaults: { family: 'mono' } }));
  const removed = operation({ kind: 'delete', objectId: sticky.id });
  send(legacy, removed, 'op');
  for (const client of [author, legacy]) {
    const event = await applied(client, removed);
    assert.equal(event.revision, 2);
    assert.equal(Object.hasOwn(event, 'textFormat'), false);
  }

  await f.restart();
  const current = await f.open(board, f.owner);
  const older = await f.open(board, f.owner, false);
  assert.deepEqual(current.snapshot.objects, []);
  assert.deepEqual(current.snapshot.textFormats, []);
  const history = `${boardPath(board.id)}/history/2`;
  const attempt = { operationId: randomUUID(), draftScope: current.draftScope };
  const denied = await f.call(f.viewer, history, 'POST', attempt);
  assert.equal(denied.status, 403);
  const restored = await f.call(f.owner, history, 'POST', attempt);
  assert.equal(restored.status, 200);
  assert.equal(restored.data.revision, 3);
  assert.equal(Object.hasOwn(restored.data, 'textFormat'), false);
  const restoredOperation = { id: attempt.operationId, kind: 'create', object: sticky };
  assert.deepEqual(restored.data.op, restoredOperation);
  const richPacket = await applied(current, restoredOperation);
  assert.deepEqual(richPacket.op, restoredOperation);
  assert.deepEqual(richPacket.textFormat, format);
  assert.equal(Object.hasOwn(await applied(older, restoredOperation), 'textFormat'), false);
  assert.deepEqual((await f.call(f.owner, history, 'POST', attempt)).data, restored.data);
  send(current, style);
  assert.deepEqual(await acceptedReceipt(current, style), {
    type: 'ack', opId: style.id, revision: 1, richTextTargetCurrent: false,
  });
  await refused(current, pending, 'object_replaced');
  const snapshot = (await f.open(board, f.owner)).snapshot;
  assert.equal(snapshot.revision, 3);
  assert.deepEqual(snapshot.textFormats, [{ objectId: sticky.id, format }]);
});

test('a stale format refusal survives correction and restart, and a downgraded socket cannot edit', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const sticky = object('sticky', 'Demande de recette');
  const board = await f.importObjects([sticky]);
  await f.share(board, f.editor, 'editor');
  const owner = await f.open(board, f.owner);
  const editor = await f.open(board, f.editor);
  const initial = labelFormat(sticky.text, { defaults: { family: 'sans' } });
  const concurrent = labelFormat(sticky.text, { defaults: { family: 'serif' } });
  const intended = labelFormat(sticky.text, { defaults: { family: 'mono' } });
  const initialize = richEdit(sticky, owner.snapshot.revision, null, initial);
  send(owner, initialize);
  const original = await applied(editor, initialize);
  assert.deepEqual(original.textFormat, initial);
  const stale = richEdit(sticky, original.revision, initial, intended);

  const intervene = richEdit(sticky, original.revision, initial, concurrent);
  send(owner, intervene);
  const changed = await applied(editor, intervene);
  assert.deepEqual(changed.textFormat, concurrent);
  await refused(editor, stale, 'rich_text_changed');
  assert.equal((await f.snapshot(board)).revision, changed.revision);

  const correct = richEdit(sticky, changed.revision, concurrent, initial);
  send(owner, correct);
  const restored = await applied(editor, correct);
  assert.deepEqual(restored.textFormat, initial);

  await f.restart();
  const reconnected = await f.open(board, f.editor);
  assert.equal(reconnected.snapshot.revision, restored.revision);
  assert.deepEqual(reconnected.snapshot.textFormats, [{ objectId: sticky.id, format: initial }]);
  // The fresh socket cannot satisfy this assertion from its pre-restart inbox.
  await refused(reconnected, stale, 'rich_text_changed');
  assert.equal((await f.snapshot(board)).revision, restored.revision);
  const retry = { ...stale, id: randomUUID() };
  send(reconnected, retry);
  const committed = await applied(reconnected, retry);
  assert.equal(committed.revision, restored.revision + 1);
  assert.deepEqual(committed.textFormat, intended);

  await f.share(board, f.editor, 'viewer');
  await reconnected.live.next(event => event.type === 'members' && event.draftScope === undefined);
  await refused(reconnected, richEdit(sticky, committed.revision, intended, initial), 'forbidden');
  const confirmed = (await f.open(board, f.owner)).snapshot;
  assert.equal(confirmed.revision, committed.revision);
  assert.deepEqual(confirmed.textFormats, [{ objectId: sticky.id, format: intended }]);
});
