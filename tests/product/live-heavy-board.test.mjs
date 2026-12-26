import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { account, connectBoard, request, startServer } from './support.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==', 'base64');

/** Un tableau de 34 photos, plus de 10 Mo, et de quoi l’ouvrir. */
async function heavyBoard(t) {
  const app = await startServer(':memory:', { secureCookies: false });
  const sockets = [];
  t.after(async () => {
    for (const { socket } of sockets) socket.terminate();
    await app.close();
  });
  const [owner, member] = await Promise.all(['Photos', 'Membre'].map(name => account(app.url, name)));
  const send = (path, body) => request(app.url, path, { cookie: owner.cookie, method: 'POST', body });
  const boardId = (await send('/api/boards', { name: 'Photos' })).data.board.id;
  const share = async role => assert.equal((await send(`/api/boards/${boardId}/share`, { email: member.email, role })).status, 200);
  // Socket du serveur qui a remis le dernier contenu complet.
  const served = { socket: undefined };
  const { send: write } = WebSocket.prototype;
  t.mock.method(WebSocket.prototype, 'send', function (message, ...args) {
    if (message.length > 1024 && String(message.slice(0, 20)).startsWith('{"type":"snapshot"')) served.socket = this;
    return Reflect.apply(write, this, [message, ...args]);
  });
  const open = async user => {
    const live = connectBoard(app.url, boardId, user.cookie);
    sockets.push(live);
    const closed = once(live.socket, 'close');
    await live.open;
    return { live, closed, snapshot: await live.next(message => message.type === 'snapshot') };
  };
  const add = async ({ live, snapshot }, object) => {
    const op = { id: randomUUID(), kind: 'create', object: { id: randomUUID(), y: 0, w: 100, h: 100, ...object } };
    live.send({ type: 'op', draftScope: snapshot.draftScope, op });
    assert.equal((await live.next(message => (message.type === 'op' && message.op.id === op.id) || message.type === 'error')).type, 'op');
  };
  const writer = await open(owner);
  for (let index = 0; index < 34; index += 1) await add(writer, { type: 'image', x: index * 120,
    url: `data:image/png;base64,${Buffer.concat([png, randomBytes(225_000)]).toString('base64')}` });
  return { add, member, open, owner, served, share, writer };
}

test('un tableau chargé de photos s’ouvre et reste ouvert, un client vraiment en retard est coupé', { timeout: 60_000 }, async t => {
  const { add, open, owner, served, writer } = await heavyBoard(t);
  const visitor = await open(owner);
  assert.equal(visitor.snapshot.objects.length, 34);
  const { socket } = served;
  const note = { type: 'sticky', text: 'Après les photos', x: 0, y: 200, w: 120, h: 120 };
  await add(visitor, note);
  assert.equal(visitor.live.socket.readyState, WebSocket.OPEN);

  // Le contenu complet est parti : il n’excuse plus aucun retard.
  Object.defineProperty(socket, 'bufferedAmount', { configurable: true, get: () => 9 * 1024 * 1024 });
  await add(writer, note);
  assert.equal((await visitor.closed)[0], 1013);
});

test('un client qui ne lit plus est coupé au lieu d’empiler des tableaux entiers', { timeout: 60_000 }, async t => {
  const { member, open, served, share } = await heavyBoard(t);
  await share('editor');
  const stalled = await open(member);
  const { socket } = served;
  const size = JSON.stringify(stalled.snapshot).length;
  stalled.live.socket.pause();
  // Chaque changement de droit renvoie le tableau entier.
  for (let turn = 0; turn < 8; turn += 1) await share(turn % 2 ? 'editor' : 'viewer');
  assert.notEqual(socket.readyState, WebSocket.OPEN);
  assert.ok(socket.bufferedAmount < size * 3, `${socket.bufferedAmount} octets en attente pour un tableau de ${size}`);
});
