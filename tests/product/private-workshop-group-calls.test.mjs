import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { createServer, request as httpRequest } from 'node:http';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { startBoardCallGroup } from '../../server/board-call-group-runtime.mjs';
import { createBoardCallMediaTokens } from '../../server/board-call-media-tokens.mjs';
import { createCanevifServer } from '../../server/index.mjs';
import { temporaryDatabase } from './support.mjs';

const origin = 'https://canevif.test';
const authority = { Host: new URL(origin).host, Origin: origin };
const startRound = { action: 'start', anonymous: true, allowOthersToClose: false };

function createTestApp(dbPath, groupCallTest, groupCallRuntime) {
  const settings = { NODE_ENV: 'test', CANEVIF_BOARD_CALLS: '1', CANEVIF_PUBLIC_ORIGIN: origin };
  const previous = Object.entries(settings).map(([key]) => [key, process.env[key]]);
  Object.assign(process.env, settings);
  try {
    return createCanevifServer({ dbPath, secureCookies: true, authRateLimit: false, groupCallTest, groupCallRuntime });
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/**
 * Le relais refuse tout appel si son bail de 3 s n’a pas été renouvelé, donc aussi quand la machine de recette est
 * saturée plus longtemps que cela. Ces scénarios portent sur la perte du relais, pas sur l’échéance : le temps du bail y passe quatre fois moins vite.
 */
function slowLeaseClock(t) {
  const now = performance.now.bind(performance);
  t.mock.method(performance, 'now', () => now() / 4);
}

async function fixture(t, { groupCallRuntime } = {}) {
  const database = await temporaryDatabase();
  const events = new EventEmitter();
  const active = new Set();
  const opens = [];
  const cutoffs = [];
  const sockets = new Set();
  let app;
  t.after(async () => {
    for (const { resolve } of cutoffs) resolve(false);
    for (const socket of sockets) socket.terminate();
    try { await app?.close(); } finally { await database.close(); }
  });
  app = createTestApp(database.path, {
    groupRelay: {
      open(target) {
        const handle = Object.freeze({ ...target, roomName: randomUUID(), ready: Promise.resolve({ status: 'open' }) });
        active.add(handle);
        opens.push(handle);
        return handle;
      },
      isOpen: handle => active.has(handle),
      cutoff(handle) {
        assert.ok(opens.includes(handle));
        active.delete(handle);
        const { promise, resolve } = Promise.withResolvers();
        const pending = { handle, resolve };
        cutoffs.push(pending);
        events.emit('cutoff', pending);
        return promise;
      },
    },
  }, groupCallRuntime);
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const url = `http://127.0.0.1:${app.server.address().port}`;

  function call(path, { actor, body, method = body === undefined ? 'GET' : 'POST', signal, disconnectId, headers: extraHeaders } = {}) {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const headers = { ...authority, ...extraHeaders };
    if (actor) Object.assign(headers, { Cookie: actor.cookie, 'X-Canevif-Account': actor.id });
    if (data !== undefined) Object.assign(headers, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) });
    if (disconnectId) headers['X-Test-Close-Id'] = disconnectId;
    return new Promise((resolve, reject) => {
      const request = httpRequest(`${url}${path}`, { method, headers, signal, agent: false }, response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          try {
            const raw = Buffer.concat(chunks).toString('utf8');
            const data = response.headers['content-type']?.startsWith('application/json') ? JSON.parse(raw) : raw;
            resolve({ status: response.statusCode, data,
              cookie: response.headers['set-cookie']?.[0]?.split(';')[0] });
          } catch (error) { reject(error); }
        });
      });
      request.on('error', reject);
      request.end(data);
    });
  }

  async function account(name) {
    const email = `${randomUUID()}@example.test`;
    const registered = await call('/api/auth/register', { body: { name, email, password: `Qa-${randomUUID()}` } });
    assert.equal(registered.status, 201);
    assert.ok(registered.cookie);
    return { ...registered.data.user, cookie: registered.cookie };
  }

  const owner = await account('Propriétaire fixture');
  const board = await call('/api/boards', { actor: owner, body: { name: 'Atelier et appel de groupe' } });
  assert.equal(board.status, 201);
  const boardId = board.data.board.id;
  const path = `/api/boards/${boardId}`;

  async function grant(actor, role) {
    const issued = await call(`${path}/invite`, { actor: owner, body: { role } });
    assert.equal(issued.status, 201);
    const redeemed = await call('/api/invites/redeem', { actor, body: { token: issued.data.token } });
    assert.equal(redeemed.status, 200);
    assert.equal(redeemed.data.board.role, role);
  }

  async function animate(person) {
    assert.equal((await call(`${path}/facilitators/${person.id}`, { actor: owner, method: 'PUT', body: { facilitator: true } })).status, 200);
  }

  async function live(actor, boardPath = path) {
    const endpoint = new URL(`${url.replace(/^http/u, 'ws')}${boardPath}/live`);
    endpoint.searchParams.set('account', actor.id);
    const socket = new WebSocket(endpoint, { headers: { ...authority, Cookie: actor.cookie }, handshakeTimeout: 4_000 });
    const frames = [];
    const messages = new EventEmitter();
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('message', raw => {
      frames.push(JSON.parse(raw.toString()));
      messages.emit('frame');
    });
    await once(socket, 'open');

    const send = frame => socket.send(JSON.stringify(frame));
    async function next(type, predicate = () => true, after = 0) {
      const signal = AbortSignal.timeout(4_000);
      while (true) {
        const match = frames.slice(after).find(frame => frame.type === type && predicate(frame));
        if (match) return match;
        try { await once(messages, 'frame', { signal }); }
        catch (error) { throw new Error(`Missing ${type}; frames: ${frames.map(frame => frame.code ?? frame.type).join(', ')}`, { cause: error }); }
      }
    }
    async function barrier() {
      const after = frames.length;
      send({ type: 'private-workshop-test-barrier' });
      await next('error', ({ code }) => code === 'invalid_request', after);
    }
    return { socket, frames, send, next, barrier };
  }

  function observedDisconnect(id) {
    return new Promise(resolve => {
      function observe(request, response) {
        if (request.headers['x-test-close-id'] !== id) return;
        app.server.off('request', observe);
        response.once('close', resolve);
      }
      app.server.on('request', observe);
    });
  }

  const workshop = (actor, body, options) => call(`${path}/private-workshop`, { actor, body, ...options });
  const nextCutoff = async () => cutoffs[0] ?? (await once(events, 'cutoff', { signal: AbortSignal.timeout(4_000) }))[0];
  return { owner, boardId, account, grant, animate, live, workshop, opens, cutoffs, nextCutoff, observedDisconnect, call,
    revoke: actor => call(`${path}/share?email=${encodeURIComponent(actor.email)}`, { actor: owner, method: 'DELETE' }) };
}

