import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkManagedRelease } from '../../scripts/managed-release-preflight.mjs';
import { createStore, installStickyReactionCompensationMigration, installStickyReactionCounterMigration, installVisitorHistoryV13Migration } from '../../server/store.mjs';
import { restoreFacilitatorLocksV1 } from '../../server/facilitator-locks.mjs';
import { stickyReactionCounterContract, stickyReactionCounterObjects } from '../../server/sticky-reaction-counter-schema.mjs';
import { stickyReactionCompensationContract, stickyReactionCompensationObjects } from '../../server/sticky-reaction-compensation-schema.mjs';
import { organizationSsoPolicySchema, organizationSsoProfileFingerprint } from '../../server/organization-sso-policy.mjs';

const manifestName = '.local/build-record/sha256.txt';
const ssoRegistryV1 = 'organization-sso-registry-v1';
const members = [
  'dist/index.html', 'dist/assets/monapp.js', 'server/index.mjs', 'scripts/backup.mjs', 'scripts/check-classification-rollback.mjs',
  'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.local/build-record/sbom.json', '.local/build-record/build.json',
];
const digest = data => createHash('sha256').update(data).digest('hex');

function fixture(t) {
  const temporaryRoot = realpathSync(tmpdir());
  const root = mkdtempSync(join(temporaryRoot, 'monapp-managed-preflight-'));
  t.after(() => {
    const verified = realpathSync(root);
    assert.equal(verified, root);
    assert.equal(dirname(verified), temporaryRoot);
    assert.ok(basename(verified).startsWith('monapp-managed-preflight-'));
    rmSync(verified, { recursive: true, force: true });
  });
  const releasePath = join(root, 'release');
  const registryPath = join(root, 'operator-registry.json');
  const databasePath = join(root, 'fixture.sqlite');
  const manifestPath = join(releasePath, manifestName);

  function write(path, value) {
    const destination = join(releasePath, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, value);
  }
  for (const member of members) write(member, member);
  write('package.json', '{"version":"999.0.0","ssoEnforcement":true}');
  write('node_modules/example/not-in-artifact.js', 'installed dependencies are a separate qualification');
  function manifest(extra = '') {
    const rows = members.map(member => digest(readFileSync(join(releasePath, member))) + '  ' + member);
    return rows.join('\n') + '\n' + extra;
  }
  function approve(value, contract = 'pre-sso') {
    write(manifestName, value);
    const hash = digest(value);
    writeFileSync(registryPath, JSON.stringify({ [hash]: contract }));
    return hash;
  }
  const manifestHash = approve(manifest());
  const store = createStore(databasePath);
  try {
    const owner = store.createUser('Propriétaire de recette', 'managed@example.test', 'not-used');
    const organization = store.organizations.create(owner.id, 'Organisation de recette');
    const inspect = (values = {}) => checkManagedRelease({ releasePath, registryPath, databasePath, ...values });
    return { manifestHash, manifestPath, root, releasePath, databasePath, write, manifest, approve, inspect, organization };
  } finally {
    store.close();
    // These fixtures exercise pre-v2 package profiles independently of the current default.
    using db = new DatabaseSync(databasePath);
    db.exec('BEGIN IMMEDIATE');
    restoreFacilitatorLocksV1(db);
    db.exec('COMMIT');
  }
}

test('approved legacy artifact passes before SSO enforcement and must stop after a WAL commit', t => {
  const f = fixture(t);
  assert.deepEqual(f.inspect(), {
    scope: 'managed-release-preflight', safe: true, installedDependenciesVerified: false,
    manifestSha256: f.manifestHash, contract: 'pre-sso', policyState: 'absent',
  });
  const db = new DatabaseSync(f.databasePath);
  try {
    db.exec('CREATE TABLE organization_sso_policies (organization_id TEXT PRIMARY KEY, enforced INTEGER NOT NULL) STRICT');
    db.prepare('INSERT INTO organization_sso_policies VALUES (?, 0)').run(f.organization.id);
    assert.equal(f.inspect().policyState, 'disabled');
    db.exec('BEGIN IMMEDIATE; UPDATE organization_sso_policies SET enforced = 1');
    assert.equal(f.inspect().policyState, 'disabled');
    db.exec('COMMIT');
    const before = readFileSync(f.databasePath);
    const report = f.inspect();
    assert.equal(report.safe, false);
    assert.equal(report.policyState, 'enforced');
    assert.equal(report.reason, 'sso_enforcement_unsupported');
    assert.doesNotMatch(JSON.stringify(report), /fixture\.sqlite|Organisation de recette|Propriétaire/u);
    assert.deepEqual(readFileSync(f.databasePath), before);
  } finally { db.close(); }
});

