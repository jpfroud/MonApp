import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCanevifServer } from '../../server/index.mjs';
import { oidcOptions } from '../../server/oidc.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint } from '../../server/organization-sso-proof.mjs';
import { createStore } from '../../server/store.mjs';
import { temporaryDatabase } from './support.mjs';

const origin = 'https://canevif.recette.example.test:8443';
const issuer = 'https://identite.recette.example.test/oidc';
const clientId = 'canevif-fixture';
const secret = 'fixture-client-secret';
const subject = 'fixture-owner-subject';
const runtimeFlag = 'CANEVIF_ORGANIZATION_SSO_RUNTIME';
const common = {
  CANEVIF_SECURE_COOKIES: '1', CANEVIF_PUBLIC_ORIGIN: origin,
  CANEVIF_OIDC_ISSUER: issuer, CANEVIF_OIDC_CLIENT_ID: clientId, CANEVIF_OIDC_CLIENT_SECRET: secret,
};
const code = suffix => ({ code: 'organization_sso_' + suffix });
const fileHash = file => createHash('sha256').update(readFileSync(file)).digest('hex');

function productionStart(path, overrides = {}) {
  const keys = new Set([...Object.keys(process.env).filter(key => key.startsWith('CANEVIF_')),
    ...Object.keys(common), ...Object.keys(overrides), 'NODE_ENV']);
  const previous = new Map([...keys].map(key => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    Object.assign(process.env, common, { NODE_ENV: 'production' });
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    return createCanevifServer({ dbPath: path, staticDir: null });
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function change(path, work) {
  const db = new DatabaseSync(path);
  try { return work(db); } finally { db.close(); }
}

function seeded(path, identityIssuer = issuer) {
  const store = createStore(path);
  let owner, other, organization;
  try {
    const person = name => store.createUser(name, randomUUID() + '@example.test', 'fixture-unused');
    owner = person('Propriétaire de recette');
    other = person('Autre identité de recette');
    organization = store.organizations.create(owner.id, 'Organisation de recette');
  } finally { store.close(); }
  change(path, db => {
    db.exec(organizationSsoPolicySchema);
    db.prepare(`
      INSERT INTO organization_sso_policies(organization_id,enforced,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds)
      VALUES (?,1,?,?,?,120)
    `).run(organization.id, issuer, organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }), Math.floor(Date.now() / 1000));
    if (identityIssuer) bind(db, identityIssuer, owner.id, subject);
  });
  return { owner, other, organization };
}

function bind(db, identityIssuer, accountId, identitySubject) {
  db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
    .run(identityIssuer, identitySubject, accountId, new Date().toISOString());
}

test('OIDC rejects missing, ambiguous or invalid mounted secrets before opening SQLite without disclosing details', async t => {
  const { path, close } = await temporaryDatabase();
  t.after(close);
  const file = join(dirname(path), 'private-test-file');
  const mounted = { CANEVIF_OIDC_CLIENT_SECRET: undefined, CANEVIF_OIDC_CLIENT_SECRET_FILE: file };
  const refused = error => {
    assert.match(error.message, /^(?:OIDC |CANEVIF_OIDC_CLIENT_SECRET_FILE : |Connexion d’entreprise : )/u);
    assert.equal(error.stack.includes('private-test-file'), false);
    assert.equal(error.stack.includes(secret), false);
    assert.equal(error.cause, undefined);
    assert.equal(error.path, undefined);
    return true;
  };
  assert.throws(() => oidcOptions({ CANEVIF_OIDC_CLIENT_SECRET_FILE: file }, false), refused);
  assert.throws(() => productionStart(path, mounted), refused);
  writeFileSync(file, secret);
  assert.throws(() => productionStart(path, { CANEVIF_OIDC_CLIENT_SECRET_FILE: file }), refused);
  assert.throws(() => productionStart(path, { ...mounted, CANEVIF_OIDC_CLIENT_SECRET: '' }), refused);
  const fromCwd = relative(process.cwd(), file);
  const localFile = join(import.meta.dirname, '..', '..', 'starter.project.json');
  for (const invalid of ['', dirname(file), isAbsolute(fromCwd) ? 'private-test-file' : fromCwd, localFile]) {
    assert.throws(() => productionStart(path, { ...mounted, CANEVIF_OIDC_CLIENT_SECRET_FILE: invalid }), refused);
  }
  for (const value of ['', '\n', '   ', secret + ' ', '\ufeff' + secret, secret + '\0', secret + '\r',
    secret + '\n\n', secret + '\nsecond', Buffer.from([0xff]), 'a'.repeat(4096) + '\n']) {
    writeFileSync(file, value);
    assert.throws(() => productionStart(path, mounted), refused);
  }
  assert.equal(existsSync(path), false);
  for (const value of [secret, 'a'.repeat(4096), 'test:foo+bar=/']) {
    writeFileSync(file, value);
    assert.equal(oidcOptions({ ...common, ...mounted }, true).secret, value);
  }
  seeded(path);
  const initialHash = fileHash(path);
  assert.throws(() => productionStart(path, mounted), code('policy_activation_unavailable'));
  assert.equal(fileHash(path), initialHash);
  await productionStart(path, { ...mounted, [runtimeFlag]: '1' }).close();
});

test('explicit organization SSO startup uses the exact production profile before changing an existing database', async t => {
  const { path, close } = await temporaryDatabase();
  t.after(close);
  seeded(path);
  const initialHash = fileHash(path);
  for (const [settings, expected] of [
    [{}, code('policy_activation_unavailable')],
    [{ [runtimeFlag]: '0' }, code('policy_activation_unavailable')],
    [{ [runtimeFlag]: 'true' }, code('runtime_config_invalid')],
    [{ [runtimeFlag]: '1', CANEVIF_PUBLIC_ORIGIN: 'https://autre.recette.example.test' }, code('runtime_profile_mismatch')],
    [{ [runtimeFlag]: '1', CANEVIF_OIDC_ISSUER: issuer + '-unexpected' }, code('runtime_profile_mismatch')],
    [{ [runtimeFlag]: '1', CANEVIF_OIDC_CLIENT_ID: 'other-fixture-client' }, code('runtime_profile_mismatch')],
    [{ [runtimeFlag]: '1', CANEVIF_OIDC_ISSUER: issuer.replace('identite', 'IDENTITE') }, code('runtime_config_invalid')],
    [{ [runtimeFlag]: '1', CANEVIF_OIDC_ISSUER: undefined, CANEVIF_OIDC_CLIENT_ID: undefined, CANEVIF_OIDC_CLIENT_SECRET: undefined },
      code('runtime_config_invalid')],
  ]) {
    assert.throws(() => productionStart(path, settings), expected);
    assert.equal(fileHash(path), initialHash);
  }
  for (let restart = 0; restart < 2; restart++) {
    await productionStart(path, { [runtimeFlag]: '1' }).close();
  }
  assert.equal(change(path, db => db.prepare('SELECT count(*) AS total FROM sessions').get().total), 0);
});

test('explicit organization SSO startup requires an active provisioned registry, and closes a space whose owner is not active and linked', async t => {
  const { path, close } = await temporaryDatabase();
  t.after(close);
  const start = () => productionStart(path, { [runtimeFlag]: '1' });
  assert.throws(start, code('active_registry_required'));
  const { owner, other, organization } = seeded(path, 'https://autre-idp.recette.example.test');
  function failUnchanged(expected) {
    const original = fileHash(path);
    assert.throws(start, code(expected));
    assert.equal(fileHash(path), original);
  }
  // Le serveur sert les autres espaces ; le journal nomme celui qui reste fermé, et pourquoi.
  async function startsClosed(reason) {
    const lines = t.mock.method(console, 'error', () => {});
    await start().close();
    const logged = lines.mock.calls.map(({ arguments: [line] }) => line);
    lines.mock.restore();
    assert.equal(logged.length, reason ? 1 : 0, logged.join('\n'));
    if (reason) assert.ok(logged[0].includes(`organization_sso_${reason} · espace ${organization.id} fermé`), logged[0]);
  }
  await startsClosed('owner_unlinked');
  change(path, db => db.prepare('UPDATE organization_sso_policies SET enforced = 0').run());
  failUnchanged('active_registry_required');
  change(path, db => {
    db.prepare('UPDATE organization_sso_policies SET enforced = 1').run();
    bind(db, issuer, owner.id, subject);
    db.prepare("DELETE FROM organization_members WHERE organization_id = ? AND role = 'owner'").run(organization.id);
    db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'owner')").run(organization.id, other.id);
  });
  await startsClosed('owner_unlinked');

  const directoryId = randomUUID();
  change(path, db => {
    bind(db, issuer, other.id, subject + '-current');
    db.prepare('INSERT INTO scim_directories (id, organization_id, oidc_issuer) VALUES (?, ?, ?)').run(directoryId, organization.id, issuer);
    const time = new Date().toISOString();
    db.prepare(`
      INSERT INTO scim_directory_users (user_id,directory_id,active,created_at,last_modified)
      VALUES (?, ?, 0, ?, ?)
    `).run(other.id, directoryId, time, time);
  });
  await startsClosed('owner_suspended');
  change(path, db => db.prepare('UPDATE scim_directory_users SET active = 1 WHERE user_id = ?').run(other.id));
  await startsClosed(null);
});
