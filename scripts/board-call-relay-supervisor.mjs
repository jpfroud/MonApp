import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, lstatSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const socketPath = '/run/monapp-call-control/relay.sock';
const maxBudgetMs = 5_000;
const terminateGraceMs = 400;
const forceLeadMs = 50;
const maxBodyBytes = 256;
const defaultLeaseDurationMs = 3_000;
const instanceIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const validBudget = value => Number.isInteger(value) && value >= 1 && value <= maxBudgetMs;

export function createRelaySupervisor({ spawnRelay, leaseDurationMs = defaultLeaseDurationMs, clock = () => performance.now() }) {
  if (!Number.isInteger(leaseDurationMs) || leaseDurationMs < 1 || leaseDurationMs > defaultLeaseDurationMs) {
    throw new TypeError('Invalid relay lease duration');
  }
  const id = randomUUID();
  const waiters = new Set();
  let state = 'starting';
  let started = false;
  let child;
  let spawned = false;
  let attempt;
  let leaseTimer;
  let leaseHolder;
  let leaseDeadline;

  function settle(outcome) {
    clearTimeout(attempt?.deadlineTimer);
    clearTimeout(attempt?.forceTimer);
    for (const complete of waiters) complete(outcome);
  }

  function signalChild(signal) {
    if (child.exitCode != null || child.signalCode != null) return;
    try { child.kill(signal); } catch { /* The exit event remains the only proof. */ }
  }

  function start() {
    if (started) return;
    started = true;
    try { child = spawnRelay(); } catch {
      state = 'failed';
      return;
    }
    child.once('spawn', () => {
      spawned = true;
      if (state === 'starting') state = 'running';
    });
    child.on('error', () => {
      if (spawned) return;
      state = 'failed';
      settle('unconfirmed');
    });
    child.once('exit', () => {
      clearTimeout(leaseTimer);
      state = 'stopped';
      settle(attempt && clock() >= attempt.deadline ? 'unconfirmed' : 'stopped');
    });
  }

  function armStop(deadline) {
    clearTimeout(attempt.deadlineTimer);
    clearTimeout(attempt.forceTimer);
    attempt.deadline = deadline;
    attempt.deadlineTimer = setTimeout(() => settle('unconfirmed'), Math.max(0, deadline - clock()));
    if (attempt.forced) return;
    const force = () => {
      if (state !== 'stopping') return;
      attempt.forced = true;
      signalChild('SIGKILL');
    };
    const delay = Math.min(attempt.startedAt + terminateGraceMs, deadline - forceLeadMs) - clock();
    if (delay <= 0) force();
    else attempt.forceTimer = setTimeout(force, delay);
  }

  async function stop(target, budgetMs, signal) {
    if (target !== id) return 'instance-mismatch';
    if (!validBudget(budgetMs) || signal?.aborted || !child || state === 'failed') return 'unconfirmed';
    if (state === 'stopped') return 'stopped';
    const now = clock();
    if (attempt && now >= attempt.deadline) return 'unconfirmed';
    const first = !attempt;
    if (first) {
      clearTimeout(leaseTimer);
      attempt = { startedAt: now, deadline: Infinity, forced: false };
      state = 'stopping';
    }
    return new Promise(resolve => {
      const abort = () => complete('unconfirmed');
      function complete(outcome) {
        waiters.delete(complete);
        signal?.removeEventListener('abort', abort);
        resolve(outcome);
      }
      waiters.add(complete);
      signal?.addEventListener('abort', abort, { once: true });
      if (first) signalChild('SIGTERM');
      if (state === 'stopping' && now + budgetMs < attempt.deadline) armStop(now + budgetMs);
    });
  }

  function checkLease(now = clock()) {
    if (state !== 'running' || leaseDeadline === undefined) return;
    clearTimeout(leaseTimer);
    const remaining = leaseDeadline - now;
    if (remaining <= 0) {
      const stopBudget = Math.max(1, Math.floor(maxBudgetMs - defaultLeaseDurationMs + remaining));
      void stop(id, stopBudget);
    }
    else leaseTimer = setTimeout(checkLease, Math.ceil(remaining));
  }

  function lease(target, holder) {
    if (target !== id) return 'instance-mismatch';
    if (typeof holder !== 'string' || !instanceIdPattern.test(holder)) return 'unconfirmed';
    const now = clock();
    checkLease(now);
    if (state !== 'running') return 'unconfirmed';
    if (leaseHolder && leaseHolder !== holder) return 'holder-mismatch';
    leaseHolder = holder;
    leaseDeadline = now + leaseDurationMs;
    checkLease();
    return 'running';
  }

  function describe() {
    checkLease();
    return { id, state };
  }

  return { start, describe, stop, lease };
}

