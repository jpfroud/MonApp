import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => '/api/boards/' + id;
const notificationPath = id => '/api/notifications/' + id;
const card = text => ({ id: randomUUID(), type: 'card', x: 10, y: 20, w: 240, h: 120, text });
const create = object => ({ id: randomUUID(), kind: 'create', object });
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const assignment = (object, recipientId) => update(object.id, { cardAssigneeId: recipientId });
const hint = { type: 'notifications-changed' };

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  let app;
  async function stop() {
    try { await Promise.all(sockets.splice(0).map(live => live.close())); }
    finally { await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  app = await start();
  const [owner, reader, outsider] = await Promise.all([
    account(app.url, 'Propriétaire des cartes'), account(app.url, 'Lecteur des cartes'), account(app.url, 'Compte extérieur'),
  ]);
  async function call(path, { actor = owner, method = 'GET', body, status = 200, code } = {}) {
    const response = await request(app.url, path, {
      cookie: actor.cookie, method, body, headers: { Origin: app.url, 'X-Canevif-Account': actor.id },
    });
    assert.equal(response.status, status, response.data?.code);
    if (code) assert.equal(response.data.code, code);
    return response.data;
  }
  const { board } = await call('/api/boards', { method: 'POST', status: 201, body: { name: 'Livraison cartes' } });
  const { board: personal } = await call('/api/boards', { actor: reader, method: 'POST', status: 201, body: { name: 'Veille personnelle' } });
  const path = boardPath(board.id);
  await call(path + '/share', { method: 'POST', body: { email: reader.email, role: 'viewer' } });
  async function open(actor, id = board.id) {
    const live = connectBoard(app.url, id, actor.cookie);
    sockets.push(live);
    const hints = [];
    live.socket.on('message', raw => {
      const event = JSON.parse(raw.toString());
      if (event.type === hint.type) hints.push(event);
    });
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    return { live, snapshot, async takeHints() {
      const marker = Buffer.from(randomUUID());
      const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
      live.socket.ping(marker);
      assert.deepEqual((await pong)[0], marker);
      return hints.splice(0);
    } };
  }
  return { database, owner, reader, outsider, board, personal, path, call, open,
    inbox: (actor = reader, suffix = '') => call('/api/notifications' + suffix, { actor }),
    async restart() { await stop(); app = await start(); },
  };
}

async function operate(client, op, type = 'op') {
  client.live.send({ type: 'op', op, draftScope: client.snapshot.draftScope });
  return client.live.next(event => event.type === type && (event.op?.id ?? event.opId) === op.id);
}

test('assignment notices are private, chronologically interleaved with comments and never repeated by replay', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  let [editor, observing] = await Promise.all([f.open(f.owner), f.open(f.reader, f.personal.id)]);
  const first = card('Livrer le jalon');
  const second = card('Revoir les dépendances');
  const initialized = card('Préparer la démonstration');
  for (const object of [first, second, { ...initialized, cardAssigneeId: f.reader.id }]) await operate(editor, create(object));
  await operate(editor, assignment(initialized, f.owner.id));
  assert.deepEqual(await observing.takeHints(), []);
  assert.deepEqual(await editor.takeHints(), []);
  assert.equal((await f.inbox()).unreadCount, 0);
  assert.equal((await f.inbox(f.owner)).unreadCount, 0);

  async function mention(text) {
    const { comment } = await f.call(f.path + '/comments', {
      method: 'POST', status: 201, body: { text, mentions: [f.reader.id] },
    });
    return comment;
  }
  const earlier = await mention('Commentaire précédent');
  const assignFirst = assignment(first, f.reader.id);
  const commit = await operate(editor, assignFirst);
  assert.equal(Object.hasOwn(commit, 'notificationRecipients'), false);
  const later = await mention('Commentaire intermédiaire');
  await operate(editor, assignment(second, f.reader.id));
  await operate(editor, assignment(initialized, f.reader.id));
  assert.deepEqual(await observing.takeHints(), [hint, hint, hint, hint, hint]);
  assert.deepEqual(await editor.takeHints(), []);

  await operate(editor, assignment(first, f.reader.id));
  await operate(editor, update(first.id, { text: 'Jalon confirmé' }));
  await operate(editor, assignment(second, null));
  const batch = {
    type: 'op-batch', id: randomUUID(), draftScope: editor.snapshot.draftScope,
    operations: [update(first.id, { x: 98 }), assignment(second, f.reader.id)],
  };
  const beforeBatch = await f.call(f.path);
  editor.live.send(batch);
  const refused = await editor.live.next(event => event.type === 'batch-error' && event.id === batch.id);
  assert.equal(refused.code, 'invalid_request');
  const afterBatch = await f.call(f.path);
  assert.equal(afterBatch.revision, beforeBatch.revision);
  assert.deepEqual(afterBatch.objects, beforeBatch.objects);
  assert.deepEqual(await observing.takeHints(), []);
  assert.equal((await f.inbox(f.outsider)).unreadCount, 0);

  const inbox = await f.inbox();
  assert.deepEqual(inbox.notifications.map(item => [item.kind, item.commentId ?? item.objectId]), [
    ['card-assignment', initialized.id], ['card-assignment', second.id], ['mention', later.id],
    ['card-assignment', first.id], ['mention', earlier.id],
  ]);
  assert.equal(inbox.unreadCount, 5);
  let cursor = null;
  for (const [index, item] of inbox.notifications.entries()) {
    const filters = '?limit=1&unread=1&boardId=' + f.board.id + (cursor ? '&cursor=' + cursor : '');
    const page = await f.inbox(f.reader, filters);
    assert.deepEqual(page.notifications, [item]);
    cursor = page.nextCursor;
    assert.equal(cursor, index + 1 < inbox.notifications.length ? item.id : null);
  }
  const [firstNotice] = inbox.notifications.filter(item => item.objectId === first.id);
  assert.deepEqual(firstNotice, { id: firstNotice.id, kind: 'card-assignment', boardId: f.board.id, boardName: f.board.name,
    commentId: null, objectId: first.id, authorName: f.owner.name, snippet: 'Jalon confirmé', createdAt: firstNotice.createdAt, read: false });
  assert.ok(Number.isFinite(Date.parse(firstNotice.createdAt)));
  assert.deepEqual(await f.inbox(f.reader, '?boardId=' + f.personal.id), { notifications: [], unreadCount: 5, nextCursor: null });
  await f.call('/api/notifications?cursor=' + firstNotice.id, { actor: f.outsider, status: 409, code: 'notification_cursor_changed' });
  await f.call(notificationPath(firstNotice.id), { actor: f.outsider, method: 'PATCH', body: { read: true },
    status: 404, code: 'notification_not_found' });
  const marked = await f.call(notificationPath(firstNotice.id), { actor: f.reader, method: 'PATCH', body: { read: true } });
  assert.deepEqual(marked, { notification: { ...firstNotice, read: true }, unreadCount: 4 });
  assert.deepEqual(await observing.takeHints(), [hint]);

  const scope = editor.snapshot.draftScope;
  await f.restart();
  [editor, observing] = await Promise.all([f.open(f.owner), f.open(f.reader, f.personal.id)]);
  assert.equal(editor.snapshot.draftScope, scope);
  const ack = await operate(editor, assignFirst, 'ack');
  assert.deepEqual(ack, { type: 'ack', opId: assignFirst.id, revision: commit.revision });
  assert.deepEqual((await f.inbox()).notifications, inbox.notifications.map(item =>
    item.id === firstNotice.id ? { ...item, read: true } : item));
  assert.deepEqual(await observing.takeHints(), []);
  assert.deepEqual(await editor.takeHints(), []);

  await operate(editor, { id: randomUUID(), kind: 'delete', objectId: first.id });
  assert.deepEqual(await observing.takeHints(), [hint]);
  await f.call(notificationPath(firstNotice.id), { actor: f.reader, method: 'PATCH', body: { read: false }, status: 404 });
  assert.equal((await f.inbox()).notifications.length, 4);
  await f.call(f.path + '/share?email=' + encodeURIComponent(f.reader.email), { method: 'DELETE' });
  assert.deepEqual(await observing.takeHints(), [hint]);
  assert.deepEqual(await f.inbox(), { notifications: [], unreadCount: 0, nextCursor: null });
  await f.call(notificationPath(inbox.notifications[0].id), { actor: f.reader, method: 'PATCH', body: { read: true }, status: 404 });
});

