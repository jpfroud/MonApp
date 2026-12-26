import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { awaitDrainedRevision } from '../../scripts/browser-load-timing.mjs';
import { chromiumLaunchOptions } from '../../scripts/browser-probe.mjs';

const execute = promisify(execFile);
const runner = fileURLToPath(new URL('../../scripts/browser-load.mjs', import.meta.url));
const marker = '0123456789abcdef';
const fixturePort = 4100;

function declaredProbes(count, pages) {
  return Array.from({ length: count }, (_, index) => ({
    name: `sonde-synthetique-${index + 1}`,
    endpoint: `ws://127.0.0.1:${fixturePort + index + 1}/${marker}${index.toString(16).padStart(16, '0')}`,
    pages,
  }));
}

async function withJson(t, name, data) {
  const directory = await mkdtemp(join(tmpdir(), 'canevif-browser-plan-'));
  const file = join(directory, name);
  t.after(async () => {
    await unlink(file);
    await rmdir(directory);
  });
  await writeFile(file, JSON.stringify(data), { flag: 'wx' });
  return file;
}

function plan(...args) {
  return execute(process.execPath, [runner, '--plan-only', ...args], { timeout: 15_000, windowsHide: true });
}

function assertPlanRefused(promise, message) {
  return assert.rejects(promise, (failure) => {
    assert.equal(failure.code, 1);
    assert.equal(failure.stdout, '');
    assert.match(failure.stderr, message);
    assert.doesNotMatch(failure.stderr, new RegExp(marker));
    return true;
  });
}

test('120 editors can each have an independent Chromium page in the remote plan', async (t) => {
  for (const [count, pages] of [[5, 24], [120, 1]]) {
    const probes = declaredProbes(count, pages);
    const manifest = await withJson(t, 'probes.json', { fixturePort, probes });
    const placements = await withJson(t, 'placements.json', {
      version: 1,
      placements: probes.map(({ name }, index) => ({ probe: name, host: `poste-synthetique-${index % 2 + 1}` })),
    });
    const { stdout, stderr } = await plan('--clients', '120', '--remote-probes', manifest,
      '--physical-manifest', placements, '--dist', join(manifest, 'build-inexistant'));
    const summary = JSON.parse(stdout);
    assert.equal(stderr, '');
    assert.equal(summary.clients, 120);
    assert.equal(summary.browserCount, 120);
    assert.equal(summary.browserProcessCount, count);
    assert.equal(summary.nodeWebSocketClients, 0);
    assert.deepEqual(summary.probes, probes.map(({ name, pages }) => ({ name, pages })));
    assert.equal(summary.hostCount, null);
    assert.equal(summary.physicalPlacementVerified, false);
    assert.equal(summary.physicalPlacementManifest.declaredHostCount, 2);
    assert.doesNotMatch(stdout, new RegExp(`ws://|${marker}`));
  }
});

test('running on one host keeps the original local maximum of 24 pages', async () => {
  const { stdout } = await plan('--clients', '120', '--browsers', '24');
  assert.deepEqual(JSON.parse(stdout), {
    clients: 120,
    browserCount: 24,
    browserProcessCount: 1,
    nodeWebSocketClients: 96,
    probes: [],
    hostCount: 1,
    physicalPlacementVerified: false,
    physicalPlacementManifest: null,
  });
  await assertPlanRefused(plan('--clients', '120', '--browsers', '25'), /browsers doit être compris entre 1 et 24/);
});

test('remote page and instance declarations must agree with the account assignment', async (t) => {
  const manifest = await withJson(t, 'probes.json', { fixturePort, probes: declaredProbes(2, 2) });
  await assertPlanRefused(plan('--clients', '3', '--remote-probes', manifest), /browsers doit être compris entre 1 et 3/);
  await assertPlanRefused(plan('--clients', '4', '--browsers', '3', '--remote-probes', manifest), /doit correspondre au fichier de sondes/);
  await assertPlanRefused(plan('--clients', '4', '--browser-processes', '1', '--remote-probes', manifest), /doit correspondre au fichier de sondes/);
});

test('remote plans retain the per-probe and total ceilings and strict loopback binding', async (t) => {
  const [first, second] = declaredProbes(2, 2);
  const oneExtra = { ...declaredProbes(6, 24)[5], pages: 1 };
  for (const [probes, error] of [
    [[...declaredProbes(5, 24), oneExtra], /jusqu’à 120 pages Chromium au total/],
    [declaredProbes(121, 1), /de 1 à 120 sondes/],
    [declaredProbes(1, 25), /Sonde 1 invalide/],
    [[{ ...first, endpoint: first.endpoint.replace('127.0.0.1', '127.0.0.2') }], /Sonde 1 invalide/],
    [[{ ...first, endpoint: first.endpoint.replace('127.0.0.1', '192.0.2.1') }], /Sonde 1 invalide/],
    [[{ ...first, endpoint: first.endpoint.replace(`:${fixturePort + 1}/`, `:${fixturePort}/`) }], /Sonde 1 invalide/],
    [[first, { ...second, endpoint: first.endpoint }], /Sonde 2 invalide/],
    [[first, { ...second, name: first.name }], /Sonde 2 invalide/],
  ]) {
    const manifest = await withJson(t, 'probes.json', { fixturePort, probes });
    await assertPlanRefused(plan('--clients', '120', '--remote-probes', manifest), error);
  }
});

test('probes opt into the full Chromium channel independently of their window mode', () => {
  assert.deepEqual(chromiumLaunchOptions(), { headless: true });
  assert.deepEqual(chromiumLaunchOptions({ headless: false }), { headless: false });
  assert.deepEqual(chromiumLaunchOptions({ chromiumGpu: true }), { headless: true, channel: 'chromium', args: ['--enable-gpu'] });
  assert.deepEqual(chromiumLaunchOptions({ headless: false, chromiumGpu: true }),
    { headless: false, channel: 'chromium', args: ['--enable-gpu'] });
});

test('only a drain sample received within five seconds of the scheduled ending proves convergence', async () => {
  const endAt = 10_000;
  const budgetMs = 5000;
  let time;
  for (const [firstRead, latency, expected] of [
    [10_000, 13, { revision: 42, elapsedMs: 13 }],
    [14_999, 1, { revision: 42, elapsedMs: 5000 }],
    [14_999, 1.75, { revision: null, elapsedMs: 5000.75 }],
    [14_999, 2, { revision: null, elapsedMs: 5001 }],
    [15_000.25, 0, { revision: null, elapsedMs: 5000.25 }],
    [15_001, 0, { revision: null, elapsedMs: 5001 }],
  ]) {
    time = firstRead;
    let reads = 0;
    const result = await awaitDrainedRevision({ endAt, budgetMs, now: () => time, readRevision: async () => {
      reads++;
      time += latency;
      return 42;
    } });
    assert.deepEqual(result, expected);
    assert.equal(reads, firstRead <= endAt + budgetMs ? 1 : 0);
  }
});

test('drain polling does not extend the scheduled convergence deadline', async () => {
  let time = 14_970;
  let reads = 0;
  const pauses = [];
  const result = await awaitDrainedRevision({
    endAt: 10_000, budgetMs: 5000, now: () => time,
    readRevision: async () => {
      reads++;
      return null;
    },
    pause: async (duration) => { pauses.push(duration); time += duration; },
  });
  assert.deepEqual(result, { revision: null, elapsedMs: 5000 });
  assert.deepEqual(pauses, [30]);
  assert.equal(reads, 2);
});
