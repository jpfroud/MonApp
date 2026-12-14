import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { createOidc, oidcCallbackPath } from '../../server/oidc.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';

function fixture(autoLogin = false) {
  const issuer = 'https://127.0.0.1:8000';
  const publicOrigin = new URL('https://127.0.0.1:8001');
  const clientId = 'fixture';
  const secret = randomBytes(32).toString('hex');
  const provider = createOidcTestProvider({ issuer, clientId, clientSecret: secret,
    redirectUri: new URL(oidcCallbackPath, publicOrigin).href, loginScope: autoLogin ? 'openid email profile' : 'openid' });
  let time = Date.now();
  const config = { issuer, issuerUrl: new URL(issuer), clientId, publicOrigin, secret, autoLogin,
    fetch: provider.fetch, now: () => time };
  const auth = { readSession() {}, throttleOidc() {}, startSession: () => ({}),
    completeOidcLogin: (_req, _res, identity) => ({ subject: identity.subject }) };
  const create = (changes) => createOidc({ ...config, ...changes }, auth, { oidcUser: () => ({}) });
  const request = { headers: { host: publicOrigin.host } };
  const response = { appendHeader(_name, value) { request.headers.cookie = value.split(';')[0]; } };
  const source = create();
  async function begin() {
    const { authorizationUrl } = await source.start(request, response, 'login');
    const url = new URL(provider.authorize(authorizationUrl, 'fixture-subject'), publicOrigin);
    const cookie = request.headers.cookie;
    return (service) => {
      request.headers.cookie = cookie;
      return service.callback(request, response, url);
    };
  }
  return { source, create, begin, request, response, provider, secret, expire() { time += 300000; } };
}

test('a drained worker hands off PKCE once and the old worker cannot consume the callback', async () => {
  const { source, create, begin, provider, secret, request } = fixture();
  const callback = await begin();
  const wire = JSON.stringify(source.exportPending());
  assert.ok(!wire.includes(secret) && !wire.includes(request.headers.cookie.split('=')[1]));
  const next = create();
  next.importPending(JSON.parse(wire));
  assert.equal((await callback(source)).location, '/?oidc=error');
  assert.equal((await callback(next)).location, '/');
  assert.throws(() => next.importPending(JSON.parse(wire)), /incompatible/);
  assert.equal((await callback(next)).location, '/?oidc=error');
  assert.equal(provider.calls.filter((path) => path === '/token').length, 1);
});

test('automatic login survives cutover after the code exchange without replaying it', async () => {
  const { source, create, begin, request, response, provider } = fixture(true);
  const callback = await begin();
  assert.equal((await callback(source)).location, '/?oidc=complete');
  const next = create();
  next.importPending(source.exportPending());
  assert.equal((await callback(next)).location, '/?oidc=error');
  assert.deepEqual(await next.finishLogin(request, response, 'complete-login'), { subject: 'fixture-subject' });
  assert.equal(provider.calls.filter((path) => path === '/token').length, 1);
});

test('rejects invalid handoffs without leaking data and allows one rollback to source', async () => {
  const { source, create, begin } = fixture();
  const callback = await begin();
  const packet = source.exportPending();
  const invalid = { message: 'Invalid or incompatible OIDC handoff' };
  for (const changes of [{ autoLogin: true }, { clientId: 'other' }, { issuer: 'https://localhost' },
    { publicOrigin: new URL('https://localhost') }, { secret: randomBytes(32) }]) {
    assert.throws(() => create(changes).importPending(packet), invalid);
  }
  for (const data of [null, { ...packet, version: 2 }, { ...packet, sealed: packet.sealed.slice(2) },
    { ...packet, sealed: 'x'.repeat(4 * 1024 * 1024 + 1) }]) {
    assert.throws(() => create().importPending(data), invalid);
  }
  assert.throws(() => source.importPending(create().exportPending()), invalid);
  source.importPending(packet);
  assert.equal((await callback(source)).location, '/');
  assert.throws(() => source.importPending(packet), invalid);
  const disabled = createOidc(null);
  assert.throws(() => disabled.importPending(packet), invalid);
  const empty = createOidc(null).exportPending();
  assert.throws(() => create().importPending(empty), invalid);
  disabled.importPending(empty);
});

test('expired and claimed flows never reach another token exchange', async () => {
  const { source, create, begin, expire, provider } = fixture();
  const callback = await begin();
  const hold = provider.holdNextExchange();
  const exchange = callback(source);
  await hold.entered;
  const next = create();
  next.importPending(source.exportPending());
  hold.release();
  assert.equal((await exchange).location, '/?oidc=error');
  assert.equal((await callback(next)).location, '/?oidc=error');
  const pending = await begin();
  const packet = source.exportPending();
  expire();
  const successor = create();
  successor.importPending(packet);
  assert.equal((await pending(successor)).location, '/?oidc=error');
  assert.equal(provider.calls.filter((path) => path === '/token').length, 1);
});

test('resuming traffic closes the rollback window even after the next flow is consumed', async () => {
  const { source, begin } = fixture();
  await begin();
  const packet = source.exportPending();
  const callback = await begin();
  assert.equal((await callback(source)).location, '/');
  assert.throws(() => source.importPending(packet), /incompatible/);
});

test('rejects mismatched provider keys and binds proof to the direction of handover', () => {
  const { source, create } = fixture(true);
  const proof = source.handoverProof('source', 'target');
  assert.match(proof, /^[a-f0-9]{64}$/u);
  assert.equal(create().handoverProof('source', 'target'), proof);
  assert.notEqual(source.handoverProof('target', 'source'), proof);
  assert.notEqual(create({ clientId: 'other' }).handoverProof('source', 'target'), proof);
  assert.notEqual(create({ secret: randomBytes(32) }).handoverProof('source', 'target'), proof);
  assert.equal(createOidc(null).handoverProof('source', 'target'), null);
});
