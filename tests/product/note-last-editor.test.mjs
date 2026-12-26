import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createNoteLastEditor, isNoteEditorPatch, noteEditorChanged, noteLastEditorSchema } from '../../server/note-last-editor.mjs';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

function withoutKeys(editors) {
  return editors.map(({ key, ...editor }) => {
    if (editor.kind !== 'anonymous') assert.match(key, /^[A-Za-z0-9_-]{43}$/u);
    else assert.equal(key, undefined);
    return editor;
  });
}

test('Only effective note content or formatting changes identify the last editor', () => {
  const note = { type: 'sticky', text: 'Idée', fill: '#f00' };
  assert.equal(isNoteEditorPatch({ x: 5, locked: true }), false);
  assert.equal(isNoteEditorPatch({ fontSize: null }), true);
  assert.equal(noteEditorChanged(note, { ...note, x: 5, locked: true, color: '#000000', fill: '#FF0000FF' }), false);
  assert.equal(noteEditorChanged(note, { ...note, text: 'Autre idée' }), true);
  assert.equal(noteEditorChanged(note, { ...note, fontSize: 24 }), true);
  assert.equal(isNoteEditorPatch({ shape: 'ellipse' }), true);
  assert.equal(isNoteEditorPatch({ stickySketch: null }), true);
  assert.equal(noteEditorChanged(note, { ...note, shape: 'rounded-rectangle' }), false);
  assert.equal(noteEditorChanged(note, { ...note, shape: 'ellipse' }), true);
  const drawn = { ...note, stickySketch: [[[10, 20], [20, 40]]] };
  assert.equal(noteEditorChanged(note, drawn), true);
  assert.equal(noteEditorChanged(drawn, structuredClone(drawn)), false);
  assert.equal(noteEditorChanged(note, note, true), true);
  assert.equal(noteEditorChanged({ ...note, type: 'shape' }, note), false);
});

