import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { on, once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { scimSchemas } from '../../server/scim-protocol.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://127.0.0.1:4495';
const issuer = 'https://127.0.0.1:4494/mock';
const host = new URL(origin).host;
const callback = '/api/auth/oidc/callback';
const usersPath = '/scim/v2/Users';
const cookieOf = (response, name) => response.headers['set-cookie']?.find(line => line.startsWith(`${name}=`))?.split(';')[0];
const memberCookie = response => cookieOf(response, '__Host-canevif_session');
const guestCookie = response => cookieOf(response, '__Host-canevif_visitor');

async function fixture(t) {
  const database = await temporaryDatabase();
  const env = {
    CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_OIDC_ISSUER: issuer, CANEVIF_OIDC_CLIENT_ID: 'canevif-scim-runtime',
    CANEVIF_OIDC_CLIENT_SECRET: randomUUID(), CANEVIF_VISITOR_LINKS: '1',
  };
  const provider = createOidcTestProvider({ issuer, clientId: env.CANEVIF_OIDC_CLIENT_ID,
    clientSecret: env.CANEVIF_OIDC_CLIENT_SECRET, redirectUri: origin + callback });
  const sockets = new Set();
  let app;
  function start(directory) {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    try {
      return startServer(database.path, { secureCookies: true, oidcTest: {
        env: { ...env, ...directory },
        async fetch(...args) {
          try { return await provider.fetch(...args); }
          catch { throw new Error('Échange OIDC de recette inattendu.'); }
        },
      } });
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
    }
  }
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    await app?.close();
    await database.close();
  });
  app = await start();

  async function call(path, { method = 'GET', cookie, token, body, headers = {} } = {}) {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const fields = {
      Host: host,
      ...(method !== 'GET' && { Origin: origin }),
      ...(cookie && { Cookie: cookie }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(payload !== undefined && { 'Content-Type': path.startsWith('/scim/') ? 'application/scim+json' : 'application/json',
        'Content-Length': Buffer.byteLength(payload) }),
      ...headers,
    };
    return new Promise((resolve, reject) => {
      const request = httpRequest(`${app.url}${path}`, { method, headers: fields, timeout: 5000 }, response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          try {
            const raw = Buffer.concat(chunks).toString('utf8');
            resolve({ status: response.statusCode, headers: response.headers, data: raw ? JSON.parse(raw) : null });
          } catch { reject(new Error('Réponse de recette non conforme au format JSON.')); }
        });
      });
      request.on('error', reject);
      request.on('timeout', () => request.destroy(new Error('La requête HTTP de recette a expiré.')));
      request.end(payload);
    });
  }

  function live(boardId, cookie) {
    const socket = new WebSocket(`${app.url.replace(/^http/u, 'ws')}/api/boards/${boardId}/live`, {
      headers: { Host: host, Origin: origin, Cookie: cookie }, handshakeTimeout: 4000,
    });
    sockets.add(socket);
    socket.on('error', () => {});
    socket.once('close', () => sockets.delete(socket));
    return socket;
  }

  return {
    call, live, database: database.path,
    async restart(directory) { await app.close(); app = null; app = await start(directory); },
    async signIn(subject, claims = {}) {
      const flow = await call('/api/auth/oidc/start', { method: 'POST', body: {} });
      assert.equal(flow.status, 200);
      const path = provider.authorize(flow.data.authorizationUrl, subject, { claims });
      return call(path, { cookie: cookieOf(flow, '__Host-canevif-oidc'), headers: {
        Origin: new URL(issuer).origin, 'Sec-Fetch-Site': 'cross-site',
      } });
    },
  };
}

function scimResponse(response, status, schema) {
  assert.equal(response.status, status);
  assert.equal(response.headers['content-type'], 'application/scim+json');
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(response.data.schemas, [schema]);
  return response.data;
}

function assertDeniedLogin(response) {
  assert.equal(response.status, 303);
  assert.equal(response.headers.location, '/?oidc=error');
  assert.ok(!memberCookie(response));
}

