import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createAuth } from '../../server/auth.mjs';
import { issuePassword, manageAddresses, manageIdentity } from '../../server/manage-accounts.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { createStore } from '../../server/store.mjs';
import { memoryLimits } from '../support/shared-state.mjs';
import { temporaryDatabase } from './support.mjs';

const issuer = 'https://identity.example.test';

function browser() {
  const request = { headers: {} };
  const jar = new Map();
  return { request, response: { appendHeader(_, value) {
    jar.set(value.split('=')[0], value.split(';')[0]);
    request.headers.cookie = [...jar.values()].join('; ');
  } } };
}

async function fixture(t, path = ':memory:') {
  const store = createStore(path);
  t.after(() => store.close());
  const auth = createAuth(store, { secureCookies: true, authRateLimit: true, limits: memoryLimits(Date.now), clientAddress: () => '192.0.2.1' });
  const own = browser();
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  const { user } = await auth.register(own.request, own.response, { name: 'Compte de recette', email, password });
  const { hash } = auth.readSession(own.request);
  const subject = randomUUID();
  assert.equal(store.linkOidcIdentity(issuer, subject, hash, user.id), true);
  const byProvider = () => {
    const other = browser();
    auth.startSession(other.request, other.response, user, 'oidc', { issuer, subject, verifiedAt: Date.now() });
    return other.request;
  };
  return { store, auth, own, user, email, password, hash, subject, byProvider };
}

async function stored(t) {
  const database = await temporaryDatabase();
  const made = await fixture(t, database.path);
  t.after(() => database.close());
  return { ...made, database };
}

test('« Mon compte » montre l’identité associée ; la retirer ferme les autres sessions et refuse son retour', async t => {
  const { store, auth, own, user, password, hash, subject, byProvider } = await fixture(t);
  const profile = store.accountProfile.read(user.id, hash);
  assert.deepEqual(profile.identities.map(({ provider }) => provider), ['identity.example.test']);
  assert.equal(profile.identityRemoval, 'password');
  assert.equal(store.accountProfile.recentIdentity(user.id, Date.now() - 60_000)?.provider, 'identity.example.test');
  assert.equal(store.accountProfile.recentIdentity(user.id, Date.now() + 60_000), undefined);

  const other = byProvider();
  assert.ok(auth.readSession(other));
  await assert.rejects(auth.removeIdentity(own.request, { password: randomUUID() }), { status: 403, code: 'wrong_password' });
  assert.ok(auth.readSession(other));
  assert.equal((await auth.removeIdentity(own.request, { password })).length, 1);
  assert.equal(auth.readSession(other), null);
  assert.ok(auth.readSession(own.request));
  assert.equal(store.oidcUser(issuer, subject), null);
  // Un retour du fournisseur commencé avant le retrait n’ouvre rien non plus.
  assert.throws(byProvider, { status: 401 });
  assert.deepEqual(store.accountProfile.read(user.id, hash).identities, []);
  await assert.rejects(auth.removeIdentity(own.request, { password }), { status: 409, code: 'identity_missing' });
});

test('changer de mot de passe retire l’identité quand la personne le demande, et la garde sinon', async t => {
  const { store, auth, own, password, subject } = await fixture(t);
  const second = randomUUID();
  await auth.changePassword(own.request, { currentPassword: password, newPassword: second });
  assert.ok(store.oidcUser(issuer, subject));
  await auth.changePassword(own.request, { currentPassword: second, newPassword: randomUUID(), removeIdentity: true });
  assert.equal(store.oidcUser(issuer, subject), null);
});

test('un espace à connexion obligatoire demande une preuve fraîche, et son propriétaire l’exploitation', async t => {
  const { store, auth, own, user, email, password, hash, subject, database } = await stored(t);
  const db = new DatabaseSync(database.path);
  t.after(() => db.close());
  db.exec(organizationSsoPolicySchema);
  const organization = store.organizations.create(store.createUser('Propriétaire', `${randomUUID()}@example.test`, '!x:y').id, 'Espace').id;
  db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')").run(organization, user.id);
  db.prepare('INSERT INTO organization_sso_policies (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds) VALUES (?, 1, ?, ?, 1, 3600)')
    .run(organization, issuer, 'a'.repeat(64));

  assert.equal(store.accountProfile.read(user.id, hash).identityRemoval, 'verification');
  // Désactivée, la personne retrouvera l’espace à sa réactivation : le mot de passe seul ne suffit toujours pas.
  db.exec(`CREATE TABLE IF NOT EXISTS organization_member_suspensions (organization_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (organization_id, user_id)) STRICT, WITHOUT ROWID;
    DELETE FROM organization_members WHERE user_id = '${user.id}'; INSERT INTO organization_member_suspensions VALUES ('${organization}', '${user.id}');`);
  assert.equal(store.accountProfile.read(user.id, hash).identityRemoval, 'verification');
  db.exec(`DELETE FROM organization_member_suspensions; INSERT INTO organization_members (organization_id, user_id, role) VALUES ('${organization}', '${user.id}', 'member');`);
  assert.equal(store.accountProfile.read(user.id, hash, () => true).identityRemoval, 'password');
  await assert.rejects(auth.removeIdentity(own.request, { password }, () => false), { status: 403, code: 'identity_proof_required' });
  const refused = randomUUID();
  await assert.rejects(auth.changePassword(own.request, { currentPassword: password, newPassword: refused, removeIdentity: true }, () => false), { code: 'identity_proof_required' });
  assert.ok(store.oidcUser(issuer, subject), 'le refus ne change rien');
  await auth.login(browser().request, browser().response, { email, password });

  const role = db.prepare('UPDATE organization_members SET role = ? WHERE organization_id = ? AND user_id = ?');
  db.prepare("UPDATE organization_members SET role = 'member' WHERE organization_id = ? AND role = 'owner'").run(organization);
  role.run('owner', organization, user.id);
  await assert.rejects(auth.removeIdentity(own.request, { password }, () => true), { status: 409, code: 'identity_removal_unavailable' });
  assert.throws(() => manageIdentity(database.path, email, { remove: true }), /would close to everyone/u);
  await assert.rejects(issuePassword(database.path, email), /--keep-identity/u);
  assert.equal((await issuePassword(database.path, email, { keepIdentity: true })).keptIdentities, 1);
  role.run('member', organization, user.id);
  assert.equal(manageIdentity(database.path, email).linked.length, 1);
  assert.equal(manageIdentity(database.path, email, { remove: true }).linked.length, 1);
  assert.equal(store.oidcUser(issuer, subject), null);
});

