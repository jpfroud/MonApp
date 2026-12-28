import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBoardCallAdmissions } from '../../server/board-call-admissions.mjs';
import { createBoardCallSignal } from '../../server/board-call-signal.mjs';

const publicOrigin = 'https://board.example.test:8443';
const relayOrigin = 'http://media.internal:7880';
const token = 'synthetic-media-ticket';
const v1 = '/signal/rtc/v1?access_token=' + token + '&join_request=YWJjZA%3D%3D';
const validateV1 = v1.replace('/rtc/v1?', '/rtc/v1/validate?');
const v0 = '/signal/rtc?access_token=' + token + '&auto_subscribe=1&sdk=js&version=2.26.2&protocol=15&client_protocol=1';
const resumeV0 = v0 + '&reconnect=1&sid=synthetic-participant';
const resumeAfterPong = resumeV0 + '&last_pong_timestamp=1798243200123';
const validateV0 = resumeV0.replace('/rtc?', '/rtc/validate?');

function request(kind, url, overrides = {}) {
  return { method: 'GET', url, ...overrides, headersDistinct: {
    host: ['board.example.test:8443'], cookie: ['__Host-canevif_session=synthetic-session'],
    ...(kind === 'upgrade' ? { origin: [publicOrigin], upgrade: ['websocket'] } : { 'sec-fetch-site': ['same-origin'] }),
    ...overrides.headersDistinct,
  } };
}

function fixture() {
  const registry = createBoardCallAdmissions('generation-a');
  const owner = { accountId: 'account-a', sessionId: 'session-a', socket: {} };
  let { admission } = registry.reserve(owner);
  assert(registry.activate(admission));
  const roomName = 'opaque-room';
  let tokenScope = { roomName, mediaIdentity: admission.mediaIdentity,
    expiresAt: Date.now() + 60_000 };
  let resolve = req => req.headersDistinct.cookie?.[0] === '__Host-canevif_session=synthetic-session' && registry.isActive(admission)
    ? { admission, roomName }
    : null;
  const resolvers = [];
  const verifications = [];
  const options = { publicOrigin, relayOrigin,
    verifyMediaToken: async credential => { verifications.push(credential); return credential === token ? tokenScope : null; },
    resolveAdmission: async (req, scope) => { resolvers.push(scope); return resolve(req); },
  };
  return { options, signal: createBoardCallSignal(options), verifications, resolvers,
    reviseProof: changes => { tokenScope = { ...tokenScope, ...changes }; },
    replaceResolver: callback => { resolve = callback; },
    sameAccess: () => ({ admission, roomName }),
    fence: () => registry.fence(admission),
    renew: () => {
      assert(registry.confirmRemoval(admission));
      ({ admission } = registry.reserve(owner));
      assert(registry.activate(admission));
    },
  };
}

test('only observed SDK routes reach the configured relay with their protocol fields', async () => {
  const f = fixture();
  for (const [kind, original, path, protocol, version] of [
    ['upgrade', v0, '/rtc', 'ws:', 'v0'], ['upgrade', resumeV0, '/rtc', 'ws:', 'v0'],
    ['upgrade', resumeAfterPong, '/rtc', 'ws:', 'v0'], ['validate', resumeAfterPong.replace('/rtc?', '/rtc/validate?'), '/rtc/validate', 'http:', 'v0'],
    ['validate', validateV0, '/rtc/validate', 'http:', 'v0'],
    ['upgrade', v1, '/rtc/v1', 'ws:', 'v1'], ['validate', validateV1, '/rtc/v1/validate', 'http:', 'v1'],
  ]) {
    const permit = await f.signal.prepare(request(kind, original), kind);
    assert.deepEqual({ kind: permit.kind, version: permit.version }, { kind, version });
    assert.equal(JSON.stringify(permit).includes(token), false);
    assert.equal(await permit.forward((target, stillAuthorized) => {
      assert.equal(target.host, 'media.internal:7880');
      assert.equal(target.protocol, protocol);
      assert.equal(target.pathname, path);
      assert.equal(target.search, new URL(original, publicOrigin).search);
      assert.equal(typeof stillAuthorized, 'function');
      return 'sent';
    }), 'sent');
    assert.equal(await permit.forward(() => assert.fail('forwarded twice')), null);
  }
  assert.equal(f.verifications.length, 7);
  assert.equal(f.resolvers.length, 14);
  for (const scope of f.resolvers) assert.deepEqual(Object.keys(scope), ['roomName', 'mediaIdentity', 'expiresAt']);
});

