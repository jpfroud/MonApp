import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { presenterNoteTextLimit } from '../../server/presenter-notes.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const emptyNote = frameRevision => ({ text: null, version: null, frameRevision });
const change = ({ frameRevision, version }, text) => ({ frameRevision, expectedVersion: version, text });
const frameObject = () => ({ id: randomUUID(), type: 'frame', x: 10, y: 10, w: 420, h: 260, text: 'Zone visible' });

async function fixture(t, roles = [], objects = [frameObject()]) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, ...members] = await Promise.all(['Camille', ...roles].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });
  const created = await call(owner, '/api/boards/import', 'POST', { name: 'Présentation d’équipe', objects });
  assert.equal(created.status, 201);
  const { board } = created.data;
  const path = `/api/boards/${board.id}`;
  const notePath = (id, base = path) => `${base}/presenter-notes/${id}`;
  const grant = (user, role) => call(owner, `${path}/share`, 'POST', { email: user.email, role });
  const callNote = async (user, target, { expectedAccount = user?.id, body } = {}) => {
    const headers = new Headers();
    if (user) headers.set('Cookie', user.cookie);
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    if (expectedAccount != null) headers.set('X-Canevif-Account', expectedAccount);
    const response = await fetch(`${app.url}${target}`, {
      method: body === undefined ? 'GET' : 'PUT', headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json(), cacheControl: response.headers.get('cache-control') };
  };
  const read = (user, id = objects[0].id) => callNote(user, notePath(id));
  const save = (user, input, id = objects[0].id) => callNote(user, notePath(id), { body: input });
  const open = async user => {
    const socket = connectBoard(app.url, board.id, user.cookie);
    await socket.open;
    await socket.next(message => message.type === 'snapshot');
    return socket;
  };
  return { database, owner, members, board, path, notePath, call, callNote, grant, read, save, open,
    async restart() { await app.close(); app = await startServer(database.path); },
    url: () => app.url,
  };
}

test('current members see only their own notes, independent of board snapshots, live messages, search and copies', async t => {
  const frame = frameObject();
  const sticky = { ...frame, type: 'sticky', id: randomUUID(), text: 'Objet public' };
  const { owner, members: [reader, commenter, outsider], path, notePath, call, callNote, grant, read, save, open, url } =
    await fixture(t, ['Sara', 'Noémie', 'Thierry'], [frame, sticky]);
  assert.equal((await grant(reader, 'viewer')).status, 200);
  assert.equal((await grant(commenter, 'commenter')).status, 200);
  assert.equal((await read(null)).status, 401);
  assert.equal((await read(outsider)).status, 404);
  assert.equal((await save(outsider, change(emptyNote(-2), 'Interdit'))).status, 404);
  for (const id of [sticky.id, randomUUID()]) {
    assert.equal((await read(owner, id)).data.code, 'presenter_frame_not_found');
  }

  const viewerNote = await read(reader);
  assert.equal(viewerNote.cacheControl, 'no-store');
  assert.deepEqual(viewerNote.data, { note: emptyNote(-2) });
  const before = (await call(owner, path)).data;
  const author = await open(owner);
  const observer = await open(reader);
  const events = [];
  for (const connection of [author, observer]) connection.socket.on('message', raw => events.push(JSON.parse(raw)));

  const secrets = ['Astragale\nCadrage à partager oralement', 'Isatis\n\tUne note de lectrice', 'Tanaisie'];
  for (const [index, user] of [owner, reader, commenter].entries()) {
    const { data, status } = await save(user, change(emptyNote(-2), secrets[index]));
    assert.equal(status, 200);
    assert.equal(data.note.text, secrets[index]);
  }
  for (const [index, user] of [owner, reader, commenter].entries()) {
    assert.equal((await read(user)).data.note.text, secrets[index]);
  }
  author.send({ type: 'presence', x: 89, y: 61, active: true });
  await observer.next(message => message.type === 'presence' && message.peers.some(peer => peer.userId === owner.id && peer.x === 89));
  const joined = connectBoard(url(), before.board.id, commenter.cookie);
  await joined.open;
  events.push(await joined.next(message => message.type === 'snapshot'));
  for (const event of events) {
    assert.equal(event.type.includes('presenter'), false);
    for (const word of ['Astragale', 'Isatis', 'Tanaisie']) assert.equal(JSON.stringify(event).includes(word), false);
  }

  assert.deepEqual((await call(owner, path)).data, before);
  assert.deepEqual((await call(owner, `${path}/history`)).data.history, []);
  for (const [user, query] of [[owner, 'astragale'], [reader, 'isatis'], [commenter, 'tanaisie']]) {
    assert.deepEqual((await call(user, '/api/search', 'POST', { query })).data.results, []);
  }
  const { version } = (await call(owner, `${path}/versions`, 'POST', { name: 'Référence' })).data;
  const versionPath = `${path}/versions/${version.id}`;
  assert.deepEqual((await call(owner, versionPath)).data.objects, before.objects);
  for (const copyPath of [`${path}/duplicate`, versionPath]) {
    const copy = (await call(owner, copyPath, 'POST')).data.board;
    const copiedNote = await callNote(owner, notePath(frame.id, `/api/boards/${copy.id}`));
    assert.equal(copiedNote.status, 200);
    assert.deepEqual(copiedNote.data.note, emptyNote(-2));
  }
});

