import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('the board follow preference is private, preserves mention priority and survives a restart', async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => {
    await app.close();
    await database.close();
  });
  const [owner, viewer, stranger] = await Promise.all(['Lou', 'Jo', 'Yanis'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const created = await call(owner, '/api/boards', 'POST', { name: 'Tableau suivi' });
  assert.equal(created.status, 201);
  const board = `/api/boards/${created.data.board.id}`;
  const preferences = `${board}/comment-follows`;
  assert.equal((await call(owner, `${board}/share`, 'POST', { email: viewer.email, role: 'viewer' })).status, 200);

  async function pinned(user, suffix = '', method = 'GET', body, accountId = user.id) {
    const headers = new Headers({ Cookie: user.cookie, 'X-Canevif-Account': accountId });
    if (body) headers.set('Content-Type', 'application/json');
    const response = await fetch(`${app.url}${preferences}${suffix}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return { status: response.status, data: await response.json() };
  }

  async function comment(text, extra) {
    const result = await call(owner, `${board}/comments`, 'POST', { text, ...extra });
    assert.equal(result.status, 201);
    return result.data.comment.id;
  }

  assert.deepEqual((await call(viewer, preferences)).data, { commentIds: [] });
  assert.deepEqual((await pinned(viewer)).data, { commentIds: [], followAll: false, mutedCommentIds: [] });
  assert.equal((await pinned(stranger)).status, 404);
  assert.equal((await pinned(viewer, '', 'PATCH', { followAll: true }, owner.id)).data.code, 'comment_account_changed');
  assert.equal((await call(viewer, preferences, 'PATCH', { followAll: true })).status, 403);
  assert.equal((await pinned(viewer, '', 'PATCH', { followAll: true, extra: true })).status, 400);

  const explicit = await comment('Fil choisi');
  assert.deepEqual((await call(viewer, `${preferences}/${explicit}`, 'PUT')).data, { commentId: explicit, following: true });
  assert.deepEqual((await pinned(viewer, '', 'PATCH', { followAll: true })).data, { followAll: true, mutedCommentIds: [] });
  assert.deepEqual((await pinned(owner)).data, { commentIds: [explicit], followAll: false, mutedCommentIds: [] });
  const automatic = await comment('Ouverture suivie automatiquement');
  assert.deepEqual((await pinned(viewer, `/${automatic}`, 'DELETE')).data, {
    commentId: automatic, following: false, commentIds: [explicit], followAll: true, mutedCommentIds: [automatic],
  });
  await comment('Réponse en sourdine', { parentId: automatic });
  const direct = await comment('Mention sur un fil en sourdine', { parentId: automatic, mentions: [viewer.id] });
  const next = await comment('Autre fil du tableau');
  const inbox = await call(viewer, '/api/notifications');
  assert.deepEqual(inbox.data.notifications.map(item => [item.commentId, item.kind]), [
    [next, 'board-comment'], [direct, 'mention'], [automatic, 'board-comment'],
  ]);
  assert.equal((await call(owner, '/api/notifications')).data.unreadCount, 0);

  await app.close();
  app = await startServer(database.path);
  assert.deepEqual((await pinned(viewer)).data, { commentIds: [explicit], followAll: true, mutedCommentIds: [automatic] });
  assert.deepEqual((await pinned(viewer, '', 'PATCH', { followAll: false })).data, { followAll: false, mutedCommentIds: [automatic] });
  const manualReply = await comment('Réponse au suivi explicite', { parentId: explicit });
  await comment('Aucun suivi global sur ce fil', { parentId: next });
  const notifications = (await call(viewer, '/api/notifications')).data.notifications;
  assert.equal(notifications.length, 4);
  assert.deepEqual([notifications[0].commentId, notifications[0].kind], [manualReply, 'thread-reply']);

  assert.equal((await call(owner, `${board}/archive`, 'POST')).status, 200);
  assert.equal((await call(owner, `${board}/restore`, 'POST')).status, 200);
  assert.equal((await pinned(viewer)).status, 404);
  assert.equal((await call(owner, `${board}/share`, 'POST', { email: viewer.email, role: 'viewer' })).status, 200);
  assert.deepEqual((await pinned(viewer)).data, { commentIds: [], followAll: false, mutedCommentIds: [] });
});