function assertSuccessfulLogin(response) {
  assert.equal(response.status, 303);
  assert.equal(response.headers.location, '/?oidc=signed');
  const cookie = memberCookie(response);
  assert.ok(cookie);
  return cookie;
}

async function snapshot(socket) {
  const [frame] = await once(socket, 'message', { signal: AbortSignal.timeout(4000) });
  const data = JSON.parse(frame.toString());
  assert.equal(data.type, 'snapshot');
  return data;
}

async function operation(socket, op, draftScope) {
  const frames = on(socket, 'message', { signal: AbortSignal.timeout(4000) });
  socket.send(JSON.stringify({ type: 'op', op, draftScope }));
  for await (const [raw] of frames) {
    const frame = JSON.parse(raw.toString());
    if (frame.type === 'error' && frame.opId === op.id || frame.type === 'op' && frame.op.id === op.id) return frame;
    const batch = frame.type === 'ops' && frame.operations.find(commit => commit.op.id === op.id);
    if (batch) return batch;
  }
}

function rejectedUpgrade(socket) {
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.once('open', () => { socket.close(); reject(new Error('Session révoquée acceptée.')); });
    socket.once('unexpected-response', (_request, response) => {
      response.resume();
      resolve(response.statusCode);
      socket.terminate();
    });
  });
}

function persistedAccess(database, userId) {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    return {
      sessions: db.prepare('SELECT count(*) AS total FROM sessions WHERE user_id = ?').get(userId).total,
      scopes: db.prepare('SELECT count(*) AS total FROM board_draft_scopes WHERE user_id = ?').get(userId).total,
      boards: db.prepare('SELECT count(*) AS total FROM boards WHERE owner_id = ?').get(userId).total,
    };
  } finally { db.close(); }
}

