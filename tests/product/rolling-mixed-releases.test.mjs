import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createServer as createHttpsServer, request as httpsRequest } from 'node:https';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { createServer as createTlsServer } from 'node:tls';
import { WebSocket } from 'ws';
import { createStore } from '../../server/store.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';
import { account, connectBoard, request, temporaryDatabase } from './support.mjs';

const linuxOnly = { skip: process.platform !== 'linux', timeout: 45_000 };
const worker = new URL('../support/rolling-release-worker.mjs', import.meta.url);
const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;

async function fixture(t) {
  const db = await temporaryDatabase();
  const processes = [];
  const sockets = new Set();
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    try { await Promise.all(processes.reverse().map(app => app.stop())); }
    finally { await db.close(); }
  });
  createStore(db.path).close();

  async function distribution(version) {
    const root = join(dirname(db.path), version);
    const script = `document.title = '${version}';\n`;
    const hash = createHash('sha256').update(script).digest('base64url').slice(0, 8);
    const asset = `/assets/index-${hash}.js`;
    const html = `<!doctype html><title>${version}</title><script type="module" src="${asset}"></script>\n`;
    await mkdir(join(root, 'assets'), { recursive: true });
    await Promise.all([
      writeFile(join(root, 'index.html'), html),
      writeFile(join(root, asset), script),
      writeFile(join(root, `${version}.html`), html),
    ]);
    return { root, version, asset, script, html };
  }

  async function launch(distribution, env = {}) {
    const child = fork(worker, [db.path, distribution.root], {
      execArgv: [], env: { PATH: process.env.PATH, ...env },
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    const stopped = once(child, 'exit');
    let stop;
    const app = {
      stop() {
        stop ??= (async () => {
          if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
          const [code, signal] = await stopped;
          assert.equal(code, 0, `Stopping ${distribution.version} (${signal ?? 'graceful exit'})`);
        })();
        return stop;
      },
    };
    processes.push(app);
    const { port } = await new Promise((resolve, reject) => {
      child.once('message', resolve);
      stopped.then(([code, signal]) => reject(new Error(`Starting ${distribution.version} failed (${signal ?? code})`)), reject);
    });
    app.url = `http://127.0.0.1:${port}`;
    const headers = env.MONAPP_PUBLIC_ORIGIN ? { Host: new URL(env.MONAPP_PUBLIC_ORIGIN).host } : undefined;
    const ready = await transportRequest(new URL('/api/ready', app.url), { headers });
    assert.equal(ready.status, 200);
    assert.deepEqual(ready.data, { ok: true });
    return app;
  }

  return { distribution, launch, sockets };
}

async function staticResponse(origin, path, status, content, cache) {
  const url = new URL(path, origin).href;
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000), headers: { Connection: 'close' } });
  assert.equal(response.url, url);
  assert.equal(response.status, status);
  const text = await response.text();
  if (content !== undefined) assert.equal(text, content);
  if (cache !== undefined) assert.equal(response.headers.get('cache-control'), cache);
}

function assertIndex(origin, distribution) {
  return staticResponse(origin, '/', 200, distribution.html, 'no-cache');
}

function assertAsset(origin, distribution) {
  return staticResponse(origin, distribution.asset, 200, distribution.script, 'public, max-age=31536000, immutable');
}

