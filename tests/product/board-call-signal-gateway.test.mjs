import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { test } from 'node:test';
import { WebSocket, WebSocketServer } from 'ws';
import { createBoardCallSignalGateway } from '../../server/board-call-signal-gateway.mjs';

const publicOrigin = 'https://canevif.test';
const headers = { host: new URL(publicOrigin).host, origin: publicOrigin, cookie: '__Host-canevif_session=synthetic' };
const roomName = 'synthetic-room';

function signalPath(ticket, validation = false) {
  return `/signal/rtc/v1${validation ? '/validate' : ''}?${new URLSearchParams({ access_token: ticket, join_request: 'YWJjZA==' })}`;
}

async function fixture(t, { beforeValidate, beforeUpgrade, beforeVerify } = {}) {
  const sockets = new Set();
  const clients = new Set();
  const active = new Map();
  const locked = new Set();
  const relayed = [];
  const losses = [];
  const lossObserved = Promise.withResolvers();
  const webSockets = new WebSocketServer({ noServer: true, clientTracking: false });
  const relay = createServer((request, response) => {
    relayed.push('validate');
    void Promise.resolve(beforeValidate?.()).then(() => {
      if (!response.destroyed) response.end('success');
    }, () => response.destroy());
  });
  relay.on('upgrade', (request, socket, head) => {
    relayed.push('upgrade');
    void Promise.resolve(beforeUpgrade?.()).then(() => {
      if (!socket.destroyed) webSockets.handleUpgrade(request, socket, head, peer => {
        peer.on('error', () => {});
        peer.on('message', (message, binary) => peer.send(message, { binary }));
      });
    }, () => socket.destroy());
  });

  async function listen(server) {
    server.on('connection', socket => {
      sockets.add(socket);
      socket.on('error', () => {});
      socket.once('close', () => sockets.delete(socket));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return `http://127.0.0.1:${server.address().port}`;
  }

  const gateway = createBoardCallSignalGateway({
    publicOrigin, relayOrigin: await listen(relay),
    async verifyMediaToken(ticket) {
      await beforeVerify?.();
      return active.has(ticket) ? { roomName, mediaIdentity: ticket, expiresAt: Date.now() + 60_000 } : null;
    },
    resolveAdmission: (_, scope) => ({ roomName, admission: active.get(scope.mediaIdentity) }),
    isCurrentAdmission: (admission, scope) => active.get(scope.mediaIdentity) === admission,
    allowNewTransport: admission => !locked.has(admission),
    onEstablishedTransportLost(admission, transport) {
      losses.push({ admission, transport });
      lossObserved.resolve({ admission, transport });
    },
  });
  const ingress = createServer((request, response) => { void gateway.validate(request, response); });
  ingress.on('upgrade', (request, socket, head) => { void gateway.upgrade(request, socket, head); });
  const origin = await listen(ingress);
  t.after(async () => {
    gateway.close();
    for (const client of clients) client.terminate();
    for (const socket of sockets) socket.destroy();
    webSockets.close();
    await Promise.all([relay, ingress].map(server => new Promise(resolve => server.close(resolve))));
  });

  function admit(ticket, accountId = ticket) {
    const admission = Object.freeze({ accountId, sessionId: 'session', generation: 'generation', mediaIdentity: ticket, socket: {} });
    active.set(ticket, admission);
    return admission;
  }

  function validate(ticket) {
    return new Promise((resolve, reject) => {
      get(origin + signalPath(ticket, true), { headers }, response => {
        response.resume();
        response.once('end', () => resolve(response.statusCode));
      }).once('error', reject);
    });
  }

  function upgrade(ticket) {
    const peer = new WebSocket(origin.replace('http:', 'ws:') + signalPath(ticket), { headers });
    const attempted = Promise.withResolvers();
    const closed = Promise.withResolvers();
    clients.add(peer);
    peer.on('error', () => {});
    peer.once('open', () => attempted.resolve(101));
    peer.once('unexpected-response', (_, response) => {
      response.resume();
      attempted.resolve(response.statusCode);
      peer.terminate();
    });
    peer.once('close', () => {
      clients.delete(peer);
      attempted.resolve(0);
      closed.resolve();
    });
    return { peer, attempted: attempted.promise, closed: closed.promise };
  }

  return { gateway, admit, validate, upgrade, locked, relayed, losses, lost: lossObserved.promise };
}

test('a screen reservation blocks only its new validation and upgrade while its bridge keeps forwarding', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  const owner = f.admit('owner');
  const guest = f.admit('guest');
  const existing = f.upgrade('owner');
  assert.equal(await existing.attempted, 101);
  const current = f.gateway.establishedTransportFor(owner);
  assert.ok(current && Object.isFrozen(current));
  assert.equal(f.gateway.establishedTransportFor({ ...owner }), null);
  f.locked.add(owner);
  assert.equal(await f.validate('owner'), 403);
  assert.equal(await f.upgrade('owner').attempted, 403);
  assert.deepEqual(f.relayed, ['upgrade']);
  assert.equal(f.gateway.establishedTransportFor(owner), current);

  const echoed = once(existing.peer, 'message');
  existing.peer.send(Buffer.from([0, 0xff]));
  assert.deepEqual(await echoed, [Buffer.from([0, 0xff]), true]);
  assert.equal(await f.validate('guest'), 200);
  const other = f.upgrade('guest');
  assert.equal(await other.attempted, 101);
  assert.notEqual(f.gateway.establishedTransportFor(guest), current);
  f.locked.delete(owner);
  assert.equal(await f.validate('owner'), 200);
  assert.deepEqual(f.losses, []);
});

test('the lock is rechecked after pending verification and before forwarding', { timeout: 5000 }, async t => {
  const verifying = Promise.withResolvers();
  const release = Promise.withResolvers();
  const f = await fixture(t, { beforeVerify() { verifying.resolve(); return release.promise; } });
  const owner = f.admit('owner');
  const pending = f.validate('owner');
  await verifying.promise;
  f.locked.add(owner);
  release.resolve();
  assert.equal(await pending, 403);
  assert.deepEqual(f.relayed, []);
});

test('a lock applied with the relay already contacted prevents both a validation success and a late 101', { timeout: 5000 }, async t => {
  const validationArrived = Promise.withResolvers();
  const upgradeArrived = Promise.withResolvers();
  const release = Promise.withResolvers();
  const f = await fixture(t, {
    beforeValidate() { validationArrived.resolve(); return release.promise; },
    beforeUpgrade() { upgradeArrived.resolve(); return release.promise; },
  });
  const owner = f.admit('owner');
  const pending = f.validate('owner');
  const candidate = f.upgrade('owner');
  await Promise.all([validationArrived.promise, upgradeArrived.promise]);
  assert.equal(f.gateway.establishedTransportFor(owner), null);
  f.locked.add(owner);
  release.resolve();
  assert.equal(await pending, 403);
  assert.equal(await candidate.attempted, 0);
  assert.equal(f.gateway.establishedTransportFor(owner), null);
  assert.deepEqual(f.losses, []);
});

test('a passive loss reports the exact bridge once and explicit closure cannot evict a replacement', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  const old = f.admit('first', 'same-account');
  const initial = f.upgrade('first');
  assert.equal(await initial.attempted, 101);
  const oldTransport = f.gateway.establishedTransportFor(old);
  assert.ok(oldTransport);
  f.gateway.fence(old);
  assert.equal(f.gateway.establishedTransportFor(old), null);

  const next = f.admit('second', 'same-account');
  const replacement = f.upgrade('second');
  assert.equal(await replacement.attempted, 101);
  await initial.closed;
  const newTransport = f.gateway.establishedTransportFor(next);
  assert.ok(newTransport);
  assert.notEqual(newTransport, oldTransport);
  assert.deepEqual(f.losses, []);
  f.locked.add(next);
  replacement.peer.terminate();
  const lost = await f.lost;
  assert.equal(lost.admission, next);
  assert.equal(lost.transport, newTransport);
  assert.equal(f.gateway.establishedTransportFor(next), null);
  f.gateway.fence(next);
  await replacement.closed;
  assert.equal(f.losses.length, 1);
});
