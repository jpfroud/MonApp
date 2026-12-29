import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { EventEmitter, once } from 'node:events';
import { WebSocket } from 'ws';
import { account, connectBoard, request, startServer } from './support.mjs';

async function attentionBoard(t) {
  const app = await startServer(':memory:', { secureCookies: false });
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
  });
  const [owner, editor, reader, commenter] = await Promise.all(['Jo', 'Anne', 'Nour', 'Sami'].map(name => account(app.url, name)));
  const send = (endpoint, method = 'GET', body) => request(app.url, endpoint, { cookie: owner.cookie, method, body });
  const created = await send('/api/boards', 'POST', { name: 'Atelier en direct' });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const grant = (user, role) => send(`/api/boards/${boardId}/share`, 'POST', { email: user.email, role });
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer'], [commenter, 'commenter']]) {
    assert.equal((await grant(member, role)).status, 200);
  }
  async function open(user, query) {
    const live = connectBoard(app.url, boardId, user.cookie, query);
    sockets.push(live);
    await live.open;
    await live.next(message => message.type === 'snapshot');
    return live;
  }
  return { owner, editor, reader, commenter, open, grant };
}

test('a reader follows only the selected participant across active tabs and leaves cleanly', { timeout: 15_000 }, async (t) => {
  const { owner, reader, commenter, open } = await attentionBoard(t);
  const [presenter, follower, passive] = await Promise.all([open(owner), open(reader), open(commenter)]);
  const others = [];
  passive.socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString());
    if (message.type === 'follow-view') others.push(message);
  });
  const first = { x: 200, y: 100, zoom: 1.75 };
  presenter.send({ type: 'view', view: first });
  presenter.send({ type: 'presence', x: 11, y: 12 });
  const ownerPresent = (message, x) => message.type === 'presence' && message.peers.some(peer => peer.userId === owner.id && peer.x === x);
  const presence = await passive.next(message => ownerPresent(message, 11));
  assert.equal(Object.hasOwn(presence.peers.find(peer => peer.userId === owner.id), 'view'), false);

  follower.send({ type: 'follow', userId: owner.id });
  assert.deepEqual(await follower.next(message => message.type === 'follow-view'), { type: 'follow-view', userId: owner.id, view: first });
  presenter.send({ type: 'follow', userId: reader.id });
  assert.deepEqual(await presenter.next(message => message.type === 'follow-ended'), { type: 'follow-ended', userId: reader.id });
  // L’écran de la personne suivie, pour montrer le même cadre ; une mesure seule ou démesurée est refusée.
  const framed = { x: 201, y: 100, zoom: 1.75, width: 390, height: 844 };
  presenter.send({ type: 'view', view: { ...framed, name: 'ignoré' } });
  assert.deepEqual((await follower.next(message => message.type === 'follow-view' && message.view.x === framed.x)).view, framed);
  for (const size of [{ width: 390 }, { width: 0, height: 844 }, { width: 390, height: 20_001 }, { width: '390', height: 844 }]) {
    assert.equal((await follower.answer({ type: 'view', view: { x: 0, y: 0, zoom: 1, ...size } })).code, 'invalid_request');
  }
  follower.send({ type: 'view', view: { x: 0, y: 0, zoom: 5 } });
  assert.equal((await follower.next(message => message.type === 'error')).code, 'invalid_request');

  const secondTab = await open(owner);
  const second = { x: -400, y: 44, zoom: 0.0001 };
  secondTab.send({ type: 'view', view: second });
  secondTab.send({ type: 'presence', x: 31, y: 32 });
  assert.deepEqual((await follower.next(message => message.type === 'follow-view' && message.view.x === second.x)).view, second);
  await passive.next(message => ownerPresent(message, 31));
  assert.deepEqual(others, []);

  await secondTab.close();
  const afterTab = { x: 5, y: 10, zoom: 4 };
  presenter.send({ type: 'view', view: afterTab });
  assert.deepEqual((await follower.next(message => message.type === 'follow-view' && message.view.x === afterTab.x)).view, afterTab);

  follower.send({ type: 'follow', userId: null });
  follower.send({ type: 'presence', x: 77, y: 12 });
  await presenter.next(message => message.type === 'presence' && message.peers.some(peer => peer.userId === reader.id && peer.x === 77));
  const afterUnfollow = [];
  follower.socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString());
    if (message.type === 'follow-view') afterUnfollow.push(message.view);
  });
  const latest = { x: 70, y: 90, zoom: 2 };
  presenter.send({ type: 'view', view: latest });
  presenter.send({ type: 'presence', x: 81, y: 7 });
  await follower.next(message => ownerPresent(message, 81));
  assert.equal(afterUnfollow.some(view => view.x === latest.x), false);

  follower.send({ type: 'follow', userId: owner.id });
  await follower.next(message => message.type === 'follow-view' && message.view.x === latest.x);
  await presenter.close();
  assert.deepEqual(await follower.next(message => message.type === 'follow-ended'), { type: 'follow-ended', userId: owner.id });
});

