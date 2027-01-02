import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { createAuth } from '../../server/auth.mjs';
import { memoryLimits } from '../support/shared-state.mjs';
import { createPublicIngress } from '../../server/public-ingress.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const canonicalOrigin = 'https://boards.example.test:8443';
const canonicalHost = 'boards.example.test:8443';
const envNames = ['CANEVIF_PUBLIC_ORIGIN', 'CANEVIF_TRUSTED_PROXY_IPS', 'CANEVIF_OIDC_ISSUER',
  'CANEVIF_OIDC_CLIENT_ID', 'CANEVIF_OIDC_CLIENT_SECRET', 'NODE_ENV'];

async function fixture(t, env, options = {}) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  const saved = new Map(envNames.map(name => [name, process.env[name]]));
  function setEnvironment(values) {
    for (const name of envNames) {
      if (values.get(name) === undefined) delete process.env[name];
      else process.env[name] = values.get(name);
    }
  }
  let started;
  setEnvironment(new Map(Object.entries(env)));
  try { started = startServer(database.path, { secureCookies: true, ...options }); }
  finally { setEnvironment(saved); }
  app = await started;
  return app;
}

async function readHttp(app, path, { headers = {}, method = 'GET', body } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const fields = payload === undefined ? headers : {
    ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload),
  };
  return new Promise((resolve, reject) => {
    const request = httpRequest(`${app.url}${path}`, { method, headers: fields }, response => {
      response.setEncoding('utf8');
      let text = '';
      response.on('data', chunk => { text += chunk; });
      response.on('error', reject);
      response.on('end', () => {
        try {
          resolve({ status: response.statusCode, headers: response.headers, data: text ? JSON.parse(text) : null });
        } catch (error) { reject(error); }
      });
    });
    request.on('error', reject);
    request.end(payload);
  });
}

async function upgrade(app, boardId, headers) {
  return new Promise((resolve, reject) => {
    const connection = new WebSocket(`${app.url.replace(/^http/u, 'ws')}/api/boards/${boardId}/live`, { headers, handshakeTimeout: 3000 });
    connection.on('error', reject);
    connection.once('open', () => { connection.close(); resolve(101); });
    connection.once('unexpected-response', (_request, response) => {
      response.resume();
      resolve(response.statusCode);
      connection.terminate();
    });
  });
}

function nativeRequest(peer, headersDistinct = {}) {
  return { socket: { remoteAddress: peer }, headersDistinct };
}

test('an optional public origin is a canonical HTTPS origin and trusted peers are exact address literals', () => {
  for (const origin of [
    'http://boards.example.test', 'https://name@boards.example.test', 'https://boards.example.test/?',
    'https://boards.example.test/#', 'https://boards.example.test/room/..', 'https://boards.example.test:443',
    'https://boards.example.test,https://other.example.test', ` ${canonicalOrigin}`, ' ',
  ]) assert.throws(() => createPublicIngress({ CANEVIF_PUBLIC_ORIGIN: origin }), /CANEVIF_PUBLIC_ORIGIN must be an address/u);
  for (const addresses of ['10.0.0.0/8', 'localhost', '127.0.0.1:443', '[::1]', 'fe80::1%eth0', '127.0.0.1,', ' ']) {
    assert.throws(() => createPublicIngress({ CANEVIF_TRUSTED_PROXY_IPS: addresses }), /exact IP addresses/u);
  }
  const ingress = createPublicIngress({ CANEVIF_PUBLIC_ORIGIN: `${canonicalOrigin}/` });
  assert.equal(ingress.allowsHost(nativeRequest('127.0.0.1', { host: [canonicalHost] })), true);
  assert.equal(ingress.allowsHost(nativeRequest('127.0.0.1', { host: [canonicalHost, canonicalHost] })), false);
});