async function startCall(f) {
  const host = await f.live(f.owner);
  host.send({ type: 'call-start' });
  const roster = await host.next('call-group-roster');
  assert.equal(roster.callId, f.opens[0].generation);
  return host;
}

test('only an authorized private round starts and waits for exact group cutoff confirmation', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const reader = await f.account('Lecteur fixture');
  await f.grant(reader, 'viewer');
  const host = await startCall(f);

  assert.equal((await f.workshop(reader, startRound)).status, 403);
  assert.equal(f.cutoffs.length, 0);
  const opening = f.workshop(f.owner, startRound);
  const cutoff = await f.nextCutoff();
  assert.equal(cutoff.handle, f.opens[0]);
  assert.equal(cutoff.handle.boardId, f.boardId);
  assert.equal((await f.workshop(reader)).data.round, null);
  const concurrent = await f.workshop(f.owner, startRound);
  assert.equal(concurrent.status, 409);
  assert.equal(concurrent.data.code, 'private_round_transition');
  assert.equal((await f.workshop(reader, startRound)).status, 403);
  await host.barrier();
  assert.equal(host.frames.some(frame => frame.type === 'private-workshop-changed'), false);
  assert.equal(f.cutoffs.length, 1);

  cutoff.resolve(true);
  const opened = await opening;
  assert.equal(opened.status, 200);
  assert.equal(opened.data.round.initiatorId, f.owner.id);
  assert.equal((await f.workshop(reader)).data.round.id, opened.data.round.id);
  assert.deepEqual(await host.next('private-workshop-changed'), { type: 'private-workshop-changed', active: true, anonymousRounds: 1 });
});

