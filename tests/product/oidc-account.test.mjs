import assert from 'node:assert/strict';
import { randomUUID, scryptSync } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createAuth } from '../../server/auth.mjs';
import { createStore } from '../../server/store.mjs';
import { memoryLimits } from '../support/shared-state.mjs';
import { temporaryDatabase } from './support.mjs';

const issuer = 'https://identity.example.test';
const identity = () => ({
  issuer, subject: randomUUID(), verifiedAt: Date.now(),
  email: `${randomUUID()}@example.test`, emailVerified: true, name: 'Compte de recette',
});
const unavailable = { status: 401, code: 'unauthorized' };

function browser() {
  const request = { headers: {} };
  const jar = new Map(); // La session, puis le témoin d’appareil.
  const response = {
    appendHeader(key, value) {
      assert.equal(key, 'Set-Cookie');
      jar.set(value.split('=')[0], value.split(';')[0]);
      request.headers.cookie = [...jar.values()].join('; ');
    },
  };
  return { request, response };
}

function fixture(t, path = ':memory:') {
  const store = createStore(path);
  t.after(() => store.close());
  const auth = createAuth(store, { secureCookies: true, authRateLimit: true, limits: memoryLimits(Date.now), clientAddress: () => '192.0.2.1' });
  const complete = (claims, confirmation, { request, response } = browser()) =>
    auth.completeOidcLogin(request, response, claims, confirmation);
  async function local(email) {
    const { request, response } = browser();
    const password = randomUUID();
    const { user } = await auth.register(request, response, { name: 'Compte local', email, password });
    return { user, request, confirmation: { accountId: user.id, email, password, current: () => true } };
  }
  return { store, auth, complete, local };
}

test('OIDC creates only a passwordless account and a basic login proof, then follows the exact issuer and subject', async t => {
  const { store, auth, complete } = fixture(t);
  const claims = identity();
  const client = browser();
  const { user, previous } = await complete({ ...claims, authTime: 123, profileFingerprint: 'a'.repeat(64),
    subjectFingerprint: 'b'.repeat(64) }, undefined, client);
  assert.equal(previous, null);
  assert.deepEqual(user, { id: user.id, name: claims.name, email: claims.email });
  const { hash } = auth.readSession(client.request);
  assert.deepEqual(store.sessionOidcProof(user.id, hash), { issuer, verifiedAt: claims.verifiedAt });
  assert.deepEqual(store.boards(user.id), []);
  assert.deepEqual(store.organizations.list(user.id), []);
  assert.match(store.userByEmail(user.email).password_hash, /^![a-f0-9]{32}:[a-f0-9]{128}$/);
  await assert.rejects(auth.login({ headers: {} }, null, { email: user.email, password: randomUUID() }), { code: 'invalid_credentials' });
  const other = identity();
  const second = await complete({ ...other, subject: claims.subject, issuer: 'https://other.example.test' });
  assert.notEqual(second.user.id, user.id);
  assert.deepEqual((await complete({ ...claims, name: 'Autre nom', email: other.email })).user, user);
  await assert.rejects(complete({ ...claims, subject: randomUUID() }), unavailable);
});

test('OIDC does not assign an unverified address or disclose a subject as the display name', async t => {
  const { complete } = fixture(t);
  const claims = identity();
  const { user } = await complete({ ...claims, emailVerified: false, name: undefined });
  assert.match(user.email, /^[0-9a-f-]{36}@oidc\.invalid$/);
  assert.ok(user.name && !user.name.includes(claims.subject) && !user.name.includes(claims.email));
  assert.deepEqual((await complete(claims)).user, user);
  const missing = await complete({ ...identity(), email: undefined, emailVerified: false });
  assert.notEqual(missing.user.email, user.email);
  assert.match(missing.user.email, /@oidc\.invalid$/);
});

test('a provider omitting verification cannot duplicate or attach a local account without its proof', async t => {
  const { store, complete, local } = fixture(t);
  const claims = { ...identity(), emailVerified: false };
  const { user, confirmation } = await local(claims.email);
  assert.deepEqual(await complete(claims), { associationRequired: true, accountId: user.id });
  assert.equal(store.oidcUser(issuer, claims.subject), null);
  await assert.rejects(complete(claims, { ...confirmation, password: randomUUID() }), unavailable);
  assert.equal(store.oidcUser(issuer, claims.subject), null);
  assert.deepEqual((await complete(claims, confirmation)).user, user);
});

test('OIDC refuses suspended subjects and email collisions with directory accounts, including active accounts', async t => {
  const { store, complete } = fixture(t);
  const owner = store.createUser('Responsable', identity().email, 'unused');
  const organization = store.organizations.create(owner.id, 'Organisation de recette');
  const directory = { id: randomUUID(), organizationId: organization.id, oidcIssuer: issuer };
  const claims = identity();
  const { id } = store.scimDirectory.create(directory, {
    userName: claims.email, displayName: 'Compte géré', externalId: claims.subject, active: false,
  });
  const changed = identity();
  assert.equal(store.oidcUser(issuer, claims.subject), null);
  await assert.rejects(complete({ ...claims, email: changed.email }), unavailable);
  assert.equal(store.userByEmail(changed.email), undefined);
  await assert.rejects(complete({ ...changed, email: claims.email }), unavailable);
  store.scimDirectory.patch(directory, id, { active: true });
  assert.equal((await complete(claims)).user.id, id);
  await assert.rejects(complete({ ...changed, email: claims.email }), unavailable);
});