test('the canonical Host and raw Origin policy is shared by the API and WebSocket upgrade', async t => {
  const app = await fixture(t, { CANEVIF_PUBLIC_ORIGIN: canonicalOrigin });
  const same = { Host: canonicalHost, Origin: canonicalOrigin, 'Sec-Fetch-Site': 'same-origin' };
  assert.equal((await readHttp(app, '/api/health', { headers: same })).status, 200);
  assert.equal((await readHttp(app, '/api/health', { headers: { Host: canonicalHost.toUpperCase(), 'Sec-Fetch-Site': 'none' } })).status, 200);
  assert.equal((await readHttp(app, '/api/health', { headers: { Host: canonicalHost } })).status, 200);
  assert.equal((await readHttp(app, '/api/health', { headers: { ...same, 'X-Forwarded-Host': 'secondary.example.test', 'X-Forwarded-Proto': 'http' } })).status, 200);
  const denied = [
    { ...same, Host: 'boards.example.test' }, { ...same, Host: '127.0.0.1', 'X-Forwarded-Host': canonicalHost },
    { ...same, Origin: `http://${canonicalHost}` }, { ...same, Origin: 'https://boards.example.test' },
    { ...same, Origin: `${canonicalOrigin}/` }, { ...same, Origin: `${canonicalOrigin}/room/..` },
    { ...same, Origin: `${canonicalOrigin}?` }, { ...same, Origin: 'null' }, { ...same, Origin: '' },
    { ...same, Origin: [canonicalOrigin, canonicalOrigin] },
    { ...same, 'Sec-Fetch-Site': 'same-site' }, { ...same, 'Sec-Fetch-Site': 'cross-site' },
    { Host: canonicalHost, 'Sec-Fetch-Site': 'same-site' }, { ...same, 'Sec-Fetch-Site': ['same-origin', 'same-origin'] },
    ['Host', canonicalHost, 'Host', 'second.example.test'],
  ];
  for (const headers of denied) {
    const response = await readHttp(app, '/api/health', { headers });
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'invalid_origin');
  }

  const joined = await readHttp(app, '/api/auth/register', { headers: same, method: 'POST', body: {
    name: 'Alice', email: 'alice@ingress.example.test', password: randomUUID(),
  } });
  assert.equal(joined.status, 201);
  const Cookie = joined.headers['set-cookie'][0].split(';')[0];
  const created = await readHttp(app, '/api/boards', { headers: { ...same, Cookie }, method: 'POST', body: { name: 'Tableau de vérification' } });
  assert.equal(created.status, 201);
  const { id } = created.data.board;
  assert.equal(await upgrade(app, id, { ...same, Cookie }), 101);
  assert.equal(await upgrade(app, id, { Host: canonicalHost, Cookie }), 101);
  assert.equal(await upgrade(app, id, { ...same, Cookie, Origin: `http://${canonicalHost}` }), 403);
  assert.equal(await upgrade(app, id, { Host: 'internal.example.test', 'X-Forwarded-Host': canonicalHost, Cookie }), 403);
  assert.equal(await upgrade(app, id, { ...same, Cookie, 'Sec-Fetch-Site': 'same-site' }), 403);
});

test('trusted peer resolution accepts one literal forwarded address and preserves both auth rate buckets', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const ingress = createPublicIngress({ CANEVIF_TRUSTED_PROXY_IPS: '127.0.0.1, 2001:0db8::2' });
  const forwarded = value => ({ 'x-forwarded-for': [value] });
  const proxy = (value, peer = '127.0.0.1') => nativeRequest(peer, forwarded(value));
  assert.equal(ingress.clientAddress(proxy('192.0.2.25', '::FFFF:7f00:1')), '192.0.2.25');
  assert.equal(ingress.clientAddress(proxy('2001:0db8:0:0::4', '2001:db8:0::2')), '2001:db8::4');
  assert.equal(ingress.clientAddress(proxy('192.0.2.25', '192.0.2.98')), '192.0.2.98');
  for (const headers of [
    forwarded('192.0.2.25, 192.0.2.27'), forwarded('malformed'), forwarded('[2001:db8::4]'),
    forwarded('192.0.2.25:443'), forwarded('fe80::1%eth0'), { 'x-forwarded-for': ['192.0.2.25', '192.0.2.25'] },
    { ...forwarded('192.0.2.25'), forwarded: ['for=192.0.2.27'] }, { ...forwarded('192.0.2.25'), 'x-real-ip': ['192.0.2.27'] },
  ]) assert.equal(ingress.clientAddress(nativeRequest('127.0.0.1', headers)), '127.0.0.1');
  assert.equal(ingress.clientAddress(nativeRequest('::ffff:127.0.0.1')), '127.0.0.1');

  const lookup = new Error('Lookup marker');
  const auth = createAuth({ userByEmail() { throw lookup; } }, {
    authRateLimit: true, limits: memoryLimits(Date.now), secureCookies: true, clientAddress: ingress.clientAddress,
  });
  for (let i = 0; i < 60; i++) await auth.throttleOidc(proxy('2001:db8::4'), { local: true });
  await assert.rejects(auth.throttleOidc(proxy('2001:0db8:0::4'), { local: true }), { status: 429 });
  for (let i = 0; i < 510; i++) await auth.throttleOidc(proxy('2001:db8::4'));
  await assert.rejects(auth.throttleOidc(proxy('2001:0db8:0::4')), { status: 429 });
  await assert.rejects(auth.throttleOidc(proxy('2001:db8::5')), { status: 429 }); // Même abonné : un /64 entier.
  await assert.doesNotReject(auth.throttleOidc(proxy('2001:db8:0:5::5')));
  await assert.doesNotReject(auth.throttleOidc(proxy('2001:db8::4, 192.0.2.27')));
  // A sign-in waits five minutes: what one network starts across two windows stays bounded.
  const greedy = proxy('2001:db8:0:6::6');
  await auth.throttleOidc(greedy);
  t.mock.timers.tick(5 * 60 * 1000 - 1000);
  let waiting = 0;
  const insist = async () => { for (let i = 0; i < 1100; i++) try { await auth.throttleOidc(greedy); waiting++; } catch (error) { assert.equal(error.status, 429); } };
  await insist();
  t.mock.timers.tick(1000);
  await insist();
  assert.ok(waiting > 1000 && waiting < 1024, `${waiting} connexions en attente`);

  const attempt = (request, index) => auth.login(request, null, { email: `test-${index}@ingress.example.test`, password: 'fixture' });
  for (let i = 0; i < 500; i++) await assert.rejects(attempt(proxy('192.0.2.25'), i), error => error === lookup);
  await assert.rejects(attempt(proxy('::ffff:c000:219'), 501), { status: 429 });
  await assert.rejects(attempt(proxy('192.0.2.26'), 502), error => error === lookup);
});

