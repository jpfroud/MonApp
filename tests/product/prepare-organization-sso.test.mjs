import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, linkSync, readFileSync, readdirSync, unlinkSync, watch, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { prepareOrganizationSsoSnapshot } from '../../scripts/prepare-organization-sso.mjs';
import { openOrganizationSsoPolicyRegistry, organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint } from '../../server/organization-sso-proof.mjs';
import { createStore } from '../../server/store.mjs';
import { temporaryDatabase } from './support.mjs';

const exec = promisify(execFile);
const publicOrigin = 'https://monapp.recette.example.test';
const issuer = 'https://idp.recette.example.test/oidc';
const clientId = 'monapp-operator-fixture';
const secret = 'fixture-secret-never-returned';
const settings = { MONAPP_PUBLIC_ORIGIN: publicOrigin, MONAPP_SECURE_COOKIES: '1',
  MONAPP_OIDC_ISSUER: issuer, MONAPP_OIDC_CLIENT_ID: clientId, MONAPP_OIDC_CLIENT_SECRET: secret };
const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ publicOrigin, issuer, clientId }) };
const subject = 'fixture-linked-owner';
const command = fileURLToPath(new URL('../../scripts/prepare-organization-sso.mjs', import.meta.url));

function readDatabase(path, work, options = {}) {
  const db = new DatabaseSync(path, options);
  try { return work(db); } finally { db.close(); }
}

function bind(db, userId, identityIssuer = issuer) {
  db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
    .run(identityIssuer, subject, userId, new Date().toISOString());
}

function snapshotHash(path) {
  return Object.fromEntries(['', '-wal', '-shm', '-journal'].filter(suffix => existsSync(path + suffix))
    .map(suffix => [suffix, createHash('sha256').update(readFileSync(path + suffix)).digest('hex')]));
}

async function fixture(t, { linked = true } = {}) {
  const temporary = await temporaryDatabase();
  t.after(temporary.close);
  const source = temporary.path;
  const output = join(dirname(source), 'prepared.sqlite');
  const store = createStore(source);
  let owner, other, organization, board;
  try {
    const person = name => store.createUser(name, randomUUID() + '@example.test', 'fixture-unused');
    owner = person('Propriétaire de recette');
    other = person('Témoin de recette');
    organization = store.organizations.create(owner.id, 'Organisation de recette');
    board = store.createBoard(owner.id, 'Tableau témoin de recette');
  } finally { store.close(); }
  if (linked) readDatabase(source, db => bind(db, owner.id));
  const options = { source, output, organizationId: organization.id, ownerId: owner.id, maxAuthAgeSeconds: 180, expectedVersion: 0 };
  return { options, source, output, owner, other, organization, board };
}

function assertNoWorkspace(path) {
  assert.ok(readdirSync(dirname(path)).every(name => !name.startsWith('.monapp-sso-prepare-')));
}

test('operator CLI prepares one verified copy and leaves the input bytes and default boot guard intact', async t => {
  const f = await fixture(t);
  const before = snapshotHash(f.source);
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('MONAPP_'))), ...settings };
  const args = ['--source', f.source, '--out', f.output, '--organization', f.organization.id, '--owner', f.owner.id,
    '--max-auth-age-seconds', '180', '--expected-version', '0'];
  const started = Math.floor(Date.now() / 1000);
  const { stdout, stderr } = await exec(process.execPath, [command, ...args], { env, windowsHide: true });
  assert.equal(stderr, '');
  assert.deepEqual(JSON.parse(stdout), { scope: 'prepare-organization-sso', prepared: true, policyVersion: 1,
    maxAuthAgeSeconds: 180, snapshotIncludedWal: false, startupPolicyChecksPassed: true, workspaceRemoved: true });
  for (const value of [secret, subject, f.source, f.output, f.owner.email, f.organization.id, profile.fingerprint]) {
    assert.equal(stdout.includes(value), false);
  }
  assert.deepEqual(snapshotHash(f.source), before);
  assert.deepEqual(Object.keys(snapshotHash(f.output)), ['']);
  assertNoWorkspace(f.source);
  readDatabase(f.output, db => {
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'delete');
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    const policy = openOrganizationSsoPolicyRegistry(db, { allowEnforced: true }).read(f.organization.id);
    assert.deepEqual({ ...policy, minimumAuthTime: started }, { enforced: 1, version: 1, issuer, profileFingerprint: profile.fingerprint,
      minimumAuthTime: started, maxAuthAgeSeconds: 180 });
    assert.ok(policy.minimumAuthTime >= started && policy.minimumAuthTime <= Math.floor(Date.now() / 1000));
  }, { readOnly: true });

  const candidateHash = snapshotHash(f.output);
  assert.throws(() => createStore(f.output), { code: 'organization_sso_policy_activation_unavailable' });
  assert.deepEqual(snapshotHash(f.output), candidateHash);
  const store = createStore(f.output, undefined, undefined, undefined, { organizationSsoRuntime: true, organizationSsoProfile: profile });
  try {
    assert.equal(store.organizationSsoActive, true);
    assert.equal(store.snapshot(f.board.id, f.owner.id).board.name, f.board.name);
  } finally { store.close(); }
  const ordinary = createStore(f.source);
  try { assert.equal(ordinary.organizationSsoActive, false); } finally { ordinary.close(); }

  await assert.rejects(exec(process.execPath, [command, ...args, '--organization', f.other.id], { env, windowsHide: true }), error => {
    assert.equal(error.code, 1);
    assert.deepEqual(JSON.parse(error.stdout), { scope: 'prepare-organization-sso', prepared: false, reason: 'invalid_arguments' });
    return true;
  });
});