test('an account switch cannot expose the new account notes or use its empty comparison', async t => {
  const frame = frameObject();
  const { owner, members: [reader], notePath, callNote, grant, read, save } = await fixture(t, ['Inès'], [frame]);
  assert.equal((await grant(reader, 'viewer')).status, 200);
  const noteUrl = notePath(frame.id);
  const initial = (await read(owner)).data.note;
  assert.deepEqual(initial, (await read(reader)).data.note);
  const body = change(initial, 'Saisie de l’ancien compte');
  const invalidAccounts = [owner.id, null, `${reader.id}, ${reader.id}`];
  for (const expectedAccount of invalidAccounts) {
    const response = await callNote(reader, noteUrl, { expectedAccount, body });
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'presenter_account_changed');
  }
  assert.deepEqual((await read(owner)).data.note, initial);
  assert.deepEqual((await read(reader)).data.note, initial);

  const privateNote = (await save(reader, change(initial, 'Repère confidentiel du nouveau compte'))).data.note;
  for (const expectedAccount of invalidAccounts) {
    const response = await callNote(reader, noteUrl, { expectedAccount });
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'presenter_account_changed');
    assert.equal(Object.hasOwn(response.data, 'note'), false);
  }
  assert.deepEqual((await read(reader)).data.note, privateNote);
  assert.deepEqual((await read(owner)).data.note, initial);
});

test('multiline limits, atomic comparisons and cleared-note tombstones survive a restart', async t => {
  const { owner, read, save, restart } = await fixture(t);
  const initial = (await read(owner)).data.note;
  assert.deepEqual(initial, emptyNote(-1));
  for (const fields of [
    { text: 'x'.repeat(presenterNoteTextLimit + 1) }, { text: '\ud800' }, { text: 'x\u0000' }, { text: ['texte'] },
    { expectedVersion: undefined }, { expectedVersion: 'ancienne' }, { frameRevision: '-1' },
    { frameRevision: 2 ** 53 }, { userId: randomUUID() },
  ]) {
    assert.equal((await save(owner, { ...change(initial, 'Texte reçu'), ...fields })).status, 400);
  }
  assert.equal((await save(owner, change(initial, 'x'.repeat(16 * 1024)))).status, 413);
  assert.deepEqual((await save(owner, change(initial, null))).data.note, initial);

  const notes = [`À vérifier\n${'中'.repeat(presenterNoteTextLimit - 11)}`, 'Deuxième onglet'];
  const decisions = await Promise.all(notes.map(text => save(owner, change(initial, text))));
  assert.deepEqual(decisions.map(decision => decision.status).sort(), [200, 409]);
  const current = decisions.find(decision => decision.status === 200).data.note;
  assert.ok(notes.includes(current.text));
  const rejected = decisions.find(decision => decision.status === 409).data;
  assert.equal(rejected.code, 'presenter_note_changed');
  assert.equal(Object.hasOwn(rejected, 'note'), false);
  assert.deepEqual((await save(owner, change(current, current.text))).data.note, current);
  const exactLength = 'é'.repeat(presenterNoteTextLimit);
  const filled = (await save(owner, change(current, exactLength))).data.note;
  assert.equal(filled.text, exactLength);
  assert.notEqual(filled.version, current.version);
  await restart();
  assert.deepEqual((await read(owner)).data.note, filled);

  const cleared = (await save(owner, change(filled, null))).data.note;
  assert.equal(cleared.text, null);
  assert.notEqual(cleared.version, filled.version);
  await restart();
  assert.deepEqual((await read(owner)).data.note, cleared);
  assert.equal((await save(owner, change(initial, 'Ancien onglet'))).data.code, 'presenter_note_changed');
  assert.equal((await save(owner, change(filled, 'Ancienne copie'))).data.code, 'presenter_note_changed');
  assert.deepEqual((await save(owner, change(cleared, null))).data.note, cleared);
});