test('only editors request focus and requests are targeted or room-scoped with an account cooldown', { timeout: 15_000 }, async (t) => {
  const { owner, editor, reader, commenter, open, grant } = await attentionBoard(t);
  const current = user => open(user, [['followControls', '1'], ['account', user.id]]);
  const [first, duplicate, host, viewer, member] = await Promise.all([current(owner), current(owner), open(editor), current(reader), open(commenter)]);
  const [viewerRequests, memberRequests] = [viewer, member].map(live => {
    const requests = [];
    live.socket.on('message', (raw) => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'focus-request') requests.push(message);
    });
    return requests;
  });
  viewer.send({ type: 'focus-request' });
  assert.equal((await viewer.next(message => message.type === 'error')).code, 'forbidden');
  first.send({ type: 'focus-request', userId: randomUUID() });
  assert.equal((await first.next(message => message.type === 'error')).code, 'participant_not_found');
  first.send({ type: 'focus-request', userId: commenter.id });
  assert.deepEqual(await member.next(message => message.type === 'focus-request'), { type: 'focus-request', userId: owner.id, name: owner.name });
  duplicate.send({ type: 'focus-request' });
  assert.equal((await duplicate.next(message => message.type === 'error')).code, 'focus_rate_limited');

  host.send({ type: 'focus-request' });
  const message = { type: 'focus-request', userId: editor.id, name: editor.name, mode: 'ask' };
  for (const socket of [first, duplicate, viewer]) {
    assert.deepEqual(await socket.next(item => item.type === 'focus-request' && item.userId === editor.id), message);
  }
  assert.deepEqual(viewerRequests, [message]);

  assert.equal((await grant(editor, 'viewer')).status, 200);
  await host.next(item => item.type === 'snapshot' && item.board.role === 'viewer');
  host.send({ type: 'focus-request' });
  assert.equal((await host.next(item => item.type === 'error')).code, 'forbidden');
  assert.deepEqual(memberRequests.map(({ userId }) => userId), [owner.id], 'an older page would follow at once: an editor’s proposal never reaches it');
});

test('a reaction attributes the authorized sender and stays out of board history', { timeout: 15_000 }, async (t) => {
  const { owner, reader, commenter, open, grant } = await attentionBoard(t);
  const [host, viewer, member, memberTab] = await Promise.all([open(owner), open(reader), open(commenter), open(commenter)]);
  viewer.send({ type: 'reaction', kind: 'approve' });
  assert.equal((await viewer.next(message => message.type === 'error')).code, 'forbidden');
  member.send({ type: 'reaction', kind: 'unknown' });
  assert.equal((await member.next(message => message.type === 'error')).code, 'invalid_request');
  const id = randomUUID();
  member.send({ type: 'reaction', kind: 'celebrate', name: 'Falsifié', userId: owner.id, id });
  const packet = await viewer.next(message => message.type === 'reactions');
  const [reaction] = packet.reactions;
  assert.deepEqual({ ...reaction, id: undefined }, { id: undefined, userId: commenter.id, name: commenter.name, kind: 'celebrate' });
  assert.notEqual(reaction.id, id);
  assert.deepEqual(await host.next(message => message.type === 'reactions'), packet);
  memberTab.send({ type: 'reaction', kind: 'laugh' });
  assert.equal((await memberTab.next(message => message.type === 'error')).code, 'reaction_rate_limited');
  const late = await open(reader);
  viewer.send({ type: 'presence', x: 17, y: 10 });
  await late.next(message => message.type === 'presence' && message.peers.some(peer => peer.userId === reader.id && peer.x === 17));
  assert.equal((await grant(commenter, 'viewer')).status, 200);
  const snapshot = await member.next(message => message.type === 'snapshot' && message.board.role === 'viewer');
  assert.equal(snapshot.revision, 0);
  assert.equal(Object.hasOwn(snapshot, 'reactions'), false);
  member.send({ type: 'reaction', kind: 'think' });
  await member.next(message => message.type === 'error' && message.code === 'forbidden');
});

