import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { createVisitorLive, visitorProjectionChannel } from '../../server/visitor-live.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';
import { RequestError } from '../../server/validation.mjs';

const origin = 'https://boards.example.test';
const token = () => randomBytes(32).toString('hex');
const hex64 = /^[a-f0-9]{64}$/u;

async function fixture(t) {
  const linkId = randomUUID();
  const boardId = randomUUID();
  const actors = Array.from({ length: 2 }, () => {
    const cookie = '__Host-canevif_visitor=c1.' + randomBytes(32).toString('base64url');
    return { cookie, sessionHash: visitorSessionHash({ headers: { cookie } }), scope: token() };
  });
  const sessions = new Map(actors.map(actor => [actor.sessionHash, actor]));
  let revision = 0;
  let metadataVersion = token();
  let text = 'Un post-it';
  let expiresAt = Date.now() + 60_000;
  let budget = 100;
  let wide = false;
  let settings;
  let failing = false;
  let counted = 0;
  let revokeAtProjection;
  const makeBasis = actor => ({ boardId, scope: actor.scope, revision, version: revision.toString(16).padStart(64, '0'),
    metadataVersion, budget, writable: true });
  const objects = () => [{ id: 'public-note', type: 'sticky', text, x: revision, y: 0, w: 200, h: 160 }];
  const history = { undo: null, redo: null };
  const authorized = (sessionHash, pin) => (!pin || pin === linkId) && expiresAt > Date.now() && sessions.get(sessionHash);
  const deltaReads = [];
  const batches = [];
  let slowness = 0;
  let broken;
  const burn = ms => { for (const end = performance.now() + ms; performance.now() < end;); };
  const sockets = new Set();
  const live = createVisitorLive({ origin, allowsHost: request => request.headers.host === new URL(origin).host, limit() { counted++; },
    readStates(clients) {
      if (failing) throw new Error('La base ne répond pas');
      return clients.map(({ sessionHash, linkId: pin }) => {
        const actor = authorized(sessionHash, pin);
        return actor ? { ...makeBasis(actor), contribution: true, expiresAt, settings } : null;
      });
    },
    projectionSnapshot(sessionHash, pin, caps) {
      const actor = authorized(sessionHash, pin);
      if (!actor) throw new RequestError(401, 'visitor_access_unavailable', 'Access ended');
      const basis = makeBasis(actor);
      const snapshot = { linkId, role: 'contribute', board: { id: boardId }, revision, version: basis.version, objects: objects() };
      return { snapshot, basis };
    },
    projectionDeltas: visits => void batches.push(visits.length) || void burn(slowness) || visits.map(({ sessionHash, linkId: pin, capabilities: caps, basis }) => {
      if (broken === sessionHash) throw new Error('Une lecture casse');
      if (revokeAtProjection === sessionHash && revision > basis.revision) {
        revokeAtProjection = undefined;
        sessions.delete(sessionHash);
      }
      const actor = authorized(sessionHash, pin);
      if (!actor) return { kind: 'ended' };
      deltaReads.push({ scope: actor.scope, from: basis.revision, to: revision, caps });
      if (basis.metadataVersion !== metadataVersion) return { kind: 'refresh' };
      if (basis.revision === revision) return { kind: 'unchanged' };
      return { kind: 'delta', basis: makeBasis(actor), projection: { objects: objects(), history,
        freeTextHistory: history, basicShapesHistory: history, shapeColorsHistory: history, privateFixtureMetadata: 'not on the wire',
          ...(wide && { wide: true, created: [], removed: [], textFormats: [], textHighlights: [] }) } };
    }),
  });
  const app = createServer((request, response) => {
    try {
      const channel = visitorProjectionChannel(request);
      const caps = { freeText: false, basicShapes: true, shapeColors: false };
      const pin = request.headersDistinct['x-canevif-visit']?.[0];
      const result = live.snapshotForProjection(channel, visitorSessionHash(request), pin, caps);
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
    } catch (error) {
      response.writeHead(error.status ?? 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ code: error.code }));
    }
  });
  app.on('upgrade', (request, socket, head) => live.upgrade(request, socket, head, new URL(request.url, origin)));
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(async () => {
    live.close();
    for (const ws of sockets) ws.terminate();
    await new Promise(resolve => app.close(resolve));
  });
  const address = '127.0.0.1:' + app.address().port;
  async function connect(actor = actors[0], silent = false) {
    const ws = new WebSocket('ws://' + address, { origin, headers: { Host: new URL(origin).host, Cookie: actor.cookie } });
    sockets.add(ws);
    ws.on('error', () => {});
    const frames = [];
    ws.on('message', raw => frames.push(JSON.parse(raw.toString())));
    await once(ws, 'open');
    const send = message => ws.send(JSON.stringify(message));
    const next = async (predicate, timeout = 2_000) => {
      const signal = AbortSignal.timeout(timeout);
      for (;;) {
        const matched = frames.find(predicate);
        if (matched) return matched;
        await once(ws, 'message', { signal });
      }
    };
    if (silent) return { ws, frames };
    send({ type: 'join', linkId });
    const ready = await next(frame => frame.type === 'ready');
    assert.equal(ready.projection, 1);
    assert.match(ready.projectionChannel, hex64);
    assert.equal(ready.scope, actor.scope);
    return { ws, frames, send, next, ready, actor };
  }
  async function base(peer, actor = peer.actor, pin = linkId, requestChannel = peer.ready.projectionChannel) {
    const response = await fetch('http://' + address + '/base', { signal: AbortSignal.timeout(2_000),
      headers: { Cookie: actor.cookie, 'X-Canevif-Visit': pin, 'X-Canevif-Visit-Projection-Channel': requestChannel } });
    return { status: response.status, data: await response.json() };
  }
  async function attest(peer) {
    const offered = await base(peer);
    assert.equal(offered.status, 200);
    assert.match(offered.data.projectionBasis, hex64);
    assert.deepEqual(Object.keys(offered.data).sort(), ['board', 'linkId', 'objects', 'projectionBasis', 'revision', 'role', 'version']);
    return offered.data;
  }
  const advance = (value = 'Texte mis à jour') => {
    revision++;
    text = value;
    live.invalidate();
    return revision;
  };
  return { connect, base, attest, advance, actors, deltaReads, batches,
    metadataChanged() { metadataVersion = token(); live.invalidate(); },
    setBudget(next) { budget = next; },
    widen() { wide = true; },
    /** `settings` : ce que montre le tableau en dehors de ses gestes ; sans lui, chaque passage relit tout. */
    settle(next = 'réglages') { settings = next; live.invalidate(); },
    extend() { expiresAt += 60_000; metadataVersion = token(); live.invalidate(); },
    stir(actor) { metadataVersion = token(); live.stir(actor.sessionHash); },
    counted: () => counted,
    fail(now) { failing = now; live.invalidate(); },
    hold: () => live.hold(boardId),
    revoke(actor) { sessions.delete(actor.sessionHash); live.invalidate(); },
    revokeBeforeProjection(actor) { revokeAtProjection = actor.sessionHash; },
    slow(ms) { slowness = ms; },
    breakFor(actor) { broken = actor.sessionHash; },
    enter() {
      const cookie = '__Host-canevif_visitor=c1.' + randomBytes(32).toString('base64url');
      const actor = { cookie, sessionHash: visitorSessionHash({ headers: { cookie } }), scope: token() };
      sessions.set(actor.sessionHash, actor);
      return actor;
    },
    expire() { expiresAt = Date.now() - 1; live.invalidate(); },
  };
}