test('Linux hands over two distributions and rolls back through the same URL with the same member session',
  linuxOnly, async t => {
    const { distribution, launch, sockets } = await fixture(t);
    const [old, next] = await Promise.all(['version-a', 'version-b'].map(distribution));
    const first = await launch(old);
    const origin = first.url;
    await assertIndex(origin, old);
    await assertAsset(origin, old);
    await staticResponse(origin, next.asset, 404);
    const actor = await account(origin, 'Membre de recette');
    const { cookie, id } = actor;
    const headers = { 'X-MonApp-Account': id, Connection: 'close' };
    const created = await request(origin, '/api/boards', { cookie, headers, method: 'POST', body: { name: 'Bascule' } });
    assert.equal(created.status, 201);
    const boardId = created.data.board.id;
    const boardPath = `/api/boards/${boardId}`;

    async function readBoard() {
      const read = await request(origin, boardPath, { cookie, headers });
      assert.equal(read.status, 200);
      return read.data;
    }

    async function checkSession() {
      const me = await request(origin, '/api/auth/me', { cookie, headers });
      assert.equal(me.status, 200);
      assert.equal(me.data.user.id, id);
      assert.equal(me.cookie, undefined);
    }

    async function joinBoard() {
      const client = connectBoard(origin, boardId, cookie, [['account', id]]);
      sockets.add(client.socket);
      await client.open;
      const snapshot = await client.next(frame => frame.type === 'snapshot');
      return { client, snapshot };
    }

    async function addText(connection, text, x) {
      const object = { id: randomUUID(), type: 'text', text, x, y: 8, w: 200, h: 150, color: '#523186' };
      const op = { id: randomUUID(), kind: 'create', object };
      connection.client.send({ type: 'op', draftScope: connection.snapshot.draftScope, op });
      const reply = await connection.client.next(frame => frame.op?.id === op.id || frame.opId === op.id);
      assert.equal(reply.type, 'op', reply.code);
      return reply.revision;
    }

    const originalRoom = await joinBoard();
    assert.equal(await addText(originalRoom, 'Avant la bascule', 8), 1);
    const originalClosed = once(originalRoom.client.socket, 'close');
    const candidate = await launch(next);
    assert.equal((await originalClosed)[0], 1012);
    await assertIndex(origin, next);
    await assertAsset(origin, old);
    await assertAsset(origin, next);
    await staticResponse(origin, `/${old.version}.html`, 404);
    await checkSession();
    const candidateRoom = await joinBoard();
    assert.equal(candidateRoom.snapshot.revision, 1);
    assert.equal(candidateRoom.snapshot.draftScope, originalRoom.snapshot.draftScope);
    assert.equal(await addText(candidateRoom, 'Écrit par B', 400), 2);

    const beforeConversion = await readBoard();
    const object = beforeConversion.objects.find(item => item.text === 'Écrit par B');
    assert.ok(object);
    const conversion = { requestId: randomUUID(), draftScope: beforeConversion.draftScope,
      observedRevision: beforeConversion.revision, currentObject: object, currentFormat: null, target: 'sticky' };
    const convert = () => request(origin, `${boardPath}/object-conversion/${object.id}`, {
      cookie, headers, method: 'POST', body: conversion,
    });
    const converted = await convert();
    assert.equal(converted.status, 201);
    assert.equal(converted.data.receipt.revision, 3);

    const candidateClosed = once(candidateRoom.client.socket, 'close');
    await launch(old);
    assert.equal((await candidateClosed)[0], 1012);
    await candidate.stop();
    await assertIndex(origin, old);
    await assertAsset(origin, old);
    await assertAsset(origin, next);
    await staticResponse(origin, `/${next.version}.html`, 404);
    await checkSession();

    const rolledBack = await readBoard();
    assert.equal(rolledBack.revision, 3);
    assert.deepEqual(rolledBack.objects.map(item => [item.text, item.type]).sort(), [
      ['Avant la bascule', 'text'], ['Écrit par B', 'sticky'],
    ]);
    const replay = await convert();
    assert.equal(replay.status, 200);
    assert.deepEqual(replay.data.receipt, converted.data.receipt);
    const rollbackRoom = await joinBoard();
    assert.equal(rollbackRoom.snapshot.revision, 3);
    assert.equal(rollbackRoom.snapshot.draftScope, originalRoom.snapshot.draftScope);
    assert.equal(await addText(rollbackRoom, 'Après le retour', 800), 4);
    assert.equal((await readBoard()).revision, 4);
  });

