import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account, connectBoard, designate, request, startServer, temporaryDatabase } from './support.mjs';

async function atelier(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const sockets = [];
  t.after(async () => { for (const socket of sockets) await socket.close(); await app.close(); await database.close(); });
  const [owner, editor, reader] = await Promise.all(['Nour', 'Camille', 'Luc'].map(name => account(app.url, name)));
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body });
  const { data } = await call(owner, '/api/boards', 'POST', { name: 'Atelier' });
  const path = `/api/boards/${data.board.id}`;
  await call(owner, `${path}/share`, 'POST', { email: editor.email, role: 'editor' });
  await call(owner, `${path}/share`, 'POST', { email: reader.email, role: 'viewer' });
  const open = async person => {
    const socket = connectBoard(app.url, data.board.id, person.cookie, [['reactionBursts', '1']]);
    sockets.push(socket);
    await socket.open;
    return socket;
  };
  return { app, boardId: data.board.id, owner, editor, reader, call, path, open };
}

test('no reaction names anyone while a private round runs, and they return after it', { timeout: 20_000 }, async t => {
  const { owner, editor, call, path, open } = await atelier(t);
  const [host, writer] = [await open(owner), await open(editor)];
  const started = await call(owner, `${path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  const seen = [];
  host.socket.on('message', raw => { const message = JSON.parse(String(raw)); if (message.type === 'reactions') seen.push(message); });
  for (const person of [writer, host]) {
    person.socket.send(JSON.stringify({ type: 'reaction', kind: 'applaud' }));
    assert.equal((await person.next(({ type }) => type === 'error')).code, 'reactions_paused');
  }
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(seen, []);
  const ended = await call(owner, `${path}/private-workshop`, 'POST', { action: 'close', roundId: started.data.round.id });
  assert.equal(ended.status, 200, JSON.stringify(ended.data));
  await new Promise(resolve => setTimeout(resolve, 200));
  writer.socket.send(JSON.stringify({ type: 'reaction', kind: 'applaud' }));
  assert.equal((await host.next(({ type }) => type === 'reactions')).reactions[0].userId, editor.id);
});

test('the laser is seen by everyone while its author hides the cursor', { timeout: 15_000 }, async t => {
  const { app, boardId, owner, editor, reader, open } = await atelier(t);
  await designate(app.url, boardId, owner, editor);
  const [animator, viewer] = [await open(editor), await open(reader)];
  animator.socket.send(JSON.stringify({ type: 'presence', x: 0, y: 0, active: false }));
  animator.socket.send(JSON.stringify({ type: 'laser', points: [{ x: 5, y: 6 }, { x: 7, y: 8 }] }));
  const { trails } = await viewer.next(({ type }) => type === 'laser');
  assert.equal(trails[0].userId, editor.id);
});

test('the author of a thread follows it, hears of replies and can stop', { timeout: 15_000 }, async t => {
  const { owner, editor, reader, call, path } = await atelier(t);
  const post = (person, text, options = {}) => call(person, `${path}/comments`, 'POST', { text, ...options });
  const followed = async person => (await call(person, `${path}/comment-follows`)).data.commentIds;
  const unread = async person => (await call(person, '/api/notifications')).data.unreadCount;
  const thread = (await post(editor, 'Une idée')).data.comment.id;
  assert.deepEqual([await followed(editor), await followed(owner), await followed(reader)], [[thread], [], []]);
  await post(owner, 'Une réponse', { parentId: thread });
  assert.deepEqual([await unread(editor), await followed(owner)], [1, []], 'answering is not opening a thread');
  assert.equal((await call(editor, `${path}/comment-follows/${thread}`, 'DELETE')).status, 200);
  await post(owner, 'Encore', { parentId: thread });
  await post(editor, 'Je réponds', { parentId: thread });
  await post(owner, 'Et encore', { parentId: thread });
  assert.deepEqual([await unread(editor), await followed(editor)], [1, []], 'an own reply does not follow again');
});