const isType = type => frame => frame.type === type;
const atRevision = (type, revision) => frame => frame.type === type && frame.revision === revision;
const baseAck = basis => ({ type: 'projection-base', basis });
const deltaAck = ack => ({ type: 'projection-applied', ack });

test('while a heavy round appears part by part, visitors wait and read the board once', async t => {
  const f = await fixture(t);
  const peer = await f.connect();
  peer.send(baseAck((await f.attest(peer)).projectionBasis));
  peer.send(deltaAck((await peer.next(atRevision('projection-delta', f.advance()))).ack));
  const [first, second] = [f.hold(), f.hold()];
  const reads = f.deltaReads.length;
  for (let part = 0; part < 5; part++) { f.advance(`Part ${part}`); await new Promise(resolve => setTimeout(resolve, 30)); }
  first();
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(f.deltaReads.length, reads, 'une autre révélation dure encore');
  second();
  const whole = await peer.next(atRevision('projection-delta', 6));
  assert.deepEqual([whole.fromRevision, whole.objects[0].text], [1, 'Part 4']);
  assert.equal(peer.frames.filter(isType('projection-delta')).length, 2);
});

test('visitor projection binds each offer to its socket, preserves one batch in flight and keeps legacy notices', async t => {
  const f = await fixture(t);
  const active = await f.connect();
  const legacy = await f.connect();
  assert.notEqual(active.ready.projectionChannel, legacy.ready.projectionChannel);
  assert.equal((await f.base(active, f.actors[1])).status, 409);
  assert.equal((await f.base(active, active.actor, randomUUID())).status, 409);
  assert.equal((await f.base(active, active.actor, undefined, 'invalid')).status, 400);

  const first = await f.attest(active);
  const fresh = await f.attest(active);
  assert.notEqual(first.projectionBasis, fresh.projectionBasis);
  legacy.send(baseAck(fresh.projectionBasis));
  active.send(baseAck(first.projectionBasis));
  const before = f.advance();
  await legacy.next(atRevision('board-changed', before));
  await active.next(atRevision('board-changed', before));
  assert.equal(f.deltaReads.length, 0);
  active.send(baseAck(fresh.projectionBasis));

  const batch = await active.next(atRevision('projection-delta', before));
  assert.equal(batch.fromRevision, 0);
  assert.match(batch.ack, hex64);
  assert.match(batch.version, hex64);
  assert.deepEqual(batch.objects, [{ id: 'public-note', type: 'sticky', text: 'Texte mis à jour', x: before, y: 0, w: 200, h: 160 }]);
  assert.deepEqual(batch.history, { undo: null, redo: null });
  assert.deepEqual(batch.basicShapesHistory, { undo: null, redo: null });
  for (const forbidden of ['scope', 'basis', 'privateFixtureMetadata', 'shapeColorsHistory', 'freeTextHistory']) {
    assert.equal(Object.hasOwn(batch, forbidden), false);
  }
  const second = f.advance('Un autre texte');
  await legacy.next(atRevision('board-changed', second));
  assert.equal(active.frames.some(atRevision('projection-delta', second)), false);
  assert.equal(active.frames.some(atRevision('board-changed', second)), false);
  active.send(deltaAck(batch.ack));
  const secondBatch = await active.next(atRevision('projection-delta', second));
  assert.equal(secondBatch.fromRevision, before);

  const restored = await f.attest(active);
  assert.equal(restored.revision, second);
  active.send(deltaAck(secondBatch.ack));
  active.send({ type: 'projection-refresh' });
  active.send(baseAck(restored.projectionBasis));
  const third = f.advance();
  const newest = await active.next(atRevision('projection-delta', third));
  assert.equal(newest.fromRevision, second);
  assert.notEqual(newest.ack, secondBatch.ack);
  assert.equal(legacy.frames.some(isType('projection-delta')), false);

  f.revoke(active.actor);
  assert.deepEqual(await active.next(isType('ended')), { type: 'ended' });
  assert.deepEqual(await legacy.next(isType('ended')), { type: 'ended' });
  assert.equal((await f.base(active)).status, 409);
});

