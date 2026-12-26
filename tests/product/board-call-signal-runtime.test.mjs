import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { createServer, request } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setImmediate as nextTurn, setTimeout as wait } from 'node:timers/promises';
import { decodeJwt } from 'jose';
import { WebSocket, WebSocketServer } from 'ws';
import { createBoardCallMediaTokens } from '../../server/board-call-media-tokens.mjs';
import { createCanevifServer } from '../../server/index.mjs';
import { temporaryDatabase } from './support.mjs';

const publicOrigin = 'https://canevif.test';
const authority = new URL(publicOrigin).host;
const firstFrame = Buffer.from([0, 0xff, 5, 0x80]);
const clientFrame = Buffer.from([0, 0x81, 3]);

function createTestApp(dbPath, groupCallTest) {
  const settings = { NODE_ENV: 'test', CANEVIF_BOARD_CALLS: groupCallTest ? '1' : undefined,
    CANEVIF_PUBLIC_ORIGIN: publicOrigin };
  const entries = Object.entries(settings);
  const previous = entries.map(([key]) => process.env[key]);
  function apply(key, value) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const [key, value] of entries) apply(key, value);
  try {
    return createCanevifServer({ dbPath, staticDir: null, secureCookies: true, authRateLimit: false, groupCallTest });
  } finally {
    entries.forEach(([key], index) => apply(key, previous[index]));
  }
}

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

function signalPath(path, token) {
  const query = new URLSearchParams({ access_token: token, join_request: 'YWJjZA==' });
  return `${path}?${query}`;
}