test('le mot de passe provisoire de l’exploitation retire l’identité associée', async t => {
  const { store, email, subject, database } = await stored(t);
  assert.equal((await issuePassword(database.path, email)).removedIdentities, 1);
  assert.equal(store.oidcUser(issuer, subject), null);
});

test('une adresse non prouvée se libère : sa propriétaire entre par l’organisation, l’autre compte garde son contenu', async t => {
  const { store, auth, own, user, email, password, database } = await stored(t);
  assert.equal(store.unprovenAddresses.count(), 0, 'un compte associé ne figure pas dans la liste');
  assert.throws(() => manageAddresses(database.path, { email, release: true }), /identity command/u);
  await auth.removeIdentity(own.request, { password });
  assert.deepEqual(manageAddresses(database.path).accounts.map(({ id }) => id), [user.id]);
  const claims = { issuer, subject: randomUUID(), verifiedAt: Date.now(), email, emailVerified: true, name: 'Vraie personne' };
  const client = browser();
  assert.equal((await auth.completeOidcLogin(client.request, client.response, claims)).associationRequired, true);
  const { replacement, endedSessions } = manageAddresses(database.path, { email, release: true });
  assert.equal(endedSessions, 1);
  assert.equal(auth.readSession(own.request), null);
  const { user: real } = await auth.completeOidcLogin(client.request, client.response, claims);
  assert.equal(real.email, email);
  assert.notEqual(real.id, user.id);
  const former = browser();
  assert.equal((await auth.login(former.request, former.response, { email: replacement, password })).user.id, user.id);
  assert.equal(store.unprovenAddresses.count(), 0);
});

test('un compte sans mot de passe garde son identité, sa seule entrée', async t => {
  const { store, auth } = await fixture(t);
  const client = browser();
  const { user } = await auth.completeOidcLogin(client.request, client.response, { issuer, subject: randomUUID(), verifiedAt: Date.now(), email: `${randomUUID()}@example.test`, emailVerified: true, name: 'Sans mot de passe' });
  assert.equal(store.accountProfile.read(user.id, auth.readSession(client.request).hash).identityRemoval, null);
  assert.equal(store.accountProfile.recentIdentity(user.id, 0), undefined);
  await assert.rejects(auth.removeIdentity(client.request, { password: randomUUID() }), { status: 409, code: 'password_unavailable' });
});

test('confirmer une collision d’adresse avec le mot de passe n’ouvre pas un espace à connexion obligatoire', async t => {
  const { store, auth, own, user, email, password, database } = await stored(t);
  await auth.removeIdentity(own.request, { password });
  const db = new DatabaseSync(database.path);
  t.after(() => db.close());
  db.exec(organizationSsoPolicySchema);
  const organization = store.organizations.create(store.createUser('Propriétaire', `${randomUUID()}@example.test`, '!x:y').id, 'Espace').id;
  const claims = verified => ({ issuer, subject: randomUUID(), verifiedAt: Date.now(), email, emailVerified: verified, name: 'Compte' });
  const confirm = (identity, cleared) => { const { request, response } = browser(); return auth.completeOidcLogin(request, response, identity, { accountId: user.id, email, password, current: async () => true, cleared }); };
  db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')").run(organization, user.id);
  db.prepare('INSERT INTO organization_sso_policies (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds) VALUES (?, 1, ?, ?, 1, 3600)')
    .run(organization, issuer, 'a'.repeat(64));
  assert.deepEqual(store.identityLinks.reservedBy(user.id), [organization]);
  for (const cleared of [undefined, new Set(), new Set([randomUUID()])]) assert.equal((await confirm(claims(false), cleared)).associationReserved, true);
  assert.equal(db.prepare('SELECT count(*) AS count FROM oidc_identities WHERE user_id = ?').get(user.id).count, 0);
  assert.equal((await confirm(claims(false), new Set([organization]))).user.id, user.id);
  assert.deepEqual(store.identityLinks.reservedBy(user.id), []);
});