test('visitor projection refreshes unchanged revisions on metadata changes and rejects oversized and expired state', async t => {
  const f = await fixture(t);
  let reader = await f.connect();
  reader.send(baseAck((await f.attest(reader)).projectionBasis));
  f.metadataChanged();
  assert.deepEqual(await reader.next(isType('projection-refresh')), { type: 'projection-refresh' });
  assert.equal(reader.frames.some(isType('projection-delta')), false);

  const oversize = await f.connect(f.actors[1]);
  oversize.send(baseAck((await f.attest(oversize)).projectionBasis));
  let revision = f.advance('x'.repeat(16 * 1024));
  assert.deepEqual(await oversize.next(isType('projection-refresh')), { type: 'projection-refresh' });
  assert.equal(oversize.frames.some(isType('projection-delta')), false);
  assert.equal((await f.attest(oversize)).revision, revision);
  oversize.ws.close();
  await once(oversize.ws, 'close');
  assert.equal((await f.base(oversize)).status, 409);

  reader.ws.close();
  await once(reader.ws, 'close');
  reader = await f.connect();
  reader.send(baseAck((await f.attest(reader)).projectionBasis));
  f.setBudget(16 * 1024 * 1024 + 1);
  revision = f.advance();
  assert.deepEqual(await reader.next(isType('projection-refresh')), { type: 'projection-refresh' });
  assert.equal(reader.frames.some(atRevision('projection-delta', revision)), false);
  f.expire();
  assert.deepEqual(await reader.next(isType('ended')), { type: 'ended' });
  assert.equal((await f.base(reader)).status, 409);
});

