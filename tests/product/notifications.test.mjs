import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, reader, commenter, outsider] = await Promise.all([
    account(app.url, 'Nour'), account(app.url, 'Luc'), account(app.url, 'Camille'), account(app.url, 'Robin'),
  ]);

  function send(user, path, method = 'GET', body, headers) {
    return request(app.url, path, { cookie: user?.cookie, method, body, headers });
  }

  async function createBoard(user, name) {
    return (await send(user, '/api/boards', 'POST', { name })).data.board;
  }

  const board = await createBoard(owner, 'Atelier');
  const path = `/api/boards/${board.id}`;
  async function grant(user, role) {
    assert.equal((await send(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  }

  await grant(reader, 'viewer');
  await grant(commenter, 'commenter');
  return {
    database, owner, reader, commenter, outsider, board, path, grant, send,
    createBoard,
    comment: (user, input) => send(user, `${path}/comments`, 'POST', input),
    inbox: (user, suffix = '') => send(user, '/api/notifications' + suffix),
    socket: (user, id = board.id) => connectBoard(app.url, id, user.cookie),
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

test('direct mentions are opt-in, recipient-only and private across board sockets', { timeout: 15_000 }, async (t) => {
  const { owner, reader, commenter, outsider, path, board, send, createBoard, inbox, comment, socket } = await fixture(t);
  assert.equal((await inbox(null)).status, 401);
  const otherBoard = await createBoard(reader, 'Personnel');
  const readerSocket = socket(reader, otherBoard.id);
  const ownerSocket = socket(owner);
  t.after(async () => { await readerSocket.close(); await ownerSocket.close(); });
  await Promise.all([readerSocket.open, ownerSocket.open]);
  const ownerFrames = [];
  ownerSocket.socket.on('message', (raw) => ownerFrames.push(JSON.parse(raw.toString())));

  const outside = await comment(commenter, { text: 'Privé', mentions: [reader.id, outsider.id] });
  assert.equal(outside.status, 400);
  assert.equal((await comment(commenter, { text: 'Privé', mentions: [outsider.email] })).status, 400);
  assert.equal((await comment(commenter, { text: 'Privé', mentions: Array(21).fill(reader.id) })).status, 400);
  assert.deepEqual((await send(owner, path)).data.comments, []);
  assert.equal((await inbox(reader)).data.unreadCount, 0);

  const text = `Pour toi ${'é'.repeat(220)}`;
  const posted = await comment(commenter, { text, mentions: [reader.id, reader.id.toUpperCase(), commenter.id] });
  assert.equal(posted.status, 201);
  const firstComment = posted.data.comment;
  assert.deepEqual(Object.keys(posted.data), ['comment']);
  assert.equal('mentions' in firstComment, false);
  const hint = await readerSocket.next(({ type }) => type === 'notifications-changed');
  assert.deepEqual(hint, { type: 'notifications-changed' });
  assert.deepEqual((await ownerSocket.next(({ type, comment }) => type === 'comment' && comment.id === firstComment.id)).comment, firstComment);

  const plain = await comment(owner, { text: '@Luc est un texte ordinaire ici.' });
  await ownerSocket.next(({ type, comment }) => type === 'comment' && comment.id === plain.data.comment.id);
  assert.equal(ownerFrames.filter(({ type }) => type === 'notifications-changed').length, 0);
  assert.deepEqual((await inbox(owner)).data, { notifications: [], unreadCount: 0, nextCursor: null });
  assert.deepEqual((await inbox(outsider)).data, { notifications: [], unreadCount: 0, nextCursor: null });
  const readerInbox = (await inbox(reader)).data;
  const [mine] = readerInbox.notifications;
  assert.equal(readerInbox.unreadCount, 1);
  assert.deepEqual(mine, {
    id: mine.id, kind: 'mention', boardId: board.id, boardName: 'Atelier', commentId: firstComment.id,
    objectId: null, authorName: commenter.name, snippet: text.slice(0, 219) + '…', createdAt: firstComment.createdAt, read: false,
  });
  assert.equal((await inbox(commenter)).data.notifications[0].commentId, firstComment.id);
  assert.equal((await send(owner, `/api/notifications/${mine.id}`, 'PATCH', { read: true })).status, 404);
  assert.equal((await send(reader, `/api/notifications/${mine.id}`, 'PATCH', { read: 'true' })).status, 400);
  assert.equal((await inbox(reader, `?boardId=${otherBoard.id}`)).data.unreadCount, 1);
  const readerPin = { 'X-Canevif-Account': reader.id };
  const incorrectPin = { 'X-Canevif-Account': commenter.id };
  assert.deepEqual((await send(reader, '/api/notifications', 'GET', undefined, readerPin)).data, readerInbox);
  for (const [endpoint, method, body] of [
    ['/api/notifications', 'GET', undefined],
    [`/api/notifications/${mine.id}`, 'PATCH', { read: true }],
  ]) {
    const denied = await send(reader, endpoint, method, body, incorrectPin);
    assert.equal(denied.status, 403);
    assert.equal(denied.data.code, 'notification_account_changed');
    assert.equal(denied.data.notification, undefined);
    assert.equal(denied.data.notifications, undefined);
  }
  assert.equal((await inbox(reader)).data.unreadCount, 1);
  const marked = await send(reader, `/api/notifications/${mine.id}`, 'PATCH', { read: true }, readerPin);
  assert.deepEqual(marked.data, { notification: { ...mine, read: true }, unreadCount: 0 });
  assert.deepEqual((await send(reader, `/api/notifications/${mine.id}`, 'PATCH', { read: true })).data, marked.data);
  assert.deepEqual((await inbox(reader, '?unread=1')).data.notifications, []);
});

test('board mentions respect roles, cooldown, pagination and removal on revocation or archive', { timeout: 15_000 }, async (t) => {
  const { owner, reader, commenter, outsider, path, board, grant, send, createBoard, inbox, comment, socket, restart } = await fixture(t);
  assert.equal((await comment(reader, { text: 'Lecture', mentions: [owner.id] })).status, 403);
  assert.equal((await comment(commenter, { text: 'Collectif', mentionBoard: true })).status, 403);
  const global = await comment(owner, { text: 'À tout le tableau', mentions: [reader.id], mentionBoard: true });
  assert.equal(global.status, 201);
  const tooSoon = await comment(owner, { text: 'Publié trop tôt', mentionBoard: true });
  assert.equal(tooSoon.status, 429);
  await restart();
  assert.equal((await comment(owner, { text: 'Toujours trop tôt', mentionBoard: true })).status, 429);
  assert.equal((await inbox(owner)).data.notifications[0].kind, 'board-mention');
  assert.equal((await inbox(commenter)).data.notifications[0].kind, 'board-mention');
  assert.equal((await inbox(reader)).data.notifications[0].kind, 'mention');
  assert.equal((await inbox(outsider)).data.unreadCount, 0);
  assert.equal((await send(owner, path)).data.comments.length, 1);

  await comment(owner, { text: 'Deuxième', mentions: [reader.id] });
  await comment(commenter, { text: 'Plus récente', mentions: [reader.id] });
  const page = (await inbox(reader, `?limit=2&unread=1&boardId=${board.id}`)).data;
  assert.equal(page.unreadCount, 3);
  assert.deepEqual(page.notifications.map(({ snippet }) => snippet), ['Plus récente', 'Deuxième']);
  assert.ok(page.nextCursor);
  const tail = (await inbox(reader, `?limit=2&cursor=${page.nextCursor}`)).data;
  assert.deepEqual(tail.notifications.map(({ snippet }) => snippet), ['À tout le tableau']);
  assert.equal(tail.nextCursor, null);
  assert.equal((await inbox(owner, `?cursor=${page.nextCursor}`)).data.code, 'notification_cursor_changed');
  assert.equal((await inbox(reader, '?limit=101')).status, 400);

  const personal = await createBoard(reader, 'Personnel');
  const active = socket(reader, personal.id);
  t.after(() => active.close());
  await active.open;
  const removed = await send(owner, `${path}/share?email=${encodeURIComponent(reader.email)}`, 'DELETE');
  assert.equal(removed.status, 200);
  assert.deepEqual(await active.next(({ type }) => type === 'notifications-changed'), { type: 'notifications-changed' });
  assert.equal((await inbox(reader)).data.unreadCount, 0);
  const [old] = tail.notifications;
  assert.equal((await send(reader, `/api/notifications/${old.id}`, 'PATCH', { read: false })).status, 404);
  await grant(reader, 'viewer');
  assert.deepEqual((await inbox(reader)).data.notifications, []);
  assert.equal((await comment(commenter, { text: 'Après nouvelle invitation', mentions: [reader.id] })).status, 201);
  assert.equal((await inbox(reader)).data.unreadCount, 1);
  assert.equal((await send(owner, path, 'DELETE')).status, 200);
  for (const member of [owner, commenter, reader]) {
    assert.deepEqual((await inbox(member)).data, { notifications: [], unreadCount: 0, nextCursor: null });
  }
});

test('delivery failure rolls back the comment, recipients and board mention cooldown', { timeout: 15_000 }, async (t) => {
  const { database, owner, reader, commenter, path, send, inbox, comment } = await fixture(t);
  const db = new DatabaseSync(database.path);
  const text = 'Mise à jour du tableau';
  try {
    db.exec(`CREATE TRIGGER test_notification_failure BEFORE INSERT ON notifications
      WHEN EXISTS (SELECT 1 FROM notifications WHERE comment_id = NEW.comment_id)
      BEGIN SELECT RAISE(ABORT, 'synthetic delivery failure'); END;`);
    assert.equal((await comment(owner, { text, mentionBoard: true })).status, 500);
    assert.deepEqual((await send(owner, path)).data.comments, []);
    assert.equal((await inbox(reader)).data.unreadCount, 0);
    assert.equal((await inbox(owner)).data.unreadCount, 0);
    assert.equal((await inbox(commenter)).data.unreadCount, 0);
    db.exec('DROP TRIGGER test_notification_failure;');
  } finally {
    db.close();
  }
  assert.equal((await comment(owner, { text, mentionBoard: true })).status, 201);
  for (const member of [owner, reader, commenter]) {
    assert.equal((await inbox(member)).data.unreadCount, 1);
  }
});

test('repeat direct mentions have a recipient budget across boards and restarts', { timeout: 15_000 }, async (t) => {
  const { database, owner, reader, commenter, comment, inbox, send, createBoard, restart } = await fixture(t);
  for (let index = 1; index <= 10; index += 1) {
    assert.equal((await comment(owner, { text: `Contribution ${index}`, mentions: [reader.id] })).status, 201);
  }
  const other = await createBoard(owner, 'Deuxième atelier');
  const path = `/api/boards/${other.id}`;
  assert.equal((await send(owner, `${path}/share`, 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  await restart();

  const blocked = await send(owner, `${path}/comments`, 'POST', { text: 'Avec mention', mentions: [reader.id] });
  // Le commentaire part ; seul l’avis de trop est retenu, et son auteur le sait.
  assert.equal(blocked.status, 201);
  assert.deepEqual(blocked.data.withheld, [reader.id]);
  assert.deepEqual((await send(owner, path)).data.comments.map(({ text }) => text), ['Avec mention']);
  assert.equal((await inbox(reader)).data.unreadCount, 10);
  assert.equal((await send(owner, `${path}/comments`, 'POST', { text: 'Commentaire sans mention' })).status, 201);
  assert.equal((await comment(commenter, { text: 'Autre auteur', mentions: [reader.id] })).status, 201);

  const db = new DatabaseSync(database.path);
  try {
    db.prepare('UPDATE notification_direct_mention_limits SET reset_at = ? WHERE author_id = ?').run(Date.now() - 1, owner.id);
  } finally {
    db.close();
  }
  assert.equal((await send(owner, `${path}/comments`, 'POST', { text: 'Fenêtre suivante', mentions: [reader.id] })).status, 201);
  assert.equal((await inbox(reader)).data.unreadCount, 12);
});
