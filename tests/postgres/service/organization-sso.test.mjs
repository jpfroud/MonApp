/** Rendre le SSO obligatoire pour un espace, sur une base PostgreSQL déjà en service : à blanc, puis pour de bon, Canevif arrêté. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../../../server/database.mjs';
import { openOrganizationSsoPolicyRegistry } from '../../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint } from '../../../server/organization-sso-proof.mjs';
import { createStore } from '../../../server/store.mjs';
import { commitPolicy } from '../../../scripts/prepare-organization-sso.mjs';
import { node, query, serviceBase } from './support.mjs';

const publicOrigin = 'https://canevif.recette.example.test';
const issuer = 'https://idp.recette.example.test/oidc';
const clientId = 'canevif-operator-fixture';
const secret = randomUUID();
const settings = { CANEVIF_PUBLIC_ORIGIN: publicOrigin, CANEVIF_SECURE_COOKIES: '1',
  CANEVIF_OIDC_ISSUER: issuer, CANEVIF_OIDC_CLIENT_ID: clientId, CANEVIF_OIDC_CLIENT_SECRET: secret };
const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ publicOrigin, issuer, clientId }) };
const runtime = { organizationSsoRuntime: true, organizationSsoProfile: profile };
const ordinary = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('CANEVIF_')));

async function fixture(t, contracts = ['organization-sso']) {
  const base = await serviceBase(t, { contracts });
  const store = createStore(base.address());
  const person = name => store.createUser(name, `${randomUUID()}@example.test`, 'x');
  const [owner, other] = [person('Propriétaire'), person('Témoin')];
  const organization = store.organizations.create(owner.id, 'Organisation de recette');
  const board = store.createBoard(owner.id, 'Tableau témoin');
  store.close();
  const subject = randomUUID();
  await query(base.name, 'INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES ($1, $2, $3, $4)', [issuer, subject, owner.id, new Date().toISOString()]);
  /** La commande du guide, dans l’environnement du service ; rend son compte rendu, réussi ou non. */
  async function prepare(changes = {}, { env = {}, apply = false } = {}) {
    const options = { organization: organization.id, owner: owner.id, 'max-auth-age-seconds': 180, 'expected-version': 0, ...changes };
    const args = ['scripts/prepare-organization-sso.mjs', ...Object.entries(options).flatMap(([name, value]) => [`--${name}`, String(value)]), ...apply ? ['--apply'] : []];
    const { stdout, code = 0 } = await node(args, { env: { ...ordinary, ...settings, CANEVIF_DB: base.address(), ...env } }).catch(error => error);
    for (const value of [secret, subject, owner.id, organization.id, profile.fingerprint]) assert.equal(stdout.includes(value), false, 'le compte rendu ne nomme personne');
    const report = JSON.parse(stdout);
    assert.equal(code, report.reason ? 1 : 0);
    return report;
  }
  const policies = () => query(base.name, 'SELECT organization_id, enforced::integer, version::integer, issuer, profile_fingerprint, minimum_auth_time::float8, max_auth_age_seconds::integer FROM organization_sso_policies ORDER BY organization_id');
  return { base, owner, other, organization, board, prepare, policies };
}
const accepted = { scope: 'prepare-organization-sso', maxAuthAgeSeconds: 180, startupPolicyChecksPassed: true };

test('la politique se joue à blanc sans rien laisser, puis s’applique, et le service l’exige aussitôt', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.prepare(), { ...accepted, prepared: false, policyVersion: 1 });
  assert.deepEqual(await f.policies(), []);

  const started = Math.floor(Date.now() / 1000);
  assert.deepEqual(await f.prepare({}, { apply: true }), { ...accepted, prepared: true, policyVersion: 1 });
  const [{ minimum_auth_time: minimum, ...policy }] = await f.policies();
  assert.deepEqual(policy, { organization_id: f.organization.id, enforced: 1, version: 1, issuer, profile_fingerprint: profile.fingerprint, max_auth_age_seconds: 180 });
  assert.ok(minimum >= started && minimum <= Math.floor(Date.now() / 1000));

  assert.throws(() => createStore(f.base.address()), { code: 'organization_sso_policy_activation_unavailable' }, 'sans le réglage, rien ne démarre');
  const store = createStore(f.base.address(), undefined, undefined, undefined, runtime);
  assert.equal(store.organizationSsoActive, true);
  assert.equal(store.snapshot(f.board.id, f.owner.id).board.name, f.board.name);
  store.close();
  assert.equal((await f.prepare({ 'expected-version': 1 }, { apply: true })).reason, 'policy_already_enforced');
});

test('propriétaire, version, profil et liaison sont vérifiés avant toute écriture', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  await query(f.base.name, 'INSERT INTO organization_sso_policies (organization_id, version) VALUES ($1, 3)', [f.organization.id]);
  const before = await f.policies();
  for (const [changes, env, reason] of [
    [{ organization: randomUUID() }, {}, 'organization_not_found'],
    [{ owner: f.other.id }, {}, 'organization_sso_runtime_owner_unavailable'],
    [{ 'max-auth-age-seconds': 604801 }, {}, 'invalid_arguments'],
    [{ 'expected-version': 3 }, { CANEVIF_SECURE_COOKIES: '0' }, 'organization_sso_runtime_config_invalid'],
    [{ 'expected-version': 3 }, { CANEVIF_OIDC_ISSUER: `${issuer}-autre` }, 'organization_sso_runtime_owner_unavailable'],
    [{ 'expected-version': 3 }, { CANEVIF_DB: '/tmp/canevif.sqlite' }, 'postgres_location_invalid'],
    [{ 'expected-version': 3 }, { CANEVIF_DB: f.base.owner }, 'postgres_account_too_powerful'],
    [{}, {}, 'policy_version_conflict'],
  ]) {
    assert.deepEqual(await f.prepare(changes, { env, apply: true }), { scope: accepted.scope, prepared: false, reason });
    assert.deepEqual(await f.policies(), before);
  }
  assert.deepEqual(await f.prepare({ 'expected-version': 3 }, { apply: true }), { ...accepted, prepared: true, policyVersion: 4 });
});