test('visitor projection ends without sending a batch if authorization changes after the review', async t => {
  const f = await fixture(t);
  const reader = await f.connect();
  reader.send(baseAck((await f.attest(reader)).projectionBasis));
  f.revokeBeforeProjection(reader.actor);
  f.advance();
  assert.deepEqual(await reader.next(isType('ended')), { type: 'ended' });
  assert.equal(reader.frames.some(isType('projection-delta')), false);
  assert.equal((await f.base(reader)).status, 409);
});

test('visitor projection invalidates a batch without an acknowledgement within the bounded window', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const reader = await f.connect();
  reader.send(baseAck((await f.attest(reader)).projectionBasis));
  const revision = f.advance();
  const pending = await reader.next(atRevision('projection-delta', revision));
  assert.deepEqual(await reader.next(isType('projection-refresh'), 10_000), { type: 'projection-refresh' });
  reader.send(deltaAck(pending.ack));
  const rebuilt = await f.attest(reader);
  assert.equal(rebuilt.revision, revision);
  assert.equal(reader.frames.filter(isType('projection-delta')).length, 1);
});

test('a page whose right changes comes back beyond the limit of its address, once per closed connection, and a silent one is cut', async t => {
  const linkId = randomUUID();
  const boardId = randomUUID();
  const cookie = '__Host-canevif_visitor=' + randomBytes(32).toString('base64url');
  let scope = 'lecture';
  let allowed = 1;
  const live = createVisitorLive({ origin, allowsHost: () => true,
    limit() { if (--allowed < 0) throw new RequestError(429, 'rate_limited', 'Trop de requêtes.'); },
    readStates: clients => clients.map(() => ({ boardId, revision: 0, writable: false, contribution: false, scope, expiresAt: Date.now() + 60_000 })) });
  const app = createServer();
  const raw = [];
  app.on('upgrade', (request, socket, head) => { raw.push(socket); live.upgrade(request, socket, head, new URL(request.url, origin)); });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const sockets = [];
  t.after(async () => {
    live.close();
    for (const ws of sockets) ws.terminate();
    await new Promise(resolve => app.close(resolve));
  });
  const connect = () => new Promise(resolve => {
    const ws = new WebSocket(`ws://127.0.0.1:${app.address().port}`, { origin, headers: { Host: new URL(origin).host, Cookie: cookie } });
    sockets.push(ws);
    ws.on('error', () => {});
    ws.once('unexpected-response', (_, response) => resolve(response.statusCode));
    ws.once('message', () => resolve(ws));
    ws.once('open', () => ws.send(JSON.stringify({ type: 'join', linkId })));
  });
  const first = await connect();
  assert.equal(await connect(), 429);
  const closing = once(first, 'close');
  scope = 'contribution';
  live.invalidate();
  assert.equal((await closing)[0], 1012);
  const second = await connect();
  assert.equal(second.readyState, WebSocket.OPEN, 'le retour ne compte pas');
  assert.equal(await connect(), 429, 'un seul retour par liaison fermée');

  // Cette page ne lit plus rien : elle ne répondra jamais à la fermeture.
  second.pause();
  const cut = once(raw[2], 'close', { signal: AbortSignal.timeout(5_000) });
  scope = 'lecture';
  live.invalidate();
  await cut;
});