async function fixture(t, { enabled = true, verifyMediaToken, maxTicketLifetimeMs, setScreenSources } = {}) {
  const database = await temporaryDatabase();
  const tokens = createBoardCallMediaTokens({ issuer: 'synthetic-canevif-private-relay', secret: randomBytes(32).toString('hex') });
  const active = new Set();
  const cutoffs = [];
  const cutoffEvents = new EventEmitter();
  const relayed = [];
  const sockets = new Set();
  const relaySockets = new Set();
  const relayWebSockets = new WebSocketServer({ noServer: true, clientTracking: false });
  let relayConnections = 0;
  let app;
  function checkedRelayRequest(incoming) {
    const url = new URL(incoming.url, 'http://relay.test');
    const accessToken = url.searchParams.get('access_token');
    return {
      path: url.pathname, expectedQuery: url.searchParams.get('join_request') === 'YWJjZA==' && url.searchParams.size === 2,
      signedScope: tokens.verifyParticipant(accessToken), browserHeadersStripped: ['cookie', 'authorization', 'origin',
        'sec-fetch-site', 'x-canevif-account', 'x-forwarded-for'].every(name => incoming.headers[name] === undefined),
    };
  }
  const relay = createServer((incoming, response) => {
    const observed = checkedRelayRequest(incoming);
    relayed.push(observed);
    response.writeHead(observed.path === '/rtc/v1/validate' ? 200 : 404);
    response.end('success');
  });
  relay.on('connection', socket => {
    relayConnections++;
    relaySockets.add(socket);
    socket.once('close', () => relaySockets.delete(socket));
    socket.on('error', () => {});
  });
  relay.on('upgrade', (incoming, socket, head) => {
    const observed = checkedRelayRequest(incoming);
    relayed.push(observed);
    if (observed.path !== '/rtc/v1') return socket.destroy();
    relayWebSockets.handleUpgrade(incoming, socket, head, peer => {
      peer.on('error', () => {});
      observed.closed = new Promise(resolve => peer.once('close', resolve));
      observed.received = new Promise(resolve => peer.once('message', (data, binary) => resolve({ data, binary })));
      peer.send(firstFrame);
    });
  });
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    for (const socket of relaySockets) socket.destroy();
    relayWebSockets.close();
    try {
      await app?.close();
    } finally {
      if (relay.listening) await new Promise(resolve => relay.close(resolve));
      await database.close();
    }
  });
  const relayOrigin = await listen(relay);
  app = createTestApp(database.path, enabled ? {
    groupRelay: {
      open(target) {
        const handle = Object.freeze({ ...target, roomName: randomUUID(), ready: Promise.resolve({ status: 'open' }) });
        active.add(handle);
        return handle;
      },
      isOpen: handle => active.has(handle),
      cutoff: async handle => active.delete(handle),
    },
    confirmGroupCutoff: async target => {
      const observed = { ...target, observedAt: Date.now() };
      cutoffs.push(observed);
      cutoffEvents.emit('cutoff', observed);
      return true;
    },
    ...(setScreenSources && { setScreenSources }),
    signal: { relayOrigin, tokens: {
      issueParticipant(input) {
        return tokens.issueParticipant(maxTicketLifetimeMs === undefined ? input
          : { ...input, leaseExpiresAt: Math.min(input.leaseExpiresAt, Date.now() + maxTicketLifetimeMs) });
      },
      verifyParticipant: verifyMediaToken ? credential => verifyMediaToken(credential, tokens.verifyParticipant) : tokens.verifyParticipant,
    } },
  } : undefined);
  const base = await listen(app.server);

  function call(path, { actor, body, method = body === undefined ? 'GET' : 'POST', headers = {} } = {}) {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const outgoing = { Host: authority, ...headers };
    if (actor) Object.assign(outgoing, { Cookie: actor.cookie, 'X-Canevif-Account': actor.id });
    if (data !== undefined) Object.assign(outgoing,
      { Origin: publicOrigin, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) });
    return new Promise((resolve, reject) => {
      const req = request(`${base}${path}`, { method, headers: outgoing, agent: false, signal: AbortSignal.timeout(4_000) }, response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => resolve({
          status: response.statusCode, raw: Buffer.concat(chunks).toString('utf8'),
          cookie: response.headers['set-cookie']?.[0]?.split(';')[0], cacheControl: response.headers['cache-control'],
        }));
      });
      req.on('error', reject);
      req.end(data);
    });
  }

  async function account(name) {
    const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
    const result = await call('/api/auth/register', { body: { name, ...credentials } });
    assert.equal(result.status, 201);
    assert.ok(result.cookie);
    return { ...JSON.parse(result.raw).user, cookie: result.cookie, credentials };
  }

  function websocket(path, actor, headers = {}) {
    const socket = new WebSocket(`${base.replace(/^http/u, 'ws')}${path}`, {
      headers: { Host: authority, Origin: publicOrigin, ...(actor && { Cookie: actor.cookie }), ...headers },
      handshakeTimeout: 4_000,
    });
    sockets.add(socket);
    socket.on('error', () => {});
    socket.once('close', () => sockets.delete(socket));
    return socket;
  }

  async function live(path, actor) {
    const endpoint = `${path}/live?${new URLSearchParams({ account: actor.id })}`;
    const socket = websocket(endpoint, actor);
    const inbox = [];
    const events = new EventEmitter();
    socket.on('message', raw => { inbox.push(JSON.parse(raw.toString())); events.emit('frame'); });
    await once(socket, 'open');
    async function next(type, predicate = () => true, after = 0) {
      const signal = AbortSignal.timeout(4_000);
      for (;;) {
        const found = inbox.slice(after).find(frame => frame.type === type && predicate(frame));
        if (found) return found;
        await once(events, 'frame', { signal });
      }
    }
    const send = frame => socket.send(JSON.stringify(frame));
    async function barrier() {
      const after = inbox.length;
      send({ type: 'call-signal-fixture-barrier' });
      await next('error', ({ code }) => code === 'invalid_request', after);
    }
    return { inbox, next, send, barrier };
  }

  function dial(actor, token, headers) {
    const socket = websocket(signalPath('/signal/rtc/v1', token), actor, headers);
    const first = new Promise(resolve => socket.once('message', (data, binary) => resolve({ data, binary })));
    const closed = new Promise(resolve => socket.once('close', code => resolve(code)));
    const response = new Promise(resolve => {
      socket.once('open', () => resolve(101));
      socket.once('error', () => resolve(null));
      socket.once('unexpected-response', (req, res) => {
        resolve(res.statusCode);
        res.resume();
        req.destroy();
        socket.terminate();
      });
    });
    return { socket, first, closed, response };
  }

  const board = async owner => {
    const created = await call('/api/boards', { actor: owner, body: { name: 'Tableau synthétique' } });
    assert.equal(created.status, 201);
    return `/api/boards/${JSON.parse(created.raw).board.id}`;
  };
  async function grant(path, owner, actor) {
    const offered = await call(`${path}/invite`, { actor: owner, body: { role: 'viewer' } });
    assert.equal(offered.status, 201);
    const redeemed = await call('/api/invites/redeem', { actor, body: { token: JSON.parse(offered.raw).token } });
    assert.equal(redeemed.status, 200);
  }
  function shortenSession(actor, expiresAt) {
    const hash = createHash('sha256').update(actor.cookie.slice(actor.cookie.indexOf('=') + 1)).digest('hex');
    const databasePeer = new DatabaseSync(database.path);
    try {
      assert.equal(databasePeer.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND user_id = ?')
        .run(expiresAt, hash, actor.id).changes, 1);
    } finally { databasePeer.close(); }
  }
  return {
    tokens, cutoffs, relayed, call, account, board, grant, live, dial, shortenSession,
    nextCutoff: async () => cutoffs[0] ?? (await once(cutoffEvents, 'cutoff', { signal: AbortSignal.timeout(4_000) }))[0],
    relayConnections: () => relayConnections,
    closeApp: app.close,
    validate: (actor, token, headers = { 'Sec-Fetch-Site': 'same-origin' }) => call(signalPath('/signal/rtc/v1/validate', token), { actor, headers }),
  };
}