test('OIDC callbacks keep the cross-site exception and a generic result with an unrecognized preserved Host', async t => {
  const origin = 'https://127.0.0.1:4495';
  const app = await fixture(t, { NODE_ENV: 'test' }, { oidcTest: {
    env: { CANEVIF_OIDC_ISSUER: 'https://127.0.0.1:4496/identity', CANEVIF_OIDC_CLIENT_ID: 'fixture',
      CANEVIF_OIDC_CLIENT_SECRET: 'fixture-secret', CANEVIF_PUBLIC_ORIGIN: origin },
    fetch() { throw new Error('An invalid callback must not use discovery'); },
  } });
  const callback = '/api/auth/oidc/callback';
  const headers = { Host: new URL(origin).host, Origin: 'https://127.0.0.1:4496', 'Sec-Fetch-Site': 'cross-site' };
  const denied = await readHttp(app, '/api/auth/oidc/config', { headers });
  assert.equal(denied.status, 403);
  for (const fields of [headers, { ...headers, Host: '127.0.0.1:4080', 'X-Forwarded-Host': headers.Host },
    ['Host', headers.Host, 'Host', '127.0.0.1:4080'],
  ]) {
    const reply = await readHttp(app, callback, { headers: fields });
    assert.equal(reply.status, 303);
    assert.equal(reply.headers.location, '/?oidc=error');
    assert.equal(reply.headers['cache-control'], 'no-store');
    assert.equal(reply.headers['set-cookie'], undefined);
  }
});

test('production secure cookies without a configured public origin still allow the loopback runtime smoke', async t => {
  const app = await fixture(t, { NODE_ENV: 'production' });
  assert.equal((await readHttp(app, '/api/health')).status, 200);
  const registered = await readHttp(app, '/api/auth/register', { method: 'POST', body: {
    name: 'Clémence', email: 'clemence@ingress.example.test', password: randomUUID(),
  } });
  assert.equal(registered.status, 201);
  assert.match(registered.headers['set-cookie'][0], /; Secure$/u);
  assert.equal((await readHttp(app, '/api/auth/oidc/config')).data.enabled, false);
});

test('une sonde qui ne porte pas le nom public se dit une fois dans le journal, sans recopier le nom reçu', async t => {
  const app = await fixture(t, { CANEVIF_PUBLIC_ORIGIN: canonicalOrigin });
  const told = t.mock.method(console, 'error', () => {});
  const lines = () => told.mock.calls.map(({ arguments: [line] }) => String(line)).filter(line => line.includes('health probe'));
  assert.equal((await readHttp(app, '/api/boards', { headers: { Host: '10.0.0.7:4173' } })).status, 403);
  assert.deepEqual(lines(), []);
  for (let turn = 0; turn < 3; turn++) assert.equal((await readHttp(app, '/api/health', { headers: { Host: '10.0.0.7:4173' } })).status, 403);
  assert.equal(lines().length, 1);
  assert.match(lines()[0], /boards\.example\.test:8443/u);
  assert.doesNotMatch(lines()[0], /10\.0\.0\.7/u);
  assert.equal((await readHttp(app, '/api/health', { headers: { Host: canonicalHost } })).status, 200);
});