test('readers following live never take the last places of contributing guests, nor the projection of another kind of visit', async t => {
  const linkId = randomUUID();
  const boardId = randomUUID();
  const actor = prefix => {
    const cookie = `__Host-canevif_visitor=${prefix}${randomBytes(32).toString('base64url')}`;
    return { cookie, sessionHash: visitorSessionHash({ headers: { cookie } }) };
  };
  let role;
  const basis = { boardId, scope: 'lecture', revision: 0, version: token(), metadataVersion: token(), budget: 0, writable: false };
  const live = createVisitorLive({ origin, allowsHost: () => true, limit() {}, places: { contributing: 3, reading: 2 },
    readStates: clients => clients.map(({ sessionHash }) => ({ boardId, revision: 0, writable: false, contribution: sessionHash.startsWith('c1.'), scope: 'lecture', expiresAt: Date.now() + 60_000 })),
    projectionSnapshot: () => ({ basis, snapshot: { linkId, ...(role && { role }), board: { id: boardId }, revision: 0, version: basis.version, objects: [] } }),
    projectionDeltas: visits => visits.map(() => ({ kind: 'unchanged' })) });
  const app = createServer();
  app.on('upgrade', (request, socket, head) => live.upgrade(request, socket, head, new URL(request.url, origin)));
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const sockets = [];
  t.after(async () => {
    live.close();
    for (const ws of sockets) ws.terminate();
    await new Promise(resolve => app.close(resolve));
  });
  const connect = ({ cookie } = {}) => new Promise(resolve => {
    const ws = new WebSocket(`ws://127.0.0.1:${app.address().port}`, { origin, headers: { Host: new URL(origin).host, ...(cookie && { Cookie: cookie }) } });
    sockets.push(ws);
    ws.on('error', () => {});
    ws.once('unexpected-response', (_, response) => resolve(response.statusCode));
    ws.once('message', raw => resolve(JSON.parse(raw.toString())));
    ws.once('open', () => ws.send(JSON.stringify({ type: 'join', linkId })));
  });
  assert.equal(await connect(), 401);
  assert.equal(await connect({ cookie: '__Host-canevif_visitor=inconnu' }), 401);
  const readers = Array.from({ length: 3 }, () => actor(''));
  const first = await connect(readers[0]);
  assert.deepEqual({ type: first.type, writable: first.writable }, { type: 'ready', writable: false });
  assert.equal((await connect(readers[1])).type, 'ready');
  assert.equal(await connect(readers[2]), 429);
  assert.equal((await connect(actor('c1.'))).type, 'ready');
  assert.equal(await connect(actor('c1.')), 429);

  const read = (channel, session = readers[0]) => live.snapshotForProjection(channel, session.sessionHash, linkId, {});
  assert.match(read(first.projectionChannel).projectionBasis, hex64);
  assert.throws(() => read(first.projectionChannel, readers[1]), { code: 'visitor_projection_channel_unavailable' });
  role = 'contribute';
  assert.throws(() => read(first.projectionChannel), { code: 'visitor_projection_channel_unavailable' });
});

