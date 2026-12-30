import { sealedName } from '../../server/former-name.mjs';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { EventEmitter, once } from 'node:events';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { WebSocket } from 'ws';
import { oidcOptions } from '../../server/oidc.mjs';
import { createActivityWriteQueue } from '../../server/activity-write-queue.mjs';
import { quizPublicationBatch } from '../../server/presentation-quiz-publication-store.mjs';
import { createStore } from '../../server/store.mjs';
import { createBoardBatchImportExecutor } from '../../server/board-batch-import-executor.mjs';
import { createBoardVersionCaptureExecutor } from '../../server/board-version-capture.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { connectorStepAnchor } from '../../server/connector-step-layout.mjs';
import { scimSchemas } from '../../server/scim-protocol.mjs';
import { boardCoverJpeg } from '../support/board-cover-fixture.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const environment = {
  CANEVIF_OIDC_ISSUER: 'https://127.0.0.1:4494/mock',
  CANEVIF_OIDC_CLIENT_ID: 'canevif-local-test',
  CANEVIF_OIDC_CLIENT_SECRET: 'fixture-credential',
  CANEVIF_PUBLIC_ORIGIN: 'https://127.0.0.1:4495',
};
const issuer = environment.CANEVIF_OIDC_ISSUER;
const clientId = environment.CANEVIF_OIDC_CLIENT_ID;
const origin = environment.CANEVIF_PUBLIC_ORIGIN;
const callbackPath = '/api/auth/oidc/callback';
const callbackUrl = origin + callbackPath;
const startPath = '/api/auth/oidc/start';
const linkPath = '/api/auth/oidc/link';
const configPath = '/api/auth/oidc/config';
const genericFailure = '/?oidc=error';
const password = 'Local-fixture-password';
const appCookie = (lines) => lines.find((line) => line.startsWith('__Host-canevif_session='))?.split(';')[0];
const flowCookie = (lines) => lines.find((line) => line.startsWith('__Host-canevif-oidc='))?.split(';')[0];

function mockProvider(options = {}) {
  return createOidcTestProvider({
    issuer, clientId, clientSecret: environment.CANEVIF_OIDC_CLIENT_SECRET, redirectUri: callbackUrl, ...options,
  });
}

async function fixture(t, provider = mockProvider(), extras = () => ({})) {
  const database = await temporaryDatabase();
  let time = Date.now();
  const options = {
    secureCookies: true, oidcTest: { env: { ...environment }, fetch: provider.fetch, now: () => time },
  };
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  let app;
  const sockets = new Set();
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    await app?.close();
    await database.close();
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  });
  app = await startServer(database.path, { ...options, ...extras(database.path) });

  async function call(path, { method = 'GET', cookie, body, crossSite = false, accountId, originHeader, authorization,
    extraHeaders, bytes, binary = false, signal, beforeBody } = {}) {
    const publicOrigin = new URL(options.oidcTest.env.CANEVIF_PUBLIC_ORIGIN);
    const headers = { Host: publicOrigin.host };
    if (cookie) headers.Cookie = cookie;
    if (authorization !== undefined) headers.Authorization = authorization;
    if (accountId !== undefined) headers['X-Canevif-Account'] = accountId;
    if (originHeader !== undefined) {
      if (originHeader !== null) headers.Origin = originHeader;
    } else if (method !== 'GET' || crossSite) headers.Origin = crossSite ? new URL(issuer).origin : publicOrigin.origin;
    if (crossSite) headers['Sec-Fetch-Site'] = 'cross-site';
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const payload = bytes ?? (body === undefined ? undefined : JSON.stringify(body));
    Object.assign(headers, extraHeaders);
    if (payload !== undefined) headers['Content-Length'] = Buffer.byteLength(payload);
    if (beforeBody) headers.Expect = '100-continue';
    const { message, received } = await new Promise((resolve, reject) => {
      const outgoing = httpRequest(`${app.url}${path}`, { method, headers, signal }, (message) => {
        const chunks = [];
        message.on('data', (chunk) => chunks.push(chunk));
        message.on('error', reject);
        message.on('end', () => resolve({ message, received: Buffer.concat(chunks) }));
      });
      outgoing.on('error', reject);
      if (beforeBody) {
        outgoing.once('continue', () => {
          try { beforeBody(); outgoing.end(payload); }
          catch (error) { outgoing.destroy(error); }
        });
        outgoing.flushHeaders();
      } else outgoing.end(payload);
    });
    return {
      status: message.statusCode, data: !binary && received.length ? JSON.parse(received.toString('utf8')) : null,
      ...(binary && { bytes: received, headers: message.headers }),
      location: message.headers.location, cookies: message.headers['set-cookie'] ?? [],
      cache: message.headers['cache-control'], referrerPolicy: message.headers['referrer-policy'],
    };
  }

  function liveSocket(path, cookie, accounts, query = []) {
    const publicOrigin = new URL(options.oidcTest.env.CANEVIF_PUBLIC_ORIGIN);
    const url = new URL(path, app.url.replace(/^http/u, 'ws'));
    for (const account of accounts) url.searchParams.append('account', account);
    for (const [name, value] of query) url.searchParams.append(name, value);
    const socket = new WebSocket(url, {
      headers: { Host: publicOrigin.host, Origin: publicOrigin.origin, Cookie: cookie }, handshakeTimeout: 4000,
    });
    sockets.add(socket);
    socket.on('error', () => {});
    socket.once('close', () => sockets.delete(socket));
    return socket;
  }

  const callPost = (path, body, cookie) => call(path, { method: 'POST', body, cookie });
  async function register(name) {
    const email = `${name.toLowerCase()}@example.test`;
    const result = await callPost('/api/auth/register', { name, email, password });
    return { id: result.data.user.id, name, email, cookie: appCookie(result.cookies) };
  }
  const complete = (path, cookie) => call(path, { cookie, crossSite: true });
  const fixtureSessionHash = cookie => createHash('sha256').update(cookie.slice('__Host-canevif_session='.length)).digest('hex');
  function proofFor(cookie, { includeAuthTime = false, includeFingerprints = false } = {}) {
    const hash = fixtureSessionHash(cookie);
    const db = new DatabaseSync(database.path, { readOnly: true });
    try {
      const authentication = includeAuthTime ? ', auth_time AS authTime' : '';
      const fingerprints = includeFingerprints ? ', profile_fingerprint AS profileFingerprint, subject_fingerprint AS subjectFingerprint' : '';
      const row = db.prepare('SELECT issuer, verified_at AS verifiedAt' + authentication + fingerprints
        + ' FROM session_oidc_proofs WHERE token_hash = ?').get(hash);
      return row ? { ...row } : null;
    } finally { db.close(); }
  }
  return {
    provider, call, callPost, complete, register, proofFor, fixtureSessionHash, now: () => time,
    live: (boardId, cookie, accounts, query) => liveSocket(`/api/boards/${boardId}/live`, cookie, accounts, query),
    visitorLive: cookie => liveSocket('/api/visitors/live', cookie, []),
    fixtureDatabasePath: database.path,
    executeFixtureSql(sql, ...values) {
      const db = new DatabaseSync(database.path);
      try {
        if (values.length) db.prepare(sql).run(...values);
        else db.exec(sql);
      } finally { db.close(); }
    },
    readFixtureSql(sql, ...values) {
      const db = new DatabaseSync(database.path, { readOnly: true });
      try { return { ...db.prepare(sql).get(...values) }; } finally { db.close(); }
    },
    advance(ms) { time += ms; },
    async restart(overrides, whileStopped, allowOrganizationSsoPolicySlice = false) {
      await app?.close();
      app = null;
      whileStopped?.();
      if (overrides) options.oidcTest.env = { ...environment, ...overrides };
      options.oidcTest.allowOrganizationSsoPolicySlice = allowOrganizationSsoPolicySlice;
      app = await startServer(database.path, { ...options, ...extras(database.path) });
    },
  };
}

test('a local password and OIDC proof bind an existing account without email adoption or a password-issued session', { timeout: 15_000 }, async (t) => {
  const { provider, call, callPost, complete, register, restart, proofFor, now } = await fixture(t);
  const owner = await register('Nour');
  const other = await register('Camille');
  async function readSessions(cookie) {
    const result = await call('/api/auth/sessions', { cookie });
    assert.equal(result.status, 200);
    return result.data;
  }
  const passwordSessions = await readSessions(owner.cookie);
  assert.equal(passwordSessions.sessions.length, 1);
  const [registered] = passwordSessions.sessions;
  assert.equal(registered.authMethod, 'password');
  assert.equal(registered.current, true);
  assert.equal(proofFor(owner.cookie), null);
  assert.deepEqual((await call(configPath, { cookie: owner.cookie })).data, { enabled: true, linked: false });
  assert.equal(provider.calls.length, 0);
  assert.equal((await callPost(startPath, {}, owner.cookie)).data.code, 'oidc_already_signed_in');
  assert.equal((await callPost(linkPath, { password: 'wrong' }, owner.cookie)).status, 401);
  assert.equal((await callPost(linkPath, { password })).status, 401);
  assert.equal(provider.calls.length, 0);

  const unlinked = await callPost(startPath, {});
  const unlinkedCallback = provider.authorize(unlinked.data.authorizationUrl, 'unbound-subject', {
    claims: { email: owner.email, email_verified: true },
  });
  const unauthorized = await complete(unlinkedCallback, flowCookie(unlinked.cookies));
  assert.equal(unauthorized.location, genericFailure);
  assert.equal(appCookie(unauthorized.cookies), undefined);
  assert.deepEqual((await call(configPath, { cookie: owner.cookie })).data, { enabled: true, linked: false });

  const attempt = await callPost(linkPath, { password }, owner.cookie);
  assert.equal(attempt.status, 200);
  assert.equal(attempt.cookies.length, 1);
  assert.match(attempt.cookies[0], /^__Host-canevif-oidc=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=300$/);
  assert.equal(attempt.cache, 'no-store');
  assert.equal(appCookie(attempt.cookies), undefined);
  const path = provider.authorize(attempt.data.authorizationUrl, 'stable-subject', { claims: { email: other.email } });
  const approved = await complete(path, flowCookie(attempt.cookies));
  assert.equal(approved.status, 303);
  assert.equal(approved.location, '/?oidc=linked', `Provider calls: ${provider.calls.join(', ')}`);
  assert.equal(approved.cache, 'no-store');
  assert.equal(approved.referrerPolicy, 'no-referrer');
  assert.equal(appCookie(approved.cookies), undefined);
  assert.match(approved.cookies[0], /Max-Age=0$/);
  assert.equal((await complete(path, flowCookie(attempt.cookies))).location, genericFailure);
  assert.deepEqual((await call(configPath, { cookie: owner.cookie })).data, { enabled: true, linked: true });
  assert.deepEqual(await readSessions(owner.cookie), passwordSessions);
  assert.equal(proofFor(owner.cookie), null);
  assert.deepEqual((await call(configPath, { cookie: other.cookie })).data, { enabled: true, linked: false });
  assert.equal((await callPost(linkPath, { password }, owner.cookie)).data.code, 'oidc_already_linked');

  const collision = await callPost(linkPath, { password }, other.cookie);
  const rejected = await complete(provider.authorize(collision.data.authorizationUrl, 'stable-subject'), flowCookie(collision.cookies));
  assert.equal(rejected.location, genericFailure);
  assert.equal(appCookie(rejected.cookies), undefined);
  assert.equal((await call(configPath, { cookie: other.cookie })).data.linked, false);

  const completedByProvider = await callPost(startPath, {});
  const cancelledPath = provider.authorize(completedByProvider.data.authorizationUrl, 'stable-subject');
  const localLogin = await callPost('/api/auth/login', { email: other.email, password }, flowCookie(completedByProvider.cookies));
  assert.ok(appCookie(localLogin.cookies));
  assert.match(localLogin.cookies.find((line) => line.startsWith('__Host-canevif-oidc=')), /Max-Age=0$/);
  assert.equal((await complete(cancelledPath, flowCookie(completedByProvider.cookies))).location, genericFailure);

  await restart();
  const start = await callPost(startPath, {});
  const lastProviderAuthentication = Math.floor(now() / 1000) - 3600;
  const callback = provider.authorize(start.data.authorizationUrl, 'stable-subject', { claims: { auth_time: lastProviderAuthentication } });
  const login = await complete(callback, flowCookie(start.cookies));
  assert.equal(login.status, 303);
  assert.equal(login.location, '/?oidc=signed');
  assert.match(login.cookies.find((line) => line.startsWith('__Host-canevif_session=')), /SameSite=Strict; .*; Secure$/);
  const oidcCookie = appCookie(login.cookies);
  assert.notEqual(oidcCookie, owner.cookie);
  assert.deepEqual(proofFor(oidcCookie), { issuer, verifiedAt: now() });
  await restart();
  assert.deepEqual(proofFor(oidcCookie), { issuer, verifiedAt: now() });
  assert.deepEqual((await call('/api/auth/me', { cookie: oidcCookie })).data.user, {
    id: owner.id, email: owner.email, name: owner.name,
  });
  const oidcSessions = await readSessions(oidcCookie);
  assert.equal(oidcSessions.sessions.length, 2);
  const [oidcSession, originalPasswordSession] = oidcSessions.sessions;
  assert.deepEqual(Object.keys(oidcSession).sort(), ['authMethod', 'createdAt', 'current', 'expiresAt', 'id']);
  assert.equal(oidcSession.authMethod, 'oidc');
  assert.equal(oidcSession.current, true);
  assert.notEqual(oidcSession.id, registered.id);
  assert.deepEqual(originalPasswordSession, { ...registered, current: false });

  const passwordLogin = await callPost('/api/auth/login', { email: owner.email, password });
  assert.equal(passwordLogin.status, 200);
  assert.equal(passwordLogin.data.user.id, owner.id);
  const passwordCookie = appCookie(passwordLogin.cookies);
  assert.equal(proofFor(passwordCookie), null);
  const afterPassword = await readSessions(passwordCookie);
  assert.equal(afterPassword.sessions.length, 3);
  assert.equal(afterPassword.sessions[0].authMethod, 'password');
  assert.equal(afterPassword.sessions[0].current, true);
  assert.deepEqual(afterPassword.sessions.find(session => session.id === oidcSession.id), { ...oidcSession, current: false });
  const ended = await call('/api/auth/sessions/' + oidcSession.id, { cookie: passwordCookie, method: 'DELETE' });
  assert.deepEqual(ended.data, { endedCount: 1 });
  assert.equal(proofFor(oidcCookie), null);
});

test('a projected OIDC client secret authenticates both account linking and login after restart', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.register('Nour');
  const root = dirname(f.fixtureDatabasePath);
  const version = join(root, '..2026_12_14');
  mkdirSync(version);
  const key = join(version, 'client-secret');
  writeFileSync(key, environment.CANEVIF_OIDC_CLIENT_SECRET + '\r\n');
  symlinkSync(version, join(root, '..data'), process.platform === 'win32' ? 'junction' : 'dir');
  const file = process.platform === 'win32' ? join(root, '..data', 'client-secret') : join(root, 'client-secret');
  if (process.platform !== 'win32') symlinkSync('..data/client-secret', file);
  await f.restart({ CANEVIF_OIDC_CLIENT_SECRET: undefined, CANEVIF_OIDC_CLIENT_SECRET_FILE: file });
  writeFileSync(key, 'unused-until-restart');
  await linkVerificationAccount(f, owner, 'projected-subject');

  writeFileSync(key, environment.CANEVIF_OIDC_CLIENT_SECRET + '\n');
  await f.restart();
  const start = await f.callPost(startPath, {});
  const callback = f.provider.authorize(start.data.authorizationUrl, 'projected-subject');
  const login = await f.complete(callback, flowCookie(start.cookies));
  assert.equal(login.location, '/?oidc=signed');
  const cookie = appCookie(login.cookies);
  assert.deepEqual(f.proofFor(cookie), { issuer, verifiedAt: f.now() });
  assert.equal((await f.call('/api/auth/me', { cookie })).data.user.id, owner.id);
});

test('invalid callbacks share one public result and prevent replay, expiry and revoked-session binding', { timeout: 15_000 }, async (t) => {
  const { provider, call, callPost, complete, register, advance } = await fixture(t);
  const user = await register('Nour');
  assert.equal((await call(startPath, { method: 'POST', body: {}, crossSite: true })).status, 403);
  const reject = async (path, cookie) => {
    const response = await complete(path, cookie);
    assert.equal(response.status, 303);
    assert.equal(response.location, genericFailure);
    assert.equal(response.data, null);
    assert.equal(appCookie(response.cookies), undefined);
  };

  const wrongState = await callPost(linkPath, { password }, user.cookie);
  const correct = provider.authorize(wrongState.data.authorizationUrl, 'pending-user');
  const mismatched = new URL(correct, origin);
  mismatched.searchParams.set('state', 'A'.repeat(43));
  const before = provider.calls.length;
  await reject(correct);
  await reject(`${mismatched.pathname}${mismatched.search}`, flowCookie(wrongState.cookies));
  assert.equal(provider.calls.length, before);

  const expired = await callPost(linkPath, { password }, user.cookie);
  const expiredPath = provider.authorize(expired.data.authorizationUrl, 'expired-user');
  advance(5 * 60 * 1000 + 1);
  await reject(expiredPath, flowCookie(expired.cookies));
  assert.equal(provider.calls.length, before);
  for (const options of [
    { claims: { nonce: 'unrecognized-fixture-nonce' } },
    { claims: { aud: 'different-fixture-client' } },
    { claims: { azp: 'different-fixture-client' } },
    { claims: { iss: 'https://127.0.0.1:4494/other' } },
    { claims: { exp: Math.floor(Date.now() / 1000) - 120 } },
    { claims: { auth_time: undefined } },
    { claims: { auth_time: Math.floor(Date.now() / 1000) - 120 } },
    { invalidSignature: true },
    { omitIdToken: true },
  ]) {
    const attempt = await callPost(linkPath, { password }, user.cookie);
    const path = provider.authorize(attempt.data.authorizationUrl, 'unbound-test-identity', options);
    await reject(path, flowCookie(attempt.cookies));
    await reject(path, flowCookie(attempt.cookies));
  }
  assert.equal((await call(configPath, { cookie: user.cookie })).data.linked, false);

  const pending = await callPost(linkPath, { password }, user.cookie);
  const providerHold = provider.holdNextExchange();
  const callback = reject(provider.authorize(pending.data.authorizationUrl, 'revoked-user'), flowCookie(pending.cookies));
  try {
    await Promise.race([providerHold.entered, callback.then(() => { throw new Error('Fixture never reached the token endpoint'); })]);
    await callPost('/api/auth/logout', undefined, user.cookie);
  } finally {
    providerHold.release();
  }
  await callback;
  const signedBackIn = await callPost('/api/auth/login', { email: user.email, password });
  assert.equal((await call(configPath, { cookie: appCookie(signedBackIn.cookies) })).data.linked, false);
});

test('OIDC is opt-in, HTTPS-only and refuses unsupported or redirected provider metadata', { timeout: 15_000 }, async (t) => {
  assert.equal(oidcOptions({}, false), null);
  assert.throws(() => oidcOptions(environment, false), /CANEVIF_SECURE_COOKIES/);
  assert.throws(() => oidcOptions({ ...environment, CANEVIF_OIDC_ISSUER: issuer.replace('https', 'http') }, true), /https:\/\/ complètes/);
  assert.throws(() => oidcOptions({ ...environment, CANEVIF_PUBLIC_ORIGIN: origin + '/any-path' }, true), /CANEVIF_PUBLIC_ORIGIN n’a pas de chemin/);
  assert.throws(() => oidcOptions({ ...environment, CANEVIF_OIDC_ISSUER: issuer + '/.well-known/openid-configuration' }, true), /CANEVIF_OIDC_ISSUER est l’identifiant/);
  const currentMode = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.throws(() => oidcOptions(environment, true, { fetch }), /test configuration/);
  } finally {
    if (currentMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = currentMode;
  }
  const metadataChanges = { token_endpoint: 'https://127.0.0.1:4499/token' };
  const provider = mockProvider({ metadataChanges });
  const { callPost } = await fixture(t, provider);
  const output = await callPost(startPath, {});
  assert.equal(output.status, 503);
  assert.equal(output.data.code, 'oidc_unavailable');
  assert.equal(output.cookies.length, 0);
  assert.equal(provider.calls.length, 1);
  delete metadataChanges.token_endpoint;
  metadataChanges.code_challenge_methods_supported = ['plain'];
  assert.equal((await callPost(startPath, {})).data.code, 'oidc_unavailable');
  assert.equal(provider.calls.length, 2);
});

test('ending another session cancels only its pending OIDC proofs before or during token exchange', { timeout: 15_000 }, async (t) => {
  const { provider, call, callPost, complete, register } = await fixture(t);
  const user = await register('Nour');
  const login = async () => appCookie((await callPost('/api/auth/login', { email: user.email, password })).cookies);
  const current = await login();
  const own = (await call('/api/auth/sessions?limit=1', { cookie: user.cookie })).data.sessions[0];
  const link = await callPost(linkPath, { password }, user.cookie);
  const stale = provider.authorize(link.data.authorizationUrl, 'revoked-before-exchange');
  const count = provider.calls.length;
  const ended = await call(`/api/auth/sessions/${own.id}`, { method: 'DELETE', cookie: current });
  assert.deepEqual(ended.data, { endedCount: 1 });
  assert.equal((await complete(stale, flowCookie(link.cookies))).location, genericFailure);
  assert.equal(provider.calls.length, count);

  const active = await login();
  const linkedOther = await callPost(linkPath, { password }, active);
  const currentLink = await callPost(linkPath, { password }, current);
  const held = provider.holdNextExchange();
  const otherCallback = complete(provider.authorize(linkedOther.data.authorizationUrl, 'revoked-during-exchange'), flowCookie(linkedOther.cookies));
  try {
    await Promise.race([held.entered, otherCallback.then(() => { throw new Error('Fixture never reached the token endpoint'); })]);
    assert.deepEqual((await call('/api/auth/sessions', { method: 'DELETE', cookie: current })).data, { endedCount: 1 });
  } finally {
    held.release();
  }
  assert.equal((await otherCallback).location, genericFailure);
  assert.equal((await call(configPath, { cookie: current })).data.linked, false);
  const valid = provider.authorize(currentLink.data.authorizationUrl, 'still-authorized');
  assert.equal((await complete(valid, flowCookie(currentLink.cookies))).location, '/?oidc=linked');
  assert.equal((await call(configPath, { cookie: current })).data.linked, true);
});

const verifyPath = '/api/auth/oidc/verify';
const completeVerificationPath = '/api/auth/oidc/complete-verification';
const verificationLanding = '/?oidc=verify';

function verificationPost(f, path, actor, overrides = {}) {
  return f.call(path, { method: 'POST', body: {}, cookie: actor.cookie, accountId: actor.id, ...overrides });
}

function verificationCookies(session, flow) {
  return [session, flow].filter(Boolean).join('; ');
}

async function linkVerificationAccount(f, owner, subject) {
  const start = await f.callPost(linkPath, { password }, owner.cookie);
  assert.equal(start.status, 200);
  const result = await f.complete(f.provider.authorize(start.data.authorizationUrl, subject), flowCookie(start.cookies));
  assert.equal(result.location, '/?oidc=linked');
  assert.equal(f.proofFor(owner.cookie), null);
}

async function startVerification(f, owner) {
  const start = await verificationPost(f, verifyPath, owner);
  assert.equal(start.status, 200);
  assert.deepEqual(Object.keys(start.data), ['authorizationUrl']);
  assert.equal(start.cache, 'no-store');
  const request = new URL(start.data.authorizationUrl);
  assert.equal(request.searchParams.get('prompt'), 'login');
  assert.equal(request.searchParams.get('max_age'), '0');
  assert.equal(request.searchParams.get('code_challenge_method'), 'S256');
  const flow = flowCookie(start.cookies);
  assert.ok(flow);
  assert.equal(appCookie(start.cookies), undefined);
  assert.ok(start.cookies.some(line => line.startsWith('__Host-canevif-oidc=')
    && line.includes('HttpOnly') && line.includes('Secure') && line.includes('SameSite=Lax')));
  return { authorizationUrl: start.data.authorizationUrl, flow };
}

async function stageVerification(f, owner, subject, options = {}) {
  const { authorizationUrl, flow } = await startVerification(f, owner);
  const path = f.provider.authorize(authorizationUrl, subject, options);
  // This callback deliberately sends the transient Lax cookie and no member cookie.
  const callback = await f.complete(path, flow);
  assert.equal(callback.status, 303);
  assert.equal(callback.cache, 'no-store');
  assert.equal(appCookie(callback.cookies), undefined);
  return { callback, flow, path };
}

function assertVerificationDenied(response, status, code) {
  assert.equal(response.status, status);
  assert.equal(response.data?.code, code);
  assert.equal(appCookie(response.cookies), undefined);
}

async function accountSessions(f, cookie) {
  const result = await f.call('/api/auth/sessions', { cookie });
  assert.equal(result.status, 200);
  return result.data.sessions;
}

test('OIDC verification proves fresh identity without a member cookie at callback and rotates only the initiating session', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.register('Aline');
  const other = await f.register('Camille');
  const subject = 'verification-same-principal';
  await linkVerificationAccount(f, owner, subject);
  const siblingLogin = await f.callPost('/api/auth/login', { email: owner.email, password });
  const siblingCookie = appCookie(siblingLogin.cookies);
  assert.equal(siblingLogin.status, 200);
  assert.ok(siblingCookie);
  const before = await accountSessions(f, owner.cookie);
  assert.equal(before.length, 2);
  assert.ok(before.every(session => session.authMethod === 'password'));
  const originalSession = before.find(session => session.current);
  const siblingSession = before.find(session => !session.current);
  assert.ok(originalSession && siblingSession);

  assertVerificationDenied(await verificationPost(f, verifyPath, owner, { accountId: other.id }), 403, 'oidc_verification_unavailable');
  assertVerificationDenied(await verificationPost(f, verifyPath, owner, { originHeader: null }), 403, 'invalid_origin');

  const verifiedAt = f.now();
  const assertedAuthentication = Math.floor(verifiedAt / 1000);
  const { callback, flow, path } = await stageVerification(f, owner, subject, { claims: { auth_time: assertedAuthentication } });
  assert.equal(callback.location, verificationLanding);
  assert.equal(callback.cookies.length, 0);
  assert.equal(f.proofFor(owner.cookie), null);
  assert.deepEqual(await accountSessions(f, owner.cookie), before);
  assert.equal((await f.call('/api/auth/me', { cookie: owner.cookie })).data.user.id, owner.id);

  const providerCalls = f.provider.calls.length;
  const duplicateCallback = await f.complete(path, flow);
  assert.equal(duplicateCallback.status, 303);
  assert.equal(duplicateCallback.location, genericFailure);
  assert.equal(appCookie(duplicateCallback.cookies), undefined);
  assert.equal(f.provider.calls.length, providerCalls);

  const exactCookies = verificationCookies(owner.cookie, flow);
  assertVerificationDenied(await verificationPost(f, completeVerificationPath, owner, { cookie: flow }),
    401, 'unauthorized');
  for (const originHeader of [null, new URL(issuer).origin]) {
    assertVerificationDenied(await verificationPost(f, completeVerificationPath, owner, { cookie: exactCookies, originHeader }),
      403, 'invalid_origin');
  }
  assertVerificationDenied(await verificationPost(f, completeVerificationPath, owner, { cookie: exactCookies, accountId: undefined }),
    403, 'oidc_verification_unavailable');
  assertVerificationDenied(await verificationPost(f, completeVerificationPath, owner), 403, 'oidc_verification_unavailable');
  assertVerificationDenied(await verificationPost(f, completeVerificationPath, other, {
    cookie: verificationCookies(other.cookie, flow),
  }), 403, 'oidc_verification_unavailable');
  assertVerificationDenied(await verificationPost(f, completeVerificationPath, owner, {
    cookie: verificationCookies(siblingCookie, flow),
  }), 403, 'oidc_verification_unavailable');
  assert.deepEqual(await accountSessions(f, owner.cookie), before);

  f.advance(1250);
  const results = await Promise.all(Array.from({ length: 2 }, () =>
    verificationPost(f, completeVerificationPath, owner, { cookie: exactCookies })));
  assert.equal(results.filter(response => response.status === 200).length, 1);
  const success = results.find(response => response.status === 200);
  const replay = results.find(response => response !== success);
  assert.ok([401, 403].includes(replay.status));
  assertVerificationDenied(replay, replay.status, replay.status === 401 ? 'unauthorized' : 'oidc_verification_unavailable');
  assert.equal(success.data.user.id, owner.id);
  assert.equal(success.cache, 'no-store');
  assert.ok(success.cookies.some(line => line.startsWith('__Host-canevif_session=') && line.includes('SameSite=Strict')
    && line.includes('HttpOnly') && line.includes('Secure')));
  assert.ok(success.cookies.some(line => line.startsWith('__Host-canevif-oidc=') && line.includes('Max-Age=0')));
  const rotated = appCookie(success.cookies);
  assert.ok(rotated && rotated !== owner.cookie && rotated !== siblingCookie);
  assert.deepEqual(f.proofFor(rotated, { includeAuthTime: true }), { issuer, verifiedAt, authTime: assertedAuthentication });
  assert.equal((await f.call('/api/auth/me', { cookie: owner.cookie })).data.user, null);
  assert.equal((await f.call('/api/auth/me', { cookie: siblingCookie })).data.user.id, owner.id);
  assert.equal((await f.call('/api/auth/me', { cookie: other.cookie })).data.user.id, other.id);
  const after = await accountSessions(f, rotated);
  assert.equal(after.length, 2);
  assert.ok(!after.some(session => session.id === originalSession.id));
  assert.deepEqual(after.find(session => !session.current), siblingSession);
  assert.equal(after.find(session => session.current).authMethod, 'oidc');
  assertVerificationDenied(await verificationPost(f, completeVerificationPath, owner, {
    cookie: verificationCookies(rotated, flow),
  }), 403, 'oidc_verification_unavailable');
});

test('an old signed authentication, a different subject, a revoked session or an expired proof cannot verify an account', { timeout: 17_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.register('Aline');
  const subject = 'verification-exact-subject';
  await linkVerificationAccount(f, owner, subject);
  for (const [actorSubject, claims] of [
    [subject, { auth_time: undefined }],
    [subject, { auth_time: Math.floor(f.now() / 1000) - 120 }],
    ['different-signed-subject', { email: owner.email, email_verified: true }],
  ]) {
    const { callback, flow } = await stageVerification(f, owner, actorSubject, { claims });
    assert.equal(callback.location, genericFailure);
    assertVerificationDenied(await verificationPost(f, completeVerificationPath, owner, {
      cookie: verificationCookies(owner.cookie, flow),
    }), 403, 'oidc_verification_unavailable');
    assert.equal(f.proofFor(owner.cookie), null);
    assert.equal((await accountSessions(f, owner.cookie))[0].authMethod, 'password');
  }

  const sibling = await f.callPost('/api/auth/login', { email: owner.email, password });
  assert.equal(sibling.status, 200);
  const survivor = { ...owner, cookie: appCookie(sibling.cookies) };
  assert.ok(survivor.cookie);
  const originalSession = (await accountSessions(f, owner.cookie)).find(session => session.current);
  const revoked = await stageVerification(f, owner, subject);
  assert.equal(revoked.callback.location, verificationLanding);
  const removal = await f.call('/api/auth/sessions/' + originalSession.id, { method: 'DELETE', cookie: survivor.cookie });
  assert.deepEqual(removal.data, { endedCount: 1 });
  assertVerificationDenied(await verificationPost(f, completeVerificationPath, owner, {
    cookie: verificationCookies(owner.cookie, revoked.flow),
  }), 401, 'unauthorized');
  assertVerificationDenied(await verificationPost(f, completeVerificationPath, survivor, {
    cookie: verificationCookies(survivor.cookie, revoked.flow),
  }), 403, 'oidc_verification_unavailable');

  const expired = await stageVerification(f, survivor, subject);
  assert.equal(expired.callback.location, verificationLanding);
  f.advance(5 * 60 * 1000 + 1);
  assertVerificationDenied(await verificationPost(f, completeVerificationPath, survivor, {
    cookie: verificationCookies(survivor.cookie, expired.flow),
  }), 403, 'oidc_verification_unavailable');
  assert.equal(f.proofFor(survivor.cookie), null);
  assert.deepEqual((await accountSessions(f, survivor.cookie)).map(session => session.authMethod), ['password']);
});

test('failure while inserting an OIDC verification proof rolls back session rotation and spends the handle', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.register('Mila');
  const subject = 'verification-rollback-principal';
  await linkVerificationAccount(f, owner, subject);
  const created = await f.callPost('/api/boards', { name: 'Tableau avec session conservée' }, owner.cookie);
  assert.equal(created.status, 201);
  const boardPath = '/api/boards/' + created.data.board.id;
  const before = await f.call(boardPath, { cookie: owner.cookie });
  assert.equal(before.status, 200);
  assert.equal(before.data.board.role, 'owner');
  const sessions = await accountSessions(f, owner.cookie);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].authMethod, 'password');

  const attempted = await stageVerification(f, owner, subject);
  assert.equal(attempted.callback.location, verificationLanding);
  const exact = { cookie: verificationCookies(owner.cookie, attempted.flow) };
  f.executeFixtureSql("CREATE TRIGGER test_abort_verified_session BEFORE INSERT ON session_oidc_proofs"
    + " WHEN NEW.auth_time IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Synthetic OIDC proof insert failure'); END;");
  try {
    assertVerificationDenied(await verificationPost(f, completeVerificationPath, owner, exact), 500, 'internal_error');
    assert.deepEqual(await accountSessions(f, owner.cookie), sessions);
    assert.equal(f.proofFor(owner.cookie, { includeAuthTime: true }), null);
    const after = await f.call(boardPath, { cookie: owner.cookie });
    assert.equal(after.status, 200);
    assert.deepEqual(after.data, before.data);
  } finally {
    f.executeFixtureSql('DROP TRIGGER test_abort_verified_session');
  }

  assertVerificationDenied(await verificationPost(f, completeVerificationPath, owner, exact), 403, 'oidc_verification_unavailable');
  assert.deepEqual(await accountSessions(f, owner.cookie), sessions);
  assert.equal(f.proofFor(owner.cookie), null);

  const retry = await stageVerification(f, owner, subject);
  assert.equal(retry.callback.location, verificationLanding);
  const successful = await verificationPost(f, completeVerificationPath, owner, {
    cookie: verificationCookies(owner.cookie, retry.flow),
  });
  assert.equal(successful.status, 200);
  assert.equal(successful.data.user.id, owner.id);
  const rotated = appCookie(successful.cookies);
  assert.ok(rotated && rotated !== owner.cookie);
  assert.equal((await f.call(boardPath, { cookie: owner.cookie })).status, 401);
  const restored = await f.call(boardPath, { cookie: rotated });
  assert.equal(restored.status, 200);
  assert.deepEqual(restored.data, before.data);
  const reverified = await accountSessions(f, rotated);
  assert.equal(reverified.length, 1);
  assert.equal(reverified[0].authMethod, 'oidc');
  assert.equal(f.proofFor(rotated)?.issuer, issuer);
});

