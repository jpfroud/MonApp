import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { organizationSsoPolicySchema, openOrganizationSsoPolicyRegistry } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint } from '../../server/organization-sso-proof.mjs';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE organizations (id TEXT PRIMARY KEY);
    CREATE TABLE organization_members (organization_id TEXT REFERENCES organizations(id), user_id TEXT, PRIMARY KEY (organization_id,user_id));
    INSERT INTO organizations VALUES ('organization');
    INSERT INTO organization_members VALUES ('organization','member');
  `);
  return db;
}

const unavailable = { code: 'organization_sso_policy_unavailable' };
const blocked = { code: 'organization_sso_policy_activation_unavailable' };

test('the read-only runtime inspection leaves an absent or valid disabled registry inactive', t => {
  const db = fixture(t);
  assert.equal(openOrganizationSsoPolicyRegistry(db), null);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'organization_sso_policies'").get(), undefined);
  db.exec(organizationSsoPolicySchema);
  db.prepare('INSERT INTO organization_sso_policies (organization_id) VALUES (?)').run('organization');
  db.exec('PRAGMA query_only = ON');
  assert.equal(openOrganizationSsoPolicyRegistry(db), null);
});

test('views and incomplete schemas are never interpreted as absence', t => {
  const db = fixture(t);
  db.exec("CREATE VIEW organization_sso_policies AS SELECT 'organization' AS organization_id, 0 AS enforced");
  assert.throws(() => openOrganizationSsoPolicyRegistry(db), unavailable);
  db.exec(`DROP VIEW organization_sso_policies;
    CREATE TABLE organization_sso_policies (organization_id TEXT PRIMARY KEY, enforced INTEGER NOT NULL) STRICT, WITHOUT ROWID;
    INSERT INTO organization_sso_policies VALUES ('organization', 0)`);
  assert.throws(() => openOrganizationSsoPolicyRegistry(db), unavailable);
});

// Sur PostgreSQL : tests/postgres/service/organization-sso.test.mjs, où la règle CHECK se retire avec le compte propriétaire.
test('damaged policy rows are never interpreted as absence', t => {
  const db = fixture(t);
  db.exec(organizationSsoPolicySchema);
  db.exec("PRAGMA ignore_check_constraints = ON; INSERT INTO organization_sso_policies VALUES ('organization', 1, 1, NULL, NULL, NULL, NULL)");
  assert.throws(() => openOrganizationSsoPolicyRegistry(db), unavailable);
  db.exec("UPDATE organization_sso_policies SET enforced = 9");
  assert.throws(() => openOrganizationSsoPolicyRegistry(db, { allowEnforced: true }), unavailable);
});

test('a valid active marker blocks default boot even with a complete policy', t => {
  const db = fixture(t);
  db.exec(organizationSsoPolicySchema);
  const issuer = 'https://identite.example.test/annuaire';
  const fingerprint = organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://app.example.test', clientId: 'synthetic' });
  db.prepare(`INSERT INTO organization_sso_policies
    (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
    VALUES ('organization', 1, ?, ?, 200000, 120)`).run(issuer, fingerprint);
  db.exec('PRAGMA query_only = ON');
  assert.throws(() => openOrganizationSsoPolicyRegistry(db), blocked);
  const registry = openOrganizationSsoPolicyRegistry(db, { allowEnforced: true });
  assert.deepEqual(registry.read('organization'), {
    enforced: 1, version: 1, issuer, profileFingerprint: fingerprint, minimumAuthTime: 200000, maxAuthAgeSeconds: 120,
  });
  assert.equal(registry.read('another'), null);
  assert.deepEqual([...registry.activeForMember('member')].map(({ id }) => id), ['organization']);
  assert.deepEqual([...registry.activeForMember('outsider')], []);
});