test('offline preparation requires one readable OIDC secret source and keeps the same policy fingerprint', async t => {
  const f = await fixture(t);
  const before = snapshotHash(f.source);
  const file = join(dirname(f.source), 'client-secret');
  const env = { ...settings, MONAPP_OIDC_CLIENT_SECRET: undefined, MONAPP_OIDC_CLIENT_SECRET_FILE: file };
  const invalid = { code: 'organization_sso_runtime_config_invalid' };
  await assert.rejects(prepareOrganizationSsoSnapshot(f.options, env), invalid);
  writeFileSync(file, secret + '\n');
  await assert.rejects(prepareOrganizationSsoSnapshot(f.options, { ...env, MONAPP_OIDC_CLIENT_SECRET: secret }), invalid);
  assert.equal(existsSync(f.output), false);
  assertNoWorkspace(f.source);
  await prepareOrganizationSsoSnapshot(f.options, env);
  assert.deepEqual(snapshotHash(f.source), before);
  readDatabase(f.output, db => {
    const policy = openOrganizationSsoPolicyRegistry(db, { allowEnforced: true }).read(f.organization.id);
    assert.equal(policy.profileFingerprint, profile.fingerprint);
    assert.equal(policy.enforced, 1);
  }, { readOnly: true });
});

test('the offline preparation copies committed WAL frames without creating shared memory at the source', async t => {
  const { options, source, output, owner } = await fixture(t, { linked: false });
  // Exit with an open connection so SQLite leaves a committed WAL instead of checkpointing on last close.
  const child = `
    import { DatabaseSync } from 'node:sqlite';
    import { readFileSync } from 'node:fs';
    const [path,id,issuer,subject] = process.argv.slice(1);
    const db = new DatabaseSync(path);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; BEGIN IMMEDIATE;');
    db.prepare('INSERT INTO oidc_identities (issuer,subject,user_id,linked_at) VALUES (?,?,?,?)')
      .run(issuer,subject,id,new Date().toISOString());
    db.exec('COMMIT; BEGIN IMMEDIATE;');
    db.prepare('UPDATE oidc_identities SET subject = ? WHERE user_id = ?').run('uncommitted-fixture',id);
    if (!readFileSync(path+'-wal').length) process.exit(2);
    process.exit(0);
  `;
  await exec(process.execPath, ['--input-type=module', '-e', child, source, owner.id, issuer, subject], { windowsHide: true });
  if (existsSync(source + '-shm')) unlinkSync(source + '-shm');
  const before = snapshotHash(source);
  assert.ok(before['-wal']);
  assert.equal(before['-shm'], undefined);
  const report = await prepareOrganizationSsoSnapshot(options, settings);
  assert.equal(report.snapshotIncludedWal, true);
  assert.deepEqual(snapshotHash(source), before);
  assertNoWorkspace(source);
  readDatabase(output, db => {
    assert.equal(db.prepare('SELECT subject FROM oidc_identities WHERE user_id = ?').get(owner.id).subject, subject);
  }, { readOnly: true });
});