// Avant la 1.0.6, chacun retrouvait une note vide : décision renversée au lot 136.
test('frame deletion is atomic and recovery returns each member their own note, while recovering an archived board preserves its owner notes', async t => {
  const { database, owner, members: [guest], board, path, call, grant, read, save, open } = await fixture(t, ['Salomé']);
  const frameId = (await call(owner, path)).data.objects[0].id;
  assert.equal((await grant(guest, 'editor')).status, 200);
  const priorOwner = (await save(owner, change(emptyNote(-1), 'Mon ancien texte'))).data.note;
  await save(guest, change(emptyNote(-1), 'Texte de l’invitée'));
  const sql = new DatabaseSync(database.path);
  try {
    sql.exec('BEGIN IMMEDIATE');
    sql.prepare('UPDATE board_objects SET deleted = 1 WHERE board_id = ? AND id = ?').run(board.id, frameId);
    assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM board_presenter_notes WHERE board_id = ?').get(board.id).count, 0);
    sql.exec('ROLLBACK');
  } finally {
    sql.close();
  }
  assert.deepEqual((await read(owner)).data.note, priorOwner);

  const author = await open(owner);
  const { draftScope } = await author.next(message => message.type === 'snapshot');
  const op = { id: randomUUID(), kind: 'delete', objectId: frameId };
  author.send({ type: 'op', op });
  const deletion = await author.next(message => message.type === 'op' && message.op.id === op.id);
  assert.equal((await read(owner)).data.code, 'presenter_frame_not_found');
  const recovered = await call(owner, `${path}/history/${deletion.revision}`, 'POST', { draftScope, operationId: randomUUID() });
  assert.equal(recovered.status, 200);
  const empty = emptyNote(recovered.data.revision);
  const [ownerBack, guestBack] = [(await read(owner)).data.note, (await read(guest)).data.note];
  assert.deepEqual(ownerBack, { ...priorOwner, frameRevision: recovered.data.revision });
  assert.equal(guestBack.text, 'Texte de l’invitée');
  assert.equal((await save(owner, change(priorOwner, 'Brouillon périmé'))).data.code, 'presenter_frame_changed');

  const ownerNote = (await save(owner, change(ownerBack, 'Je conserve cet aide-mémoire'))).data.note;
  const guestNote = (await save(guest, change(guestBack, 'Aide-mémoire privé de l’invitée'))).data.note;
  assert.equal((await grant(guest, 'viewer')).status, 200);
  assert.deepEqual((await read(guest)).data.note, guestNote);
  assert.equal((await call(owner, path, 'DELETE')).status, 200);
  for (const user of [owner, guest]) assert.equal((await read(user)).status, 404);
  assert.equal((await save(owner, change(ownerNote, 'Tentative archivée'))).status, 404);

  assert.equal((await call(owner, `${path}/restore`, 'POST')).status, 200);
  assert.deepEqual((await read(owner)).data.note, ownerNote);
  assert.equal((await read(guest)).status, 404);
  assert.equal((await grant(guest, 'viewer')).status, 200);
  assert.deepEqual((await read(guest)).data.note, empty);
  assert.equal((await save(guest, change(guestNote, 'Ancienne version privée'))).data.code, 'presenter_note_changed');

  const savedAgain = (await save(guest, change(empty, 'Après le nouveau partage'))).data.note;
  assert.ok(savedAgain.version);
  assert.equal((await call(owner, `${path}/share?email=${encodeURIComponent(guest.email)}`, 'DELETE')).status, 200);
  assert.equal((await read(guest)).status, 404);
  assert.equal((await grant(guest, 'viewer')).status, 200);
  assert.deepEqual((await read(guest)).data.note, empty);
  assert.deepEqual((await read(owner)).data.note, ownerNote);
});

test('filled presenter note slots are bounded and leave existing notes usable', async t => {
  const frames = Array.from({ length: 257 }, frameObject);
  const { database, owner, board, read, save, open } = await fixture(t, [], frames);
  const sql = new DatabaseSync(database.path);
  try {
    const insert = sql.prepare('INSERT INTO board_presenter_notes (board_id, user_id, frame_id, version, text) VALUES (?, ?, ?, ?, ?)');
    sql.exec('BEGIN IMMEDIATE');
    for (const { id } of frames.slice(0, -1)) insert.run(board.id, owner.id, id, randomUUID(), 'Rappel');
    sql.exec('COMMIT');
  } finally {
    sql.close();
  }
  const last = frames.at(-1).id;
  const empty = (await read(owner, last)).data.note;
  assert.equal((await save(owner, change(empty, 'Une note de plus'), last)).data.code, 'presenter_note_limit');

  const first = frames[0].id;
  const previous = (await read(owner, first)).data.note;
  assert.equal((await save(owner, change(previous, null), first)).status, 200);
  const author = await open(owner);
  const op = { id: randomUUID(), kind: 'delete', objectId: first };
  author.send({ type: 'op', op });
  await author.next(message => message.type === 'op' && message.op.id === op.id);
  assert.equal((await save(owner, change(empty, 'Une note de plus'), last)).status, 200);
});