test('the container runtime inventory covers its packaged tools and is accepted by the rollback gate', t => {
  const f = fixture(t);
  const healthPath = 'scripts/container-healthcheck.mjs';
  const storagePath = 'scripts/container-storage.mjs';
  const preparationPath = 'scripts/prepare-organization-sso.mjs';
  const migrationPath = 'scripts/migrate-account-color-palette.mjs';
  f.write(healthPath, 'the container health probe');
  f.write(storagePath, 'storage preparation for the container');
  f.write(preparationPath, 'offline SSO preparation for the container');
  f.write(migrationPath, 'account color palette migration for the container');
  f.write('scripts/migrate-facilitator-lock-v3.mjs', 'V3 facilitator lock migration for the container');
  f.write('scripts/migrate-visitor-history-v13.mjs', 'visitor history V13 migration for the container');
  f.write('scripts/migrate-workspace-administration.mjs', 'workspace administration migration for the container');
  const lockPreparationPath = 'scripts/prepare-facilitator-lock-return.mjs';
  f.write(lockPreparationPath, 'offline facilitator lock preparation for the container');
  f.write('scripts/managed-release-preflight.mjs', 'the packaged rollback gate');
  for (const file of ['lucide-react-1.83.0.txt', 'tabler-icons-3.52.0.txt', 'emojibase-data-18.0.0.txt', 'iconify-twemoji-1.2.5.txt']) {
    f.write('dist/licenses/' + file, readFileSync(new URL('../../public/licenses/' + file, import.meta.url), 'utf8'));
  }
  const recorder = fileURLToPath(new URL('../../scripts/build-record.mjs', import.meta.url));
  const build = spawnSync(process.execPath, [recorder, '--container'], {
    cwd: f.releasePath,
    input: JSON.stringify([{ name: 'monapp', version: '0.1.0', dependencies: {} }]),
    encoding: 'utf8',
    timeout: 6_000,
  });
  assert.equal(build.status, 0, build.stderr || build.error?.message);
  const manifest = readFileSync(f.manifestPath, 'utf8');
  assert.ok(manifest.split('\n').includes(digest('the container health probe') + '  ' + healthPath));
  assert.ok(manifest.split('\n').includes(digest('storage preparation for the container') + '  ' + storagePath));
  assert.ok(manifest.split('\n').includes(digest('offline SSO preparation for the container') + '  ' + preparationPath));
  assert.ok(manifest.split('\n').includes(digest('account color palette migration for the container') + '  ' + migrationPath));
  assert.ok(manifest.split('\n').includes(digest('visitor history V13 migration for the container') + '  scripts/migrate-visitor-history-v13.mjs'));
  assert.ok(manifest.split('\n').includes(digest('offline facilitator lock preparation for the container') + '  ' + lockPreparationPath));
  f.approve(manifest);
  assert.equal(f.inspect().safe, true);
  f.write(migrationPath, 'changed migration');
  assert.equal(f.inspect().reason, 'release_integrity_failed');
  f.write(migrationPath, 'account color palette migration for the container');
  assert.equal(f.inspect().safe, true);
  f.write(preparationPath, 'changed preparation');
  assert.equal(f.inspect().reason, 'release_integrity_failed');
});

