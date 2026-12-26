import assert from 'node:assert/strict';
import fs, {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, readdirSync, realpathSync, rmSync,
  unlinkSync, writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createRelayRecoveryFiles } from '../../scripts/board-call-relay-recovery-files.mjs';

const config = {
  port: 7880, bind_addresses: ['127.0.0.1'], keys: { prior: 'synthetic-only' },
  rtc: { use_external_ip: false }, room: { max_participants: 25 },
};
const unsupported = process.platform !== 'linux' && 'Relay projection links and permissions are qualified on Linux.';

function fixture(t) {
  const parent = realpathSync(tmpdir());
  const root = realpathSync(mkdtempSync(join(parent, 'canevif-recovery-files-test-')));
  t.after(() => {
    assert.equal(dirname(realpathSync(root)), parent);
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const projectionPath = join(root, 'projection');
  const tempRoot = join(root, 'tmp');
  const configPath = join(root, 'source.json');
  mkdirSync(projectionPath);
  chmodSync(projectionPath, 0o750);
  mkdirSync(tempRoot);
  writeFileSync(configPath, JSON.stringify(config), { mode: 0o600 });
  return { configPath, projectionPath, tempRoot };
}

test('rejects invalid and unbounded relay configurations before writing credentials', t => {
  const paths = fixture(t);
  const files = createRelayRecoveryFiles(paths);
  for (const invalid of [JSON.stringify({ ...config, bind_addresses: ['0.0.0.0'] }),
    JSON.stringify({ ...config, room: { auto_create: true } }), JSON.stringify({ ...config, redis: {} }),
    Buffer.from([0xff]), ''.padEnd(64 * 1024 + 1, ' ')]) {
    writeFileSync(paths.configPath, invalid);
    assert.throws(() => files.prepare(), /Relay recovery files could not be prepared/);
    assert.equal(readdirSync(paths.projectionPath).length + readdirSync(paths.tempRoot).length, 0);
  }
  files.close();
  files.close();
  assert.throws(() => files.prepare(), /closed/);
});

test('rejects a preexisting projection and retains the unrelated entry', t => {
  const paths = fixture(t);
  const existing = join(paths.projectionPath, 'other');
  writeFileSync(existing, 'preserve');
  assert.throws(() => createRelayRecoveryFiles(paths), { code: 'ERR_RELAY_PROJECTION_OCCUPIED' });
  assert.equal(readFileSync(existing, 'utf8'), 'preserve');
  assert.equal(readdirSync(paths.tempRoot).length, 0);
});

test('rejects a Linux projection writable by its readers', { skip: unsupported }, t => {
  const paths = fixture(t);
  chmodSync(paths.projectionPath, 0o770);
  assert.throws(() => createRelayRecoveryFiles(paths), error => error.message === 'Invalid relay recovery directories.'
    && error.code !== 'ERR_RELAY_PROJECTION_OCCUPIED');
  assert.equal(readdirSync(paths.projectionPath).length, 0);
});

function readGeneration(projectionPath, configPath) {
  const snapshot = readlinkSync(join(projectionPath, '..data'));
  const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
  const issuer = readFileSync(join(projectionPath, snapshot, 'api-key'), 'utf8');
  const key = readFileSync(join(projectionPath, snapshot, 'api-secret'), 'utf8');
  assert.match(snapshot, /^\.\.[0-9]+-[A-Za-z0-9]+$/u);
  assert.ok(/^[A-Za-z0-9_-]{1,128}$/u.test(issuer) && /^[a-f0-9]{64}$/u.test(key));
  assert.ok(Object.keys(parsed.keys).length === 1 && parsed.keys[issuer] === key, 'config and projection must use the same pair');
  assert.ok(readFileSync(join(projectionPath, 'api-key'), 'utf8') === issuer);
  assert.ok(readFileSync(join(projectionPath, 'api-secret'), 'utf8') === key);
  assert.deepEqual(parsed.bind_addresses, config.bind_addresses);
  assert.deepEqual(parsed.rtc, config.rtc);
  assert.deepEqual(parsed.room, { ...config.room, auto_create: false });
  for (const [path, mode] of [[configPath, 0o600], [dirname(configPath), 0o700], [join(projectionPath, snapshot), 0o750],
    [join(projectionPath, snapshot, 'api-key'), 0o640], [join(projectionPath, snapshot, 'api-secret'), 0o640]]) {
    const info = lstatSync(path);
    assert.equal(info.mode & 0o7777, mode);
    assert.equal(info.uid, process.geteuid());
    assert.equal(info.gid, process.getegid());
  }
  return { snapshot, issuer, key };
}

test('publishes a fresh pair atomically, retires old credentials and removes only owned entries', { skip: unsupported }, t => {
  const paths = fixture(t);
  const files = createRelayRecoveryFiles(paths);
  const firstPath = files.prepare();
  const first = readGeneration(paths.projectionPath, firstPath);
  const unrelated = join(paths.projectionPath, 'unrelated-entry');
  writeFileSync(unrelated, 'preserve');

  const rename = t.mock.method(fs, 'renameSync', () => { throw new Error('synthetic publication error'); });
  syncBuiltinESMExports();
  try { assert.throws(() => files.prepare(), /could not be prepared/); }
  finally {
    rename.mock.restore();
    syncBuiltinESMExports();
  }
  const retained = readGeneration(paths.projectionPath, firstPath);
  assert.ok(retained.snapshot === first.snapshot && retained.issuer === first.issuer && retained.key === first.key);
  assert.equal(readdirSync(paths.tempRoot).length, 1);
  assert.deepEqual(readdirSync(paths.projectionPath).sort(), [first.snapshot, '..data', 'api-key', 'api-secret', 'unrelated-entry'].sort());

  const secondPath = files.prepare();
  const second = readGeneration(paths.projectionPath, secondPath);
  assert.ok(first.issuer !== second.issuer && first.key !== second.key);
  assert.notEqual(firstPath, secondPath);
  assert.equal(existsSync(firstPath), false);
  assert.equal(existsSync(join(paths.projectionPath, first.snapshot)), false);
  assert.ok(JSON.parse(readFileSync(paths.configPath, 'utf8')).keys.prior === config.keys.prior);

  files.close();
  files.close();
  assert.deepEqual(readdirSync(paths.projectionPath), ['unrelated-entry']);
  assert.equal(readFileSync(unrelated, 'utf8'), 'preserve');
  assert.deepEqual(readdirSync(paths.tempRoot), []);
});

test('refuses a modified projection and never removes replacement files', { skip: unsupported }, t => {
  const paths = fixture(t);
  const files = createRelayRecoveryFiles(paths);
  const configPath = files.prepare();
  const first = readGeneration(paths.projectionPath, configPath);
  const replaced = join(paths.projectionPath, 'api-key');
  unlinkSync(replaced);
  writeFileSync(replaced, 'foreign');
  assert.throws(() => files.prepare(), /could not be prepared/);
  assert.equal(readlinkSync(join(paths.projectionPath, '..data')), first.snapshot);
  assert.throws(() => files.close(), /could not be removed/);
  assert.equal(readFileSync(replaced, 'utf8'), 'foreign');
  assert.deepEqual(readdirSync(paths.projectionPath), ['api-key']);
  assert.deepEqual(readdirSync(paths.tempRoot), []);
  unlinkSync(replaced);
  files.close();
});

test('rolls back files already written when a credential link cannot be installed', { skip: unsupported }, t => {
  const paths = fixture(t);
  const files = createRelayRecoveryFiles(paths);
  const unrelated = join(paths.projectionPath, 'api-secret');
  writeFileSync(unrelated, 'foreign');
  assert.throws(() => files.prepare(), /could not be prepared/);
  assert.equal(readFileSync(unrelated, 'utf8'), 'foreign');
  assert.deepEqual(readdirSync(paths.projectionPath), ['api-secret']);
  assert.deepEqual(readdirSync(paths.tempRoot), []);
  files.close();
});

test('closes the projection when retirement after publication fails', { skip: unsupported }, t => {
  const paths = fixture(t);
  const files = createRelayRecoveryFiles(paths);
  const oldConfig = files.prepare();
  const oldSnapshot = join(paths.projectionPath, readGeneration(paths.projectionPath, oldConfig).snapshot);
  const unrelated = join(oldSnapshot, 'foreign');
  writeFileSync(unrelated, 'preserve');
  assert.throws(() => files.prepare(), /could not be prepared/);
  assert.throws(() => files.prepare(), /closed/);
  assert.equal(existsSync(join(paths.projectionPath, '..data')), false);
  assert.deepEqual(readdirSync(paths.tempRoot), []);
  assert.deepEqual(readdirSync(oldSnapshot), ['foreign']);
  assert.equal(readFileSync(unrelated, 'utf8'), 'preserve');
  unlinkSync(unrelated);
  files.close();
});