test('an indeterminate group cutoff returns 503 and keeps both the round and another call closed', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const host = await startCall(f);
  const opening = f.workshop(f.owner, startRound);
  (await f.nextCutoff()).resolve({ status: 404 });
  const rejected = await opening;
  assert.equal(rejected.status, 503);
  assert.equal(rejected.data.code, 'call_cutoff_unconfirmed');
  assert.equal((await f.workshop(f.owner)).data.round, null);
  const after = host.frames.length;
  host.send({ type: 'call-start' });
  assert.equal((await host.next('call-error', () => true, after)).code, 'call_unavailable');
  assert.equal(f.opens.length, 1);
  assert.equal(host.frames.some(frame => frame.type === 'private-workshop-changed'), false);
});

test('a process refused the relay lease cannot start a private round with empty local call state', { timeout: 12_000 }, async t => {
  const instance = randomUUID();
  const groupCallRuntime = await startBoardCallGroup({ CANEVIF_BOARD_GROUP_CALLS: '1',
    CANEVIF_BOARD_CALLS: '1', CANEVIF_SECURE_COOKIES: '1', CANEVIF_PUBLIC_ORIGIN: origin }, {
    readSecret: path => path.endsWith('/api-key') ? 'local-test-key' : 'x'.repeat(48),
    supervisor: { instance: async () => ({ id: instance, state: 'running' }), lease: async () => false },
    createControl: () => ({ inspectRoom: async () => 'absent' }),
  });
  const f = await fixture(t, { groupCallRuntime });
  const reader = await f.account('Lecteur fixture');
  await f.grant(reader, 'viewer');

  assert.equal((await f.workshop(reader, startRound)).status, 403);
  const rejected = await f.workshop(f.owner, startRound);
  assert.equal(rejected.status, 503);
  assert.equal(rejected.data.code, 'call_cutoff_unconfirmed');
  assert.equal((await f.workshop(f.owner)).data.round, null);
});

