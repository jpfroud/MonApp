import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { facilitatorLockClaimSchema, facilitatorLockSchema, initializeFacilitatorLocks, inspectFacilitatorLocks } from '../../server/facilitator-locks.mjs';
import { facilitatorLockTargetSql, facilitatorLockV1, facilitatorLockV2, facilitatorLockV3, isFacilitatorLockTarget } from '../../server/facilitator-lock-contract.mjs';
import { prepareFacilitatorLockReturn } from '../../scripts/prepare-facilitator-lock-return.mjs';
import { checkManagedRelease } from '../../scripts/managed-release-preflight.mjs';

const manifestName = '.local/build-record/sha256.txt';
const legacyMembers = [
  'dist/index.html', 'server/index.mjs', 'scripts/backup.mjs', 'scripts/check-classification-rollback.mjs',
  'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.local/build-record/sbom.json', '.local/build-record/build.json',
];
const featureMembers = [
  'server/facilitator-locks.mjs', 'server/facilitator-lock-contract.mjs',
  'scripts/managed-release-preflight.mjs', 'scripts/prepare-facilitator-lock-return.mjs',
];
const newProfile = { sso: 'organization-sso-registry-v1', facilitatorLock: 'sqlite-v1' };
const script = fileURLToPath(new URL('../../scripts/managed-release-preflight.mjs', import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');

function fixture(t) {
  const temporary = realpathSync(tmpdir());
  const root = mkdtempSync(join(temporary, 'monapp-facilitator-preflight-'));
  t.after(() => {
    const target = realpathSync(root);
    assert.equal(target, root);
    assert.equal(dirname(target), temporary);
    assert.ok(basename(target).startsWith('monapp-facilitator-preflight-'));
    rmSync(target, { recursive: true, force: true });
  });
  const releasePath = join(root, 'release');
  const registryPath = join(root, 'approved.json');
  const databasePath = join(root, 'fixture.sqlite');
  const argument = { releasePath, registryPath, databasePath };
  let members = legacyMembers;
  function write(member, value) {
    const path = join(releasePath, member);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, value);
  }
  function approve(profile = 'pre-sso', newPackage = false) {
    if (newPackage) {
      for (const member of featureMembers) write(member, member);
      members = [...legacyMembers, ...featureMembers];
    }
    const manifest = members.map(member => `${sha(readFileSync(join(releasePath, member)))}  ${member}\n`).join('');
    write(manifestName, manifest);
    writeFileSync(registryPath, JSON.stringify({ [sha(manifest)]: profile }));
    return sha(manifest);
  }
  for (const member of members) write(member, member);
  approve();
  function mutate(work) {
    using db = new DatabaseSync(databasePath);
    return work(db);
  }
  mutate(db => db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE users (id TEXT, name TEXT, email TEXT, password_hash TEXT);
    CREATE TABLE board_members (board_id TEXT, user_id TEXT, role TEXT);
    CREATE TABLE boards (id TEXT PRIMARY KEY, name TEXT, owner_id TEXT, revision INTEGER, created_at TEXT, updated_at TEXT, thumbnail_color TEXT, archived INTEGER);
    CREATE TABLE board_objects (board_id TEXT NOT NULL REFERENCES boards(id), id TEXT NOT NULL,
      payload TEXT NOT NULL, created_revision INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (board_id,id)) STRICT, WITHOUT ROWID;
    INSERT INTO boards VALUES ('board-fixture', 'Donnée synthétique', 'owner', 0, 'synthetic', 'synthetic', '#aaaaaa', 0);
    INSERT INTO board_objects VALUES ('board-fixture', 'object-fixture', '{"type":"sticky","locked":false}', -2, 0);
  `));
  const databaseDigest = () => sha(readFileSync(databasePath));
  function offline(override = {}) {
    const snapshot = () => ({ files: readdirSync(root).sort(), sha256: databaseDigest(), mtimeMs: statSync(databasePath).mtimeMs });
    const before = snapshot();
    const report = checkManagedRelease({ ...argument, stoppedDatabaseSha256: before.sha256, ...override });
    assert.deepEqual(snapshot(), before);
    return report;
  }
  return { ...argument, argument, root, mutate, write, approve, databaseDigest, offline };
}

const install = db => db.exec(facilitatorLockSchema);
function hold(db) {
  db.exec(`UPDATE board_objects SET payload='{"type":"sticky","locked":true}';
    INSERT INTO board_facilitator_locks VALUES ('board-fixture','object-fixture',-2,'token-fixture');`);
}

test('approved pre-feature release accepts absent and empty schema, and refuses a live lock even on an archived board', t => {
  const f = fixture(t);
  const absent = f.offline();
  assert.equal(absent.safe, true);
  assert.equal(absent.databaseInspection, 'stopped-immutable');
  assert.equal(absent.databaseSha256, f.databaseDigest());
  assert.equal(absent.facilitatorLockState, 'absent');
  f.mutate(install);
  assert.equal(f.offline().facilitatorLockState, 'empty');
  assert.equal(f.offline().safe, true);
  f.mutate(hold);
  for (const archived of [0, 1]) {
    f.mutate(db => db.prepare('UPDATE boards SET archived = ?').run(archived));
    const denied = f.offline();
    assert.equal(denied.safe, false);
    assert.equal(denied.reason, 'facilitator_locks_unsupported');
    assert.equal(denied.facilitatorLockState, 'active');
    assert.doesNotMatch(JSON.stringify(denied), /board-fixture|object-fixture|token-fixture|fixture\.sqlite/u);
  }
  f.mutate(db => db.exec(`BEGIN IMMEDIATE; DELETE FROM board_facilitator_locks;
    UPDATE board_objects SET payload='{"type":"sticky","locked":false}'; COMMIT;`));
  assert.equal(f.offline().safe, true);
  assert.equal(f.offline().facilitatorLockState, 'empty');
});

test('operator profile must be pinned and present in the release inventory, and requires offline proof for active locks', t => {
  const f = fixture(t);
  f.mutate(db => { install(db); hold(db); });
  f.approve(newProfile);
  assert.equal(f.offline().reason, 'facilitator_lock_contract_mismatch');
  f.approve({ ...newProfile, facilitatorLock: 'sqlite-unreviewed' }, true);
  assert.equal(f.offline().reason, 'invalid_registry');
  const manifestSha256 = f.approve(newProfile, true);
  const admitted = f.offline({ stoppedDatabaseSha256: f.databaseDigest().toUpperCase() });
  assert.deepEqual(admitted, {
    scope: 'managed-release-preflight', safe: true, installedDependenciesVerified: false,
    manifestSha256, contract: 'organization-sso-registry-v1', facilitatorLockContract: 'sqlite-v1', policyState: 'absent',
    databaseSha256: f.databaseDigest(), databaseInspection: 'stopped-immutable', facilitatorLockState: 'active',
  });
  assert.equal(checkManagedRelease(f.argument).reason, 'facilitator_lock_offline_attestation_required');
  f.write('server/facilitator-locks.mjs', 'tampered');
  assert.equal(f.offline().reason, 'release_integrity_failed');
});

test('offline refuses unknown schema or attestation, and keeps the existing SSO denial', t => {
  const f = fixture(t);
  assert.equal(f.offline({ stoppedDatabaseSha256: '0'.repeat(64) }).reason, 'database_attestation_mismatch');
  assert.equal(f.offline({ stoppedDatabaseSha256: 'invalid' }).reason, 'invalid_arguments');
  f.mutate(db => {
    install(db);
    db.exec(`CREATE TABLE organization_sso_policies (organization_id TEXT PRIMARY KEY, enforced INTEGER NOT NULL);
      INSERT INTO organization_sso_policies VALUES ('fixture-organization', 1);`);
  });
  assert.equal(f.offline().reason, 'sso_enforcement_unsupported');
  f.mutate(db => db.exec('DROP TABLE organization_sso_policies; DROP TRIGGER facilitator_lock_object_insert'));
  assert.equal(f.offline().reason, 'unknown_facilitator_lock_state');
});

test('offline will not ignore a committed WAL; the legacy diagnostic still reads committed state', t => {
  const f = fixture(t);
  f.mutate(install);
  const baseline = f.databaseDigest();
  {
    using writer = new DatabaseSync(f.databasePath);
    writer.exec('PRAGMA wal_autocheckpoint=0; BEGIN IMMEDIATE;');
    hold(writer);
    writer.exec('COMMIT');
    assert.equal(f.databaseDigest(), baseline);
    const wal = f.databasePath + '-wal';
    const walHash = sha(readFileSync(wal));
    assert.equal(f.offline().reason, 'database_companions_present');
    assert.equal(checkManagedRelease(f.argument).reason, 'facilitator_locks_unsupported');
    assert.equal(sha(readFileSync(wal)), walHash);
    assert.equal(f.databaseDigest(), baseline);
  }
  assert.equal(f.offline().reason, 'facilitator_locks_unsupported');
});

test('CLI reports no paths and requires a distinct single stopped-database attestation', t => {
  const f = fixture(t);
  const args = ['--release', f.releasePath, '--registry', f.registryPath, '--db', f.databasePath];
  const attestation = ['--stopped-db-sha256', f.databaseDigest()];
  function run(tail) {
    const result = spawnSync(process.execPath, [script, ...args, ...tail], { encoding: 'utf8', timeout: 5000 });
    return { exit: result.status, report: JSON.parse(result.stdout) };
  }
  const passed = run(attestation);
  assert.equal(passed.exit, 0);
  assert.equal(passed.report.databaseInspection, 'stopped-immutable');
  const dupe = run([...attestation, ...attestation]);
  assert.equal(dupe.exit, 1);
  assert.equal(dupe.report.reason, 'invalid_arguments');
  writeFileSync(f.databasePath + '-journal', '', { flag: 'wx' });
  const blocked = run(attestation);
  assert.equal(blocked.exit, 1);
  assert.equal(blocked.report.reason, 'database_companions_present');
  assert.doesNotMatch(JSON.stringify(blocked.report), /fixture\.sqlite|approved\.json/u);
});


test('the v1 and v2 target definitions agree on eligible locked shapes in JavaScript and SQLite', () => {
  using db = new DatabaseSync(':memory:');
  for (const contract of [facilitatorLockV1, facilitatorLockV2]) {
    const target = db.prepare(`SELECT (${facilitatorLockTargetSql('payload', contract)}) IS 1 AS accepted FROM (SELECT ? AS payload)`);
    for (const type of ['sticky', 'text', 'ellipse', 'rect', 'frame']) {
      for (const location of [{}, { groupId: null, frameParentId: null }, { groupId: 'group' }, { frameParentId: 'frame' }]) {
        for (const locked of [true, false, undefined, null, 1]) {
          const object = { type, ...location, locked };
          assert.equal(Boolean(target.get(JSON.stringify(object)).accepted),
            isFacilitatorLockTarget(object, contract) && locked === true);
        }
      }
    }
  }
});

test('amendment of the claim trigger is transactional and refuses incomplete lock schemas', t => {
  const f = fixture(t);
  f.mutate(db => {
    install(db);
    hold(db);
    const original = inspectFacilitatorLocks(db);
    assert.deepEqual(original, { contract: facilitatorLockV1, state: 'active', requiresV2: false });
    db.exec('BEGIN IMMEDIATE');
    initializeFacilitatorLocks(db);
    assert.equal(inspectFacilitatorLocks(db).contract, facilitatorLockV2);
    db.exec('ROLLBACK');
    assert.deepEqual(inspectFacilitatorLocks(db), original);
    db.exec('BEGIN IMMEDIATE; DROP TRIGGER facilitator_lock_object_insert');
    assert.throws(() => initializeFacilitatorLocks(db), { code: 'unknown_facilitator_lock_state' });
    db.exec('ROLLBACK');
    assert.deepEqual(inspectFacilitatorLocks(db), original);
  });
});

test('the v3 SQL target widens only autonomous native rectangles and preserves historical v2 claims', () => {
  using db = new DatabaseSync(':memory:');
  const accepted = contract => db.prepare(`SELECT (${facilitatorLockTargetSql('payload', contract)}) IS 1 AS accepted FROM (SELECT ? AS payload)`);
  const v2 = accepted(facilitatorLockV2);
  const v3 = accepted(facilitatorLockV3);
  const rectangle = { type: 'rect', locked: true, x: 0, y: 0, w: 200, h: 120 };
  const cases = [
    [rectangle, true], [{ ...rectangle, shape: 'diamond', opacity: .5 }, true],
    [{ ...rectangle, groupId: 'group' }, false], [{ ...rectangle, frameParentId: 'frame' }, false],
    [{ ...rectangle, mindMapParentId: null }, false], [{ ...rectangle, mindMapParentId: 'root' }, false],
    [{ ...rectangle, prototypeTargetId: 'frame' }, false], [{ ...rectangle, prototypeBranch: {} }, false],
    [{ ...rectangle, prototypeControl: {} }, false], [{ ...rectangle, opacity: 0 }, false],
    [{ ...rectangle, w: 0 }, false], [{ ...rectangle, h: -1 }, false], [{ ...rectangle, w: '12' }, false],
    [{ ...rectangle, h: 1e7 }, false], [{ ...rectangle, type: 'card' }, false], [{ ...rectangle, locked: false }, false],
  ];
  for (const [object, expected] of cases) {
    assert.equal(Boolean(v3.get(JSON.stringify(object)).accepted), expected);
    assert.equal(isFacilitatorLockTarget(object, facilitatorLockV3) && object.locked === true, expected);
    assert.equal(Boolean(v2.get(JSON.stringify(object)).accepted), false);
  }
  for (const type of ['sticky', 'text', 'ellipse']) {
    for (const fields of [{}, { opacity: 0 }, { mindMapParentId: 'root' }, { prototypeTargetId: 'frame' }, { groupId: 'group' }]) {
      const object = { type, locked: true, ...fields };
      assert.equal(Boolean(v3.get(JSON.stringify(object)).accepted), Boolean(v2.get(JSON.stringify(object)).accepted));
      assert.equal(isFacilitatorLockTarget(object, facilitatorLockV3), isFacilitatorLockTarget(object, facilitatorLockV2));
    }
  }
});

test('V3 requires an explicitly approved compatible stopped package even while no new claims exist', t => {
  const f = fixture(t);
  f.mutate(db => {
    install(db);
    db.exec('BEGIN IMMEDIATE');
    initializeFacilitatorLocks(db);
    db.exec('COMMIT');
  });
  f.approve({ ...newProfile, facilitatorLock: facilitatorLockV3 }, true);
  assert.equal(f.offline().safe, true, 'the bridge can also read a V2 volume');
  f.mutate(db => db.exec(`BEGIN IMMEDIATE; CREATE TABLE board_synced_copies (board_id TEXT, id TEXT, revision INTEGER);
    DROP TRIGGER facilitator_lock_claim_checked; ${facilitatorLockClaimSchema(facilitatorLockV3)} COMMIT;`));
  f.approve({ ...newProfile, facilitatorLock: facilitatorLockV2 }, true);
  assert.equal(f.offline().reason, 'facilitator_lock_v3_unsupported');
  f.approve({ ...newProfile, facilitatorLock: facilitatorLockV3 }, true);
  const empty = f.offline();
  assert.equal(empty.safe, true, JSON.stringify(empty));
  assert.equal(empty.facilitatorLockSchema, facilitatorLockV3);
  assert.equal(empty.facilitatorLockRequiresV3, false);
  assert.equal(checkManagedRelease(f.argument).reason, 'facilitator_lock_offline_attestation_required');
  f.mutate(db => {
    db.exec(`UPDATE board_objects SET payload='{"type":"rect","locked":true,"w":120,"h":80}';
      INSERT INTO board_synced_copies VALUES ('board-fixture','object-fixture',-2);`);
    const claim = "INSERT INTO board_facilitator_locks VALUES ('board-fixture','object-fixture',-2,'token-fixture')";
    assert.throws(() => db.exec(claim), /monapp_facilitator_lock_target/);
    db.exec('DELETE FROM board_synced_copies; ' + claim);
    db.exec("INSERT INTO board_synced_copies VALUES ('board-fixture','object-fixture',-2)");
    assert.throws(() => inspectFacilitatorLocks(db), { code: 'unknown_facilitator_lock_state' });
    db.exec('DELETE FROM board_synced_copies');
  });
  assert.equal(f.offline().facilitatorLockRequiresV3, true);
  assert.equal(f.offline().safe, true);
  f.approve({ ...newProfile, facilitatorLock: facilitatorLockV2 }, true);
  assert.equal(f.offline().reason, 'facilitator_lock_v3_unsupported');
});

test('a V13 history database cannot be prepared for an older facilitator lock contract', async t => {
  const f = fixture(t);
  f.mutate(db => db.exec('CREATE TABLE board_visitor_note_history_v13 (id INTEGER)'));
  const output = join(f.root, 'candidate-v1.sqlite');
  const digest = f.databaseDigest();
  await assert.rejects(prepareFacilitatorLockReturn({ source: f.databasePath, output, stoppedDatabaseSha256: digest }),
    { code: 'visitor_history_v13_unsupported' });
  assert.equal(f.databaseDigest(), digest);
});

test('a v2 schema requires a new stopped copy before v1 is admitted and keeps eligible note locks', async t => {
  const f = fixture(t);
  const output = join(f.root, 'candidate.sqlite');
  f.mutate(db => {
    install(db);
    db.exec('BEGIN IMMEDIATE');
    initializeFacilitatorLocks(db);
    db.exec('COMMIT');
  });
  f.approve(newProfile, true);
  assert.equal(f.offline().reason, 'facilitator_lock_v2_unsupported', 'an empty v2 schema also blocks v1');
  f.approve({ ...newProfile, facilitatorLock: facilitatorLockV2 }, true);
  const attested = f.offline();
  assert.equal(attested.safe, true, JSON.stringify(attested));
  assert.equal(attested.facilitatorLockSchema, facilitatorLockV2);
  assert.equal(checkManagedRelease(f.argument).reason, 'facilitator_lock_offline_attestation_required');

  const hashes = () => ({ digest: f.databaseDigest(), files: readdirSync(f.root).sort() });
  const prepare = overrides => prepareFacilitatorLockReturn({
    source: f.databasePath, output, stoppedDatabaseSha256: f.databaseDigest(), ...overrides,
  });
  f.mutate(db => {
    hold(db);
    db.exec(`PRAGMA foreign_keys = ON;
      INSERT INTO board_objects VALUES ('board-fixture','shape-fixture','{"type":"ellipse","locked":true}',2,0);
      INSERT INTO board_facilitator_locks VALUES ('board-fixture','shape-fixture',2,'shape-token');`);
  });
  for (const archived of [0, 1]) {
    f.mutate(db => db.prepare('UPDATE boards SET archived = ?').run(archived));
    const before = hashes();
    await assert.rejects(prepare(), { code: 'facilitator_locks_require_v2' });
    assert.deepEqual(hashes(), before);
  }
  f.mutate(db => db.exec(`BEGIN IMMEDIATE;
    DELETE FROM board_facilitator_locks WHERE object_id = 'shape-fixture';
    UPDATE board_objects SET payload='{"type":"ellipse","locked":false}' WHERE id = 'shape-fixture';
    COMMIT;`));
  f.approve(newProfile, true);
  assert.equal(f.offline().reason, 'facilitator_lock_v2_unsupported', 'a v1 lock alone does not make the v2 schema compatible');
  const before = hashes();
  await assert.rejects(prepare({ stoppedDatabaseSha256: '0'.repeat(64) }), /database_attestation_mismatch/u);
  assert.deepEqual(hashes(), before);
  const report = await prepare();
  assert.equal(report.sourceSha256, before.digest);
  assert.equal(f.databaseDigest(), before.digest);
  assert.equal(report.databaseSha256, sha(readFileSync(output)));
  assert.equal(report.facilitatorLockSchema, facilitatorLockV1);
  assert.equal(f.offline({ databasePath: output, stoppedDatabaseSha256: report.databaseSha256 }).safe, true);
  assert.equal(f.offline().reason, 'facilitator_lock_v2_unsupported');
  {
    using db = new DatabaseSync(output, { readOnly: true });
    assert.deepEqual(inspectFacilitatorLocks(db), { contract: facilitatorLockV1, state: 'active', requiresV2: false });
    assert.equal(db.prepare('SELECT token FROM board_facilitator_locks').get().token, 'token-fixture');
    assert.equal(db.prepare("SELECT archived FROM boards WHERE id = 'board-fixture'").get().archived, 1);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  }
  await assert.rejects(prepare(), { code: 'destination_exists' });
  assert.equal(report.databaseSha256, sha(readFileSync(output)));
});
