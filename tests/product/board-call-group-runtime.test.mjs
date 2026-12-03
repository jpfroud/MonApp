import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { createRelaySupervisor, createRelaySupervisorServer } from '../../scripts/board-call-relay-supervisor.mjs';
import { startBoardCallGroup } from '../../server/board-call-group-runtime.mjs';
import { createBoardCallSupervisorClient } from '../../server/board-call-supervisor-client.mjs';

const enabled = {
  MONAPP_BOARD_GROUP_CALLS: '1',
  MONAPP_BOARD_CALLS: '1',
  MONAPP_PUBLIC_ORIGIN: 'https://board.example.test',
  MONAPP_SECURE_COOKIES: '1',
};

function fixture() {
  const instance = randomUUID();
  const inputs = [];
  const scopes = [];
  const leases = [];
  const stops = [];
  let running = true;
  let healthy = true;
  let confirmsStop = true;
  const options = {
    readSecret(path) {
      inputs.push(path);
      return path.endsWith('/api-key') ? 'local-test-key' : 'x'.repeat(48);
    },
    supervisor: {
      async instance() { return { id: instance, state: running ? 'running' : 'stopped' }; },
      async lease(id, holderId) {
        leases.push({id, holderId});
        return running && id === instance;
      },
      async stop(id, deadline) {
        stops.push({ id, deadline, aborted: scopes.at(-1)?.instanceSignal.aborted });
        if (!confirmsStop) return false;
        running = false;
        return id === instance;
      },
    },
    createControl(options) {
      scopes.push(options);
      return {
        async inspectRoom() { return healthy ? 'absent' : undefined; },
        async createRoom() { return true; },
        async deleteRoom() { return 'deleted'; },
        async cutoffParticipant() { return true; },
        async setParticipantScreenSources() { return true; },
      };
    },
  };
  return { instance, options, inputs, scopes, leases, stops, loseControl: () => { healthy = false; },
    refuseStop: () => { confirmsStop = false; } };
}

test('the default and explicit disabled modes do not touch the private relay or its secrets', async () => {
  const f = fixture();
  for (const flag of [undefined, '0']) {
    assert.equal(await startBoardCallGroup({ ...enabled, MONAPP_BOARD_GROUP_CALLS: flag }, f.options), undefined);
  }
  assert.deepEqual(f.inputs, []);
  assert.deepEqual(f.leases, []);
});

test('an absent supervisor or a refused initial lease keeps the group unavailable', async () => {
  for (const replace of [{ instance: async () => null }, { lease: async () => false }]) {
    const f = fixture();
    Object.assign(f.options.supervisor, replace);
    const runtime = await startBoardCallGroup(enabled, f.options);
    assert.equal(runtime.adapter.groupRelay.available(), false);
    assert.equal(runtime.adapter.signal, undefined);
    assert.equal(await runtime.close(), true);
    assert.deepEqual(f.stops, []);
  }
});

test('an invalid group option fails closed without selecting the direct mode', async () => {
  const f = fixture();
  for (const env of [{ ...enabled, MONAPP_BOARD_GROUP_CALLS: 'true' }, { ...enabled, MONAPP_BOARD_CALLS: '0' },
    { ...enabled, MONAPP_PUBLIC_ORIGIN: 'http://board.example.test' }, { ...enabled, MONAPP_SECURE_COOKIES: '0' }]) {
    const runtime = await startBoardCallGroup(env, f.options);
    assert.equal(runtime.adapter.groupRelay.available(), false);
    assert.equal(runtime.adapter.groupRelay.open({ boardId: 'board', generation: 'generation' }), null);
    assert.equal(runtime.adapter.signal, undefined);
    assert.equal(await runtime.close(), true);
  }
  assert.deepEqual(f.inputs, []);
  assert.deepEqual(f.leases, []);
});

test('a configured runtime uses a single exact instance and lease before opening rooms', async () => {
  const f = fixture();
  const runtime = await startBoardCallGroup(enabled, f.options);
  try {
    const { groupRelay, signal } = runtime.adapter;
    assert.equal(groupRelay.available(), true);
    assert.equal(signal.relayOrigin, 'http://media:7880');
    assert.deepEqual(f.inputs, ['/run/secrets/monapp-call-group/api-key', '/run/secrets/monapp-call-group/api-secret']);
    assert.equal(f.leases.length, 1);
    assert.equal(f.leases[0].id, f.instance);
    assert.ok(f.leases[0].holderId);
    assert.ok(Object.isFrozen(f.scopes[0].relayInstance));
    const handle = groupRelay.open({ boardId: 'board', generation: 'generation' });
    assert.equal(handle.relayInstanceId, f.instance);
    assert.equal((await handle.ready).status, 'open');
    assert.equal(groupRelay.isOpen(handle), true);
    assert.equal(await groupRelay.cutoff(handle), true);
    assert.deepEqual(f.stops, []);
  } finally { assert.equal(await runtime.close(), true); }
  assert.equal(f.stops.length, 1);
  assert.equal(f.stops[0].id, f.instance);
  assert.equal(f.stops[0].aborted, true);
});

