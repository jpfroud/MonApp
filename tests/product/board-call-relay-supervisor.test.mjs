import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRelaySupervisor, createRelaySupervisorServer } from '../../scripts/board-call-relay-supervisor.mjs';

function fixture(leaseDurationMs, clock) {
  const child = new EventEmitter();
  const signals = [];
  child.kill = signal => { signals.push(signal); child.emit('test-signal', signal); return true; };
  let launches = 0;
  const supervisor = createRelaySupervisor({ leaseDurationMs, clock, spawnRelay() { launches++; return child; } });
  return { child, signals, supervisor, launches: () => launches };
}

test('reports shutdown only after the exact owned process exits and never starts a replacement', async () => {
  const { child, signals, supervisor, launches } = fixture();
  const { id } = supervisor.describe();
  assert.equal(supervisor.describe().state, 'starting');
  supervisor.start();
  child.emit('spawn');
  assert.deepEqual(supervisor.describe(), { id, state: 'running' });
  assert.equal(await supervisor.stop(randomUUID(), 100), 'instance-mismatch');
  assert.deepEqual(signals, []);
  const first = supervisor.stop(id, 500);
  const second = supervisor.stop(id, 500);
  assert.deepEqual(signals, ['SIGTERM']);
  assert.equal(supervisor.describe().state, 'stopping');
  assert.equal(await Promise.race([first, Promise.resolve('pending')]), 'pending');
  child.emit('exit', null, 'SIGTERM');
  assert.deepEqual(await Promise.all([first, second]), ['stopped', 'stopped']);
  assert.equal(await supervisor.stop(id, 20), 'stopped');
  supervisor.start();
  assert.equal(launches(), 1);
});

test('escalates on the shorter budget and keeps a late exit out of the expired proof', async () => {
  const { child, signals, supervisor } = fixture();
  supervisor.start();
  child.emit('spawn');
  const { id } = supervisor.describe();
  const first = supervisor.stop(id, 500);
  const second = supervisor.stop(id, 30);
  assert.deepEqual(signals, ['SIGTERM', 'SIGKILL']);
  assert.deepEqual(await Promise.all([first, second]), ['unconfirmed', 'unconfirmed']);
  assert.equal(supervisor.describe().state, 'stopping');
  child.emit('exit', null, 'SIGKILL');
  assert.equal(await supervisor.stop(id, 30), 'stopped');
});

test('a failed spawn never becomes proof of shutdown', async () => {
  const { child, signals, supervisor } = fixture();
  supervisor.start();
  child.emit('error', new Error('test spawn error'));
  assert.equal(supervisor.describe().state, 'failed');
  assert.equal(await supervisor.stop(supervisor.describe().id, 100), 'unconfirmed');
  assert.deepEqual(signals, []);
});

test('a real child exit is observed before the stop reply', { timeout: 3_000 }, async t => {
  let child;
  let exited = false;
  const supervisor = createRelaySupervisor({ spawnRelay() {
    child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1_000)'], { shell: false, stdio: 'ignore' });
    child.once('exit', () => { exited = true; });
    return child;
  } });
  t.after(() => { if (child && !exited) child.kill('SIGKILL'); });
  supervisor.start();
  await once(child, 'spawn');
  assert.equal(supervisor.describe().state, 'running');
  assert.equal(await supervisor.stop(supervisor.describe().id, 1_000), 'stopped');
  assert.ok(exited);
});

test('the first running owner can renew and expiration stops the child without transferring ownership', async () => {
  const { child, supervisor, signals } = fixture(35);
  const { id } = supervisor.describe();
  const holder = randomUUID();
  const other = randomUUID();
  assert.equal(supervisor.lease(id, holder), 'unconfirmed');
  supervisor.start();
  child.emit('spawn');
  assert.equal(supervisor.lease(randomUUID(), holder), 'instance-mismatch');
  assert.equal(supervisor.lease(id, holder), 'running');
  assert.equal(supervisor.lease(id, holder), 'running');
  assert.equal(supervisor.lease(id, other), 'holder-mismatch');
  assert.deepEqual(supervisor.describe(), { id, state: 'running' });
  assert.deepEqual(signals, []);
  assert.deepEqual(await once(child, 'test-signal'), ['SIGTERM']);
  assert.equal(supervisor.lease(id, holder), 'unconfirmed');
  assert.equal(supervisor.lease(id, other), 'unconfirmed');
  child.emit('exit', null, 'SIGTERM');
  assert.equal(supervisor.lease(id, holder), 'unconfirmed');
  assert.equal(supervisor.describe().state, 'stopped');
});

