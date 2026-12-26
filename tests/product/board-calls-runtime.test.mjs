import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { createCanevifServer } from '../../server/index.mjs';
import { account, request, temporaryDatabase } from './support.mjs';

const closedPolicy = 'camera=(), microphone=(), display-capture=()';
const openPolicy = 'camera=(self), microphone=(self), display-capture=(self)';
const callDescription = { type: 'offer', sdp: 'v=0\r\ns=Canevif fixture\r\n' };

function localServer(dbPath, staticDir, calls, turn) {
  const settings = new Map();
  for (const key of Object.keys(process.env)) {
    if (/^CANEVIF_(?:BOARD_CALLS$|CALL_TURN_|PUBLIC_ORIGIN$|TRUSTED_PROXY_IPS$|VISITOR_LINKS$|OIDC_|SCIM_)/iu.test(key)) {
      settings.set(key, process.env[key]);
      delete process.env[key];
    }
  }
  if (calls) process.env.CANEVIF_BOARD_CALLS = '1';
  Object.assign(process.env, turn);
  try {
    return createCanevifServer({ dbPath, staticDir, secureCookies: false, authRateLimit: false });
  } finally {
    delete process.env.CANEVIF_BOARD_CALLS;
    for (const key of Object.keys(turn)) delete process.env[key];
    for (const [key, value] of settings) process.env[key] = value;
  }
}

async function fixture(t, calls = true, turn = {}) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => {
    try { await app?.close(); } finally { await database.close(); }
  });
  const staticDir = join(dirname(database.path), 'static');
  await mkdir(staticDir);
  await writeFile(join(staticDir, 'index.html'), '<!doctype html><title>Canevif</title>');
  app = localServer(database.path, staticDir, calls, turn);
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const base = `http://127.0.0.1:${app.server.address().port}`;

  async function board(owner, name) {
    const created = await request(base, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name } });
    assert.equal(created.status, 201);
    return `/api/boards/${created.data.board.id}`;
  }

  async function share(path, owner, reader) {
    const granted = await request(base, `${path}/share`, {
      cookie: owner.cookie, method: 'POST', body: { email: reader.email, role: 'viewer' },
    });
    assert.equal(granted.status, 200);
  }

  return { base, board, share, socket: (path, user, host) => openBoard(base, path, user, host) };
}

function pagePolicy(base, path, host) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(new URL(path, base), { method: 'HEAD', headers: host ? { Host: host } : {} }, (response) => {
      response.resume();
      response.on('end', () => resolve({ status: response.statusCode, policy: response.headers['permissions-policy'] }));
      response.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

async function openBoard(base, path, user, host) {
  const headers = { Cookie: user.cookie, Origin: host ? `http://${host}` : base };
  if (host) headers.Host = host;
  const socket = new WebSocket(`${base.replace(/^http/u, 'ws')}${path}/live`, { headers, handshakeTimeout: 4000 });
  const frames = [];
  socket.on('message', (raw) => frames.push(JSON.parse(raw.toString())));
  socket.on('error', () => {});
  await once(socket, 'open');

  function next(type, match = () => true, after = 0) {
    const found = frames.slice(after).find(frame => frame.type === type && match(frame));
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.off('message', receive);
        reject(new Error(`WebSocket ${type} timed out (received ${frames.slice(after).map(frame => frame.type).join(', ')})`));
      }, 4000);
      function receive() {
        const frame = frames.at(-1);
        if (frame.type !== type || !match(frame)) return;
        clearTimeout(timer);
        socket.off('message', receive);
        resolve(frame);
      }
      socket.on('message', receive);
    });
  }

  const send = (frame) => socket.send(JSON.stringify(frame));
  async function barrier() {
    // Its error follows earlier frames on this socket without a timing-based absence assertion.
    const after = frames.length;
    send({ type: 'test-barrier' });
    return next('error', ({ code }) => code === 'invalid_request', after);
  }

  return { socket, frames, next, send, barrier };
}

const status = (peer, active, available, after) => peer.next('call-status', (frame) =>
  frame.active === active && frame.available === available, after);
const ended = (peer, callId) => peer.next('call-ended', (frame) => frame.callId === callId);
const callError = (peer, code, after) => peer.next('call-error', (frame) => frame.code === code, after);

async function assertPristine(base, path, owner) {
  const saved = await request(base, path, { cookie: owner.cookie });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.revision, 0);
  assert.deepEqual(saved.data.objects, []);
  assert.equal(Object.keys(saved.data).some(key => key.startsWith('call')), false);
}