test('loss of control fences the group before requesting and awaiting a verified stop', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = fixture();
  const runtime = await startBoardCallGroup(enabled, f.options);
  try {
    const { groupRelay } = runtime.adapter;
    const handle = groupRelay.open({ boardId: 'board', generation: 'generation' });
    await handle.ready;
    let notified = 0;
    runtime.onUnavailable(() => {
      assert.equal(groupRelay.available(), false);
      assert.equal(groupRelay.isOpen(handle), false);
      notified++;
    });
    f.loseControl();
    f.refuseStop();
    t.mock.timers.tick(1_000);
    await setImmediate();
    assert.equal(notified, 1);
    assert.equal(f.stops[0].id, f.instance);
    assert.equal(f.stops[0].aborted, true);
    assert.equal(f.leases.length, 1);
    assert.equal(groupRelay.open({ boardId: 'another', generation: 'generation' }), null);
    assert.equal(await groupRelay.verifyStop(handle, performance.now() + 1_000), false);
  } finally { assert.equal(await runtime.close(), false); }
});

test('a late renewal cannot reopen media once the local lease deadline has elapsed', async t => {
  let now = 500;
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = fixture();
  const runtime = await startBoardCallGroup(enabled, f.options);
  const ack = Promise.withResolvers();
  try {
    const { groupRelay } = runtime.adapter;
    const handle = groupRelay.open({ boardId: 'board', generation: 'generation' });
    await handle.ready;
    f.options.supervisor.lease = () => ack.promise;
    now = 1_000;
    t.mock.timers.tick(500);
    await setImmediate();
    now = 3_500;
    assert.equal(groupRelay.available(), false);
    assert.equal(groupRelay.isOpen(handle), false);
    assert.equal(groupRelay.open({ boardId: 'another', generation: 'generation' }), null);
    ack.resolve(true);
    await setImmediate();
    assert.equal(groupRelay.available(), false);
    assert.equal(f.stops.length, 1);
  } finally { assert.equal(await runtime.close(), true); }
});

test('closing the runtime cancels scheduled stop retries and ignores a pending probe result', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = fixture();
  const probe = Promise.withResolvers();
  const makeControl = f.options.createControl;
  let probes = 0;
  f.options.createControl = options => ({
    ...makeControl(options),
    async inspectRoom() { return ++probes === 1 ? 'absent' : probe.promise; },
  });
  const runtime = await startBoardCallGroup(enabled, f.options);
  t.after(() => probe.resolve(undefined));
  t.mock.timers.tick(500);
  await setImmediate();
  assert.equal(probes, 2);
  f.refuseStop();
  assert.equal(await runtime.close(), false);

  probe.resolve('absent');
  t.mock.timers.tick(3_000);
  await setImmediate();
  assert.equal(f.stops.length, 1);
  assert.equal(f.leases.length, 1);
  assert.equal(runtime.blocksPrivateRound, true);
});

test('a shorter concurrent stop budget reaches the same supervisor incarnation', async t => {
  const now = 100;
  t.mock.method(performance, 'now', () => now);
  const f = fixture();
  const longer = Promise.withResolvers();
  const stops = [];
  f.options.supervisor.stop = async (id, deadline) => {
    stops.push({ id, deadline });
    return stops.length === 1 ? longer.promise : true;
  };
  const runtime = await startBoardCallGroup(enabled, f.options);
  try {
    const { groupRelay } = runtime.adapter;
    const handle = groupRelay.open({ boardId: 'board', generation: 'generation' });
    await handle.ready;
    const closing = runtime.close();
    await setImmediate();
    assert.equal(await groupRelay.verifyStop(handle, now + 1_000), true);
    longer.resolve(true);
    assert.equal(await closing, true);
    assert.deepEqual(stops, [{ id: f.instance, deadline: now + 5_000 }, { id: f.instance, deadline: now + 1_000 }]);
  } finally { longer.resolve(true); await runtime.close(); }
});

test('the private client and supervisor agree on the instance, its holder and the stop acknowledgement', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'monapp-group-client-'));
  const endpoint = process.platform === 'win32' ? "\\\\.\\pipe\\monapp-call-test-" + randomUUID() : join(directory, 'relay.sock');
  const child = new EventEmitter();
  child.kill = signal => {
    queueMicrotask(() => child.emit('exit', null, signal));
    return true;
  };
  const supervisor = createRelaySupervisor({ spawnRelay: () => child });
  const server = createRelaySupervisorServer(supervisor);
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rmdir(directory);
  });
  server.listen(endpoint);
  await once(server, 'listening');
  supervisor.start();
  child.emit('spawn');
  const client = createBoardCallSupervisorClient(endpoint);
  const holder = randomUUID();
  const { id, state } = await client.instance();
  assert.equal(state, 'running');
  assert.equal(await client.lease(id, holder), true);
  assert.equal(await client.lease(id, randomUUID()), false);
  assert.equal(await client.stop(randomUUID(), performance.now() + 1_000), false);
  assert.equal(await client.stop(id, performance.now() + 1_000), true);
  assert.deepEqual(await client.instance(), { id, state: 'stopped' });
});
