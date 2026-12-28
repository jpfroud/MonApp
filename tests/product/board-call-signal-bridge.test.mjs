import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createConnection } from 'node:net';
import { test } from 'node:test';
import { WebSocket, WebSocketServer } from 'ws';
import { createBoardCallSignal } from '../../server/board-call-signal.mjs';
import { createBoardCallSignalBridge } from '../../server/board-call-signal-bridge.mjs';

const origin = 'https://board.example.test';
const token = 'synthetic-provider-ticket';
const route = `/signal/rtc/v1?access_token=${token}&join_request=YWJjZA%3D%3D`;
const firstFrame = Buffer.from([0, 0xff, 4, 0x80]);

async function listener(t) {
  const server = createServer();
  const sockets = new Set();
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.on('error', () => {});
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => server.close(resolve));
  });
  return server;
}

function clientOf(server, headers = {}) {
  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}${route}`, {
    headers: { Host: new URL(origin).host, Origin: origin, Cookie: '__Host-canevif_session=synthetic-cookie', ...headers },
  });
  socket.on('error', () => {});
  const closed = new Promise(resolve => socket.once('close', resolve));
  const opened = new Promise(resolve => socket.once('open', resolve));
  const message = new Promise(resolve => socket.once('message', (data, binary) => resolve({ data, binary })));
  return { socket, closed, opened, message };
}

async function fixture(t, options = {}, settings = {}) {
  const upstream = await listener(t);
  const downstream = await listener(t);
  const relay = new WebSocketServer({ noServer: true, clientTracking: false });
  const bridge = createBoardCallSignalBridge(options);
  const received = Promise.withResolvers();
  const prepared = Promise.withResolvers();
  const rechecking = Promise.withResolvers();
  const pendingDial = Promise.withResolvers();
  const afterOpen = Promise.withResolvers();
  const admissions = { generation: 'generation', mediaIdentity: 'identity', accountId: 'account', sessionId: 'session', socket: {} };
  const state = { allowed: true, fence: true, connections: 0, checks: 0 };
  const target = new URL('/rtc/v1' + route.slice(route.indexOf('?')), `ws://127.0.0.1:${upstream.address().port}`);
  const selector = createBoardCallSignal({ publicOrigin: origin, relayOrigin: target.origin.replace('ws:', 'http:'),
    verifyMediaToken: credential => credential === token
      ? { mediaIdentity: admissions.mediaIdentity, roomName: 'room', expiresAt: Date.now() + 60_000 }
      : null,
    resolveAdmission: async () => {
      state.checks++;
      if (state.checks === 2 && settings.holdDial) await pendingDial.promise;
      if (state.checks >= 3 && settings.holdOpen) {
        rechecking.resolve();
        await afterOpen.promise;
      }
      return state.allowed ? { admission: admissions, roomName: 'room' } : null;
    },
  });
  upstream.on('upgrade', (request, socket, head) => {
    state.connections++;
    if (settings.noUpstreamReply) {
      received.resolve({ closed: new Promise(resolve => socket.once('close', resolve)),
        credentialHeadersForwarded: request.headers.cookie !== undefined || request.headers.authorization !== undefined });
      socket.once('end', () => socket.destroy());
      socket.resume();
      return;
    }
    if (settings.redirectTo) {
      socket.end(`HTTP/1.1 302 Found\r\nLocation: ${settings.redirectTo}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      return;
    }
    relay.handleUpgrade(request, socket, head, peer => {
      peer.on('error', () => {});
      const closed = new Promise(resolve => peer.once('close', resolve));
      const peerProcessedFirstFrame = new Promise(resolve => peer.once('pong', resolve));
      received.resolve({ peer, closed, peerProcessedFirstFrame, headers: request.headers,
        routeMatches: request.url === target.pathname + target.search });
      for (const data of settings.initialFrames ?? []) peer.send(data);
      if (settings.pingAfterFrames) peer.ping();
    });
  });
  downstream.on('upgrade', (request, socket, head) => {
    void (async () => {
      const permit = settings.preauthorized ? { kind: 'upgrade', forward: send => send(target, () => true) }
        : await selector.prepare(request, 'upgrade');
      const attempt = bridge.prepare({ request, socket, head, permit, fence: () => state.fence });
      prepared.resolve(attempt);
      if (!settings.manual) attempt.start();
    })().catch(prepared.reject);
  });
  t.after(() => { pendingDial.resolve(); afterOpen.resolve(); });
  return { socket: headers => clientOf(downstream, headers), received: received.promise, prepared: prepared.promise,
    rechecking: rechecking.promise, releaseDial: pendingDial.resolve, releaseOpen: afterOpen.resolve, state,
    port: downstream.address().port };
}

test('the first upstream binary frame survives an asynchronous check before the browser upgrade', { timeout: 5000 }, async t => {
  const f = await fixture(t, {}, { initialFrames: [firstFrame], pingAfterFrames: true, holdOpen: true });
  const client = f.socket({ 'X-Forwarded-For': '203.0.113.1' });
  const [attempt, relay] = await Promise.all([f.prepared, f.received, f.rechecking]);
  await relay.peerProcessedFirstFrame;
  assert.equal(client.socket.readyState, WebSocket.CONNECTING);
  assert(relay.routeMatches);
  assert.equal(relay.headers.cookie, undefined);
  assert.equal(relay.headers.origin, undefined);
  assert.equal(relay.headers['x-forwarded-for'], undefined);
  f.releaseOpen();
  assert.equal(await attempt.ready, true);
  assert.equal(attempt.start(), attempt.ready);
  assert.equal(f.state.connections, 1);
  await client.opened;
  const message = await client.message;
  assert.equal(message.binary, true);
  assert.deepEqual(message.data, firstFrame);

  const next = new Promise(resolve => relay.peer.once('message', (data, binary) => resolve({ data, binary })));
  client.socket.send('forwarded text');
  assert.deepEqual(await next, { data: Buffer.from('forwarded text'), binary: false });
  client.socket.close();
  await Promise.all([client.closed, relay.closed, attempt.closed]);
  assert.equal(await attempt.ready, true);
});

test('preparation allows registration and cancellation before dialing, with idempotent start and close', { timeout: 5000 }, async t => {
  const f = await fixture(t, {}, { manual: true });
  const client = f.socket();
  const attempt = await f.prepared;
  assert.equal(f.state.connections, 0);
  attempt.close();
  attempt.close();
  assert.equal(await attempt.closed, undefined);
  assert.equal(attempt.start(), attempt.ready);
  assert.equal(attempt.start(), attempt.ready);
  assert.equal(await attempt.ready, false);
  await client.closed;
  assert.equal(f.state.connections, 0);
});

test('a disconnect while waiting to dial settles the handle and disables later forwarding', { timeout: 5000 }, async t => {
  const f = await fixture(t, {}, { holdDial: true });
  const client = f.socket();
  const attempt = await f.prepared;
  client.socket.terminate();
  await attempt.closed;
  assert.equal(await attempt.ready, false);
  f.releaseDial();
  await client.closed;
  assert.equal(f.state.connections, 0);
});

test('malformed downstream handshakes fail before dialing the private relay', { timeout: 5000 }, async t => {
  const key = randomBytes(16).toString('base64');
  for (const headers of [
    ['Sec-WebSocket-Key: invalid', 'Sec-WebSocket-Version: 13'],
    [`Sec-WebSocket-Key: ${key}`, `Sec-WebSocket-Key: ${key}`, 'Sec-WebSocket-Version: 13'],
    [`Sec-WebSocket-Key: ${key}`, 'Sec-WebSocket-Version: 8'],
    [`Sec-WebSocket-Key: ${key}`, 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Protocol: unconfigured'],
  ]) {
    const f = await fixture(t);
    const raw = createConnection({ port: f.port, host: '127.0.0.1' });
    raw.on('error', () => {});
    const ended = new Promise(resolve => raw.once('close', resolve));
    raw.resume();
    await once(raw, 'connect');
    raw.write([`GET ${route} HTTP/1.1`, `Host: ${new URL(origin).host}`, `Origin: ${origin}`,
      'Cookie: __Host-canevif_session=synthetic-cookie', 'Connection: Upgrade', 'Upgrade: websocket', ...headers, '', ''].join('\r\n'));
    const attempt = await f.prepared;
    assert.equal(await attempt.ready, false);
    await ended;
    assert.equal(f.state.connections, 0);
  }
});

test('the bridge rejects payload limits that would wrap to a nonpositive ws limit', () => {
  assert.throws(() => createBoardCallSignalBridge({ maxMessageBytes: 2 ** 31 }), /Invalid signal transport limits/u);
});

test('the live admission and synchronous fence both prevent a dial after an initial authorization waits', { timeout: 5000 }, async t => {
  for (const field of ['allowed', 'fence']) {
    const f = await fixture(t, {}, { holdDial: true });
    const client = f.socket();
    const attempt = await f.prepared;
    f.state[field] = false;
    f.releaseDial();
    assert.equal(await attempt.ready, false);
    await client.closed;
    assert.equal(f.state.connections, 0);
  }
});

test('a late successful async check cannot upgrade after the registry closes the synchronous fence', { timeout: 5000 }, async t => {
  const f = await fixture(t, {}, { holdOpen: true });
  const client = f.socket();
  const [attempt, relay] = await Promise.all([f.prepared, f.received, f.rechecking]);
  f.state.fence = false;
  f.releaseOpen();
  assert.equal(await attempt.ready, false);
  await Promise.all([client.closed, relay.closed]);
});

test('either transport closing during authorization prevents a late 101 and closes the other transport', { timeout: 5000 }, async t => {
  for (const closing of ['downstream', 'upstream']) {
    const f = await fixture(t, {}, { holdOpen: true });
    const client = f.socket();
    const [attempt, relay] = await Promise.all([f.prepared, f.received, f.rechecking]);
    if (closing === 'upstream') relay.peer.terminate();
    else client.socket.terminate();
    assert.equal(await attempt.ready, false);
    await Promise.all([client.closed, relay.closed]);
    f.releaseOpen();
  }
});

test('no Canevif credentials are copied upstream and a stalled handshake is closed on both sides', { timeout: 5000 }, async t => {
  const f = await fixture(t, { timeoutMs: 200 }, { preauthorized: true, noUpstreamReply: true });
  const client = f.socket({ Authorization: 'Bearer synthetic-canevif-credential' });
  const [attempt, upstream] = await Promise.all([f.prepared, f.received]);
  assert.equal(upstream.credentialHeadersForwarded, false);
  assert.equal(await attempt.ready, false);
  await Promise.all([client.closed, upstream.closed]);
});

test('a redirect cannot send the provider ticket to a second destination', { timeout: 5000 }, async t => {
  const sink = await listener(t);
  let redirects = 0;
  sink.on('connection', () => { redirects++; });
  const f = await fixture(t, {}, { redirectTo: `ws://127.0.0.1:${sink.address().port}/second` });
  const client = f.socket();
  const attempt = await f.prepared;
  assert.equal(await attempt.ready, false);
  await client.closed;
  assert.equal(f.state.connections, 1);
  assert.equal(redirects, 0);
});

test('bounded pending frames, including empty messages, cannot accumulate while awaiting authorization', { timeout: 5000 }, async t => {
  for (const [options, frames] of [
    [{ maxPendingMessages: 1 }, [Buffer.alloc(0), Buffer.alloc(0)]],
    [{ maxPendingBytes: 3 }, [Buffer.alloc(2), Buffer.alloc(2)]],
  ]) {
    const f = await fixture(t, options, { holdOpen: true, initialFrames: frames });
    const client = f.socket();
    const [attempt, relay] = await Promise.all([f.prepared, f.received]);
    assert.equal(await attempt.ready, false);
    await Promise.all([client.closed, relay.closed]);
    f.releaseOpen();
  }
});

test('live forwarding enforces frame size and the receiving socket buffer ceiling', { timeout: 5000 }, async t => {
  for (const [options, length] of [[{ maxMessageBytes: 8 }, 9], [{ maxBufferedBytes: 32 }, 33]]) {
    const f = await fixture(t, options);
    const client = f.socket();
    const [attempt, relay] = await Promise.all([f.prepared, f.received]);
    assert.equal(await attempt.ready, true);
    await client.opened;
    relay.peer.send(Buffer.alloc(length));
    await Promise.all([client.closed, relay.closed]);
  }
});

test('existing buffered bytes count before writing another frame', { timeout: 5000 }, async t => {
  const f = await fixture(t, { maxBufferedBytes: 64 });
  const client = f.socket();
  const [attempt, relay] = await Promise.all([f.prepared, f.received]);
  assert.equal(await attempt.ready, true);
  await client.opened;
  const buffered = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'bufferedAmount');
  Object.defineProperty(WebSocket.prototype, 'bufferedAmount', { ...buffered, get() {
    return this._socket?.localPort === f.port ? 60 : buffered.get.call(this);
  } });
  try {
    relay.peer.send(Buffer.alloc(8));
    await Promise.all([client.closed, relay.closed]);
  } finally { Object.defineProperty(WebSocket.prototype, 'bufferedAmount', buffered); }
});