test('a V13 history database cannot pass a rollback profile that predates its compatibility contract', t => {
  const f = fixture(t);
  using db = new DatabaseSync(f.databasePath);
  db.exec('CREATE TABLE board_visitor_note_history_v13 (id INTEGER)');
  assert.equal(f.inspect().safe, false);
  assert.equal(f.inspect().reason, 'visitor_history_v13_unsupported');
});

test('a volume with reaction counters requires an exact attested counter bridge for managed rollback', t => {
  const f = fixture(t);
  createStore(f.databasePath).close();
  {
    using db = new DatabaseSync(f.databasePath);
    installStickyReactionCounterMigration(db);
  }
  const baseFiles = ['server/facilitator-locks.mjs', 'server/facilitator-lock-contract.mjs', 'scripts/prepare-facilitator-lock-return.mjs',
    'scripts/managed-release-preflight.mjs'];
  for (const file of baseFiles) f.write(file, file);
  const manifestWith = files => f.manifest(files.map(file => digest(file) + '  ' + file).join('\n') + '\n');
  const baseProfile = { sso: ssoRegistryV1, facilitatorLock: 'sqlite-v2' };
  const profile = { ...baseProfile, stickyReactionCounters: stickyReactionCounterContract };
  f.approve(manifestWith(baseFiles), { ...profile, facilitatorLock: 'sqlite-v1' });
  assert.equal(f.inspect().reason, 'invalid_registry');
  f.approve(manifestWith(baseFiles), baseProfile);
  assert.equal(f.inspect().reason, 'sticky_reaction_counter_unsupported');
  f.approve(manifestWith(baseFiles), profile);
  assert.equal(f.inspect().reason, 'sticky_reaction_counter_contract_mismatch');
  const files = [...baseFiles, 'server/sticky-reaction-counter-schema.mjs', 'server/store.mjs'];
  for (const file of files.slice(baseFiles.length)) f.write(file, file);
  f.approve(manifestWith(files), profile);
  assert.equal(f.inspect().reason, 'sticky_reaction_counter_offline_attestation_required');
  {
    using db = new DatabaseSync(f.databasePath);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE');
  }
  const inspectStopped = () => f.inspect({ stoppedDatabaseSha256: digest(readFileSync(f.databasePath)) });
  const report = inspectStopped();
  assert.equal(report.safe, true, JSON.stringify(report));
  assert.equal(report.stickyReactionCounterSchema, stickyReactionCounterContract);
  {
    using db = new DatabaseSync(f.databasePath);
    db.exec(`DROP TRIGGER ${stickyReactionCounterObjects[1]}`);
  }
  assert.equal(inspectStopped().reason, 'sticky_reaction_counter_invalid');
});

test('a compensation volume requires an attested second bridge and the exact counter prerequisite', t => {
  const f = fixture(t);
  createStore(f.databasePath).close();
  {
    using db = new DatabaseSync(f.databasePath);
    installStickyReactionCounterMigration(db);
    installStickyReactionCompensationMigration(db);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE');
  }
  const baseFiles = ['server/facilitator-locks.mjs', 'server/facilitator-lock-contract.mjs', 'scripts/prepare-facilitator-lock-return.mjs',
    'scripts/managed-release-preflight.mjs', 'server/sticky-reaction-counter-schema.mjs', 'server/store.mjs'];
  for (const file of baseFiles) f.write(file, file);
  const manifestWith = files => f.manifest(files.map(file => digest(file) + '  ' + file).join('\n') + '\n');
  const baseProfile = { sso: ssoRegistryV1, facilitatorLock: 'sqlite-v2', stickyReactionCounters: stickyReactionCounterContract };
  const profile = { ...baseProfile, stickyReactionCompensation: stickyReactionCompensationContract };
  const inspectStopped = () => f.inspect({ stoppedDatabaseSha256: digest(readFileSync(f.databasePath)) });
  f.approve(manifestWith(baseFiles), { sso: ssoRegistryV1, facilitatorLock: 'sqlite-v2', stickyReactionCompensation: stickyReactionCompensationContract });
  assert.equal(inspectStopped().reason, 'invalid_registry');
  f.approve(manifestWith(baseFiles), baseProfile);
  assert.equal(inspectStopped().reason, 'sticky_reaction_compensation_unsupported');
  f.approve(manifestWith(baseFiles), profile);
  assert.equal(inspectStopped().reason, 'sticky_reaction_compensation_contract_mismatch');
  const file = 'server/sticky-reaction-compensation-schema.mjs';
  f.write(file, file);
  f.approve(manifestWith([...baseFiles, file]), profile);
  assert.equal(f.inspect().reason, 'sticky_reaction_counter_offline_attestation_required');
  const report = inspectStopped();
  assert.equal(report.safe, true, JSON.stringify(report));
  assert.equal(report.stickyReactionCompensationSchema, stickyReactionCompensationContract);
  {
    using db = new DatabaseSync(f.databasePath);
    db.exec(`DROP TRIGGER ${stickyReactionCompensationObjects.at(-1)}`);
  }
  assert.equal(inspectStopped().reason, 'sticky_reaction_compensation_invalid');
});

