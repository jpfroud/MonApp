import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as send } from 'node:http';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { oidcOptions } from '../../server/oidc.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';
import { installContractsAt } from '../support/contracts.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://127.0.0.1:4897';
const issuer = 'https://127.0.0.1:4898/realm';
const loginScope = 'openid email profile';
const email = 'personne@example.test';
const name = 'Camille Essai';
const claims = { name, email, email_verified: true };
const login = '/api/auth/oidc/';
const sessionName = '__Host-canevif_session';
const flowName = '__Host-canevif-oidc';

async function fixture(t, options = {}) {
  const credential = randomUUID();
  const env = {
    CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_OIDC_CLIENT_ID: 'web', CANEVIF_OIDC_CLIENT_SECRET: credential,
    CANEVIF_OIDC_ISSUER: issuer, CANEVIF_OIDC_AUTO_LOGIN: '1',
  };
  const provider = createOidcTestProvider({ issuer, clientId: 'web', clientSecret: credential, loginScope,
    redirectUri: origin + login + 'callback', metadataChanges: options.metadata });
  let time = Date.now();
  const database = await temporaryDatabase();
  if (options.registry) {
    createStore(database.path).close();
    installContractsAt(database.path, 'organization-sso');
  }
  const prior = process.env.NODE_ENV;
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  process.env.NODE_ENV = 'test';
  try {
    app = await startServer(database.path, { secureCookies: true, oidcTest: { env, now: () => time,
      fetch: (url, init) => new URL(url).pathname === '/realm/userinfo' && options.info
        ? options.info(init) : provider.fetch(url, init) } });
  } finally {
    if (prior === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prior;
  }

  function call(path, cookie, body, requestOrigin = origin, extraHeaders = {}, method) {
    const headers = { host: new URL(origin).host, ...extraHeaders };
    if (cookie) headers.Cookie = cookie;
    const data = body === undefined ? undefined : JSON.stringify(body);
    if (data) Object.assign(headers, { 'Content-Type': 'application/json', Origin: requestOrigin });
    return new Promise((resolve, reject) => {
      const request = send(app.url + path, { method: method ?? (data ? 'POST' : 'GET'), headers }, response => {
        let contents = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { contents += chunk; });
        response.on('error', reject);
        response.on('end', () => {
          const cookieFor = key => (response.headers['set-cookie'] ?? []).find(value => value.startsWith(key + '=') && !value.includes('Max-Age=0'))?.split(';')[0];
          resolve({ status: response.statusCode, data: contents && JSON.parse(contents), location: response.headers.location,
            flow: cookieFor(flowName), session: cookieFor(sessionName), reference: cookieFor('canevif-oidc-ref')?.split('=')[1] });
        });
      });
      request.on('error', reject);
      request.end(data);
    });
  }
  async function begin(subject = 'Member', profile = claims, overrides = {}) {
    const start = await call(login + 'start', undefined, {});
    assert.equal(start.status, 200);
    const params = new URL(start.data.authorizationUrl).searchParams;
    assert.equal(params.has('prompt'), false);
    assert.equal(params.has('max_age'), false);
    const redirect = provider.authorize(start.data.authorizationUrl, subject, { claims: profile, ...overrides });
    const callback = await call(redirect, start.flow);
    assert.equal(callback.status, 303);
    assert.equal(callback.session, undefined);
    return { flow: start.flow, redirect, location: callback.location };
  }
  async function ready(...args) {
    const { flow, location } = await begin(...args);
    assert.equal(location, '/?oidc=complete');
    return flow;
  }
  const complete = flow => call(login + 'complete-login', flow, {});
  const advance = () => { time += 301_000; };
  return { begin, ready, call, complete, advance, provider };
}

test('automatic login is opt-in and requires the complete secure OIDC configuration', () => {
  assert.equal(oidcOptions({ CANEVIF_OIDC_AUTO_LOGIN: '0' }, false), null);
  for (const value of ['', 'true', ' 1', '2']) {
    assert.throws(() => oidcOptions({ CANEVIF_OIDC_AUTO_LOGIN: value }, true), /AUTO_LOGIN/);
  }
  assert.throws(() => oidcOptions({ CANEVIF_OIDC_AUTO_LOGIN: '1' }, true), /Single sign-on: these are all needed together/u);
});

