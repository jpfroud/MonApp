import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createBoardCallAdmissions } from '../../server/board-call-admissions.mjs';
import { createBoardCallSignal } from '../../server/board-call-signal.mjs';
import { respondToBoardCallValidation } from '../../server/board-call-signal-validate.mjs';

const token = 'synthetic-media-ticket';
const cookie = '__Host-canevif_session=synthetic-cookie';

async function localServer(testContext, handler) {
  const server = createServer(handler).listen(0, '127.0.0.1');
  testContext.after(() => {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    return closed;
  });
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

async function fixture(t, relay, options = {}) {
  const registry = createBoardCallAdmissions('generation');
  const { admission } = registry.reserve({ accountId: 'account', sessionId: 'session', socket: {} });
  assert(registry.activate(admission));
  const gate = new AbortController();
  const roomName = 'synthetic-room';
  const requests = [];
  const relayOrigin = await localServer(t, (request, response) => {
    requests.push({ path: new URL(request.url, relayOrigin).pathname,
      hasToken: new URL(request.url, relayOrigin).searchParams.get('access_token') === token,
      hasCanevifHeaders: ['cookie', 'authorization', 'origin', 'x-forwarded-host', 'sec-fetch-site']
        .some(name => Object.hasOwn(request.headers, name)) });
    relay(request, response);
  });
  let signal;
  const site = await localServer(t, async (request, response) => {
    const admit = await signal.prepare(request, 'validate');
    await respondToBoardCallValidation({ response, permit: options.wrap?.(admit) ?? admit,
      fence: () => registry.isActive(admission), admissionSignal: gate.signal, timeoutMs: options.timeoutMs });
  });
  signal = createBoardCallSignal({ publicOrigin: site.replace('http:', 'https:'), relayOrigin,
    verifyMediaToken: credential => credential === token ? {
      mediaIdentity: admission.mediaIdentity, roomName, expiresAt: Date.now() + 60_000,
    } : null,
    resolveAdmission: request => request.headers.cookie === cookie && registry.isActive(admission) ? { admission, roomName } : null,
  });
  return { requests,
    validate: (path = '/signal/rtc/v1/validate', query = `access_token=${token}&join_request=YWJjZA`, signal = AbortSignal.timeout(3600)) =>
      fetch(`${site}${path}?${query}`, { headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' }, signal }),
    revoke: () => registry.fence(admission),
    abort: () => gate.abort(),
  };
}

test('only the authorized SDK validation is sent while Canevif secrets and relay headers stay separate', async t => {
  const f = await fixture(t, (_, response) => {
    response.writeHead(200, { 'Set-Cookie': 'relay_cookie=synthetic', 'X-Relay-Context': 'synthetic' });
    response.end('success');
  });
  const first = await f.validate();
  assert.equal(first.status, 200);
  assert.equal(await first.text(), 'success');
  assert.equal(first.headers.get('Cache-Control'), 'no-store');
  assert.equal(first.headers.has('Set-Cookie'), false);
  assert.equal(first.headers.has('X-Relay-Context'), false);
  const legacy = await f.validate('/signal/rtc/validate', `access_token=${token}&reconnect=1&sid=synthetic`);
  assert.equal(legacy.status, 200);
  assert.equal((await f.validate('/signal/rtc/v1')).status, 403);
  assert.equal((await f.validate(undefined, 'access_token=invalid&join_request=YWJjZA')).status, 403);
  assert.deepEqual(f.requests, [
    { path: '/rtc/v1/validate', hasToken: true, hasCanevifHeaders: false },
    { path: '/rtc/validate', hasToken: true, hasCanevifHeaders: false },
  ]);
});

test('relay redirects, details, and invalid success bodies are replaced by fixed responses', async t => {
  let code = 404;
  const f = await fixture(t, (_, response) => {
    response.writeHead(code, { Location: '/must-not-follow', 'Set-Cookie': 'relay=synthetic' });
    response.end('synthetic private response with a room name or an invalid success word');
  });
  for (const [incoming, expected] of [[404, 403], [401, 401], [429, 429], [302, 503], [200, 503]]) {
    code = incoming;
    const result = await f.validate();
    assert.equal(result.status, expected);
    assert.doesNotMatch(await result.text(), /synthetic|room name/u);
    assert.equal(result.headers.has('Location'), false);
    assert.equal(result.headers.has('Set-Cookie'), false);
  }
  assert.equal(f.requests.length, 5);
});

test('revocation while awaiting a successful relay validation wins', async t => {
  const started = Promise.withResolvers();
  const f = await fixture(t, (_, response) => started.resolve(response));
  const reply = f.validate();
  const upstream = await started.promise;
  assert(f.revoke());
  upstream.end('success');
  assert.equal((await reply).status, 403);
});

test('the final synchronous fence rejects a permit withdrawn after its asynchronous recheck', async t => {
  const f = await fixture(t, (_, response) => response.end('success'), {
    wrap: permit => ({ kind: permit.kind, async forward(sender) {
      const asserted = await permit.forward(sender);
      assert.equal(asserted, 200);
      f.revoke();
      return asserted;
    } }),
  });
  assert.equal((await f.validate()).status, 403);
});

test('the exact admission abort and timeout both close pending relay requests', { timeout: 5000 }, async t => {
  for (const cancelled of [true, false]) {
    const started = Promise.withResolvers();
    const f = await fixture(t, (_, response) => started.resolve({ closed: once(response, 'close') }), { timeoutMs: 350 });
    const reply = f.validate();
    const { closed } = await started.promise;
    if (cancelled) f.abort();
    assert.equal((await reply).status, cancelled ? 403 : 503);
    await closed;
  }
});

test('a disconnected browser closes its pending request to the private relay', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers();
  const f = await fixture(t, (_, response) => started.resolve({ closed: once(response, 'close') }));
  const browser = new AbortController();
  const reply = f.validate(undefined, undefined, browser.signal);
  const rejected = assert.rejects(reply, { name: 'AbortError' });
  const { closed } = await started.promise;
  browser.abort();
  await rejected;
  await closed;
});

test('a forwarder that wakes up after the deadline never opens a relay connection', { timeout: 5000 }, async t => {
  const resume = Promise.withResolvers();
  const finished = Promise.withResolvers();
  const f = await fixture(t, (_, response) => response.end('success'), {
    timeoutMs: 200,
    wrap: permit => ({ kind: permit.kind, async forward(sender) {
      await resume.promise;
      try { return await permit.forward(sender); } finally { finished.resolve(); }
    } }),
  });
  assert.equal((await f.validate()).status, 503);
  resume.resolve();
  await finished.promise;
  assert.deepEqual(f.requests, []);
});