test('a healthy replacement cannot lift the fence before the lost relay stop is confirmed', { timeout: 12_000 }, async t => {
  slowLeaseClock(t);
  const instance = randomUUID();
  const replacement = randomUUID();
  const firstStopRequested = Promise.withResolvers();
  const firstStopProof = Promise.withResolvers();
  const stopEvents = new EventEmitter();
  const stopProof = Promise.withResolvers();
  const requestedInstances = [];
  const replacementLeases = [];
  let running = instance;
  const groupCallRuntime = await startBoardCallGroup({ CANEVIF_BOARD_GROUP_CALLS: '1',
    CANEVIF_BOARD_CALLS: '1', CANEVIF_SECURE_COOKIES: '1', CANEVIF_PUBLIC_ORIGIN: origin }, {
    readSecret: path => path.endsWith('/api-key') ? `fixture-${running}` : (running === instance ? 'x' : 'y').repeat(48),
    supervisor: {
      instance: async () => running && { id: running, state: 'running' },
      async lease(id) {
        if (id === replacement) replacementLeases.push(id);
        return id === running;
      },
      stop(id) {
        requestedInstances.push(id);
        if (requestedInstances.length === 1) {
          firstStopRequested.resolve(id);
          return firstStopProof.promise;
        }
        stopEvents.emit('retry', id);
        return stopProof.promise;
      },
    },
    createControl: ({ relayInstance, instanceSignal }) => ({
      inspectRoom: async () => relayInstance.id === running && !instanceSignal.aborted ? 'absent' : undefined,
      createRoom: async () => relayInstance.id === running && !instanceSignal.aborted,
      deleteRoom: async () => relayInstance.id === running && !instanceSignal.aborted ? 'deleted' : undefined,
    }),
  });
  try {
    assert.equal(groupCallRuntime.adapter.groupRelay.available(), true);
    const f = await fixture(t, { groupCallRuntime });
    const second = await f.call('/api/boards', { actor: f.owner, body: { name: 'Tableau sans appel actif' } });
    assert.equal(second.status, 201);
    const privateRound = `/api/boards/${second.data.board.id}/private-workshop`;
    const host = await f.live(f.owner);
    const snapshot = await host.next('snapshot');
    assert.equal(groupCallRuntime.adapter.groupRelay.available(), true);
    host.send({ type: 'call-start' });
    const old = await host.next('call-group-media');
    running = null;
    assert.equal(await firstStopRequested.promise, instance);
    await host.next('call-ended', frame => frame.callId === old.callId);
    running = replacement;

    const oldTicket = new URLSearchParams({ access_token: old.token, join_request: 'YWJjZA==' });
    assert.equal((await f.call(`/signal/rtc/v1/validate?${oldTicket}`, {
      actor: f.owner, headers: { 'Sec-Fetch-Site': 'same-origin' },
    })).status, 403);
    const objectId = randomUUID();
    const id = randomUUID();
    host.send({ type: 'op', draftScope: snapshot.draftScope, op: { id, kind: 'create',
      object: { id: objectId, type: 'sticky', text: 'Édition pendant la panne', x: 10, y: 30, w: 170, h: 110 } } });
    const ack = await host.next('op', frame => frame.op.id === id);
    const afterEdit = await f.call(`/api/boards/${f.boardId}`, { actor: f.owner });
    assert.equal(afterEdit.status, 200);
    assert.equal(afterEdit.data.revision, ack.revision);
    assert(afterEdit.data.objects.some(object => object.id === objectId));

    const rejected = await f.call(privateRound, { actor: f.owner, body: startRound });
    assert.equal(rejected.status, 503);
    assert.equal(rejected.data.code, 'call_cutoff_unconfirmed');
    assert.equal((await f.call(privateRound, { actor: f.owner })).data.round, null);
    assert.equal((await f.workshop(f.owner, startRound)).status, 503);
    const since = host.frames.length;
    host.send({ type: 'call-start' });
    assert.equal((await host.next('call-error', () => true, since)).code, 'call_unavailable');

    const retry = once(stopEvents, 'retry', { signal: AbortSignal.timeout(3_000) });
    firstStopProof.resolve(false);
    assert.deepEqual(await retry, [instance], 'The running application retries the stop of the same relay.');
    assert.deepEqual(requestedInstances, [instance, instance]);
    assert.equal(host.socket.readyState, WebSocket.OPEN);
    assert.equal(groupCallRuntime.adapter.groupRelay.available(), false);
    assert.equal(groupCallRuntime.blocksPrivateRound, true);
    assert.equal((await f.call(privateRound, { actor: f.owner, body: startRound })).status, 503);
    await host.barrier();
    assert.deepEqual(replacementLeases, []);
    assert.equal(host.frames.slice(since).some(frame => frame.type === 'call-group-media'), false);
    running = null;
    stopProof.resolve(true);
    assert.equal((await f.call(privateRound, { actor: f.owner, body: startRound })).status, 200);
    assert.equal((await f.workshop(f.owner)).data.round, null);
    assert.equal((await f.workshop(f.owner, startRound)).status, 200);
    assert.equal((await f.workshop(f.owner)).data.round.initiatorId, f.owner.id);
    assert.deepEqual(requestedInstances, [instance, instance]);
    assert.equal(groupCallRuntime.adapter.groupRelay.available(), false);
  } finally {
    firstStopProof.resolve(false);
    stopProof.resolve(false);
  }
});