test('a slow visitor keeps its connection while a wide update leaves, within one fixed bound', async t => {
  const f = await fixture(t);
  f.widen();
  // Le système absorbe plusieurs mégaoctets en local : la file d’attente d’une liaison lente est donc simulée.
  let waiting = 0;
  const natural = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'bufferedAmount');
  Object.defineProperty(WebSocket.prototype, 'bufferedAmount', { ...natural, get() { return waiting; } });
  t.after(() => Object.defineProperty(WebSocket.prototype, 'bufferedAmount', natural));

  const reader = await f.connect();
  reader.send(baseAck((await f.attest(reader)).projectionBasis));
  const revision = f.advance('x'.repeat(50 * 1024));
  await reader.next(atRevision('projection-delta', revision));
  // Le message étendu n’est pas encore parti : l’avis d’une nouvelle base passe quand même.
  waiting = 52 * 1024;
  f.metadataChanged();
  reader.send(deltaAck(reader.frames.find(atRevision('projection-delta', revision)).ack));
  await reader.next(isType('projection-refresh'));
  assert.equal(reader.ws.readyState, WebSocket.OPEN);
  waiting = 64 * 1024;
  const closed = once(reader.ws, 'close', { signal: AbortSignal.timeout(2_000) });
  f.advance('Suite');
  await closed;

  // Une page qui n’a rien reçu d’étendu garde le plafond ordinaire.
  waiting = 0;
  const plain = await f.connect(f.actors[1]);
  waiting = 20 * 1024;
  const cut = once(plain.ws, 'close', { signal: AbortSignal.timeout(2_000) });
  f.advance('Fin');
  await cut;
});

test('with several pods, whatever still waits for a visitor is dropped when its connection ends, whoever ends it', async t => {
  const linkId = randomUUID();
  const boardId = randomUUID();
  let ended = false;
  const live = createVisitorLive({ origin, allowsHost: () => true, limit() {}, alive: () => true,
    readStates: clients => clients.map(() => ended ? null : { boardId, revision: 0, writable: false, contribution: false, scope: 'lecture', expiresAt: Date.now() + 60_000 }) });
  const app = createServer();
  const raw = [];
  app.on('upgrade', (request, socket, head) => { raw.push(socket); void live.upgrade(request, socket, head, new URL(request.url, origin), { board: boardId, current: () => true, hold: () => () => {} }); });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const sockets = [];
  t.after(async () => { live.close(); for (const ws of sockets) ws.terminate(); await new Promise(resolve => app.close(resolve)); });
  // Une petite file, simulée : au-delà de sa limite, une page lente est déjà coupée par ailleurs.
  const natural = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'bufferedAmount');
  Object.defineProperty(WebSocket.prototype, 'bufferedAmount', { ...natural, get() { return 1000; } });
  t.after(() => Object.defineProperty(WebSocket.prototype, 'bufferedAmount', natural));
  async function stuck() {
    const ws = new WebSocket(`ws://127.0.0.1:${app.address().port}`, { origin, headers: { Host: new URL(origin).host, Cookie: '__Host-canevif_visitor=' + randomBytes(32).toString('base64url') } });
    sockets.push(ws);
    ws.on('error', () => {});
    await once(ws, 'open');
    ws.send(JSON.stringify({ type: 'join', linkId }));
    await once(ws, 'message');
    ws.pause();
    const socket = raw.at(-1);
    return { ws, socket };
  }
  const moved = await stuck();
  live.restartConnections();
  assert.equal(moved.socket.destroyed, true, 'relance du service');
  const leaving = await stuck();
  leaving.ws.close(1000);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(leaving.socket.destroyed, false);
  ended = true;
  live.review();
  assert.equal(leaving.socket.destroyed, true, 'visite retirée alors que la page se fermait');
});

test('une lecture en échec ou une page lente ferme la liaison, sans jamais dire que le lien est fini', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const [reader, slow] = [await f.connect(), await f.connect(f.actors[1], true)];
  const closing = peer => once(peer.ws, 'close', { signal: AbortSignal.timeout(8_000) });
  const waits = closing(slow);
  const stopped = closing(reader);
  f.fail(true);
  assert.equal((await stopped)[0], 1013);
  f.fail(false);
  // La page se relie d’elle-même, et retrouve le tableau. Fermée par le serveur, elle ne compte pas dans la limite de son adresse.
  const counted = f.counted();
  assert.equal((await f.connect()).ready.type, 'ready');
  assert.equal(f.counted(), counted);
  // Liaison ouverte dont la demande n’arrive pas : réseau lent, ou serveur qui vient de se figer.
  assert.equal((await waits)[0], 1013);
  for (const { frames } of [reader, slow]) assert.equal(frames.some(isType('ended')), false);
});