test('SSO preflight is a pinned owner-only read scoped to one organization', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.register('Clara');
  const member = await f.register('Marin');
  const other = await f.register('Lucie');
  async function create(creator, path, body, pinned = false) {
    const result = await f.call(path, {
      method: 'POST', cookie: creator.cookie, body, ...(pinned && { accountId: creator.id }),
    });
    assert.equal(result.status, 201);
    return result.data;
  }
  const { organization: org } = await create(owner, '/api/organizations', { name: 'Organisation Atlas' });
  const { organization: otherOrg } = await create(other, '/api/organizations', { name: 'Organisation Boréal' });
  const orgPath = `/api/organizations/${org.id}`;
  const otherPath = `/api/organizations/${otherOrg.id}`;
  const { token: invite } = await create(owner, `${orgPath}/invites`, {});
  assert.equal((await f.callPost('/api/organization-invites/redeem', { token: invite }, member.cookie)).status, 200);
  await create(owner, `${orgPath}/invites`, {});
  await create(other, `${otherPath}/invites`, {});
  await create(other, `${otherPath}/invites`, {});

  const { space } = await create(owner, `${orgPath}/spaces`, { name: 'Espace Atlas' });
  const { board } = await create(owner, '/api/boards', { name: 'Tableau Atlas', spaceId: space.id });
  const { board: personalBoard } = await create(owner, '/api/boards', { name: 'Tableau personnel' });
  for (const id of [board.id, personalBoard.id]) {
    await create(owner, `/api/boards/${id}/invite`, { role: 'viewer' });
    await create(owner, `/api/boards/${id}/read-grants`, { label: 'Lecture de recette', lifetime: '1h' }, true);
  }

  const subject = 'Atlas-Owner-Subject';
  await linkVerificationAccount(f, owner, subject);
  const scimToken = randomBytes(32).toString('base64url');
  const directory = {
    CANEVIF_SCIM_DIRECTORY_ID: randomUUID(), CANEVIF_SCIM_ORGANIZATION_ID: org.id,
    CANEVIF_SCIM_TOKEN_SHA256: createHash('sha256').update(scimToken).digest('hex'),
    CANEVIF_SCIM_TOKEN_EXPIRES_AT: new Date(Date.now() + 3_600_000).toISOString(), CANEVIF_SCIM_BIND_OIDC_SUBJECT: '1',
  };
  await f.restart(directory);
  for (const active of [true, false]) {
    const resource = await f.call('/scim/v2/Users', {
      method: 'POST', authorization: `Bearer ${scimToken}`,
      body: {
        schemas: [scimSchemas.user], userName: `automate-${active}@example.test`,
        externalId: `Atlas-Managed-${active}`, displayName: 'Provision de recette', active,
      },
    });
    assert.equal(resource.status, 201);
  }

  const url = `${orgPath}/sso/preflight`;
  const read = (actor, path = url, overrides = {}) => f.call(path, { cookie: actor.cookie, accountId: actor.id, ...overrides });
  for (const accountId of [undefined, member.id, [owner.id, owner.id]]) {
    assertVerificationDenied(await read(owner, url, { accountId }), 403, 'sso_preflight_account_changed');
  }
  assertVerificationDenied(await read(owner, url, { cookie: undefined }), 401, 'unauthorized');
  assertVerificationDenied(await read(member), 403, 'forbidden');
  assertVerificationDenied(await read(other), 404, 'organization_not_found');
  assertVerificationDenied(await read(owner, `${url}?scope=all`), 404, 'not_found');
  assertVerificationDenied(await read(owner, url, { method: 'POST', body: {} }), 404, 'not_found');

  const expected = {
    version: 1, mode: 'preview-only', provider: { status: 'configured-https' },
    owner: { status: 'verification-required', freshUntil: null },
    installation: { status: 'preflight-only' }, rollback: { status: 'missing' },
    scope: {
      activeMembers: 3, linkedMembers: 2, scimManagedActive: 1, pendingOrganizationInvites: 1,
      pendingBoardInvites: 1, unexpiredBoardReadGrants: 1, guestLinks: 'personal-only', scimService: 'configured',
    },
    blockers: ['owner_verification_required', 'members_unlinked', 'installation_preflight_only', 'rollback_missing'],
  };
  const auditBefore = await f.call(`${orgPath}/audit`, { cookie: owner.cookie });
  assert.equal(auditBefore.status, 200);
  const before = f.provider.calls.length;
  const report = await read(owner);
  assert.equal(report.status, 200);
  assert.equal(report.cache, 'no-store');
  assert.deepEqual(report.cookies, []);
  assert.deepEqual(report.data, { preflight: expected });
  const otherReport = await read(other, `${otherPath}/sso/preflight`);
  assert.equal(otherReport.status, 200);
  assert.deepEqual(otherReport.data.preflight.scope, {
    activeMembers: 1, linkedMembers: 0, scimManagedActive: 0, pendingOrganizationInvites: 2,
    pendingBoardInvites: 0, unexpiredBoardReadGrants: 0, guestLinks: 'personal-only', scimService: 'not-configured',
  });
  assert.equal(f.provider.calls.length, before);
  assert.deepEqual((await f.call(`${orgPath}/audit`, { cookie: owner.cookie })).data, auditBefore.data);

  assert.equal((await f.callPost(`/api/boards/${board.id}/archive`, {}, owner.cookie)).status, 200);
  const archived = (await read(owner)).data.preflight.scope;
  assert.equal(archived.pendingBoardInvites, 0);
  assert.equal(archived.unexpiredBoardReadGrants, 0);

  await f.restart({ ...directory, CANEVIF_SCIM_TOKEN_EXPIRES_AT: new Date(Date.now() - 60_000).toISOString() });
  const expiredDirectory = (await read(owner)).data.preflight.scope;
  assert.equal(expiredDirectory.scimService, 'expired');
  assert.equal(expiredDirectory.scimManagedActive, 1);
});

test('SSO preflight freshness survives the same profile restart and still requires the linked identity and session', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  let owner = await f.register('Solene');
  const subject = 'Owner-Preflight-Subject';
  const created = await f.callPost('/api/organizations', { name: 'Organisation Iris' }, owner.cookie);
  assert.equal(created.status, 201);
  const url = `/api/organizations/${created.data.organization.id}/sso/preflight`;
  const read = async (cookie = owner.cookie) => {
    const before = f.provider.calls.length;
    const report = await f.call(url, { cookie, accountId: owner.id });
    assert.equal(report.status, 200);
    assert.equal(report.cache, 'no-store');
    assert.equal(f.provider.calls.length, before);
    return report.data.preflight;
  };
  await linkVerificationAccount(f, owner, subject);
  const normalFlow = await f.callPost(startPath, {}, undefined);
  assert.equal(normalFlow.status, 200);
  const normalLogin = await f.complete(f.provider.authorize(normalFlow.data.authorizationUrl, subject), flowCookie(normalFlow.cookies));
  assert.equal(normalLogin.location, '/?oidc=signed');
  const siblingCookie = appCookie(normalLogin.cookies);
  assert.ok(siblingCookie);
  const needsProof = { status: 'verification-required', freshUntil: null };
  assert.deepEqual((await read(siblingCookie)).owner, needsProof);
  assert.deepEqual((await read()).owner, needsProof);

  async function verify() {
    const authTime = Math.floor(f.now() / 1000) - 15;
    const { callback, flow } = await stageVerification(f, owner, subject, { claims: { auth_time: authTime } });
    assert.equal(callback.location, verificationLanding);
    assert.deepEqual((await read()).owner, needsProof);
    const completion = await verificationPost(f, completeVerificationPath, owner, {
      cookie: verificationCookies(owner.cookie, flow),
    });
    assert.equal(completion.status, 200);
    const cookie = appCookie(completion.cookies);
    assert.ok(cookie && cookie !== owner.cookie);
    const oldCookie = owner.cookie;
    owner = { ...owner, cookie };
    assertVerificationDenied(await f.call(url, { cookie: oldCookie, accountId: owner.id }), 401, 'unauthorized');
    return authTime;
  }

  let authTime = await verify();
  const fresh = await read();
  assert.deepEqual(fresh.provider, { status: 'verified' });
  assert.deepEqual(fresh.owner, { status: 'fresh', freshUntil: new Date((authTime + 300) * 1000).toISOString() });
  assert.deepEqual(fresh.blockers, ['installation_preflight_only', 'rollback_missing']);
  assert.deepEqual((await read(siblingCookie)).owner, needsProof);
  const expectedProof = {
    issuer, verifiedAt: f.now(), authTime,
    profileFingerprint: organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }),
    subjectFingerprint: organizationSsoSubjectFingerprint(issuer, subject),
  };
  const inspectProof = cookie => f.proofFor(cookie, { includeAuthTime: true, includeFingerprints: true });
  assert.deepEqual(inspectProof(owner.cookie), expectedProof);
  await f.restart();
  assert.deepEqual(inspectProof(owner.cookie), expectedProof);
  assert.deepEqual(await read(), fresh);

  for (const profileChange of [
    { CANEVIF_OIDC_CLIENT_ID: 'canevif-second-client' },
    { CANEVIF_PUBLIC_ORIGIN: 'https://127.0.0.1:4496' },
  ]) {
    await f.restart(profileChange);
    assert.equal((await f.call('/api/auth/me', { cookie: owner.cookie })).data.user.id, owner.id);
    const aged = await read();
    assert.deepEqual(aged.provider, { status: 'configured-https' });
    assert.deepEqual(aged.owner, needsProof);
  }
  await f.restart({});
  assert.deepEqual(await read(), fresh);

  const rebind = 'UPDATE oidc_identities SET subject = ? WHERE issuer = ? AND user_id = ?';
  f.executeFixtureSql(rebind, 'Different-Subject', issuer, owner.id);
  assert.deepEqual((await read()).owner, needsProof);
  f.executeFixtureSql(rebind, subject, issuer, owner.id);
  assert.deepEqual(await read(), fresh);

  // A predecessor can still write the original column list on the migrated database.
  const siblingHash = f.fixtureSessionHash(siblingCookie);
  f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', siblingHash);
  f.executeFixtureSql(
    'INSERT INTO session_oidc_proofs (token_hash, issuer, verified_at, auth_time) VALUES (?, ?, ?, ?)',
    siblingHash, issuer, f.now(), authTime,
  );
  assert.deepEqual(inspectProof(siblingCookie), {
    issuer, verifiedAt: f.now(), authTime, profileFingerprint: null, subjectFingerprint: null,
  });
  assert.deepEqual((await read(siblingCookie)).owner, needsProof);

  // Replay initialization with the actual pre-feature table shape and an otherwise fresh signed proof.
  await f.restart(undefined, () => f.executeFixtureSql(`
    ALTER TABLE session_oidc_proofs DROP COLUMN profile_fingerprint;
    ALTER TABLE session_oidc_proofs DROP COLUMN subject_fingerprint;
  `));
  assert.deepEqual(inspectProof(owner.cookie), { ...expectedProof, profileFingerprint: null, subjectFingerprint: null });
  assert.equal((await f.call('/api/auth/me', { cookie: owner.cookie })).data.user.id, owner.id);
  assert.deepEqual((await read()).owner, needsProof);

  authTime = await verify();
  f.advance((authTime + 300) * 1000 - f.now());
  const expired = await read();
  assert.deepEqual(expired.provider, { status: 'configured-https' });
  assert.deepEqual(expired.owner, { status: 'expired', freshUntil: null });
  assert.deepEqual(expired.blockers, ['owner_verification_expired', 'installation_preflight_only', 'rollback_missing']);
});

test('SSO policy slice protects typed grid reads and refuses a production launch with active policies', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.register('Romy');
  const outsider = await f.register('Lison');
  const subject = 'Policy-Slice-Owner';
  await linkVerificationAccount(f, owner, subject);
  const authTime = Math.floor(f.now() / 1000);
  const { callback, flow } = await stageVerification(f, owner, subject, { claims: { auth_time: authTime } });
  assert.equal(callback.location, verificationLanding);
  const verified = await verificationPost(f, completeVerificationPath, owner, {
    cookie: verificationCookies(owner.cookie, flow),
  });
  assert.equal(verified.status, 200);
  const protectedCookie = appCookie(verified.cookies);
  assert.ok(protectedCookie);
  const login = await f.callPost('/api/auth/login', { email: owner.email, password });
  assert.equal(login.status, 200);
  const passwordCookie = appCookie(login.cookies);
  assert.ok(passwordCookie);

  async function organizationBoard(name) {
    const org = await f.callPost('/api/organizations', { name }, passwordCookie);
    assert.equal(org.status, 201);
    const organizationId = org.data.organization.id;
    const space = await f.callPost(`/api/organizations/${organizationId}/spaces`, { name: 'Espace de recette' }, passwordCookie);
    assert.equal(space.status, 201);
    const board = await f.callPost('/api/boards', { name, spaceId: space.data.space.id }, passwordCookie);
    assert.equal(board.status, 201);
    return { organizationId, boardId: board.data.board.id };
  }
  const restricted = await organizationBoard('Organisation protégée de recette');
  const ordinary = await organizationBoard('Organisation témoin de recette');
  const personal = await f.callPost('/api/boards', { name: 'Tableau personnel de recette' }, passwordCookie);
  assert.equal(personal.status, 201);
  const objectId = randomUUID();
  const text = serializeTableText([['Montant'], ['5']]);
  const grid = { id: objectId, type: 'table', x: 0, y: 0, w: 280, h: 120, text };
  const fields = [{ id: randomUUID(), kind: 'decimal' }];
  const profileFingerprint = organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId });

  await assert.rejects(f.restart(undefined, () => {
    f.executeFixtureSql(organizationSsoPolicySchema);
    f.executeFixtureSql('INSERT INTO organization_sso_policies (organization_id) VALUES (?)', ordinary.organizationId);
    f.executeFixtureSql(`INSERT INTO organization_sso_policies
      (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
      VALUES (?, 1, ?, ?, ?, 120)`, restricted.organizationId, issuer, profileFingerprint, authTime);
    for (const boardId of [restricted.boardId, ordinary.boardId, personal.data.board.id]) {
      f.executeFixtureSql('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, -1)',
        boardId, objectId, JSON.stringify(grid));
      f.executeFixtureSql(`INSERT INTO board_table_fields (board_id, object_id, created_revision, text_digest, fields)
        VALUES (?, ?, -1, ?, ?)`, boardId, objectId, createHash('sha256').update(JSON.stringify(text)).digest('hex'), JSON.stringify(fields));
    }
  }), { code: 'organization_sso_policy_activation_unavailable' });

  await f.restart(undefined, undefined, true);
  const read = (boardId, cookie, options = {}) => f.call(
    `/api/boards/${boardId}/table-fields/${options.objectId ?? objectId}`, { cookie, accountId: owner.id, ...options },
  );
  const response = await read(restricted.boardId, protectedCookie);
  assert.equal(response.status, 200);
  assert.equal(response.cache, 'no-store');
  assert.deepEqual(response.data, { generation: -1, fields });
  for (const target of [ordinary.boardId, personal.data.board.id]) {
    assert.deepEqual((await read(target, passwordCookie)).data, { generation: -1, fields });
  }
  for (const requested of [objectId, randomUUID()]) {
    assertVerificationDenied(await read(restricted.boardId, passwordCookie, { objectId: requested }), 403, 'organization_sso_required');
  }
  assertVerificationDenied(await read(restricted.boardId, outsider.cookie, { accountId: outsider.id }), 404, 'board_not_found');
  assertVerificationDenied(await read(restricted.boardId, protectedCookie, { accountId: [owner.id, owner.id] }), 403, 'table_fields_account_changed');
  assertVerificationDenied(await read(restricted.boardId, protectedCookie, { objectId: randomUUID() }), 404, 'table_not_found');

  f.advance(120_000);
  assertVerificationDenied(await read(restricted.boardId, protectedCookie), 403, 'organization_sso_required');
  assert.deepEqual((await read(personal.data.board.id, protectedCookie)).data, { generation: -1, fields });
  assert.equal((await f.call('/api/auth/me', { cookie: protectedCookie })).data.user.id, owner.id);
});

test('SSO list filters run before FTS limits, inbox cursors and unread counts', { timeout: 25_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.register('Imani');
  const author = await f.register('Gael');
  const subject = 'Aggregate-Scope-Owner';
  await linkVerificationAccount(f, owner, subject);
  const authTime = Math.floor(f.now() / 1000);

  async function verify(actor, signedAt) {
    const { callback, flow } = await stageVerification(f, actor, subject, { claims: { auth_time: signedAt } });
    assert.equal(callback.location, verificationLanding);
    const response = await verificationPost(f, completeVerificationPath, actor, {
      cookie: verificationCookies(actor.cookie, flow),
    });
    assert.equal(response.status, 200);
    assert.ok(appCookie(response.cookies));
    return appCookie(response.cookies);
  }
  const verifiedCookie = await verify(owner, authTime);
  const login = await f.callPost('/api/auth/login', { email: owner.email, password });
  assert.equal(login.status, 200);
  const passwordCookie = appCookie(login.cookies);
  assert.ok(passwordCookie);
  const note = (text, y = 0) => ({ id: randomUUID(), type: 'sticky', x: 0, y, w: 180, h: 120, text });
  async function call(cookie, path, method = 'GET', body) {
    return f.call(path, { cookie, accountId: owner.id, method, body });
  }

  const personal = await call(passwordCookie, '/api/boards/import', 'POST', {
    name: 'Témoin personnel', objects: [note('quartz personnel')], importId: randomUUID(),
  });
  assert.equal(personal.status, 201);
  const personalBoardId = personal.data.board.id;

  async function createOrganizationBoard(name, objects) {
    const root = await call(passwordCookie, '/api/organizations', 'POST', { name });
    assert.equal(root.status, 201);
    const organizationId = root.data.organization.id;
    const space = await call(passwordCookie, `/api/organizations/${organizationId}/spaces`, 'POST', { name: 'Espace de recette' });
    assert.equal(space.status, 201);
    const boards = await call(passwordCookie, '/api/boards/import-batch', 'POST', {
      spaceId: space.data.space.id, importId: randomUUID(), boards: [{ name, objects }],
    });
    assert.equal(boards.status, 201);
    assert.equal(boards.data.boards.length, 1);
    return { organizationId, spaceId: space.data.space.id, boardId: boards.data.boards[0].id };
  }

  const allowed = await createOrganizationBoard('Témoin organisation autorisée', [note('quartz admissible')]);
  const card = { id: randomUUID(), type: 'card', x: 200, y: 0, w: 220, h: 120, text: 'Carte organisation réservée' };
  const blocked = await createOrganizationBoard('Témoin organisation réservée', [
    ...Array.from({ length: 32 }, (_, i) => note(`quartz réservé ${i + 1}`, 140 * i)), card,
  ]);
  const archived = [];
  for (const [name, placement] of [['Archives personnelles', null], ['Archives autorisées', allowed], ['Archives réservées', blocked]]) {
    const created = await call(passwordCookie, '/api/boards', 'POST', { name, ...(placement && { spaceId: placement.spaceId }) });
    assert.equal(created.status, 201);
    const boardId = created.data.board.id;
    assert.equal((await call(passwordCookie, `/api/boards/${boardId}/archive`, 'POST', {})).status, 200);
    archived.push(boardId);
  }
  const [personalArchive, allowedArchive, blockedArchive] = archived;
  const inbox = ['/api/notifications?limit=1', '/api/notifications?limit=10'];
  const ownNote = randomUUID(), allowedNote = randomUUID(), blockedNote = randomUUID(), blockedCard = randomUUID();
  const nowIso = new Date().toISOString();
  const fingerprint = organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId });
  await f.restart(undefined, () => {
    f.executeFixtureSql(organizationSsoPolicySchema);
    for (const [target, floor] of [[allowed, authTime], [blocked, authTime + 1]]) {
      f.executeFixtureSql(`INSERT INTO organization_sso_policies
        (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
        VALUES (?, 1, ?, ?, ?, 120)`, target.organizationId, issuer, fingerprint, floor);
    }
    for (const [index, boardId] of archived.entries()) {
      f.executeFixtureSql('UPDATE board_archive_dates SET archived_at = ? WHERE board_id = ?', Date.parse(nowIso) - 1000 * (3 - index), boardId);
    }
    for (const [boardId, notice] of [[personalBoardId, ownNote], [allowed.boardId, allowedNote], [blocked.boardId, blockedNote]]) {
      const comment = randomUUID();
      f.executeFixtureSql('INSERT INTO comments (id, board_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)',
        comment, boardId, author.id, 'Commentaire de recette', nowIso);
      f.executeFixtureSql(`INSERT INTO notifications (id, recipient_id, board_id, comment_id, kind)
        VALUES (?, ?, ?, ?, 'mention')`, notice, owner.id, boardId, comment);
    }
    f.executeFixtureSql(`INSERT INTO card_assignment_notifications
      (id, comment_anchor, recipient_id, board_id, object_id, object_generation, board_revision, author_id, created_at)
      SELECT ?, 900, ?, board_id, id, created_revision, 1, ?, ? FROM board_objects WHERE board_id = ? AND id = ?`,
      blockedCard, owner.id, author.id, nowIso, blocked.boardId, card.id);
  }, true);

  for (const [cookie, expectedBoards, expectedOrganizations] of [
    [passwordCookie, [personalBoardId], []],
    [verifiedCookie, [personalBoardId, allowed.boardId], [allowed.organizationId]],
  ]) {
    const organizations = await call(cookie, '/api/organizations');
    assert.equal(organizations.status, 200);
    assert.deepEqual(organizations.data.organizations.map(organization => organization.id), expectedOrganizations);
    const boards = await call(cookie, '/api/boards');
    assert.equal(boards.status, 200);
    assert.deepEqual(boards.data.boards.map(board => board.id).sort(), expectedBoards.toSorted());
    const search = await call(cookie, '/api/search', 'POST', { query: 'quartz' });
    assert.equal(search.status, 200);
    assert.deepEqual(search.data.results.map(result => result.boardId).sort(), expectedBoards.toSorted(),
      'The 32 newer reserved matches must be removed before SQL LIMIT 30');
    assert.ok(search.data.results.every(result => !result.excerpt.includes('réservé')));
  }

  for (const [path, method, body] of [
    ['/api/organizations', 'GET'], ['/api/boards', 'GET'], ['/api/search', 'POST', { query: 'quartz' }],
  ]) {
    const denied = await f.call(path, { cookie: verifiedCookie, accountId: author.id, method, body });
    assertVerificationDenied(denied, 403, 'library_account_changed');
  }

  const archivePage = await call(verifiedCookie, '/api/boards/archived?limit=1');
  assert.equal(archivePage.status, 200);
  assert.deepEqual(archivePage.data.boards.map(board => board.id), [allowedArchive]);
  assert.ok(archivePage.data.nextCursor);
  const olderArchive = await call(verifiedCookie, `/api/boards/archived?limit=1&cursor=${archivePage.data.nextCursor}`);
  assert.deepEqual(olderArchive.data.boards.map(board => board.id), [personalArchive]);
  assert.equal(olderArchive.data.nextCursor, null);
  const ownArchive = await call(passwordCookie, '/api/boards/archived?limit=1');
  assert.deepEqual(ownArchive.data.boards.map(board => board.id), [personalArchive]);
  assert.equal(ownArchive.data.nextCursor, null);
  assertVerificationDenied(await call(verifiedCookie, `/api/boards/${blockedArchive}/restore`, 'POST', {}), 403, 'organization_sso_required');
  assertVerificationDenied(await call(verifiedCookie, `/api/boards/${blocked.boardId}/archive`, 'POST', {}), 403, 'organization_sso_required');
  assertVerificationDenied(await call(verifiedCookie, `/api/boards/${blocked.boardId}`, 'DELETE'), 403, 'organization_sso_required');

  const anonymousOrganizationPage = await call(passwordCookie, inbox[0]);
  assert.deepEqual(anonymousOrganizationPage.data.notifications.map(item => item.id), [ownNote]);
  assert.equal(anonymousOrganizationPage.data.nextCursor, null);
  assert.equal(anonymousOrganizationPage.data.unreadCount, 1);
  const page = await call(verifiedCookie, inbox[0]);
  assert.equal(page.status, 200);
  assert.deepEqual(page.data.notifications.map(item => item.id), [allowedNote]);
  assert.equal(page.data.nextCursor, allowedNote);
  assert.equal(page.data.unreadCount, 2);
  const next = await call(verifiedCookie, `${inbox[0]}&cursor=${page.data.nextCursor}`);
  assert.deepEqual(next.data.notifications.map(item => item.id), [ownNote]);
  assert.equal(next.data.nextCursor, null);
  assert.equal(next.data.unreadCount, 2);
  const filtered = await call(verifiedCookie, `${inbox[1]}&boardId=${blocked.boardId}&unread=1`);
  assert.deepEqual(filtered.data, { notifications: [], unreadCount: 2, nextCursor: null });

  for (const hidden of [blockedNote, blockedCard]) {
    assertVerificationDenied(await call(verifiedCookie, `${inbox[0]}&cursor=${hidden}`), 409, 'notification_cursor_changed');
    assertVerificationDenied(await call(verifiedCookie, `/api/notifications/${hidden}`, 'PATCH', { read: true }), 404, 'notification_not_found');
  }
  const marked = await call(verifiedCookie, `/api/notifications/${allowedNote}`, 'PATCH', { read: true });
  assert.equal(marked.status, 200);
  assert.equal(marked.data.unreadCount, 1);

  f.advance(1000);
  const renewed = await verify({ ...owner, cookie: verifiedCookie }, authTime + 1);
  const organizations = await call(renewed, '/api/organizations');
  assert.deepEqual(organizations.data.organizations.map(organization => organization.id).sort(), [allowed.organizationId, blocked.organizationId].sort());
  const retainedArchives = await call(renewed, '/api/boards/archived?limit=10');
  assert.deepEqual(retainedArchives.data.boards.map(board => board.id), [blockedArchive, allowedArchive, personalArchive]);
  const restored = await call(renewed, `/api/boards/${blockedArchive}/restore`, 'POST', {});
  assert.equal(restored.status, 200);
  assert.equal(restored.data.board.id, blockedArchive);
  assert.deepEqual((await call(renewed, '/api/boards/archived?limit=10')).data.boards.map(board => board.id), [allowedArchive, personalArchive]);
  const nowAllowed = await call(renewed, inbox[1]);
  assert.equal(nowAllowed.status, 200);
  assert.equal(nowAllowed.data.unreadCount, 3);
  assert.deepEqual(nowAllowed.data.notifications.filter(item => item.boardId === blocked.boardId)
    .map(item => [item.id, item.kind, item.read]), [[blockedCard, 'card-assignment', false], [blockedNote, 'mention', false]]);
});

test('SSO live lease fences upgrades, input, output and notification hints across boards', { timeout: 25_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.register('Clovis');
  const writer = await f.register('Abel');
  const ownerSubject = 'Policy-WebSocket-Owner';
  const writerSubject = 'Policy-WebSocket-Writer';
  await linkVerificationAccount(f, owner, ownerSubject);
  await linkVerificationAccount(f, writer, writerSubject);
  const writerAuthTime = Math.floor(f.now() / 1000);
  const ownerAuthTime = writerAuthTime - 10;

  async function verify(actor, subject, authTime) {
    const { callback, flow } = await stageVerification(f, actor, subject, { claims: { auth_time: authTime } });
    assert.equal(callback.location, verificationLanding);
    const response = await verificationPost(f, completeVerificationPath, actor, {
      cookie: verificationCookies(actor.cookie, flow),
    });
    assert.equal(response.status, 200);
    const cookie = appCookie(response.cookies);
    assert.ok(cookie);
    return { ...actor, cookie };
  }

  const [ownerVerified, writerVerified] = [
    await verify(owner, ownerSubject, ownerAuthTime),
    await verify(writer, writerSubject, writerAuthTime),
  ];
  const login = await f.callPost('/api/auth/login', { email: owner.email, password });
  assert.equal(login.status, 200);
  const passwordCookie = appCookie(login.cookies);
  const organization = await f.callPost('/api/organizations', { name: 'Atelier SSO de recette' }, ownerVerified.cookie);
  assert.equal(organization.status, 201);
  const organizationId = organization.data.organization.id;
  const orgPath = `/api/organizations/${organizationId}`;
  const space = await f.callPost(`${orgPath}/spaces`, { name: 'Groupe éditorial' }, ownerVerified.cookie);
  assert.equal(space.status, 201);
  const scoped = await f.callPost('/api/boards', { name: 'Tableau réservé', spaceId: space.data.space.id }, ownerVerified.cookie);
  const unscoped = await f.callPost('/api/boards', { name: 'Tableau personnel' }, ownerVerified.cookie);
  assert.equal(scoped.status, 201);
  assert.equal(unscoped.status, 201);
  const boardId = scoped.data.board.id;
  const personalId = unscoped.data.board.id;
  const boardApi = `/api/boards/${boardId}`;
  const orgInvite = await f.callPost(`${orgPath}/invites`, {}, ownerVerified.cookie);
  assert.equal(orgInvite.status, 201);
  assert.equal((await f.callPost('/api/organization-invites/redeem', { token: orgInvite.data.token }, writerVerified.cookie)).status, 200);
  const boardInvite = await f.callPost(`${boardApi}/invite`, { role: 'editor' }, ownerVerified.cookie);
  assert.equal(boardInvite.status, 201);
  assert.equal((await f.callPost('/api/invites/redeem', { token: boardInvite.data.token }, writerVerified.cookie)).status, 200);

  await f.restart(undefined, () => {
    f.executeFixtureSql(organizationSsoPolicySchema);
    f.executeFixtureSql(`INSERT INTO organization_sso_policies
      (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
      VALUES (?, 1, ?, ?, ?, 120)`, organizationId, issuer,
    organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }), ownerAuthTime);
  }, true);

  async function rejectSocket(id, cookie, accounts) {
    const socket = f.live(id, cookie, accounts);
    const status = await new Promise((resolve, reject) => {
      socket.once('open', () => reject(new Error('Unexpected WebSocket upgrade')));
      socket.once('error', reject);
      socket.once('unexpected-response', (_request, response) => {
        response.resume();
        resolve(response.statusCode);
      });
    });
    socket.terminate();
    return status;
  }
  assert.equal(await rejectSocket(boardId, passwordCookie, [owner.id]), 403);
  assert.equal(await rejectSocket(boardId, ownerVerified.cookie, [owner.id, owner.id]), 403);
  assert.equal(await rejectSocket(boardId, ownerVerified.cookie, []), 403);
  assert.equal(await rejectSocket(boardId, writerVerified.cookie, [owner.id]), 403);
  assert.equal(await rejectSocket(personalId, writerVerified.cookie, [writer.id]), 404);
  const unauthorized = await f.call(`${boardApi}?metadata=1`, { cookie: passwordCookie, accountId: owner.id });
  assertVerificationDenied(unauthorized, 403, 'organization_sso_required');

  async function open(actor, id) {
    const socket = f.live(id, actor.cookie, [actor.id]);
    const frames = [];
    const events = new EventEmitter();
    socket.on('message', bytes => {
      const frame = JSON.parse(bytes.toString());
      frames.push(frame);
      events.emit('frame', frame);
    });
    await once(socket, 'open', { signal: AbortSignal.timeout(4000) });
    async function find(predicate) {
      const signal = AbortSignal.timeout(4000);
      while (true) {
        const result = frames.find(predicate);
        if (result) return result;
        await once(events, 'frame', { signal });
      }
    }
    return { socket, frames, find, snapshot: await find(frame => frame.type === 'snapshot') };
  }

  async function barrier(peer) {
    const response = once(peer.socket, 'pong', { signal: AbortSignal.timeout(4000) });
    const marker = Buffer.from(randomUUID());
    peer.socket.ping(marker);
    assert.deepEqual((await response)[0], marker);
  }

  const inputProbe = await open(ownerVerified, boardId);
  const outputProbe = await open(ownerVerified, boardId);
  const coworker = await open(writerVerified, boardId);
  const personalTrusted = await open(ownerVerified, personalId);
  const personalPassword = await open({ ...owner, cookie: passwordCookie }, personalId);
  assert.equal(inputProbe.snapshot.board.id, boardId);
  assert.ok(inputProbe.snapshot.draftScope);
  assert.ok(!Object.hasOwn(inputProbe.snapshot, 'ssoLease'));
  assert.equal(inputProbe.snapshot.organizationProofRemainingMs, (ownerAuthTime + 120) * 1000 - f.now());
  assert.equal(coworker.snapshot.organizationProofRemainingMs, (writerAuthTime + 120) * 1000 - f.now());
  assert.ok(!Object.hasOwn(personalTrusted.snapshot, 'organizationProofRemainingMs'));
  assert.ok(!Object.hasOwn(personalPassword.snapshot, 'organizationProofRemainingMs'));
  // La lecture d’ouverture le dit aussi : la page protège ses textes avant la première réponse du direct.
  for (const query of ['', '?metadata=1&members=0']) {
    const read = async id => (await f.call(`/api/boards/${id}${query}`, { cookie: ownerVerified.cookie, accountId: owner.id })).data;
    assert.equal((await read(boardId)).organizationProofRemainingMs, (ownerAuthTime + 120) * 1000 - f.now());
    assert.ok(!Object.hasOwn(await read(personalId), 'organizationProofRemainingMs'));
  }

  async function mention(text) {
    const result = await f.callPost(`${boardApi}/comments`, { text, mentions: [owner.id] }, writerVerified.cookie);
    assert.equal(result.status, 201);
  }
  const hints = peer => peer.frames.filter(frame => frame.type === 'notifications-changed').length;
  await mention('Première indication de recette');
  await personalTrusted.find(frame => frame.type === 'notifications-changed');
  await barrier(personalPassword);
  assert.equal(hints(personalTrusted), 1);
  assert.equal(hints(personalPassword), 0);

  function create(peer) {
    const op = { id: randomUUID(), kind: 'create', object: {
      id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 180, h: 100, text: 'Témoin de clôture du bail',
    } };
    peer.socket.send(JSON.stringify({ type: 'op', op, draftScope: peer.snapshot.draftScope }));
    return op;
  }
  const inputClosed = once(inputProbe.socket, 'close', { signal: AbortSignal.timeout(4000) });
  const outputClosed = once(outputProbe.socket, 'close', { signal: AbortSignal.timeout(4000) });
  const outputStart = outputProbe.frames.length;
  f.advance((ownerAuthTime + 120) * 1000 - f.now());
  const rejected = create(inputProbe);
  const accepted = create(coworker);
  await coworker.find(frame => frame.op?.id === accepted.id || frame.operations?.some(entry => entry.op.id === accepted.id));
  for (const closure of [inputClosed, outputClosed]) {
    const [code, reason] = await closure;
    assert.equal(code, 1008);
    assert.equal(String(reason), 'Organization verification required');
  }
  assert.ok(!outputProbe.frames.slice(outputStart).some(frame => ['op', 'ops', 'ack'].includes(frame.type)));
  const scene = await f.call(boardApi, { cookie: writerVerified.cookie, accountId: writer.id });
  assert.equal(scene.status, 200);
  assert.equal(scene.data.revision, coworker.snapshot.revision + 1);
  assert.deepEqual(scene.data.objects.map(object => object.id), [accepted.object.id]);
  assert.ok(!scene.data.objects.some(object => object.id === rejected.object.id));
  assert.equal(await rejectSocket(boardId, ownerVerified.cookie, [owner.id]), 403);
  await mention('Seconde indication de recette');
  await Promise.all([barrier(personalTrusted), barrier(personalPassword)]);
  assert.equal(hints(personalTrusted), 1);
  assert.equal(hints(personalPassword), 0);
  assert.equal((await f.call('/api/auth/me', { cookie: ownerVerified.cookie })).data.user.id, owner.id);
});

