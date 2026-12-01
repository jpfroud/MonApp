import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, author, reader, outsider] = await Promise.all([
    account(app.url, 'Nour'), account(app.url, 'Camille'), account(app.url, 'Luc'), account(app.url, 'Morgan'),
  ]);
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const create = async (user, name) => (await call(user, '/api/boards', 'POST', { name })).data.board;
  const board = await create(owner, 'Discussion');
  const path = `/api/boards/${board.id}`;
  const comments = `${path}/comments`;
  const grant = (user, role) => call(owner, `${path}/share`, 'POST', { email: user.email, role });
  const post = (user, text, fields = {}) => call(user, comments, 'POST', { text, ...fields });
  const edit = (user, id, text, expectedVersion) => call(user, `${comments}/${id}`, 'PATCH', { text, expectedVersion });
  const remove = (user, id, expectedVersion) => call(user, `${comments}/${id}?expectedVersion=${expectedVersion}`, 'DELETE');
  await grant(author, 'commenter');
  await grant(reader, 'viewer');
  return {
    database, owner, author, reader, outsider, board, path, comments, call, create, grant, post, edit, remove,
    socket: (user, id = board.id) => connectBoard(app.url, id, user.cookie),
    inbox: (user) => call(user, '/api/notifications'),
    search: async (user, query) => (await call(user, '/api/search', 'POST', { query })).data.results,
    async stop() { await app.close(); },
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

test('only the active author edits, with optimistic versions and previews refreshed privately', { timeout: 15_000 }, async (t) => {
  const { owner, author, reader, outsider, path, comments, call, create, post, grant, edit, remove, socket, inbox, search } = await fixture(t);
  const original = (await post(author, 'Ancien texte visible', { mentions: [reader.id] })).data.comment;
  assert.deepEqual([original.version, original.editedAt, original.deletedAt], [0, null, null]);
  assert.equal((await search(reader, 'ancien'))[0].sourceId, original.id);
  const personal = await create(reader, 'Tableau personnel');
  const recipientSocket = socket(reader, personal.id);
  const boardSocket = socket(owner);
  t.after(async () => { await recipientSocket.close(); await boardSocket.close(); });
  await Promise.all([recipientSocket.open, boardSocket.open]);
  const boardFrames = [];
  boardSocket.socket.on('message', (raw) => boardFrames.push(JSON.parse(raw.toString())));
  const other = (await create(author, 'Autre discussion')).id;
  assert.equal((await call(author, `/api/boards/${other}/comments/${original.id}`, 'PATCH', { text: 'Autre', expectedVersion: 0 })).status, 404);
  assert.equal((await edit(owner, original.id, 'Modération de texte', 0)).status, 403);
  assert.equal((await remove(owner, original.id, 0)).status, 403);
  assert.equal((await edit(reader, original.id, 'Lecteur', 0)).status, 403);
  assert.equal((await edit(outsider, original.id, 'Tiers', 0)).status, 404);
  assert.equal((await edit(author, original.id, 'Non sûr', Number.MAX_SAFE_INTEGER + 1)).status, 400);
  assert.equal((await edit(author, original.id, 'Trop long'.repeat(600), 0)).status, 400);
  assert.equal((await call(author, `${comments}/${original.id}`, 'DELETE')).status, 400);
  assert.equal((await call(author, `${comments}/${original.id}`, 'PATCH', { text: 'Mélange', resolved: true, expectedVersion: 0 })).status, 400);

  const edited = await edit(author, original.id, '  Texte révisé  ', 0);
  assert.equal(edited.status, 200);
  assert.equal(edited.data.comment.id, original.id);
  assert.equal(edited.data.comment.version, 1);
  assert.equal(edited.data.comment.text, 'Texte révisé');
  assert.deepEqual(await search(reader, 'ancien'), []);
  assert.equal((await search(reader, 'révisé'))[0].sourceId, original.id);
  assert.ok(edited.data.comment.editedAt);
  assert.deepEqual((await boardSocket.next(({ type, comment }) => type === 'comment' && comment.id === original.id && comment.version === 1)).comment, edited.data.comment);
  assert.deepEqual(await recipientSocket.next(({ type }) => type === 'notifications-changed'), { type: 'notifications-changed' });
  assert.equal(boardFrames.some(({ type }) => type === 'notifications-changed'), false);
  const preview = (await inbox(reader)).data;
  assert.deepEqual(preview.notifications.map(({ snippet, read }) => [snippet, read]), [['Texte révisé', false]]);
  assert.equal(preview.unreadCount, 1);
  assert.deepEqual((await edit(author, original.id, 'Texte révisé', 1)).data, edited.data);

  const resolved = await call(owner, `${comments}/${original.id}`, 'PATCH', { resolved: true });
  assert.equal(resolved.data.comment.resolved, true);
  assert.equal(resolved.data.comment.version, 2);
  assert.equal(resolved.data.comment.editedAt, edited.data.comment.editedAt);
  assert.deepEqual((await call(owner, `${comments}/${original.id}`, 'PATCH', { resolved: true })).data, resolved.data);
  const fresh = await edit(author, original.id, 'Avec une base ancienne', 1);
  assert.equal(fresh.status, 409);
  assert.equal(fresh.data.code, 'comment_changed');
  assert.deepEqual(fresh.data.comment, resolved.data.comment);

  const simultaneous = await Promise.all([
    edit(author, original.id, 'Première version concurrente', 2),
    edit(author, original.id, 'Seconde version concurrente', 2),
  ]);
  assert.deepEqual(simultaneous.map(result => result.status).sort(), [200, 409]);
  const winner = simultaneous.find(result => result.status === 200).data.comment;
  assert.equal(winner.version, 3);
  assert.equal(winner.resolved, true);
  assert.deepEqual(simultaneous.find(result => result.status === 409).data.comment, winner);
  assert.equal((await remove(author, original.id, 2)).data.code, 'comment_changed');
  const published = (await call(reader, path)).data.comments.find(({ id }) => id === original.id);
  assert.deepEqual(published, winner);

  await grant(author, 'viewer');
  assert.equal((await edit(author, original.id, 'Après rétrogradation', 3)).status, 403);
  assert.equal((await remove(author, original.id, 3)).status, 403);
  await call(owner, `${path}/share?email=${encodeURIComponent(author.email)}`, 'DELETE');
  assert.equal((await edit(author, original.id, 'Après retrait', 3)).status, 404);
});

test('deleting a root preserves replies, removes its Inbox record and rolls back on storage failure', { timeout: 15_000 }, async (t) => {
  const { database, owner, author, reader, board, path, call, post, edit, remove, inbox, search, stop, restart } = await fixture(t);
  const root = (await post(author, 'Racine privée supprimable', { mentions: [reader.id] })).data.comment;
  const child = (await post(owner, 'Réponse à conserver', { parentId: root.id, mentions: [reader.id] })).data.comment;
  const solo = (await post(author, 'Fil sans réponse', { mentions: [reader.id] })).data.comment;
  const follows = `${path}/comment-follows`;
  await call(reader, `${follows}/${root.id}`, 'PUT');
  await call(reader, `${follows}/${solo.id}`, 'PUT');
  await stop();
  const legacy = new DatabaseSync(database.path);
  try {
    legacy.exec('DROP TABLE comment_revisions');
  } finally {
    legacy.close();
  }
  await restart();
  assert.deepEqual((await call(reader, path)).data.comments.find(({ id }) => id === root.id), root);
  const initialInbox = (await inbox(reader)).data;
  const db = new DatabaseSync(database.path);
  try {
    db.exec(`CREATE TRIGGER test_comment_revision_failure BEFORE INSERT ON comment_revisions WHEN NEW.deleted_at IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'synthetic comment revision failure'); END;`);
    assert.equal((await remove(author, root.id, 0)).status, 500);
    assert.deepEqual((await call(reader, path)).data.comments.find(({ id }) => id === root.id), root);
    assert.deepEqual((await inbox(reader)).data, initialInbox);
    assert.equal((await search(reader, 'supprimable'))[0].sourceId, root.id);
    db.exec('DROP TRIGGER test_comment_revision_failure');
  } finally {
    db.close();
  }

  const removed = await remove(author, root.id, 0);
  const tombstone = removed.data.comment;
  assert.equal(removed.status, 200);
  assert.deepEqual([tombstone.id, tombstone.boardId, tombstone.text, tombstone.version], [root.id, board.id, '', 1]);
  assert.ok(tombstone.deletedAt);
  assert.deepEqual((await remove(author, root.id, 0)).data, removed.data);
  const after = await edit(author, root.id, 'Réactivation refusée', 1);
  assert.equal(after.data.code, 'comment_deleted');
  assert.deepEqual(after.data.comment, tombstone);
  const replies = (await call(reader, path)).data.comments;
  assert.deepEqual(replies.find(({ id }) => id === root.id), tombstone);
  assert.deepEqual(replies.find(({ id }) => id === child.id), child);
  const afterDelete = (await inbox(reader)).data;
  assert.equal(afterDelete.notifications.some(({ commentId }) => commentId === root.id), false);
  assert.deepEqual(await search(reader, 'supprimable'), []);
  assert.equal(afterDelete.notifications.find(({ commentId }) => commentId === child.id).snippet, child.text);
  assert.equal(afterDelete.unreadCount, initialInbox.unreadCount - 1);
  const continuing = await post(owner, 'Le fil continue', { parentId: root.id });
  assert.equal(continuing.status, 201);
  assert.equal((await inbox(reader)).data.notifications[0].kind, 'thread-reply');

  assert.equal((await remove(author, solo.id, 0)).status, 200);
  assert.deepEqual((await call(reader, follows)).data.commentIds, [root.id]);
  assert.equal((await call(reader, `${follows}/${solo.id}`, 'PUT')).data.code, 'comment_deleted');
  assert.equal((await post(owner, 'Réponse impossible', { parentId: solo.id })).data.code, 'comment_deleted');
  await restart();
  assert.deepEqual((await call(reader, path)).data.comments.find(({ id }) => id === root.id), tombstone);
  const persisted = new DatabaseSync(database.path, { readOnly: true });
  try {
    assert.equal(persisted.prepare('SELECT body FROM comments WHERE id = ?').get(root.id).body, '');
    assert.equal(persisted.prepare('SELECT count(*) AS count FROM notifications WHERE comment_id = ?').get(root.id).count, 0);
  } finally {
    persisted.close();
  }
});