test('a managed SCIM account links an exact OIDC subject and suspension survives a restart', { timeout: 30_000 }, async t => {
  const app = await fixture(t);
  const token = randomBytes(32).toString('base64url');
  const disabled = await app.call(usersPath, { token });
  scimResponse(disabled, 404, scimSchemas.error);
  const legacyPassword = `Qa-${randomUUID()}`;
  const legacyEmail = 'proprietaire@annuaire.example.test';
  const owner = await app.call('/api/auth/register', { method: 'POST', body: {
    name: 'Propriétaire de recette', email: legacyEmail, password: legacyPassword,
  } });
  assert.equal(owner.status, 201);
  const ownerCookie = memberCookie(owner);
  const org = await app.call('/api/organizations', { method: 'POST', cookie: ownerCookie, body: { name: 'Organisation de recette' } });
  assert.equal(org.status, 201);
  const organizationId = org.data.organization.id;
  const directory = {
    CANEVIF_SCIM_DIRECTORY_ID: randomUUID(), CANEVIF_SCIM_ORGANIZATION_ID: organizationId,
    CANEVIF_SCIM_TOKEN_SHA256: createHash('sha256').update(token).digest('hex'),
    CANEVIF_SCIM_TOKEN_EXPIRES_AT: new Date(Date.now() + 3_600_000).toISOString(), CANEVIF_SCIM_BIND_OIDC_SUBJECT: '1',
  };
  await app.restart({ ...directory, CANEVIF_SCIM_TOKEN_EXPIRES_AT: new Date(Date.now() - 60_000).toISOString() });
  scimResponse(await app.call(usersPath, { token }), 401, scimSchemas.error);
  await app.restart(directory);

  const scim = (path, options) => app.call(path, { token, ...options });
  const creation = (userName, externalId) => ({ schemas: [scimSchemas.user], userName, externalId, displayName: 'Membre de recette', active: true });
  const changeActive = (id, active) => scim(`${usersPath}/${id}`, { method: 'PATCH', body: {
    schemas: [scimSchemas.patch], Operations: [{ op: 'replace', path: 'active', value: active }],
  } });
  const noBearer = await app.call(usersPath, { cookie: ownerCookie });
  scimResponse(noBearer, 401, scimSchemas.error);
  assert.match(noBearer.headers['www-authenticate'], /^Bearer\b/u);
  scimResponse(await app.call(usersPath, { token: randomBytes(32).toString('base64url') }), 401, scimSchemas.error);
  scimResponse(await scim(usersPath, { headers: { Host: 'autre.example.test' } }), 403, scimSchemas.error);
  scimResponse(await scim(usersPath, { headers: { Origin: 'https://autre.example.test' } }), 403, scimSchemas.error);
  assert.deepEqual((await app.call('/api/auth/me', { token })).data, { user: null });

  const collisionSubject = 'Directory-Legacy-Collision';
  const collision = await scim(usersPath, { method: 'POST', body: creation(legacyEmail.toUpperCase(), collisionSubject) });
  assert.equal(scimResponse(collision, 409, scimSchemas.error).scimType, 'uniqueness');
  const original = await app.call('/api/auth/login', { method: 'POST', body: { email: legacyEmail, password: legacyPassword } });
  assert.equal(original.status, 200);
  assert.equal(original.data.user.id, owner.data.user.id);
  assertDeniedLogin(await app.signIn(collisionSubject, { email: legacyEmail, email_verified: true }));
  scimResponse(await changeActive(owner.data.user.id, false), 404, scimSchemas.error);

  const username = 'membre@annuaire.example.test';
  const subject = 'Directory-Member-Exact';
  const created = await scim(usersPath, { method: 'POST', body: creation(username, subject) });
  const managed = scimResponse(created, 201, scimSchemas.user);
  const resourcePath = `${usersPath}/${managed.id}`;
  assert.equal(managed.userName, username);
  assert.equal(managed.externalId, subject);
  assert.equal(managed.active, true);
  assert.equal(managed.meta.location, origin + resourcePath);
  assert.equal(created.headers.location, managed.meta.location);
  const counted = scimResponse(await scim(`${usersPath}?count=0`), 200, scimSchemas.list);
  assert.deepEqual([counted.totalResults, counted.itemsPerPage, counted.Resources.length], [1, 0, 0]);
  const url = new URLSearchParams({ filter: `externalId eq ${JSON.stringify(subject)}` });
  const filtered = scimResponse(await scim(`${usersPath}?${url}`), 200, scimSchemas.list);
  assert.deepEqual(filtered.Resources.map(user => user.id), [managed.id]);
  const changedIdentity = await scim(resourcePath, { method: 'PATCH', body: {
    schemas: [scimSchemas.patch], Operations: [{ op: 'replace', path: 'externalId', value: 'Directory-Other-Subject' }],
  } });
  assert.equal(scimResponse(changedIdentity, 400, scimSchemas.error).scimType, 'mutability');
  assert.deepEqual(scimResponse(await scim(resourcePath), 200, scimSchemas.user), managed);

  assertDeniedLogin(await app.signIn(subject.toLowerCase(), { email: username, email_verified: true }));
  const firstCookie = assertSuccessfulLogin(await app.signIn(subject, { email: legacyEmail }));
  const secondCookie = assertSuccessfulLogin(await app.signIn(subject));
  assert.ok(firstCookie !== secondCookie);
  assert.equal((await app.call('/api/auth/me', { cookie: firstCookie })).data.user.id, managed.id);
  assert.deepEqual((await app.call('/api/organizations', { cookie: firstCookie })).data.organizations.map(({ id, role }) => ({ id, role })),
    [{ id: organizationId, role: 'member' }]);

  // A known fixture password hash proves that the managed-account guard is not relying on a random password alone.
  const db = new DatabaseSync(app.database);
  try {
    db.prepare('UPDATE users SET password_hash = (SELECT password_hash FROM users WHERE id = ?) WHERE id = ?').run(owner.data.user.id, managed.id);
  } finally { db.close(); }
  const deniedPassword = await app.call('/api/auth/login', { method: 'POST', body: { email: username, password: legacyPassword } });
  assert.equal(deniedPassword.status, 401);
  assert.ok(!memberCookie(deniedPassword));

  const note = { id: randomUUID(), type: 'sticky', x: 20, y: 40, w: 188, h: 132, text: 'Contenu privé à conserver' };
  const board = await app.call('/api/boards/import', { method: 'POST', cookie: firstCookie, body: { name: 'Tableau personnel de recette', objects: [note] } });
  assert.equal(board.status, 201);
  const boardId = board.data.board.id;
  const boardPath = `/api/boards/${boardId}`;
  assert.equal((await app.call(boardPath, { cookie: ownerCookie })).status, 404);
  const issued = await app.call(`${boardPath}/visitor-link`, { method: 'POST', cookie: firstCookie, body: { durationHours: 1 } });
  assert.equal(issued.status, 201);
  const redeem = () => app.call('/api/visitors/redeem', { method: 'POST', body: { token: issued.data.token } });
  const redeemed = await redeem();
  assert.equal(redeemed.status, 200);
  const visitor = guestCookie(redeemed);
  assert.ok(visitor);
  assert.equal((await app.call('/api/visitors/board', { cookie: visitor })).data.board.id, boardId);

  const first = app.live(boardId, firstCookie);
  const second = app.live(boardId, secondCookie);
  const initial = await Promise.all([snapshot(first), snapshot(second)]);
  const scope = initial[0].draftScope;
  assert.ok(typeof scope === 'string' && scope.length > 0 && initial[1].draftScope === scope);
  assert.deepEqual(persistedAccess(app.database, managed.id), { sessions: 2, scopes: 1, boards: 1 });
  const closed = Promise.all([first, second].map(socket => once(socket, 'close', { signal: AbortSignal.timeout(5000) })));
  const [suspended, closeFrames] = await Promise.all([changeActive(managed.id, false), closed]);
  assert.equal(scimResponse(suspended, 200, scimSchemas.user).active, false);
  assert.deepEqual(closeFrames.map(([code]) => code), [1008, 1008]);
  for (const cookie of [firstCookie, secondCookie]) {
    assert.deepEqual((await app.call('/api/auth/me', { cookie })).data, { user: null });
    assert.equal((await app.call(boardPath, { cookie })).status, 401);
  }
  assert.equal(await rejectedUpgrade(app.live(boardId, secondCookie)), 401);
  assertDeniedLogin(await app.signIn(subject));
  assert.equal((await app.call('/api/visitors/board', { cookie: visitor })).status, 401);
  assert.equal((await redeem()).status, 404);
  assert.deepEqual(persistedAccess(app.database, managed.id), { sessions: 0, scopes: 0, boards: 1 });

  await app.restart(directory);
  assert.equal(scimResponse(await scim(resourcePath), 200, scimSchemas.user).active, false);
  assert.deepEqual(persistedAccess(app.database, managed.id), { sessions: 0, scopes: 0, boards: 1 });
  assertDeniedLogin(await app.signIn(subject));
  assert.equal(scimResponse(await changeActive(managed.id, true), 200, scimSchemas.user).active, true);
  const renewedCookie = assertSuccessfulLogin(await app.signIn(subject));
  assert.ok(renewedCookie !== firstCookie && renewedCookie !== secondCookie);
  const resumed = app.live(boardId, renewedCookie);
  const recovered = await snapshot(resumed);
  assert.ok(typeof recovered.draftScope === 'string' && recovered.draftScope !== scope);
  assert.deepEqual(recovered.objects, [note]);
  assert.equal((await app.call(boardPath, { cookie: firstCookie })).status, 401);
  assert.equal((await app.call('/api/visitors/board', { cookie: visitor })).status, 401);
  const update = { id: randomUUID(), kind: 'update', objectId: note.id, patch: { x: note.x + 5 } };
  assert.equal((await operation(resumed, update, scope)).code, 'write_scope_changed');
  const persisted = await operation(resumed, { ...update, id: randomUUID() }, recovered.draftScope);
  assert.equal(persisted.op.patch.x, note.x + 5);
});