test('SSO direct board access rechecks placement after asynchronous preparation and during staged publication', { timeout: 25_000 }, async t => {
  let paused;
  async function stopAt(phase, value, signal) {
    if (paused?.phase !== phase) return;
    const checkpoint = paused;
    paused = null;
    checkpoint.entered.resolve(value);
    let abort;
    try {
      const stopped = new Promise((_, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
      });
      await Promise.race([checkpoint.release.promise, stopped]);
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }
  function checkpoint(phase) {
    assert.equal(paused ?? null, null);
    const mark = { phase, entered: Promise.withResolvers(), release: Promise.withResolvers() };
    paused = mark;
    return mark;
  }
  const f = await fixture(t, mockProvider(), () => {
    const real = createBoardBatchImportExecutor();
    return {
      batchImportExecutor: {
        async prepare(bytes, options) {
          const plan = await real.prepare(bytes, options);
          await stopAt('prepared', plan.inputs.length, options.signal);
          return plan;
        },
        close: real.close,
      },
      batchImportStageOptions: {
        afterChunk({ boardId, written, total, signal }) {
          return stopAt('chunk', { boardId, written, total }, signal);
        },
      },
    };
  });
  let actor = await f.register('Marielle');
  const subject = 'Policy-Direct-Access';
  await linkVerificationAccount(f, actor, subject);

  async function renew() {
    const authTime = Math.floor(f.now() / 1000);
    const { callback, flow } = await stageVerification(f, actor, subject, { claims: { auth_time: authTime } });
    assert.equal(callback.location, verificationLanding);
    const response = await verificationPost(f, completeVerificationPath, actor, {
      cookie: verificationCookies(actor.cookie, flow),
    });
    assert.equal(response.status, 200);
    const cookie = appCookie(response.cookies);
    assert.ok(cookie);
    actor = { ...actor, cookie };
    return authTime;
  }
  let authTime = await renew();
  const login = await f.callPost('/api/auth/login', { email: actor.email, password });
  assert.equal(login.status, 200);
  const passwordCookie = appCookie(login.cookies);
  assert.ok(passwordCookie);

  function call(path, { cookie = actor.cookie, method = 'GET', body } = {}) {
    return f.call(path, { cookie, accountId: actor.id, method, body });
  }
  const created = await call('/api/organizations', { method: 'POST', body: { name: 'Organisation de travail' } });
  assert.equal(created.status, 201);
  const organizationId = created.data.organization.id;
  const space = await call(`/api/organizations/${organizationId}/spaces`, { method: 'POST', body: { name: 'Espace réservé' } });
  assert.equal(space.status, 201);
  const spaceId = space.data.space.id;
  const first = await call('/api/boards', { method: 'POST', body: { name: 'Tableau de recette', spaceId } });
  assert.equal(first.status, 201);
  const board = `/api/boards/${first.data.board.id}`;
  await f.restart(undefined, () => {
    f.executeFixtureSql(organizationSsoPolicySchema);
    f.executeFixtureSql(`INSERT INTO organization_sso_policies
      (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
      VALUES (?, 1, ?, ?, ?, 1)`, organizationId, issuer,
    organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }), authTime);
  }, true);

  function visibleState() {
    return f.readFixtureSql(`
      WITH scope(organization_id, user_id) AS (VALUES (?, ?))
      SELECT (SELECT count(*) FROM organization_boards p JOIN scope USING(organization_id)) AS boards,
        (SELECT count(*) FROM organization_audit a JOIN scope USING(organization_id)) AS audit,
        (SELECT count(*) FROM library_search_documents d JOIN organization_boards p USING (board_id) JOIN scope USING(organization_id)) AS indexed,
        (SELECT count(*) FROM board_batch_import_requests r JOIN scope USING(user_id)) AS receipts,
        (SELECT count(*) FROM board_batch_import_stages s JOIN scope USING(user_id)) AS reservations
    `, organizationId, actor.id);
  }
  const before = visibleState();
  const denied = { cookie: passwordCookie };
  assertVerificationDenied(await call(`${board}?metadata=1`, denied), 403, 'organization_sso_required');
  assertVerificationDenied(await call(`${board}?metadata=1&members=0`, denied), 403, 'organization_sso_required');
  assertVerificationDenied(await call(`${board}/native-archive`, denied), 403, 'organization_sso_required');
  assertVerificationDenied(await call(`${board}/preview`, denied), 403, 'organization_sso_required');
  assertVerificationDenied(await call(board, { ...denied, method: 'PATCH', body: { name: 'Tableau de recette' } }),
    403, 'organization_sso_required');
  assertVerificationDenied(await call('/api/boards', { ...denied, method: 'POST', body: { name: 'Création refusée', spaceId } }),
    403, 'organization_sso_required');
  assert.deepEqual(visibleState(), before);
  const personal = await call('/api/boards', { ...denied, method: 'POST', body: { name: 'Création personnelle' } });
  assert.equal(personal.status, 201);
  const patch = await call(board, { method: 'PATCH', body: { description: 'Signal de recette' } });
  assert.equal(patch.status, 200);
  assert.equal(patch.data.board.description, 'Signal de recette');
  const snapshot = await call(`${board}?metadata=1`);
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.data.board.description, 'Signal de recette');
  assert.equal(snapshot.data.revision, 0);
  const { members, ...metadata } = snapshot.data;
  assert.ok(members.length > 0);
  const opening = await call(`${board}?metadata=1&members=0`);
  assert.equal(opening.status, 200);
  assert.deepEqual(opening.data, metadata);
  assert.equal((await call(`${board}/native-archive`)).status, 200);
  // Les informations changées, puis le fichier téléchargé.
  assert.equal(visibleState().audit, before.audit + 2);

  const batch = (count, label) => ({
    spaceId, importId: randomUUID(), boards: [{
      name: label,
      objects: Array.from({ length: count }, (_, i) => ({
        id: randomUUID(), type: 'sticky', x: 0, y: i * 140, w: 190, h: 100, text: `${label} ${i + 1}`,
      })),
    }],
  });
  const submit = (body, cookie = actor.cookie) => call('/api/boards/import-batch', { cookie, method: 'POST', body });
  const waitFor = (mark, requested) => Promise.race([
    mark.entered.promise,
    requested.then(result => { throw new Error(`Import returned before fixture boundary (${result.status})`); }),
  ]);
  const expire = () => f.advance((authTime + 1) * 1000 - f.now());

  const simple = batch(1, 'Petit lot');
  const prepared = checkpoint('prepared');
  const uncommitted = submit(simple);
  assert.equal(await waitFor(prepared, uncommitted), 1);
  const afterPatch = visibleState();
  expire();
  prepared.release.resolve();
  assertVerificationDenied(await uncommitted, 403, 'organization_sso_required');
  assert.deepEqual(visibleState(), afterPatch);

  authTime = await renew();
  const complete = await submit(simple);
  assert.equal(complete.status, 201);
  assertVerificationDenied(await submit(simple, passwordCookie), 403, 'organization_sso_required');
  const different = { ...simple, boards: [{ ...simple.boards[0], name: 'Autre lot' }] };
  assertVerificationDenied(await submit(different, passwordCookie), 403, 'organization_sso_required');
  assertVerificationDenied(await submit(different), 409, 'board_import_request_changed');
  assert.deepEqual((await submit(simple)).data, complete.data);

  const larger = batch(257, 'Lot réservé');
  const chunk = checkpoint('chunk');
  const inProgress = submit(larger);
  const staged = await waitFor(chunk, inProgress);
  assert.ok(staged.written < staged.total && staged.written > 0);
  const hidden = visibleState();
  assert.equal(hidden.boards, afterPatch.boards + 1);
  assert.equal(hidden.receipts, afterPatch.receipts + 1);
  assert.equal(hidden.reservations, 1);
  assert.equal((await call(`/api/boards/${staged.boardId}`)).status, 404);
  expire();
  chunk.release.resolve();
  assertVerificationDenied(await inProgress, 403, 'organization_sso_required');
  assert.deepEqual(visibleState(), hidden);

  authTime = await renew();
  const recovered = await submit(larger);
  assert.equal(recovered.status, 201);
  assert.deepEqual(recovered.data.boards.map(item => item.id), [staged.boardId]);
  assert.deepEqual((await submit(larger)).data, recovered.data);
  const published = visibleState();
  assert.equal(published.boards, hidden.boards + 1);
  assert.equal(published.receipts, hidden.receipts + 1);
  assert.equal(published.audit, hidden.audit + 1);
  assert.equal(published.indexed, hidden.indexed + 258);
  assert.equal(published.reservations, 0);
});

test('SSO protects version history, Worker publication, cached replays and same-tenant copies', { timeout: 25_000 }, async t => {
  let delayed;
  const f = await fixture(t, mockProvider(), dbPath => {
    const real = createBoardVersionCaptureExecutor(dbPath);
    return {
      versionOptions: {
        captureExecutor: {
          ...real,
          async capture(boardId, anchor, options) {
            const result = await real.capture(boardId, anchor, options);
            if (delayed) {
              const hold = delayed;
              delayed = null;
              hold.entered.resolve({ revision: result.revision, count: result.objectCount });
              let onAbort;
              try {
                const cancelled = new Promise((_, reject) => {
                  onAbort = () => reject(options.signal.reason);
                  options.signal.addEventListener('abort', onAbort, { once: true });
                  if (options.signal.aborted) onAbort();
                });
                await Promise.race([hold.resume.promise, cancelled]);
              } finally {
                options.signal.removeEventListener('abort', onAbort);
              }
            }
            return result;
          },
        },
      },
    };
  });
  let actor = await f.register('Heloise');
  const subject = 'Policy-Version-Owner';
  await linkVerificationAccount(f, actor, subject);

  async function renew() {
    const authTime = Math.floor(f.now() / 1000);
    const { callback, flow } = await stageVerification(f, actor, subject, { claims: { auth_time: authTime } });
    assert.equal(callback.location, verificationLanding);
    const result = await verificationPost(f, completeVerificationPath, actor, { cookie: verificationCookies(actor.cookie, flow) });
    assert.equal(result.status, 200);
    const cookie = appCookie(result.cookies);
    assert.ok(cookie);
    actor = { ...actor, cookie };
    return authTime;
  }
  const authTime = await renew();
  const login = await f.callPost('/api/auth/login', { email: actor.email, password });
  const passwordCookie = appCookie(login.cookies);
  assert.equal(login.status, 200);
  assert.ok(passwordCookie);
  function call(path, method = 'GET', body, cookie = actor.cookie) {
    return f.call(path, { method, body, cookie, accountId: actor.id });
  }
  const root = await call('/api/organizations', 'POST', { name: 'Organisation des versions' });
  assert.equal(root.status, 201);
  const organizationId = root.data.organization.id;
  const spaces = `/api/organizations/${organizationId}/spaces`;
  const [from, to] = [
    await call(spaces, 'POST', { name: 'Espace source' }),
    await call(spaces, 'POST', { name: 'Espace cible' }),
  ];
  assert.equal(from.status, 201);
  assert.equal(to.status, 201);
  const created = await call('/api/boards', 'POST', { name: 'Tableau témoin', spaceId: from.data.space.id });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const board = `/api/boards/${boardId}`;
  await f.restart(undefined, () => {
    f.executeFixtureSql(organizationSsoPolicySchema);
    f.executeFixtureSql(`INSERT INTO organization_sso_policies
      (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
      VALUES (?, 1, ?, ?, ?, 1)`, organizationId, issuer,
    organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }), authTime);
  }, true);

  const socket = f.live(boardId, actor.cookie, [actor.id]);
  const inbox = new EventEmitter();
  const frames = [];
  socket.on('message', raw => {
    const item = JSON.parse(raw.toString());
    frames.push(item);
    inbox.emit('frame', item);
  });
  await once(socket, 'open', { signal: AbortSignal.timeout(4000) });
  async function waitForFrame(predicate) {
    const signal = AbortSignal.timeout(4000);
    while (true) {
      const found = frames.find(predicate);
      if (found) return found;
      await once(inbox, 'frame', { signal });
    }
  }
  const snapshot = await waitForFrame(frame => frame.type === 'snapshot');
  const { draftScope } = snapshot;
  assert.ok(draftScope);
  async function commit(fields) {
    const op = { id: randomUUID(), ...fields };
    socket.send(JSON.stringify({ type: 'op', draftScope, op }));
    const outcome = await waitForFrame(frame => frame.op?.id === op.id || frame.operations?.some(entry => entry.op.id === op.id));
    return outcome.op ? outcome : outcome.operations.find(entry => entry.op.id === op.id);
  }
  const frame = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 640, h: 400, text: 'Version de recette' };
  const note = { id: randomUUID(), type: 'sticky', x: 50, y: 60, w: 180, h: 120, text: 'Texte de la suppression' };
  await commit({ kind: 'create', object: frame });
  await commit({ kind: 'create', object: note });
  const deletion = await commit({ kind: 'delete', objectId: note.id });
  const sequence = await call(`${board}/presentation-sequence`);
  const arranged = await call(`${board}/presentation-sequence`, 'PATCH', {
    expectedVersion: sequence.data.sequence.version, draftScope, frames: [{ id: frame.id, omitted: false }],
  });
  assert.equal(arranged.status, 200);

  const history = await call(`${board}/history?kind=deleted`);
  assert.equal(history.status, 200);
  assert.ok(history.data.history.some(entry => entry.revision === deletion.revision && entry.restorable));
  const recoveryInput = { operationId: randomUUID(), draftScope };
  const recovery = `${board}/history/${deletion.revision}`;
  const named = await call(`${board}/versions`, 'POST', { name: 'État présenté' });
  assert.equal(named.status, 201);
  const versionId = named.data.version.id;
  const version = `${board}/versions/${versionId}`;
  const preview = await call(version);
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.data.objects.map(object => object.id), [frame.id]);
  const replay = await call(`${board}/replays`, 'POST', { versionId });
  assert.equal(replay.status, 201);
  const replayPath = `${board}/replays/${replay.data.replay.id}`;
  assert.equal((await call(replayPath)).status, 200);
  assert.equal((await call(`${replayPath}?metadata=1`)).status, 200);
  for (const path of [`${board}/history`, `${board}/versions`, version, `${board}/replays`, replayPath,
    `${replayPath}?metadata=1`, `${board}/space-move`]) {
    assertVerificationDenied(await call(path, 'GET', undefined, passwordCookie), 403, 'organization_sso_required');
  }
  for (const [path, method, body] of [
    [recovery, 'POST', recoveryInput], [version, 'POST', { name: 'Copie refusée' }],
    [`${board}/duplicate`, 'POST', {}], [`${board}/versions`, 'POST', { name: 'Version refusée' }],
    [`${board}/replays`, 'POST', { versionId }], [replayPath, 'DELETE'],
    [version, 'PATCH', { name: 'Renommage refusé', expectedName: 'État présenté' }], [version, 'DELETE'],
    [`${board}/presentation-outline/covers`, 'PATCH', { action: 'hide', objectId: frame.id, generation: 1, draftScope }],
    [`${board}/share`, 'PATCH', { userId: randomUUID(), role: 'viewer', expectedRole: 'editor' }],
    [`${board}/invite`, 'DELETE'], [`${board}/invite`, 'DELETE', { token: 'a'.repeat(64) }],
  ]) {
    assertVerificationDenied(await call(path, method, body, passwordCookie), 403, 'organization_sso_required');
  }

  function versionCount() {
    return f.readFixtureSql('SELECT count(*) AS total FROM board_versions WHERE board_id = ?', boardId).total;
  }
  assert.equal(versionCount(), 1);
  const held = { entered: Promise.withResolvers(), resume: Promise.withResolvers() };
  delayed = held;
  const capture = call(`${board}/versions`, 'POST', { name: 'Capture arrivée trop tard' });
  assert.deepEqual(await Promise.race([
    held.entered.promise, capture.then(response => { throw new Error(`Worker boundary not reached (${response.status})`); }),
  ]), { revision: deletion.revision, count: 1 });
  f.advance((authTime + 1) * 1000 - f.now());
  held.resume.resolve();
  assertVerificationDenied(await capture, 403, 'organization_sso_required');
  assert.equal(versionCount(), 1);
  assertVerificationDenied(await call(version), 403, 'organization_sso_required');

  await renew();
  const recovered = await call(recovery, 'POST', recoveryInput);
  assert.equal(recovered.status, 200);
  assert.equal(recovered.data.op.object.id, note.id);
  assertVerificationDenied(await call(recovery, 'POST', recoveryInput, passwordCookie), 403, 'organization_sso_required');
  assert.deepEqual((await call(recovery, 'POST', recoveryInput)).data, recovered.data);
  const restored = await call(version, 'POST', { name: 'Copie historique autorisée' });
  const duplicated = await call(`${board}/duplicate`, 'POST', {});
  assert.equal(restored.status, 201);
  assert.equal(duplicated.status, 201);
  for (const [copy, ids] of [[restored.data.board, [frame.id]], [duplicated.data.board, [frame.id, note.id]]]) {
    assert.equal(copy.organizationId, organizationId);
    assert.ok(!copy.spaceId);
    const path = `/api/boards/${copy.id}`;
    const result = await call(path);
    assert.equal(result.status, 200);
    assert.deepEqual(result.data.objects.map(object => object.id).sort(), ids.toSorted());
    assertVerificationDenied(await call(path, 'GET', undefined, passwordCookie), 403, 'organization_sso_required');
  }

  const move = `${board}/space-move`;
  const destinations = await call(move);
  assert.equal(destinations.status, 200);
  const destinationSpaceId = to.data.space.id;
  assert.ok(destinations.data.destinations.some(item => item.id === destinationSpaceId));
  const confirm = await call(`${move}/preview`, 'POST', { destinationSpaceId, draftScope });
  assert.equal(confirm.status, 200);
  const input = { destinationSpaceId, draftScope, previewToken: confirm.data.preview.token };
  assertVerificationDenied(await call(move, 'POST', input, passwordCookie), 403, 'organization_sso_required');
  const moved = await call(move, 'POST', input);
  assert.equal(moved.status, 200);
  assert.equal(moved.data.board.spaceId, destinationSpaceId);
  assert.equal(moved.data.board.id, boardId);
  assert.equal((await call(move, 'POST', input)).data.changed, false);
  assert.equal(versionCount(), 1);
  assert.equal((await call(replayPath)).status, 200);
});

const ssoVideoFixture = Buffer.from('1a45dfa39f4286810142f7810142f2810442f381084282847765626d42878104428581021853806701ffffffffffffff1549a96680', 'hex');
const ssoCueFixture = { language: 'fr', cues: [{ startMs: 0, endMs: 950, text: 'Transcription de recette.' }] };

async function protectedAttachmentFixture(t, transcriptionTest) {
  const f = await fixture(t, mockProvider(), () => ({ transcriptionTest }));
  const [owner, editor, outsider] = await Promise.all(['ProprietaireFichiers', 'EditeurFichiers', 'ExterieurFichiers'].map(f.register));
  const subjects = new Map([[owner.id, 'Protected-Files-Owner'], [editor.id, 'Protected-Files-Editor']]);
  for (const actor of [owner, editor]) await linkVerificationAccount(f, actor, subjects.get(actor.id));
  async function verify(actor) {
    const authTime = Math.floor(f.now() / 1000);
    const { callback, flow } = await stageVerification(f, actor, subjects.get(actor.id), { claims: { auth_time: authTime } });
    assert.equal(callback.location, verificationLanding);
    const result = await verificationPost(f, completeVerificationPath, actor, { cookie: verificationCookies(actor.cookie, flow) });
    assert.equal(result.status, 200);
    const cookie = appCookie(result.cookies);
    assert.ok(cookie);
    return { ...actor, cookie, authTime };
  }
  const verifiedOwner = await verify(owner);
  const verifiedEditor = await verify(editor);
  const login = await f.callPost('/api/auth/login', { email: editor.email, password });
  assert.equal(login.status, 200);
  const passwordEditor = { ...editor, cookie: appCookie(login.cookies) };
  assert.ok(passwordEditor.cookie);
  function call(actor, path, options = {}) {
    return f.call(path, { cookie: actor.cookie, accountId: actor.id, ...options });
  }
  async function post(actor, path, body, status = 201) {
    const response = await call(actor, path, { method: 'POST', body });
    assert.equal(response.status, status, response.data?.code);
    return response.data;
  }
  const { organization } = await post(verifiedOwner, '/api/organizations', { name: 'Fichiers de recette' });
  const organizationPath = `/api/organizations/${organization.id}`;
  const { space } = await post(verifiedOwner, `${organizationPath}/spaces`, { name: 'Espace réservé' });
  const { board } = await post(verifiedOwner, '/api/boards', { name: 'Vidéos et PDF', spaceId: space.id });
  const boardPath = `/api/boards/${board.id}`;
  const invitation = await post(verifiedOwner, `${organizationPath}/invites`, {});
  await post(verifiedEditor, '/api/organization-invites/redeem', { token: invitation.token }, 200);
  const editInvite = await post(verifiedOwner, `${boardPath}/invite`, { role: 'editor' });
  await post(verifiedEditor, '/api/invites/redeem', { token: editInvite.token }, 200);
  const maxAge = 120;
  await f.restart(undefined, () => {
    f.executeFixtureSql(organizationSsoPolicySchema);
    f.executeFixtureSql(`INSERT INTO organization_sso_policies
      (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
      VALUES (?, 1, ?, ?, ?, ?)`, organization.id, issuer,
    organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }), verifiedOwner.authTime, maxAge);
  }, true);
  async function scope(actor) {
    const response = await call(actor, boardPath);
    assert.equal(response.status, 200);
    assert.ok(response.data.draftScope);
    return response.data.draftScope;
  }
  const ownerScope = await scope(verifiedOwner);
  const editorScope = await scope(verifiedEditor);
  const listPath = `${boardPath}/attachments`;
  const filePath = id => `${listPath}/${id}`;
  const transcriptPath = id => `${boardPath}/attachment-transcripts/${id}`;
  const pagePath = id => `${boardPath}/attachment-pages/${id}`;
  const writeHeaders = (draftScope, version) => ({ 'X-Canevif-Draft-Scope': draftScope, ...(version && { 'If-Match': `"${version}"` }) });
  const uploadOptions = (draftScope, name, bytes) => ({ method: 'PUT', bytes, extraHeaders: { ...writeHeaders(draftScope),
    'Content-Type': 'application/octet-stream', 'X-Canevif-File-Name': encodeURIComponent(name) } });
  async function upload(name, bytes) {
    const response = await call(verifiedOwner, filePath(randomUUID()), uploadOptions(ownerScope, name, bytes));
    assert.equal(response.status, 201, response.data?.code);
    return response.data.file;
  }
  const video = await upload('Vidéo synthétique.webm', ssoVideoFixture);
  function transcribe(actor, signal) {
    return call(actor, filePath(video.id), { method: 'POST', body: {}, signal, extraHeaders: writeHeaders(editorScope, video.version) });
  }
  return { f, verify, call, scope, owner: verifiedOwner, editor: verifiedEditor, passwordEditor, outsider,
    boardPath, listPath, filePath, transcriptPath, pagePath, video, upload, uploadOptions, writeHeaders, transcribe, ownerScope, editorScope, maxAge };
}

function samplePage() {
  const section = (marker, data) => Buffer.from([255, marker, (data.length + 2) >> 8, (data.length + 2) & 255, ...data]);
  const codes = [1, ...Array(15).fill(0), 0];
  const jpeg = Buffer.concat([Buffer.from([255, 216]),
    section(0xdb, [0, ...Array(64).fill(1)]), section(0xc0, [8, 0, 1, 0, 1, 1, 1, 17, 0]),
    section(0xc4, [0, ...codes, 16, ...codes]), section(0xda, [1, 1, 0, 0, 63, 0]), Buffer.from([63, 255, 217])]);
  return { requestId: randomUUID(), x: 0, y: 0, pages: [{ number: 1, w: 100, h: 100, url: `data:image/jpeg;base64,${jpeg.toString('base64')}` }] };
}

test('organization SSO controls attachment metadata, range requests, captions and PDF publication', { timeout: 20_000 }, async t => {
  let jobs = 0;
  const worker = { enabled: true, stop() {}, transcribe() { jobs++; return ssoCueFixture; } };
  const h = await protectedAttachmentFixture(t, worker);
  const { owner, editor, passwordEditor, outsider, video } = h;
  const pdf = await h.upload('Page de recette.pdf', Buffer.from('%PDF-1.4\n%%EOF\n'));
  const source = h.filePath(video.id);
  const caption = h.transcriptPath(video.id);
  const pages = h.pagePath(pdf.id);
  const placement = samplePage();
  const toWrite = h.writeHeaders(h.editorScope, video.version);
  const toPlace = h.writeHeaders(h.editorScope, pdf.version);
  const saved = await h.call(editor, caption, { method: 'PUT', body: { expectedVersion: null, cues: ssoCueFixture.cues }, extraHeaders: toWrite });
  assert.equal(saved.status, 200, saved.data?.code);
  const published = await h.call(editor, pages, { method: 'POST', body: placement, extraHeaders: toPlace });
  assert.equal(published.status, 201, published.data?.code);
  const draft = await h.call(editor, h.boardPath);
  const active = await h.call(editor, h.listPath);
  assert.equal(active.status, 200);
  assert.equal(active.data.files.length, 2);
  assert.equal(active.data.transcriptionAvailable, true);
  assert.deepEqual((await h.call(owner, caption)).data, { transcript: saved.data.transcript });
  const range = { Range: 'bytes=0-7' };
  const entitled = await h.call(editor, source, { binary: true, extraHeaders: range });
  assert.equal(entitled.status, 200);
  assert.equal(entitled.cache, 'no-store');
  assert.deepEqual(entitled.bytes, ssoVideoFixture);
  const admittedHead = await h.call(editor, source, { method: 'HEAD', binary: true });
  assert.equal(admittedHead.status, 200);
  assert.equal(admittedHead.headers['content-length'], String(ssoVideoFixture.byteLength));
  assert.equal(admittedHead.bytes.length, 0);

  for (const [path, options] of [[h.listPath, {}], [source, { extraHeaders: range }], [caption, {}],
    [source, { method: 'DELETE', extraHeaders: toWrite }],
    [source, { method: 'PATCH', extraHeaders: toWrite, body: { action: 'restore' } }],
    [h.filePath(randomUUID()), h.uploadOptions(h.editorScope, 'refuse.txt', Buffer.from('Texte refusé'))],
    [caption, { method: 'PUT', extraHeaders: toWrite, body: { expectedVersion: saved.data.transcript.version, cues: [{
      startMs: 0, endMs: 100, text: 'Modification refusée',
    }] } }],
    [caption, { method: 'DELETE', extraHeaders: toWrite, body: { expectedVersion: saved.data.transcript.version } }],
    [pages, { method: 'POST', extraHeaders: toPlace, body: placement }],
    [pages, { method: 'POST', extraHeaders: toPlace, body: { ...placement, requestId: randomUUID() } }],
  ]) {
    const denied = await h.call(passwordEditor, path, options);
    assertVerificationDenied(denied, 403, 'organization_sso_required');
    assert.deepEqual(Object.keys(denied.data).sort(), ['code', 'message']);
    assert.equal(denied.cache, 'no-store');
  }
  const deniedHead = await h.call(passwordEditor, source, { method: 'HEAD', binary: true, extraHeaders: range });
  assert.equal(deniedHead.status, 403);
  assert.equal(deniedHead.cache, 'no-store');
  assert.equal(deniedHead.bytes.length, 0);
  for (const name of ['content-length', 'content-disposition', 'content-range', 'etag']) assert.equal(deniedHead.headers[name], undefined);
  assertVerificationDenied(await h.call(editor, source, { accountId: owner.id }), 403, 'attachment_account_changed');
  assertVerificationDenied(await h.call(outsider, source), 404, 'board_not_found');
  assertVerificationDenied(await h.transcribe(passwordEditor), 403, 'organization_sso_required');
  assert.equal(jobs, 0);
  assert.deepEqual((await h.call(editor, h.listPath)).data, active.data);
  assert.deepEqual((await h.call(editor, caption)).data, { transcript: saved.data.transcript });
  const current = await h.call(editor, h.boardPath);
  assert.equal(current.data.revision, draft.data.revision);
  assert.deepEqual(current.data.objects, draft.data.objects);
  assert.deepEqual((await h.call(editor, pages, { method: 'POST', body: placement, extraHeaders: toPlace })).data, published.data);
});

test('organization SSO rechecks protected transcription after extraction, job completion and interruption', { timeout: 20_000 }, async t => {
  const events = new EventEmitter();
  const pending = new Set();
  function start() { return once(events, 'job', { signal: AbortSignal.timeout(4_000) }).then(([job]) => job); }
  const worker = {
    enabled: true, stop() { for (const complete of pending) complete(); },
    transcribe(loadBytes, mediaType, signal, checkAccess) {
      const result = Promise.withResolvers();
      const complete = () => result.resolve(ssoCueFixture);
      pending.add(complete);
      signal.addEventListener('abort', complete, { once: true });
      events.emit('job', { loadBytes, mediaType, signal, checkAccess, complete });
      return result.promise.finally(() => { pending.delete(complete); signal.removeEventListener('abort', complete); });
    },
  };
  const h = await protectedAttachmentFixture(t, worker);
  const { f, video } = h;
  const originalScope = await h.scope(h.editor);

  const extraction = start();
  const firstResponse = h.transcribe(h.editor);
  const extracting = await extraction;
  assert.equal(extracting.mediaType, 'video/webm');
  assert.deepEqual(Buffer.from(extracting.loadBytes()), ssoVideoFixture);
  f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(h.editor.cookie));
  assert.throws(extracting.checkAccess, { code: 'organization_sso_required' });
  assert.throws(extracting.loadBytes, { code: 'organization_sso_required' });
  assertVerificationDenied(await firstResponse, 403, 'organization_sso_required');
  assert.equal(extracting.signal.reason.code, 'organization_sso_required');
  assert.equal((await h.call(h.editor, '/api/auth/me')).status, 200);

  let editor = await h.verify(h.editor);
  assert.equal(await h.scope(editor), originalScope);
  const completion = start();
  const laterResponse = h.transcribe(editor);
  const finishing = await completion;
  assert.deepEqual(Buffer.from(finishing.loadBytes()), ssoVideoFixture);
  finishing.checkAccess();
  f.advance((editor.authTime + h.maxAge) * 1000 - f.now());
  finishing.complete();
  const denied = await laterResponse;
  assertVerificationDenied(denied, 403, 'organization_sso_required');
  assert.deepEqual(Object.keys(denied.data).sort(), ['code', 'message']);
  assert.equal(finishing.signal.aborted, false, 'The HTTP result must be checked before the periodic guard runs');

  editor = await h.verify(editor);
  const controller = new AbortController();
  const admitted = start();
  const disconnected = assert.rejects(h.transcribe(editor, controller.signal), { name: 'AbortError' });
  const disconnectedJob = await admitted;
  const aborted = once(disconnectedJob.signal, 'abort', { signal: AbortSignal.timeout(4_000) });
  controller.abort();
  await Promise.all([disconnected, aborted]);
  assert.equal(disconnectedJob.signal.reason.name, 'AbortError');

  const lastJob = start();
  const successful = h.transcribe(editor);
  const verified = await lastJob;
  verified.checkAccess();
  verified.complete();
  const result = await successful;
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, ssoCueFixture);
  assert.deepEqual((await h.call(editor, h.transcriptPath(video.id))).data, { transcript: null });
});

async function protectedSharingFixture(t, { extras, beforeEnforcement } = {}) {
  const f = await fixture(t, undefined, extras);
  const [unverifiedOwner, invited, outsider] = await Promise.all(['ProprietairePartage', 'InvitePartage', 'ExterieurPartage'].map(f.register));
  const subjects = new Map([[unverifiedOwner.id, 'Protected-Sharing-Owner'], [invited.id, 'Protected-Sharing-Invitee']]);
  async function verify(actor) {
    const authTime = Math.floor(f.now() / 1000);
    const { callback, flow } = await stageVerification(f, actor, subjects.get(actor.id), { claims: { auth_time: authTime } });
    assert.equal(callback.location, verificationLanding);
    const result = await verificationPost(f, completeVerificationPath, actor, { cookie: verificationCookies(actor.cookie, flow) });
    assert.equal(result.status, 200);
    const cookie = appCookie(result.cookies);
    assert.ok(cookie);
    return { ...actor, cookie, authTime };
  }
  async function passwordSession(actor) {
    const opened = await f.callPost('/api/auth/login', { email: actor.email, password });
    assert.equal(opened.status, 200);
    const cookie = appCookie(opened.cookies);
    assert.ok(cookie);
    return { ...actor, cookie };
  }
  await linkVerificationAccount(f, unverifiedOwner, subjects.get(unverifiedOwner.id));
  const owner = await verify(unverifiedOwner);
  const passwordOwner = await passwordSession(owner);
  const call = (actor, path, options = {}) => f.call(path, { cookie: actor.cookie, accountId: actor.id, ...options });
  async function post(actor, path, body, status = 201) {
    const result = await call(actor, path, { method: 'POST', body });
    assert.equal(result.status, status, result.data?.code);
    return result.data;
  }
  const { organization } = await post(owner, '/api/organizations', { name: 'Organisation privée de recette' });
  const organizationPath = `/api/organizations/${organization.id}`;
  const { space } = await post(owner, `${organizationPath}/spaces`, { name: 'Espace réservé' });
  const { board } = await post(owner, '/api/boards', { name: 'Tableau privé de recette', spaceId: space.id });
  const boardPath = `/api/boards/${board.id}`;
  await beforeEnforcement?.({ f, call, post, owner, boardPath, board });
  const maxAge = 120;
  await f.restart(undefined, () => {
    f.executeFixtureSql(organizationSsoPolicySchema);
    f.executeFixtureSql(`INSERT INTO organization_sso_policies
      (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
      VALUES (?, 1, ?, ?, ?, ?)`, organization.id, issuer,
    organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }), owner.authTime, maxAge);
  }, true);
  const organizationInvite = async () => (await post(owner, `${organizationPath}/invites`, {})).token;
  const boardInvite = async (role = 'editor') => (await post(owner, `${boardPath}/invite`, { role })).token;
  async function verifyInvitee() {
    await linkVerificationAccount(f, invited, subjects.get(invited.id));
    return verify(invited);
  }
  return { f, call, post, verify, verifyInvitee, passwordSession, owner, passwordOwner, invited, outsider,
    organization, organizationPath, organizationInvite, board, boardPath, boardInvite, maxAge };
}