test('board calls are opt-in and require a loopback authority without a public origin', { timeout: 15_000 }, async (t) => {
  const enabled = await fixture(t);
  const owner = await account(enabled.base, 'Hôte local');
  const path = await enabled.board(owner, 'Tableau local');
  assert.deepEqual(await pagePolicy(enabled.base, '/'), { status: 200, policy: openPolicy });
  assert.deepEqual(await pagePolicy(enabled.base, '/visiteur'), { status: 200, policy: closedPolicy });
  assert.deepEqual(await pagePolicy(enabled.base, '/', 'public.example.test'), { status: 200, policy: closedPolicy });

  const peer = await enabled.socket(path, owner);
  const snapshot = await peer.next('snapshot');
  assert.equal(snapshot.revision, 0);
  assert.deepEqual(snapshot.objects, []);
  assert.equal(Object.keys(snapshot).some(key => key.startsWith('call')), false);
  await status(peer, false, true);

  const foreignHost = await enabled.socket(path, owner, 'public.example.test');
  await foreignHost.next('snapshot');
  foreignHost.send({ type: 'call-start' });
  await foreignHost.next('error', ({ code }) => code === 'invalid_request');
  assert.equal(foreignHost.frames.some(frame => frame.type.startsWith('call-')), false);

  const disabled = await fixture(t, false);
  const other = await account(disabled.base, 'Hôte sans option');
  const otherPath = await disabled.board(other, 'Appels désactivés');
  assert.deepEqual(await pagePolicy(disabled.base, '/'), { status: 200, policy: closedPolicy });
  const defaultPeer = await disabled.socket(otherPath, other);
  await defaultPeer.next('snapshot');
  defaultPeer.send({ type: 'call-start' });
  await defaultPeer.next('error', ({ code }) => code === 'invalid_request');
  assert.equal(defaultPeer.frames.some(frame => frame.type.startsWith('call-')), false);
});

test('live signaling reaches only the joined destination on its board', { timeout: 15_000 }, async (t) => {
  const { base, board, share, socket } = await fixture(t);
  const [owner, reader, otherOwner] = await Promise.all([
    account(base, 'Hôte du premier tableau'), account(base, 'Lectrice'), account(base, 'Autre hôte'),
  ]);
  const path = await board(owner, 'Premier tableau');
  const otherPath = await board(otherOwner, 'Autre tableau');
  await share(path, owner, reader);
  const [host, participant, duplicate, other] = await Promise.all([
    socket(path, owner), socket(path, reader), socket(path, reader), socket(otherPath, otherOwner),
  ]);
  participant.send({ type: 'call-start' });
  await callError(participant, 'call_host_required');
  host.send({ type: 'call-start' });
  const started = await host.next('call-roster');
  await status(participant, true, true);
  await status(duplicate, true, true);
  participant.send({ type: 'call-join' });
  const joined = await participant.next('call-roster', ({ callId }) => callId === started.callId);
  assert.equal(joined.hostPeerId, started.selfPeerId);
  assert.deepEqual(new Set(joined.peers.map(({ peerId }) => peerId)), new Set([started.selfPeerId, joined.selfPeerId]));
  duplicate.send({ type: 'call-join' });
  await callError(duplicate, 'call_account_joined');

  other.send({ type: 'call-start' });
  const outside = await other.next('call-roster');
  assert.notEqual(outside.callId, started.callId);
  const signal = { type: 'call-signal', callId: started.callId, description: callDescription };
  host.send({ ...signal, to: outside.selfPeerId });
  await callError(host, 'call_signal_peer_unavailable');
  host.send({ ...signal, to: joined.selfPeerId });
  assert.deepEqual(await participant.next('call-signal'), { ...signal, from: started.selfPeerId });
  await Promise.all([duplicate.barrier(), other.barrier()]);
  assert.equal(duplicate.frames.some(frame => frame.type === 'call-roster' || frame.type === 'call-signal'), false);
  assert.equal(other.frames.some(frame => frame.type === 'call-signal'), false);
  await Promise.all([assertPristine(base, path, owner), assertPristine(base, otherPath, otherOwner)]);
});

