import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { waitForCallRelay } from '../../kubernetes/components/appels/group-call-init.mjs';

const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';

async function fixture(t) {
  const parent = resolve(tmpdir());
  const directory = await mkdtemp(join(parent, 'canevif-call-wait-'));
  assert.equal(dirname(directory), parent);
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'server'));
  const source = waitForCallRelay.toString();
  const inline = source.replace("import('node:fs/promises')", "import('./fs-fixture.mjs')");
  assert.notEqual(inline, source);
  const files = {
    'fs-fixture.mjs': `
      const state = globalThis.fixture;
      export const constants = { O_RDONLY: 0, O_NONBLOCK: 0 };
      export async function readlink(path) {
        if (path !== '/run/secrets/canevif-call-group/..data') throw new Error('unexpected projection');
        state.projections++;
        if (state.scenario === 'delayed' && state.projections === 1) throw Object.assign(new Error(), { code: 'ENOENT' });
        if (state.scenario === 'outside' && state.projections === 1) return '../outside/..2026-fixture-a';
        return state.scenario === 'replaced' && state.projections === 1 ? '..2026-fixture-a' : '..2026-fixture-b';
      }
      export async function open(path) {
        const match = /\\/\\.\\.2026-fixture-([ab])\\/(api-key|api-secret)$/u.exec(path);
        if (!match) throw new Error('read outside a single projection');
        const [ , generation, name ] = match;
        state.reads.push(generation);
        const bytes = Buffer.from(name === 'api-key' ? 'fixture-' + generation : generation.repeat(40));
        return {
          async stat() { return { isFile: () => true, size: bytes.length }; },
          async read(buffer) { return { bytesRead: bytes.copy(buffer) }; },
          async close() {},
        };
      }
    `,
    'server/board-call-supervisor-client.mjs': `
      export function createBoardCallSupervisorClient() {
        const state = globalThis.fixture;
        return { async instance() {
          state.lookups++;
          if (state.scenario === 'late' && state.lookups === 2) state.elapsed = 3_001;
          return { state: 'running', id: state.scenario === 'replaced' && state.lookups === 1 ? '${first}' : '${second}' };
        } };
      }
    `,
    'server/board-call-relay-control.mjs': `
      export function createBoardCallRelayControl({ relayInstance, issuer, secret, instanceSignal }) {
        const expected = relayInstance.id === '${first}' ? 'a' : 'b';
        return { async inspectRoom({ relayInstanceId }) {
          if (instanceSignal.aborted || relayInstanceId !== relayInstance.id || issuer !== 'fixture-' + expected
            || secret !== expected.repeat(40)) throw new Error('incorrect control inputs');
          globalThis.fixture.probes.push(expected);
          return 'absent';
        } };
      }
    `,
  };
  await Promise.all(Object.entries(files).map(([name, text]) => writeFile(join(directory, name), text)));
  return scenario => {
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
      globalThis.fixture = { scenario: ${JSON.stringify(scenario)}, projections: 0, lookups: 0, reads: [], probes: [], elapsed: 0 };
      if (globalThis.fixture.scenario === 'late') {
        Object.defineProperty(globalThis, 'performance', { value: { now: () => globalThis.fixture.elapsed } });
      }
      process.once('exit', () => process.stdout.write(JSON.stringify(globalThis.fixture) + '\\n'));
      await (${inline})({ relayRecovery: true });
    `], { cwd: directory, encoding: 'utf8', timeout: 5_000 });
    assert.equal(run.status, 0, run.stderr);
    const [status, observations] = run.stdout.trim().split(/\r?\n/u);
    return { status, ...JSON.parse(observations) };
  };
}

test('relay readiness retries a delayed recovery projection and reads one complete snapshot', async t => {
  const run = (await fixture(t))('delayed');
  assert.equal(run.status, 'Relais média joignable.');
  assert.equal(run.projections, 2);
  assert.deepEqual(run.reads, ['b', 'b']);
  assert.deepEqual(run.probes, ['b']);
});

test('relay readiness rechecks the supervisor before recognizing a successful probe', async t => {
  const run = (await fixture(t))('replaced');
  assert.equal(run.status, 'Relais média joignable.');
  assert.equal(run.lookups, 4);
  assert.deepEqual(run.reads, ['a', 'a', 'b', 'b']);
  assert.deepEqual(run.probes, ['a', 'b']);
});

test('relay readiness ignores projection pointers outside the credential directory', async t => {
  const run = (await fixture(t))('outside');
  assert.equal(run.status, 'Relais média joignable.');
  assert.equal(run.projections, 2);
  assert.deepEqual(run.reads, ['b', 'b']);
  assert.deepEqual(run.probes, ['b']);
});

test('relay readiness rejects a confirmation beyond the elapsed startup budget', async t => {
  const run = (await fixture(t))('late');
  assert.equal(run.status, 'Relais média indisponible au démarrage.');
  assert.equal(run.lookups, 2);
  assert.deepEqual(run.probes, ['b']);
});
