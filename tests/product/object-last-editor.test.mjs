import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';
import { createNoteLastEditor, noteLastEditorSchema } from '../../server/note-last-editor.mjs';

const previousServer = process.env.CANEVIF_OBJECT_EDITOR_PREVIOUS;

async function run(t, compatibility = false) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: false, staticDir: null });
  const sockets = [];
  let previous;
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await previous?.close(); await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, reader] = await Promise.all(['Lou', 'Jo', 'Sami'].map(name => account(app.url, name)));
  async function call(actor, path, status, { method = 'GET', body, url = app.url, pin = actor?.id } = {}) {
    const response = await request(url, path, { method, cookie: actor?.cookie, body, headers: { Origin: url, ...(pin && { 'X-Canevif-Account': pin }) } });
    assert.equal(response.status, status, JSON.stringify(response.data));
    return response.data;
  }
  const item = (id, type, x) => ({ id, type, text: id, x, y: 0, w: 140, h: 140 });
  const p = item('paragraph', 'text', 0);
  const rect = item('rectangle', 'rect', 200);
  const ellipse = item('ellipse', 'ellipse', 400);
  const note = item('sticky', 'sticky', 600);
  const imported = item('imported', 'text', 800);
  const { board: { id } } = await call(owner, '/api/boards/import', 201, { method: 'POST', body: { name: 'Search', objects: [p, rect, ellipse, note, imported] } });
  const board = `/api/boards/${id}`;
  const endpoint = `${board}/note-last-editors`;
  const extended = `${endpoint}?objects=1`;
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    await call(owner, `${board}/share`, 200, { method: 'POST', body: { email: member.email, role } });
  }
  async function connect(actor, url = app.url, native = true) {
    const live = connectBoard(url, id, actor.cookie, [['account', actor.id], ['noteEditors', '1'], ['richText', '1'],
      ...(native ? [['nativeObjectEditors', '1'], ['nativeObjectInformation', '1']] : [])]);
    sockets.push(live);
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    return { live, snapshot };
  }
  const own = await connect(owner);
  const editing = await connect(editor);
  const legacyView = await connect(reader, app.url, false);
  assert.equal(own.snapshot.nativeObjectEditors, true);
  assert.equal(legacyView.snapshot.nativeObjectEditors, undefined);
  assert.equal(own.snapshot.nativeObjectInformation, true);
  assert.equal(legacyView.snapshot.nativeObjectInformation, undefined);
  async function update(client, objectId, patch) {
    const op = { id: randomUUID(), kind: 'update', objectId, patch };
    client.live.send({ type: 'op', op, draftScope: client.snapshot.draftScope });
    assert.equal((await client.live.next(event => event.opId === op.id || event.op?.id === op.id)).type, 'op');
  }
  async function names(url = app.url, path = extended) {
    const result = await call(reader, path, 200, { url });
    if (path === extended) assert.equal(result.nativeObjects, true);
    assert.equal(JSON.stringify(result).includes(editor.id), false);
    return Object.fromEntries(result.editors.map(({ objectId, kind, name }) => [objectId, name ?? kind]));
  }
  async function convert(actor, objectId, target, url = app.url, previousId) {
    const scene = await call(actor, board, 200, { url });
    return call(actor, `${board}/object-conversion/${objectId}`, 201, { url, method: 'POST', body: {
      requestId: randomUUID(), draftScope: scene.draftScope, observedRevision: scene.revision,
      currentObject: scene.objects.find(object => object.id === objectId), currentFormat: null, target, ...(previousId && { previousId }),
    } });
  }
  const infoPath = (objectId, revision) => `${endpoint}/${objectId}?observedRevision=${revision}&objects=1`;
  assert.deepEqual(await names(), {});
  const initial = await call(reader, board, 200);
  const unknown = await call(reader, infoPath(p.id, initial.revision), 200);
  assert.deepEqual(unknown, { scope: 'native-object-information-v1', revision: initial.revision,
    object: { id: p.id, type: 'text', text: p.text }, editor: null });
  await call(reader, infoPath(p.id, initial.revision), 403, { pin: owner.id });
  await call(reader, infoPath(p.id, initial.revision + 1), 409);
  await call(reader, infoPath(note.id, initial.revision), 409);
  await call(undefined, infoPath(p.id, initial.revision), 401);
  await call(reader, extended, 403, { pin: owner.id });
  await update(editing, p.id, { text: 'Edited paragraph' });
  await update(editing, rect.id, { fill: '#ff0000' });
  await update(own, ellipse.id, { stroke: '#112233' });
  await update(editing, note.id, { text: 'Edited note' });
  await update(own, p.id, { x: 20 });
  await update(own, rect.id, { fill: '#F00' });
  const expected = { [p.id]: 'Jo', [rect.id]: 'Jo', [ellipse.id]: 'Lou', [note.id]: 'Jo' };
  assert.deepEqual(await names(), expected);
  const observed = (await call(reader, board, 200)).revision;
  for (const [object, text, author] of [[p, 'Edited paragraph', 'Jo'], [rect, rect.text, 'Jo'], [ellipse, ellipse.text, 'Lou']]) {
    const info = await call(reader, infoPath(object.id, observed), 200);
    assert.deepEqual(info.object, { id: object.id, type: object.type, text });
    assert.equal(info.editor.objectId, object.id);
    assert.equal(info.editor.name, author);
    assert.equal(info.scope, 'native-object-information-v1');
  }
  const db = new DatabaseSync(database.path, { readOnly: true });
  try {
    const proof = db.prepare(`SELECT object.created_revision AS created, proof.generation AS scoped
      FROM board_objects object JOIN board_note_last_editor_proofs proof ON proof.board_id = object.board_id AND proof.object_id = object.id
      WHERE object.board_id = ? AND object.id = ?`).get(id, p.id);
    assert.ok(proof.created < 0);
    assert.equal(proof.scoped, -proof.created - 1);
  } finally { db.close(); }
  assert.deepEqual(await names(app.url, endpoint), { [note.id]: 'Jo' });
  const current = await call(owner, board, 200);
  const rich = { id: randomUUID(), kind: 'update', objectId: imported.id, patch: {}, observedRevision: current.revision,
    expectedText: imported.text, expectedTextFormat: null,
    textFormat: { version: 1, label: { basis: imported.text, runs: [{ start: 0, end: 3, bold: true }] } } };
  own.live.send({ type: 'op-rich-text', draftScope: own.snapshot.draftScope, op: rich });
  assert.equal((await own.live.next(event => event.opId === rich.id || event.op?.id === rich.id)).type, 'op');
  assert.equal((await names())[imported.id], 'Lou');
  const firstConversion = await convert(owner, note.id, 'text');
  assert.equal((await names())[note.id], undefined);
  await update(own, note.id, { text: 'Edited note' });
  await convert(owner, note.id, 'sticky', app.url, firstConversion.receipt.requestId);
  assert.equal((await names())[note.id], 'Jo');
  if (compatibility) {
    const { createCanevifServer } = await import(pathToFileURL(previousServer).href);
    const old = createCanevifServer({ dbPath: database.path, secureCookies: false, staticDir: null, authRateLimit: false });
    old.server.listen(0, '127.0.0.1');
    await once(old.server, 'listening');
    previous = { url: `http://127.0.0.1:${old.server.address().port}`, close: old.close };
    assert.deepEqual(await names(previous.url, endpoint), { [note.id]: 'Jo' });
    await call(reader, extended, 404, { url: previous.url });
    const oldWriter = await connect(owner, previous.url);
    assert.equal(oldWriter.snapshot.nativeObjectEditors, undefined);
    assert.equal(oldWriter.snapshot.nativeObjectInformation, undefined);
    await call(reader, infoPath(p.id, observed), 400, { url: previous.url });
    await update(oldWriter, rect.id, { fill: '#00ff00' });
    assert.equal((await names())[rect.id], undefined);
    await update(own, rect.id, { fill: '#00ff00' });
    assert.equal((await names())[rect.id], undefined);
    await update(own, rect.id, { fill: '#0000ff' });
    assert.equal((await names())[rect.id], 'Lou');
    const converted = await convert(owner, p.id, 'sticky', previous.url);
    await call(reader, infoPath(p.id, observed), 409);
    assert.deepEqual(await names(previous.url, endpoint), { [note.id]: 'Jo' });
    assert.equal((await names())[p.id], undefined);
    await convert(owner, p.id, 'text', previous.url, converted.receipt.requestId);
    assert.equal((await names())[p.id], undefined);
    await update(editing, p.id, { text: 'New paragraph' });
    assert.equal((await names())[p.id], 'Jo');
  }
  const { round: { id: roundId } } = await call(owner, `${board}/private-workshop`, 200, { method: 'POST', body: { action: 'start', anonymous: true, allowOthersToClose: false } });
  await call(editor, `${board}/private-workshop`, 200, { method: 'POST', body: { action: 'save-note', roundId, noteId: randomUUID(), text: 'Anonymous', x: 0, y: 400 } });
  await call(reader, extended, 409);
  await call(reader, infoPath(p.id, observed), 409);
  await call(owner, `${board}/private-workshop`, 200, { method: 'POST', body: { action: 'close', roundId } });
  const scene = await call(reader, board, 200);
  const anonymous = scene.objects.find(object => object.text === 'Anonymous');
  assert.ok(anonymous);
  await convert(owner, anonymous.id, 'text');
  await update(editing, anonymous.id, { text: 'Anonymous revised' });
  assert.equal((await names())[anonymous.id], 'anonymous');
  const finalRevision = (await call(reader, board, 200)).revision;
  const anonymousInfo = await call(reader, infoPath(anonymous.id, finalRevision), 200);
  assert.equal(anonymousInfo.editor.kind, 'anonymous');
  assert.equal(anonymousInfo.editor.name, undefined);
  await call(owner, `${board}/share?email=${encodeURIComponent(editor.email)}`, 200, { method: 'DELETE' });
  assert.equal((await names())[p.id], undefined);
  assert.equal((await names())[note.id], undefined);
  assert.equal((await names())[anonymous.id], 'anonymous');
  await call(editor, extended, 404);
  await call(editor, infoPath(p.id, finalRevision), 404);
  const far = item('far', 'text', 7900);
  const hidden = item('hidden', 'rect', 0);
  const { board: { id: anotherId } } = await call(owner, '/api/boards/import', 201, { method: 'POST', body: { name: 'Bounds', objects: [far, { ...hidden, opacity: 0 }] } });
  const another = `/api/boards/${anotherId}`;
  const state = await call(owner, another, 200);
  await call(owner, `${another}/appearance/canvas-bounds`, 200, { method: 'PATCH', body: { expectedVersion: 0, bounds: { width: 12000, height: 6000 }, draftScope: state.draftScope } });
  const revision = (await call(owner, another, 200)).revision;
  for (const object of [far, hidden]) await call(owner, `${another}/note-last-editors/${object.id}?observedRevision=${revision}&objects=1`, 409);
}