async function listenTls(t, server) {
  const sockets = new Set();
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  t.after(() => new Promise(resolve => {
    for (const socket of sockets) socket.destroy();
    server.close(resolve);
  }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `https://127.0.0.1:${server.address().port}`;
}

function transportRequest(url, { ca, method, origin, cookie, headers: extraHeaders, body } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const headers = { ...extraHeaders, ...(origin && { Origin: origin }), ...(cookie && { Cookie: cookie }),
    ...(payload !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }) };
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const outgoing = send(url, { method: method ?? (payload === undefined ? 'GET' : 'POST'),
      headers, ca, agent: false, signal: AbortSignal.timeout(5000) }, async response => {
      try {
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        const raw = Buffer.concat(chunks).toString();
        resolve({ status: response.statusCode, location: response.headers.location,
          data: response.headers['content-type']?.startsWith('application/json') ? JSON.parse(raw) : raw,
          cookies: response.headers['set-cookie'] ?? [] });
      } catch (error) { reject(error); }
    });
    outgoing.once('error', reject);
    outgoing.end(payload);
  });
}

function cookiePair(response, name) {
  const cookie = response.cookies.find(value => value.startsWith(`${name}=`));
  assert.ok(cookie?.includes('; Secure'), `Expected a secure ${name} cookie`);
  return cookie.split(';', 1)[0];
}