test('Latest confirmed editor is private, generation-specific and invalidated by an unobserved write', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE board_objects (
      board_id TEXT NOT NULL, id TEXT NOT NULL, created_revision INTEGER NOT NULL, payload TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(board_id, id)
    ) STRICT, WITHOUT ROWID;
    CREATE TABLE board_operations (board_id TEXT, revision INTEGER, user_id TEXT, payload TEXT, PRIMARY KEY(board_id, revision));
    CREATE TABLE board_visitor_operations (
      board_id TEXT, revision INTEGER, author_id TEXT, object_id TEXT, payload TEXT, PRIMARY KEY(board_id, revision)
    );
    CREATE TABLE board_anonymous_note_attributions (board_id TEXT, object_id TEXT, PRIMARY KEY(board_id, object_id));
    CREATE TABLE private_workshop_anonymous_operations (board_id TEXT, revision INTEGER, PRIMARY KEY(board_id, revision));
  ` + noteLastEditorSchema);
  const ownerId = 'identite-membre-source';
  const visitorId = 'fedcba98-7654-4abc-8765-123456789abc';
  let visibleName = 'Camille';
  const attribution = createNoteLastEditor(db, (boardId, id) => {
    assert.equal(boardId, 'board');
    assert.equal(id, ownerId);
    return visibleName;
  });
  const payload = JSON.stringify({ type: 'sticky' });
  db.prepare('INSERT INTO board_objects(board_id,id,created_revision,payload) VALUES(?,?,?,?)')
    .run('board', 'note', 1, payload);
  const writeMember = db.prepare('INSERT INTO board_operations VALUES(?,?,?,?)');
  const writeVisitor = db.prepare('INSERT INTO board_visitor_operations VALUES(?,?,?,?,?)');
  const patch = (revision, objectPatch, { changed, visitor = false, rich = false, generation = 1, rollback = false } = {}) => {
    db.exec('BEGIN');
    if (changed !== undefined) attribution.remember('board', 'note', generation, revision, changed);
    const operation = { kind: 'update', objectId: 'note', patch: objectPatch,
      ...(rich && (visitor ? { visitorRichText: true } : { richTextHash: 'synthetic-format-marker' })) };
    if (visitor) writeVisitor.run('board', revision, visitorId, 'note', JSON.stringify(operation));
    else writeMember.run('board', revision, ownerId, JSON.stringify(operation));
    db.exec(rollback ? 'ROLLBACK' : 'COMMIT');
  };
  const member = { objectId: 'note', kind: 'member', name: 'Camille' };
  const guest = { objectId: 'note', kind: 'visitor', name: 'Visiteur FEDCBA98' };
  const anonymous = { objectId: 'note', kind: 'anonymous' };
  writeMember.run('board', 1, ownerId, JSON.stringify({ kind: 'create', object: { id: 'note', type: 'sticky' } }));
  assert.deepEqual(attribution.read('board', 1), []);
  assert.throws(() => attribution.remember('board', 'note', 1, 2, true), /transaction SQLite/u);

  patch(2, { text: 'Révisé' }, { changed: true });
  const first = attribution.read('board', 2);
  assert.deepEqual(withoutKeys(first), [member]);
  patch(3, { text: 'Révisé' }, { visitor: true, changed: false });
  patch(4, { x: 100 }, { visitor: true });
  assert.deepEqual(attribution.read('board', 4), first);
  visibleName = undefined;
  assert.deepEqual(attribution.read('board', 4), []);
  visibleName = 'Camille';
  patch(5, {}, { visitor: true, rich: true, changed: true, rollback: true });
  assert.deepEqual(attribution.read('board', 5), first);
  patch(5, {}, { visitor: true, rich: true, changed: true });
  assert.deepEqual(withoutKeys(attribution.read('board', 5)), [guest]);
  patch(6, { text: 'Intermédiaire' });
  patch(7, { text: 'Révisé' });
  patch(8, { text: 'Révisé' }, { changed: false });
  assert.deepEqual(attribution.read('board', 8), []);
  patch(9, { fontSize: 24 }, { changed: true });
  assert.deepEqual(attribution.read('board', 9), first);

  const writePayload = db.prepare("UPDATE board_objects SET payload = ? WHERE board_id = 'board' AND id = 'note'");
  writePayload.run(JSON.stringify({ type: 'sticky', shape: 'rounded-rectangle' }));
  assert.deepEqual(attribution.read('board', 9), first);
  writePayload.run(JSON.stringify({ type: 'sticky', shape: 'ellipse' }));
  assert.deepEqual(attribution.read('board', 9), []);
  const drawn = { type: 'sticky', shape: 'ellipse', stickySketch: [[[50, 100]]] };
  writePayload.run(JSON.stringify(drawn));
  patch(10, { stickySketch: drawn.stickySketch }, { changed: true });
  writePayload.run(JSON.stringify(structuredClone(drawn)));
  assert.deepEqual(attribution.read('board', 10), first);
  writePayload.run(JSON.stringify({ type: 'sticky', shape: 'ellipse' }));
  assert.deepEqual(attribution.read('board', 10), []);

  db.exec("UPDATE board_objects SET created_revision = 11 WHERE board_id = 'board' AND id = 'note'");
  assert.deepEqual(attribution.read('board', 11), []);
  db.exec("INSERT INTO board_anonymous_note_attributions VALUES('board','note')");
  patch(12, { fill: '#ff0000' }, { changed: true, generation: 11 });
  assert.deepEqual(attribution.read('board', 12), [anonymous]);
  db.exec("UPDATE board_objects SET created_revision = 13 WHERE board_id = 'board' AND id = 'note'");
  assert.deepEqual(attribution.read('board', 13), [anonymous]);
  db.exec("UPDATE board_objects SET deleted = 1 WHERE board_id = 'board' AND id = 'note'");
  assert.deepEqual(attribution.read('board', 14), []);
});

test('Board members see confirmed note edits through a pinned private read and anonymous notes stay anonymous', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: false, staticDir: null });
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, viewer, outsider] = await Promise.all(['Aude', 'Jo', 'Dominique', 'Noor'].map(name => account(app.url, name)));
  async function request(actor, path, status, { pin = actor?.id, method = 'GET', body } = {}) {
    const response = await fetch(app.url + path, { method, signal: AbortSignal.timeout(4_000),
      headers: { Origin: app.url, ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }),
        ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
    const data = await response.json();
    assert.equal(response.status, status, data.code);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return data;
  }
  const note = { id: 'legacy-note', type: 'sticky', text: 'Historique importé', x: 0, y: 0, w: 140, h: 140 };
  const lifecycleNote = { ...note, id: 'lifecycle-note', x: 550, text: 'Post-it à remplacer' };
  const { board: { id } } = await request(owner, '/api/boards/import', 201, { method: 'POST', body: { name: 'Recherche', objects: [note, lifecycleNote] } });
  const board = `/api/boards/${id}`;
  const endpoint = `${board}/note-last-editors`;
  const information = (id, observed) => endpoint + '/' + id + '?observedRevision=' + observed;
  const share = (member, role) => request(owner, `${board}/share`, 200, { method: 'POST', body: { email: member.email, role } });
  await share(editor, 'editor');
  await share(viewer, 'viewer');
  async function connect(actor) {
    const live = connectBoard(app.url, id, actor.cookie, [['account', actor.id], ['richText', '1'], ['noteEditors', '1']]);
    sockets.push(live);
    await live.open;
    const { draftScope, revision, noteEditorBadges } = await live.next(event => event.type === 'snapshot');
    return { live, draftScope, revision, noteEditorBadges };
  }
  async function edit(client, objectId, patch, rich = false) {
    const op = { id: randomUUID(), kind: 'update', objectId, patch, ...(rich && rich) };
    client.live.send({ type: rich ? 'op-rich-text' : 'op', op, draftScope: client.draftScope });
    const message = await client.live.next(event => event.opId === op.id || event.op?.id === op.id);
    assert.equal(message.type, 'op', message.message ?? message.code);
    return message.revision;
  }
  const own = await connect(owner);
  const editing = await connect(editor);
  const observing = await connect(viewer);
  assert.equal(observing.noteEditorBadges, false);
  assert.deepEqual(await request(viewer, endpoint, 200), { revision: own.revision, editors: [] });
  const initialInformation = information(note.id, own.revision);
  assert.deepEqual(await request(viewer, initialInformation, 200), { revision: own.revision,
    note: { id: note.id, type: 'sticky', text: note.text }, editor: null });
  await request(viewer, endpoint + '/' + note.id, 400);
  await request(viewer, initialInformation + '&observedRevision=0', 400);
  await request(null, initialInformation, 401);
  await request(outsider, initialInformation, 404);
  await request(viewer, initialInformation, 403, { pin: owner.id });
  await request(viewer, initialInformation, 403, { pin: '' });
  await request(null, endpoint, 401);
  await request(outsider, endpoint, 404);
  await request(viewer, endpoint, 403, { pin: owner.id });
  await request(viewer, endpoint, 403, { pin: '' });
  const first = await edit(editing, note.id, { text: 'Un texte saisi' });
  await edit(own, note.id, { x: 200 });
  const same = await edit(own, note.id, { text: 'Un texte saisi' });
  const previous = await request(viewer, endpoint, 200);
  assert.equal(previous.revision, same);
  assert.deepEqual(withoutKeys(previous.editors), [{ objectId: note.id, kind: 'member', name: 'Jo' }]);
  assert.equal(JSON.stringify(previous).includes(editor.id), false);
  const currentInformation = await request(viewer, initialInformation, 200);
  assert.deepEqual(currentInformation, { revision: same, note: { id: note.id, type: 'sticky', text: 'Un texte saisi' }, editor: previous.editors[0] });
  const format = { version: 1, label: { basis: 'Un texte saisi', runs: [{ start: 0, end: 2, bold: true }] } };
  const formatted = await edit(own, note.id, {}, { observedRevision: first, expectedText: 'Un texte saisi', expectedTextFormat: null, textFormat: format });
  assert.deepEqual(withoutKeys((await request(viewer, endpoint, 200)).editors), [{ objectId: note.id, kind: 'member', name: 'Aude' }]);

  const workshop = (actor, body) => request(actor, `${board}/private-workshop`, 200, { method: 'POST', body });
  const { round: { id: roundId } } = await workshop(owner, { action: 'start', anonymous: true, allowOthersToClose: false });
  await workshop(editor, { action: 'save-note', roundId, noteId: randomUUID(), text: 'Proposition privée', x: 380, y: 210 });
  await request(viewer, initialInformation, 409);
  assert.deepEqual(withoutKeys((await request(viewer, endpoint, 200)).editors), [{ objectId: note.id, kind: 'member', name: 'Aude' }]);
  await workshop(owner, { action: 'close', roundId });
  const scene = await request(viewer, board, 200);
  const anonymous = scene.objects.find(object => object.text === 'Proposition privée');
  assert.ok(anonymous?.id);
  const finalRevision = await edit(editing, anonymous.id, { text: 'Proposition anonyme ajustée' });
  assert.ok(finalRevision > formatted);
  const final = await request(viewer, endpoint, 200);
  assert.deepEqual(final.editors.find(entry => entry.objectId === anonymous.id), { objectId: anonymous.id, kind: 'anonymous' });
  assert.deepEqual(await request(viewer, information(anonymous.id, finalRevision), 200), { revision: finalRevision,
    note: { id: anonymous.id, type: 'sticky', text: 'Proposition anonyme ajustée' }, editor: { objectId: anonymous.id, kind: 'anonymous' } });
  // Les clés sont des empreintes tirées au hasard : elles peuvent contenir ces deux lettres.
  assert.equal(JSON.stringify({ ...final, editors: withoutKeys(final.editors) }).includes('Jo'), false);
  assert.equal(JSON.stringify(scene).includes('noteLastEditor'), false);
  const badge = (actor, status, ids, show = true) => request(actor, endpoint, status, { method: 'PUT',
    body: { ids, show, observedRevision: finalRevision, draftScope: own.draftScope } });
  await badge(viewer, 403, [anonymous.id]);
  await badge(owner, 409, [note.id, 'missing']);
  const badgesOnly = `${endpoint}?badges=1`;
  assert.deepEqual(await request(viewer, badgesOnly, 200), { revision: finalRevision, editors: [] });
  assert.deepEqual(await badge(owner, 200, [note.id, anonymous.id]), { hasBadges: true });
  assert.deepEqual(await observing.live.next(event => event.type === 'note-editor-badges-changed' && event.hasBadges === true),
    { type: 'note-editor-badges-changed', hasBadges: true });
  const visible = await request(viewer, badgesOnly, 200);
  assert.equal(visible.revision, finalRevision);
  assert.deepEqual(withoutKeys(visible.editors).sort((a, b) => a.kind.localeCompare(b.kind)), [
    { objectId: anonymous.id, kind: 'anonymous', badge: true },
    { objectId: note.id, kind: 'member', name: 'Aude', badge: true },
  ]);
  assert.deepEqual(await badge(owner, 200, [note.id, anonymous.id], false), { hasBadges: false });
  assert.deepEqual(await observing.live.next(event => event.type === 'note-editor-badges-changed' && event.hasBadges === false),
    { type: 'note-editor-badges-changed', hasBadges: false });
  assert.deepEqual(await request(viewer, badgesOnly, 200), { revision: finalRevision, editors: [] });
  const lifecycleInformation = information(lifecycleNote.id, finalRevision);
  const removed = { id: randomUUID(), kind: 'delete', objectId: lifecycleNote.id };
  own.live.send({ type: 'op', op: removed, draftScope: own.draftScope });
  const deletion = await own.live.next(event => event.op?.id === removed.id || event.opId === removed.id);
  assert.equal(deletion.type, 'op', deletion.code);
  await request(viewer, lifecycleInformation, 409);
  const recreated = { id: randomUUID(), kind: 'create', object: { ...lifecycleNote, text: 'Nouvelle incarnation' } };
  own.live.send({ type: 'op', op: recreated, draftScope: own.draftScope });
  const recreation = await own.live.next(event => event.op?.id === recreated.id || event.opId === recreated.id);
  assert.equal(recreation.type, 'op', recreation.code);
  await request(viewer, lifecycleInformation, 409);
  assert.deepEqual(await request(viewer, information(lifecycleNote.id, recreation.revision), 200), { revision: recreation.revision,
    note: { id: lifecycleNote.id, type: 'sticky', text: 'Nouvelle incarnation' }, editor: null });
  await request(owner, `${board}/share?email=${encodeURIComponent(viewer.email)}`, 200, { method: 'DELETE' });
  await request(viewer, endpoint, 404);
  await request(viewer, initialInformation, 404);
});