async function mediaFor(peer, type) {
  peer.send({ type });
  const roster = await peer.next('call-group-roster');
  const media = await peer.next('call-group-media');
  assert.equal(media.callId, roster.callId);
  assert.equal(media.url, 'wss://canevif.test/signal');
  assert.equal(typeof media.token, 'string');
  assert.ok(Number.isSafeInteger(media.expiresAt) && media.expiresAt > Date.now());
  assert.equal(decodeJwt(media.token).sub, roster.selfPeerId);
  assert.ok(peer.inbox.findIndex(frame => frame === roster) < peer.inbox.findIndex(frame => frame === media));
  assert(!peer.inbox.some(frame => frame !== media && Object.hasOwn(frame, 'token')));
  return media;
}

test('Canevif binds group screen permission to an established signal and removes that admission on passive loss',
  { timeout: 15_000 }, async t => {
    const ready = Promise.withResolvers();
    const pending = [];
    const f = await fixture(t, { setScreenSources(target, sharing) { pending.push({ target, sharing }); return ready.promise; } });
    const [owner, member] = await Promise.all(['Hôte écran', 'Membre écran'].map(name => f.account(name)));
    const path = await f.board(owner);
    await f.grant(path, owner, member);
    const [hostPeer, guestPeer] = await Promise.all([f.live(path, owner), f.live(path, member)]);
    const host = await mediaFor(hostPeer, 'call-start');
    const guest = await mediaFor(guestPeer, 'call-join');
    assert.equal((await guestPeer.next('call-group-roster')).screenSharingAvailable, true);
    const requestId = randomUUID();
    const claim = { type: 'call-group-screen', callId: guest.callId, requestId, active: true };
    guestPeer.send(claim);
    assert.equal((await guestPeer.next('call-error')).code, 'call_screen_unavailable');
    assert.equal(pending.length, 0);

    const signal = f.dial(member, guest.token);
    assert.equal(await signal.response, 101);
    assert.deepEqual(await signal.first, { data: firstFrame, binary: true });
    const guestScope = await f.tokens.verifyParticipant(guest.token);
    guestPeer.send(claim);
    await hostPeer.next('call-group-roster', ({ screenReserved }) => screenReserved);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].target.admission.mediaIdentity, guestScope.mediaIdentity);
    assert.equal(pending[0].target.relayHandle.roomName, guestScope.roomName);
    assert.equal(pending[0].sharing, true);
    assert.equal((await f.validate(member, guest.token)).status, 403);
    assert.equal(await f.dial(member, guest.token).response, 403);
    assert.equal(f.relayed.length, 1);
    assert.equal((await f.validate(owner, host.token)).status, 200);
    signal.socket.send(clientFrame);
    assert.deepEqual(await f.relayed[0].received, { data: clientFrame, binary: true });

    ready.resolve(true);
    const accepted = await guestPeer.next('call-group-screen-state');
    assert.deepEqual(accepted, { type: 'call-group-screen-state', callId: guest.callId, requestId, active: true });
    await hostPeer.next('call-group-roster', ({ screenPeerId }) => screenPeerId === guestScope.mediaIdentity);
    assert(!hostPeer.inbox.some(frame => frame.requestId === requestId));
    signal.socket.terminate();
    assert.equal((await guestPeer.next('call-ended')).callId, guest.callId);
    assert.equal((await f.nextCutoff()).mediaIdentity, guestScope.mediaIdentity);
    assert.equal((await f.validate(member, guest.token)).status, 403);
    assert.equal((await f.call(path, { actor: member })).status, 200);
    await hostPeer.next('call-group-roster', ({ screenReserved, peers }) => !screenReserved && peers.length === 1);
    const after = guestPeer.inbox.length;
    guestPeer.send({ type: 'call-join' });
    const replacement = await guestPeer.next('call-group-media', () => true, after);
    assert.notEqual((await f.tokens.verifyParticipant(replacement.token)).mediaIdentity, guestScope.mediaIdentity);
    assert.equal((await f.validate(member, replacement.token)).status, 200);
  });

