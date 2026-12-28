import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { buildOrganizationFixture, fixtureDirectory, fixtureId } from '../../scripts/organization-fixture.mjs';
import { createClient, openSessions, scimToken, startOrganizationServer } from '../../scripts/load-organization.mjs';
import { scimOptions } from '../../server/scim-http.mjs';
import { temporaryDatabase } from './support.mjs';

const userSchema = 'urn:ietf:params:scim:schemas:core:2.0:User';
const patchSchema = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
const organization = fixtureId('espace', 0);
const newcomer = index => ({ schemas: [userSchema], userName: `arrivee-${index}@example.test`, displayName: `Arrivée ${index}`,
  externalId: `arrivee-${index}`, active: true, emails: [{ value: `arrivee-${index}@example.test`, primary: true }] });

async function installation(t, options = {}, prepare = () => {}) {
  const database = await temporaryDatabase();
  buildOrganizationFixture(database.path, { accounts: 260, boards: 400, groups: 4, objects: 1 });
  const db = new DatabaseSync(database.path);
  prepare(db);
  const actors = openSessions(database.path, [0, 1]);
  const server = await startOrganizationServer(database.path, options);
  const client = createClient(server.url);
  t.after(async () => { client.close(); db.close(); await server.close(); await database.close(); });
  const count = db.prepare('SELECT count(*) AS n FROM organization_members WHERE organization_id = ?');
  return { db, client, server, owner: actors[0], members: () => count.get(organization).n };
}

async function signIn({ client, server }, subject) {
  const started = await client.call('/api/auth/oidc/start', { method: 'POST', body: {} });
  if (started.status !== 200) return started;
  const flow = started.headers['set-cookie'].map(line => line.split(';')[0]).join('; ');
  const { path } = await server.ask({ kind: 'authorize', url: started.data.authorizationUrl, subject });
  const returned = await client.call(path, { cookie: flow });
  const pending = returned.headers['set-cookie']?.map(line => line.split(';')[0]).filter(value => !value.endsWith('=')).join('; ');
  return client.call('/api/auth/oidc/complete-login', { method: 'POST', body: {}, cookie: pending || flow });
}

test('l’annuaire crée des comptes au-delà de l’espace plein, sans leur y donner accès', async t => {
  const place = await installation(t);
  const { client, db, owner } = place;
  assert.equal(place.members(), 200);
  const space = fixtureId('salon', 0);
  const created = await client.call('/scim/v2/Users', { scim: true, method: 'POST', body: newcomer(1) });
  assert.equal(created.status, 201);
  assert.equal(place.members(), 200);
  assert.equal(created.data.active, true);

  // Un groupe donne accès au salon à ses membres de l’espace ; le nouveau venu n’en est pas un.
  const group = fixtureId('groupe', 0);
  const grant = await client.call(`/api/spaces/${space}/group-grants/${group}`, { actor: owner, method: 'PUT', body: { role: 'editor', expectedRole: null } });
  assert.equal(grant.status, 200);
  const joined = await client.call(`/scim/v2/Groups/${group}`, { scim: true, method: 'PATCH', body: { schemas: [patchSchema],
    Operations: [{ op: 'add', path: 'members', value: [{ value: created.data.id }] }] } });
  assert.equal(joined.status, 200);
  const access = db.prepare('SELECT (SELECT count(*) FROM board_members WHERE user_id = $id) + (SELECT count(*) FROM organization_members WHERE user_id = $id) AS n');
  assert.equal(access.get({ id: created.data.id }).n, 0);

  const session = await signIn(place, 'arrivee-1');
  assert.equal(session.status, 200);
  const cookie = session.headers['set-cookie'].map(line => line.split(';')[0]).find(value => value.startsWith('__Host-canevif_session='));
  assert.deepEqual((await client.call('/api/organizations', { cookie })).data.organizations, []);
  assert.deepEqual((await client.call('/api/boards', { cookie })).data.boards, []);
  assert.equal((await client.call('/api/boards', { cookie, method: 'POST', body: { name: 'Mon premier tableau' } })).status, 201);

  // Une place se libère : l’invitation habituelle fait entrer la personne, et son groupe s’applique alors.
  const leaving = fixtureId('compte', 199);
  db.prepare('DELETE FROM organization_members WHERE organization_id = ? AND user_id = ?').run(organization, leaving);
  const invite = await client.call(`/api/organizations/${organization}/invites`, { actor: owner, method: 'POST', body: {} });
  assert.equal(invite.status, 201);
  const redeemed = await client.call('/api/organization-invites/redeem', { cookie, method: 'POST', body: { token: invite.data.token } });
  assert.equal(redeemed.status, 200);
  assert.deepEqual((await client.call(`/api/organizations/${organization}/spaces`, { cookie })).data.spaces.map(({ id }) => id), [space]);

  const suspended = await client.call(`/scim/v2/Users/${created.data.id}`, { scim: true, method: 'PATCH',
    body: { schemas: [patchSchema], Operations: [{ op: 'replace', path: 'active', value: false }] } });
  assert.equal(suspended.status, 200);
  assert.equal((await client.call('/api/boards', { cookie })).status, 401);
});