test('lease renewal moves its deadline and an elapsed lease cannot be renewed', () => {
  let time = 0;
  const { child, supervisor, signals } = fixture(undefined, () => time);
  const { id } = supervisor.describe();
  const holder = randomUUID();
  supervisor.start();
  child.emit('spawn');
  assert.equal(supervisor.lease(id, holder), 'running');
  time = 2_900;
  assert.equal(supervisor.lease(id, holder), 'running');
  time = 3_000;
  assert.equal(supervisor.describe().state, 'running');
  assert.deepEqual(signals, []);
  time = 5_900;
  assert.equal(supervisor.lease(id, holder), 'unconfirmed');
  assert.deepEqual(signals, ['SIGTERM']);
  assert.equal(supervisor.describe().state, 'stopping');
  child.emit('exit', null, 'SIGTERM');
});

test('the private HTTP channel rejects invalid requests and acknowledges only confirmed exit', async t => {
  const { child, signals, supervisor } = fixture();
  const server = createRelaySupervisorServer(supervisor);
  const directory = await mkdtemp(join(tmpdir(), 'monapp-relay-'));
  const endpoint = process.platform === 'win32' ? `\\\\.\\pipe\\monapp-relay-${randomUUID()}` : join(directory, 'relay.sock');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rmdir(directory);
  });
  server.listen(endpoint);
  await once(server, 'listening');
  supervisor.start();
  child.emit('spawn');

  function call(method, path, body) {
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? null : JSON.stringify(body);
      const headers = payload === null ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) };
      const outgoing = request({ socketPath: endpoint, method, path, headers, agent: false }, incoming => {
        let response = '';
        incoming.setEncoding('utf8');
        incoming.on('data', chunk => { response += chunk; });
        incoming.on('error', reject);
        incoming.on('end', () => resolve([incoming.statusCode, JSON.parse(response)]));
      });
      outgoing.on('error', reject);
      outgoing.end(payload);
    });
  }

  const { id } = supervisor.describe();
  const holderId = randomUUID();
  assert.deepEqual(await call('GET', '/instance'), [200, { id, state: 'running' }]);
  assert.deepEqual(await call('GET', '/instance?extra=1'), [404, { error: 'not-found' }]);
  assert.deepEqual(await call('POST', '/instance/lease', { id, holderId, ttl: 30 }), [400, { error: 'invalid-request' }]);
  assert.deepEqual(await call('POST', '/instance/lease', { id, holderId }), [200, { id, holderId, state: 'running' }]);
  assert.deepEqual(await call('POST', '/instance/lease', { id, holderId: randomUUID() }), [409, { error: 'holder-mismatch' }]);
  assert.deepEqual(await call('POST', '/instance/stop', { id, budgetMs: 5001 }), [400, { error: 'invalid-request' }]);
  assert.deepEqual(await call('POST', '/instance/stop', { id, budgetMs: 100, pid: 1 }), [400, { error: 'invalid-request' }]);
  assert.deepEqual(await call('POST', '/instance/stop', { id: randomUUID(), budgetMs: 100 }), [409, { error: 'instance-mismatch' }]);
  assert.deepEqual(signals, []);
  assert.deepEqual(await call('POST', '/instance/stop', { id, budgetMs: 30 }), [503, { id, state: 'unconfirmed' }]);
  assert.deepEqual(signals, ['SIGTERM', 'SIGKILL']);
  child.emit('exit', null, 'SIGKILL');
  assert.deepEqual(await call('POST', '/instance/stop', { id, budgetMs: 100 }), [200, { id, state: 'stopped' }]);
});