test('the attested tags V13 bridge can read exact schemas while an older or incomplete profile is refused', t => {
  const f = fixture(t);
  createStore(f.databasePath).close();
  const db = new DatabaseSync(f.databasePath);
  try { installVisitorHistoryV13Migration(db); }
  finally { db.close(); }
  const manifestFiles = ['server/facilitator-locks.mjs', 'server/facilitator-lock-contract.mjs', 'scripts/prepare-facilitator-lock-return.mjs',
    'scripts/managed-release-preflight.mjs', 'server/visitor-note-history.mjs', 'server/visitor-note-operations.mjs',
    'server/visitor-links.mjs', 'scripts/migrate-visitor-history-v13.mjs', 'server/store.mjs', 'server/live.mjs', 'server/visitor-live.mjs'];
  for (const file of manifestFiles) f.write(file, file);
  const extra = manifestFiles.map(file => digest(file) + '  ' + file).join('\n') + '\n';
  const manifest = f.manifest(extra);
  const profile = { sso: 'organization-sso-registry-v1', facilitatorLock: 'sqlite-v2', visitorHistory: 'sqlite-visitor-tags-v13' };
  f.approve(manifest, { sso: profile.sso, facilitatorLock: profile.facilitatorLock });
  assert.equal(f.inspect().reason, 'visitor_history_v13_unsupported');
  f.approve(manifest, profile);
  assert.equal(f.inspect().reason, 'visitor_history_v13_offline_attestation_required');
  function stopDatabase() {
    using database = new DatabaseSync(f.databasePath);
    database.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE');
  }
  stopDatabase();
  const report = f.inspect({ stoppedDatabaseSha256: digest(readFileSync(f.databasePath)) });
  assert.equal(report.safe, true, JSON.stringify(report));
  assert.equal(report.visitorHistorySchema, 'sqlite-visitor-tags-v13');
  const store = createStore(f.databasePath);
  const owner = store.createUser('Autre', 'v13-preflight@example.test', 'fixture');
  const board = store.createBoard(owner.id, 'Champ futur');
  store.close();
  {
    using database = new DatabaseSync(f.databasePath);
    database.prepare(`INSERT INTO board_visitor_operations (board_id, revision, author_id, operation_id, request_digest, object_id, created_revision, payload, created_at)
      VALUES (?, 1, 'author', 'operation', 'fixture', 'note', 0, ?, 'synthetic')`).run(board.id,
      JSON.stringify({ visitorHistoryVersion: 13, visitorStickyAppearanceField: 'stroke' }));
  }
  stopDatabase();
  assert.equal(f.inspect({ stoppedDatabaseSha256: digest(readFileSync(f.databasePath)) }).reason, 'visitor_history_v13_unsupported');
  const strokeProfile = { ...profile, visitorHistory: 'sqlite-visitor-tags-stroke-v13' };
  f.approve(manifest, strokeProfile);
  const strokeReport = f.inspect({ stoppedDatabaseSha256: digest(readFileSync(f.databasePath)) });
  assert.equal(strokeReport.safe, true, JSON.stringify(strokeReport));
  assert.equal(strokeReport.visitorHistorySchema, 'sqlite-visitor-tags-stroke-v13');
  {
    using database = new DatabaseSync(f.databasePath);
    database.prepare('UPDATE board_visitor_operations SET payload = ? WHERE board_id = ?').run(
      JSON.stringify({ visitorHistoryVersion: 13, visitorStickyAppearanceField: 'strokeWidth' }), board.id);
  }
  stopDatabase();
  assert.equal(f.inspect({ stoppedDatabaseSha256: digest(readFileSync(f.databasePath)) }).reason, 'visitor_history_v13_unsupported');
  f.approve(manifest, { ...profile, visitorHistory: 'sqlite-visitor-tags-border-v13' });
  assert.equal(f.inspect({ stoppedDatabaseSha256: digest(readFileSync(f.databasePath)) }).visitorHistorySchema, 'sqlite-visitor-tags-border-v13');
  {
    using database = new DatabaseSync(f.databasePath);
    database.prepare('UPDATE board_visitor_operations SET payload = ? WHERE board_id = ?').run(
      JSON.stringify({ visitorHistoryVersion: 13, visitorStickyAppearanceField: 'shape' }), board.id);
  }
  stopDatabase();
  assert.equal(f.inspect({ stoppedDatabaseSha256: digest(readFileSync(f.databasePath)) }).reason, 'visitor_history_v13_unsupported');
  f.approve(manifest, { ...profile, visitorHistory: 'sqlite-visitor-tags-border-shape-v13' });
  assert.equal(f.inspect({ stoppedDatabaseSha256: digest(readFileSync(f.databasePath)) }).visitorHistorySchema, 'sqlite-visitor-tags-border-shape-v13');
  {
    using database = new DatabaseSync(f.databasePath);
    database.prepare('UPDATE board_visitor_operations SET payload = ? WHERE board_id = ?').run(
      JSON.stringify({ visitorHistoryVersion: 13, visitorStickyAppearanceField: 'unknown' }), board.id);
  }
  stopDatabase();
  assert.equal(f.inspect({ stoppedDatabaseSha256: digest(readFileSync(f.databasePath)) }).reason, 'visitor_history_v13_unsupported');
});

