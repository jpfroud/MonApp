import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('draft keys are session-authorized, private, and stable across login and restart', { timeout: 15_000 }, async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  const [first, second] = await Promise.all([
    request(app.url, '/api/auth/register', { method: 'POST', body: { name: 'Camille', ...credentials } }),
    account(app.url, 'Lou'),
  ]);
  assert.equal(first.status, 201);
  const keyPath = '/api/auth/draft-key';
  const read = (cookie, headers = {}) => fetch(`${app.url}${keyPath}`, {
    method: 'POST', headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers },
  });
  const anonymous = await read(undefined, { Origin: app.url });
  assert.equal(anonymous.status, 401);
  for (const headers of [{ Origin: 'https://elsewhere.example.test' }, { Origin: app.url, 'Sec-Fetch-Site': 'cross-site' }]) {
    const denied = await read(first.cookie, headers);
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).code, 'invalid_origin');
  }

  async function authorized(cookie, userId) {
    const response = await read(cookie, { Origin: app.url });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const payload = await response.json();
    assert.equal(payload.userId, userId);
    assert.match(payload.key, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(Buffer.from(payload.key, 'base64url').length, 32);
    return payload.key;
  }
  const userId = first.data.user.id;
  const [key, parallelKey] = await Promise.all([authorized(first.cookie, userId), authorized(first.cookie, userId)]);
  assert.ok(key === parallelKey, 'Concurrent first requests must agree on a key.');
  assert.ok(key !== await authorized(second.cookie, second.id), 'Different accounts need distinct keys.');
  assert.deepEqual((await request(app.url, '/api/auth/me', { cookie: first.cookie })).data, { user: first.data.user });
  assert.equal((await request(app.url, '/api/auth/logout', { method: 'POST', cookie: first.cookie })).status, 200);
  await app.close();

  app = await startServer(database.path);
  assert.equal((await read(first.cookie, { Origin: app.url })).status, 401);
  const login = await request(app.url, '/api/auth/login', { method: 'POST', body: credentials });
  assert.equal(login.status, 200);
  assert.ok(key === await authorized(login.cookie, userId), 'The account key must survive restart and fresh login.');
});