test('private rounds and real access changes end calls without committing board operations', { timeout: 15_000 }, async (t) => {
  const { base, board, share, socket } = await fixture(t);
  const [owner, reader] = await Promise.all([account(base, 'Hôte atelier'), account(base, 'Membre atelier')]);
  const path = await board(owner, 'Tableau atelier');
  await share(path, owner, reader);
  const [host, participant] = await Promise.all([socket(path, owner), socket(path, reader)]);
  host.send({ type: 'call-start' });
  const first = await host.next('call-roster');
  participant.send({ type: 'call-join' });
  await participant.next('call-roster', ({ callId }) => callId === first.callId);

  const workshop = (body) => request(base, `${path}/private-workshop`, { cookie: owner.cookie, method: 'POST', body });
  const opened = await workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(opened.status, 200);
  await Promise.all([ended(host, first.callId), ended(participant, first.callId), status(participant, false, false)]);
  participant.send({ type: 'call-join' });
  await callError(participant, 'call_unavailable');
  await participant.barrier();
  assert.equal(participant.socket.readyState, WebSocket.OPEN);

  const beforeClose = participant.frames.length;
  assert.equal((await workshop({ action: 'close', roundId: opened.data.round.id })).status, 200);
  await status(participant, false, true, beforeClose);
  host.send({ type: 'call-start' });
  const second = await host.next('call-roster', ({ callId }) => callId !== first.callId);
  participant.send({ type: 'call-join' });
  await participant.next('call-roster', ({ callId }) => callId === second.callId);

  const observerGone = once(participant.socket, 'close');
  const beforeRevoke = host.frames.length;
  const revoked = await request(base, `${path}/share?email=${encodeURIComponent(reader.email)}`, {
    cookie: owner.cookie, method: 'DELETE',
  });
  assert.equal(revoked.status, 200);
  assert.equal((await observerGone)[0], 1008);
  await host.next('call-roster', ({ callId, peers }) => callId === second.callId && peers.length === 1, beforeRevoke);
  assert.equal((await request(base, path, { cookie: reader.cookie })).status, 404);

  await share(path, owner, reader);
  const returning = await socket(path, reader);
  returning.send({ type: 'call-join' });
  await returning.next('call-roster', ({ callId }) => callId === second.callId);
  const hostGone = once(host.socket, 'close');
  const beforeLogout = returning.frames.length;
  const logout = await request(base, '/api/auth/logout', { cookie: owner.cookie, method: 'POST' });
  assert.equal(logout.status, 200);
  assert.equal((await hostGone)[0], 1008);
  await Promise.all([ended(returning, second.callId), status(returning, false, true, beforeLogout)]);
  await returning.barrier();
  await assertPristine(base, path, reader);
});


test('a configured relay reaches only the participating socket through the real application server', { timeout: 15_000 }, async t => {
  const turn = { CANEVIF_CALL_TURN_URLS: 'turns:relay.example.test:5349?transport=tcp',
    CANEVIF_CALL_TURN_SECRET: 'synthetic-turn-wire-secret-for-this-test' };
  const f = await fixture(t, true, turn);
  const [owner, reader, spectator] = await Promise.all(['Hôte relais', 'Participant relais', 'Spectateur relais']
    .map(name => account(f.base, name)));
  const path = await f.board(owner, 'Autorisations du relais');
  await Promise.all([f.share(path, owner, reader), f.share(path, owner, spectator)]);
  const [host, member, observer] = await Promise.all([owner, reader, spectator].map(user => f.socket(path, user)));
  await Promise.all([host, member, observer].map(peer => peer.next('snapshot')));
  host.send({ type: 'call-start' });
  const first = await host.next('call-roster');
  await status(observer, true, true);
  await observer.barrier();
  assert.ok(first.turn);
  assert.deepEqual(first.turn.urls, [turn.CANEVIF_CALL_TURN_URLS]);
  assert.equal(observer.frames.some(frame => frame.turn), false);
  assert.equal(member.frames.some(frame => frame.turn), false);

  member.send({ type: 'call-join' });
  const joined = await member.next('call-roster');
  assert.equal(joined.callId, first.callId);
  assert.notEqual(joined.turn.username, first.turn.username);
  assert.notEqual(joined.turn.credential, first.turn.credential);
  await observer.barrier();
  assert.equal(observer.frames.some(frame => frame.turn), false);
  assert.equal(JSON.stringify(host.frames).includes(turn.CANEVIF_CALL_TURN_SECRET), false);
  assert.equal(JSON.stringify(member.frames).includes(turn.CANEVIF_CALL_TURN_SECRET), false);
  host.send({ type: 'call-leave', callId: first.callId });
  await ended(member, first.callId);
  await assertPristine(f.base, path, owner);
});