test('Canevif binds validate and the live v1 bridge to the exact admitted session and closes only the withdrawn connection',
  { timeout: 15_000 }, async t => {
    const f = await fixture(t);
    const [owner, member, observer] = await Promise.all(['Hôte', 'Membre', 'Observateur'].map(name => f.account(name)));
    const path = await f.board(owner);
    await f.grant(path, owner, member);
    await f.grant(path, owner, observer);
    const memberLogin = await f.call('/api/auth/login', { body: member.credentials });
    assert.equal(memberLogin.status, 200);
    assert.ok(memberLogin.cookie && memberLogin.cookie !== member.cookie);
    const otherMemberSession = { ...member, cookie: memberLogin.cookie };
    assert.equal((await f.call(path, { actor: otherMemberSession })).status, 200);
    const [hostPeer, memberPeer, observerPeer] = await Promise.all([
      f.live(path, owner), f.live(path, member), f.live(path, observer),
    ]);

    const hostMedia = await mediaFor(hostPeer, 'call-start');
    const memberMedia = await mediaFor(memberPeer, 'call-join');
    const hostScope = await f.tokens.verifyParticipant(hostMedia.token);
    const memberScope = await f.tokens.verifyParticipant(memberMedia.token);
    assert.ok(hostScope && memberScope);
    assert.equal(memberScope.expiresAt, memberMedia.expiresAt);
    assert.equal(hostScope.roomName, memberScope.roomName);
    assert.notEqual(hostScope.mediaIdentity, memberScope.mediaIdentity);
    await observerPeer.barrier();
    assert(!observerPeer.inbox.some(frame => frame.type === 'call-group-media' || frame.type === 'call-group-roster'));

    async function denied(actor, headers) {
      const http = await f.validate(actor, memberMedia.token, headers);
      assert.equal(http.status, 403);
      assert.equal(http.cacheControl, 'no-store');
      assert(!http.raw.includes(memberMedia.token));
      const ws = f.dial(actor, memberMedia.token, headers);
      const rejection = await ws.response;
      assert.ok(rejection === 403 || rejection === null, 'the denied upgrade must close or return 403');
      await ws.closed;
    }
    for (const actor of [otherMemberSession, owner, observer, undefined]) await denied(actor);
    await denied(member, { Origin: 'https://cross-origin.example.test' });
    assert.equal(f.relayed.length, 0);

    const validated = await f.validate(member, memberMedia.token);
    assert.equal(validated.status, 200);
    assert.equal(validated.raw, 'success');
    assert.equal(validated.cacheControl, 'no-store');
    const hostLink = f.dial(owner, hostMedia.token);
    assert.equal(await hostLink.response, 101);
    const memberLink = f.dial(member, memberMedia.token);
    assert.equal(await memberLink.response, 101);
    assert.deepEqual(await hostLink.first, { data: firstFrame, binary: true });
    assert.deepEqual(await memberLink.first, { data: firstFrame, binary: true });
    assert.deepEqual(f.relayed.map(item => item.path), ['/rtc/v1/validate', '/rtc/v1', '/rtc/v1']);
    assert(f.relayed.every(item => item.expectedQuery && item.browserHeadersStripped));
    assert.deepEqual(await Promise.all(f.relayed.map(item => item.signedScope)), [memberScope, hostScope, memberScope]);
    memberLink.socket.send(clientFrame);
    assert.deepEqual(await f.relayed[2].received, { data: clientFrame, binary: true });

    const removed = await f.call(`${path}/share?email=${encodeURIComponent(member.email)}`, {
      actor: owner, method: 'DELETE', headers: { Origin: publicOrigin },
    });
    assert.equal(removed.status, 200);
    await Promise.all([memberLink.closed, f.relayed[2].closed]);
    assert.equal(hostLink.socket.readyState, WebSocket.OPEN);
    hostLink.socket.send(clientFrame);
    assert.deepEqual(await f.relayed[1].received, { data: clientFrame, binary: true });
    assert.equal(f.cutoffs.length, 1);
    assert.equal(f.cutoffs[0].mediaIdentity, memberScope.mediaIdentity);
    assert.deepEqual(await f.tokens.verifyParticipant(memberMedia.token), memberScope);
    await denied(member);

    await f.grant(path, owner, member);
    const replacement = await f.live(path, member);
    const replacementMedia = await mediaFor(replacement, 'call-join');
    const replacementScope = await f.tokens.verifyParticipant(replacementMedia.token);
    assert.ok(replacementScope);
    assert.equal(replacementScope.roomName, memberScope.roomName);
    assert.notEqual(replacementScope.mediaIdentity, memberScope.mediaIdentity);
    await denied(member);
    assert.equal(f.relayed.length, 3);
    assert.equal((await f.validate(member, replacementMedia.token)).status, 200);
    assert.equal(hostLink.socket.readyState, WebSocket.OPEN);
  });