function expectPrivateDenial(response, status, code) {
  assertVerificationDenied(response, status, code);
  assert.equal(response.cache, 'no-store');
  assert.deepEqual(Object.keys(response.data).sort(), ['code', 'message']);
}

test('explicit organization SSO runtime restarts without a test bypass and requires the owner to refresh expired proof', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner, passwordOwner, boardPath } = h;
  await f.restart({ CANEVIF_ORGANIZATION_SSO_RUNTIME: '1' });
  assert.equal((await h.call(owner, boardPath)).status, 200);
  expectPrivateDenial(await h.call(passwordOwner, boardPath), 403, 'organization_sso_required');
  const personal = await h.post(passwordOwner, '/api/boards', { name: 'Tableau personnel de recette' });
  const unverified = await h.call(passwordOwner, '/api/boards');
  assert.equal(unverified.status, 200);
  assert.deepEqual(unverified.data.boards.map(board => board.id), [personal.board.id]);

  f.advance((h.maxAge + 1) * 1000);
  await f.restart();
  expectPrivateDenial(await h.call(owner, boardPath), 403, 'organization_sso_required');
  const renewed = await h.verify(passwordOwner);
  assert.equal((await h.call(renewed, boardPath)).status, 200);
  expectPrivateDenial(await h.call(renewed, boardPath, { accountId: h.outsider.id }), 403, 'board_account_changed');
});

test('a pinned audit window rechecks fresh organization proof before resolving either checkpoint', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner, passwordOwner, organizationPath, outsider } = h;
  await f.restart({ CANEVIF_ORGANIZATION_SSO_RUNTIME: '1' });
  const path = organizationPath + '/audit/changes';
  const opening = await h.call(owner, path);
  assert.equal(opening.status, 200);
  assert.equal(opening.cache, 'no-store');
  const { start, through } = opening.data;
  assert.ok(start && through && start !== through);
  const page = path + '?' + new URLSearchParams({ start, through, limit: 1 });
  const invalid = path + '?' + new URLSearchParams({ start: randomUUID(), through });
  const first = await h.call(owner, page, { binary: true });
  assert.equal(first.status, 200);
  const nextAfter = JSON.parse(first.bytes).nextAfter;
  assert.equal(nextAfter, start);
  const next = path + '?' + new URLSearchParams({ after: nextAfter, through });
  expectPrivateDenial(await h.call(passwordOwner, page), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(passwordOwner, invalid), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(owner, invalid, { accountId: outsider.id }), 403, 'audit_account_changed');
  expectPrivateDenial(await h.call(owner, invalid, { accountId: [owner.id, owner.id] }), 403, 'audit_account_changed');
  expectPrivateDenial(await h.call(owner, invalid, { accountId: undefined }), 403, 'audit_account_changed');

  f.advance((h.maxAge + 1) * 1000);
  expectPrivateDenial(await h.call(owner, next), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(owner, invalid), 403, 'organization_sso_required');
  const renewed = await h.verify(passwordOwner);
  const replay = await h.call(renewed, page, { binary: true });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.bytes, first.bytes);
  const remainder = await h.call(renewed, next);
  assert.equal(remainder.status, 200);
  assert.equal(remainder.data.through, through);
  assert.equal(remainder.data.nextAfter, null);
  expectPrivateDenial(await h.call(renewed, invalid), 409, 'audit_checkpoint_changed');
});

test('organization retention rechecks current SSO before changing an archive hold', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t, {
    beforeEnforcement: async ({ call, owner, boardPath }) => {
      assert.equal((await call(owner, boardPath, { method: 'DELETE' })).status, 200);
    },
  });
  const { f, board, owner, passwordOwner, organizationPath, outsider } = h;
  await f.restart({ CANEVIF_ORGANIZATION_SSO_RUNTIME: '1' });
  const retention = organizationPath + '/retention';
  const hold = retention + '/' + board.id;
  expectPrivateDenial(await h.call(passwordOwner, retention), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(outsider, retention), 404, 'organization_not_found');
  const list = await h.call(owner, retention);
  assert.equal(list.status, 200);
  assert.equal(list.data.boards[0].id, board.id);
  assert.equal(list.data.boards[0].heldAt, null);
  const input = { held: true, expectedVersion: list.data.boards[0].version };

  const rejected = await h.call(owner, hold, { method: 'PUT', body: input, beforeBody: () => {
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  } });
  expectPrivateDenial(rejected, 403, 'organization_sso_required');
  const renewed = await h.verify(owner);
  assert.deepEqual((await h.call(renewed, retention)).data, list.data);
  const placed = await h.call(renewed, hold, { method: 'PUT', body: input });
  assert.equal(placed.status, 200);
  assert.equal(placed.data.board.state, 'held');
  const audit = await h.call(renewed, organizationPath + '/audit?type=board.retention_hold.placed');
  assert.equal(audit.status, 200);
  assert.equal(audit.data.events.length, 1);
  assert.equal(audit.data.events[0].boardId, board.id);
});

test('active SSO protects detailed preflight and keeps account notifications on personal boards', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const preflightPath = h.organizationPath + '/sso/preflight';
  expectPrivateDenial(await h.call(h.passwordOwner, preflightPath), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(h.outsider, preflightPath), 404, 'organization_not_found');
  const result = await h.call(h.owner, preflightPath);
  assert.equal(result.status, 200);
  assert.equal(result.data.preflight.owner.status, 'fresh');
  assert.equal(result.data.preflight.scope.activeMembers, 1);

  const member = await h.verifyInvitee();
  const { board: personal } = await h.post(member, '/api/boards', { name: 'Tableau personnel de recette' });
  const { board: sibling } = await h.post(h.outsider, '/api/boards', { name: 'Tableau indépendant' });
  const ownSession = await contributionSocket({ ...h, board: personal }, member);
  const otherSession = await contributionSocket({ ...h, board: sibling }, h.outsider);
  const token = await h.organizationInvite();
  const joined = await h.post(member, '/api/organization-invites/redeem', { token }, 200);
  assert.equal(joined.organization.id, h.organization.id);
  const hint = await ownSession.waitForFrame(frame => frame.type === 'organizations-changed');
  assert.deepEqual(hint, { type: 'organizations-changed' });
  assert.ok(!otherSession.frames.some(frame => frame.type === 'organizations-changed'));
});

test('protected member invitations stay private and redeem once after an invited account verifies', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, invited, outsider } = h;
  const orgToken = await h.organizationInvite();
  const boardToken = await h.boardInvite();
  const redeemOrganization = (actor, token, options = {}) => h.call(actor, '/api/organization-invites/redeem', {
    method: 'POST', body: { token }, ...options,
  });
  const redeemBoard = (actor, token, options = {}) => h.call(actor, '/api/invites/redeem', {
    method: 'POST', body: { token }, ...options,
  });

  expectPrivateDenial(await redeemOrganization(outsider, randomBytes(32).toString('hex')), 404, 'organization_invite_unavailable');
  const ineligible = await redeemBoard(invited, boardToken);
  expectPrivateDenial(ineligible, 404, 'invite_unavailable');
  assert.deepEqual((await redeemBoard(outsider, randomBytes(32).toString('hex'))).data, ineligible.data);
  expectPrivateDenial(await redeemOrganization(invited, orgToken), 403, 'organization_sso_required');
  const preview = (actor, kind, token) => h.call(actor, `/api/${kind}/preview`, { method: 'POST', body: { token } });
  // Sans preuve d’identité, le nom reste caché : la réponse n’a que son code et son message.
  const hidden = async (actor, kind, token) => {
    const answer = await preview(actor, kind, token);
    expectPrivateDenial(answer, 403, 'organization_sso_required');
    for (const name of [h.organization.name, h.board.name]) assert.ok(!JSON.stringify(answer.data).includes(name));
  };
  await hidden(invited, 'organization-invites', orgToken);
  expectPrivateDenial(await h.call(invited, `${h.organizationPath}/members`), 404, 'organization_not_found');
  assert.deepEqual((await h.call(invited, configPath)).data, { enabled: true, linked: false });
  let member = await h.verifyInvitee();
  assert.deepEqual((await h.call(member, configPath)).data, { enabled: true, linked: true });
  const joined = await redeemOrganization(member, orgToken);
  assert.equal(joined.status, 200);
  assert.equal(joined.data.organization.id, h.organization.id);
  expectPrivateDenial(await redeemOrganization(member, orgToken), 404, 'organization_invite_unavailable');
  const passwordMember = await h.passwordSession(member);
  expectPrivateDenial(await redeemBoard(passwordMember, boardToken), 403, 'organization_sso_required');
  await hidden(passwordMember, 'invites', boardToken);
  assert.deepEqual((await preview(member, 'invites', boardToken)).data, { invitation: { name: h.board.name, role: 'editor', member: false } });
  expectPrivateDenial(await redeemBoard(member, boardToken, { accountId: h.owner.id }), 403, 'invitation_account_changed');
  expectPrivateDenial(await h.call(member, h.boardPath), 404, 'board_not_found');

  let beforeBody = false;
  const expired = await redeemBoard(member, boardToken, { beforeBody() {
    beforeBody = true;
    f.advance((member.authTime + h.maxAge) * 1000 - f.now());
  } });
  assert.equal(beforeBody, true);
  expectPrivateDenial(expired, 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(member, h.boardPath), 404, 'board_not_found');
  member = await h.verify(member);
  const admitted = await redeemBoard(member, boardToken);
  assert.equal(admitted.status, 200);
  assert.equal(admitted.data.board.id, h.board.id);
  assert.equal(admitted.data.board.role, 'editor');
  const snapshot = await h.call(member, h.boardPath);
  assert.equal(snapshot.status, 200);
  assert.ok(snapshot.data.draftScope);
  expectPrivateDenial(await redeemBoard(member, boardToken), 404, 'invite_unavailable');
  expectPrivateDenial(await h.call(passwordMember, h.boardPath), 403, 'organization_sso_required');
});

test('protected sharing gates direct rights, group grants and approval without exposing access requests', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { owner, passwordOwner, outsider, boardPath, organizationPath } = h;
  const member = await h.verifyInvitee();
  const organizationToken = await h.organizationInvite();
  await h.post(member, '/api/organization-invites/redeem', { token: organizationToken }, 200);
  const unverifiedMember = await h.passwordSession(member);
  const sharing = `${boardPath}/share?email=${encodeURIComponent(member.email)}`;
  const access = `${boardPath}/access-requests`;
  const groups = `${boardPath}/group-grants`;
  const ownership = `${boardPath}/ownership`;

  const blindSubmission = actor => h.call(actor, access, { method: 'POST', body: { role: 'editor' } });
  async function expectBlind(pending) {
    const outcome = await pending;
    assert.equal(outcome.status, 202);
    assert.deepEqual(outcome.data, { ok: true });
    assert.equal(outcome.cache, 'no-store');
  }
  for (const actor of [unverifiedMember, outsider]) {
    await expectBlind(blindSubmission(actor));
    await expectBlind(h.call(actor, `/api/boards/${randomUUID()}/access-requests`, { method: 'POST', body: { role: 'editor' } }));
  }
  assert.deepEqual((await h.call(owner, access)).data, { requests: [] });
  await expectBlind(blindSubmission(member));
  const listed = await h.call(owner, access);
  assert.equal(listed.status, 200);
  assert.equal(listed.data.requests.length, 1);
  const [request] = listed.data.requests;
  assert.equal(request.requester.userId, member.id);
  const approve = actor => h.call(actor, `${access}/${request.id}`, { method: 'PATCH', body: { action: 'approve', role: 'editor' } });
  for (const [path, options] of [
    [access, {}], [groups, {}],
    [`${groups}/${randomUUID()}`, { method: 'PUT', body: { role: 'viewer', expectedRole: null } }],
    [`${boardPath}/invite`, { method: 'POST', body: { role: 'viewer' } }],
    [`${organizationPath}/invites`, { method: 'POST', body: {} }],
    [sharing, { method: 'DELETE' }],
    [ownership, { method: 'POST', body: { userId: owner.id } }],
  ]) expectPrivateDenial(await h.call(passwordOwner, path, options), 403, 'organization_sso_required');
  expectPrivateDenial(await approve(passwordOwner), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(outsider, groups), 404, 'board_not_found');
  expectPrivateDenial(await h.call(outsider, access), 404, 'board_not_found');
  assert.equal((await h.call(owner, groups)).status, 200);
  assert.deepEqual((await h.call(owner, access)).data, listed.data);
  expectPrivateDenial(await h.call(member, boardPath), 404, 'board_not_found');

  assert.equal((await approve(owner)).status, 200);
  assert.equal((await h.call(member, boardPath)).data.board.role, 'editor');
  expectPrivateDenial(await h.call(passwordOwner, sharing, { method: 'DELETE' }), 403, 'organization_sso_required');
  assert.equal((await h.call(member, boardPath)).data.board.role, 'editor');
  assert.equal((await h.call(owner, sharing, { method: 'DELETE' })).status, 200);
  expectPrivateDenial(await h.call(member, boardPath), 404, 'board_not_found');
  const newToken = await h.boardInvite();
  await h.post(member, '/api/invites/redeem', { token: newToken }, 200);
  expectPrivateDenial(await h.call(passwordOwner, ownership, { method: 'POST', body: { userId: member.id } }), 403, 'organization_sso_required');
  const transferred = await h.post(owner, ownership, { userId: member.id }, 200);
  assert.equal(transferred.board.role, 'editor');
  assert.equal((await h.call(member, boardPath)).data.board.role, 'owner');
});

test('dans un espace protégé, retirer l’identité associée demande une vérification de moins de cinq minutes, par cette session', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const member = await h.verifyInvitee();
  await h.post(member, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  const passwordMember = await h.passwordSession(member);
  const unlink = (actor, options) => h.call(actor, '/api/auth/oidc/unlink', { method: 'POST', body: { password }, ...options });
  const removal = async actor => (await h.call(actor, '/api/auth/profile')).data.identityRemoval;
  assert.deepEqual([await removal(member), await removal(passwordMember), await removal(h.owner)], ['password', 'verification', 'operator']);
  const refused = await unlink(passwordMember);
  assert.deepEqual([refused.status, refused.data.code], [403, 'identity_proof_required']);
  assert.notEqual((await unlink(member, { accountId: h.owner.id })).status, 200);
  assert.equal((await unlink(h.owner)).status, 409);
  h.f.advance(5 * 60 * 1000 + 1000);
  assert.equal((await unlink(member)).status, 403);
  const again = await h.verify(member);
  const removed = await unlink(again);
  assert.equal(removed.status, 200);
  assert.ok(removed.data.endedCount >= 1);
  assert.equal((await h.call(passwordMember, '/api/auth/profile')).status, 401);
  assert.deepEqual((await h.call(again, '/api/auth/profile')).data.identities, []);
});

test('protected organization administration checks current identity and ordinary roster rights', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { owner, passwordOwner, outsider, organizationPath, boardPath } = h;
  const member = await h.verifyInvitee();
  await h.post(member, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  const passwordMember = await h.passwordSession(member);
  const members = `${organizationPath}/members`;
  const administration = [`${organizationPath}/overview`, `${members}?details=1`];
  const spaces = `${organizationPath}/spaces`;
  const groups = `${organizationPath}/directory-groups`;
  const space = `/api/spaces/${h.board.spaceId}`;
  const roster = `${space}/members`;
  const spaceGroups = `${space}/group-grants`;
  const membership = `${roster}/${member.id}`;
  const orgMembership = `${members}/${member.id}`;
  const role = (actor, value) => h.call(actor, membership, { method: 'PUT', body: { role: value } });

  for (const [path, options] of [[members, {}], ...administration.map(path => [path, {}]), [spaces, {}], [roster, {}], [groups, {}], [spaceGroups, {}],
    [spaces, { method: 'POST', body: { name: 'Espace refusé' } }],
    [membership, { method: 'PUT', body: { role: 'editor' } }],
    [membership, { method: 'DELETE' }], [orgMembership, { method: 'DELETE' }],
    [`${spaceGroups}/${randomUUID()}`, { method: 'PUT', body: { role: 'viewer', expectedRole: null } }],
  ]) expectPrivateDenial(await h.call(passwordOwner, path, options), 403, 'organization_sso_required');
  for (const accountId of [undefined, member.id, [owner.id, owner.id]]) {
    expectPrivateDenial(await h.call(owner, members, { accountId }), 403, 'organization_sso_required');
  }
  expectPrivateDenial(await h.call(owner, spaceGroups, { accountId: member.id }), 403, 'space_group_account_changed');
  for (const [path, code] of [[members, 'organization_not_found'], [spaces, 'organization_not_found'],
    [roster, 'space_not_found'], [spaceGroups, 'space_not_found'], [groups, 'organization_not_found']]) {
    expectPrivateDenial(await h.call(outsider, path), 404, code);
  }
  expectPrivateDenial(await h.call(member, members), 403, 'forbidden');
  for (const path of administration) {
    expectPrivateDenial(await h.call(member, path), 403, 'forbidden');
    expectPrivateDenial(await h.call(outsider, path), 404, 'organization_not_found');
    assert.equal((await h.call(owner, path)).status, 200);
  }
  expectPrivateDenial(await h.call(member, roster), 404, 'space_not_found');
  assert.deepEqual((await h.call(member, spaces)).data, { roomNotes: true, spaces: [] });
  expectPrivateDenial(await h.call(passwordMember, spaces), 403, 'organization_sso_required');

  assert.equal((await h.call(owner, groups)).status, 200);
  assert.equal((await h.call(owner, spaceGroups)).status, 200);
  assert.deepEqual((await h.call(owner, roster)).data.members.map(({ userId, role: right }) => [userId, right]), [[owner.id, 'editor']]);
  const listed = await h.call(owner, members);
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.data.members.map(entry => entry.userId).sort(), [owner.id, member.id].sort());
  const privateSpace = await h.post(owner, spaces, { name: 'Deuxième espace' });
  assert.equal(privateSpace.space.organizationId, h.organization.id);
  assert.equal((await h.call(owner, spaces)).data.spaces.length, 2);
  expectPrivateDenial(await h.call(member, boardPath), 404, 'board_not_found');

  assert.equal((await role(owner, 'editor')).status, 200);
  assert.equal((await h.call(member, boardPath)).data.board.role, 'editor');
  assert.deepEqual((await h.call(member, spaces)).data.spaces.map(item => item.id), [h.board.spaceId]);
  expectPrivateDenial(await h.call(member, roster), 403, 'forbidden');
  expectPrivateDenial(await role(passwordOwner, 'viewer'), 403, 'organization_sso_required');
  assert.equal((await h.call(member, boardPath)).data.board.role, 'editor');
  assert.equal((await role(owner, 'viewer')).status, 200);
  assert.equal((await h.call(member, boardPath)).data.board.role, 'viewer');
  assert.equal((await h.call(owner, membership, { method: 'DELETE' })).status, 200);
  expectPrivateDenial(await h.call(member, boardPath), 404, 'board_not_found');
  assert.deepEqual((await h.call(member, spaces)).data, { roomNotes: true, spaces: [] });
  assert.equal((await h.call(owner, orgMembership, { method: 'DELETE' })).status, 200);
  expectPrivateDenial(await h.call(member, spaces), 404, 'organization_not_found');
});

test('administration rechecks SSO expiry and proof revocation after accepting request headers', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, organizationPath, boardPath } = h;
  let owner = h.owner;
  let member = await h.verifyInvitee();
  await h.post(member, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  const membership = `/api/spaces/${h.board.spaceId}/members/${member.id}`;
  const spaces = `${organizationPath}/spaces`;
  const changeRole = (value, beforeBody) => h.call(owner, membership, { method: 'PUT', body: { role: value }, beforeBody });
  assert.equal((await changeRole('viewer')).status, 200);
  function persisted() {
    return f.readFixtureSql(`SELECT
      (SELECT role FROM private_space_members WHERE space_id = ? AND user_id = ?) AS role,
      (SELECT count(*) FROM private_spaces WHERE organization_id = ?) AS spaces,
      (SELECT count(*) FROM organization_audit WHERE organization_id = ?) AS events`,
    h.board.spaceId, member.id, h.organization.id, h.organization.id);
  }
  const before = persisted();
  let receivedContinue = false;
  const lost = await changeRole('editor', () => {
    receivedContinue = true;
    f.advance((owner.authTime + h.maxAge) * 1000 - f.now());
  });
  assert.equal(receivedContinue, true);
  expectPrivateDenial(lost, 403, 'organization_sso_required');
  assert.deepEqual(persisted(), before);
  assert.equal((await h.call(owner, '/api/auth/me')).status, 200);
  owner = await h.verify(owner);
  member = await h.verify(member);
  assert.equal((await h.call(member, boardPath)).data.board.role, 'viewer');
  assert.equal((await changeRole('editor')).status, 200);
  assert.equal((await h.call(member, boardPath)).data.board.role, 'editor');
  const promoted = persisted();

  const revoked = await h.call(owner, spaces, { method: 'POST', body: { name: 'Espace de recette' }, beforeBody() {
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  } });
  expectPrivateDenial(revoked, 403, 'organization_sso_required');
  assert.deepEqual(persisted(), promoted);
  owner = await h.verify(owner);
  assert.ok((await h.post(owner, spaces, { name: 'Espace de recette' })).space.id);
  assert.equal(persisted().spaces, promoted.spaces + 1);
});

async function contributionSocket(h, actor, query) {
  const socket = h.f.live(h.board.id, actor.cookie, [actor.id], query);
  const inbox = new EventEmitter();
  const frames = [];
  socket.on('message', raw => {
    frames.push(JSON.parse(raw.toString()));
    inbox.emit('frame');
  });
  async function waitForFrame(match) {
    const signal = AbortSignal.timeout(4000);
    for (;;) {
      const matchFrame = frames.find(match);
      if (matchFrame) return matchFrame;
      await once(inbox, 'frame', { signal });
    }
  }
  const snapshot = await waitForFrame(frame => frame.type === 'snapshot');
  return { socket, frames, snapshot, waitForFrame };
}



test('connector step creation and history require a fresh organization proof', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner, passwordOwner, boardPath } = h;
  const live = await contributionSocket(h, owner);
  const from = { id: randomUUID(), type: 'rect', x: 0, y: 0, w: 80, h: 60 };
  const to = { ...from, id: randomUUID(), x: 210 };
  const connector = { id: randomUUID(), type: 'connector', fromId: from.id, toId: to.id, x: 40, y: 30, w: 210, h: 0 };
  for (const object of [from, to, connector]) {
    const op = { id: randomUUID(), kind: 'create', object };
    live.socket.send(JSON.stringify({ type: 'op', draftScope: live.snapshot.draftScope, op }));
    await live.waitForFrame(frame => frame.op?.id === op.id || frame.operations?.some(entry => entry.op.id === op.id));
  }
  const before = (await h.call(owner, boardPath)).data;
  const endpoint = boardPath + '/connector-steps';
  const insert = { action: 'insert', requestId: randomUUID(), draftScope: live.snapshot.draftScope, connectorId: connector.id,
    observedRevision: before.revision, anchor: connectorStepAnchor(connector, from, to) };
  const send = (actor, body) => h.call(actor, endpoint, { method: 'POST', body });
  expectPrivateDenial(await send(passwordOwner, insert), 403, 'organization_sso_required');
  const saved = await send(owner, insert);
  assert.equal(saved.status, 201, saved.data?.code);
  const undo = { action: 'undo', requestId: randomUUID(), draftScope: insert.draftScope, previousRequestId: saved.data.receipt.requestId };
  f.advance((h.maxAge + 1) * 1000);
  expectPrivateDenial(await send(owner, undo), 403, 'organization_sso_required');
  expectPrivateDenial(await send(owner, insert), 403, 'organization_sso_required');
  const renewed = await h.verify(owner);
  assert.equal((await h.call(renewed, boardPath)).data.revision, before.revision + 3);
  assert.equal((await send(renewed, undo)).status, 200);
  const after = (await h.call(renewed, boardPath)).data;
  assert.equal(after.revision, before.revision + 6);
  assert.deepEqual(after.objects, before.objects);
});

test('published document export rechecks organization proof before conditional confirmation', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner, passwordOwner, boardPath } = h;
  const live = await contributionSocket(h, owner);
  const text = encodeBoardDocument({ title: 'Publication privée', blocks: [] });
  const object = { id: randomUUID(), type: 'document', text, x: 10, y: 20, w: 340, h: 230 };
  const op = { id: randomUUID(), kind: 'create', object };
  live.socket.send(JSON.stringify({ type: 'op', draftScope: live.snapshot.draftScope, op }));
  await live.waitForFrame(frame => frame.op?.id === op.id || frame.operations?.some(entry => entry.op.id === op.id));
  const endpoint = boardPath + '/document-export/' + object.id;
  expectPrivateDenial(await h.call(passwordOwner, endpoint), 403, 'organization_sso_required');
  const opened = await h.call(owner, endpoint, { binary: true });
  assert.equal(opened.status, 200);
  assert.equal(opened.cache, 'no-store');
  assert.deepEqual(JSON.parse(opened.bytes.toString('utf8')), { text });
  const old = opened.headers.etag;
  const check = etag => ({ extraHeaders: { 'If-Match': etag } });
  assert.match(old, /^"document-[a-f0-9]{64}"$/u);
  assert.equal((await h.call(owner, endpoint, check(old))).status, 204);

  f.advance((h.maxAge + 1) * 1000);
  expectPrivateDenial(await h.call(owner, endpoint, check(old)), 403, 'organization_sso_required');
  const renewed = await h.verify(owner);
  assert.equal((await h.call(renewed, endpoint, check(old))).status, 412);
  const newRead = await h.call(renewed, endpoint, { binary: true });
  assert.equal(newRead.status, 200);
  assert.deepEqual(JSON.parse(newRead.bytes.toString('utf8')), { text });
  assert.equal((await h.call(renewed, endpoint, check(newRead.headers.etag))).status, 204);
});

test('facilitator lock rechecks organization proof before release and an exact replay', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner, passwordOwner, outsider, boardPath } = h;
  const live = await contributionSocket(h, owner);
  const note = { id: randomUUID(), type: 'sticky', text: 'Consigne privée', x: 10, y: 20, w: 200, h: 120 };
  const operation = { id: randomUUID(), kind: 'create', object: note };
  live.socket.send(JSON.stringify({ type: 'op', op: operation, draftScope: live.snapshot.draftScope }));
  assert.equal((await live.waitForFrame(frame => frame.op?.id === operation.id)).type, 'op');
  const lock = `${boardPath}/object-lock/${note.id}`;
  expectPrivateDenial(await h.call(passwordOwner, lock), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(outsider, lock), 404, 'board_not_found');
  const editor = await h.verifyInvitee();
  await h.post(editor, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  await h.post(editor, '/api/invites/redeem', { token: await h.boardInvite() }, 200);
  const editorScene = await h.call(editor, boardPath);
  assert.equal(editorScene.status, 200);
  const editorScope = editorScene.data.draftScope;
  assert.ok(editorScope);
  const editorRead = (actor, scope = editorScope) => h.call(actor, lock, { extraHeaders: { 'X-Canevif-Draft-Scope': scope } });
  assert.deepEqual((await editorRead(editor)).data, { ordinaryUnlockAllowed: false });
  expectPrivateDenial(await editorRead(editor, [editorScope, editorScope]), 403, 'write_scope_changed');
  expectPrivateDenial(await editorRead(await h.passwordSession(editor)), 403, 'organization_sso_required');
  const opened = await h.call(owner, lock);
  assert.equal(opened.status, 200);
  const change = { operationId: randomUUID(), draftScope: live.snapshot.draftScope,
    expectedGeneration: opened.data.generation, expectedToken: null, mode: 'facilitator' };
  const placed = await h.call(owner, lock, { method: 'PUT', body: change });
  assert.equal(placed.status, 200);
  const state = (await h.call(owner, lock)).data;
  assert.equal(state.mode, 'facilitator');
  assert.deepEqual((await editorRead(editor)).data, { ordinaryUnlockAllowed: false });
  f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(editor.cookie));
  expectPrivateDenial(await editorRead(editor), 403, 'organization_sso_required');
  const release = { ...change, operationId: randomUUID(), expectedToken: state.token, mode: 'open' };
  const deniedRelease = await h.call(owner, lock, { method: 'PUT', body: release, beforeBody() {
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  } });
  expectPrivateDenial(deniedRelease, 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(owner, lock, { method: 'PUT', body: change }), 403, 'organization_sso_required');
  const renewed = await h.verify(owner);
  assert.deepEqual((await h.call(renewed, lock)).data, state);
  assert.equal((await h.call(renewed, boardPath)).data.revision, placed.data.revision);
});

test('SSO presence projects the valid second tab when the most recent tab has expired', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner, maxAge } = h;
  const member = await h.verifyInvitee();
  await h.post(member, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  await h.post(member, '/api/invites/redeem', { token: await h.boardInvite() }, 200);
  const stale = await contributionSocket(h, member);
  f.advance(10_000);
  const renewed = await h.verify(await h.passwordSession(member));
  const currentOwner = await h.verify(await h.passwordSession(owner));
  assert.notEqual(renewed.cookie, member.cookie);
  const current = await contributionSocket(h, renewed);
  const observer = await contributionSocket(h, currentOwner);

  const point = (socket, x) => socket.send(JSON.stringify({ type: 'presence', x, y: x + 1 }));
  const has = (id, x) => frame => frame.type === 'presence' && frame.peers.some(peer => peer.userId === id && peer.x === x);
  point(current.socket, 13);
  await observer.waitForFrame(has(member.id, 13));
  point(stale.socket, 99);
  await observer.waitForFrame(has(member.id, 99));

  f.advance((member.authTime + maxAge) * 1000 - f.now());
  assert.equal(stale.socket.readyState, WebSocket.OPEN);
  const outcome = Promise.all([
    observer.waitForFrame(has(owner.id, 77)),
    once(stale.socket, 'close', { signal: AbortSignal.timeout(4000) }),
  ]);
  point(observer.socket, 77);
  const [next, [code, reason]] = await outcome;
  assert.deepEqual(next.peers.filter(peer => peer.userId === member.id).map(({ x, active }) => [x, active]), [[13, true]]);
  assert.equal(code, 1008);
  assert.equal(reason.toString(), 'Organization verification required');
  assert.equal(current.socket.readyState, WebSocket.OPEN);
});

test('shared table views require current account-bound SSO proof even after a write body arrives', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, boardPath, owner, passwordOwner } = h;
  const socket = await contributionSocket(h, owner);
  const { draftScope } = socket.snapshot;
  async function send(operation) {
    const op = { id: randomUUID(), ...operation };
    socket.socket.send(JSON.stringify({ type: 'op', op, draftScope }));
    return socket.waitForFrame(frame => frame.type === 'op' && frame.op?.id === op.id);
  }
  const fields = [{ id: randomUUID(), kind: 'text' }];
  const text = serializeTableText([['Équipe'], ['Alouette']]);
  const object = { id: randomUUID(), type: 'table', x: 30, y: 30, w: 400, h: 200, text };
  const { revision: generation } = await send({ kind: 'create', object });
  await send({ kind: 'update', objectId: object.id, expectedText: text, expectedTableFields: { generation, fields: null },
    patch: { text, tableFields: fields } });
  const endpoint = boardPath + '/table-shared-view/' + object.id + '?generation=' + generation;
  const view = { version: 1, name: 'Vue de recette', basis: 'fields', settings: {
    query: '', sortColumn: null, filterColumn: null, groupColumn: null, sortDirection: 'asc', filterMode: 'all',
    order: [fields[0].id], hidden: [], rules: [],
  } };
  const input = { draftScope, view, expectedTag: null };
  expectPrivateDenial(await h.call(passwordOwner, endpoint), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(passwordOwner, endpoint, { method: 'PUT', body: input }), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(owner, endpoint, { accountId: h.outsider.id }), 403, 'shared_table_view_account_changed');
  const denial = await h.call(owner, endpoint, { method: 'PUT', body: input, beforeBody: () => {
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  } });
  expectPrivateDenial(denial, 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(owner, endpoint), 403, 'organization_sso_required');
  const renewed = await h.verify(owner);
  const current = await h.call(renewed, endpoint);
  assert.equal(current.status, 200);
  assert.deepEqual(current.data, { generation, view: null, tag: null, unavailable: false });
  const published = await h.call(renewed, endpoint, { method: 'PUT', body: input });
  assert.equal(published.status, 200);
  assert.deepEqual(published.data.view, view);
  assert.deepEqual((await h.call(renewed, endpoint)).data, published.data);
  expectPrivateDenial(await h.call(passwordOwner, endpoint), 403, 'organization_sso_required');

  f.advance((h.maxAge + 1) * 1000);
  expectPrivateDenial(await h.call(renewed, endpoint), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(renewed, endpoint, { method: 'PUT',
    body: { draftScope, view: null, expectedTag: published.data.tag } }), 403, 'organization_sso_required');
  assert.deepEqual((await h.call(await h.verify(renewed), endpoint)).data, published.data);
});