test('Linux keeps a visitor session and hands OIDC across two process transitions over HTTPS',
  { ...linuxOnly, skip: linuxOnly.skip || (!certificates && 'Needs loopback certificates from new-oidc-test-cert.ps1') }, async t => {
    const { distribution, launch, sockets } = await fixture(t);
    const [old, next] = await Promise.all(['https-a', 'https-b'].map(distribution));
    const caPath = join(certificates, 'ca.pem');
    const [ca, cert, key] = await Promise.all([caPath, join(certificates, 'server.pem'), join(certificates, 'server.key')].map(path => readFile(path)));
    let first;
    const origin = await listenTls(t, createTlsServer({ cert, key }, socket => {
      const peer = connect(Number(new URL(first.url).port), '127.0.0.1');
      socket.on('error', () => peer.destroy());
      peer.on('error', () => socket.destroy());
      socket.once('close', () => peer.destroy());
      peer.once('close', () => socket.destroy());
      socket.pipe(peer).pipe(socket);
    }));
    let provider;
    const issuer = await listenTls(t, createHttpsServer({ cert, key }, (req, res) => void provider.handleRequest(req, res))) + '/realm';
    const clientId = 'canevif-rolling-fixture';
    const clientSecret = randomUUID();
    const email = 'oidc-recette@example.test';
    const oidc = '/api/auth/oidc/';
    provider = createOidcTestProvider({ issuer, clientId, clientSecret, redirectUri: origin + oidc + 'callback',
      loginScope: 'openid email profile', identity: () => ({ subject: 'recette', claims: { email, email_verified: true } }) });
    const env = {
      NODE_EXTRA_CA_CERTS: caPath,
      MONAPP_SECURE_COOKIES: '1', MONAPP_PUBLIC_ORIGIN: origin,
      MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1',
      MONAPP_OIDC_ISSUER: issuer, MONAPP_OIDC_CLIENT_ID: clientId, MONAPP_OIDC_CLIENT_SECRET: clientSecret,
      MONAPP_OIDC_AUTO_LOGIN: '1',
    };
    first = await launch(old, env);
    const send = (path, options) => transportRequest(new URL(path, origin), { ca, origin, ...options });
    assert.equal((await send('/visiteur')).data, old.html);
    const registered = await send('/api/auth/register', {
      body: { name: 'Responsable de recette', email: 'responsable-recette@example.test', password: 'Recette-' + randomUUID() },
    });
    assert.equal(registered.status, 201);
    const owner = { cookie: cookiePair(registered, 'monapp_session'), headers: { 'X-MonApp-Account': registered.data.user.id } };
    const created = await send('/api/boards', { ...owner, body: { name: 'Tableau invité' } });
    assert.equal(created.status, 201);
    const boardPath = `/api/boards/${created.data.board.id}`;
    const linksPath = `${boardPath}/visitor-link`;
    const issued = await send(linksPath, { ...owner, body: { role: 'contribute', durationHours: 1 } });
    assert.equal(issued.status, 201);
    const linkId = issued.data.link.id;
    const redeemed = await send('/api/visitors/redeem', { body: { token: issued.data.token } });
    assert.equal(redeemed.status, 200);
    assert.equal(redeemed.data.linkId, linkId);
    const guest = { cookie: cookiePair(redeemed, '__Host-monapp_visitor'), headers: { 'X-MonApp-Visit': linkId } };

    async function joinGuest() {
      const socket = new WebSocket(origin.replace('https:', 'wss:') + '/api/visitors/live', {
        ca, headers: { Cookie: guest.cookie, Origin: origin }, handshakeTimeout: 5000,
      });
      sockets.add(socket);
      await once(socket, 'open');
      const ready = once(socket, 'message', { signal: AbortSignal.timeout(5000) });
      socket.send(JSON.stringify({ type: 'join', linkId }));
      const notice = JSON.parse((await ready)[0].toString());
      assert.equal(notice.type, 'ready');
      assert.equal(notice.writable, true);
      return { socket, ...notice };
    }

    const before = await joinGuest();
    const beforeClosed = once(before.socket, 'close');
    const started = await send(oidc + 'start', { body: {} });
    assert.equal(started.status, 200);
    const flow = cookiePair(started, '__Host-monapp-oidc');
    const authorized = await transportRequest(new URL(started.data.authorizationUrl), { ca });
    assert.equal(authorized.status, 303);
    const callback = authorized.location;
    assert.equal(new URL(callback).origin, origin);
    const exchanges = () => provider.calls.filter(path => path === '/realm/token').length;
    assert.equal(exchanges(), 0);

    const candidate = await launch(next, env);
    assert.equal((await beforeClosed)[0], 1012);
    assert.equal((await send('/visiteur')).data, next.html);
    const during = await joinGuest();
    assert.equal(during.scope, before.scope);
    const object = { id: randomUUID(), type: 'sticky', text: 'Contribution pendant la bascule', x: 8, y: 8, w: 188, h: 160 };
    const op = { id: randomUUID(), kind: 'create', object };
    const submit = scope => send('/api/visitors/notes', { ...guest,
      headers: { ...guest.headers, 'X-MonApp-Visit-Scope': scope }, body: op });
    const written = await submit(during.scope);
    assert.equal(written.status, 200);
    assert.equal(written.data.revision, 1);
    assert.deepEqual(written.cookies, []);
    const callbackOnCandidate = await send(callback, { cookie: flow });
    assert.equal(callbackOnCandidate.status, 303);
    assert.equal(callbackOnCandidate.location, '/?oidc=complete');
    assert.equal(exchanges(), 1);

    const duringClosed = once(during.socket, 'close');
    await launch(old, env);
    assert.equal((await duringClosed)[0], 1012);
    await candidate.stop();
    const after = await joinGuest();
    assert.equal(after.scope, before.scope);
    assert.equal(after.revision, 1);
    const snapshot = await send('/api/visitors/board', guest);
    assert.equal(snapshot.status, 200);
    assert.deepEqual(snapshot.data.objects, [object]);
    assert.deepEqual(snapshot.cookies, []);
    const duplicate = await submit(after.scope);
    assert.equal(duplicate.status, 200);
    assert.deepEqual(duplicate.data, { ...written.data, duplicate: true });
    assert.equal((await send('/api/auth/me', guest)).data.user, null);

    const completed = await send(oidc + 'complete-login', { cookie: flow, body: {} });
    assert.equal(completed.status, 200);
    assert.equal(completed.data.user.email, email);
    const session = cookiePair(completed, 'monapp_session');
    assert.equal((await send('/api/auth/me', { cookie: session })).data.user.id, completed.data.user.id);
    assert.equal((await send(callback, { cookie: flow })).location, '/?oidc=error');
    assert.equal(exchanges(), 1);

    const revoked = once(after.socket, 'close', { signal: AbortSignal.timeout(5000) });
    assert.equal((await send(`${linksPath}/${linkId}`, { ...owner, method: 'DELETE' })).status, 200);
    assert.equal((await revoked)[0], 1008);
    const denied = await send('/api/visitors/board', guest);
    assert.equal(denied.status, 401);
    assert.equal(denied.data.code, 'visitor_access_unavailable');
  });
