import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const label = (type, text) => ({ id: randomUUID(), type, text, x: 0, y: 0, w: 188, h: 160 });
const format = (basis, fields) => ({ version: 1, label: { basis, ...fields } });
const lines = [
  { start: 0, kind: 'ordered', depth: 1 },
  { start: 3, kind: 'bullet', depth: 2 },
  { start: 5, kind: 'ordered', depth: 3 },
  { start: 11, kind: 'ordered', depth: 3, continuation: true },
  { start: 15, kind: 'ordered', depth: 1 },
];
const text = 'e\u0301\nb\n👩‍💻\ndé\n\nf';
const styles = { defaults: { family: 'serif' }, runs: [{ start: 0, end: 2, underline: true }] };
const richCapability = { version: 1, labelTypes: ['sticky', 'text'] };
const styleQuery = [['richText', '1']];
const listQuery = [...styleQuery, ['richTextLists', '1']];
const route = id => `/api/boards/${id}`;

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = new Set();
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  let app = await start();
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
  const owner = await account(app.url, 'Nora');
  const call = (path, method = 'GET', body, headers) => request(app.url, path, { cookie: owner.cookie, method, body, headers });

  async function importBoard(objects) {
    const result = await call('/api/boards/import', 'POST', { name: 'Listes de recette', objects });
    assert.equal(result.status, 201);
    return result.data.board;
  }

  async function open(board, query, pinned = true) {
    const live = connectBoard(app.url, board.id, owner.cookie, [...(pinned ? [['account', owner.id]] : []), ...query]);
    sockets.add(live);
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    return { live, snapshot };
  }
  return { database, owner, call, open, importBoard, async restart() { await stop(); app = await start(); } };
}

function richEdit(target, observedRevision, expectedTextFormat, textFormat, patch = {}) {
  return { id: randomUUID(), kind: 'update', objectId: target.id, observedRevision, expectedText: target.text,
    expectedTextFormat, patch, textFormat };
}
function send(client, op, type = 'op-rich-text') {
  client.live.send({ type, draftScope: client.snapshot.draftScope, op });
}
function applied(client, op) {
  return client.live.next(event => event.type === 'op' && event.op.id === op.id);
}
async function refused(client, op, code, type = 'op-rich-text') {
  send(client, op, type);
  const event = await client.live.next(message => message.type === 'error' && message.opId === op.id);
  assert.equal(event.code, code);
}
const archiveFormats = entries => new Map(entries.map(({ objectId, format: saved }) => [objectId, saved]));