test('SSO formula fields, archives and replay stay behind current pinned board proof', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, boardPath, passwordOwner } = h;
  const { owner } = h;
  const connection = await contributionSocket(h, owner);
  const { draftScope, tableRowFormulas } = connection.snapshot;
  assert.equal(tableRowFormulas, true);
  async function send(op, active = connection) {
    active.socket.send(JSON.stringify({ type: 'op', op, draftScope }));
    return active.waitForFrame(frame => (frame.op?.id ?? frame.opId) === op.id);
  }
  const cells = result => serializeTableText([['Montant', 'Calcul'], ['2', result]]);
  const object = { id: randomUUID(), type: 'table', x: 30, y: 30, w: 480, h: 240, text: cells('') };
  const creation = await send({ id: randomUUID(), kind: 'create', object });
  assert.equal(creation.type, 'op');
  const fieldPath = boardPath + '/table-fields/' + object.id;
  const archivePath = boardPath + '/native-archive';
  const base = [0, 1].map(() => ({ id: randomUUID(), kind: 'decimal' }));
  const formula = [{ fieldId: base[0].id }, '+', { constant: '3' }];
  const fields = [base[0], { ...base[1], formula }];
  const update = { id: randomUUID(), kind: 'update', objectId: object.id, expectedText: cells(''),
    expectedTableFields: { generation: creation.revision, fields: null }, patch: { text: cells('5'), tableFields: fields } };
  const falseValue = await send({ ...update, id: randomUUID(), patch: { ...update.patch, text: cells('7') } });
  assert.equal(falseValue.code, 'invalid_request');
  const committed = await send(update);
  assert.equal(committed.type, 'op');
  assert.equal(committed.revision, creation.revision + 1);
  assert.deepEqual(committed.tableFields.fields, fields);

  for (const path of [fieldPath, archivePath]) expectPrivateDenial(await h.call(passwordOwner, path), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(owner, fieldPath, { accountId: h.outsider.id }), 403, 'table_fields_account_changed');
  expectPrivateDenial(await h.call(owner, archivePath, { accountId: h.outsider.id }), 403, 'native_archive_account_changed');
  const protectedArchive = await h.call(owner, archivePath);
  assert.equal(protectedArchive.status, 200);
  assert.deepEqual(protectedArchive.data, { revision: committed.revision, objects: [{ ...object, text: cells('5') }],
    tableFields: [{ objectId: object.id, fields: base }], tableFormulas: [{ objectId: object.id, formulaFields: [{ id: base[1].id, formula }] }] });

  const closed = once(connection.socket, 'close', { signal: AbortSignal.timeout(4_000) });
  f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  connection.socket.send(JSON.stringify({ type: 'op', op: update, draftScope }));
  assert.equal((await closed)[0], 1008);
  expectPrivateDenial(await h.call(owner, archivePath), 403, 'organization_sso_required');
  const renewed = await h.verify(owner);
  const current = await contributionSocket(h, renewed);
  assert.equal(current.snapshot.draftScope, draftScope);
  const acknowledged = await send(update, current);
  assert.equal(acknowledged.type, 'ack');
  assert.equal(acknowledged.revision, committed.revision);
  assert.deepEqual((await h.call(renewed, archivePath)).data, protectedArchive.data);
});

test('SSO board contributions protect private reads, receipts and writes after request headers', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, boardPath, passwordOwner, outsider } = h;
  let owner = h.owner;
  const { socket, snapshot: { draftScope }, waitForFrame } = await contributionSocket(h, owner);
  assert.ok(draftScope);

  const frame = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 640, h: 400, text: 'Zone de recette' };
  const docTitle = 'Revue privée';
  const document = { ...frame, id: randomUUID(), type: 'document', text: encodeBoardDocument({ title: docTitle, blocks: [] }) };
  async function addObject(object) {
    const op = { id: randomUUID(), kind: 'create', object };
    socket.send(JSON.stringify({ type: 'op', draftScope, op }));
    const confirmation = await waitForFrame(message => message.op?.id === op.id || message.operations?.some(entry => entry.op.id === op.id));
    return confirmation.op ? confirmation.revision : confirmation.operations.find(entry => entry.op.id === op.id).revision;
  }
  const frameRevision = await addObject(frame);
  const generation = await addObject(document);

  const comments = boardPath + '/comments';
  const follows = boardPath + '/comment-follows';
  const notes = boardPath + '/presenter-notes/' + frame.id;
  const chat = boardPath + '/room-chat';
  const suggestions = boardPath + '/document-suggestions/' + document.id;
  const comment = (await h.post(owner, comments, { text: 'Commentaire de recette' })).comment;
  const thread = follows + '/' + comment.id;
  const edit = { text: 'Correction de recette', expectedVersion: comment.version };
  const chatMessage = { id: randomUUID(), text: 'Message de recette' };
  await h.post(owner, chat, chatMessage);
  const save = { text: 'Note de recette', expectedVersion: null, frameRevision };
  const suggestion = { id: randomUUID(), draftScope, generation };
  await h.post(owner, suggestions, {
    ...suggestion, action: 'propose', target: { kind: 'title' }, expectedText: docTitle, text: 'Proposition de recette',
  });
  const draftHeader = { 'X-Canevif-Draft-Scope': draftScope };
  assert.equal((await h.call(owner, follows)).status, 200);
  assert.equal((await h.call(owner, notes)).data.note.frameRevision, frameRevision);
  assert.equal((await h.call(owner, chat)).data.messages.length, 1);
  assert.equal((await h.call(owner, suggestions, { extraHeaders: draftHeader })).data.suggestions.length, 1);

  const counts = () => f.readFixtureSql(
    'SELECT revision,'
      + ' (SELECT count(*) FROM comments) AS comments,'
      + ' (SELECT count(*) FROM comment_revisions) AS commentRevisions,'
      + ' (SELECT count(*) FROM comment_follows) AS follows,'
      + ' (SELECT count(*) FROM comment_follow_all) AS followAll,'
      + ' (SELECT count(*) FROM board_presenter_notes) AS notes,'
      + ' (SELECT cursor FROM board_room_chat_positions WHERE board_id = boards.id) AS chatCursor,'
      + ' (SELECT count(*) FROM board_document_suggestions WHERE status = ?) AS pendingSuggestions'
      + ' FROM boards WHERE id = ?', 'pending', h.board.id,
  );
  const before = counts();
  for (const [endpoint, options] of [
    [boardPath, {}], [follows, {}], [notes, {}], [chat, {}], [suggestions, { extraHeaders: draftHeader }],
    [comments, { method: 'POST', body: { text: 'Demande de recette' } }],
    [comments + '/' + comment.id, { method: 'PATCH', body: edit }],
    [comments + '/' + comment.id, { method: 'PATCH', body: { resolved: true } }],
    [comments + '/' + comment.id + '?expectedVersion=' + comment.version, { method: 'DELETE' }],
    [follows, { method: 'PATCH', body: { followAll: true } }],
    [thread, { method: 'PUT' }], [thread, { method: 'DELETE' }],
    [notes, { method: 'PUT', body: save }], [chat, { method: 'POST', body: chatMessage }],
    [suggestions, { method: 'POST', body: { ...suggestion, action: 'accept' } }],
  ]) expectPrivateDenial(await h.call(passwordOwner, endpoint, options), 403, 'organization_sso_required');
  for (const endpoint of [follows, notes, chat]) {
    expectPrivateDenial(await h.call(outsider, endpoint), 404, 'board_not_found');
  }
  assert.deepEqual(counts(), before);

  let continued = false;
  const expired = await h.call(owner, notes, { method: 'PUT', body: save, beforeBody() {
    continued = true;
    f.advance((owner.authTime + h.maxAge) * 1000 - f.now());
  } });
  assert.equal(continued, true);
  expectPrivateDenial(expired, 403, 'organization_sso_required');
  assert.deepEqual(counts(), before);
  owner = await h.verify(owner);

  const revoked = await h.call(owner, chat, { method: 'POST', body: chatMessage, beforeBody() {
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  } });
  expectPrivateDenial(revoked, 403, 'organization_sso_required');
  assert.deepEqual(counts(), before);
  owner = await h.verify(owner);
  assert.equal((await h.call(owner, notes, { method: 'PUT', body: save })).data.note.text, save.text);
  assert.equal((await h.call(owner, chat, { method: 'POST', body: chatMessage })).status, 200);
  assert.equal(counts().chatCursor, before.chatCursor);
});

test('SSO board contributions recheck the receiving proof on comments and delayed discussion hints', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner, boardPath } = h;
  let member = await h.verifyInvitee();
  await h.post(member, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  await h.post(member, '/api/invites/redeem', { token: await h.boardInvite() }, 200);
  const sender = await contributionSocket(h, owner);

  async function revokedReceiver() {
    const recipient = await contributionSocket(h, member);
    const closed = once(recipient.socket, 'close', { signal: AbortSignal.timeout(4000) });
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(member.cookie));
    return { ...recipient, closed };
  }

  const commentReceiver = await revokedReceiver();
  const { comment } = await h.post(owner, boardPath + '/comments', { text: 'Nouveau commentaire de recette' });
  assert.equal((await sender.waitForFrame(frame => frame.type === 'comment' && frame.comment.id === comment.id)).comment.text, comment.text);
  const [commentCode, commentReason] = await commentReceiver.closed;
  assert.equal(commentCode, 1008);
  assert.equal(commentReason.toString(), 'Organization verification required');
  assert.ok(!commentReceiver.frames.some(frame => frame.type === 'comment'));

  member = await h.verify(member);
  const chatReceiver = await revokedReceiver();
  await h.post(owner, boardPath + '/room-chat', { id: randomUUID(), text: 'Nouveau message de recette' });
  await sender.waitForFrame(frame => frame.type === 'room-chat-changed');
  const [chatCode, chatReason] = await chatReceiver.closed;
  assert.equal(chatCode, 1008);
  assert.equal(chatReason.toString(), 'Organization verification required');
  assert.ok(!chatReceiver.frames.some(frame => frame.type === 'room-chat-changed'));
});

async function workshopFrames(connection, names) {
  const { socket, snapshot: { draftScope }, waitForFrame } = connection;
  const frames = [];
  for (const [index, name] of names.entries()) {
    const object = { id: randomUUID(), type: 'frame', x: index * 720, y: 0, w: 640, h: 400, text: name };
    const op = { id: randomUUID(), kind: 'create', object };
    socket.send(JSON.stringify({ type: 'op', draftScope, op }));
    await waitForFrame(frame => frame.op?.id === op.id || frame.operations?.some(entry => entry.op.id === op.id));
    frames.push({ frameId: object.id, name });
  }
  return frames;
}

test('a rich-text commit does not send its plain or enriched payload after receiving proof is withdrawn', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const viewer = await activityParticipant(h, 'viewer');
  const legacy = await contributionSocket(h, viewer);
  const richQuery = [['richText', '1']];
  const recipient = await contributionSocket(h, viewer, richQuery);
  const sender = await contributionSocket(h, h.owner, richQuery);
  const draftScope = sender.snapshot.draftScope;
  assert.equal(recipient.snapshot.richText.version, 1);

  const object = { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 200, h: 160, text: 'Texte partagé' };
  const create = { id: randomUUID(), kind: 'create', object };
  sender.socket.send(JSON.stringify({ type: 'op', draftScope, op: create }));
  const { revision: observedRevision } = await sender.waitForFrame(frame => frame.op?.id === create.id);
  await Promise.all([legacy, recipient].map(client => client.waitForFrame(frame => frame.op?.id === create.id)));

  const legacyClosed = once(legacy.socket, 'close', { signal: AbortSignal.timeout(4000) });
  const closed = withdrawWorkshopProof(h, viewer, recipient);
  const text = 'Texte enrichi confirmé';
  const textFormat = { version: 1, label: { basis: text, defaults: { underline: true } } };
  const op = { id: randomUUID(), kind: 'update', objectId: object.id, observedRevision, expectedText: object.text,
    expectedTextFormat: null, patch: { text }, textFormat };
  sender.socket.send(JSON.stringify({ type: 'op-rich-text', draftScope, op }));
  const confirmed = await sender.waitForFrame(frame => frame.op?.id === op.id);
  assert.deepEqual(confirmed.textFormat, textFormat);
  await Promise.all([legacyClosed, closed].map(expectWorkshopProofClose));
  for (const client of [legacy, recipient]) assert.ok(!client.frames.some(frame => frame.op?.id === op.id));
});

test('a rich copy batch rechecks SSO before delivery and exact replay', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner } = h;
  const viewer = await activityParticipant(h, 'viewer');
  const capabilities = [['richText', '1'], ['richTextLists', '1'], ['richTextLinks', '1'], ['richCopy', '1']];
  const [author, recipient, legacy] = await Promise.all([
    contributionSocket(h, owner, capabilities), contributionSocket(h, viewer, capabilities), contributionSocket(h, viewer),
  ]);
  assert.equal(author.snapshot.richText.createBatch, true);
  assert.equal(recipient.snapshot.richText.createBatch, true);

  const packet = text => {
    const object = { id: randomUUID(), type: 'sticky', text, x: 10, y: 20, w: 200, h: 160 };
    const op = { id: randomUUID(), kind: 'create', object };
    const format = { version: 1, label: { basis: text,
      runs: [{ start: 0, end: text.length, underline: true, link: 'https://example.test/fiche' }] } };
    return { type: 'op-batch-create-rich-text', id: op.id, draftScope: author.snapshot.draftScope,
      operations: [op], textFormats: [{ objectId: object.id, format }] };
  };
  const receiptEntry = (frame, command) => frame.type === 'ops' && frame.operations.find(({ op }) => op.id === command.id);
  const waitForCommit = (connection, command) => connection.waitForFrame(frame => receiptEntry(frame, command));
  const first = packet('Copie de référence');
  author.socket.send(JSON.stringify(first));
  const [firstCommit, richDelivery, plainDelivery] = await Promise.all([author, recipient, legacy].map(connection => waitForCommit(connection, first)));
  const firstRevision = receiptEntry(firstCommit, first).revision;
  assert.deepEqual(receiptEntry(richDelivery, first).textFormat, first.textFormats[0].format);
  assert.equal(Object.hasOwn(receiptEntry(plainDelivery, first), 'textFormat'), false);

  const legacyClosed = once(legacy.socket, 'close', { signal: AbortSignal.timeout(4000) });
  const recipientClosed = withdrawWorkshopProof(h, viewer, recipient);
  const second = packet('Copie réservée');
  author.socket.send(JSON.stringify(second));
  const secondEntry = receiptEntry(await waitForCommit(author, second), second);
  assert.equal(secondEntry.revision, firstRevision + 1);
  assert.deepEqual(secondEntry.textFormat, second.textFormats[0].format);
  await Promise.all([legacyClosed, recipientClosed].map(expectWorkshopProofClose));
  for (const connection of [recipient, legacy]) {
    assert.ok(!connection.frames.some(frame => frame.op?.id === second.id || receiptEntry(frame, second)));
  }

  const authorClosed = withdrawWorkshopProof(h, owner, author);
  assert.equal((await h.call(owner, '/api/auth/me')).status, 200);
  author.socket.send(JSON.stringify(second));
  await expectWorkshopProofClose(authorClosed);
  const isReplayReceipt = frame => frame.type === 'ack' && frame.opId === second.id;
  assert.ok(!author.frames.some(isReplayReceipt));

  const renewed = await contributionSocket(h, await h.verify(owner), capabilities);
  assert.equal(renewed.snapshot.draftScope, second.draftScope);
  assert.equal(renewed.snapshot.revision, secondEntry.revision);
  assert.deepEqual(renewed.snapshot.textFormats.find(({ objectId }) => objectId === second.operations[0].object.id), second.textFormats[0]);
  renewed.socket.send(JSON.stringify(second));
  assert.equal((await renewed.waitForFrame(isReplayReceipt)).revision, secondEntry.revision);
  assert.equal(f.readFixtureSql('SELECT revision FROM boards WHERE id = ?', h.board.id).revision, secondEntry.revision);
});

function withdrawWorkshopProof(h, actor, connection) {
  const closed = once(connection.socket, 'close', { signal: AbortSignal.timeout(4000) });
  h.f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', h.f.fixtureSessionHash(actor.cookie));
  return closed;
}

test('rich table cells require current SSO before both mutation and replay', { timeout: 15_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, board, boardPath, owner, passwordOwner } = h;
  const capabilities = [['richText', '1'], ['richTextCells', '1']];
  const live = await contributionSocket(h, owner, capabilities);
  const { draftScope } = live.snapshot;
  assert.equal(live.snapshot.richText.cells, true);
  const table = { id: randomUUID(), type: 'table', x: 30, y: 30, w: 360, h: 220,
    text: serializeTableText([['Suivi'], ['Réserve']]) };
  const fields = [{ id: randomUUID(), kind: 'text' }];
  const rowLayout = { ids: [randomUUID()], edges: [] };
  async function commit(type, data) {
    const op = { id: randomUUID(), ...data };
    live.socket.send(JSON.stringify({ type, draftScope, op }));
    const frame = await live.waitForFrame(message => (message.op?.id ?? message.opId) === op.id);
    assert.equal(frame.type, 'op', frame.code);
    return { op, frame };
  }
  const { frame: created } = await commit('op', { kind: 'create', object: table });
  const expectedTableFields = { generation: created.revision, fields, rowLayout };
  const { frame: initialized } = await commit('op', { kind: 'update', objectId: table.id, expectedText: table.text,
    expectedTableFields: { generation: created.revision, fields: null }, patch: { text: table.text, tableFields: fields, tableRowLayout: rowLayout } });
  const expectedText = 'Réserve';
  const textFormat = { version: 1, label: { basis: expectedText, defaults: { underline: true } } };
  const accepted = await commit('op-rich-cell', { objectId: table.id, observedRevision: initialized.revision, expectedTableFields,
    rowId: rowLayout.ids[0], columnId: fields[0].id, expectedText, expectedTextFormat: null, text: expectedText, textFormat });
  assert.equal(accepted.frame.tableTextFormat.cells.length, 1);

  const config = { allowOrganizationSsoPolicySlice: true, organizationSsoNow: f.now,
    organizationSsoProfile: { issuer, fingerprint: organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }) } };
  const db = createStore(f.fixtureDatabasePath, {}, {}, undefined, config);
  const apply = (actor, op) => {
    const sessionHash = f.fixtureSessionHash(actor.cookie);
    const principal = { kind: 'member', accountId: actor.id, accountPins: [actor.id], sessionHash };
    return db.applyRichCell(board.id, owner.id, op, draftScope, sessionHash, principal);
  };
  try {
    const pending = { ...accepted.op, id: randomUUID(), observedRevision: accepted.frame.revision,
      expectedTextFormat: textFormat, textFormat: null };
    assert.throws(() => apply(passwordOwner, pending), { code: 'organization_sso_required' });
    assert.equal((await h.call(owner, boardPath)).data.revision, accepted.frame.revision);
    const closed = withdrawWorkshopProof(h, owner, live);
    assert.throws(() => apply(owner, accepted.op), { code: 'organization_sso_required' });
    live.socket.send(JSON.stringify({ type: 'op-rich-cell', draftScope, op: accepted.op }));
    await expectWorkshopProofClose(closed);
    assert.ok(!live.frames.some(frame => frame.type === 'ack' && frame.opId === accepted.op.id));
    const renewed = await contributionSocket(h, await h.verify(owner), capabilities);
    assert.equal(renewed.snapshot.draftScope, draftScope);
    assert.equal(renewed.snapshot.revision, accepted.frame.revision);
    assert.deepEqual(renewed.snapshot.tableTextFormats, [{ objectId: table.id, format: accepted.frame.tableTextFormat }]);
    renewed.socket.send(JSON.stringify({ type: 'op-rich-cell', draftScope, op: accepted.op }));
    const ack = await renewed.waitForFrame(message => message.type === 'ack' && message.opId === accepted.op.id);
    assert.equal(ack.revision, accepted.frame.revision);
    assert.equal(ack.richCellTargetCurrent, true);
  } finally { db.close(); }
});

async function expectWorkshopProofClose(closed) {
  const [code, reason] = await closed;
  assert.equal(code, 1008);
  assert.equal(reason.toString(), 'Organization verification required');
}

test('timer pause and resume require current organization proof and hide the transition from revoked peers', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const viewer = await activityParticipant(h, 'viewer');
  const subscribed = await contributionSocket(h, viewer);
  const path = h.boardPath + '/workshop?timerPause=1';
  const action = (actor, body) => h.call(actor, path, { method: 'POST', body });
  const started = await action(h.owner, { action: 'timer-start', durationSeconds: 90 });
  assert.equal(started.status, 200);
  await subscribed.waitForFrame(frame => frame.type === 'workshop-timer' && frame.timer.endsAt === started.data.timer.endsAt);
  const pause = { action: 'timer-pause', expectedEndsAt: started.data.timer.endsAt, expectedTimerToken: started.data.timer.timerToken };
  expectPrivateDenial(await action(h.passwordOwner, pause), 403, 'organization_sso_required');

  const closed = withdrawWorkshopProof(h, viewer, subscribed);
  const paused = await action(h.owner, pause);
  assert.equal(paused.status, 200);
  await expectWorkshopProofClose(closed);
  assert.ok(!subscribed.frames.some(frame => frame.type === 'workshop-timer' && frame.timer.pausedRemainingMs));
  const resumed = { action: 'timer-resume', expectedPauseToken: paused.data.timer.pauseToken };
  expectPrivateDenial(await action(h.passwordOwner, resumed), 403, 'organization_sso_required');
  const renewed = await contributionSocket(h, await h.verify(viewer));
  assert.equal(renewed.snapshot.workshopTimer.pausedRemainingMs, paused.data.timer.pausedRemainingMs);
  assert.equal(renewed.snapshot.workshopTimer.pauseToken, undefined);
  const result = await action(h.owner, resumed);
  assert.equal(result.status, 200);
  await renewed.waitForFrame(frame => frame.type === 'workshop-timer' && frame.timer.endsAt === result.data.timer.endsAt);
});

test('SSO workshop commands require current proof even while the login session stays valid', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  let owner = h.owner;
  let connection = await contributionSocket(h, owner);
  const rooms = await workshopFrames(connection, ['Groupe A', 'Groupe B']);
  const commands = [
    { type: 'shared-presentation-start' },
    { type: 'breakout-start', rooms, assignments: [] },
  ];

  for (const command of commands) {
    const closed = withdrawWorkshopProof(h, owner, connection);
    assert.equal((await h.call(owner, '/api/auth/me')).status, 200);
    connection.socket.send(JSON.stringify({ ...command, draftScope: connection.snapshot.draftScope }));
    await expectWorkshopProofClose(closed);
    owner = await h.verify(owner);
    connection = await contributionSocket(h, owner);
  }

  connection.socket.send(JSON.stringify({ ...commands[1], draftScope: connection.snapshot.draftScope }));
  const breakout = await connection.waitForFrame(frame => frame.type === 'breakout-state' && frame.session);
  assert.deepEqual(breakout.session.rooms.map(({ frameId }) => frameId), rooms.map(({ frameId }) => frameId));
});

test('a shared presentation veil rechecks the receiving and presenting SSO proofs', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { owner } = h;
  const member = await activityParticipant(h, 'viewer');
  const capability = [['presentationVeil', '1']];
  const sender = await contributionSocket(h, owner, capability);
  const recipient = await contributionSocket(h, member, capability);
  await workshopFrames(sender, ['Zone de présentation']);
  const present = input => sender.socket.send(JSON.stringify({ ...input, draftScope: sender.snapshot.draftScope }));
  present({ type: 'shared-presentation-start' });
  const started = (await sender.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.step === 0)).presentation;
  assert.equal(started.veilSupported, true);
  await recipient.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.id === started.id);

  const receiverClosed = withdrawWorkshopProof(h, member, recipient);
  present({ type: 'shared-presentation-veil', id: started.id, step: started.step, veiled: true });
  const veiled = (await sender.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.veiled)).presentation;
  await expectWorkshopProofClose(receiverClosed);
  assert.ok(!recipient.frames.some(frame => frame.type === 'shared-presentation' && frame.presentation?.veiled));
  const renewed = await contributionSocket(h, await h.verify(member), capability);
  await renewed.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.veiled);

  const presenterClosed = withdrawWorkshopProof(h, owner, sender);
  assert.equal((await h.call(owner, '/api/auth/me')).status, 200);
  present({ type: 'shared-presentation-veil', id: veiled.id, step: veiled.step, veiled: false });
  await expectWorkshopProofClose(presenterClosed);
  await renewed.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation === null);
  assert.ok(!renewed.frames.some(frame => frame.type === 'shared-presentation' && frame.presentation && !frame.presentation.veiled));
});

test('shared presentation comments do not reach members after proof withdrawal and the host must keep its proof', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { owner } = h;
  const member = await activityParticipant(h, 'viewer');
  const capability = [['presentationComments', '1']];
  const sender = await contributionSocket(h, owner, capability);
  const recipient = await contributionSocket(h, member, capability);
  await workshopFrames(sender, ['Zone de présentation']);
  const present = input => sender.socket.send(JSON.stringify({ ...input, draftScope: sender.snapshot.draftScope }));
  present({ type: 'shared-presentation-start' });
  const started = (await sender.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.step === 0)).presentation;
  assert.equal(started.commentsSupported, true);
  await recipient.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.id === started.id);

  const receiverClosed = withdrawWorkshopProof(h, member, recipient);
  present({ type: 'shared-presentation-comments', id: started.id, step: started.step, enabled: true });
  const open = (await sender.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.commentsAvailable)).presentation;
  await expectWorkshopProofClose(receiverClosed);
  assert.ok(!recipient.frames.some(frame => frame.type === 'shared-presentation' && frame.presentation?.commentsAvailable));
  const renewed = await contributionSocket(h, await h.verify(member), capability);
  await renewed.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.commentsAvailable);

  const ownerClosed = withdrawWorkshopProof(h, owner, sender);
  assert.equal((await h.call(owner, '/api/auth/me')).status, 200);
  present({ type: 'shared-presentation-comments', id: open.id, step: open.step, enabled: false });
  await expectWorkshopProofClose(ownerClosed);
  await renewed.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation === null);
  assert.ok(!renewed.frames.some(frame => frame.type === 'shared-presentation' && frame.presentation?.step === open.step + 1));
});

test('posting a frame comment rechecks participant and host SSO after the panel opens', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { owner } = h;
  const author = await activityParticipant(h, 'commenter');
  const query = [['presentationComments', '1'], ['presentationCommentPosting', '1']];
  const [host, first] = await Promise.all([contributionSocket(h, owner, query), contributionSocket(h, author, query)]);
  await workshopFrames(host, ['Zone de présentation']);
  const send = (target, input) => target.socket.send(JSON.stringify(input));
  send(host, { type: 'shared-presentation-start', draftScope: host.snapshot.draftScope });
  const session = (await host.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.canControl)).presentation;
  send(host, { type: 'shared-presentation-comments', id: session.id, step: session.step, enabled: true, draftScope: host.snapshot.draftScope });
  const opened = (await first.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.commentsPosting)).presentation;
  const context = { id: opened.id, step: opened.step, frameId: opened.frameId };
  const view = target => send(target, { type: 'shared-presentation-comment-view', ...context, open: true });
  const post = { type: 'shared-presentation-comment-post', ...context, requestId: randomUUID(), text: 'Commentaire de contrôle' };
  view(first);
  send(first, post);
  await first.waitForFrame(frame => frame.type === 'shared-presentation-comment-result' && frame.requestId === post.requestId && frame.accepted);
  const { comment } = await first.waitForFrame(frame => frame.type === 'comment');

  const authorClosed = withdrawWorkshopProof(h, author, first);
  send(first, post);
  await expectWorkshopProofClose(authorClosed);

  const renewedAuthor = await h.verify(author);
  const renewed = await contributionSocket(h, renewedAuthor, query);
  await renewed.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.commentsPosting);
  view(renewed);
  const hostClosed = withdrawWorkshopProof(h, owner, host);
  const neverPosted = randomUUID();
  send(renewed, { ...post, requestId: neverPosted, text: 'Ce texte doit rester absent' });
  await renewed.waitForFrame(frame => frame.type === 'shared-presentation-comment-result'
    && frame.requestId === neverPosted && frame.code === 'shared_presentation_host_unavailable');
  await renewed.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation === null);
  await expectWorkshopProofClose(hostClosed);
  const read = await h.call(renewedAuthor, h.boardPath);
  assert.equal(read.status, 200);
  assert.deepEqual(read.data.comments.map(item => item.id), [comment.id]);
});

test('a late authorized viewer cannot inherit comments after the presenter loses SSO proof', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { owner } = h;
  const viewer = await activityParticipant(h, 'viewer');
  const capability = [['presentationComments', '1']];
  const host = await contributionSocket(h, owner, capability);
  const observing = await contributionSocket(h, viewer, capability);
  await workshopFrames(host, ['Zone de présentation']);
  const present = input => host.socket.send(JSON.stringify({ ...input, draftScope: host.snapshot.draftScope }));
  present({ type: 'shared-presentation-start' });
  const session = (await host.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.step === 0)).presentation;
  present({ type: 'shared-presentation-comments', id: session.id, step: session.step, enabled: true });
  await observing.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation?.commentsAvailable);

  const hostClosed = withdrawWorkshopProof(h, owner, host);
  assert.equal((await h.call(owner, '/api/auth/me')).status, 200);
  const late = await contributionSocket(h, viewer, capability);
  assert.equal(late.snapshot.board.role, 'viewer');
  const message = await late.waitForFrame(frame => frame.type === 'shared-presentation');
  assert.equal(message.presentation, null, 'the newcomer must see the stop rather than the old opening');
  await observing.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation === null);
  await expectWorkshopProofClose(hostClosed);
  assert.ok(late.frames.every(frame => frame.type !== 'shared-presentation' || !frame.presentation?.commentsAvailable));
});

test('SSO workshop events recheck receiving proof before shared slides or anonymous notes are rendered', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { owner, boardPath } = h;
  let member = await activityParticipant(h, 'editor');
  const sender = await contributionSocket(h, owner);
  const [slide] = await workshopFrames(sender, ['Zone de présentation']);
  const presenter = input => sender.socket.send(JSON.stringify({ ...input, draftScope: sender.snapshot.draftScope }));

  let recipient = await contributionSocket(h, member);
  const slidesClosed = withdrawWorkshopProof(h, member, recipient);
  presenter({ type: 'shared-presentation-start' });
  const started = await sender.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation);
  assert.deepEqual(started.presentation.frameIds, [slide.frameId]);
  await expectWorkshopProofClose(slidesClosed);
  assert.ok(!recipient.frames.some(frame => frame.type === 'shared-presentation'));
  presenter({ type: 'shared-presentation-stop', id: started.presentation.id });
  await sender.waitForFrame(frame => frame.type === 'shared-presentation' && frame.presentation === null);

  member = await h.verify(member);
  recipient = await contributionSocket(h, member);
  const workshop = boardPath + '/private-workshop';
  const { round } = await h.post(owner, workshop, { action: 'start', anonymous: true, allowOthersToClose: false }, 200);
  const text = 'Contribution synthétique à révéler';
  await h.post(owner, workshop, { action: 'save-note', roundId: round.id, noteId: randomUUID(), text, x: 40, y: 80 }, 200);
  const publishedNote = frame => frame.type === 'ops' && frame.operations.some(({ op }) => op.object?.text === text);
  const notesClosed = withdrawWorkshopProof(h, member, recipient);
  await h.post(owner, workshop, { action: 'close', roundId: round.id }, 200);
  await sender.waitForFrame(publishedNote);
  await expectWorkshopProofClose(notesClosed);
  assert.ok(!recipient.frames.some(publishedNote));
  assert.ok(!recipient.frames.some(frame => frame.type === 'private-workshop-changed' && frame.active === false));
});

test('SSO private frame preparation and favorites preserve role, transactional proof and guarded replay', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, boardPath, passwordOwner, outsider } = h;
  let owner = h.owner;
  let editor = await h.verifyInvitee();
  await h.post(editor, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  await h.post(editor, '/api/invites/redeem', { token: await h.boardInvite() }, 200);
  const unverifiedEditor = await h.passwordSession(editor);
  const editorScope = (await h.call(editor, boardPath)).data.draftScope;
  assert.ok(editorScope);

  const { socket, snapshot: { draftScope }, waitForFrame } = await contributionSocket(h, owner);
  const frame = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 640, h: 400, text: 'Zone de recette' };
  const op = { id: randomUUID(), kind: 'create', object: frame };
  socket.send(JSON.stringify({ type: 'op', draftScope, op }));
  const committed = await waitForFrame(message => message.op?.id === op.id || message.operations?.some(entry => entry.op.id === op.id));
  const frameRevision = committed.op ? committed.revision : committed.operations.find(entry => entry.op.id === op.id).revision;

  const stagePath = boardPath + '/frame-stages/' + frame.id;
  const favoritePath = boardPath + '/favorite';
  const save = { draftScope, frameRevision, expectedVersion: null, notes: ['Préparation synthétique'] };
  const saved = await h.call(owner, stagePath, { method: 'PUT', body: save });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.stage.notes, save.notes);
  assert.deepEqual((await h.call(owner, stagePath)).data, saved.data);
  const reveal = { draftScope, frameRevision, expectedVersion: saved.data.stage.version, operationId: randomUUID() };
  const replace = { ...save, expectedVersion: reveal.expectedVersion, notes: ['Préparation mise à jour'] };

  assert.deepEqual((await h.call(editor, favoritePath, { method: 'PUT' })).data, { favorite: true });
  assert.deepEqual((await h.call(editor, favoritePath, { method: 'PUT' })).data, { favorite: true });
  assert.equal((await h.call(editor, '/api/boards')).data.boards.find(board => board.id === h.board.id).favorite, true);
  assert.equal((await h.call(owner, '/api/boards')).data.boards.find(board => board.id === h.board.id).favorite, false);

  const state = () => f.readFixtureSql(
    'SELECT revision,'
      + ' (SELECT notes FROM board_frame_stages WHERE board_id = b.id) AS notes,'
      + ' (SELECT version FROM board_frame_stages WHERE board_id = b.id) AS stageVersion,'
      + ' (SELECT count(*) FROM board_frame_stage_reveals WHERE board_id = b.id) AS receipts,'
      + ' (SELECT count(*) FROM board_favorites WHERE board_id = b.id) AS favorites'
      + ' FROM boards b WHERE id = ?', h.board.id,
  );
  const before = state();
  for (const [path, options] of [
    [stagePath, {}], [stagePath, { method: 'PUT', body: replace }], [stagePath, { method: 'POST', body: reveal }],
    [favoritePath, { method: 'PUT' }], [favoritePath, { method: 'DELETE' }],
  ]) expectPrivateDenial(await h.call(passwordOwner, path, options), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(unverifiedEditor, favoritePath, { method: 'DELETE' }), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(outsider, favoritePath, { method: 'PUT' }), 404, 'board_not_found');
  expectPrivateDenial(await h.call(outsider, stagePath), 404, 'board_not_found');
  for (const actor of [editor, unverifiedEditor]) {
    expectPrivateDenial(await h.call(actor, stagePath), 403, 'forbidden');
    expectPrivateDenial(await h.call(actor, stagePath, { method: 'POST', body: { ...reveal, draftScope: editorScope } }), 403, 'forbidden');
  }
  expectPrivateDenial(await h.call(owner, stagePath, { method: 'POST', body: { ...reveal, draftScope: randomUUID() } }), 403, 'write_scope_changed');
  assert.deepEqual(state(), before);

  const expired = await h.call(owner, stagePath, { method: 'PUT', body: replace, beforeBody() {
    f.advance((owner.authTime + h.maxAge) * 1000 - f.now());
  } });
  expectPrivateDenial(expired, 403, 'organization_sso_required');
  assert.deepEqual(state(), before);
  owner = await h.verify(owner);

  const withdrawProof = actor => f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(actor.cookie));
  const revoked = await h.call(owner, stagePath, { method: 'POST', body: reveal, beforeBody: () => withdrawProof(owner) });
  expectPrivateDenial(revoked, 403, 'organization_sso_required');
  assert.deepEqual(state(), before);
  owner = await h.verify(owner);

  editor = await h.verify(editor);
  const recipient = await contributionSocket(h, editor);
  const closed = once(recipient.socket, 'close', { signal: AbortSignal.timeout(4000) });
  withdrawProof(editor);
  const revealed = await h.call(owner, stagePath, { method: 'POST', body: reveal });
  assert.equal(revealed.status, 200);
  assert.equal(revealed.data.receipt.publishedCount, 1);
  const [code, reason] = await closed;
  assert.equal(code, 1008);
  assert.equal(reason.toString(), 'Organization verification required');
  assert.ok(!recipient.frames.some(message => message.type === 'ops' && message.operations.some(({ op }) => op.object?.text === save.notes[0])));
  const published = state();
  assert.equal(published.revision, before.revision + 1);
  assert.equal(published.receipts, before.receipts + 1);
  assert.deepEqual((await h.call(owner, stagePath, { method: 'POST', body: reveal })).data, revealed.data);

  withdrawProof(owner);
  expectPrivateDenial(await h.call(owner, stagePath, { method: 'POST', body: reveal }), 403, 'organization_sso_required');
  assert.deepEqual(state(), published);
});