test('a failed inbox insertion rolls back the card change and the reply, and a deleted card cannot keep its notice', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const [editor, observing, reader] = await Promise.all([f.open(f.owner), f.open(f.reader, f.personal.id), f.open(f.reader)]);
  const item = card('Carte pour la transaction');
  const created = await operate(editor, create(item));
  assert.equal((await operate(reader, assignment(item, f.reader.id), 'error')).code, 'forbidden');
  assert.equal((await operate(editor, assignment(item, f.outsider.id), 'error')).code, 'card_assignee_unavailable');

  const failed = update(item.id, { cardAssigneeId: f.reader.id, text: 'Modification avec attribution' });
  const sql = new DatabaseSync(f.database.path);
  try {
    sql.exec("CREATE TRIGGER fail_assignment_notice BEFORE INSERT ON card_assignment_notifications BEGIN SELECT RAISE(ABORT, 'assignment notice test failure'); END");
    assert.equal((await operate(editor, failed, 'error')).code, 'internal_error');
    assert.deepEqual(await observing.takeHints(), []);
    const original = await f.call(f.path);
    assert.equal(original.revision, created.revision);
    assert.deepEqual(original.objects, [item]);
    assert.deepEqual(await f.inbox(), { notifications: [], unreadCount: 0, nextCursor: null });

    sql.exec('DROP TRIGGER fail_assignment_notice');
    assert.equal((await operate(editor, failed)).revision, created.revision + 1);
    assert.deepEqual(await observing.takeHints(), [hint]);
    const [notice] = (await f.inbox()).notifications;
    assert.equal(notice.snippet, failed.patch.text);
    const liveCard = (await f.call(f.path)).objects[0];
    assert.deepEqual(liveCard, { ...item, ...failed.patch });

    // An older runtime can mark the underlying card deleted without calling the new inbox helper.
    assert.equal(sql.prepare("UPDATE board_objects SET deleted = 1, payload = '{}' WHERE board_id = ? AND id = ?")
      .run(f.board.id, item.id).changes, 1);
    const remaining = sql.prepare('SELECT count(*) AS count FROM card_assignment_notifications WHERE board_id = ?').get(f.board.id);
    assert.equal(remaining.count, 0);
    assert.deepEqual(await f.inbox(), { notifications: [], unreadCount: 0, nextCursor: null });
    await f.call(notificationPath(notice.id), { actor: f.reader, method: 'PATCH', body: { read: true }, status: 404 });
  } finally {
    try { sql.exec('DROP TRIGGER IF EXISTS fail_assignment_notice'); }
    finally { sql.close(); }
  }
});