test('self-reported capabilities and rewritten manifests never replace the operator digest', t => {
  const f = fixture(t);
  f.write('server/index.mjs', 'changed runtime and claimed new compatibility');
  assert.equal(f.inspect().reason, 'release_integrity_failed');
  writeFileSync(f.manifestPath, f.manifest());
  assert.equal(f.inspect().reason, 'unapproved_manifest');
  f.approve(f.manifest(), 'org-sso-required-v1');
  assert.equal(f.inspect().reason, 'invalid_registry');
  f.approve(f.manifest());
  f.write('operator-registry.json', JSON.stringify({ [digest(f.manifest())]: 'pre-sso' }));
  assert.equal(f.inspect({ registryPath: join(f.releasePath, 'operator-registry.json') }).reason, 'invalid_registry');
});

test('the release inventory refuses missing, excess, aliased, and unconfined entries', t => {
  const f = fixture(t);
  f.write('dist/unlisted.js', 'unlisted file');
  assert.equal(f.inspect().reason, 'release_integrity_failed');
  rmSync(join(f.releasePath, 'dist/unlisted.js'));
  const extraDigest = digest('additional row');
  for (const path of ['../escaped.mjs', 'server/INDEX.mjs', 'server/index.mjs:alternate', '.local/build-record/sha256.txt']) {
    f.approve(f.manifest(extraDigest + '  ' + path + '\n'));
    assert.equal(f.inspect().reason, 'invalid_manifest');
  }
  f.approve(f.manifest());
  const outside = join(f.root, 'outside');
  mkdirSync(outside);
  const link = join(f.releasePath, 'dist/link');
  symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(f.inspect().reason, 'release_integrity_failed');
  rmSync(link, { force: true });
  rmSync(join(f.releasePath, 'dist/assets/monapp.js'));
  assert.equal(f.inspect().reason, 'release_integrity_failed');
});