test('a replaced relay resumes availability on the same board socket and requires a fresh call', { timeout: 12_000 }, async t => {
  slowLeaseClock(t);
  const first = { id: randomUUID(), issuer: 'fixture-first', secret: 'a'.repeat(48) };
  const second = { id: randomUUID(), issuer: 'fixture-second', secret: 'b'.repeat(48) };
  let running = first;
  let healthy = true;
  let relayRequests = 0;
  let firstStops = 0;
  const validationEntered = Promise.withResolvers();
  const releaseValidation = Promise.withResolvers();
  let holdOldValidation = false;
  const relay = createServer(async (request, response) => {
    relayRequests++;
    const token = new URL(request.url, 'http://127.0.0.1').searchParams.get('access_token');
    const accepted = running && await createBoardCallMediaTokens(running).verifyParticipant(token);
    if (holdOldValidation && relayRequests === 2) {
      validationEntered.resolve();
      await releaseValidation.promise;
    }
    response.writeHead(accepted ? 200 : 403).end(accepted ? 'success' : '');
  });
  t.after(() => {
    releaseValidation.resolve();
    return new Promise(resolve => relay.close(resolve));
  });
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  let mounted = first;
  const groupCallRuntime = await startBoardCallGroup({ CANEVIF_BOARD_GROUP_CALLS: '1',
    CANEVIF_BOARD_CALLS: '1', CANEVIF_SECURE_COOKIES: '1', CANEVIF_PUBLIC_ORIGIN: origin }, {
    readSecret: path => path.endsWith('/api-key') ? mounted.issuer : mounted.secret,
    supervisor: {
      instance: async () => ({ id: running.id, state: 'running' }),
      lease: async id => id === running.id,
      async stop(id) {
        if (id === first.id) return ++firstStops > 1;
        return id === second.id;
      },
    },
    createControl: ({ relayInstance, instanceSignal }) => ({
      inspectRoom: async () => !instanceSignal.aborted && healthy && relayInstance.id === running.id ? 'absent' : undefined,
      createRoom: async () => !instanceSignal.aborted && relayInstance.id === running.id,
      deleteRoom: async () => !instanceSignal.aborted && relayInstance.id === running.id ? 'deleted' : undefined,
    }),
  });
  groupCallRuntime.adapter.signal.relayOrigin = `http://127.0.0.1:${relay.address().port}`;
  const f = await fixture(t, { groupCallRuntime });
  const privateBoard = await f.call('/api/boards', { actor: f.owner, body: { name: 'Tour privé conservé' } });
  assert.equal(privateBoard.status, 201);
  const privatePath = `/api/boards/${privateBoard.data.board.id}`;
  assert.equal((await f.call(`${privatePath}/private-workshop`, { actor: f.owner, body: startRound })).status, 200);
  const privateHost = await f.live(f.owner, privatePath);
  await privateHost.next('call-status', ({ available }) => !available);
  const host = await f.live(f.owner);
  const snapshot = await host.next('snapshot');
  await host.next('call-status', ({ available }) => available);
  host.send({ type: 'call-start' });
  const old = await host.next('call-group-media');
  const validate = token => f.call(`/signal/rtc/v1/validate?${new URLSearchParams({ access_token: token, join_request: 'YWJjZA==' })}`, {
    actor: f.owner, headers: { 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal((await validate(old.token)).status, 200);
  holdOldValidation = true;
  const lateValidation = validate(old.token);
  await validationEntered.promise;
  healthy = false;
  await host.next('call-ended', frame => frame.callId === old.callId);
  const afterLoss = host.frames.length;
  const afterPrivateStart = privateHost.frames.length;
  assert.equal((await validate(old.token)).status, 403);
  const objectId = randomUUID();
  host.send({ type: 'op', draftScope: snapshot.draftScope, op: { id: randomUUID(), kind: 'create',
    object: { id: objectId, type: 'sticky', text: 'Édition pendant la coupure', x: 10, y: 30, w: 170, h: 110 } } });
  const edit = await host.next('op', frame => frame.op.object?.id === objectId);
  running = second;
  mounted = second;
  healthy = true;

  await host.next('call-status', ({ active, available }) => !active && available, afterLoss);
  assert.equal(host.socket.readyState, WebSocket.OPEN);
  assert.equal(firstStops, 2);
  assert.equal(host.frames.slice(afterLoss).some(frame => frame.type === 'call-group-media'), false);
  await privateHost.barrier();
  assert.equal(privateHost.frames.slice(afterPrivateStart).some(frame => frame.type === 'call-status' && frame.available), false);
  releaseValidation.resolve();
  assert.equal((await lateValidation).status, 403);
  assert.equal((await validate(old.token)).status, 403);
  assert.equal(relayRequests, 2);

  host.send({ type: 'call-start' });
  const roster = await host.next('call-group-roster', frame => frame.callId !== old.callId, afterLoss);
  const current = await host.next('call-group-media', frame => frame.callId === roster.callId, afterLoss);
  assert.equal((await validate(current.token)).status, 200);
  assert.equal(relayRequests, 3);
  const board = await f.call(`/api/boards/${f.boardId}`, { actor: f.owner });
  assert.equal(board.data.revision, edit.revision);
  assert.ok(board.data.objects.some(object => object.id === objectId));
});

test('a concurrent relay fence still blocks a private round after its room cutoff completes', { timeout: 12_000 }, async t => {
  const started = Promise.withResolvers();
  const cutoff = Promise.withResolvers();
  let blocked = false;
  const groupCallRuntime = {
    adapter: { groupRelay: {
      open(target) {
        return Object.freeze({ ...target, roomName: randomUUID(), ready: Promise.resolve({ status: 'open' }) });
      },
      isOpen: () => !blocked,
      cutoff() { started.resolve(); return cutoff.promise; },
    } },
    get blocksPrivateRound() { return blocked; },
    onUnavailable() {},
    close() { cutoff.resolve(false); },
  };
  const f = await fixture(t, { groupCallRuntime });
  const host = await f.live(f.owner);
  host.send({ type: 'call-start' });
  await host.next('call-group-roster');
  const opening = f.workshop(f.owner, startRound);
  await started.promise;
  blocked = true;
  cutoff.resolve(true);
  const response = await opening;
  assert.equal(response.status, 503);
  assert.equal(response.data.code, 'call_cutoff_unconfirmed');
  assert.equal((await f.workshop(f.owner)).data.round, null);
});

test('an editor revoked during cutoff cannot write the round after confirmation', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const editor = await f.account('Éditeur fixture');
  await f.grant(editor, 'editor');
  await f.animate(editor);
  const host = await startCall(f);
  const opening = f.workshop(editor, startRound);
  const cutoff = await f.nextCutoff();
  assert.equal((await f.revoke(editor)).status, 200);
  cutoff.resolve(true);
  assert.equal((await opening).status, 404);
  assert.equal((await f.workshop(f.owner)).data.round, null);
  await host.barrier();
  assert.equal(host.frames.some(frame => frame.type === 'private-workshop-changed'), false);
  const started = await f.workshop(f.owner, startRound);
  assert.equal(started.status, 200);
  assert.equal(started.data.round.initiatorId, f.owner.id);
});

test('a disconnected workshop requester cannot write after cutoff completes', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const host = await startCall(f);
  const request = new AbortController();
  const disconnectId = randomUUID();
  const closed = f.observedDisconnect(disconnectId);
  const opening = f.workshop(f.owner, startRound, { signal: request.signal, disconnectId });
  const canceled = assert.rejects(opening, { code: 'ABORT_ERR' });
  const cutoff = await f.nextCutoff();
  request.abort();
  await Promise.all([closed, canceled]);
  cutoff.resolve(true);
  assert.equal((await f.workshop(f.owner)).data.round, null);
  await host.barrier();
  assert.equal(host.frames.some(frame => frame.type === 'private-workshop-changed'), false);
  assert.equal((await f.workshop(f.owner, startRound)).status, 200);
});

test('a late cutoff confirmation after the HTTP deadline cannot write the round', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const host = await startCall(f);
  const opening = f.workshop(f.owner, startRound);
  const cutoff = await f.nextCutoff();
  const expired = await opening;
  assert.equal(expired.status, 503);
  assert.equal(expired.data.code, 'call_cutoff_unconfirmed');
  assert.equal((await f.workshop(f.owner)).data.round, null);

  const after = host.frames.length;
  cutoff.resolve(true);
  await host.next('call-status', ({ active, available }) => !active && available, after);
  assert.equal((await f.workshop(f.owner)).data.round, null);
  assert.equal(host.frames.some(frame => frame.type === 'private-workshop-changed'), false);

  const fresh = await f.workshop(f.owner, startRound);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.data.round.initiatorId, f.owner.id);
  assert.deepEqual(await host.next('private-workshop-changed'), { type: 'private-workshop-changed', active: true, anonymousRounds: 1 });
  assert.equal(f.cutoffs.length, 1);
});