test('only the pressured recipient catches up to the latest full presence in a quiet room', async t => {
  const ticks = new EventEmitter();
  const realInterval = globalThis.setInterval;
  const intervalMock = t.mock.method(globalThis, 'setInterval', (callback, ...args) => realInterval(
    callback.name !== 'flushPresence' ? callback : (...values) => {
      callback(...values);
      ticks.emit('presence');
    }, ...args,
  ));
  const { owner, editor, reader, open } = await attentionBoard(t);
  intervalMock.mock.restore();
  async function twoPresenceTicks() {
    const signal = AbortSignal.timeout(4000);
    await once(ticks, 'presence', { signal });
    await once(ticks, 'presence', { signal });
  }

  const originalSend = WebSocket.prototype.send;
  const realBuffer = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'bufferedAmount').get;
  let readerServerSocket;
  let ownerServerSocket;
  let deliveredToReader = 0;
  let deliveredToOwner = 0;
  t.mock.method(WebSocket.prototype, 'send', function (message, ...args) {
    if (typeof message === 'string') {
      if (message.startsWith('{"type":"snapshot"')) {
        // Un contenu complet part en morceaux : l’enveloppe d’abord, puis les octets de la scène.
        const role = JSON.parse(message.endsWith('"objects":') ? `${message}[]}` : message).board.role;
        if (role === 'viewer') readerServerSocket = this;
        if (role === 'owner') ownerServerSocket = this;
      } else if (message.startsWith('{"type":"presence"')) {
        if (this === readerServerSocket) deliveredToReader++;
        if (this === ownerServerSocket) deliveredToOwner++;
      }
    }
    return Reflect.apply(originalSend, this, [message, ...args]);
  });
  const [healthy, departing, delayed] = await Promise.all([open(owner), open(editor), open(reader)]);
  assert.ok(readerServerSocket && ownerServerSocket && readerServerSocket !== ownerServerSocket);
  const peersWith = (state, user, x) => state.type === 'presence'
    && state.peers.some(peer => peer.userId === user.id && peer.x === x);
  const allPresent = state => peersWith(state, owner, 33) && state.peers.length === 3;
  const latest = state => peersWith(state, owner, 33) && state.peers.length === 2
    && state.peers.some(peer => peer.userId === reader.id) && state.peers.every(peer => peer.userId !== editor.id);
  healthy.send({ type: 'presence', x: 33, y: 34 });
  await Promise.all([healthy.next(allPresent), delayed.next(allPresent)]);

  let blocked = true;
  let pressuredReads = 0;
  Object.defineProperty(readerServerSocket, 'bufferedAmount', { configurable: true, get() {
    if (!blocked) return Reflect.apply(realBuffer, this, []);
    pressuredReads += 1;
    return 300 * 1024;
  } });
  try {
    const beforePressure = deliveredToReader;
    departing.send({ type: 'presence', x: 44, y: 45 });
    await healthy.next(state => peersWith(state, editor, 44));
    await departing.close();
    const expected = await healthy.next(latest);
    assert.ok(pressuredReads >= 2);
    assert.equal(deliveredToReader, beforePressure);

    const healthyAfterDeparture = deliveredToOwner;
    const pressureBeforeQuiet = pressuredReads;
    const realStringify = JSON.stringify;
    let projections = 0;
    const stringifyMock = t.mock.method(JSON, 'stringify', (input, ...args) => {
      if (input?.type === 'presence' && Array.isArray(input.peers)) projections++;
      return realStringify(input, ...args);
    });
    try { await twoPresenceTicks(); }
    finally { stringifyMock.mock.restore(); }
    assert.ok(pressuredReads >= pressureBeforeQuiet + 2, 'The same socket remains backpressured on both quiet ticks.');
    assert.equal(projections, 0, 'No full presence payload is serialized during blocked quiet retries.');

    const caughtUp = delayed.next(latest);
    blocked = false;
    assert.deepEqual(await caughtUp, expected);
    await twoPresenceTicks();
    assert.equal(deliveredToOwner, healthyAfterDeparture, 'Healthy observers must receive no retry.');
    assert.equal(deliveredToReader, beforePressure + 1);
  } finally { delete readerServerSocket.bufferedAmount; }
});