test('unknown or malformed SQLite policy state and invalid databases fail closed', t => {
  const f = fixture(t);
  const missing = join(f.root, 'missing.sqlite');
  assert.equal(f.inspect({ databasePath: missing }).reason, 'invalid_database');
  const db = new DatabaseSync(f.databasePath);
  try {
    db.exec('CREATE VIEW organization_sso_policies AS SELECT \'synthetic\' AS organization_id, 0 AS enforced');
    assert.equal(f.inspect().reason, 'unknown_sso_state');
    db.exec('DROP VIEW organization_sso_policies; CREATE TABLE organization_sso_policies (organization_id TEXT)');
    assert.equal(f.inspect().reason, 'unknown_sso_state');
    db.exec('DROP TABLE organization_sso_policies; CREATE TABLE organization_sso_policies (organization_id TEXT, enforced INTEGER)');
    const insert = db.prepare('INSERT INTO organization_sso_policies VALUES (?, ?)');
    insert.run(f.organization.id, 2);
    assert.equal(f.inspect().reason, 'unknown_sso_state');
    db.exec('DELETE FROM organization_sso_policies');
    insert.run(' \t', 0);
    assert.equal(f.inspect().reason, 'unknown_sso_state');
    db.exec('DELETE FROM organization_sso_policies');
    insert.run(f.organization.id, 0);
    insert.run(f.organization.id, 0);
    assert.equal(f.inspect().reason, 'unknown_sso_state');
  } finally { db.close(); }
});

test('operator pins and manifest rows accept Windows SHA-256 casing without allowing aliases', t => {
  const f = fixture(t);
  const upperRows = f.manifest().replace(/^[a-f0-9]{64}/gmu, value => value.toUpperCase());
  const hash = f.approve(upperRows);
  const registry = join(f.root, 'operator-registry.json');
  writeFileSync(registry, JSON.stringify({ [hash.toUpperCase()]: 'pre-sso' }));
  assert.equal(f.inspect().safe, true);
  if (hash.toUpperCase() !== hash) {
    writeFileSync(registry, JSON.stringify({ [hash]: 'pre-sso', [hash.toUpperCase()]: 'pre-sso' }));
    assert.equal(f.inspect().reason, 'invalid_registry');
  }
});

function writeSsoPolicy(db, organizationId) {
  const issuer = 'https://identite.example.test/connexion';
  const fingerprint = organizationSsoProfileFingerprint({
    issuer, publicOrigin: 'https://tableaux.example.test', clientId: 'recette',
  });
  db.exec(organizationSsoPolicySchema);
  db.prepare(`INSERT INTO organization_sso_policies
    (organization_id, enforced, version, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
    VALUES (?, 0, 7, ?, ?, 1, 120)`).run(organizationId, issuer, fingerprint);
}

test('the exact operator pin admits a valid SSO v1 register and reads only committed policy state', t => {
  const f = fixture(t);
  const manifest = f.manifest();
  const hash = f.approve(manifest, ssoRegistryV1);
  const expected = {
    scope: 'managed-release-preflight', safe: true, installedDependenciesVerified: false,
    manifestSha256: hash, contract: ssoRegistryV1,
  };
  assert.deepEqual(f.inspect(), { ...expected, policyState: 'absent' });
  const db = new DatabaseSync(f.databasePath);
  try {
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    writeSsoPolicy(db, f.organization.id);
    assert.deepEqual(f.inspect(), { ...expected, policyState: 'disabled' });
    db.exec('BEGIN IMMEDIATE; UPDATE organization_sso_policies SET enforced = 1;');
    assert.deepEqual(f.inspect(), { ...expected, policyState: 'disabled' });
    db.exec('COMMIT');
    const before = [f.databasePath, f.databasePath + '-wal'].map(path => readFileSync(path));
    assert.deepEqual(f.inspect(), { ...expected, policyState: 'enforced' });
    assert.deepEqual([f.databasePath, f.databasePath + '-wal'].map(path => readFileSync(path)), before);
    f.approve(manifest, 'pre-sso');
    const blocked = f.inspect();
    assert.equal(blocked.safe, false);
    assert.equal(blocked.reason, 'sso_enforcement_unsupported');
    assert.equal(blocked.policyState, 'enforced');

    f.approve(manifest, ssoRegistryV1);
    f.write('server/index.mjs', 'a replacement execution file');
    assert.equal(f.inspect().reason, 'release_integrity_failed');
    writeFileSync(f.manifestPath, f.manifest());
    assert.equal(f.inspect().reason, 'unapproved_manifest');
  } finally { db.close(); }
});