test('pinned list editors preserve three levels, continuation and canonical text across projections, restart and native import', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const sticky = label('sticky', text);
  const free = label('text', 'Titre initial');
  const board = await f.importBoard([sticky, free]);
  const author = await f.open(board, listQuery);
  const previous = await f.open(board, styleQuery);
  const unpinned = await f.open(board, listQuery, false);
  const duplicate = await f.open(board, [...listQuery, ['richTextLists', '1']]);
  assert.deepEqual(author.snapshot.richText, { ...richCapability, lists: true });
  assert.deepEqual(previous.snapshot.richText, richCapability);
  assert.deepEqual(duplicate.snapshot.richText, richCapability);
  assert.equal(unpinned.snapshot.richText, undefined);
  assert.equal(Object.hasOwn(unpinned.snapshot, 'textFormats'), false);

  const mixed = format(text, { ...styles, list: lines });
  const projected = format(text, styles);
  const listOnly = format(text, { list: lines });
  const applySticky = richEdit(sticky, 0, null, mixed);
  await refused(previous, { ...applySticky, id: randomUUID() }, 'invalid_request');
  await refused(duplicate, { ...applySticky, id: randomUUID() }, 'invalid_request');
  send(author, applySticky);
  const committed = await applied(author, applySticky);
  assert.deepEqual(committed.textFormat, mixed);
  assert.deepEqual(committed.op, { id: applySticky.id, kind: 'update', objectId: sticky.id, patch: {} });
  assert.deepEqual((await applied(previous, applySticky)).textFormat, projected);
  assert.equal(Object.hasOwn(await applied(unpinned, applySticky), 'textFormat'), false);

  const applyFree = richEdit(free, committed.revision, null, listOnly, { text });
  send(author, applyFree);
  const second = await applied(author, applyFree);
  assert.deepEqual(second.textFormat, listOnly);
  const simpleFallback = await applied(previous, applyFree);
  assert.deepEqual(simpleFallback.op.patch, { text });
  assert.equal(simpleFallback.textFormat, null);

  const incompatible = richEdit(sticky, second.revision, projected, null);
  await refused(previous, incompatible, 'rich_text_list_required');
  await refused(previous, { id: randomUUID(), kind: 'update', objectId: sticky.id, patch: { text: 'Nouveau libellé' } },
    'rich_text_edit_required', 'op');
  await refused(author, richEdit(sticky, second.revision, projected, null), 'rich_text_changed');
  const move = { id: randomUUID(), kind: 'update', objectId: sticky.id, patch: { x: 42 } };
  send(previous, move, 'op');
  const moved = await applied(author, move);
  assert.equal(moved.revision, second.revision + 1);
  assert.equal(Object.hasOwn(moved, 'textFormat'), false);

  await f.restart();
  const reopened = await f.open(board, listQuery);
  const older = await f.open(board, styleQuery);
  const expected = new Map([[sticky.id, mixed], [free.id, listOnly]]);
  assert.deepEqual(archiveFormats(reopened.snapshot.textFormats), expected);
  assert.deepEqual(older.snapshot.textFormats, [{ objectId: sticky.id, format: projected }]);
  assert.equal(older.snapshot.objects.find(object => object.id === free.id).text, text);
  assert.equal(older.snapshot.objects.find(object => object.id === sticky.id).x, 42);

  const headers = { 'X-Canevif-Account': f.owner.id, 'X-Canevif-Native-Archive-Version': '2' };
  const archive = await f.call(`${route(board.id)}/native-archive`, 'GET', undefined, headers);
  assert.equal(archive.status, 200);
  const { archiveVersion, ...scene } = archive.data;
  assert.equal(archiveVersion, 2);
  assert.deepEqual(archiveFormats(scene.textFormats), expected);
  const input = { format: 'canevif-board', version: 2, name: 'Copie avec listes', scene, importId: randomUUID() };
  const imported = await f.call('/api/boards/import', 'POST', input, headers);
  assert.equal(imported.status, 201);
  const copy = imported.data.board;
  assert.equal((await f.call('/api/boards/import', 'POST', {
    ...input, scene: { ...scene, textFormats: [...scene.textFormats].reverse() },
  }, headers)).data.board.id, copy.id);
  assert.deepEqual(archiveFormats((await f.open(copy, listQuery)).snapshot.textFormats), expected);

  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const rows = db.prepare(`SELECT o.payload, r.format, r.created_revision FROM board_objects o JOIN board_rich_text r
      ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision WHERE o.board_id = ?`).all(copy.id);
    assert.equal(rows.length, 2);
    for (const row of rows) {
      const object = JSON.parse(row.payload);
      assert.equal(object.text, text);
      assert.equal(Object.hasOwn(object, 'textFormat'), false);
      assert.ok(row.created_revision < 0);
      assert.deepEqual(JSON.parse(row.format), expected.get(object.id));
    }
  } finally { db.close(); }

  const removeList = richEdit(sticky, moved.revision, mixed, projected);
  send(reopened, removeList);
  const cleared = await applied(reopened, removeList);
  assert.deepEqual(cleared.textFormat, projected);
  assert.equal(cleared.revision, moved.revision + 1);
  await refused(older, incompatible, 'rich_text_list_required');
  const afterClear = await f.open(board, listQuery);
  assert.equal(afterClear.snapshot.revision, cleared.revision);
  assert.deepEqual(archiveFormats(afterClear.snapshot.textFormats), new Map([[sticky.id, projected], [free.id, listOnly]]));
});

test('a negotiated list write rejects invalid structure, Unicode boundaries and links atomically', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const note = label('sticky', text);
  const board = await f.importBoard([note]);
  const author = await f.open(board, listQuery);
  const original = format(text, { ...styles, list: lines });
  const initial = richEdit(note, 0, null, original);
  send(author, initial);
  const first = await author.live.next(event => (event.type === 'op' && event.op.id === initial.id)
    || (event.type === 'error' && event.opId === initial.id));
  assert.equal(first.type, 'op', first.message);
  const { revision } = first;
  const malformed = [
    { list: [{ ...lines[0], depth: 2 }] },
    { list: [lines[0], { ...lines[1], depth: 4 }] },
    { list: [lines[0], { ...lines[1], continuation: true }] },
    { list: [{ ...lines[0], start: 1 }] },
    { list: lines, runs: [{ start: 0, end: 1, bold: true }] },
    { list: lines, runs: [{ start: 0, end: 2, link: 'https://example.test/fiche' }] },
  ];
  for (const candidate of malformed) {
    await refused(author, richEdit(note, revision, original, format(text, candidate)), 'invalid_request');
  }
  const invalidText = 'a\ud800';
  const invalidUnicode = format(invalidText, { list: [lines[0]] });
  await refused(author, richEdit(note, revision, original, invalidUnicode, { text: invalidText }), 'invalid_request');
  const { snapshot } = await f.open(board, listQuery);
  assert.equal(snapshot.revision, revision);
  assert.deepEqual(snapshot.objects, [note]);
  assert.deepEqual(snapshot.textFormats, [{ objectId: note.id, format: original }]);
});