test('SSO board local-data keys stay bound to account, board, purpose and proof', { timeout: 20_000 }, async t => {
  let otherPlacement;
  let personal;
  let legacyPasswordKey;
  const endpoint = boardId => '/api/boards/' + boardId + '/local-data-key';
  const views = { purpose: 'table-views' };
  const outbox = draftScope => ({ purpose: 'outbox', draftScope });
  const h = await protectedSharingFixture(t, { async beforeEnforcement({ f, call, post, owner, board }) {
    const current = await call(owner, endpoint(board.id), { method: 'POST', body: views });
    assert.equal(current.status, 200);
    assert.deepEqual(current.data, { mode: 'account' });
    legacyPasswordKey = (await call(owner, '/api/auth/draft-key', { method: 'POST' })).data.key;
    assert.equal(typeof legacyPasswordKey, 'string');

    ({ board: personal } = await post(owner, '/api/boards', { name: 'Tableau personnel de recette' }));
    const { organization } = await post(owner, '/api/organizations', { name: 'Autre organisation de recette' });
    const { space } = await post(owner, '/api/organizations/' + organization.id + '/spaces', { name: 'Autre espace' });
    ({ board: otherPlacement } = await post(owner, '/api/boards', { name: 'Tableau autre organisation', spaceId: space.id }));
    f.executeFixtureSql(organizationSsoPolicySchema);
    f.executeFixtureSql('INSERT INTO organization_sso_policies'
      + ' (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds) VALUES (?, 1, ?, ?, ?, ?)',
    organization.id, issuer, organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }), owner.authTime, 120);
  } });
  const { f, board, organization, boardPath, passwordOwner, outsider } = h;
  let owner = h.owner;
  const local = (actor, target, body, options = {}) => h.call(actor, endpoint(target.id), { method: 'POST', body, ...options });
  async function getKey(actor, target, body, organizationId) {
    const response = await local(actor, target, body);
    assert.equal(response.status, 200, response.data?.code);
    assert.equal(response.cache, 'no-store');
    const material = response.data;
    const { key, keyId, leaseMs, ...context } = material;
    assert.deepEqual(context, { mode: 'sso', userId: actor.id, boardId: target.id, organizationId, ...body });
    assert.match(keyId, /^[0-9a-f-]{36}$/u);
    assert.match(key, /^[A-Za-z0-9_-]{43}$/u);
    assert.equal(Buffer.from(key, 'base64url').length, 32);
    assert.ok(Number.isSafeInteger(leaseMs) && leaseMs > 0 && leaseMs <= 120_000);
    return material;
  }
  const sameKey = (left, right) => left.key === right.key && left.keyId === right.keyId;
  const distinctKey = (left, right) => left.key !== right.key && left.keyId !== right.keyId;
  const count = () => f.readFixtureSql('SELECT count(*) AS count FROM board_local_data_keys').count;

  const scope = (await h.call(owner, boardPath)).data.draftScope;
  assert.ok(scope);
  const scopeOther = (await h.call(owner, '/api/boards/' + otherPlacement.id)).data.draftScope;
  const scopePersonal = (await h.call(passwordOwner, '/api/boards/' + personal.id)).data.draftScope;

  for (const body of [views, outbox(scope)]) expectPrivateDenial(await local(passwordOwner, board, body), 403, 'organization_sso_required');
  expectPrivateDenial(await local(outsider, board, views), 404, 'board_not_found');
  expectPrivateDenial(await local(owner, board, views, { accountId: undefined }), 403, 'board_local_data_account_changed');
  expectPrivateDenial(await local(owner, board, views, { accountId: [owner.id, owner.id] }), 403, 'board_local_data_account_changed');
  expectPrivateDenial(await local(owner, otherPlacement, outbox(scope)), 403, 'write_scope_changed');
  for (const body of [views, outbox(scopePersonal)]) {
    assert.deepEqual((await local(passwordOwner, personal, body)).data, { mode: 'account' });
  }
  assert.equal(count(), 0);
  assert.ok((await h.call(passwordOwner, '/api/auth/draft-key', { method: 'POST' })).data.key === legacyPasswordKey);

  const first = await Promise.all([getKey(owner, board, outbox(scope), organization.id), getKey(owner, board, outbox(scope), organization.id)]);
  assert.ok(sameKey(first[0], first[1]));
  const ownerViews = await getKey(owner, board, views, organization.id);
  assert.ok(distinctKey(first[0], ownerViews));
  assert.ok(first[0].key !== legacyPasswordKey && ownerViews.key !== legacyPasswordKey);
  const otherOutbox = await getKey(owner, otherPlacement, outbox(scopeOther), otherPlacement.organizationId);
  assert.ok(distinctKey(first[0], otherOutbox));

  const viewer = await h.verifyInvitee();
  await h.post(viewer, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  await h.post(viewer, '/api/invites/redeem', { token: await h.boardInvite('viewer') }, 200);
  expectPrivateDenial(await local(viewer, board, outbox(scope)), 403, 'forbidden');
  const viewerViews = await getKey(viewer, board, views, organization.id);
  assert.ok(distinctKey(ownerViews, viewerViews));
  assert.equal(count(), 4);

  const catalogPath = '/api/organizations/' + organization.id + '/classification';
  const restrictedCatalog = { ...ssoCatalogFixture, labels: ssoCatalogFixture.labels.map(label =>
    label.id === ssoCatalogFixture.defaultId ? { ...label, restrictReplication: true } : label) };
  const draft = await h.call(owner, catalogPath, { method: 'PUT', body: { expectedVersion: 0, catalog: restrictedCatalog } });
  assert.equal(draft.status, 200);
  await h.post(owner, catalogPath + '/publish', { expectedVersion: draft.data.state.version }, 200);
  const classificationPath = boardPath + '/classification';
  const { data: { classification } } = await h.call(owner, classificationPath);
  const assigned = await h.call(owner, classificationPath, { method: 'PUT', body: { expectedVersion: classification.version,
    catalogVersion: classification.catalogVersion, labelId: restrictedCatalog.defaultId, draftScope: scope } });
  assert.equal(assigned.status, 200);
  expectPrivateDenial(await local(viewer, board, views), 403, 'board_replication_restricted');
  assert.ok(sameKey(ownerViews, await getKey(owner, board, views, organization.id)));
  assert.equal(count(), 4);

  const revoked = await local(owner, otherPlacement, views, { beforeBody() {
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  } });
  expectPrivateDenial(revoked, 403, 'organization_sso_required');
  expectPrivateDenial(await local(owner, board, outbox(scope)), 403, 'organization_sso_required');
  assert.equal(count(), 4);
  owner = await h.verify(owner);
  assert.ok(sameKey(first[0], await getKey(owner, board, outbox(scope), organization.id)));

  f.executeFixtureSql('DELETE FROM board_draft_scopes WHERE board_id = ? AND user_id = ?', board.id, owner.id);
  assert.equal(count(), 3);
  const replacedScope = randomUUID();
  f.executeFixtureSql('INSERT INTO board_draft_scopes (board_id, user_id, draft_scope) VALUES (?, ?, ?)', board.id, owner.id, replacedScope);
  expectPrivateDenial(await local(owner, board, outbox(scope)), 403, 'write_scope_changed');
  assert.ok(distinctKey(first[0], await getKey(owner, board, outbox(replacedScope), organization.id)));
  assert.equal(count(), 4);

  await f.restart(undefined, undefined, true);
  assert.ok(sameKey(ownerViews, await getKey(owner, board, views, organization.id)));
  const expired = await local(owner, otherPlacement, views, { beforeBody() {
    f.advance((owner.authTime + h.maxAge) * 1000 - f.now());
  } });
  expectPrivateDenial(expired, 403, 'organization_sso_required');
  assert.equal(count(), 4);

  await f.restart(undefined, () => f.executeFixtureSql('UPDATE organization_sso_policies SET enforced = 0 WHERE organization_id = ?', organization.id), true);
  expectPrivateDenial(await local(passwordOwner, board, views), 403, 'organization_sso_required');
  assert.deepEqual((await local(passwordOwner, personal, views)).data, { mode: 'account' });
  assert.equal(count(), 4);
});

const ssoCatalogFixture = { defaultId: 'internal', labels: [
  { id: 'internal', name: 'Interne', color: 'teal', description: '', guidelineUrl: null },
  { id: 'review', name: 'À vérifier', color: 'amber', description: '', guidelineUrl: null },
] };

test('protected audit and classification stay within the verified role and organization', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { owner, passwordOwner, outsider, organizationPath, boardPath } = h;
  const member = await h.verifyInvitee();
  await h.post(member, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  const spaceDefault = `/api/spaces/${h.board.spaceId}/classification-default`;
  const roster = `/api/spaces/${h.board.spaceId}/members/${member.id}`;
  assert.equal((await h.call(owner, roster, { method: 'PUT', body: { role: 'editor' } })).status, 200);
  const audit = `${organizationPath}/audit?type=board.created`;
  const exportPath = `${organizationPath}/audit/export?type=board.created`;
  const catalog = `${organizationPath}/classification`;
  const boardClass = `${boardPath}/classification`;
  const { data: { draftScope } } = await h.call(owner, boardPath);
  assert.ok(draftScope);

  for (const [path, options] of [[audit, {}], [exportPath, {}], [catalog, {}], [`${catalog}/impact?version=0`, {}],
    [`${catalog}/automation`, {}], [`${catalog}/automation-impact?version=0`, {}], [spaceDefault, {}], [boardClass, {}],
    [catalog, { method: 'PUT', body: { expectedVersion: 0, catalog: ssoCatalogFixture } }],
    [`${catalog}/publish`, { method: 'POST', body: { expectedVersion: 0 } }],
    [`${catalog}/draft`, { method: 'DELETE', body: { expectedVersion: 0 } }],
    [`${catalog}/automation`, { method: 'PUT', body: { expectedVersion: 0, enabled: true } }],
    [spaceDefault, { method: 'PUT', body: { expectedVersion: 0, catalogVersion: 0, labelId: null } }],
    [boardClass, { method: 'PUT', body: { expectedVersion: 0, catalogVersion: 0, labelId: null, draftScope } }],
  ]) expectPrivateDenial(await h.call(passwordOwner, path, options), 403, 'organization_sso_required');
  for (const [path, code] of [[audit, 'organization_not_found'], [exportPath, 'organization_not_found'],
    [catalog, 'organization_not_found'], [spaceDefault, 'space_not_found'], [boardClass, 'board_not_found']]) {
    expectPrivateDenial(await h.call(outsider, path), 404, code);
  }
  for (const path of [audit, exportPath, catalog, spaceDefault]) expectPrivateDenial(await h.call(member, path), 403, 'forbidden');
  expectPrivateDenial(await h.call(owner, audit, { accountId: undefined }), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(owner, audit, { accountId: [owner.id, owner.id] }), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(owner, exportPath, { accountId: member.id }), 403, 'audit_account_changed');
  expectPrivateDenial(await h.call(owner, boardClass, { accountId: member.id }), 403, 'classification_account_changed');
  const downloaded = await h.call(owner, exportPath, { binary: true });
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.cache, 'no-store');
  assert.equal(downloaded.headers['content-type'], 'text/csv; charset=utf-8');
  assert.match(downloaded.bytes.toString('utf8'), /board\.created/u);
  assert.equal(downloaded.bytes.includes(Buffer.from(h.board.name)), false);
  const events = (await h.call(owner, audit)).data.events;
  assert.equal(events.length, 1);
  assert.equal(events[0].boardId, h.board.id);
  assert.equal((await h.call(owner, catalog)).data.state.version, 0);
  assert.equal((await h.call(owner, `${catalog}/automation`)).data.automation.version, 0);
  assert.equal((await h.call(owner, spaceDefault)).data.classification.overrideId, null);
  assert.equal((await h.call(member, boardClass)).data.classification.labelId, null);
  expectPrivateDenial(await h.call(owner, boardClass, {
    method: 'PUT', body: { expectedVersion: 0, catalogVersion: 0, labelId: null, draftScope: randomUUID() },
  }), 403, 'write_scope_changed');
});

test('protected publication and space defaults recheck the account proof after accepting HTTP request headers', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, organizationPath } = h;
  let owner = h.owner;
  const catalog = `${organizationPath}/classification`;
  const publishPath = `${catalog}/publish`;
  const space = `/api/spaces/${h.board.spaceId}/classification-default`;
  const audit = `${organizationPath}/audit`;
  const saved = await h.call(owner, catalog, { method: 'PUT', body: { expectedVersion: 0, catalog: ssoCatalogFixture } });
  assert.equal(saved.status, 200, saved.data?.code);
  const draft = saved.data.state;
  const baseline = (await h.call(owner, audit)).data;
  const expired = await h.call(owner, publishPath, { method: 'POST', body: { expectedVersion: draft.version }, beforeBody() {
    f.advance((owner.authTime + h.maxAge) * 1000 - f.now());
  } });
  expectPrivateDenial(expired, 403, 'organization_sso_required');
  owner = await h.verify(owner);
  assert.deepEqual((await h.call(owner, catalog)).data.state, draft);
  assert.deepEqual((await h.call(owner, audit)).data, baseline);
  const published = await h.post(owner, publishPath, { expectedVersion: draft.version }, 200);
  assert.ok(published.state.publishedVersion > 0);
  const initialDefault = (await h.call(owner, space)).data.classification;
  const newBaseline = (await h.call(owner, audit)).data;
  const input = { expectedVersion: initialDefault.version, catalogVersion: initialDefault.catalogVersion, labelId: 'review' };
  const stale = await h.call(owner, space, { method: 'PUT', body: input, beforeBody() {
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  } });
  expectPrivateDenial(stale, 403, 'organization_sso_required');
  owner = await h.verify(owner);
  assert.deepEqual((await h.call(owner, space)).data.classification, initialDefault);
  assert.deepEqual((await h.call(owner, audit)).data, newBaseline);
  const changed = await h.call(owner, space, { method: 'PUT', body: input });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.classification.overrideId, 'review');
  assert.equal(changed.data.classification.version, initialDefault.version + 1);
  const recorded = (await h.call(owner, `${audit}?type=space.classification.default_changed`)).data.events;
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].spaceId, h.board.spaceId);
});

test('a linked consultation layout rechecks SSO after reading its bounded publication body', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, boardPath, owner, passwordOwner } = h;
  const live = await contributionSocket(h, owner);
  const { draftScope } = live.snapshot;
  async function send(operation) {
    const op = { id: randomUUID(), ...operation };
    live.socket.send(JSON.stringify({ type: 'op', op, draftScope }));
    return live.waitForFrame(frame => frame.type === 'op' && frame.op?.id === op.id);
  }
  const fields = [{ id: randomUUID(), kind: 'text' }];
  const text = serializeTableText([['Étape'], ['Valeur de recette']]);
  const object = { id: randomUUID(), type: 'table', x: 30, y: 30, w: 400, h: 200, text };
  const { revision: generation } = await send({ kind: 'create', object });
  await send({ kind: 'update', objectId: object.id, expectedText: text, expectedTableFields: { generation, fields: null },
    patch: { text, tableFields: fields } });
  const copy = randomUUID();
  await h.post(owner, boardPath + '/synced-copies', { id: copy, sourceBoardId: h.board.id,
    sourceObjectId: object.id, draftScope, x: 200, y: 200 });
  const endpoint = boardPath + '/synced-copies/' + copy;
  const headers = { 'X-Canevif-Table-Presentation': '1', 'X-Canevif-Table-Relations': '1' };
  const visible = await h.call(owner, endpoint + '?view=table', { extraHeaders: headers });
  assert.equal(visible.status, 200);
  const { copyGeneration, sourceGeneration, tag } = visible.data.table.savedPresentation;
  assert.equal(sourceGeneration, generation);
  const body = { copyGeneration, sourceGeneration, expectedTag: tag, draftScope,
    presentation: { mode: 'kanban', title: fields[0].id, group: fields[0].id } };
  const path = endpoint + '?view=table-presentation';
  expectPrivateDenial(await h.call(passwordOwner, path, { method: 'PUT', body }), 403, 'organization_sso_required');
  const late = await h.call(owner, path, { method: 'PUT', body, beforeBody: () => {
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  } });
  expectPrivateDenial(late, 403, 'organization_sso_required');
  const renewed = await h.verify(owner);
  assert.deepEqual((await h.call(renewed, endpoint + '?view=table', { extraHeaders: headers })).data.table.savedPresentation,
    visible.data.table.savedPresentation);
  const saved = await h.call(renewed, path, { method: 'PUT', body, binary: true });
  assert.equal(saved.status, 200);
  assert.deepEqual(JSON.parse(saved.bytes.toString('utf8')).savedPresentation.presentation, body.presentation);
  assert.ok(Number(saved.headers['x-canevif-view-lease-ms']) > 0);
});

test('linked copies enforce proof before projection, navigation and writes and invalidate live access', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const [unverifiedOwner, unverifiedEditor] = await Promise.all(['ProprietaireCopiesSSO', 'EditeurCopiesSSO'].map(f.register));
  async function verify(actor, subject) {
    await linkVerificationAccount(f, actor, subject);
    const authTime = Math.floor(f.now() / 1000);
    const { callback, flow } = await stageVerification(f, actor, subject, { claims: { auth_time: authTime } });
    assert.equal(callback.location, verificationLanding);
    const completed = await verificationPost(f, completeVerificationPath, actor, { cookie: verificationCookies(actor.cookie, flow) });
    assert.equal(completed.status, 200);
    const cookie = appCookie(completed.cookies);
    assert.ok(cookie);
    return { ...actor, cookie, authTime };
  }
  const owner = await verify(unverifiedOwner, 'Linked-Owner');
  const editor = await verify(unverifiedEditor, 'Linked-Editor');
  const login = await f.callPost('/api/auth/login', { email: editor.email, password });
  assert.equal(login.status, 200);
  const passwordEditor = { ...editor, cookie: appCookie(login.cookies) };
  assert.ok(passwordEditor.cookie);

  async function call(actor, path, options = {}) {
    const response = await f.call(path, { cookie: actor.cookie, accountId: actor.id, ...options, binary: true });
    return { ...response, data: response.bytes.length ? JSON.parse(response.bytes.toString('utf8')) : null };
  }
  async function post(actor, path, body, status = 201) {
    const response = await call(actor, path, { method: 'POST', body });
    assert.equal(response.status, status, response.data?.code);
    return response.data;
  }
  const { organization } = await post(owner, '/api/organizations', { name: 'Copies protégées' });
  const organizationPath = '/api/organizations/' + organization.id;
  const { space } = await post(owner, organizationPath + '/spaces', { name: 'Espace représenté' });
  async function board(name) {
    const response = await post(owner, '/api/boards', { name, spaceId: space.id });
    const id = response.board.id;
    return { id, path: '/api/boards/' + id };
  }
  const source = await board('Source privée');
  const target = await board('Destination principale');
  const sibling = await board('Destination voisine');
  const invitation = await post(owner, organizationPath + '/invites', {});
  await post(editor, '/api/organization-invites/redeem', { token: invitation.token }, 200);
  async function grant(location) {
    const { token } = await post(owner, location.path + '/invite', { role: 'editor' });
    await post(editor, '/api/invites/redeem', { token }, 200);
  }
  async function revoke(location) {
    const deleted = await call(owner, location.path + '/share?email=' + encodeURIComponent(editor.email), { method: 'DELETE' });
    assert.equal(deleted.status, 200);
  }
  for (const location of [source, target, sibling]) await grant(location);

  async function open(location, actor) {
    const socket = f.live(location.id, actor.cookie, [actor.id]);
    const events = new EventEmitter();
    const frames = [];
    socket.on('message', raw => {
      frames.push(JSON.parse(raw.toString()));
      events.emit('frame');
    });
    async function wait(predicate, start = 0) {
      const signal = AbortSignal.timeout(4_000);
      while (true) {
        const next = frames.slice(start).find(predicate);
        if (next) return next;
        await once(events, 'frame', { signal });
      }
    }
    await once(socket, 'open', { signal: AbortSignal.timeout(4_000) });
    const snapshot = await wait(message => message.type === 'snapshot');
    return { socket, snapshot, wait, frames };
  }
  const firstSource = await open(source, owner);
  async function write(live, body) {
    const op = { id: randomUUID(), ...body };
    live.socket.send(JSON.stringify({ type: 'op', draftScope: live.snapshot.draftScope, op }));
    const reply = await live.wait(frame => frame.op?.id === op.id || frame.operations?.some(entry => entry.op.id === op.id));
    assert.ok(reply);
  }
  const layout = { x: 25, y: 30, w: 230, h: 130 };
  const note = { id: randomUUID(), type: 'sticky', text: 'Contenu croisé protégé', ...layout };
  const card = { id: randomUUID(), type: 'card', text: 'Carte intratableau protégée', ...layout };
  const mirror = { id: randomUUID(), type: 'card', cardMirrorOf: card.id, ...layout, x: 450 };
  const protectedTable = { id: randomUUID(), type: 'table', text: serializeTableText([['Étape'], ['Source']]), ...layout };
  for (const object of [note, card, mirror, protectedTable]) await write(firstSource, { kind: 'create', object });
  firstSource.socket.close();
  async function copy(location, object = note) {
    const snapshot = await call(owner, location.path);
    assert.equal(snapshot.status, 200);
    const body = { id: randomUUID(), draftScope: snapshot.data.draftScope, sourceBoardId: source.id, sourceObjectId: object.id, x: 7, y: 10 };
    await post(owner, location.path + '/synced-copies', body);
    return body;
  }
  const copyTarget = await copy(target);
  const copySibling = await copy(sibling);
  const tableTarget = await copy(target, protectedTable);
  const maxAge = 120;
  await f.restart(undefined, () => {
    f.executeFixtureSql(organizationSsoPolicySchema);
    f.executeFixtureSql(`INSERT INTO organization_sso_policies
      (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
      VALUES (?, 1, ?, ?, ?, ?)`, organization.id, issuer,
    organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }), owner.authTime, maxAge);
  }, true);

  const expectedLease = actor => (actor.authTime + maxAge) * 1000 - f.now();
  const project = (actor, location, etag) => call(actor, location.path + '/synced-copies', { extraHeaders: {
    'X-Canevif-Projection': 'compact', ...(etag && { 'If-None-Match': etag }),
  } });
  const locate = (actor, location, object) => call(actor, location.path + '/synced-copies/' + object);
  function denied(response, status = 403, code = 'organization_sso_required') {
    assertVerificationDenied(response, status, code);
    for (const header of ['etag', 'x-canevif-view-lease-ms']) assert.equal(response.headers[header], undefined);
    assert.equal(response.cache, 'no-store');
    assert.deepEqual(Object.keys(response.data).sort(), ['code', 'message']);
  }
  const active = await project(editor, target);
  assert.equal(active.status, 200);
  assert.deepEqual(active.data.copies, [{ id: copyTarget.id, material: 0 }, { id: tableTarget.id, material: 1 }]);
  assert.equal(active.data.materials[0].content.text, note.text);
  assert.equal(active.headers['x-canevif-view-lease-ms'], String(expectedLease(editor)));
  const etag = active.headers.etag;
  assert.ok(etag);
  const conditional = await project(editor, target, etag);
  assert.equal(conditional.status, 304);
  assert.equal(conditional.headers['x-canevif-view-lease-ms'], active.headers['x-canevif-view-lease-ms']);
  assert.equal(conditional.bytes.length, 0);
  const locations = await locate(editor, target, copyTarget.id);
  assert.equal(locations.status, 200);
  assert.equal(locations.data.navigation.original.boardId, source.id);
  assert.ok(locations.data.navigation.copies.some(item => item.boardId === sibling.id));
  assert.equal(locations.headers['x-canevif-view-lease-ms'], String(expectedLease(editor)));
  denied(await call(passwordEditor, source.path));
  denied(await project(passwordEditor, target, etag));
  denied(await locate(passwordEditor, target, copyTarget.id));
  const { draftScope: editorScope } = (await call(editor, target.path)).data;
  assert.ok(editorScope);
  const tablePath = target.path + '/synced-copies/' + tableTarget.id + '?view=table';
  const initialTable = await call(editor, tablePath);
  assert.equal(initialTable.status, 200);
  assert.equal(initialTable.headers['x-canevif-view-lease-ms'], String(expectedLease(editor)));
  assert.equal(initialTable.data.table.text, protectedTable.text);
  assert.equal(initialTable.data.table.adjustable, true);
  const edit = { id: randomUUID(), draftScope: editorScope, expectedText: protectedTable.text,
    expectedTableFields: initialTable.data.table.columnFields, text: serializeTableText([['Étape'], ['Confirmée']]) };
  const writeTable = (actor, body = edit) => call(actor, tablePath, { method: 'PATCH', body });
  const sourceBefore = (await call(editor, source.path)).data.revision;
  const targetBefore = (await call(editor, target.path)).data.revision;
  denied(await call(passwordEditor, tablePath));
  denied(await writeTable(passwordEditor));
  assert.equal((await call(editor, source.path)).data.revision, sourceBefore);
  const publishedTable = await writeTable(editor);
  assert.equal(publishedTable.status, 200);
  assert.equal(publishedTable.headers['x-canevif-view-lease-ms'], String(expectedLease(editor)));
  assert.equal(publishedTable.data.table.text, edit.text);
  assert.equal(publishedTable.data.revision, sourceBefore + 1);
  assert.deepEqual((await writeTable(editor)).data, publishedTable.data);
  denied(await writeTable(passwordEditor));
  assert.equal((await call(editor, source.path)).data.revision, sourceBefore + 1);
  assert.equal((await call(editor, target.path)).data.revision, targetBefore);
  denied(await call(passwordEditor, target.path + '/synced-copies', {
    method: 'POST', body: { ...copyTarget, id: randomUUID(), draftScope: editorScope },
  }));
  const count = () => f.readFixtureSql('SELECT count(*) AS total FROM board_synced_copies').total;
  assert.equal(count(), 3);
  const ownerLogin = await f.callPost('/api/auth/login', { email: owner.email, password });
  assert.equal(ownerLogin.status, 200);
  const ownerPasswordCookie = appCookie(ownerLogin.cookies);
  assert.ok(ownerPasswordCookie);
  denied(await call({ ...owner, cookie: ownerPasswordCookie }, target.path + '/synced-copies', { method: 'POST', body: copyTarget }));
  assert.equal((await post(owner, target.path + '/synced-copies', copyTarget, 200)).copyId, copyTarget.id);
  assert.equal(count(), 3);

  const subscribedTarget = await open(target, editor);
  const originalOwner = await open(source, owner);
  assert.ok(originalOwner.snapshot.objects.some(item => item.cardMirrorOf === card.id));
  const copyInvalidation = frame => frame.type === 'synced-copies-invalidated';
  const from = subscribedTarget.frames.length;
  await revoke(source);
  assert.deepEqual(await subscribedTarget.wait(copyInvalidation, from), { type: 'synced-copies-invalidated' });
  const neutral = await project(editor, target, etag);
  assert.equal(neutral.status, 200);
  assert.notEqual(neutral.headers.etag, etag);
  assert.deepEqual(neutral.data, { copies: [{ id: copyTarget.id }, { id: tableTarget.id }], materials: [] });
  assert.equal(subscribedTarget.socket.readyState, WebSocket.OPEN);
  denied(await locate(editor, target, copyTarget.id), 404, 'synced_copy_source_unavailable');
  denied(await call(editor, tablePath), 404, 'synced_copy_source_unavailable');
  denied(await writeTable(editor), 404, 'synced_copy_source_unavailable');
  assert.equal((await call(owner, source.path)).data.revision, sourceBefore + 1);
  await grant(source);

  const subscribedSource = await open(source, editor);
  const subscribedSibling = await open(sibling, editor);
  const sourceFrames = subscribedSource.frames.length;
  const siblingFrames = subscribedSibling.frames.length;
  const removedTarget = once(subscribedTarget.socket, 'close', { signal: AbortSignal.timeout(4_000) });
  await revoke(target);
  assert.deepEqual(await subscribedSource.wait(copyInvalidation, sourceFrames), { type: 'synced-copies-invalidated' });
  assert.deepEqual(await subscribedSibling.wait(copyInvalidation, siblingFrames), { type: 'synced-copies-invalidated' });
  assert.equal((await removedTarget)[1].toString(), 'Access revoked');
  const retained = await locate(editor, sibling, copySibling.id);
  assert.equal(retained.status, 200);
  assert.ok(!retained.data.navigation.copies.some(item => item.boardId === target.id));
  denied(await project(editor, target), 404, 'board_not_found');

  const editorSession = (await accountSessions(f, passwordEditor.cookie)).find(item => item.authMethod === 'oidc');
  assert.ok(editorSession);
  const closed = [subscribedSource, subscribedSibling].map(({ socket }) => once(socket, 'close', { signal: AbortSignal.timeout(4_000) }));
  const ended = await call(passwordEditor, '/api/auth/sessions/' + editorSession.id, { method: 'DELETE' });
  assert.equal(ended.status, 200);
  for (const result of await Promise.all(closed)) assert.equal(result[1].toString(), 'Session ended');
  denied(await project(editor, sibling), 401, 'unauthorized');

  const ownerTarget = await open(target, owner);
  const ownerProjection = await project(owner, target);
  const ownerTable = await call(owner, tablePath);
  assert.equal(ownerProjection.status, 200);
  assert.equal(ownerTable.data.table.text, edit.text);
  const pendingExpiry = [originalOwner, ownerTarget].map(({ socket }) => once(socket, 'close', { signal: AbortSignal.timeout(4_000) }));
  f.advance(expectedLease(owner));
  denied(await project(owner, target, ownerProjection.headers.etag));
  denied(await locate(owner, target, copyTarget.id));
  denied(await call(owner, tablePath));
  denied(await writeTable(owner, { ...edit, id: randomUUID(), draftScope: ownerTarget.snapshot.draftScope }));
  for (const { socket } of [originalOwner, ownerTarget]) socket.send(JSON.stringify({ type: 'presence', active: false }));
  for (const result of await Promise.all(pendingExpiry)) assert.equal(result[1].toString(), 'Organization verification required');
  assert.equal(count(), 3);
});

test('SSO protects board covers and view settings before reading or publishing them', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, boardPath, call } = h;
  const { owner, passwordOwner } = h;
  const { draftScope, revision } = (await call(owner, boardPath)).data;
  const coverPath = boardPath + '/cover';
  const appearance = boardPath + '/appearance';
  const startView = boardPath + '/start-view';
  const presentation = boardPath + '/presentation-sequence';
  const timeline = boardPath + '/timeline-milestones';
  const image = boardCoverJpeg();
  const show = { x: 28, y: 17, zoom: 1.25 };
  const chapter = { id: randomUUID(), date: '2026-11-30', title: 'Jalon privé', color: 'teal' };
  const put = (actor, path, body, options = {}) => call(actor, path, { method: 'PUT', body, ...options });
  const patch = (actor, path, body, options = {}) => call(actor, path, { method: 'PATCH', body, ...options });
  const cover = await put(owner, coverPath, { expectedTag: null, draftScope, image: image.toString('base64') });
  assert.equal(cover.status, 200);
  assert.ok(cover.data.cover.tag);
  assert.equal((await patch(owner, appearance, { background: 'mint', draftScope })).status, 200);
  assert.deepEqual((await put(owner, startView, show)).data, { startView: show });
  assert.equal((await put(owner, timeline, { expectedVersion: 0, draftScope, milestones: [chapter] })).status, 200);
  for (const path of [appearance, presentation, timeline]) assert.equal((await call(owner, path)).status, 200);
  const { sequence } = (await call(owner, presentation)).data;
  const loaded = await f.call(coverPath, { cookie: owner.cookie, binary: true });
  assert.equal(loaded.status, 200);
  assert.equal(loaded.headers['content-type'], 'image/jpeg');
  assert.deepEqual(loaded.bytes, image);

  for (const path of [coverPath, appearance, presentation, timeline]) {
    expectPrivateDenial(await call(passwordOwner, path), 403, 'organization_sso_required');
  }
  const deniedHead = await call(passwordOwner, coverPath, { method: 'HEAD', binary: true });
  assert.equal(deniedHead.status, 403);
  assert.equal(deniedHead.bytes.length, 0);
  assert.match(deniedHead.headers['content-type'], /^application\/json/u);
  expectPrivateDenial(await call(h.outsider, coverPath), 404, 'board_not_found');
  expectPrivateDenial(await put(passwordOwner, coverPath, { expectedTag: cover.data.cover.tag, draftScope, image: null }),
    403, 'organization_sso_required');
  expectPrivateDenial(await call(passwordOwner, startView, { method: 'DELETE' }), 403, 'organization_sso_required');
  expectPrivateDenial(await patch(passwordOwner, presentation, { expectedVersion: sequence.version, draftScope, frames: sequence.frames }),
    403, 'organization_sso_required');
  expectPrivateDenial(await put(passwordOwner, timeline, { expectedVersion: 1, draftScope, milestones: [] }),
    403, 'organization_sso_required');

  const expired = await patch(owner, appearance, { background: 'night', draftScope }, { beforeBody() {
    f.advance((owner.authTime + h.maxAge) * 1000 - f.now());
  } });
  expectPrivateDenial(expired, 403, 'organization_sso_required');
  const refreshed = await h.verify(owner);
  assert.deepEqual((await call(refreshed, appearance)).data, { background: 'mint' });
  assert.deepEqual((await call(refreshed, timeline)).data, { version: 1, milestones: [chapter] });
  assert.deepEqual((await call(refreshed, presentation)).data, { sequence });
  const reopened = (await call(refreshed, boardPath)).data;
  assert.equal(reopened.revision, revision);
  assert.deepEqual(reopened.startView, show);
  assert.deepEqual((await f.call(coverPath, { cookie: refreshed.cookie, binary: true })).bytes, image);
});