test('the SSO v1 contract refuses a partial register, corrupt policy values and orphan organizations', t => {
  const f = fixture(t);
  f.approve(f.manifest(), ssoRegistryV1);
  const db = new DatabaseSync(f.databasePath);
  try {
    db.exec('CREATE TABLE organization_sso_policies (organization_id TEXT PRIMARY KEY, enforced INTEGER NOT NULL) STRICT');
    db.prepare('INSERT INTO organization_sso_policies VALUES (?, 1)').run(f.organization.id);
    assert.equal(f.inspect().reason, 'unknown_sso_state');
    db.exec('DROP TABLE organization_sso_policies;');
    writeSsoPolicy(db, f.organization.id);
    db.exec("UPDATE organization_sso_policies SET enforced = 1, issuer = 'https://identite.example.test/connexion?parametre=interdit'");
    const invalid = f.inspect();
    assert.equal(invalid.safe, false);
    assert.equal(invalid.reason, 'unknown_sso_state');
    assert.doesNotMatch(JSON.stringify(invalid), /parametre|fixture\.sqlite|Organisation de recette/u);

    db.exec("PRAGMA foreign_keys = OFF; UPDATE organization_sso_policies SET issuer = 'https://identite.example.test/connexion', organization_id = 'missing'");
    assert.equal(f.inspect().reason, 'unknown_sso_state');
  } finally { db.close(); }
});

test('a return to a release that ignores animation locks and private contents names the boards that carry them', t => {
  const f = fixture(t);
  const store = createStore(f.databasePath);
  const owner = store.createUser('Animatrice', 'locks@example.test', 'not-used');
  const boards = Array.from({ length: 3 }, (_, index) => store.createBoard(owner.id, `Budget ${index}`).id).sort();
  store.close();
  {
    using db = new DatabaseSync(f.databasePath);
    const place = db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, ?, ?)');
    const lock = (board, id, { locked = true, generation = 4 } = {}) => {
      place.run(board, id, JSON.stringify({ id, type: 'image', locked }), 4, 0);
      place.run(board, `:hold:${id}`, JSON.stringify({ generation, token: 'x' }), 0, 1);
    };
    lock(boards[0], 'photo');
    lock(boards[0], 'plan');
    // Levé, ou posé sur un objet recréé depuis : ce niveau ne tient plus rien.
    lock(boards[1], 'libre', { locked: false });
    lock(boards[1], 'ancien', { generation: 2 });
    place.run(boards[2], '~private:manche:personne:note', '{"type":"image"}', 0, 1);
    db.exec('BEGIN IMMEDIATE');
    restoreFacilitatorLocksV1(db);
    db.exec('COMMIT');
  }
  const report = f.inspect();
  assert.equal(report.safe, true, 'une annonce, pas un refus');
  assert.deepEqual(report.notices, [
    { code: 'object_holds_ignored', total: 1, objects: 2, boards: [{ board: boards[0], count: 2 }] },
    { code: 'private_contents_ignored', total: 1, objects: 1, boards: [{ board: boards[2], count: 1 }] },
  ]);
  assert.doesNotMatch(JSON.stringify(report), /Budget|photo|personne/u);
  members.push('server/object-holds.mjs', 'server/private-held-content.mjs');
  t.after(() => members.splice(-2));
  for (const file of members.slice(-2)) f.write(file, file);
  f.approve(f.manifest());
  assert.equal(f.inspect().notices, undefined, 'une version qui les connaît n’a rien à annoncer');
});
