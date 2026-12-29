import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, reader, outsider] = await Promise.all([
    account(app.url, 'Nour'), account(app.url, 'Camille'), account(app.url, 'Luc'), account(app.url, 'Robin'),
  ]);
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const create = async (user, name) => (await call(user, '/api/boards', 'POST', { name })).data.board;
  const board = await create(owner, 'Échanges');
  const path = `/api/boards/${board.id}`;
  const follows = `${path}/comment-follows`;
  const grant = (user, role) => call(owner, `${path}/share`, 'POST', { email: user.email, role });
  const post = (user, text, options = {}) => call(user, `${path}/comments`, 'POST', { text, ...options });
  await grant(editor, 'editor');
  await grant(reader, 'viewer');

  return {
    database, board, owner, editor, reader, outsider, call, create, path, follows, grant, post,
    setFollow: (user, commentId, following = true) => call(user, `${follows}/${commentId}`, following ? 'PUT' : 'DELETE'),
    inbox: (user, query = '') => call(user, '/api/notifications' + query),
    socket: (user, id = board.id) => connectBoard(app.url, id, user.cookie),
    async stop() { await app.close(); },
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

test('current readers follow legacy nested threads privately, with one ranked notification per reply', { timeout: 15_000 }, async (t) => {
  const { database, board, owner, editor, reader, outsider, call, create, path, follows, grant, post, setFollow, inbox, socket } = await fixture(t);
  const root = (await post(owner, 'Sujet')).data.comment;
  const child = (await post(editor, 'Ancienne réponse', { parentId: root.id })).data.comment;
  const nested = (await post(owner, 'Ancienne réponse imbriquée', { parentId: child.id })).data.comment;
  assert.deepEqual((await call(reader, follows)).data.commentIds, []);
  assert.equal((await call(outsider, follows)).status, 404);
  const personal = await create(reader, 'Personnel');
  const remote = (await call(reader, `/api/boards/${personal.id}/comments`, 'POST', { text: 'Autre fil' })).data.comment;
  assert.equal((await setFollow(reader, remote.id)).status, 404);

  const personalLive = socket(reader, personal.id);
  const boardLive = socket(owner);
  t.after(async () => { await personalLive.close(); await boardLive.close(); });
  await Promise.all([personalLive.open, boardLive.open]);
  const ownerFrames = [];
  boardLive.socket.on('message', (raw) => ownerFrames.push(JSON.parse(raw.toString())));
  assert.deepEqual((await setFollow(reader, nested.id)).data, { commentId: root.id, following: true });
  assert.deepEqual((await setFollow(reader, root.id)).data, { commentId: root.id, following: true });
  assert.deepEqual(await personalLive.next(({ type }) => type === 'comment-follows-changed'), { type: 'comment-follows-changed' });
  assert.deepEqual((await call(reader, follows)).data.commentIds, [root.id]);
  assert.deepEqual((await call(owner, follows)).data.commentIds, [root.id], 'the author of the thread');
  assert.equal('commentIds' in (await call(owner, path)).data, false);
  const other = (await post(owner, 'Autre sujet')).data.comment;
  await boardLive.next(({ type, comment }) => type === 'comment' && comment.id === other.id);
  assert.equal(ownerFrames.some(({ type }) => type === 'comment-follows-changed'), false);
  assert.equal((await inbox(reader)).data.unreadCount, 0);

  await setFollow(owner, root.id);
  await setFollow(editor, root.id);
  const announced = (await post(owner, 'Tous et Camille', {
    parentId: nested.id, mentionBoard: true, mentions: [editor.id],
  })).data.comment;
  for (const [user, kind] of [[reader, 'board-mention'], [editor, 'mention'], [owner, 'board-mention']]) {
    const page = (await inbox(user)).data;
    assert.equal(page.notifications.length, user === owner ? 2 : 1, 'the author of the thread already heard of the first reply');
    assert.equal(page.notifications[0].commentId, announced.id);
    assert.equal(page.notifications[0].kind, kind);
  }
  const direct = (await post(editor, 'Réponse suivie', { parentId: nested.id })).data.comment;
  await personalLive.next(({ type }) => type === 'notifications-changed');
  const personalInbox = (await inbox(reader)).data;
  assert.equal(personalInbox.notifications[0].kind, 'thread-reply');
  assert.equal(personalInbox.notifications[0].commentId, direct.id);
  assert.equal((await inbox(editor)).data.notifications.length, 1);
  assert.equal((await inbox(owner)).data.notifications[0].kind, 'thread-reply');
  await call(owner, `${path}/comments/${root.id}`, 'PATCH', { resolved: true });

  assert.deepEqual((await setFollow(reader, child.id, false)).data, { commentId: root.id, following: false });
  assert.deepEqual((await setFollow(reader, root.id, false)).data, { commentId: root.id, following: false });
  await post(editor, 'Après désabonnement', { parentId: root.id });
  assert.deepEqual((await inbox(reader)).data, personalInbox);
  await setFollow(reader, root.id);
  assert.equal((await call(owner, `${path}/share?email=${encodeURIComponent(reader.email)}`, 'DELETE')).status, 200);
  assert.equal((await call(reader, follows)).status, 404);
  await grant(reader, 'viewer');
  assert.deepEqual((await call(reader, follows)).data.commentIds, []);
  await post(editor, 'Après nouvelle invitation', { parentId: root.id });
  assert.equal((await inbox(reader)).data.unreadCount, 0);

  const db = new DatabaseSync(database.path);
  try {
    db.exec(`CREATE TRIGGER test_thread_reply_failure BEFORE INSERT ON notifications WHEN NEW.kind = 'thread-reply'
      BEGIN SELECT RAISE(ABORT, 'synthetic watcher delivery failure'); END;`);
    assert.equal((await post(owner, 'Ne doit pas subsister', { parentId: root.id })).status, 500);
    const comments = (await call(owner, path)).data.comments;
    assert.equal(comments.some(({ text }) => text === 'Ne doit pas subsister'), false);
    assert.equal((await inbox(editor)).data.notifications.length, 1);
    db.exec('DROP TRIGGER test_thread_reply_failure;');
    assert.equal((await call(owner, path, 'DELETE')).status, 200);
    assert.equal(db.prepare('SELECT count(*) AS count FROM comment_follows WHERE board_id = ?').get(board.id).count, 0);
  } finally {
    db.close();
  }
});

test('legacy Inbox migration preserves existing read state, indices and high-water ordinals after an aborted upgrade', { timeout: 15_000 }, async (t) => {
  const { database, board, owner, reader, call, post, setFollow, inbox, stop, restart } = await fixture(t);
  const root = (await post(owner, 'Premier rappel', { mentions: [reader.id] })).data.comment;
  await post(owner, 'Autre rappel', { mentions: [reader.id] });
  const invalidRow = (await post(owner, 'Cas de restauration synthétique')).data.comment;
  const [{ id: markRead }] = (await inbox(reader)).data.notifications;
  await call(reader, `/api/notifications/${markRead}`, 'PATCH', { read: true });
  const before = (await inbox(reader)).data;
  const firstPage = (await inbox(reader, '?limit=1')).data;
  await stop();

  const legacy = new DatabaseSync(database.path);
  let priorRows;
  try {
    const { sql } = legacy.prepare("SELECT sql FROM sqlite_schema WHERE name = 'notifications'").get();
    const legacyTable = sql.replace('CREATE TABLE notifications', 'CREATE TABLE notifications_legacy').replace(", 'thread-reply'", '');
    legacy.exec(`
      BEGIN IMMEDIATE;
      ${legacyTable};
      INSERT INTO notifications_legacy SELECT * FROM notifications;
      DROP TABLE notifications;
      ALTER TABLE notifications_legacy RENAME TO notifications;
      UPDATE sqlite_sequence SET seq = 5000 WHERE name = 'notifications';
      COMMIT;
    `);
    priorRows = legacy.prepare('SELECT ordinal, id, kind, read FROM notifications ORDER BY ordinal').all();
    legacy.exec('PRAGMA ignore_check_constraints = ON;');
    legacy.prepare(`INSERT INTO notifications (id, recipient_id, board_id, comment_id, kind)
      VALUES (?, ?, ?, ?, 'fixture-error')`).run(randomUUID(), reader.id, board.id, invalidRow.id);
    legacy.exec('PRAGMA ignore_check_constraints = OFF;');
    await assert.rejects(restart(), /CHECK constraint failed/);
    const afterFailure = legacy.prepare("SELECT sql FROM sqlite_schema WHERE name = 'notifications'").get();
    assert.equal(afterFailure.sql.includes("'thread-reply'"), false);
    assert.equal(legacy.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'notifications_thread_upgrade'").get(), undefined);
    assert.deepEqual(legacy.prepare("SELECT ordinal, id, kind, read FROM notifications WHERE kind = 'mention' ORDER BY ordinal").all(), priorRows);
    assert.equal(legacy.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'notifications'").get().seq, 5001);
    legacy.prepare("DELETE FROM notifications WHERE kind = 'fixture-error'").run();
  } finally {
    legacy.close();
  }

  await restart();
  assert.deepEqual((await inbox(reader)).data, before);
  assert.deepEqual((await inbox(reader, `?limit=1&cursor=${firstPage.nextCursor}`)).data.notifications, [before.notifications[1]]);
  assert.equal((await setFollow(reader, root.id)).status, 200);
  await post(owner, 'Nouvelle réponse', { parentId: root.id });
  const latest = (await inbox(reader)).data;
  assert.deepEqual(latest.notifications.slice(1), before.notifications);
  assert.equal(latest.notifications[0].kind, 'thread-reply');
  const upgraded = new DatabaseSync(database.path, { readOnly: true });
  try {
    assert.deepEqual(upgraded.prepare("SELECT ordinal, id, kind, read FROM notifications WHERE kind = 'mention' ORDER BY ordinal").all(), priorRows);
    assert.equal(upgraded.prepare("SELECT ordinal FROM notifications WHERE kind = 'thread-reply'").get().ordinal, 5002);
    const names = upgraded.prepare('PRAGMA index_list(notifications)').all().map(({ name }) => name);
    for (const name of ['notifications_recipient', 'notifications_unread', 'notifications_board']) assert.ok(names.includes(name));
    assert.deepEqual(upgraded.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    upgraded.close();
  }
});