test('nothing moves: only access is read again, and every change still reaches the page at once', async t => {
  const f = await fixture(t);
  f.settle();
  const peer = await f.connect();
  const refreshes = () => peer.frames.filter(isType('projection-refresh')).length;
  const follow = async () => { peer.send(baseAck((await f.attest(peer)).projectionBasis)); await delay(400); };
  await follow();
  const reads = f.deltaReads.length;
  await delay(1_000);
  assert.equal(f.deltaReads.length, reads, 'calm');
  const changes = { settings: () => { f.metadataChanged(); f.settle('autres réglages'); }, 'end of the link': f.extend, 'own history': () => f.stir(peer.actor) };
  for (const [index, [what, change]] of Object.entries(changes).entries()) {
    change();
    await delay(200);
    assert.equal(refreshes(), index + 1, what);
    await follow();
  }
  f.revoke(peer.actor);
  await peer.next(isType('ended'), 500);
});

test('visitors waiting for the same change are read together, and one whose right ended gets nothing', async t => {
  const f = await fixture(t);
  const peers = [await f.connect(), await f.connect(f.actors[1])];
  for (const peer of peers) peer.send(baseAck((await f.attest(peer)).projectionBasis));
  await delay(400);
  f.batches.length = 0;
  f.revokeBeforeProjection(f.actors[1]);
  f.advance();
  await Promise.all([peers[0].next(isType('projection-delta'), 1_000), peers[1].next(isType('ended'), 1_000)]);
  assert.ok(f.batches.includes(2), `lectures : ${f.batches}`);
  assert.equal(peers[1].frames.filter(isType('projection-delta')).length, 0);
});

test('during a long pass, a withdrawn visit is cut within the usual bound, served or not', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const actors = Array.from({ length: 200 }, () => f.enter());
  const peers = [];
  for (const actor of actors) peers.push(await f.connect(actor));
  for (const peer of peers) peer.send(baseAck((await f.attest(peer)).projectionBasis));
  await delay(600);
  f.batches.length = 0;
  f.slow(45); // Chaque lecture d’ensemble dépasse la part d’un passage.
  f.advance();
  await delay(120);
  const from = performance.now();
  f.revoke(actors.at(-1));
  await peers.at(-1).next(isType('ended'), 5_000);
  const lasted = performance.now() - from;
  assert.ok(lasted < 450, `${Math.round(lasted)} ms`);
  await Promise.all(peers.slice(0, -1).map(peer => peer.next(isType('projection-delta'), 5_000)));
  assert.ok(f.batches.length <= 20, `${f.batches.length} lectures pour 199 visites : une suite lue part, sans se relire`);
});

test('a reading that fails for one visitor leaves the others served', async t => {
  const f = await fixture(t);
  const peers = [await f.connect(), await f.connect(f.actors[1])];
  for (const peer of peers) peer.send(baseAck((await f.attest(peer)).projectionBasis));
  await delay(400);
  f.breakFor(f.actors[1]);
  f.advance();
  await peers[0].next(isType('projection-delta'), 1_000);
  await peers[1].next(isType('projection-refresh'), 1_000);
  assert.equal(peers[0].frames.filter(isType('projection-refresh')).length, 0);
});

test('a visitor’s control frames count as messages, before and after joining', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  for (const silent of [true, false]) {
    const calm = await f.connect(undefined, silent);
    for (let round = 0; round < 2; round++) {
      for (let index = 0; index < 60; index++) calm.ws.ping();
      await delay(1_050);
    }
    assert.equal(calm.ws.readyState, WebSocket.OPEN);
    const ended = once(calm.ws, 'close', { signal: AbortSignal.timeout(3_000) });
    // Par petites salves, chacune répondue : la file de réponses ne déborde pas, seul le compte ferme la liaison.
    for (let round = 0; round < 20 && calm.ws.readyState === WebSocket.OPEN; round++) {
      for (let index = 0; index < 20; index++) calm.ws.ping();
      await delay(50);
    }
    await ended;
  }
});