test('Native and sticky editors identify effective content, preserve anonymity and forget removed members', t => run(t));
test('Historical server edits and conversions invalidate native evidence without polluting sticky attribution', {
  skip: previousServer ? false : 'Set CANEVIF_OBJECT_EDITOR_PREVIOUS to server/index.mjs of the exact predecessor.',
}, t => run(t, true));


test('Native generation zero differs from historical note evidence', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE board_objects(board_id TEXT NOT NULL, id TEXT NOT NULL, created_revision INTEGER NOT NULL,
    payload TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(board_id,id));
    CREATE TABLE board_operations(board_id TEXT, revision INTEGER, user_id TEXT, payload TEXT);
    CREATE TABLE board_visitor_operations(board_id TEXT, revision INTEGER, author_id TEXT, object_id TEXT, payload TEXT);
    CREATE TABLE board_anonymous_note_attributions(board_id TEXT, object_id TEXT);
    CREATE TABLE private_workshop_anonymous_operations(board_id TEXT, revision INTEGER);` + noteLastEditorSchema);
  db.prepare('INSERT INTO board_objects(board_id,id,created_revision,payload) VALUES(?,?,?,?)').run('board', 'item', 0, '{"type":"text"}');
  const proof = createNoteLastEditor(db, () => 'Lou');
  db.exec('BEGIN');
  proof.rememberNative('board', 'item', 0, 1, true);
  db.prepare('INSERT INTO board_operations VALUES(?,?,?,?)').run('board', 1, 'user', '{"kind":"update","objectId":"item","patch":{"text":"Changed"}}');
  db.exec('COMMIT');
  assert.equal(db.prepare('SELECT generation FROM board_note_last_editor_proofs').get().generation, -1);
  assert.equal(proof.read('board', 1, false, undefined, true)[0].name, 'Lou');
  db.exec('BEGIN');
  db.prepare('UPDATE board_objects SET payload = ?').run('{"type":"sticky"}');
  proof.remember('board', 'item', 0, 2, false);
  db.exec('COMMIT');
  assert.deepEqual(proof.read('board', 2), []);
});