test('preparation checks the exact owner and monotonic policy version before emitting a file', async t => {
  const f = await fixture(t);
  readDatabase(f.source, db => {
    db.exec(organizationSsoPolicySchema);
    db.prepare('INSERT INTO organization_sso_policies(organization_id,version) VALUES (?,3)').run(f.organization.id);
  });
  const before = snapshotHash(f.source);
  for (const [override, env, code] of [
    [{ organizationId: randomUUID() }, settings, 'organization_not_found'],
    [{ ownerId: f.other.id }, settings, 'organization_sso_runtime_owner_unavailable'],
    [{ maxAuthAgeSeconds: 604801 }, settings, 'invalid_arguments'],
    [{ expectedVersion: 3 }, { ...settings, MONAPP_SECURE_COOKIES: '0' }, 'organization_sso_runtime_config_invalid'],
    [{ expectedVersion: 3 }, { ...settings, MONAPP_OIDC_ISSUER: issuer + '-unexpected' }, 'organization_sso_runtime_owner_unavailable'],
    [{}, settings, 'policy_version_conflict'],
  ]) {
    await assert.rejects(prepareOrganizationSsoSnapshot({ ...f.options, ...override }, env), { code });
    assert.equal(existsSync(f.output), false);
    assert.deepEqual(snapshotHash(f.source), before);
    assertNoWorkspace(f.source);
  }
  const report = await prepareOrganizationSsoSnapshot({ ...f.options, expectedVersion: 3 }, settings);
  assert.equal(report.policyVersion, 4);
  const beforeRetry = snapshotHash(f.output);
  await assert.rejects(prepareOrganizationSsoSnapshot({ ...f.options, source: f.output, output: f.output + '.again', expectedVersion: 4 }, settings),
    { code: 'policy_already_enforced' });
  assert.deepEqual(snapshotHash(f.output), beforeRetry);
  assert.equal(existsSync(f.output + '.again'), false);
  assert.deepEqual(snapshotHash(f.source), before);
});

test('preparation refuses source aliases, existing companions and rollback journals and publishes once under a race', async t => {
  const f = await fixture(t);
  await assert.rejects(prepareOrganizationSsoSnapshot({ ...f.options, output: f.source + '-wal' }, settings),
    { code: 'destination_aliases_snapshot' });
  const linkedInput = join(dirname(f.source), 'linked-source.sqlite');
  linkSync(f.source, linkedInput);
  await assert.rejects(prepareOrganizationSsoSnapshot({ ...f.options, source: linkedInput }, settings), { code: 'invalid_snapshot_file' });
  unlinkSync(linkedInput);
  writeFileSync(f.output + '-shm', 'fixture-output-companion');
  await assert.rejects(prepareOrganizationSsoSnapshot(f.options, settings), { code: 'destination_exists' });
  assert.equal(readFileSync(f.output + '-shm', 'utf8'), 'fixture-output-companion');
  unlinkSync(f.output + '-shm');
  writeFileSync(f.source + '-journal', 'fixture-refused-journal');
  const withJournal = snapshotHash(f.source);
  await assert.rejects(prepareOrganizationSsoSnapshot(f.options, settings), { code: 'rollback_journal_present' });
  assert.deepEqual(snapshotHash(f.source), withJournal);
  unlinkSync(f.source + '-journal');
  const before = snapshotHash(f.source);

  const attempts = await Promise.allSettled([prepareOrganizationSsoSnapshot(f.options, settings), prepareOrganizationSsoSnapshot(f.options, settings)]);
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(attempts.find(result => result.status === 'rejected').reason.code, 'destination_exists');
  assert.deepEqual(snapshotHash(f.source), before);
  assertNoWorkspace(f.source);
});


test('a changing snapshot or invalid foreign key cannot produce a candidate', async t => {
  const f = await fixture(t);
  const changedSidecar = f.source + '-shm';
  let writerRan = false;
  const observer = watch(dirname(f.source), (eventType, name) => {
    if (eventType !== 'rename' || !name?.startsWith('.monapp-sso-prepare-') || writerRan) return;
    writerRan = true;
    writeFileSync(changedSidecar, 'synthetic snapshot change');
  });
  t.after(() => observer.close());
  await assert.rejects(prepareOrganizationSsoSnapshot(f.options, settings), { code: 'snapshot_changed' });
  assert.equal(writerRan, true);
  assert.equal(readFileSync(changedSidecar, 'utf8'), 'synthetic snapshot change');
  assert.equal(existsSync(f.output), false);
  assertNoWorkspace(f.source);
  observer.close();
  unlinkSync(changedSidecar);

  readDatabase(f.source, db => {
    db.exec('PRAGMA foreign_keys = OFF');
    db.prepare("INSERT INTO organization_members(organization_id,user_id,role) VALUES (?,?,'member')")
      .run(f.organization.id, randomUUID());
  });
  const before = snapshotHash(f.source);
  await assert.rejects(prepareOrganizationSsoSnapshot(f.options, settings), { code: 'candidate_integrity_failed' });
  assert.equal(existsSync(f.output), false);
  assert.deepEqual(snapshotHash(f.source), before);
  assertNoWorkspace(f.source);
});

test('another space whose owner is unavailable does not prevent the preparation of this one', async t => {
  const f = await fixture(t);
  readDatabase(f.source, db => {
    db.exec(organizationSsoPolicySchema);
    db.prepare("INSERT INTO organizations (id, name) VALUES ('autre-espace', 'Autre')").run();
    db.prepare(`INSERT INTO organization_sso_policies (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
      VALUES ('autre-espace', 1, ?, ?, 0, 180)`).run(profile.issuer, profile.fingerprint);
  });
  assert.equal((await prepareOrganizationSsoSnapshot(f.options, settings)).policyVersion, 1);
});