test('one live flow, one account, no password, and the same subject survives changed claims', async t => {
  const { call, ready, complete } = await fixture(t);
  assert.deepEqual((await call(login + 'config')).data, { enabled: true, linked: false, autoLogin: true });
  const flow = await ready();
  assert.equal((await call(login + 'complete-login', flow, {}, issuer)).status, 403);
  assert.equal((await call(login + 'complete-login', flow, { subject: 'caller' })).status, 400);
  const responses = await Promise.all([complete(flow), complete(flow)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 403]);
  const { data, session } = responses.find(r => r.status === 200);
  assert.ok(session);
  assert.deepEqual(data, { user: { id: data.user.id, email, name } });
  assert.deepEqual((await call('/api/auth/me', session)).data, data);
  assert.equal((await call('/api/auth/login', undefined, { email, password: randomUUID() })).status, 401);
  assert.deepEqual((await complete(await ready('Member', { name: 'Changement', email: 'autre@example.test' }))).data, data);
  const duplicate = await complete(await ready('member', { name, email: 'autre@example.test', email_verified: true }));
  assert.notEqual(duplicate.data.user.id, data.user.id);
  assert.equal((await complete(await ready('third'))).status, 401);
});

test('authorized subject without verified mail gets a non-deliverable unique address, no implicit email claim', async t => {
  const { complete, ready } = await fixture(t);
  const first = await complete(await ready('A', {}));
  const second = await complete(await ready('B', { email, email_verified: 'true' }));
  assert.match(first.data.user.email, /@oidc\.invalid$/);
  assert.match(second.data.user.email, /@oidc\.invalid$/);
  assert.notEqual(first.data.user.id, second.data.user.id);
  assert.notEqual(first.data.user.email, second.data.user.email);
  assert.deepEqual((await complete(await ready('A', claims))).data, first.data);
});

test('bound local proof keeps the local account and its password, with no silent link or replay', async t => {
  const { call, ready, complete } = await fixture(t);
  const password = randomUUID();
  const local = await call('/api/auth/register', undefined, { name: 'Compte local', email, password });
  const other = { email: 'tiers@example.test', password: randomUUID() };
  await call('/api/auth/register', undefined, { ...other, name: 'Tiers' });
  const flow = await ready('A', { ...claims, email: email.toUpperCase() });
  const result = await complete(flow);
  assert.equal(result.session, undefined);
  assert.equal(result.data.associationRequired, true);
  assert.deepEqual(Object.keys(result.data).sort(), ['address', 'associationId', 'associationRequired', 'displayName', 'provider']);
  assert.equal(result.data.address, email);
  assert.equal(result.data.provider, issuer);
  assert.equal(result.data.displayName, name);
  const { associationId } = result.data;
  const proof = { associationId, email, password };
  const associate = (body, cookie = flow) => call(login + 'associate', cookie, body);
  assert.equal((await complete(flow)).status, 403);
  assert.equal((await associate(proof, '')).status, 403);
  assert.equal((await associate({ ...proof, associationId: randomUUID() })).status, 403);
  assert.equal((await associate({ ...proof, password: randomUUID() })).status, 401);
  assert.equal((await associate({ ...other, associationId })).status, 401);
  assert.equal((await call(login + 'config', local.session)).data.linked, false);
  const linked = await associate(proof);
  assert.equal(linked.status, 200);
  assert.ok(linked.session);
  assert.deepEqual(linked.data, local.data);
  assert.equal((await associate(proof)).status, 403);
  assert.equal((await call(login + 'config', linked.session)).data.linked, true);
  assert.deepEqual((await complete(await ready('A', {}))).data, local.data);
  assert.deepEqual((await call('/api/auth/login', undefined, { email, password })).data, local.data);
});

test('cancel, failure limit, a second session and expiry do not bind or grant a session', async t => {
  const { call, begin, ready, complete, advance } = await fixture(t);
  const password = randomUUID();
  const local = await call('/api/auth/register', undefined, { name, email, password });
  assert.equal((await begin('A', claims, { invalidSignature: true })).location, '/?oidc=error');
  const current = await ready();
  assert.equal((await complete(current + '; ' + local.session)).status, 409);
  assert.equal((await complete(current)).status, 403);
  for (const action of ['cancel', 'attempts', 'logout', 'expiry']) {
    const flow = await ready();
    const { associationId } = (await complete(flow)).data;
    if (action === 'cancel') assert.equal((await call(login + 'cancel', flow, { associationId })).status, 200);
    if (action === 'attempts') for (const status of [401, 401, 403]) {
      assert.equal((await call(login + 'associate', flow, { associationId, email, password: randomUUID() })).status, status);
    }
    if (action === 'logout') assert.equal((await call('/api/auth/logout', flow, {})).status, 200);
    if (action === 'expiry') advance();
    assert.equal((await call(login + 'associate', flow, { associationId, email, password })).status, 403);
  }
  assert.equal((await call(login + 'config', local.session)).data.linked, false);
});

test('same-origin UserInfo supplies a verified mail only for the subject in the signed token', async t => {
  const { complete, begin, ready } = await fixture(t, { metadata: { userinfo_endpoint: issuer + '/userinfo' },
    info: () => Response.json({ ...claims, sub: 'Valid' }) });
  assert.equal((await begin('Mismatch', {})).location, '/?oidc=error');
  const result = await complete(await ready('Valid', {}));
  assert.equal(result.data.user.email, email);
});