test('SSO guards discovery administration and discards a manual worker result after losing proof', { timeout: 20_000 }, async t => {
  const workerResult = { version: 1, matchedRules: 1, matchedObjects: 3 };
  let heldScan;
  let scans = 0;
  const h = await protectedSharingFixture(t, {
    extras: () => ({ discoveryScheduleOptions: { executor: {
      async scan(boardId, organizationId) {
        scans++;
        if (heldScan) {
          heldScan.started.resolve({ boardId, organizationId });
          await heldScan.publish.promise;
        }
        return workerResult;
      },
      close: () => heldScan?.publish.resolve(),
    } } }),
  });
  const { f, owner, passwordOwner, outsider, organizationPath, boardPath } = h;
  const admin = organizationPath + '/data-discovery';
  const scanPath = boardPath + '/data-discovery';
  const { draftScope } = (await h.call(owner, boardPath)).data;
  const latest = { extraHeaders: { 'X-Canevif-Draft-Scope': draftScope } };
  const prepare = { method: 'PUT', body: { expectedVersion: 0, rules: [
    { id: 'ssotest', name: 'Règle synthétique', phrases: ['Projet de test'], objectTypes: [] },
  ] } };
  const schedule = { method: 'PUT', body: { expectedVersion: 0, enabled: true } };
  const scan = { method: 'POST', body: { draftScope } };
  for (const [path, options] of [[admin, {}], [admin, prepare], [admin + '/report', {}],
    [admin + '/schedule', {}], [admin + '/schedule', schedule], [scanPath, latest], [scanPath, scan]]) {
    expectPrivateDenial(await h.call(passwordOwner, path, options), 403, 'organization_sso_required');
  }
  expectPrivateDenial(await h.call(outsider, admin), 404, 'organization_not_found');
  expectPrivateDenial(await h.call(outsider, scanPath, latest), 404, 'board_not_found');
  expectPrivateDenial(await h.call(owner, admin, { accountId: [owner.id, owner.id] }), 403, 'discovery_account_changed');
  const member = await h.verifyInvitee();
  await h.post(member, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  expectPrivateDenial(await h.call(member, admin), 403, 'forbidden');
  assert.equal(scans, 0);
  assert.deepEqual((await h.call(owner, admin)).data.discovery, { version: 0, rules: [] });
  assert.equal((await h.call(owner, admin + '/schedule')).data.schedule.enabled, false);
  assert.equal((await h.call(owner, admin, prepare)).data.discovery.version, 1);
  assert.equal((await h.call(owner, admin + '/report')).status, 200);
  assert.deepEqual((await h.call(owner, scanPath, latest)).data, { scheduled: null });
  assert.deepEqual((await h.call(owner, scanPath, scan)).data, { result: workerResult });

  async function finishScan(actor, revokeAuthorization) {
    const started = Promise.withResolvers();
    const publish = Promise.withResolvers();
    heldScan = { started, publish };
    const pending = h.call(actor, scanPath, { ...scan, signal: AbortSignal.timeout(3_000) });
    const admission = await Promise.race([started.promise, pending]);
    try {
      assert.deepEqual(admission, { boardId: h.board.id, organizationId: h.organization.id });
      revokeAuthorization();
    } finally { publish.resolve(); }
    return await pending;
  }

  expectPrivateDenial(await finishScan(owner, () => f.advance((h.maxAge + 1) * 1000)), 403, 'organization_sso_required');
  let fresh = await h.verify(owner);
  expectPrivateDenial(await finishScan(fresh, () => {
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(fresh.cookie));
  }), 403, 'organization_sso_required');
  fresh = await h.verify(fresh);
  expectPrivateDenial(await finishScan(fresh, () => {
    f.executeFixtureSql('UPDATE organization_sso_policies SET version = version + 1 WHERE organization_id = ?', h.organization.id);
  }), 409, 'discovery_sso_policy_changed');
  assert.equal(scans, 4);
});

test('an enforced SSO policy retires old organization read grants and leaves personal grants working', { timeout: 20_000 }, async t => {
  const body = { label: 'Délégation synthétique', lifetime: '1h' };
  const issue = { method: 'POST', body };
  let previous;
  let revocable;
  let personal;
  let personalGrant;
  const h = await protectedSharingFixture(t, {
    async beforeEnforcement({ call, post, f, owner, boardPath, board }) {
      previous = await post(owner, boardPath + '/read-grants', body);
      revocable = await post(owner, boardPath + '/read-grants', body);
      personal = (await post(owner, '/api/boards', { name: 'Tableau personnel de recette' })).board;
      personalGrant = await post(owner, '/api/boards/' + personal.id + '/read-grants', body);
      assert.equal((await f.call('/api/v1/boards/' + board.id, { authorization: 'Bearer ' + previous.token })).status, 200);
      assert.equal((await call(owner, boardPath + '/read-grants')).data.grants.length, 2);
    },
  });
  const { f, board, boardPath, owner, passwordOwner, outsider, organization } = h;
  const grants = boardPath + '/read-grants';
  const revoke = { method: 'DELETE' };
  const delegated = (token, path = '') => f.call('/api/v1/boards' + path, { authorization: 'Bearer ' + token });
  for (const [path, options] of [[grants, {}], [grants, issue], [grants + '/' + revocable.grant.id, revoke]]) {
    expectPrivateDenial(await h.call(passwordOwner, path, options), 403, 'organization_sso_required');
  }
  expectPrivateDenial(await h.call(outsider, grants), 404, 'board_not_found');
  assert.deepEqual((await h.call(owner, grants)).data, { grants: [] });
  expectPrivateDenial(await h.call(owner, grants, issue), 403, 'board_read_grant_sso_restricted');
  assert.deepEqual((await h.call(owner, grants + '/' + revocable.grant.id, revoke)).data, { revoked: true });
  for (const path of ['', '/' + board.id, '/' + board.id + '/items', '/' + board.id + '/items/' + randomUUID(), '/' + board.id + '/changes']) {
    expectPrivateDenial(await delegated(previous.token, path), 401, 'read_grant_invalid');
  }
  assert.equal((await delegated(personalGrant.token, '/' + personal.id)).data.board.id, personal.id);
  assert.equal((await h.call(passwordOwner, '/api/boards/' + personal.id + '/read-grants')).data.grants.length, 1);
  assert.equal(f.readFixtureSql('SELECT count(*) AS total FROM board_read_grants WHERE board_id = ?', board.id).total, 1);

  await f.restart(undefined, () => f.executeFixtureSql(
    'UPDATE organization_sso_policies SET enforced = 0, version = version + 1 WHERE organization_id = ?', organization.id,
  ));
  expectPrivateDenial(await delegated(previous.token, '/' + board.id), 401, 'read_grant_invalid');
  assert.deepEqual((await h.call(passwordOwner, grants)).data, { grants: [] });
  const { token } = await h.post(passwordOwner, grants, body);
  assert.equal((await delegated(token, '/' + board.id)).data.board.id, board.id);
  assert.equal((await delegated(personalGrant.token, '/' + personal.id)).data.board.id, personal.id);
});

const protectedScale = id => ({ action: 'start', id, kind: 'scale', prompt: 'Évaluer la priorité de recette',
  settings: { minLabel: 'Faible', maxLabel: 'Forte', steps: 5 } });
const protectedBallot = (id, value) => ({ action: 'answer', id, value, expectedResponseVersion: 0 });

async function activityParticipant(h, role) {
  const participant = await h.verifyInvitee();
  await h.post(participant, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  await h.post(participant, '/api/invites/redeem', { token: await h.boardInvite(role) }, 200);
  return participant;
}

test('protected workshops and member activity results keep their proof, roles and revisions', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, outsider, passwordOwner, boardPath } = h;
  let owner = h.owner;
  const viewer = await activityParticipant(h, 'viewer');
  const unverifiedViewer = await h.passwordSession(viewer);
  const workshop = `${boardPath}/workshop`;
  const ownWorkshop = `${boardPath}/private-workshop`;
  const activities = `${boardPath}/activities`;
  const id = randomUUID();
  const newRound = { action: 'start', anonymous: true, allowOthersToClose: false };
  const timer = { action: 'timer-start', durationSeconds: 90 };
  async function act(actor, path, body, status = 200) { return h.post(actor, path, body, status); }
  async function scene(actor = owner) {
    const fetched = await h.call(actor, boardPath);
    assert.equal(fetched.status, 200);
    return fetched.data;
  }
  const initial = await scene();
  const initialActivity = protectedScale(id);
  for (const [path, body] of [[workshop], [ownWorkshop], [activities], [`${activities}/history`],
    [workshop, timer], [ownWorkshop, newRound], [activities, initialActivity]]) {
    expectPrivateDenial(await h.call(passwordOwner, path, body && { method: 'POST', body }), 403, 'organization_sso_required');
    expectPrivateDenial(await h.call(outsider, path), 404, 'board_not_found');
  }
  for (const path of [workshop, ownWorkshop]) {
    expectPrivateDenial(await h.call(owner, path, { accountId: undefined }), 403, 'organization_sso_required');
    expectPrivateDenial(await h.call(owner, path, { accountId: viewer.id }), 403, 'organization_sso_required');
  }
  expectPrivateDenial(await h.call(viewer, workshop, { method: 'POST', body: timer }), 403, 'forbidden');
  expectPrivateDenial(await h.call(viewer, ownWorkshop, { method: 'POST', body: newRound }), 403, 'forbidden');
  expectPrivateDenial(await h.call(viewer, activities, { method: 'POST', body: initialActivity }), 403, 'forbidden');

  assert.equal((await act(owner, workshop, timer)).timer.durationSeconds, 90);
  const { vote } = await act(owner, workshop, { action: 'vote-start', title: 'Quel choix ?', options: ['A', 'B'] });
  const cast = { action: 'vote-cast', optionId: vote.options[0].id };
  expectPrivateDenial(await h.call(unverifiedViewer, workshop, { method: 'POST', body: cast }), 403, 'organization_sso_required');
  assert.equal((await act(viewer, workshop, cast)).vote.myOptionId, cast.optionId);
  const tally = (await act(owner, workshop, { action: 'vote-close' })).vote;
  assert.deepEqual(tally.options.map(option => option.count), [1, 0]);

  await act(owner, activities, initialActivity);
  const ballot = protectedBallot(id, 4);
  expectPrivateDenial(await h.call(unverifiedViewer, activities, { method: 'POST', body: ballot }), 403, 'organization_sso_required');
  assert.equal((await act(viewer, activities, ballot)).activity.myResponse.value, 4);
  const closed = (await act(owner, activities, { action: 'close', id })).activity;
  assert.equal(closed.results.responseCount, 1);
  assert.equal((await h.call(viewer, `${activities}/history`)).data.entries[0].id, id);
  assert.equal((await h.call(viewer, `${activities}/${id}`)).data.activity.results.responseCount, 1);
  expectPrivateDenial(await h.call(passwordOwner, `${activities}/${id}`), 403, 'organization_sso_required');
  const data = { format: 'table', requestId: randomUUID(), draftScope: initial.draftScope, x: 10, y: 50 };
  const resultPath = `${activities}/${id}`;
  expectPrivateDenial(await h.call(passwordOwner, resultPath, { method: 'POST', body: data }), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(viewer, resultPath, { method: 'POST', body: data }), 403, 'forbidden');
  assert.equal((await scene()).revision, initial.revision);
  const receipt = await act(owner, resultPath, data, 201);
  assert.deepEqual(await act(owner, resultPath, data), receipt);
  expectPrivateDenial(await h.call(passwordOwner, resultPath, { method: 'POST', body: data }), 403, 'organization_sso_required');
  assert.equal((await scene()).revision, initial.revision + receipt.objectIds.length);

  const { round } = await act(owner, ownWorkshop, newRound);
  const secret = 'Cette contribution reste privée avant révélation';
  const note = { action: 'save-note', roundId: round.id, noteId: 'private-test-note', x: 20, y: 20, text: secret };
  await act(owner, ownWorkshop, note);
  assert.deepEqual((await h.call(viewer, ownWorkshop)).data.notes, []);
  expectPrivateDenial(await h.call(passwordOwner, ownWorkshop), 403, 'organization_sso_required');
  const before = await scene();
  const closeRound = { action: 'close', roundId: round.id };
  const refused = await h.call(owner, ownWorkshop, { method: 'POST', body: closeRound, beforeBody() {
    f.advance((owner.authTime + h.maxAge) * 1000 - f.now());
  } });
  expectPrivateDenial(refused, 403, 'organization_sso_required');
  owner = await h.verify(owner);
  const retained = await h.call(owner, ownWorkshop);
  assert.equal(retained.data.notes[0].text, secret);
  assert.deepEqual((await scene()).objects, before.objects);
  assert.equal((await scene()).revision, before.revision);
  assert.equal((await act(owner, ownWorkshop, closeRound)).round, null);
  const published = await scene();
  assert.equal(published.revision, before.revision + 1);
  assert.equal(published.objects.at(-1).text, secret);
});

test('queued activity votes recheck revoked proof at the savepoint without blocking a second member', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const candidate = await activityParticipant(h, 'editor');
  const { f, owner, board } = h;
  const id = randomUUID();
  const endpoint = `${h.boardPath}/activities`;
  await h.post(owner, endpoint, protectedScale(id), 200);
  const store = createStore(f.fixtureDatabasePath, {}, {}, undefined, {
    allowOrganizationSsoPolicySlice: true, organizationSsoNow: f.now,
    organizationSsoProfile: { issuer, fingerprint: organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }) },
  });
  try {
    const calls = [];
    const queue = createActivityWriteQueue(requests => {
      calls.push(requests.length);
      return store.commitActivityRequests(requests);
    });
    const principal = actor => ({ kind: 'member', accountId: actor.id, accountPins: [actor.id], sessionHash: f.fixtureSessionHash(actor.cookie) });
    const staged = (actor, value) => queue.write(() => store.activities.change(board.id, actor.id, protectedBallot(id, value), principal(actor)));
    const denied = assert.rejects(staged(candidate, 2), { code: 'organization_sso_required' });
    const admitted = staged(owner, 5);
    assert.deepEqual(calls, []);
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(candidate.cookie));
    queue.flush();
    const [, accepted] = await Promise.all([denied, admitted]);
    queue.close();
    assert.deepEqual(calls, [2]);
    assert.equal(accepted.activity.myResponse.value, 5);
    assert.equal((await h.call(candidate, '/api/auth/me')).status, 200);
    const persisted = f.readFixtureSql(`SELECT count(*) AS total FROM board_activity_responses
      WHERE board_id = ? AND activity_id = ?`, board.id, id);
    assert.equal(persisted.total, 1);
    const result = await h.post(owner, endpoint, { action: 'close', id }, 200);
    assert.equal(result.activity.results.responseCount, 1);
    assert.equal(result.activity.results.average, 5);
  } finally { store.close(); }
});

function sendCanvasOperation(connection, op) {
  connection.socket.send(JSON.stringify({ type: 'op', op, draftScope: connection.snapshot.draftScope }));
}

function canvasOperationPublished(message, id) {
  return message.op?.id === id || message.operations?.some(({ op }) => op.id === id);
}

async function stageCanvasOperation(connection, actor, operation) {
  sendCanvasOperation(connection, operation);
  connection.socket.send(JSON.stringify({ type: 'reaction', kind: 'approve' }));
  await connection.waitForFrame(message => message.type === 'reactions' && message.reactions.some(({ userId }) => userId === actor.id));
}

async function protectedCanvasRoom(t, { groupCanvasWrites, batchingSetting, needsEditor = false } = {}) {
  const h = await protectedSharingFixture(t, { extras: () => ({ groupCanvasWrites }) });
  if (batchingSetting !== undefined) {
    await h.f.restart({ CANEVIF_CANVAS_WRITE_BATCHING: batchingSetting }, undefined, true);
  }
  const actor = needsEditor ? await activityParticipant(h, 'editor') : h.owner;
  const [sender, peer] = await Promise.all([
    contributionSocket(h, h.owner),
    contributionSocket(h, actor),
    ...Array.from({ length: 22 }, () => contributionSocket(h, h.owner)),
  ]);
  const object = { id: randomUUID(), type: 'sticky', text: 'Note de recette', x: 0, y: 0, w: 150, h: 130 };
  const op = { id: randomUUID(), kind: 'create', object };
  sendCanvasOperation(sender, op);
  await sender.waitForFrame(message => canvasOperationPublished(message, op.id));
  const update = x => ({ id: randomUUID(), kind: 'update', objectId: object.id, patch: { x } });
  const revision = () => h.f.readFixtureSql('SELECT revision FROM boards WHERE id = ?', h.board.id).revision;
  return { h, sender, actor, peer, update, revision };
}

test('SSO canvas writes keep valid retries idempotent by default and after rollback', { timeout: 20_000 }, async t => {
  const cases = [
    { name: 'default grouping', enabled: true },
    { name: 'disabled by environment', enabled: false, batchingSetting: '0' },
    { name: 'explicit factory override', enabled: true, batchingSetting: '0', groupCanvasWrites: true },
  ];
  for (const { name, enabled, ...options } of cases) {
    await t.test(name, async mode => {
      const { h, sender, update, revision } = await protectedCanvasRoom(mode, options);
      const operation = update(20);
      const initial = revision();
      mode.mock.timers.enable({ apis: ['setTimeout'] });
      try {
        await stageCanvasOperation(sender, h.owner, operation);
        assert.equal(revision(), initial + (enabled ? 0 : 1));
        const snapshot = await h.call(h.owner, h.boardPath);
        assert.equal(snapshot.status, 200);
        assert.equal(snapshot.data.revision, initial + 1);
        assert.equal(snapshot.data.objects[0].x, 20);
      } finally { mode.mock.timers.reset(); }
      await sender.waitForFrame(frame => canvasOperationPublished(frame, operation.id));
      sendCanvasOperation(sender, operation);
      const replay = await sender.waitForFrame(frame => frame.type === 'ack' && frame.opId === operation.id);
      assert.equal(replay.revision, initial + 1);
      assert.equal(revision(), initial + 1);
    });
  }
});

test('SSO canvas group rejects withdrawn proof and a principal from another active session', { timeout: 20_000 }, async t => {
  const { h, sender, actor, peer, update, revision } = await protectedCanvasRoom(t, { needsEditor: true });
  const { f, owner, passwordOwner, board, boardPath } = h;
  const withdrawn = update(90);
  const accepted = update(30);
  const initial = revision();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await stageCanvasOperation(peer, actor, withdrawn);
    await stageCanvasOperation(sender, owner, accepted);
    assert.equal(revision(), initial);
    const closed = once(peer.socket, 'close', { signal: AbortSignal.timeout(4000) });
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(actor.cookie));
    const snapshot = await h.call(owner, boardPath);
    assert.equal(snapshot.status, 200);
    assert.equal(snapshot.data.revision, initial + 1);
    assert.equal(snapshot.data.objects[0].x, 30);
    const [code, reason] = await closed;
    assert.equal(code, 1008);
    assert.equal(reason.toString(), 'Organization verification required');
    assert.equal((await h.call(actor, '/api/auth/me')).status, 200);
    assert.ok(!sender.frames.some(frame => canvasOperationPublished(frame, withdrawn.id)));
  } finally { t.mock.timers.reset(); }

  assert.equal((await h.call(passwordOwner, '/api/auth/me')).status, 200);
  const sessionHash = f.fixtureSessionHash(owner.cookie);
  const principal = { kind: 'member', accountId: owner.id, accountPins: [owner.id], sessionHash };
  const request = { boardId: board.id, userId: owner.id, sessionHash, scope: sender.snapshot.draftScope, principal };
  const store = createStore(f.fixtureDatabasePath, {}, {}, undefined, {
    allowOrganizationSsoPolicySlice: true, organizationSsoNow: f.now,
    organizationSsoProfile: { issuer, fingerprint: organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }) },
  });
  try {
    const results = store.commitCanvasOperations([
      { ...request, operation: update(120), sessionHash: f.fixtureSessionHash(passwordOwner.cookie) },
      { ...request, operation: update(150), principal: { ...principal, accountId: actor.id } },
      { ...request, operation: accepted },
    ]);
    assert.deepEqual(results.map(result => result.error?.code), ['organization_sso_required', 'organization_sso_required', undefined]);
    assert.deepEqual(results[2], { ok: true, value: { duplicate: true, revision: initial + 1 } });
    assert.equal(revision(), initial + 1);
  } finally { store.close(); }
});

test('live board embeds use bearer without cookies and stay personal under an active organization SSO policy', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t, { extras(databasePath) {
    const staticDir = join(dirname(databasePath), 'embed-shell');
    mkdirSync(staticDir, { recursive: true });
    writeFileSync(join(staticDir, 'embed.html'), '<!doctype html><title>Intégration de recette</title>');
    return { staticDir };
  } });
  const { f, owner, passwordOwner, organization, organizationPath, boardPath } = h;
  await f.restart({ CANEVIF_LIVE_BOARD_EMBEDS: '1', CANEVIF_ORGANIZATION_SSO_RUNTIME: '1' });
  const publishInput = () => {
    const token = randomBytes(32).toString('base64url');
    const digest = createHash('sha256').update(`${sealedName}-live-board-embed\0`).update(token).digest('hex');
    return { token, body: { id: randomUUID(), parentOrigin: 'https://parent.example.test', days: 1, digest } };
  };

  const catalog = organizationPath + '/classification';
  const restricted = { ...ssoCatalogFixture, labels: ssoCatalogFixture.labels.map(label =>
    label.id === ssoCatalogFixture.defaultId ? { ...label, restrictReplication: true } : label) };
  const draft = await h.call(owner, catalog, { method: 'PUT', body: { expectedVersion: 0, catalog: restricted } });
  assert.equal(draft.status, 200);
  await h.post(owner, catalog + '/publish', { expectedVersion: draft.data.state.version }, 200);
  const { board: classified } = await h.post(owner, '/api/boards', { name: 'Tableau classifié de recette', spaceId: h.board.spaceId });
  const classifiedPath = '/api/boards/' + classified.id;
  const snapshot = await h.call(owner, classifiedPath);
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.data.board.classification.id, restricted.defaultId);
  assert.equal(snapshot.data.board.classification.restrictReplication, true);
  assert.equal(snapshot.data.liveBoardEmbeds, undefined);
  const { body: denied } = publishInput();
  for (const actor of [owner, passwordOwner]) {
    for (const scope of [boardPath, classifiedPath]) {
      const manage = scope + '/live-embed';
      for (const options of [{}, { method: 'POST', body: denied }, { method: 'DELETE', body: { id: denied.id } }]) {
        expectPrivateDenial(await h.call(actor, manage, options), 404, 'live_board_embed_unavailable');
      }
    }
  }

  const { board: personal } = await h.post(passwordOwner, '/api/boards', { name: 'Tableau personnel à intégrer' });
  const personalPath = '/api/boards/' + personal.id;
  assert.equal((await h.call(passwordOwner, personalPath)).data.liveBoardEmbeds, true);
  const published = publishInput();
  await h.post(passwordOwner, personalPath + '/live-embed', published.body);
  const path = '/api/embeds/live/' + published.body.id;
  const shellPath = '/embed/live/' + published.body.id;
  const shell = await f.call(shellPath, { binary: true });
  assert.equal(shell.status, 200);
  assert.deepEqual(shell.cookies, []);
  assert.equal(shell.cache, 'no-store');
  assert.equal(shell.referrerPolicy, 'no-referrer');
  const csp = shell.headers['content-security-policy'].split('; ');
  assert.ok(csp.includes('frame-ancestors ' + published.body.parentOrigin));
  assert.ok(csp.includes('connect-src ' + origin + path));
  assert.equal(shell.bytes.includes(Buffer.from(published.token)), false);
  const read = extraHeaders => f.call(path, { authorization: 'Bearer ' + published.token, extraHeaders, binary: true });
  const first = await read();
  assert.equal(first.status, 200);
  assert.equal(first.cache, 'private, no-store');
  assert.deepEqual(first.cookies, []);
  assert.equal(JSON.parse(first.bytes).title, personal.name);
  const conditional = { 'If-None-Match': first.headers.etag };
  const unchanged = await read(conditional);
  assert.equal(unchanged.status, 304);
  assert.deepEqual(unchanged.cookies, []);
  expectPrivateDenial(await f.call(path, { cookie: owner.cookie, extraHeaders: conditional }), 404, 'live_board_embed_unavailable');

  // The application moves boards only between spaces in one organization; exercise the placement boundary in the fixture.
  f.executeFixtureSql('INSERT INTO organization_boards(board_id, organization_id, space_id) VALUES (?, ?, ?)',
    personal.id, organization.id, h.board.spaceId);
  expectPrivateDenial(await h.call(passwordOwner, personalPath), 403, 'organization_sso_required');
  assert.equal((await h.call(owner, personalPath)).data.liveBoardEmbeds, undefined);
  assert.equal((await read(conditional)).status, 404);
  assert.equal((await f.call(shellPath, { binary: true })).status, 404);
  assert.deepEqual(f.readFixtureSql('SELECT digest IS NULL AS retired, reason FROM board_live_embeds WHERE id = ?', published.body.id),
    { retired: 1, reason: 'organization' });
  f.executeFixtureSql('DELETE FROM organization_boards WHERE board_id = ?', personal.id);
  assert.equal((await read(conditional)).status, 404);
});

test('visitor comments remain private through export, import, embeds and transfer into protected member access', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t, { extras(databasePath) {
    const staticDir = join(dirname(databasePath), 'embed-shell');
    mkdirSync(staticDir, { recursive: true });
    writeFileSync(join(staticDir, 'embed.html'), '<!doctype html><title>Intégration de recette</title>');
    return { staticDir };
  } });
  const { f, owner, passwordOwner, outsider } = h;
  await f.restart({ CANEVIF_ORGANIZATION_SSO_RUNTIME: '1', CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1',
    CANEVIF_LIVE_BOARD_EMBEDS: '1', CANEVIF_VERSION_EMBEDS: '1' });
  const note = { id: randomUUID(), type: 'sticky', text: 'Post-it de placement', x: 20, y: 30, w: 188, h: 160 };
  const { board } = await h.post(passwordOwner, '/api/boards/import', { name: 'Tableau à transférer', objects: [note] });
  const path = `/api/boards/${board.id}`;
  const issued = await h.post(passwordOwner, path + '/visitor-link', { role: 'contribute', durationHours: 1, noteComments: true });
  const admitted = await f.callPost('/api/visitors/redeem', { token: issued.token });
  assert.equal(admitted.status, 200);
  const cookie = admitted.cookies[0].split(';', 1)[0];
  assert.match(cookie, /^__Host-canevif_visitor=/u);
  const live = f.visitorLive(cookie);
  await once(live, 'open', { signal: AbortSignal.timeout(5_000) });
  const readyFrame = once(live, 'message', { signal: AbortSignal.timeout(5_000) });
  live.send(JSON.stringify({ type: 'join', linkId: issued.link.id }));
  const [payload] = await readyFrame;
  const ready = JSON.parse(String(payload));
  assert.equal(ready.type, 'ready');
  assert.equal(ready.writable, true);
  assert.match(ready.scope, /^[a-f0-9]{64}$/u);
  const visit = { cookie, extraHeaders: { 'X-Canevif-Visit': issued.link.id, 'X-Canevif-Visit-Scope': ready.scope } };
  const scene = () => f.call('/api/visitors/board', visit);
  const initial = await scene();
  assert.equal(initial.status, 200);
  assert.equal(initial.data.contribution.noteComments, true);
  const { createdRevision } = initial.data.contribution.notes.find(item => item.id === note.id);
  const anchor = new URLSearchParams({ objectId: note.id, createdRevision: String(createdRevision) });
  const thread = `/api/visitors/comments?${anchor}`;
  const memberThread = `${path}/visitor-comments?${anchor}`;
  const text = 'Témoin réservé au fil visiteur ' + randomUUID();
  const command = { id: randomUUID(), objectId: note.id, expectedCreatedRevision: createdRevision, text };
  const write = (body = command) => f.call('/api/visitors/comments', { ...visit, method: 'POST', body });
  const posted = await write();
  assert.equal(posted.status, 201);
  const { comment } = posted.data;
  assert.equal(comment.text, text);
  assert.deepEqual((await f.call(thread, visit)).data.comments, [comment]);

  function expectExcluded(response) {
    assert.equal(response.status, 200);
    assert.ok(response.data.objects.some(item => item.id === note.id && item.text === note.text));
    const json = JSON.stringify(response.data);
    assert.equal(json.includes(text) || json.includes(comment.id), false);
  }
  expectExcluded(await scene());
  expectPrivateDenial(await f.call(memberThread, { cookie }), 401, 'unauthorized');
  const archive = await h.call(passwordOwner, path + '/native-archive', { extraHeaders: { 'X-Canevif-Native-Archive-Version': '2' } });
  expectExcluded(archive);
  const { archiveVersion, ...archivedScene } = archive.data;
  assert.equal(archiveVersion, 2);
  const { board: copy } = await h.post(passwordOwner, '/api/boards/import',
    { format: 'canevif-board', version: 2, name: 'Copie de recette sans fil', scene: archivedScene });
  const copyPath = `/api/boards/${copy.id}`;
  const imported = await h.call(passwordOwner, copyPath);
  assert.equal(imported.status, 200);
  const importedNote = imported.data.objects.find(item => item.type === 'sticky' && item.text === note.text);
  assert.ok(importedNote);
  const importedThread = await h.call(passwordOwner, `${copyPath}/visitor-comments?${new URLSearchParams({ objectId: importedNote.id })}`);
  assert.equal(importedThread.status, 200);
  assert.deepEqual(importedThread.data.comments, []);

  const { version } = await h.post(passwordOwner, path + '/versions', { name: 'Version de recette sans fil' });
  for (const [kind, suffix, discriminator] of [['live-board', 'live-embed', 'live/'], ['version', 'version-embed', '']]) {
    const token = randomBytes(32).toString('base64url');
    const digest = createHash('sha256').update(`${sealedName}-` + kind + '-embed\0').update(token).digest('hex');
    const id = randomUUID();
    await h.post(passwordOwner, `${path}/${suffix}`, { id, parentOrigin: 'https://parent.example.test', days: 1, digest,
      ...(kind === 'version' && { versionId: version.id }) });
    expectExcluded(await f.call(`/api/embeds/${discriminator}${id}`, { authorization: 'Bearer ' + token }));
  }

  // The product has no personal-to-organization transfer route. Apply the genuine placement trigger to this disposable fixture.
  f.executeFixtureSql('INSERT INTO organization_boards(board_id, organization_id, space_id) VALUES (?, ?, ?)',
    board.id, h.organization.id, h.board.spaceId);
  assert.equal((await f.call(thread, visit)).status, 401);
  assert.equal((await write()).status, 401);
  assert.equal((await write({ ...command, id: randomUUID() })).status, 401);

  const { space: destination } = await h.post(owner, h.organizationPath + '/spaces', { name: 'Espace de destination' });
  const placed = await h.call(owner, path);
  assert.equal(placed.status, 200);
  const move = { destinationSpaceId: destination.id, draftScope: placed.data.draftScope };
  const { preview } = await h.post(owner, path + '/space-move/preview', move, 200);
  const moved = await h.post(owner, path + '/space-move', { ...move, previewToken: preview.token }, 200);
  assert.equal(moved.board.spaceId, destination.id);

  const viewer = await h.verifyInvitee();
  await h.post(viewer, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  const invite = await h.post(owner, path + '/invite', { role: 'viewer' });
  await h.post(viewer, '/api/invites/redeem', { token: invite.token }, 200);
  const member = await h.call(viewer, memberThread);
  assert.equal(member.status, 200);
  assert.deepEqual(member.data, { comments: [comment], createdRevision, nextCursor: null });
  expectPrivateDenial(await h.call(await h.passwordSession(viewer), memberThread), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(outsider, memberThread), 404, 'board_not_found');
});

test('protected organization policy leaves anonymous audiences on personal boards independent', { timeout: 15_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner, passwordOwner } = h;
  await f.restart({ CANEVIF_ACTIVITY_AUDIENCE: '1' }, undefined, true);
  const protectedId = randomUUID();
  const protectedActivities = `${h.boardPath}/activities`;
  await h.post(owner, protectedActivities, protectedScale(protectedId), 200);
  expectPrivateDenial(await h.call(owner, `${protectedActivities}/audience`, {
    method: 'POST', body: { activityId: protectedId, lifetimeMinutes: 10 },
  }), 404, 'activity_audience_unavailable');

  const { board } = await h.post(passwordOwner, '/api/boards', { name: 'Tableau personnel de recette' });
  const activities = `/api/boards/${board.id}/activities`;
  const id = randomUUID();
  await h.post(passwordOwner, activities, protectedScale(id), 200);
  const { code } = await h.post(passwordOwner, `${activities}/audience`, { activityId: id, lifetimeMinutes: 10 });
  const joined = await f.call('/api/audience/join', { method: 'POST', body: { code } });
  assert.equal(joined.status, 200);
  const cookie = joined.cookies.find(value => value.startsWith('__Host-canevif_activity='))?.split(';')[0];
  assert.ok(cookie);
  const headers = { 'X-Canevif-Activity-Session': joined.data.scope };
  const vote = await f.call('/api/audience/round', { cookie, method: 'POST', body: protectedBallot(id, 3), extraHeaders: headers });
  assert.equal(vote.status, 200);
  assert.deepEqual(vote.data.activity.myResponse, { version: 1, value: 3 });
  const closed = await h.post(passwordOwner, activities, { action: 'close', id }, 200);
  const read = await f.call('/api/audience/round', { cookie, extraHeaders: headers });
  assert.equal(read.status, 200);
  assert.deepEqual(read.data.activity.results, closed.activity.results);
  assert.equal(read.data.activity.results.responseCount, 1);
});