test('the default server does not expose a signaling route or hand out media credentials',
  { timeout: 10_000 }, async t => {
    const f = await fixture(t, { enabled: false });
    const owner = await f.account('Hôte sans option');
    const path = await f.board(owner);
    const peer = await f.live(path, owner);
    peer.send({ type: 'call-start' });
    await peer.next('error', ({ code }) => code === 'invalid_request');
    assert(!peer.inbox.some(frame => frame.type.startsWith('call-')));
    const valid = await f.tokens.issueParticipant({ roomName: randomUUID(), mediaIdentity: randomUUID(),
      leaseExpiresAt: Date.now() + 60_000 });
    assert.ok(valid);
    assert.equal((await f.validate(owner, valid.token)).status, 404);
    const link = f.dial(owner, valid.token);
    assert.notEqual(await link.response, 101);
    await link.closed;
    assert.equal(f.relayed.length, 0);
  });

test('a late token verifier cannot dial after signaling preparation times out or the server closes',
  { timeout: 12_000 }, async t => {
    for (const reason of ['timeout', 'shutdown']) {
      await t.test(reason, { timeout: 5_000 }, async context => {
        const entered = Promise.withResolvers();
        const release = Promise.withResolvers();
        const completed = Promise.withResolvers();
        context.after(() => release.resolve());
        const f = await fixture(context, { verifyMediaToken: async (credential, verify) => {
          entered.resolve(performance.now());
          await release.promise;
          const scope = await verify(credential);
          completed.resolve(Boolean(scope));
          return scope;
        } });
        const owner = await f.account('Hôte du délai de préparation');
        const path = await f.board(owner);
        const host = await f.live(path, owner);
        const media = await mediaFor(host, 'call-start');
        const link = f.dial(owner, media.token);
        const startedAt = await entered.promise;
        const closing = reason === 'shutdown' ? f.closeApp() : null;
        assert.equal(await link.response, 403);
        const elapsed = performance.now() - startedAt;
        if (reason === 'shutdown') assert(elapsed < 1_000, 'shutdown should cancel before the normal 1.2 s deadline');
        else assert(elapsed >= 1_000 && elapsed < 3_000, 'a pending verifier should be refused near the 1.2 s deadline');
        await link.closed;
        assert.equal(f.relayConnections(), 0);
        release.resolve();
        assert.equal(await completed.promise, true);
        if (closing) await closing;
        else assert.equal((await f.call(path, { actor: owner })).status, 200);
        await nextTurn();
        assert.equal(f.relayConnections(), 0);
        assert.equal(f.relayed.length, 0);
      });
    }
  });