async function readTarget(request) {
  const { headersDistinct } = request;
  const lengths = headersDistinct['content-length'] ?? [];
  const types = headersDistinct['content-type'] ?? [];
  if (lengths.length !== 1 || !/^\d{1,3}$/u.test(lengths[0]) || Number(lengths[0]) > maxBodyBytes
      || types.length !== 1 || types[0].toLowerCase() !== 'application/json' || headersDistinct['transfer-encoding']) return null;

  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > maxBodyBytes) return null;
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (value && Object.keys(value).length === 2 && typeof value.id === 'string'
        && instanceIdPattern.test(value.id)) return value;
  } catch { /* Malformed input stays private and receives a generic refusal. */ }
  return null;
}

export function createRelaySupervisorServer(supervisor) {
  function reply(response, status, value) {
    if (response.destroyed || response.headersSent) return;
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Connection: 'close' });
    response.end(JSON.stringify(value));
  }

  async function handle(request, response) {
    if (request.method === 'GET' && request.url === '/instance') return reply(response, 200, supervisor.describe());
    const forLease = request.url === '/instance/lease';
    if (request.method !== 'POST' || (!forLease && request.url !== '/instance/stop')) return reply(response, 404, { error: 'not-found' });
    const target = await readTarget(request);
    if (!target || (forLease ? typeof target.holderId !== 'string' || !instanceIdPattern.test(target.holderId) : !validBudget(target.budgetMs))) {
      return reply(response, 400, { error: 'invalid-request' });
    }
    const lifetime = new AbortController();
    response.once('close', () => lifetime.abort());
    if (response.destroyed) return;
    const outcome = forLease ? supervisor.lease(target.id, target.holderId) : await supervisor.stop(target.id, target.budgetMs, lifetime.signal);
    if (outcome === 'instance-mismatch' || outcome === 'holder-mismatch') return reply(response, 409, { error: outcome });
    if (outcome === 'running') return reply(response, 200, { id: target.id, holderId: target.holderId, state: outcome });
    return reply(response, outcome === 'stopped' ? 200 : 503, { id: target.id, state: outcome });
  }

  const server = createServer({ headersTimeout: 1_000, requestTimeout: 1_500, connectionsCheckingInterval: 100,
    maxHeaderSize: 1_024, keepAliveTimeout: 1 }, (request, response) => {
    void handle(request, response).catch(() => reply(response, 400, { error: 'invalid-request' }));
  });
  server.maxConnections = 8;
  server.setTimeout(6_500, connection => connection.destroy());
  return server;
}

async function run() {
  if (process.platform !== 'linux' || process.geteuid() === 0 || process.argv.length !== 2) throw new Error('Unsupported runtime');
  const directory = lstatSync(dirname(socketPath));
  if (!directory.isDirectory() || directory.uid !== process.geteuid() || directory.gid !== process.getegid()
      || (directory.mode & 0o7777) !== 0o750) throw new Error('Invalid private socket directory');
  process.umask(0o027);
  const supervisor = createRelaySupervisor({ spawnRelay: () => spawn('/livekit-server', ['--config', '/run/livekit.yaml'], {
    shell: false, stdio: 'ignore', cwd: '/', env: { PATH: '/usr/bin:/bin' },
  }) });
  const server = createRelaySupervisorServer(supervisor);
  const listening = once(server, 'listening');
  server.listen(socketPath);
  await listening;
  try { chmodSync(socketPath, 0o660); } catch (error) {
    server.close();
    throw error;
  }
  supervisor.start();

  let shuttingDown = false;
  async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    const outcome = await supervisor.stop(supervisor.describe().id, maxBudgetMs);
    server.close();
    server.closeAllConnections();
    if (outcome !== 'stopped') process.exitCode = 1;
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch(() => {
    console.error('Démarrage du superviseur média local refusé.');
    process.exitCode = 1;
  });
}
