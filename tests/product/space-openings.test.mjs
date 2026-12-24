import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';
import { createStore } from '../../server/store.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const consent = { legacyDrained: true, rollbackReady: true };
const code = ({ status, data }) => `${status} ${data?.code ?? ''}`.trim();
const day = 86_400_000;

/** Un espace, son administrateur, un membre et deux personnes du dehors. */
async function workspace(t, { installed = true } = {}) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  createStore(database.path).close();
  if (installed) await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, consent);
  app = await startServer(database.path);
  const people = Object.fromEntries(await Promise.all(['owner', 'admin', 'member', 'lea', 'max'].map(async name => [name, await account(app.url, name)])));
  const call = (person, path, method = 'GET', body, headers) => request(app.url, path, {
    cookie: person?.cookie, method, body, headers: headers ?? (person && { 'X-MonApp-Account': person.id }) });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${status} ${data?.code}`); return data; };
  const { organization } = await ok(people.owner, '/api/organizations', 'POST', { name: 'Atelier' });
  const path = `/api/organizations/${organization.id}`;
  const invited = async person => ok(person, '/api/organization-invites/redeem', 'POST', { token: (await ok(people.owner, `${path}/invites`, 'POST', {})).token });
  for (const name of ['admin', 'member']) await invited(people[name]);
  if (installed) await ok(people.owner, `${path}/administrators/${people.admin.id}`, 'PUT', { role: 'administrator', expectedRole: 'member' });
  const setting = async (actor, listed, openEntry) => {
    const { revision } = (await ok(people.owner, `${path}/openings`)).opening;
    return call(actor, `${path}/openings`, 'PUT', { listed, openEntry, expectedRevision: revision });
  };
  const db = new DatabaseSync(database.path);
  t.after(() => db.close());
  return { ...people, app, db, call, ok, path, organization, invited, setting,
    spaces: async person => (await ok(person, '/api/organization-openings')).openings.spaces,
    enter: (person, action, id = organization.id) => call(person, `/api/organization-openings/${id}`, 'POST', { action }),
    requests: async () => (await ok(people.owner, `${path}/openings`)).opening.requests.map(({ userId }) => userId),
    decide: (actor, person, action) => call(actor, `${path}/openings/${person.id}`, 'POST', { action }),
    belongs: async person => (await ok(person, '/api/organizations')).organizations.some(({ id }) => id === organization.id),
    events: () => db.prepare('SELECT type, actor_id, subject_id FROM organization_audit WHERE organization_id = ? ORDER BY ordinal').all(organization.id) };
}

test('without the optional contract no space is offered, and every gesture gets the answer of an unknown space', async t => {
  const f = await workspace(t, { installed: false });
  assert.deepEqual(await f.ok(f.lea, '/api/organization-openings'), { openings: { installed: false, spaces: [] } });
  assert.equal(code(await f.enter(f.lea, 'ask')), '404 space_opening_not_found');
  assert.deepEqual(await f.ok(f.owner, `${f.path}/openings`), { opening: { installed: false, revision: 0, listed: false, openEntry: false, requests: [] } });
  assert.equal(code(await f.call(f.owner, `${f.path}/openings`, 'PUT', { listed: true, openEntry: false, expectedRevision: 0 })), '409 space_openings_not_installed');
  assert.equal(code(await f.decide(f.owner, f.lea, 'accept')), '404 not_found');
});

test('a space is hidden at first; hidden, unknown and own spaces all get the same answer', async t => {
  const f = await workspace(t);
  assert.deepEqual(await f.ok(f.owner, `${f.path}/openings`), { opening: { installed: true, revision: 0, listed: false, openEntry: false, requests: [] } });
  assert.deepEqual(await f.spaces(f.lea), []);
  const unknown = await f.enter(f.lea, 'ask', '00000000-0000-4000-8000-000000000000');
  for (const action of ['ask', 'join']) assert.deepEqual(await f.enter(f.lea, action), unknown);
  assert.equal(code(unknown), '404 space_opening_not_found');
  assert.equal((await f.setting(f.owner, true, false)).status, 200);
  assert.deepEqual(await f.enter(f.member, 'ask'), unknown, 'un membre n’a rien à demander');
  assert.deepEqual(await f.spaces(f.member), []);
  const [offered] = await f.spaces(f.lea);
  assert.deepEqual(offered, { id: f.organization.id, name: 'Atelier', members: 3, administrator: 'owner', entry: 'ask', requested: false });
  assert.doesNotMatch(JSON.stringify(offered), /@/u, 'aucune adresse ne sort');
  assert.equal((await f.setting(f.owner, false, false)).status, 200);
  assert.deepEqual(await f.enter(f.lea, 'ask'), unknown);
});

test('only those who administer the space set its visibility and see its requests', async t => {
  const f = await workspace(t);
  const openings = `${f.path}/openings`;
  const input = { listed: true, openEntry: false, expectedRevision: 0 };
  for (const [actor, expected] of [[f.member, '403 forbidden'], [f.lea, '404 organization_not_found'], [null, '401 unauthorized']]) {
    assert.equal(code(await f.call(actor, openings)), expected);
    assert.equal(code(await f.call(actor, openings, 'PUT', input)), expected);
    assert.equal(code(await f.call(actor, `${openings}/${f.lea.id}`, 'POST', { action: 'accept' })), expected);
  }
  for (const headers of [{}, { 'X-MonApp-Account': f.owner.id }]) {
    assert.equal(code(await f.call(f.admin, openings, 'PUT', input, headers)), '403 membership_account_changed');
    assert.equal(code(await f.call(f.lea, '/api/organization-openings', 'GET', undefined, headers)), '403 membership_account_changed');
    assert.equal(code(await f.call(f.lea, `/api/organization-openings/${f.organization.id}`, 'POST', { action: 'ask' }, headers)), '403 membership_account_changed');
  }
  for (const wrong of [{ ...input, openEntry: true, listed: false }, { ...input, listed: 1 }, { ...input, plus: 1 }, { listed: true, openEntry: false }]) {
    assert.equal((await f.call(f.admin, openings, 'PUT', wrong)).status, 400);
  }
  assert.equal((await f.call(f.admin, openings, 'PUT', input)).status, 200);
  assert.equal(code(await f.call(f.owner, openings, 'PUT', input)), '409 space_opening_changed');
  for (const wrong of [{}, { action: 'accept' }, { action: 'ask', plus: 1 }]) assert.equal((await f.call(f.lea, `/api/organization-openings/${f.organization.id}`, 'POST', wrong)).status, 400);
});

test('a request waits for a decision; a refusal stays unsaid, an acceptance opens the space, and the journal keeps the decisions', async t => {
  const f = await workspace(t);
  await f.setting(f.admin, true, false);
  const { board } = await f.ok(f.admin, '/api/boards', 'POST', { name: 'Ouvert ailleurs' });
  const socket = connectBoard(f.app.url, board.id, f.admin.cookie);
  t.after(() => socket.close());
  await socket.open;
  assert.equal(code(await f.enter(f.lea, 'join')), '409 space_opening_changed', 'la page montrait une entrée libre qui n’existe plus');
  assert.deepEqual((await f.enter(f.lea, 'ask')).data, { entered: false });
  await socket.next(({ type }) => type === 'notifications-changed');
  assert.deepEqual((await f.enter(f.lea, 'ask')).data, { entered: false }, 'répéter ne change rien');
  assert.deepEqual((await f.enter(f.max, 'ask')).data, { entered: false });
  assert.deepEqual((await f.requests()).sort(), [f.lea.id, f.max.id].sort());
  assert.equal(await f.belongs(f.lea), false);
  const waiting = [{ organizationId: f.organization.id, organizationName: 'Atelier', count: 2 }];
  for (const person of [f.owner, f.admin]) assert.deepEqual((await f.ok(person, '/api/notifications')).spaceRequests, waiting);
  for (const person of [f.member, f.lea]) assert.equal('spaceRequests' in await f.ok(person, '/api/notifications'), false);

  assert.equal((await f.decide(f.admin, f.max, 'decline')).status, 200);
  assert.equal(code(await f.decide(f.owner, f.max, 'accept')), '409 space_request_closed');
  assert.equal((await f.spaces(f.max))[0].requested, true, 'un refus ne se dit pas');
  assert.equal((await f.enter(f.max, 'ask')).status, 200);
  assert.deepEqual(await f.requests(), [f.lea.id], 'et ne se redemande pas avant trente jours');
  assert.equal((await f.decide(f.owner, f.lea, 'accept')).status, 200);
  assert.equal(await f.belongs(f.lea), true);
  assert.deepEqual((await f.ok(f.owner, `${f.path}/members`)).members.find(({ userId }) => userId === f.lea.id).role, 'member');
  assert.deepEqual(f.events().filter(({ type }) => /opening|entry|join/u.test(type)).map(event => ({ ...event })), [
    { type: 'organization.opening.listed', actor_id: f.admin.id, subject_id: null },
    { type: 'organization.join.declined', actor_id: f.admin.id, subject_id: f.max.id },
    { type: 'organization.join.accepted', actor_id: f.owner.id, subject_id: f.lea.id }]);
});

test('free entry admits anyone with an account, except who was removed, refused or deactivated', async t => {
  const f = await workspace(t);
  await f.setting(f.owner, true, true);
  assert.equal((await f.spaces(f.lea))[0].entry, 'join');
  assert.equal(code(await f.enter(f.lea, 'ask')), '409 space_opening_changed');
  assert.deepEqual((await f.enter(f.lea, 'join')).data, { entered: true });
  assert.equal(await f.belongs(f.lea), true);
  assert.equal(code(await f.enter(f.lea, 'join')), '404 space_opening_not_found');
  assert.deepEqual((await f.ok(f.lea, '/api/boards')).boards.filter(({ organizationId }) => organizationId), [], 'entrer n’ouvre aucun tableau');
  assert.ok(f.events().some(({ type, actor_id }) => type === 'organization.member.joined' && actor_id === f.lea.id));

  assert.equal((await f.call(f.owner, `${f.path}/members/${f.lea.id}`, 'DELETE')).status, 200);
  assert.equal((await f.spaces(f.lea))[0].entry, 'ask', 'retirée, elle ne revient pas seule');
  assert.equal(code(await f.enter(f.lea, 'join')), '409 space_opening_changed');
  await f.invited(f.lea);
  assert.equal(await f.belongs(f.lea), true, 'une invitation la fait revenir');

  assert.equal((await f.call(f.owner, `${f.path}/suspensions`, 'POST', { userIds: [f.lea.id] })).status, 200);
  assert.deepEqual(await f.spaces(f.lea), []);
  for (const action of ['join', 'ask']) assert.equal(code(await f.enter(f.lea, action)), '404 space_opening_not_found');
});

test('who was removed before the contract, or left as a guest, must ask again', async t => {
  const f = await workspace(t);
  await f.invited(f.lea);
  await f.invited(f.max);
  await f.ok(f.owner, `${f.path}/members/${f.lea.id}`, 'DELETE');
  await f.ok(f.owner, `${f.path}/administrators/${f.max.id}`, 'PUT', { role: 'guest', expectedRole: 'member' });
  const { token } = await f.ok(f.max, `${f.path}/membership`);
  await f.ok(f.max, `${f.path}/membership`, 'DELETE', { token });
  // Comme si l’exclusion n’avait pas été écrite : le journal la retrouve à l’ouverture.
  f.db.exec('DELETE FROM organization_join_requests');
  assert.equal((await f.setting(f.owner, true, true)).status, 200);
  for (const person of [f.lea, f.max]) assert.equal((await f.spaces(person))[0].entry, 'ask');
  // Retirée ensuite sous une image qui ignore le contrat : le geste lui-même la retrouve.
  f.db.exec('DELETE FROM organization_join_requests');
  for (const person of [f.lea, f.max]) {
    assert.equal(code(await f.enter(person, 'join')), '409 space_opening_changed');
    assert.equal((await f.spaces(person))[0].entry, 'ask');
    assert.equal(await f.belongs(person), false);
  }
});

test('free entry keeps places for invitations, and toggling it is counted', async t => {
  const f = await workspace(t);
  await f.setting(f.owner, true, true);
  const person = f.db.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)');
  const member = f.db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')");
  for (let index = 0; index < 147; index += 1) {
    person.run(`place-${index}`, `Personne ${index}`, `place-${index}@example.test`, 'fixture-unused');
    member.run(f.organization.id, `place-${index}`);
  }
  assert.equal(code(await f.enter(f.lea, 'join')), '409 organization_limit');
  await f.invited(f.lea);
  assert.equal(await f.belongs(f.lea), true);

  // Le quota du jour épuisé et trois comptes au bout de leur propre débit n’empêchent jamais de refermer.
  const event = f.db.prepare("INSERT INTO organization_audit (id, organization_id, type, actor_id, created_at) VALUES (?, ?, 'organization.entry.opened', ?, ?)");
  for (let index = 0; index < 500; index += 1) event.run(`bascule-${index}`, f.organization.id, f.owner.id, new Date().toISOString());
  let refused = 0;
  for (const person of [f.owner, f.lea, f.max]) for (let index = 0; index < 13; index += 1) refused += Number((await f.enter(person, 'ask', 'inconnu')).status === 429);
  assert.ok(refused >= 3);
  assert.equal((await f.setting(f.owner, true, false)).status, 200);
  assert.equal(code(await f.setting(f.owner, true, true)), '429 administration_rate_limited');
  assert.equal((await f.setting(f.owner, false, false)).status, 200);
});

test('one owner shows five spaces at most', async t => {
  const f = await workspace(t);
  const answers = [];
  for (let index = 0; index < 6; index += 1) {
    const { organization } = await f.ok(f.owner, '/api/organizations', 'POST', { name: `Autre ${index}` });
    answers.push(code(await f.call(f.owner, `/api/organizations/${organization.id}/openings`, 'PUT', { listed: true, openEntry: false, expectedRevision: 0 })));
  }
  assert.deepEqual([answers[4], answers[5]], ['200', '409 space_openings_limit']);
});

test('hiding the space drops its requests; a request lapses after thirty days', async t => {
  const f = await workspace(t);
  await f.setting(f.owner, true, false);
  await f.enter(f.lea, 'ask');
  await f.setting(f.owner, false, false);
  assert.deepEqual(await f.requests(), []);
  assert.equal(code(await f.decide(f.owner, f.lea, 'accept')), '409 space_request_closed');
  assert.equal('spaceRequests' in await f.ok(f.owner, '/api/notifications'), false);
  await f.setting(f.owner, true, false);
  assert.equal((await f.spaces(f.lea))[0].requested, false, 'écartée sans réponse, elle peut redemander');
  await f.enter(f.max, 'ask');
  f.db.prepare('UPDATE organization_join_requests SET requested_at = requested_at - ?').run(31 * day);
  assert.deepEqual(await f.requests(), []);
  assert.equal(code(await f.decide(f.owner, f.max, 'accept')), '409 space_request_closed');
  assert.equal((await f.spaces(f.max))[0].requested, false);
  await f.enter(f.max, 'ask');
  assert.deepEqual(await f.requests(), [f.max.id]);
});

test('requests are bounded per space, per account and per minute', async t => {
  const f = await workspace(t);
  await f.setting(f.owner, true, false);
  const now = Date.now();
  const person = f.db.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)');
  const pending = f.db.prepare('INSERT INTO organization_join_requests (organization_id, user_id, pending, barred, requested_at) VALUES (?, ?, 1, 0, ?)');
  for (let index = 0; index < 100; index += 1) {
    person.run(`file-${index}`, `Personne ${index}`, `file-${index}@example.test`, 'fixture-unused');
    pending.run(f.organization.id, `file-${index}`, now);
  }
  assert.equal(code(await f.enter(f.lea, 'ask')), '409 space_requests_full');
  f.db.exec('DELETE FROM organization_join_requests');
  const others = [];
  for (let index = 0; index < 10; index += 1) others.push((await f.ok(f.owner, '/api/organizations', 'POST', { name: `Autre ${index}` })).organization.id);
  for (const id of others) pending.run(id, f.lea.id, now);
  assert.equal(code(await f.enter(f.lea, 'ask')), '409 space_requests_limit');
  const answers = [];
  for (let index = 0; index < 14; index += 1) answers.push((await f.enter(f.max, 'ask', 'inconnu')).status);
  assert.deepEqual([answers[0], answers.at(-1)], [404, 429]);
});

test('a space with mandatory sign-in is offered only to a verified identity', async t => {
  const database = await temporaryDatabase();
  const issuer = 'https://identity.example.test/oidc', clock = Date.now();
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
  const first = createStore(database.path);
  const [owner, lea] = ['Nour', 'Léa'].map((name, index) => first.createUser(name, `sso-${index}@example.test`, 'fixture-unused'));
  const organization = first.organizations.create(owner.id, 'Fermé');
  first.close();
  await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, consent);
  const db = new DatabaseSync(database.path);
  db.exec(organizationSsoPolicySchema);
  for (const { id } of [owner, lea]) db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)').run(issuer, `sujet-${id}`, id, new Date(clock).toISOString());
  db.prepare('INSERT INTO organization_openings VALUES (?, 1, 1, 0, ?, ?)').run(organization.id, owner.id, clock);
  db.prepare(`INSERT INTO organization_sso_policies (organization_id, enforced, version, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
    VALUES (?, 1, 1, ?, ?, ?, 3600)`).run(organization.id, issuer, profile.fingerprint, Math.floor(clock / 1000));
  const store = createStore(database.path, undefined, undefined, undefined, { organizationSsoProfile: profile, organizationSsoRuntime: true, organizationSsoNow: () => clock });
  t.after(async () => { store.close(); db.close(); await database.close(); });
  const [plain, proved] = ['a', 'b'].map(digit => digit.repeat(64));
  const principal = sessionHash => ({ kind: 'member', accountId: lea.id, sessionHash, accountPins: [lea.id] });
  store.replaceSession(null, plain, lea.id, clock, clock + day, 'password');
  assert.deepEqual(store.spaceOpenings.list(principal(plain)).spaces, []);
  assert.throws(() => store.spaceOpenings.enter(organization.id, principal(plain), 'ask'), { status: 404, code: 'space_opening_not_found' });
  assert.ok(store.replaceVerifiedOidcSession(plain, proved, lea.id, clock, clock + day, { issuer, authTime: Math.floor(clock / 1000), verifiedAt: clock,
    profileFingerprint: profile.fingerprint, subjectFingerprint: organizationSsoSubjectFingerprint(issuer, `sujet-${lea.id}`) }));
  assert.deepEqual(store.spaceOpenings.list(principal(proved)).spaces.map(({ id }) => id), [organization.id]);
  assert.equal(store.spaceOpenings.enter(organization.id, principal(proved), 'ask').entered, false);
});

test('closing never uses up the right to remove someone, whatever the queue holds', async t => {
  const f = await workspace(t);
  await f.setting(f.owner, true, false);
  const event = f.db.prepare("INSERT INTO organization_audit (id, organization_id, type, actor_id, created_at) VALUES (?, ?, 'organization.opening.hidden', ?, ?)");
  for (let index = 0; index < 500; index += 1) event.run(`fermeture-${index}`, f.organization.id, f.owner.id, new Date().toISOString());
  const person = f.db.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)');
  const request = f.db.prepare('INSERT INTO organization_join_requests (organization_id, user_id, pending, barred, requested_at) VALUES (?, ?, 1, 0, ?)');
  for (let index = 0; index < 100; index += 1) {
    person.run(`file-${index}`, `Personne ${index}`, `file-${index}@example.test`, 'fixture-unused');
    request.run(f.organization.id, `file-${index}`, Date.now());
  }
  assert.equal((await f.setting(f.owner, false, false)).status, 200);
  assert.deepEqual(await f.requests(), []);
  await f.ok(f.owner, `${f.path}/members/${f.admin.id}`, 'DELETE');
  assert.equal(await f.belongs(f.admin), false);
});