test('the actual session deadline fences a silent admitted bridge and requests removal of its exact media identity',
  { timeout: 10_000 }, async t => {
    const f = await fixture(t);
    const [owner, member] = await Promise.all(['Hôte du bail', 'Membre du bail'].map(name => f.account(name)));
    const path = await f.board(owner);
    await f.grant(path, owner, member);
    const host = await f.live(path, owner);
    const hostMedia = await mediaFor(host, 'call-start');
    const hostLink = f.dial(owner, hostMedia.token);
    assert.equal(await hostLink.response, 101);
    assert.deepEqual(await hostLink.first, { data: firstFrame, binary: true });

    const expiresAt = Date.now() + 2_500;
    f.shortenSession(member, expiresAt);
    const memberPeer = await f.live(path, member);
    const issued = await mediaFor(memberPeer, 'call-join');
    const scope = await f.tokens.verifyParticipant(issued.token);
    assert.ok(scope && issued.expiresAt <= expiresAt);
    const credential = await f.tokens.issueParticipant({ ...scope, leaseExpiresAt: expiresAt + 60_000 });
    assert.ok(credential && credential.expiresAt > expiresAt);
    const memberLink = f.dial(member, credential.token);
    assert.equal(await memberLink.response, 101);
    assert.deepEqual(await memberLink.first, { data: firstFrame, binary: true });
    assert(Date.now() < expiresAt);
    assert.equal(f.cutoffs.length, 0);

    const [cutoff] = await Promise.all([f.nextCutoff(), memberLink.closed, f.relayed[1].closed]);
    assert.equal(cutoff.mediaIdentity, scope.mediaIdentity);
    assert.equal(cutoff.generation, issued.callId);
    assert(cutoff.observedAt >= expiresAt);
    assert.ok(await f.tokens.verifyParticipant(credential.token));
    assert.equal((await f.validate(member, credential.token)).status, 403);
    assert.equal(f.relayConnections(), 2);
    hostLink.socket.send(clientFrame);
    assert.deepEqual(await f.relayed[0].received, { data: clientFrame, binary: true });
  });

test('an established bridge can still transmit after the original credential expires while its application session is current',
  { timeout: 8_000 }, async t => {
    const f = await fixture(t, { maxTicketLifetimeMs: 2_500 });
    const owner = await f.account('Hôte du jeton court');
    const path = await f.board(owner);
    const host = await f.live(path, owner);
    const media = await mediaFor(host, 'call-start');
    const link = f.dial(owner, media.token);
    assert.equal(await link.response, 101);
    assert.deepEqual(await link.first, { data: firstFrame, binary: true });
    assert(Date.now() < media.expiresAt);

    while (Date.now() < media.expiresAt) await wait(media.expiresAt - Date.now());
    assert.equal(await f.tokens.verifyParticipant(media.token), null);
    assert.equal((await f.call(path, { actor: owner })).status, 200);
    assert.equal((await f.validate(owner, media.token)).status, 403);
    const repeat = f.dial(owner, media.token);
    assert.equal(await repeat.response, 403);
    await repeat.closed;
    assert.equal(f.relayConnections(), 1);
    assert.equal(f.cutoffs.length, 0);
    link.socket.send(clientFrame);
    assert.deepEqual(await f.relayed[0].received, { data: clientFrame, binary: true });
  });