test('SSO guards note grouping previews, receipts and both sides of keyword analysis', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, board, boardPath, passwordOwner, outsider, organization } = h;
  let { owner } = h;
  const { draftScope } = (await h.call(owner, boardPath)).data;
  const socket = f.live(board.id, owner.cookie, [owner.id]);
  const frames = [];
  const events = new EventEmitter();
  socket.on('message', raw => { frames.push(JSON.parse(raw.toString())); events.emit('frame'); });
  async function wait(predicate) {
    const signal = AbortSignal.timeout(4_000);
    while (true) {
      const match = frames.find(predicate);
      if (match) return match;
      await once(events, 'frame', { signal });
    }
  }
  assert.equal((await wait(event => event.type === 'snapshot')).draftScope, draftScope);
  const notes = [];
  for (const [index, topic] of ['Recette', 'Validation', 'Réseau école', 'Réseau jardin', 'Note verrouillée'].entries()) {
    const object = { id: randomUUID(), x: index * 190, y: 30, w: 150, h: 90, type: 'sticky', text: topic,
      ...(index === 4 && { locked: true }) };
    const op = { id: randomUUID(), kind: 'create', object };
    socket.send(JSON.stringify({ type: 'op', op, draftScope }));
    const response = await wait(event => (event.op?.id ?? event.opId) === op.id);
    assert.equal(response.type, 'op', response.code);
    notes.push(object.id);
  }

  const manual = 'note-clusters';
  const keywords = 'note-keyword-clusters';
  const input = (noteIds = notes.slice(0, 2)) => ({ requestId: randomUUID(), draftScope, noteIds });
  const call = (actor, section, suffix, body) => h.call(actor, boardPath + '/' + section + suffix, {
    method: 'POST', body, signal: AbortSignal.timeout(4_000),
  });
  const revision = () => f.readFixtureSql('SELECT revision FROM boards WHERE id = ?', board.id).revision;
  const bumpPolicy = () => f.executeFixtureSql(
    'UPDATE organization_sso_policies SET version = version + 1 WHERE organization_id = ?', organization.id);
  let hold;
  const dispatched = [];
  const send = Worker.prototype.postMessage;
  t.mock.method(Worker.prototype, 'postMessage', function (message, ...transfer) {
    if (message?.type === 'keyword-plan') {
      dispatched.push(message.requestId);
      if (hold?.requestId === message.requestId) {
        hold.admitted.resolve(() => send.call(this, message, ...transfer));
        return;
      }
    }
    return send.call(this, message, ...transfer);
  });

  for (const [section, fields] of [[manual, { title: 'Zone de recette' }], ['note-color-clusters', { titles: null }],
    ['note-tag-clusters', {}], ['note-author-clusters', { publishNames: false }], [keywords, {}]]) {
    const request = { ...input(), ...fields };
    expectPrivateDenial(await call(passwordOwner, section, '/preview', request), 403, 'organization_sso_required');
    expectPrivateDenial(await call(passwordOwner, section, '', { ...request, previewToken: '9999999999999.' + 'x'.repeat(43) }),
      403, 'organization_sso_required');
    expectPrivateDenial(await call(passwordOwner, section, '/history', { draftScope, requestId: randomUUID(),
      previousRequestId: request.requestId, direction: 'undo' }), 403, 'organization_sso_required');
  }
  assert.deepEqual(dispatched, []);
  const manualInput = { ...input(), title: 'Zone de recette' };
  const initialRevision = revision();
  expectPrivateDenial(await call(outsider, manual, '/preview', manualInput), 404, 'board_not_found');
  expectPrivateDenial(await call(owner, manual, '/preview', { ...manualInput, draftScope: randomUUID() }), 403, 'write_scope_changed');
  const firstPreview = await call(owner, manual, '/preview', manualInput);
  assert.equal(firstPreview.status, 200);
  bumpPolicy();
  expectPrivateDenial(await call(owner, manual, '', { ...manualInput, previewToken: firstPreview.data.preview.token }), 409, 'note_cluster_changed');
  assert.equal(revision(), initialRevision);
  const refreshed = await call(owner, manual, '/preview', manualInput);
  assert.equal(refreshed.status, 200);
  const confirmManual = { ...manualInput, previewToken: refreshed.data.preview.token };
  const manualReceipt = await call(owner, manual, '', confirmManual);
  assert.equal(manualReceipt.status, 201);
  expectPrivateDenial(await call(passwordOwner, manual, '', confirmManual), 403, 'organization_sso_required');
  const manualReplay = await call(owner, manual, '', confirmManual);
  assert.equal(manualReplay.status, 200);
  assert.deepEqual(manualReplay.data, manualReceipt.data);
  const beforeKeyword = revision();

  async function whileWorkerIsRunning(suffix, request, updateAuthorization) {
    const admitted = Promise.withResolvers();
    hold = { requestId: request.requestId, admitted };
    const pending = call(owner, keywords, suffix, request);
    const forward = await Promise.race([admitted.promise, pending]);
    hold = undefined;
    assert.equal(typeof forward, 'function');
    try { updateAuthorization(); }
    finally { forward(); }
    return await pending;
  }

  const keywordInput = input(notes.slice(2, 4));
  expectPrivateDenial(await whileWorkerIsRunning('/preview', keywordInput, () => f.advance((h.maxAge + 1) * 1000)),
    403, 'organization_sso_required');
  owner = await h.verify(owner);
  const lockedSelection = input([notes[2], notes[4]]);
  const lockedResponse = await call(owner, keywords, '/preview', lockedSelection);
  expectPrivateDenial(lockedResponse, 409, 'object_locked');
  expectPrivateDenial(await whileWorkerIsRunning('/preview', lockedSelection, () => {
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  }), 403, 'organization_sso_required');
  owner = await h.verify(owner);
  const keywordPreview = await call(owner, keywords, '/preview', keywordInput);
  assert.equal(keywordPreview.status, 200);
  const staleConfirmation = { ...keywordInput, previewToken: keywordPreview.data.preview.token };
  expectPrivateDenial(await whileWorkerIsRunning('', staleConfirmation, bumpPolicy), 409, 'note_cluster_changed');
  assert.equal(revision(), beforeKeyword);
  assert.equal(f.readFixtureSql('SELECT count(*) AS total FROM board_note_keyword_cluster_receipts WHERE board_id = ?', board.id).total, 0);
  const newPreview = await call(owner, keywords, '/preview', keywordInput);
  assert.equal(newPreview.status, 200);
  const confirmKeywords = { ...keywordInput, previewToken: newPreview.data.preview.token };
  const keywordReceipt = await call(owner, keywords, '', confirmKeywords);
  assert.equal(keywordReceipt.status, 201);
  assert.ok(revision() > beforeKeyword);
  const callsBeforeReplay = dispatched.length;
  const replay = await call(owner, keywords, '', confirmKeywords);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data, keywordReceipt.data);
  expectPrivateDenial(await call(passwordOwner, keywords, '', confirmKeywords), 403, 'organization_sso_required');
  assert.equal(dispatched.length, callsBeforeReplay);
});

test('a configured media relay rechecks the verified board proof immediately before issuing credentials', { timeout: 15_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, board, owner } = h;
  await f.restart({
    CANEVIF_BOARD_CALLS: '1',
    CANEVIF_CALL_TURN_URLS: 'turns:relay.example.test:5349?transport=tcp',
    CANEVIF_CALL_TURN_SECRET: 'synthetic-turn-sso-key-only-for-this-test',
    CANEVIF_ORGANIZATION_SSO_RUNTIME: '1',
  });
  const socket = f.live(board.id, owner.cookie, [owner.id]);
  const frames = [];
  const events = new EventEmitter();
  socket.on('message', raw => {
    frames.push(JSON.parse(raw.toString()));
    events.emit('frame');
  });
  async function find(predicate) {
    const signal = AbortSignal.timeout(4_000);
    while (true) {
      const match = frames.find(predicate);
      if (match) return match;
      await once(events, 'frame', { signal });
    }
  }
  await once(socket, 'open', { signal: AbortSignal.timeout(4_000) });
  await find(message => message.type === 'snapshot');
  assert.equal((await find(message => message.type === 'call-status')).available, true);
  assert.equal(frames.some(message => message.turn), false);
  socket.send(JSON.stringify({ type: 'call-start' }));
  const issued = await find(message => message.type === 'call-roster');
  assert.ok(issued.turn);
  assert.equal(Number(issued.turn.username.split(':')[0]), owner.authTime + h.maxAge);
  socket.send(JSON.stringify({ type: 'call-leave', callId: issued.callId }));
  await find(message => message.type === 'call-ended' && message.callId === issued.callId);

  f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  const closed = once(socket, 'close', { signal: AbortSignal.timeout(4_000) });
  socket.send(JSON.stringify({ type: 'call-start' }));
  const [code, reason] = await closed;
  assert.equal(code, 1008);
  assert.equal(reason.toString(), 'Organization verification required');
  assert.equal(frames.filter(message => message.turn).length, 1);
});


test('SSO version note restore revalidates exact replay after the request headers', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, boardPath, owner, passwordOwner } = h;
  const peer = await h.verifyInvitee();
  await h.post(peer, '/api/organization-invites/redeem', { token: await h.organizationInvite() }, 200);
  await h.post(peer, '/api/invites/redeem', { token: await h.boardInvite() }, 200);
  const observed = await contributionSocket(h, peer);
  const author = await contributionSocket(h, owner);
  const note = { id: randomUUID(), type: 'sticky', text: 'Texte enregistré', x: 50, y: 80, w: 200, h: 140 };
  const writes = (connection, operation) => {
    const op = { id: randomUUID(), ...operation };
    connection.socket.send(JSON.stringify({ type: 'op', draftScope: connection.snapshot.draftScope, op }));
    return op.id;
  };
  const contains = id => frame => frame.op?.id === id || frame.operations?.some(({ op }) => op.id === id);
  const created = writes(author, { kind: 'create', object: note });
  await observed.waitForFrame(contains(created));
  const saved = await h.post(owner, boardPath + '/versions', { name: 'Historique protégé' }, 201);
  const route = boardPath + '/versions/' + saved.version.id;
  const expectedText = 'Saisie actuelle';
  const edited = writes(author, { kind: 'update', objectId: note.id, patch: { text: expectedText } });
  await observed.waitForFrame(contains(edited));
  const operationId = randomUUID();
  const options = { method: 'PATCH', body: { operationId, draftScope: author.snapshot.draftScope, objectId: note.id, expectedText } };

  expectPrivateDenial(await h.call(passwordOwner, route, options), 403, 'organization_sso_required');
  const applied = await h.call(owner, route, options);
  assert.equal(applied.status, 200);
  await observed.waitForFrame(contains(operationId));
  const state = () => f.readFixtureSql(
    'SELECT revision, (SELECT count(*) FROM board_operations WHERE board_id = b.id AND operation_id = ?) AS receipts FROM boards b WHERE id = ?',
    operationId, h.board.id);
  const after = state();
  assert.deepEqual(after, { revision: applied.data.revision, receipts: 1 });
  let withdrawn = false;
  const rejected = await h.call(owner, route, { ...options, beforeBody() {
    withdrawn = true;
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  } });
  assert.equal(withdrawn, true);
  expectPrivateDenial(rejected, 403, 'organization_sso_required');
  assert.equal((await h.call(owner, '/api/auth/me')).status, 200);
  assert.deepEqual(state(), after);
  assert.equal(observed.frames.filter(contains(operationId)).length, 1);

  const verified = await h.verify(owner);
  assert.equal((await h.call(owner, route, options)).status, 401);
  const renewed = await contributionSocket(h, verified);
  assert.equal(renewed.snapshot.draftScope, options.body.draftScope);
  assert.deepEqual((await h.call(verified, route, options)).data, applied.data);
  assert.deepEqual(state(), after);
  const later = writes(renewed, { kind: 'update', objectId: note.id, patch: { text: 'Édition suivante' } });
  await observed.waitForFrame(contains(later));
  assert.equal(observed.frames.filter(contains(operationId)).length, 1);
});

test('presentation quiz checks current organization proofs for participants and the independent host', { timeout: 20_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner, passwordOwner, outsider, boardPath } = h;
  let viewer = await activityParticipant(h, 'viewer');
  const passwordViewer = await h.passwordSession(viewer);
  const sender = await contributionSocket(h, owner);
  const frames = await workshopFrames(sender, ['Quiz de préparation', 'Quiz de décision', 'Résultats']);
  sender.socket.send(JSON.stringify({ type: 'shared-presentation-start', draftScope: sender.snapshot.draftScope }));
  const state = (await sender.waitForFrame(event => event.type === 'shared-presentation' && event.presentation?.step === 0)).presentation;
  const path = `${boardPath}/presentation-quiz?${new URLSearchParams({ presentation: state.id, frame: state.frameId, step: String(state.step) })}`;
  const id = randomUUID();
  const prepare = { action: 'create', id, frames: frames.slice(0, 2).map(frame => frame.frameId), finalFrame: frames[2].frameId };
  expectPrivateDenial(await h.call(passwordOwner, path, { method: 'POST', body: prepare }), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(outsider, path), 404, 'board_not_found');
  expectPrivateDenial(await h.call(owner, path, { accountId: viewer.id }), 403, 'presentation_quiz_account_changed');
  expectPrivateDenial(await h.call(owner, path, { accountId: undefined }), 403, 'presentation_quiz_account_changed');
  assert.equal((await h.post(owner, path, prepare, 200)).run.id, id);
  const activity = { action: 'start', id: randomUUID(), kind: 'quiz', prompt: 'Question protégée',
    settings: { options: ['A', 'B'], correctOption: 1 } };
  await h.post(owner, path, { action: 'open', id, activity }, 200);
  const join = { action: 'join', id };
  expectPrivateDenial(await h.call(passwordViewer, path), 403, 'organization_sso_required');
  expectPrivateDenial(await h.call(passwordViewer, path, { method: 'POST', body: join }), 403, 'organization_sso_required');
  assert.equal((await h.call(viewer, path)).data.frame.consent, 'available');
  const rejected = await h.call(viewer, path, { method: 'POST', body: join, beforeBody() {
    f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(viewer.cookie));
  } });
  expectPrivateDenial(rejected, 403, 'organization_sso_required');
  assert.equal((await h.call(viewer, '/api/auth/me')).status, 200);
  viewer = await h.verify(viewer);
  assert.equal((await h.call(viewer, path)).data.frame.consent, 'available');
  assert.equal((await h.post(viewer, path, join, 200)).frame.consent, 'joined');

  f.executeFixtureSql('DELETE FROM session_oidc_proofs WHERE token_hash = ?', f.fixtureSessionHash(owner.cookie));
  const hidden = await h.call(viewer, path);
  assert.equal(hidden.status, 409);
  assert.equal(hidden.data.code, 'presentation_quiz_changed');
  assert.equal(Object.hasOwn(hidden.data, 'frame'), false);
});

function seedProtectedSpeedBallots(h, run, round, count) {
  const db = new DatabaseSync(h.f.fixtureDatabasePath, { enableForeignKeyConstraints: true });
  const boardId = h.board.id;
  try {
    const user = db.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)');
    const organization = db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')");
    const member = db.prepare("INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, 'viewer')");
    const enroll = db.prepare('INSERT INTO board_presentation_quiz_members (board_id, run_id, user_id, pseudonym) VALUES (?, ?, ?, ?)');
    const answer = db.prepare('INSERT INTO board_activity_responses (board_id, activity_id, user_id, version, value) VALUES (?, ?, ?, 1, ?)');
    db.exec('BEGIN IMMEDIATE');
    for (let index = 0; index < count; index++) {
      const id = randomUUID();
      user.run(id, `Participant synthétique ${index}`, `${id}@example.test`, 'fixture-without-login');
      organization.run(h.organization.id, id);
      member.run(boardId, id);
      enroll.run(boardId, run, id, `Joueur ${index.toString(16).padStart(16, '0')}`);
      answer.run(boardId, round, id, '1');
    }
    db.prepare('UPDATE board_presentation_quizzes SET enrolled = ? WHERE board_id = ? AND id = ?').run(count, boardId, run);
    db.exec('COMMIT');
    const scores = db.prepare(`SELECT count(*) AS total, min(speed_points) AS low, max(speed_points) AS high
      FROM board_presentation_quiz_ballot_speed WHERE board_id = ? AND run_id = ? AND activity_id = ?`).get(boardId, run, round);
    assert.equal(scores.total, count);
    assert.ok(scores.low >= 500 && scores.high <= 1000);
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
  }
}

async function withdrawProofAfterFirstQuizBlock(t, h, actor, run, publish) {
  const db = new DatabaseSync(h.f.fixtureDatabasePath, { enableForeignKeyConstraints: true });
  const progress = db.prepare(`SELECT work.written, run.status, run.score_version AS scoreVersion,
    (SELECT count(*) FROM board_presentation_quiz_members member
      WHERE member.board_id = work.board_id AND member.run_id = work.run_id AND member.position IS NOT NULL) AS ranked
    FROM board_presentation_quiz_publications work JOIN board_presentation_quizzes run
      ON run.board_id = work.board_id AND run.id = work.run_id
    WHERE work.board_id = ? AND work.run_id = ?`);
  const removeProof = db.prepare('DELETE FROM session_oidc_proofs WHERE token_hash = ?');
  const hash = h.f.fixtureSessionHash(actor.cookie);
  const exec = DatabaseSync.prototype.exec;
  let checkpoint;
  let largestBlock = 0;
  let removed = 0;
  // The actual COMMIT returns before this second connection sees the staged rows and withdraws the proof.
  // The ranking worker runs independently with its normal SQLite snapshot and native protocol.
  const committed = connection => {
    if (connection === db) return;
    const current = progress.get(h.board.id, run);
    if (current) largestBlock = Math.max(largestBlock, current.written);
    if (!checkpoint && current?.written === quizPublicationBatch) {
      checkpoint = { ...current };
      removed = removeProof.run(hash).changes;
    }
  };
  const observedCommit = t.mock.method(DatabaseSync.prototype, 'exec', function (sql) {
    const result = Reflect.apply(exec, this, [sql]);
    if (sql === 'COMMIT') committed(this);
    return result;
  });
  // A remote database groups the round trips of a transaction: its COMMIT does not go through exec.
  const { transact } = DatabaseSync.prototype;
  const observedTransaction = transact && t.mock.method(DatabaseSync.prototype, 'transact', function (...args) {
    const result = Reflect.apply(transact, this, args);
    if (!this.isTransaction) committed(this);
    return result;
  });
  try {
    const response = await publish();
    assert.deepEqual(checkpoint, { written: quizPublicationBatch, status: 'draft', scoreVersion: 0, ranked: quizPublicationBatch });
    assert.equal(removed, 1);
    assert.equal(largestBlock, quizPublicationBatch, 'No additional block may commit after the proof withdrawal');
    return response;
  } finally {
    observedCommit.mock.restore();
    observedTransaction?.mock.restore();
    db.close();
  }
}

for (const lostRole of ['host', 'publisher']) {
  test(`presentation quiz rechecks the ${lostRole} SSO proof after the first committed speed-score block`, { timeout: 25_000 }, async t => {
    const h = await protectedSharingFixture(t);
    const { f, board, boardPath } = h;
    let host = h.owner;
    let publisher = await activityParticipant(h, 'editor');
    assert.notEqual(publisher.id, host.id);
    assert.equal((await h.call(host, boardPath)).data.board.role, 'owner');
    assert.equal((await h.call(publisher, boardPath)).data.board.role, 'editor');
    assert.ok(f.proofFor(host.cookie));
    assert.ok(f.proofFor(publisher.cookie));

    let connection = await contributionSocket(h, host);
    const [first, second, final] = await workshopFrames(connection, ['Quiz vitesse', 'Quiz fixe', 'Classement']);
    let presentation;
    const send = frame => connection.socket.send(JSON.stringify({ ...frame, draftScope: connection.snapshot.draftScope }));
    const wait = predicate => connection.waitForFrame(event => event.type === 'shared-presentation'
      && event.presentation && predicate(event.presentation)).then(event => event.presentation);
    async function start() {
      send({ type: 'shared-presentation-start' });
      presentation = await wait(state => state.step === 0 && state.frameId === first.frameId);
    }
    async function select(frame) {
      const { id, step } = presentation;
      send({ type: 'shared-presentation-frame', id, step, frameId: frame.frameId });
      presentation = await wait(state => state.id === id && state.step > step && state.frameId === frame.frameId);
    }
    const route = () => `${boardPath}/presentation-quiz?${new URLSearchParams({
      presentation: presentation.id, frame: presentation.frameId, step: String(presentation.step),
    })}`;
    const run = randomUUID();
    const question = prompt => ({ action: 'start', id: randomUUID(), kind: 'quiz', prompt,
      settings: { options: ['Correct', 'Incorrect'], correctOption: 1 } });
    const close = activity => h.post(host, boardPath + '/activities', { action: 'close', id: activity.id }, 200);
    await start();
    await h.post(host, route(), { action: 'create', id: run, frames: [first.frameId, second.frameId], finalFrame: final.frameId }, 200);
    const speed = question('Question chronométrée');
    const opened = await h.post(host, route(), { action: 'open', id: run, activity: speed, durationSeconds: 120, speedBonus: true }, 200);
    assert.equal(opened.frame.activity.speedBonus, true);
    const count = quizPublicationBatch + 1;
    seedProtectedSpeedBallots(h, run, speed.id, count);
    await close(speed);
    await select(second);
    const fixed = question('Question fixe');
    await h.post(host, route(), { action: 'open', id: run, activity: fixed }, 200);
    await close(fixed);
    await select(final);

    const draft = { run: { id: run, status: 'draft', total: 2, closed: 2 }, frame: { kind: 'results', results: null } };
    assert.deepEqual((await h.call(publisher, route())).data, draft);
    const body = { action: 'publish', id: run };
    const publish = () => h.call(publisher, route(), { method: 'POST', body });
    const affected = lostRole === 'host' ? host : publisher;
    const unaffected = lostRole === 'host' ? publisher : host;
    const denied = await withdrawProofAfterFirstQuizBlock(t, h, affected, run, publish);
    expectPrivateDenial(denied, lostRole === 'host' ? 409 : 403,
      lostRole === 'host' ? 'presentation_quiz_changed' : 'organization_sso_required');
    assert.equal((await h.call(affected, '/api/auth/me')).status, 200);
    assert.equal(f.proofFor(affected.cookie), null);
    assert.ok(f.proofFor(unaffected.cookie));
    assert.equal((await h.call(unaffected, boardPath)).status, 200);
    assert.deepEqual(f.readFixtureSql('SELECT status, score_version AS scoreVersion FROM board_presentation_quizzes WHERE board_id = ? AND id = ?',
      board.id, run), { status: 'draft', scoreVersion: 0 });
    if (lostRole === 'host') {
      expectPrivateDenial(await h.call(publisher, route()), 409, 'presentation_quiz_changed');
      if (connection.socket.readyState !== WebSocket.CLOSED) {
        const closed = once(connection.socket, 'close', { signal: AbortSignal.timeout(4_000) });
        connection.socket.terminate();
        await closed;
      }
      host = await h.verify(host);
      connection = await contributionSocket(h, host);
      await start();
      await select(final);
    } else {
      assert.deepEqual((await h.call(host, route())).data, draft);
      publisher = await h.verify(publisher);
    }

    assert.deepEqual((await h.call(publisher, route())).data, draft);
    const published = await publish();
    assert.equal(published.status, 200, published.data?.code);
    assert.equal(published.data.run.status, 'published');
    assert.ok(published.data.frame.results.nextAfter);
    for (const entry of published.data.frame.results.entries) {
      assert.deepEqual(Object.keys(entry).sort(), ['points', 'pseudonym', 'rank']);
      assert.ok(entry.points >= 500 && entry.points <= 1000);
    }
    assert.deepEqual(f.readFixtureSql(`SELECT status, score_version AS scoreVersion,
      (SELECT count(*) FROM board_presentation_quiz_members WHERE board_id = ? AND run_id = ? AND position IS NOT NULL) AS ranked
      FROM board_presentation_quizzes WHERE board_id = ? AND id = ?`, board.id, run, board.id, run),
    { status: 'published', scoreVersion: 1, ranked: count });
  });
}

/** Présenter, tenir la vue et animer des groupes sous une connexion d’organisation : `renew` prouve de nouveau l’identité, comme depuis un autre onglet. */
async function hostedWorkshop(t) {
  const h = await protectedSharingFixture(t);
  const member = await activityParticipant(h, 'editor');
  const query = tab => [['presentationVeil', '1'], ['followControls', '1'], ['tab', tab], ['page', 'canevif']];
  const open = async (actor, tab = randomUUID()) => {
    const connection = await contributionSocket(h, actor, query(tab));
    const closed = once(connection.socket, 'close', { signal: AbortSignal.timeout(10_000) });
    closed.catch(() => {});
    return { ...connection, actor, tab, closed,
      send: (type, input) => connection.socket.send(JSON.stringify({ type, draftScope: connection.snapshot.draftScope, ...input })) };
  };
  async function renew(page) {
    const actor = await h.verify(page.actor);
    const [code, reason] = await page.closed;
    assert.deepEqual([code, reason.toString()], [1008, 'Session renewed']);
    return actor;
  }
  return { h, member, open, renew };
}
const presents = frame => frame.type === 'shared-presentation';

test('renewing an organization proof keeps the shared presentation, its veil and everyone in it', { timeout: 20_000 }, async t => {
  const { h, member, open, renew } = await hostedWorkshop(t);
  const [host, guest] = [await open(h.owner), await open(member)];
  await workshopFrames(host, ['Accueil', 'Budget']);
  host.send('shared-presentation-start');
  const { id, step } = (await host.waitForFrame(frame => presents(frame) && frame.presentation?.canControl)).presentation;
  host.send('shared-presentation-veil', { id, step, veiled: true });
  await guest.waitForFrame(frame => presents(frame) && frame.presentation?.veiled);
  const seen = guest.frames.length;

  const owner = await renew(host);
  // Personne ne prend la place, pas même un autre onglet du même compte.
  const second = await open(owner);
  const other = (await second.waitForFrame(presents)).presentation;
  assert.deepEqual([other.id, other.veiled, other.canControl], [id, true, undefined]);
  const back = await open(owner, host.tab);
  const state = (await back.waitForFrame(frame => presents(frame) && frame.presentation?.canControl)).presentation;
  assert.deepEqual([state.id, state.veiled], [id, true]);
  // Une personne qui suit renouvelle aussi la sienne : elle retrouve la même présentation, sans la commander.
  const returned = await open(await renew(guest), guest.tab);
  const followed = (await returned.waitForFrame(presents)).presentation;
  assert.deepEqual([followed.id, followed.veiled, followed.canControl], [id, true, undefined]);
  back.send('shared-presentation-veil', { id, step: state.step, veiled: false });
  await returned.waitForFrame(frame => presents(frame) && frame.presentation && !frame.presentation.veiled);
  assert.ok(guest.frames.slice(seen).filter(presents).every(({ presentation }) => presentation?.veiled), 'la présentation s’est arrêtée ou découverte');
});

test('renewing an organization proof keeps the held view and the breakout rooms', { timeout: 20_000 }, async t => {
  const { h, member, open, renew } = await hostedWorkshop(t);
  const [host, guest] = [await open(h.owner), await open(member)];
  const rooms = await workshopFrames(host, ['Groupe A', 'Groupe B']);
  guest.send('follow', { userId: h.owner.id });
  await host.waitForFrame(({ type, count }) => type === 'followers' && count === 1);
  host.send('follow-hold', { active: true });
  await guest.waitForFrame(({ type, active }) => type === 'follow-hold' && active);
  let owner = await renew(host);
  let back = await open(owner, host.tab);
  await back.waitForFrame(({ type, count, hold }) => type === 'followers' && count === 1 && hold);
  assert.ok(!guest.frames.some(({ type }) => type === 'follow-ended'), 'le suivi s’est arrêté');

  back.send('breakout-start', { rooms, assignments: [{ userId: member.id, frameId: rooms[1].frameId }] });
  await guest.waitForFrame(({ type, session }) => type === 'breakout-state' && session?.frameId === rooms[1].frameId);
  owner = await renew(back);
  back = await open(owner, host.tab);
  await back.waitForFrame(({ type, session }) => type === 'breakout-state' && session?.canControl && session.assignments.length === 1);
  const returned = await open(await renew(guest), guest.tab);
  assert.equal((await returned.waitForFrame(({ type }) => type === 'breakout-state')).session?.frameId, rooms[1].frameId);
  assert.ok(!guest.frames.some(({ type, session }) => type === 'breakout-state' && !session), 'les groupes se sont arrêtés');
});

test('a presenter whose right or session really ends does not keep the presentation by renewing a proof', { timeout: 20_000 }, async t => {
  const { h, member, open, renew } = await hostedWorkshop(t);
  const [watcher, host] = [await open(h.owner), await open(member)];
  await workshopFrames(watcher, ['Accueil', 'Budget']);
  const present = async page => {
    page.send('shared-presentation-start');
    return (await page.waitForFrame(frame => presents(frame) && frame.presentation?.canControl)).presentation;
  };
  const stoppedFor = id => {
    const from = watcher.frames.findIndex(frame => presents(frame) && frame.presentation?.id === id);
    return watcher.waitForFrame(frame => presents(frame) && frame.presentation === null && watcher.frames.indexOf(frame) > from);
  };
  let { id } = await present(host);
  await watcher.waitForFrame(frame => presents(frame) && frame.presentation?.id === id);
  const renewed = await renew(host);
  assert.ok(!watcher.frames.some(frame => presents(frame) && frame.presentation === null));
  const role = async (value, expectedRole) => {
    assert.equal((await h.call(h.owner, `${h.boardPath}/share`, { method: 'PATCH', body: { userId: member.id, role: value, expectedRole } })).status, 200);
  };
  await role('viewer', 'editor');
  const back = await open(renewed, host.tab);
  await stoppedFor(id);
  assert.ok(!back.frames.some(frame => presents(frame) && frame.presentation?.canControl), 'la main est revenue sans le droit');

  await role('editor', 'viewer');
  const again = await open(renewed, host.tab);
  ({ id } = await present(again));
  await watcher.waitForFrame(frame => presents(frame) && frame.presentation?.id === id);
  // Une déconnexion n’est pas un renouvellement.
  assert.equal((await h.call(renewed, '/api/auth/logout', { method: 'POST', body: {} })).status, 200);
  assert.equal((await again.closed)[1].toString(), 'Session ended');
  await stoppedFor(id);
});

test('a password alone never links an identity to a member of a workspace that requires one', { timeout: 30_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner, invited, outsider, organization, organizationPath } = h;
  // Membres d’avant l’exigence, sans identité associée.
  for (const { id } of [invited, outsider]) f.executeFixtureSql("INSERT INTO organization_members VALUES (?, ?, 'member')", organization.id, id);
  const link = async (actor, subject, claims) => {
    const start = await f.callPost(linkPath, { password }, actor.cookie);
    assert.equal(start.status, 200);
    return { scope: new URL(start.data.authorizationUrl).searchParams.get('scope'),
      ...await f.complete(f.provider.authorize(start.data.authorizationUrl, subject, claims && { claims }), flowCookie(start.cookies)) };
  };
  const allow = (actor, target, options) => h.call(actor, `${organizationPath}/identity-links/${target.id}`, { method: 'POST', ...options });
  const awaiting = async () => (await h.call(owner, `${organizationPath}/members?details=1`)).data.members.filter(({ awaitsLink }) => awaitsLink).map(({ userId }) => userId).sort();
  assert.deepEqual(await awaiting(), [invited.id, outsider.id].sort());

  for (const claims of [undefined, { email: 'intrus@example.test', email_verified: true }, { email: invited.email, email_verified: false }, { email: invited.email }]) {
    const refused = await link(invited, 'Identite-Intruse', claims);
    assert.equal(refused.location, '/?oidc=reserved', JSON.stringify(claims));
    assert.equal(refused.scope, 'openid email');
  }
  assert.deepEqual(await awaiting(), [invited.id, outsider.id].sort());
  // L’autorisation revient à l’administration de cet espace, identité prouvée.
  assert.equal((await allow(invited, invited)).status, 403);
  assert.equal((await allow(h.passwordOwner, invited)).data.code, 'organization_sso_required');
  assert.equal((await allow(owner, owner)).data.code, 'identity_link_unneeded');
  assert.equal((await allow(owner, { id: randomUUID() })).data.code, 'identity_link_unneeded');
  assert.equal((await allow(owner, invited, { accountId: invited.id })).status, 403);

  assert.equal((await allow(owner, invited)).status, 200);
  assert.equal((await link(outsider, 'Identite-Intruse')).location, '/?oidc=reserved', 'an approval names one person');
  assert.equal((await link(invited, 'Identite-Invitee')).location, '/?oidc=linked');
  assert.deepEqual(await awaiting(), [outsider.id]);
  // L’adresse même du compte, certifiée par le fournisseur, suffit.
  assert.equal((await link(outsider, 'Identite-Exterieure', { email: outsider.email, email_verified: true })).location, '/?oidc=linked');
  const { events } = (await h.call(owner, `${organizationPath}/audit?type=organization.identity_link.allowed`)).data;
  assert.deepEqual(events.map(({ actorId, subjectId }) => [actorId, subjectId]), [[owner.id, invited.id]]);
});

test('an approval to link lasts one day and serves once', { timeout: 30_000 }, async t => {
  const h = await protectedSharingFixture(t);
  const { f, owner, invited, organization, organizationPath } = h;
  f.executeFixtureSql("INSERT INTO organization_members VALUES (?, ?, 'member')", organization.id, invited.id);
  const link = async subject => {
    const start = await f.callPost(linkPath, { password }, invited.cookie);
    return (await f.complete(f.provider.authorize(start.data.authorizationUrl, subject), flowCookie(start.cookies))).location;
  };
  assert.equal((await h.call(owner, `${organizationPath}/identity-links/${invited.id}`, { method: 'POST' })).status, 200);
  assert.equal(await link('Identite-Invitee'), '/?oidc=linked');
  f.executeFixtureSql('DELETE FROM oidc_identities WHERE user_id = ?', invited.id);
  assert.equal(await link('Identite-Seconde'), '/?oidc=reserved', 'used once');

  // Une personne désactivée retrouvera l’espace à sa réactivation : ni son mot de passe ni une autorisation déjà donnée n’y associe une identité.
  const allow = async () => (await h.call(owner, `${organizationPath}/identity-links/${invited.id}`, { method: 'POST' })).status;
  const allowed = async () => (await h.call(owner, `${organizationPath}/audit?type=organization.identity_link.allowed`)).data.events.length;
  const until = async () => (await h.call(owner, `${organizationPath}/identity-links/${invited.id}`, { method: 'POST' })).data.expiresAt;
  const first = await until();
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(await until(), first, 'repeating it does not extend it');
  assert.deepEqual([await allow(), await allow(), await allowed()], [200, 200, 2], 'repeating an approval still standing writes no line');
  f.executeFixtureSql('CREATE TABLE IF NOT EXISTS organization_member_suspensions (organization_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (organization_id, user_id)) STRICT, WITHOUT ROWID');
  f.executeFixtureSql('DELETE FROM organization_members WHERE user_id = ?', invited.id);
  f.executeFixtureSql('INSERT INTO organization_member_suspensions VALUES (?, ?)', organization.id, invited.id);
  // Personne ne peut l’autoriser : la page lui dit de demander sa réactivation.
  assert.equal(await allow(), 409);
  assert.equal(await link('Identite-Seconde'), '/?oidc=suspended');
  f.executeFixtureSql('DELETE FROM organization_member_suspensions');
});