test('unrecognized paths, request modes and ambiguous query parameters are rejected before verification', async () => {
  const f = fixture();
  const root = '/signal/rtc/v1?';
  for (const url of [
    v1.replace('/signal/rtc/v1', '/rtc/v1'), v1.replace('/rtc/v1', '/rtc/v2'), v1.replace('/rtc/v1', '/rtc/v1/'),
    v1.replace('/rtc/v1', '/%72tc/v1'), v1.replace('/rtc/v1', '/rtc/../rtc/v1'), publicOrigin + v1, '/' + v1,
    v1 + '#fragment', v1 + '&access_token=' + token, v1 + '&join_request=eA', v1 + '&target=other', v1 + '&',
    v1.replace('access_token', '%61ccess_token'), root + 'join_request=eA', root + 'access_token=',
    root + 'access_token=x%0A&join_request=eA', root + 'access_token=x&join_request=%XX',
    root + 'access_token=x&join_request=' + 'A'.repeat(33_000), v0 + '&sid=synthetic', v0 + '&reconnect=2',
    v0 + '&last_pong_timestamp=1798243200123', resumeV0 + '&last_pong_timestamp=-1', resumeV0 + '&last_pong_timestamp=1e9', resumeV0 + '&last_pong_timestamp=' + '1'.repeat(20),
    resumeAfterPong + '&last_pong_timestamp=2', v1 + '&last_pong_timestamp=1798243200123',
  ]) assert.equal(await f.signal.prepare(request('upgrade', url), 'upgrade'), null);
  assert.equal(await f.signal.prepare(request('upgrade', v1, { method: 'POST' }), 'upgrade'), null);
  assert.equal(await f.signal.prepare(request('upgrade', validateV1), 'upgrade'), null);
  assert.equal(await f.signal.prepare(request('validate', v1), 'validate'), null);
  assert.equal(await f.signal.prepare(request('validate', validateV1, { method: 'HEAD' }), 'validate'), null);
  assert.deepEqual(f.verifications, []);
});

test('upgrades require a single canonical Origin and validation without Origin requires same-origin metadata', async () => {
  const f = fixture();
  for (const headersDistinct of [
    { origin: undefined }, { origin: ['null'] }, { origin: [publicOrigin, publicOrigin] }, { origin: ['https://other.example.test'] },
    { host: ['other.example.test'] }, { host: ['board.example.test:8443', 'board.example.test:8443'] },
    { upgrade: ['websocket', 'websocket'] }, { upgrade: undefined }, { 'sec-fetch-site': ['cross-site'] },
    { authorization: ['Bearer another-token'] },
    { cookie: ['__Host-canevif_session=synthetic-session; theme=dark; __Host-canevif_session=another-session'] },
  ]) assert.equal(await f.signal.prepare(request('upgrade', v1, { headersDistinct }), 'upgrade'), null);
  for (const headersDistinct of [
    { 'sec-fetch-site': undefined }, { 'sec-fetch-site': ['same-origin', 'same-origin'] }, { 'sec-fetch-site': ['same-site'] },
    { origin: [publicOrigin, publicOrigin] }, { origin: ['https://other.example.test'] }, { upgrade: ['websocket'] },
    { host: ['other.example.test'] }, { cookie: ['a=b', 'c=d'] },
  ]) assert.equal(await f.signal.prepare(request('validate', validateV1, { headersDistinct }), 'validate'), null);
  assert.ok(await f.signal.prepare(request('validate', validateV1, { headersDistinct: { origin: [publicOrigin] } }), 'validate'));
  assert.ok(await f.signal.prepare(request('validate', validateV1, { headersDistinct: { origin: [publicOrigin], 'sec-fetch-site': undefined } }), 'validate'));
  assert.equal(f.verifications.length, 2);
});