test('unverified address collision needs a fresh proof of the same subject and the exact local password', async t => {
  const { call, ready, complete, provider } = await fixture(t);
  const password = randomUUID();
  const local = await call('/api/auth/register', undefined, { name, email, password });
  for (const [subject, fresh, valid] of [['Another', true, false], ['Same', false, false], ['Same', true, true]]) {
    const first = await ready('Same', { name, email });
    const check = await complete(first);
    assert.ok(check.flow && check.flow !== first);
    assert.equal(check.session, undefined);
    assert.equal(check.data.associationId, undefined);
    assert.equal((await complete(first)).status, 403);
    const params = new URL(check.data.authorizationUrl).searchParams;
    assert.equal(params.get('prompt'), 'login');
    assert.equal(params.get('max_age'), '0');
    const callback = provider.authorize(check.data.authorizationUrl, subject, { claims: fresh ? {} : { auth_time: 1 } });
    const redirect = await call(callback, check.flow);
    assert.equal(redirect.location, valid ? '/?oidc=complete' : '/?oidc=error');
    const result = await complete(check.flow);
    if (!valid) { assert.equal(result.status, 403); continue; }
    assert.equal(result.data.associationRequired, true);
    assert.equal(result.session, undefined);
    const association = await call(login + 'associate', check.flow, { associationId: result.data.associationId, email, password });
    assert.equal(association.status, 200);
    assert.deepEqual(association.data, local.data);
  }
});

test('OIDC accounts retain private palette through a new session with the organization registry installed', async t => {
  const { call, ready, complete } = await fixture(t, { registry: true });
  const user = await complete(await ready());
  assert.equal(user.status, 200);
  const palettePath = '/api/account/color-palette';
  const pin = { 'X-Canevif-Account': user.data.user.id };
  const value = { colors: ['#ffcc11'], revision: 1 };
  assert.deepEqual((await call(palettePath, user.session, undefined, origin, pin)).data, { colors: [], revision: 0 });
  assert.deepEqual((await call(palettePath, user.session, { ...value, revision: 0 }, origin, pin, 'PUT')).data, value);
  const returning = await complete(await ready('Member', { name: 'Changement', email: 'autre@example.test' }));
  assert.equal(returning.data.user.id, user.data.user.id);
  assert.deepEqual((await call(palettePath, returning.session, undefined, origin, pin)).data, value);
  const other = await complete(await ready('Other', { name, email: 'autre@example.test', email_verified: true }));
  assert.notEqual(other.data.user.id, user.data.user.id);
  assert.equal((await call(palettePath, other.session, undefined, origin, pin)).status, 403);
  assert.deepEqual((await call(palettePath, other.session, undefined, origin, { 'X-Canevif-Account': other.data.user.id })).data, { colors: [], revision: 0 });
});

test('a refused sign-in tells the operator why, without repeating what the provider or the person wrote', async t => {
  const lines = [];
  t.mock.method(console, 'error', (...parts) => { lines.push(parts.join(' ')); });
  const coded = reason => new RegExp(`^Canevif sign-in, login: ${reason} \\([0-9A-F]{6}\\)$`, 'u');
  const said = () => lines.splice(0);
  const { begin, call } = await fixture(t);
  assert.equal((await begin()).location, '/?oidc=complete');
  assert.deepEqual(said(), []);

  const past = Math.floor(Date.now() / 1000) - 3600;
  assert.equal((await begin('Late', { ...claims, iat: past, exp: past + 60 })).location, '/?oidc=error');
  assert.match(said().join('\n'), coded('OAUTH_JWT_TIMESTAMP_CHECK_FAILED'));

  for (const [answer, reason] of [['access_denied', 'access_denied'], ['Jean_Dupont', 'provider_error'], [`${email} <refusé>`, 'provider_error']]) {
    const { data, flow } = await call(login + 'start', undefined, {});
    const state = new URL(data.authorizationUrl).searchParams.get('state');
    const refused = await call(`${login}callback?${new URLSearchParams({ error: answer, error_description: email, state })}`, flow);
    assert.equal(refused.location, '/?oidc=error');
    assert.match(refused.reference, /^[0-9A-F]{6}$/u);
    assert.deepEqual(said(), [`Canevif sign-in, login: ${reason} (${refused.reference})`]);
  }
  // Une adresse forgée, sans demande en cours, n’écrit rien.
  const forged = await call(`${login}callback?${new URLSearchParams({ error: 'access_denied', state: 'x' })}`);
  assert.deepEqual([forged.location, forged.reference], ['/?oidc=error', undefined]);
  assert.deepEqual(said(), []);

  const moved = await fixture(t, { metadata: { token_endpoint: 'https://127.0.0.1:4899/token' } });
  assert.equal((await moved.call(login + 'start', undefined, {})).status, 503);
  assert.deepEqual(said(), ['Canevif sign-in, provider discovery: oidc_endpoint_elsewhere']);
});
