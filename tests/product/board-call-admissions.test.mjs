import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBoardCallAdmissions } from '../../server/board-call-admissions.mjs';

function fixture(index) {
  return {
    accountId: `account-${index}`,
    sessionId: `session-${index}`,
    socket: {},
  };
}

test('one generation reserves at most 25 places and repeats a request only for the same session and socket', async () => {
  const registry = createBoardCallAdmissions('room-1');
  const clients = Array.from({ length: 26 }, (_, index) => fixture(index));
  const result = await Promise.all(clients.map(client => Promise.resolve().then(() => registry.reserve(client))));
  assert.deepEqual(result.map(reply => reply.status), [...Array(25).fill('reserved'), 'call_full']);
  const admissions = result.slice(0, 25).map(({ admission }) => admission);
  assert.equal(new Set(admissions.map(({ mediaIdentity }) => mediaIdentity)).size, 25);
  const [host] = admissions;
  assert.equal(registry.reserve(clients[0]).admission, host);
  assert.equal(registry.reserve({ ...clients[0], socket: {} }).status, 'call_account_joined');
  assert.equal(registry.reserve({ ...clients[0], sessionId: 'other-session' }).status, 'call_account_joined');
  assert.equal(registry.isActive(host), false);
  assert.equal(registry.activate(host), true);
  assert.equal(registry.isActive(host), true);
  assert.equal(registry.reserve(clients[0]).admission, host);
  assert.equal(registry.isActive({ ...host, sessionId: 'other-session' }), false);
  assert.equal(registry.isActive({ ...host, socket: {} }), false);
  assert.equal(registry.isActive({ ...host, generation: 'other-room' }), false);
  assert.equal(registry.confirmRemoval(host), false);
  assert.equal(registry.fence(host), true);
  assert.equal(registry.isActive(host), false);
  assert.equal(registry.reserve(clients[0]).status, 'call_unavailable');
  assert.equal(registry.reserve(clients[25]).status, 'call_full');
  assert.equal(registry.confirmRemoval(host), true);
  assert.equal(registry.reserve(clients[25]).status, 'reserved');
});

test('a late withdrawal and the old media identity cannot affect a new admission with the same account, session and socket', async () => {
  const registry = createBoardCallAdmissions('room-1');
  const client = fixture(1);
  const { admission: previous } = registry.reserve(client);
  assert.equal(registry.activate(previous), true);
  assert.equal(registry.fence(previous), true);
  let releaseOldWithdrawal;
  const delayedWithdrawal = new Promise(resolve => { releaseOldWithdrawal = resolve; })
    .then(() => registry.confirmRemoval(previous));

  assert.equal(registry.confirmRemoval(previous), true);
  const { admission: current } = registry.reserve(client);
  assert.notEqual(current.mediaIdentity, previous.mediaIdentity);
  assert.equal(current.generation, previous.generation);
  assert.equal(registry.activate(current), true);
  releaseOldWithdrawal();
  assert.equal(await delayedWithdrawal, false);
  assert.equal(registry.isActive(previous), false);
  assert.equal(registry.fence(previous), false);
  assert.equal(registry.activate(previous), false);
  assert.equal(registry.isActive(current), true);
});

test('closing a generation fences reservations and active admissions without touching another generation', () => {
  const registry = createBoardCallAdmissions('room-1');
  const other = createBoardCallAdmissions('room-2');
  const host = fixture(1);
  const { admission: active } = registry.reserve(host);
  const { admission: pending } = registry.reserve(fixture(2));
  const { admission: independent } = other.reserve(host);
  assert.equal(registry.activate(active), true);
  assert.equal(other.activate(independent), true);

  assert.deepEqual(registry.close(), [active, pending]);
  assert.equal(registry.activate(pending), false);
  assert.equal(registry.isActive(active), false);
  assert.equal(registry.reserve(fixture(3)).status, 'call_unavailable');
  assert.equal(registry.confirmRemoval(independent), false);
  assert.equal(registry.confirmRemoval(active), true);
  assert.deepEqual(registry.close(), [pending]);
  assert.equal(other.isActive(independent), true);
});