test('l’annuaire peut créer des comptes sans jamais remplir un espace', async t => {
  const place = await installation(t, { env: { CANEVIF_SCIM_ENROLL_MEMBERS: '0' } },
    db => db.prepare('DELETE FROM organization_members WHERE organization_id = ? AND user_id = ?').run(organization, fixtureId('compte', 199)));
  assert.equal(place.members(), 199);
  const created = await place.client.call('/scim/v2/Users', { scim: true, method: 'POST', body: newcomer(2) });
  assert.equal(created.status, 201);
  assert.equal(place.members(), 199);
});

test('sans ce réglage, l’annuaire remplit encore l’espace jusqu’à son plafond', async t => {
  const place = await installation(t, {},
    db => db.prepare('DELETE FROM organization_members WHERE organization_id = ? AND user_id = ?').run(organization, fixtureId('compte', 199)));
  for (const index of [3, 4]) assert.equal((await place.client.call('/scim/v2/Users', { scim: true, method: 'POST', body: newcomer(index) })).status, 201);
  assert.equal(place.members(), 200);
});

test('le réglage d’entrée dans l’espace n’accepte que 0 ou 1', () => {
  const env = { CANEVIF_SCIM_DIRECTORY_ID: fixtureDirectory.id, CANEVIF_SCIM_ORGANIZATION_ID: organization, CANEVIF_SCIM_TOKEN_SHA256: 'a'.repeat(64),
    CANEVIF_SCIM_TOKEN_EXPIRES_AT: '2030-01-01T00:00:00Z', CANEVIF_PUBLIC_ORIGIN: 'https://canevif.example.test' };
  assert.equal(scimOptions(env, true, null).enrollMembers, true);
  assert.equal(scimOptions({ ...env, CANEVIF_SCIM_ENROLL_MEMBERS: '1' }, true, null).enrollMembers, true);
  assert.equal(scimOptions({ ...env, CANEVIF_SCIM_ENROLL_MEMBERS: '0' }, true, null).enrollMembers, false);
  assert.throws(() => scimOptions({ ...env, CANEVIF_SCIM_ENROLL_MEMBERS: 'non' }, true, null), /CANEVIF_SCIM_ENROLL_MEMBERS/u);
});

test('le pic du matin : des centaines de connexions passent derrière une même adresse, une rafale sans fin est refusée', async t => {
  const place = await installation(t, { authRateLimit: true });
  for (let index = 0; index < 70; index += 1) assert.equal((await signIn(place, `sujet-${index}`)).status, 200, `connexion ${index + 1}`);
  const statuses = [];
  for (let index = 0; index < 460; index += 20) {
    statuses.push(...await Promise.all(Array.from({ length: 20 }, async () => (await place.client.call('/api/auth/oidc/start', { method: 'POST', body: {} })).status)));
  }
  assert.equal(statuses.filter(status => status === 200).length, 440);
  assert.deepEqual(statuses.slice(-5), [429, 429, 429, 429, 429]);
});

test('l’annuaire se lit page par page sans oubli ni doublon, et une page de groupes avec leurs membres reste courte', async t => {
  const { client } = await installation(t);
  const users = async query => (await client.call(`/scim/v2/Users?${new URLSearchParams(query)}`, { scim: true })).data;
  const seen = [];
  for (let startIndex = 1; startIndex <= 260; startIndex += 100) {
    const page = await users({ startIndex, count: 100 });
    assert.equal(page.totalResults, 260);
    seen.push(...page.Resources.map(({ id }) => id));
  }
  assert.equal(seen.length, 260);
  assert.equal(new Set(seen).size, 260);
  for (const filter of ['userName eq "personne-7@example.test"', 'externalId eq "sujet-7"']) {
    const found = await users({ filter });
    assert.deepEqual([found.totalResults, found.Resources.map(({ id }) => id)], [1, [fixtureId('compte', 7)]]);
    assert.deepEqual((await users({ filter, count: 0 })).Resources, []);
  }
  assert.equal((await users({ filter: 'userName eq "absente@example.test"' })).totalResults, 0);

  const groupSchema = 'urn:ietf:params:scim:schemas:core:2.0:Group';
  for (let index = 0; index < 10; index += 1) assert.equal((await client.call('/scim/v2/Groups', { scim: true, method: 'POST',
    body: { schemas: [groupSchema], displayName: `Groupe ajouté ${index}`, members: seen.map(value => ({ value, $ref: `https://annuaire.example.test/scim/v2/Users/${value}` })) } })).status, 201);
  const withMembers = (await client.call('/scim/v2/Groups?count=100', { scim: true })).data;
  assert.deepEqual([withMembers.totalResults, withMembers.itemsPerPage, withMembers.Resources.length], [14, 10, 10]);
  const rest = (await client.call('/scim/v2/Groups?count=100&startIndex=11', { scim: true })).data;
  assert.equal(new Set([...withMembers.Resources, ...rest.Resources].map(({ id }) => id)).size, 14);
  assert.equal((await client.call('/scim/v2/Groups?count=100&excludedAttributes=members', { scim: true })).data.Resources.length, 14);
});
