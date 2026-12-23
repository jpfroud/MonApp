import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { account, connectBoard, request, startServer } from './support.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==', 'base64');

test('un tableau chargé de photos s’ouvre et reste ouvert, un client vraiment en retard est coupé', { timeout: 60_000 }, async t => {
  const app = await startServer(':memory:', { secureCookies: false });
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
  });
  const owner = await account(app.url, 'Photos');
  const created = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Photos' } });
  const boardId = created.data.board.id;
  // Socket du serveur qui a remis le dernier contenu complet.
  let served;
  const { send } = WebSocket.prototype;
  t.mock.method(WebSocket.prototype, 'send', function (message, ...args) {
    if (message.length > 1024 && String(message.slice(0, 20)).startsWith('{"type":"snapshot"')) served = this;
    return Reflect.apply(send, this, [message, ...args]);
  });
  const open = async () => {
    const live = connectBoard(app.url, boardId, owner.cookie);
    sockets.push(live);
    const closed = once(live.socket, 'close');
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    return { live, snapshot, closed };
  };
  const image = index => ({ id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'image', x: index * 120, y: 0, w: 100, h: 100,
    url: `data:image/png;base64,${Buffer.concat([png, randomBytes(225_000)]).toString('base64')}` } });
  const add = async ({ live, snapshot }, op) => {
    live.send({ type: 'op', draftScope: snapshot.draftScope, op });
    return live.next(message => (message.type === 'op' && message.op.id === op.id) || message.type === 'error');
  };

  const writer = await open();
  for (let index = 0; index < 34; index += 1) assert.equal((await add(writer, image(index))).type, 'op');

  const visitor = await open();
  assert.equal(visitor.snapshot.objects.length, 34);
  const visited = served;
  const note = { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', text: 'Après les photos', x: 0, y: 200, w: 120, h: 120 } };
  assert.equal((await add(visitor, note)).type, 'op');
  assert.equal(visitor.live.socket.readyState, WebSocket.OPEN);

  // Le contenu complet est parti : il n’excuse plus aucun retard.
  Object.defineProperty(visited, 'bufferedAmount', { configurable: true, get: () => 9 * 1024 * 1024 });
  await add(writer, { ...note, id: randomUUID(), object: { ...note.object, id: randomUUID() } });
  assert.equal((await visitor.closed)[0], 1013);
});