test('un service en marche, un déclencheur étranger ou un contrat absent font refuser', { timeout: 90_000 }, async t => {
  const f = await fixture(t);
  const store = createStore(f.base.address());
  assert.equal((await f.prepare({}, { apply: true })).reason, 'postgres_in_use');
  assert.deepEqual(await f.policies(), []);
  store.close();

  await query(f.base.name, `CREATE FUNCTION etranger() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN NEW.enforced := 0; RETURN NEW; END';
    CREATE TRIGGER etranger BEFORE INSERT ON organization_sso_policies FOR EACH ROW EXECUTE FUNCTION etranger()`);
  assert.equal((await f.prepare({}, { apply: true })).reason, 'organization_sso_policy_unavailable');
  assert.deepEqual(await f.policies(), []);

  await query(f.base.name, `DROP TRIGGER etranger ON organization_sso_policies; INSERT INTO organizations (id, name) VALUES ('autre-espace', 'Autre')`);
  await query(f.base.name, `INSERT INTO organization_sso_policies (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
    VALUES ('autre-espace', 1, $1, $2, 0, 180)`, [profile.issuer, profile.fingerprint]);
  const [other] = await f.policies();
  await query(f.base.name, 'CREATE RULE etranger AS ON INSERT TO organization_sso_policies DO INSTEAD NOTHING');
  assert.equal((await f.prepare({}, { apply: true })).reason, 'organization_sso_policy_unavailable', 'une règle qui écarte l’écriture se voit à la relecture');
  assert.deepEqual(await f.policies(), [other]);

  const bare = await fixture(t, []);
  assert.equal((await bare.prepare({}, { apply: true })).reason, 'organization_sso_contract_required');
});

test('le secret OIDC vient d’une seule source lisible, et le fichier donne la même empreinte', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  const file = join(f.base.files, 'client-secret');
  const env = { CANEVIF_OIDC_CLIENT_SECRET: undefined, CANEVIF_OIDC_CLIENT_SECRET_FILE: file };
  const refused = async changes => assert.equal((await f.prepare({}, { env: { ...env, ...changes }, apply: true })).reason, 'organization_sso_runtime_config_invalid');
  await refused({});
  await refused({ CANEVIF_OIDC_CLIENT_SECRET_FILE: undefined });
  await writeFile(file, `${secret}\n`);
  await refused({ CANEVIF_OIDC_CLIENT_SECRET: secret });
  assert.deepEqual(await f.policies(), []);
  assert.equal((await f.prepare({}, { env, apply: true })).prepared, true);
  assert.equal((await f.policies())[0].profile_fingerprint, profile.fingerprint);
});

test('une liaison perdue pendant l’enregistrement ne s’annonce pas comme un échec', () => {
  const failing = code => ({ exec() { throw Object.assign(new Error(code), { code }); } });
  assert.throws(() => commitPolicy(failing('database_link_lost')), { code: 'policy_outcome_unknown' });
  assert.throws(() => commitPolicy(failing('autre')), { code: 'autre' });
});

test('un autre espace au propriétaire absent n’empêche pas de préparer celui-ci', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  await query(f.base.name, "INSERT INTO organizations (id, name) VALUES ('autre-espace', 'Autre')");
  await query(f.base.name, `INSERT INTO organization_sso_policies (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
    VALUES ('autre-espace', 1, $1, $2, 0, 180)`, [profile.issuer, profile.fingerprint]);
  assert.deepEqual(await f.prepare({}, { apply: true }), { ...accepted, prepared: true, policyVersion: 1 });
  assert.equal((await f.policies()).length, 2);
});

test('une politique abîmée n’est jamais prise pour une absence', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  const rules = await query(f.base.name, "SELECT conname AS name, pg_get_constraintdef(oid) AS text FROM pg_constraint WHERE conrelid = 'organization_sso_policies'::regclass AND contype = 'c'");
  assert.ok(rules.length >= 6);
  await query(f.base.name, `ALTER TABLE organization_sso_policies ${rules.map(({ name }) => `DROP CONSTRAINT "${name}"`).join(', ')}`);
  const read = options => {
    const db = openDatabase(f.base.address(), { readOnly: true });
    try { return openOrganizationSsoPolicyRegistry(db, options); } finally { db.close(); }
  };
  assert.equal(read(), null);
  for (const [enforced, options] of [[1, undefined], [1, { allowEnforced: true }], [9, { allowEnforced: true }], [0, undefined]]) {
    await query(f.base.name, 'DELETE FROM organization_sso_policies');
    await query(f.base.name, `INSERT INTO organization_sso_policies (organization_id, enforced, version) VALUES ($1, ${enforced}, ${enforced ? 1 : 0})`, [f.organization.id]);
    assert.throws(() => read(options), { code: 'organization_sso_policy_unavailable' }, `politique ${enforced}`);
  }
  assert.throws(() => createStore(f.base.address()), { code: 'postgres_schema_incomplete' }, 'le service ne sert pas une base sans ces règles');
  await query(f.base.name, `ALTER TABLE organization_sso_policies ${rules.map(({ name, text }) => `ADD CONSTRAINT "${name}" ${text} NOT VALID`).join(', ')}`);
  assert.throws(() => createStore(f.base.address()), { code: 'postgres_schema_incomplete' }, 'ni avec des règles remises sans relire les lignes');
});