test('OIDC requires the exact local proof, preserves user data and both login methods, and refuses a concurrent link', async t => {
  const { store, auth, complete, local } = fixture(t);
  const claims = identity();
  const { user, confirmation } = await local(claims.email);
  const other = await local(identity().email);
  const board = store.createBoard(user.id, 'Tableau personnel');
  const client = browser();
  assert.deepEqual(await complete(claims, undefined, client), { associationRequired: true, accountId: user.id });
  assert.equal(client.request.headers.cookie, undefined);
  for (const invalid of [other.confirmation, { ...confirmation, accountId: other.user.id },
    { ...confirmation, password: randomUUID() }, { ...confirmation, current: () => false }]) {
    await assert.rejects(complete(claims, invalid, client), unavailable);
    assert.equal(store.oidcUser(issuer, claims.subject), null);
    assert.equal(client.request.headers.cookie, undefined);
  }
  const contender = { ...claims, subject: randomUUID() };
  const attempts = await Promise.allSettled([complete(claims, { ...confirmation, email: claims.email.toUpperCase() }),
    complete(contender, confirmation)]);
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  assert.deepEqual(attempts.find(result => result.status === 'fulfilled').value.user, user);
  const winner = attempts[0].status === 'fulfilled' ? claims : contender;
  assert.equal(store.oidcSubject(issuer, user.id), winner.subject);
  await assert.rejects(complete(winner, confirmation), unavailable);
  await assert.rejects(complete({ ...claims, subject: randomUUID() }), unavailable);
  assert.equal(store.boards(user.id)[0].id, board.id);
  const signedIn = browser();
  assert.deepEqual((await complete(winner, undefined, signedIn)).user, user);
  const { hash } = auth.readSession(signedIn.request);
  assert.deepEqual(store.sessionOidcProof(user.id, hash), { issuer, verifiedAt: winner.verifiedAt });
  assert.deepEqual((await auth.login(client.request, client.response, confirmation)).user, user);
});

test('OIDC association and ordinary login share the password attempt limit', async t => {
  const { local, complete, auth } = fixture(t);
  const claims = identity();
  const { confirmation } = await local(claims.email);
  const client = browser();
  for (let attempt = 0; attempt < 12; attempt++) {
    await assert.rejects(complete(claims, { ...confirmation, password: randomUUID() }, client), unavailable);
  }
  await assert.rejects(complete(claims, confirmation, client), { status: 429, code: 'rate_limited' });
  await assert.rejects(auth.login(client.request, client.response, confirmation), { status: 429, code: 'rate_limited' });
  assert.equal(client.request.headers.cookie, undefined);
});

test('OIDC rechecks the flow, session and credentials after asynchronous password verification', async t => {
  const database = await temporaryDatabase();
  const { store, auth, complete, local } = fixture(t, database.path);
  const db = new DatabaseSync(database.path);
  t.after(async () => { db.close(); await database.close(); });
  const claims = identity();
  const { user, confirmation, request } = await local(claims.email);
  const client = browser();
  await assert.rejects(complete(identity(), undefined, { ...client, request }), unavailable);
  let current = true;
  const expired = complete(claims, { ...confirmation, current: () => current }, client);
  current = false;
  await assert.rejects(expired, unavailable);
  const simultaneous = complete(claims, confirmation, client);
  client.request.headers.cookie = request.headers.cookie;
  await assert.rejects(simultaneous, unavailable);
  assert.equal(auth.readSession(client.request).user.id, user.id);
  const changed = complete(claims, confirmation);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run('changed', user.id);
  await assert.rejects(changed, unavailable);
  assert.equal(store.oidcUser(issuer, claims.subject), null);
});

test('OIDC rolls back account creation and association on a failed session write', async t => {
  const database = await temporaryDatabase();
  const { store, complete, local } = fixture(t, database.path);
  const db = new DatabaseSync(database.path);
  t.after(async () => { db.close(); await database.close(); });
  const claims = identity();
  const existing = identity();
  const { confirmation } = await local(existing.email);
  db.exec(`CREATE TRIGGER fail_session BEFORE INSERT ON session_oidc_proofs
    BEGIN SELECT RAISE(ABORT, 'fixture'); END`);
  const client = browser();
  await assert.rejects(complete(claims, undefined, client), unavailable);
  await assert.rejects(complete(existing, confirmation, client), unavailable);
  assert.equal(client.request.headers.cookie, undefined);
  assert.equal(store.userByEmail(claims.email), undefined);
  assert.equal(store.oidcUser(issuer, claims.subject), null);
  assert.equal(store.oidcUser(issuer, existing.subject), null);
  assert.equal(db.prepare('SELECT count(*) AS total FROM sessions').get().total, 1);
});

test('password rejection for a disabled credential does not depend on the random digest being unguessable', async t => {
  const { store, auth } = fixture(t);
  const email = identity().email;
  const password = randomUUID();
  const salt = '!' + 'a'.repeat(32);
  store.createUser('Compte sans mot de passe', email, `${salt}:${scryptSync(password, salt, 64).toString('hex')}`);
  const { request, response } = browser();
  await assert.rejects(auth.login(request, response, { email, password }), { code: 'invalid_credentials' });
  assert.equal(request.headers.cookie, undefined);
});