test('a ticket is only a verified scope and never substitutes for the current authenticated admission', async () => {
  const missing = fixture();
  assert.equal(await missing.signal.prepare(request('upgrade', v1.replace(token, 'unverified')), 'upgrade'), null);
  assert.deepEqual(missing.resolvers, []);
  assert.equal(await missing.signal.prepare(request('upgrade', v1, { headersDistinct: { cookie: undefined } }), 'upgrade'), null);

  for (const [scope, resolution] of [
    [{ mediaIdentity: 'previous-identity' }], [{ roomName: 'previous-room' }], [{ expiresAt: Date.now() - 1 }],
    [{ expiresAt: Number.NaN }], [{}, access => ({ ...access, roomName: 'different-room' })],
    [{}, access => ({ ...access, admission: { ...access.admission, generation: '' } })],
    [{}, access => ({ ...access, admission: { ...access.admission, sessionId: '' } })],
    [{}, access => ({ ...access, admission: { ...access.admission, socket: undefined } })],
  ]) {
    const f = fixture();
    f.reviseProof(scope);
    if (resolution) { const access = f.sameAccess(); f.replaceResolver(() => resolution(access)); }
    assert.equal(await f.signal.prepare(request('upgrade', v1), 'upgrade'), null);
  }

  const failed = fixture();
  failed.replaceResolver(() => { throw new Error('synthetic callback failure'); });
  assert.equal(await failed.signal.prepare(request('validate', validateV1), 'validate'), null);
  const badSignature = createBoardCallSignal({ ...failed.options, verifyMediaToken: () => { throw new Error('Synthetic invalid signature'); } });
  assert.equal(await badSignature.prepare(request('validate', validateV1), 'validate'), null);
});

test('a returning account with a new admission cannot forward a previous permit', async () => {
  const f = fixture();
  const original = request('upgrade', resumeV0);
  const permit = await f.signal.prepare(original, 'upgrade');
  assert.ok(permit);
  assert(f.fence());
  f.renew();
  assert.equal(await permit.forward(() => assert.fail('forwarded a previous admission')), null);
  assert.equal(await f.signal.prepare(original, 'upgrade'), null);
});

test('the same registry admission is required before forwarding and after asynchronous work', async () => {
  const copied = fixture();
  const original = await copied.signal.prepare(request('upgrade', v1), 'upgrade');
  const lookalike = copied.sameAccess();
  copied.replaceResolver(() => ({ ...lookalike, admission: { ...lookalike.admission } }));
  assert.equal(await original.forward(() => assert.fail('forwarded a different admission instance')), null);

  const f = fixture();
  const permit = await f.signal.prepare(request('upgrade', v1), 'upgrade');
  const sent = Promise.withResolvers();
  const wait = Promise.withResolvers();
  const phase = permit.forward(async (_, stillAuthorized) => {
    sent.resolve();
    await wait.promise;
    return stillAuthorized();
  });
  await sent.promise;
  assert(f.fence());
  wait.resolve();
  assert.equal(await phase, false);
});

test('expiry while resolving the current session prevents handing off to the relay', async t => {
  const f = fixture();
  let now = Date.now();
  const expiresAt = now + 60_000;
  f.reviseProof({ expiresAt });
  t.mock.method(Date, 'now', () => now);
  const permit = await f.signal.prepare(request('validate', validateV1), 'validate');
  assert.ok(permit);
  const checking = Promise.withResolvers();
  const finish = Promise.withResolvers();
  f.replaceResolver(async () => { checking.resolve(); await finish.promise; return f.sameAccess(); });
  const handoff = permit.forward(() => assert.fail('forwarded an expired authorization'));
  await checking.promise;
  now = expiresAt;
  finish.resolve();
  assert.equal(await handoff, null);
});

test('transport errors never expose the relay URL or the credential to the caller', async () => {
  const f = fixture();
  const permit = await f.signal.prepare(request('upgrade', v1), 'upgrade');
  await assert.rejects(permit.forward(async target => {
    throw new Error('Synthetic network error at ' + target.href);
  }), error => {
    assert.ok(error.message === 'Signal relay forwarding failed.', 'Expected a generic transport failure');
    assert.ok(error.cause === undefined && !error.stack.includes(token), 'Unexpected transport details');
    return true;
  });
});
