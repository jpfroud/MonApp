import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { commentMoveInput, commentPlaceInput, commentPlaceSummary, decodeCommentPoint, encodeCommentPoint } from '../../server/comment-places.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const clients = new Set();
  let app = await startServer(database.path);
  async function stop() {
    try { await Promise.all([...clients].map(client => client.close())); } finally { clients.clear(); drawing = undefined; await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, author, commenter, viewer, outsider] = await Promise.all(
    ['Nour', 'Lou', 'Camille', 'Sacha', 'Luc', 'Morgan'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const create = async name => (await call(owner, '/api/boards', 'POST', { name })).data.board;
  const board = await create('Atelier commenté');
  const path = `/api/boards/${board.id}`;
  for (const [member, role] of [[editor, 'editor'], [author, 'commenter'], [commenter, 'commenter'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(user, id = board.id) {
    const live = connectBoard(app.url, id, user.cookie);
    clients.add(live);
    await live.open;
    return { live, snapshot: await live.next(({ type }) => type === 'snapshot') };
  }
  let drawing;
  async function operation(fields) {
    drawing ??= (await open(owner)).live;
    const op = { id: randomUUID(), ...fields };
    drawing.send({ type: 'op', op });
    const result = await drawing.next(message => message.type === 'op' && message.op?.id === op.id
      || (message.type === 'reject' || message.type === 'error') && message.operationId === op.id);
    assert.equal(result.type, 'op', JSON.stringify(result));
  }
  const restoreObject = object => operation({ kind: 'create', object });
  async function note(text) {
    const object = { id: randomUUID(), type: 'sticky', x: 40, y: 60, w: 180, h: 180, text, color: '#fff2ad' };
    await restoreObject(object);
    return object;
  }
  return {
    database, owner, editor, author, commenter, viewer, outsider, board, path, call, create, open, note, restoreObject, stop,
    removeObject: id => operation({ kind: 'delete', objectId: id }),
    post: (user, text, fields = {}) => call(user, `${path}/comments`, 'POST', { text, ...fields }),
    change: (user, id, body) => call(user, `${path}/comments/${id}`, 'PATCH', body),
    move: (user, { id, version }, place) => call(user, `${path}/comments/${id}`, 'PATCH', { place, expectedVersion: version }),
    comments: async (user = owner) => (await call(user, path)).data.comments,
    stored() {
      const db = new DatabaseSync(database.path, { readOnly: true });
      try { return new Map(db.prepare('SELECT id, object_id FROM comments').all().map(row => [row.id, row.object_id])); } finally { db.close(); }
    },
    async restart(start = startServer) { await stop(); app = await start(database.path); },
  };
}

const placeOf = ({ objectId, position }) => ({ objectId, position });
const at = (x, y) => ({ objectId: null, position: { x, y } });

test('a free point has one strict text form that never leaves the server', () => {
  assert.equal(encodeCommentPoint({ x: -120.4, y: 339.6 }), 'canvas-point_-120_340');
  assert.equal(encodeCommentPoint({ x: -0.2, y: 0 }), 'canvas-point_0_0');
  for (const point of [{ x: 0, y: 0 }, { x: -120, y: 340 }, { x: 1e8, y: -1e8 }]) {
    assert.deepEqual(decodeCommentPoint(encodeCommentPoint(point)), point);
    assert.match(encodeCommentPoint(point), /^[a-z0-9][a-z0-9_.:-]{0,127}$/i);
  }
  for (const text of [null, undefined, '', 'note', 'canvas-point_', 'canvas-point_1', 'canvas-point_1_2_3', 'canvas-point_01_2', 'canvas-point_-0_2',
    'canvas-point_1.5_2', 'canvas-point_1e3_2', 'canvas-point_100000001_0', 'CANVAS-POINT_1_2', ' canvas-point_1_2', 'canvas-point_1_2\n']) {
    assert.equal(decodeCommentPoint(text), null, JSON.stringify(text));
  }
  assert.deepEqual(commentPlaceSummary('canvas-point_-120_340'), at(-120, 340));
  assert.deepEqual(commentPlaceSummary('note'), { objectId: 'note' });
  assert.deepEqual(commentPlaceSummary(null), { objectId: null });
  assert.equal(commentPlaceInput({}), null);
  assert.equal(commentPlaceInput({ objectId: null, position: { x: 1, y: 2 } }), 'canvas-point_1_2');
  assert.equal(commentMoveInput({ objectId: 'note' }), 'note');
  const refused = action => assert.throws(action, { status: 400, code: 'invalid_request' });
  for (const position of [[], [1, 2], '1,2', 4, true, { x: 1 }, { x: '1', y: 2 }, { x: null, y: 2 }, { x: 1, y: 2, z: 3 }, { x: Infinity, y: 0 },
    { x: 100_000_001, y: 0 }, { x: 0, y: -100_000_001 }]) {
    refused(() => commentPlaceInput({ position }));
    refused(() => commentMoveInput({ position }));
  }
  refused(() => commentPlaceInput({ objectId: 'canvas-point_1_2' }));
  refused(() => commentPlaceInput({ objectId: 'note', position: { x: 1, y: 2 } }));
  for (const place of [undefined, null, 'note', [], {}, { objectId: null }, { position: null }, { objectId: 'note', position: null },
    { objectId: 'canvas-point_1_2' }, { objectId: 'note', x: 1 }, { parentId: 'note' }]) refused(() => commentMoveInput(place));
});

test('a thread starts at a free point and its replies, live messages and inbox keep that place', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { live, snapshot } = await f.open(f.viewer);
  assert.equal(snapshot.commentPlaces, true);
  const note = await f.note('Idée à commenter');
  const created = await f.post(f.author, 'Il manque une étape ici', { position: { x: -120.4, y: 339.6 }, mentions: [f.owner.id] });
  assert.equal(created.status, 201);
  const root = created.data.comment;
  assert.deepEqual(placeOf(root), at(-120, 340));
  assert.equal(f.stored().get(root.id), 'canvas-point_-120_340');
  assert.deepEqual((await live.next(({ comment }) => comment?.id === root.id)).comment, root);

  for (const [index, fields] of [{}, { objectId: null }, { position: { x: -120, y: 340 } }].entries()) {
    const reply = await f.post(f.owner, `Réponse ${index}`, { parentId: root.id, ...fields });
    assert.equal(reply.status, 201);
    assert.deepEqual([reply.data.comment.parentId, placeOf(reply.data.comment)], [root.id, at(-120, 340)]);
  }
  const count = f.stored().size;
  for (const fields of [{ position: { x: -119, y: 340 } }, { objectId: note.id }, { objectId: 'canvas-point_-120_340' }]) {
    assert.equal((await f.post(f.owner, 'Réponse ailleurs', { parentId: root.id, ...fields })).status, 400);
  }
  assert.equal(f.stored().size, count);

  const onObject = (await f.post(f.editor, 'Sur la note', { objectId: note.id, mentions: [f.owner.id] })).data.comment;
  assert.equal(onObject.objectId, note.id);
  assert.equal(Object.hasOwn(onObject, 'position'), false);
  const general = (await f.post(f.editor, 'Sans place')).data.comment;
  assert.equal(general.objectId, null);
  assert.equal(Object.hasOwn(general, 'position'), false);

  const listed = await f.comments(f.viewer);
  assert.deepEqual(listed.find(({ id }) => id === root.id), root);
  assert.deepEqual((await f.open(f.viewer)).snapshot.comments, listed);
  const inbox = (await f.call(f.owner, '/api/notifications')).data.notifications;
  assert.deepEqual(inbox.map(({ commentId, objectId, position }) => ({ commentId, objectId, position })), [
    { commentId: onObject.id, objectId: note.id, position: undefined }, { commentId: root.id, objectId: null, position: { x: -120, y: 340 } }]);
  assert.equal(JSON.stringify([listed, inbox]).includes('canvas-point'), false);
});

test('a comment sent again after a lost answer is written, announced and notified once', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { live } = await f.open(f.viewer);
  const announced = [];
  live.socket.on('message', raw => {
    const { type, comment } = JSON.parse(String(raw));
    if (type === 'comment') announced.push(comment.text);
  });
  const note = await f.note('Idée à commenter');
  const requestId = randomUUID();
  const sent = { objectId: note.id, mentions: [f.owner.id], requestId };
  const [first, again] = [await f.post(f.author, 'Une seule fois', sent), await f.post(f.author, 'Une seule fois', sent)];
  assert.deepEqual([first.status, again.status, again.data], [201, 200, first.data]);
  const root = first.data.comment;
  assert.equal(JSON.stringify(root).includes(requestId), false);
  assert.match(root.id, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);

  // Un identifiant ne vaut que pour la personne et le texte qui l’ont porté.
  assert.notEqual((await f.post(f.commenter, 'Une seule fois', sent)).data.comment.id, root.id);
  const reused = await f.post(f.author, 'Un autre texte', sent);
  assert.deepEqual([reused.status, reused.data.code], [409, 'comment_request_reused']);
  assert.equal((await f.post(f.author, 'Une seule fois', { parentId: root.id, requestId })).status, 409);
  assert.equal((await f.post(f.viewer, 'Une seule fois', sent)).status, 403);
  for (const invalid of ['', 'avec espace', 12, {}]) assert.equal((await f.post(f.author, 'Refusé', { requestId: invalid })).status, 400);

  const twin = { parentId: root.id, requestId: randomUUID() };
  const twins = await Promise.all([1, 2].map(() => f.post(f.editor, 'En même temps', twin)));
  assert.deepEqual(twins.map(({ status }) => status).sort(), [200, 201]);
  assert.deepEqual(twins[0].data, twins[1].data);

  // Résolu, un commentaire garde son texte : un autre texte reste refusé.
  const plain = { requestId: randomUUID() };
  const { comment } = (await f.post(f.editor, 'À voir', plain)).data;
  assert.equal((await f.change(f.editor, comment.id, { resolved: true })).status, 200);
  assert.equal((await f.post(f.editor, 'À revoir', plain)).status, 409);
  assert.equal((await f.post(f.editor, 'À voir', plain)).data.comment.resolved, true);

  // Le même envoi rend le commentaire tel qu’il est devenu, même si son objet ou son texte n’est plus là.
  const reply = { parentId: root.id, requestId: randomUUID() };
  assert.equal((await f.post(f.owner, 'Entendu', reply)).status, 201);
  assert.equal((await f.post(f.owner, 'Entendu', reply)).status, 200);
  const edited = await f.change(f.author, root.id, { text: 'Corrigé depuis', expectedVersion: root.version });
  assert.equal(edited.status, 200);
  await f.removeObject(note.id);
  const current = (await f.comments()).find(({ id }) => id === root.id);
  assert.deepEqual([current.text, current.objectId], ['Corrigé depuis', null]);
  const late = await f.post(f.author, 'Une seule fois', sent);
  assert.deepEqual([late.status, late.data.comment], [200, current]);

  await f.post(f.editor, 'Repère de fin');
  await live.next(({ comment }) => comment?.text === 'Repère de fin');
  assert.deepEqual(announced.filter(text => text === 'Entendu'), ['Entendu', 'Entendu']);
  assert.equal(announced.filter(text => text === 'Une seule fois').length, 3);
  assert.equal(f.stored().size, 6);
  const inbox = (await f.call(f.owner, '/api/notifications')).data.notifications;
  assert.equal(inbox.filter(({ commentId }) => commentId === root.id).length, 1);
});

test('invalid places and readers never write', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const note = await f.note('Repère');
  const point = { x: 10, y: 20 };
  for (const fields of [{ objectId: 'canvas-point_10_20' }, { objectId: note.id, position: point }, { position: { x: 100_000_001, y: 0 } },
    { position: { x: 0, y: -100_000_001 } }, { position: { x: '10', y: 20 } }, { position: { x: 10 } }, { position: [10, 20] }, { position: 'ici' }]) {
    const refused = await f.post(f.author, 'Place refusée', fields);
    assert.deepEqual([refused.status, refused.data.code], [400, 'invalid_request'], JSON.stringify(fields));
  }
  assert.equal((await f.post(f.viewer, 'Lecteur', { position: point })).status, 403);
  assert.equal((await f.post(f.outsider, 'Tiers', { position: point })).status, 404);
  assert.equal((await f.post(f.author, 'Objet inconnu', { objectId: randomUUID() })).data.code, 'object_not_found');
  assert.equal(f.stored().size, 0);

  const thread = (await f.post(f.author, 'Fil', { position: point })).data.comment;
  for (const place of [null, {}, note.id, { objectId: null }, { objectId: 'canvas-point_1_2' }, { objectId: note.id, position: point },
    { position: { x: 1 } }, { position: { x: 1e9, y: 0 } }]) {
    assert.equal((await f.move(f.author, thread, place)).status, 400, JSON.stringify(place));
  }
  const place = { objectId: note.id };
  for (const body of [{ place }, { place, expectedVersion: -1 }, { place, expectedVersion: '0' }, { place, expectedVersion: 0, text: 'Mélange' },
    { place, expectedVersion: 0, resolved: true }]) {
    assert.equal((await f.change(f.author, thread.id, body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(await f.comments(), [thread]);
});

test('a thread moves whole, by its author or an editor, with its version checked and every change sent live', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const [first, second, removed] = await Promise.all(['Départ', 'Arrivée', 'Supprimée'].map(f.note));
  const { live } = await f.open(f.viewer);
  const root = (await f.post(f.author, 'Fil à déplacer', { objectId: first.id, mentions: [f.owner.id] })).data.comment;
  const reply = (await f.post(f.commenter, 'Première réponse', { parentId: root.id })).data.comment;
  const nested = (await f.post(f.owner, 'Réponse à la réponse', { parentId: reply.id })).data.comment;
  const other = (await f.post(f.author, 'Autre fil de la note', { objectId: first.id })).data.comment;
  const edited = (await f.change(f.author, root.id, { text: 'Fil à déplacer, relu', expectedVersion: 0 })).data.comment;

  assert.equal((await f.move(f.commenter, edited, { objectId: second.id })).status, 403);
  assert.equal((await f.move(f.viewer, edited, { objectId: second.id })).status, 403);
  assert.equal((await f.move(f.outsider, edited, { objectId: second.id })).status, 404);
  assert.equal((await f.move(f.commenter, reply, { objectId: second.id })).status, 400);
  assert.equal((await f.move(f.author, { id: randomUUID(), version: 0 }, { objectId: second.id })).status, 404);
  const stale = await f.move(f.author, root, { objectId: second.id });
  assert.deepEqual([stale.status, stale.data.code, stale.data.comment], [409, 'comment_changed', edited]);
  await f.removeObject(removed.id);
  for (const objectId of [removed.id, randomUUID()]) {
    const missing = await f.move(f.author, edited, { objectId });
    assert.deepEqual([missing.status, missing.data.code], [409, 'object_not_found']);
  }
  const elsewhere = await f.create('Autre tableau');
  assert.equal((await f.call(f.owner, `/api/boards/${elsewhere.id}/comments/${root.id}`, 'PATCH',
    { place: { position: { x: 0, y: 0 } }, expectedVersion: 1 })).status, 404);
  assert.deepEqual((await f.comments()).filter(({ version }) => version), [edited]);

  const moved = await f.move(f.author, edited, { objectId: second.id });
  assert.equal(moved.status, 200);
  const expected = [[edited, 2], [reply, 1], [nested, 1]].map(([comment, version]) => ({ ...comment, objectId: second.id, version }));
  assert.deepEqual([moved.data.comment, ...moved.data.replies], expected);
  for (const comment of expected) {
    assert.deepEqual((await live.next(message => message.comment?.id === comment.id && message.comment.version === comment.version)).comment, comment);
  }
  assert.deepEqual((await f.comments()).find(({ id }) => id === other.id), other);
  assert.equal((await f.call(f.owner, '/api/notifications')).data.notifications.find(({ commentId }) => commentId === root.id).objectId, second.id);
  // Une requête répétée après une réponse perdue ne change plus rien.
  assert.deepEqual((await f.move(f.author, edited, { objectId: second.id })).data, { comment: expected[0], replies: [] });

  const free = await f.move(f.editor, expected[0], { position: { x: 512.5, y: -64 } });
  assert.deepEqual([free.data.comment, ...free.data.replies].map(({ id, version, ...comment }) => [id, version, placeOf(comment)]), [
    [root.id, 3, at(513, -64)], [reply.id, 2, at(513, -64)], [nested.id, 2, at(513, -64)]]);
  assert.equal(free.data.comment.editedAt, edited.editedAt);
  assert.deepEqual(new Set([root.id, reply.id, nested.id].map(id => f.stored().get(id))), new Set(['canvas-point_513_-64']));
  await f.restart();
  assert.deepEqual((await f.comments()).filter(({ position }) => position).map(({ id }) => id), [root.id, reply.id, nested.id]);

  const race = await Promise.all([{ x: 1, y: 1 }, { x: 2, y: 2 }].map(position => f.move(f.owner, free.data.comment, { position })));
  assert.deepEqual(race.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(new Set([root.id, reply.id, nested.id].map(id => f.stored().get(id))).size, 1);
});

test('a move keeps the resolved state and deleted texts, and rolls back whole', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const note = await f.note('Repère');
  const root = (await f.post(f.author, 'Racine', { position: { x: 5, y: 5 } })).data.comment;
  const reply = (await f.post(f.commenter, 'Réponse', { parentId: root.id })).data.comment;
  const lone = (await f.post(f.author, 'Seul', { position: { x: 9, y: 9 } })).data.comment;
  for (const { id } of [root, lone]) {
    assert.equal((await f.call(f.author, `${f.path}/comments/${id}?expectedVersion=0`, 'DELETE')).status, 200);
  }
  const resolved = (await f.change(f.author, root.id, { resolved: true })).data.comment;
  assert.equal(resolved.version, 2);
  const gone = await f.move(f.author, { id: lone.id, version: 1 }, { objectId: note.id });
  assert.deepEqual([gone.status, gone.data.code], [409, 'comment_deleted']);

  const before = await f.comments();
  const db = new DatabaseSync(f.database.path);
  try {
    db.exec(`CREATE TRIGGER test_comment_move_failure BEFORE UPDATE OF object_id ON comments WHEN OLD.id = '${reply.id}'
      BEGIN SELECT RAISE(ABORT, 'synthetic comment move failure'); END;`);
    assert.equal((await f.move(f.author, resolved, { objectId: note.id })).status, 500);
    assert.deepEqual(await f.comments(), before);
    db.exec('DROP TRIGGER test_comment_move_failure');
  } finally { db.close(); }

  const moved = await f.move(f.author, resolved, { objectId: note.id });
  const { position, ...unplaced } = before.find(({ id }) => id === root.id);
  assert.deepEqual(position, { x: 5, y: 5 });
  assert.deepEqual(moved.data.comment, { ...unplaced, objectId: note.id, version: 3 });
  assert.deepEqual([moved.data.comment.resolved, moved.data.comment.deletedAt, moved.data.comment.text], [true, resolved.deletedAt, '']);
  assert.deepEqual(moved.data.replies.map(({ id, version }) => [id, version]), [[reply.id, 1]]);
});

test('a reply written with the previous binary’s own insert joins its thread', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const root = (await f.post(f.author, 'Fil posé à un point', { position: { x: 7, y: -7 } })).data.comment;
  await f.stop();
  const db = new DatabaseSync(f.database.path);
  const id = randomUUID();
  try {
    const parent = db.prepare('SELECT object_id FROM comments WHERE id = ?').get(root.id);
    db.prepare('INSERT INTO comments (id, board_id, object_id, parent_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, f.board.id, parent.object_id, root.id, f.owner.id, 'Réponse ancienne', new Date().toISOString());
  } finally { db.close(); }
  await f.restart();
  assert.deepEqual(placeOf((await f.comments()).find(comment => comment.id === id)), at(7, -7));
  const moved = await f.move(f.author, root, { position: { x: 8, y: 8 } });
  assert.deepEqual(moved.data.replies.map(reply => [reply.id, reply.version, placeOf(reply)]), [[id, 1, at(8, 8)]]);
});

const previous = process.env.CANEVIF_COMMENT_PLACES_PREVIOUS;

const withPrevious = { skip: previous ? false : 'Set CANEVIF_COMMENT_PLACES_PREVIOUS to server/index.mjs from the exact predecessor.', timeout: 20_000 };
async function startPrevious(dbPath) {
  const { createCanevifServer } = await import(pathToFileURL(previous).href);
  const app = createCanevifServer({ dbPath, authRateLimit: false });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
}

test('the previous binary lists a thread placed at a point and answers it', withPrevious, async t => {
  const f = await fixture(t);
  const root = (await f.post(f.author, 'Fil posé à un point', { position: { x: -120, y: 340 }, mentions: [f.owner.id] })).data.comment;
  await f.restart(startPrevious);
  const { snapshot } = await f.open(f.owner);
  assert.equal(Object.hasOwn(snapshot, 'commentPlaces'), false);
  const [listed] = snapshot.comments;
  assert.deepEqual([listed.id, listed.text, listed.objectId], [root.id, root.text, 'canvas-point_-120_340']);
  // L’ancienne page renvoie la place telle qu’elle l’a lue ; l’ancien serveur ignore l’identifiant d’envoi.
  const answers = await Promise.all([listed.objectId, null].map((objectId, index) =>
    f.post(f.owner, `Réponse de l’ancienne version ${index}`, { parentId: root.id, objectId, requestId: randomUUID() })));
  assert.deepEqual(answers.map(({ status }) => status), [201, 201]);
  assert.equal((await f.change(f.author, root.id, { resolved: true })).status, 200);
  assert.equal((await f.change(f.author, root.id, { resolved: false })).status, 200);
  await f.restart();
  const restored = await f.comments();
  assert.deepEqual(restored.map(placeOf), Array.from({ length: 3 }, () => at(-120, 340)));
  const moved = await f.move(f.author, restored.find(({ id }) => id === root.id), { position: { x: 8, y: 8 } });
  assert.deepEqual([moved.status, moved.data.replies.length], [200, 2]);
});

test('the previous binary answers a thread left by a deleted object, and undoing the deletion still gives it back', withPrevious, async t => {
  const f = await fixture(t);
  const note = await f.note('Supprimée puis rétablie');
  const root = (await f.post(f.author, 'Fil de la note', { objectId: note.id })).data.comment;
  await f.removeObject(note.id);
  await f.restart(startPrevious);
  const [listed] = await f.comments();
  assert.deepEqual([listed.id, listed.objectId], [root.id, `canvas-point_208_108:${note.id}`]);
  assert.equal((await f.post(f.owner, 'Réponse de l’ancienne version', { parentId: root.id, objectId: listed.objectId })).status, 201);
  await f.restart();
  assert.deepEqual((await f.comments()).map(placeOf), [at(208, 108), at(208, 108)]);
  await f.restoreObject(note);
  assert.deepEqual((await f.comments()).map(({ objectId }) => objectId), [note.id, note.id]);
});
