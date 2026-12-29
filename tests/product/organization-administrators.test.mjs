import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';
import { createStore } from '../../server/store.mjs';
import { installAdministration } from '../support/contracts.mjs';
import { account, request, startServer, temporaryDatabase, outsideRoom } from './support.mjs';


/** Un espace, deux salons ; `installed` active le contrat comme le ferait l’exploitant, serveur arrêté. */
async function workspace(t, { installed = true } = {}) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  createStore(database.path).close();
  if (installed) assert.equal(installAdministration(database.path), true);
  app = await startServer(database.path);
  const people = {};
  for (const name of ['owner', 'admin', 'second', 'member', 'outsider']) people[name] = await account(app.url, name);
  const call = (person, path, method = 'GET', body, headers) => request(app.url, path, {
    cookie: person?.cookie, method, body, headers: headers ?? (person && { 'X-Canevif-Account': person.id }) });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${status} ${data?.code}`); return data; };
  const { organization } = await ok(people.owner, '/api/organizations', 'POST', { name: 'Atelier' });
  const path = `/api/organizations/${organization.id}`;
  const join = async person => {
    const { token } = await ok(people.owner, `${path}/invites`, 'POST', {});
    await ok(person, '/api/organization-invites/redeem', 'POST', { token });
  };
  for (const name of ['admin', 'second', 'member']) await join(people[name]);
  const space = outsideRoom(database.path)((await ok(people.owner, `${path}/spaces`, 'POST', { name: 'Recherche' })).space);
  const role = (actor, person, next, expected) => call(actor, `${path}/administrators/${person.id}`, 'PUT', { role: next, expectedRole: expected });
  const name = (person, actor = people.owner) => role(actor, person, 'administrator', 'member');
  return { ...people, database, call, ok, path, organization, space, role, name, join,
    async restart() { await app.close(); app = await startServer(database.path); } };
}

const code = ({ status, data }) => `${status} ${data?.code ?? ''}`.trim();
const sql = (f, query, ...values) => { const db = new DatabaseSync(f.database.path); try { return db.prepare(query).all(...values); } finally { db.close(); } };

test('without the optional contract no command is offered and the owner stays alone', async t => {
  const f = await workspace(t, { installed: false });
  assert.equal((await f.ok(f.owner, '/api/organizations')).organizations[0].administrators, undefined);
  assert.equal(code(await f.name(f.admin)), '404 not_found');
  assert.equal(code(await f.call(f.owner, `${f.path}/ownership`)), '404 not_found');
  assert.equal(code(await f.call(f.owner, `${f.path}/ownership`, 'PUT', { userId: f.admin.id })), '404 not_found');
  assert.equal(code(await f.call(f.admin, `${f.path}/overview`)), '403 forbidden');
  assert.deepEqual(sql(f, "SELECT name FROM sqlite_schema WHERE name LIKE 'organization_admins%'"), []);
});

test('only someone who administers names another administrator, and never touches the owner', async t => {
  const f = await workspace(t);
  assert.equal((await f.ok(f.owner, '/api/organizations')).organizations[0].administrators, true);
  for (const person of [f.member, f.admin]) assert.equal(code(await f.name(f.admin, person)), '403 forbidden', 'un membre ne nomme personne, lui compris');
  assert.equal(code(await f.name(f.admin, f.outsider)), '404 organization_not_found');
  assert.equal(code(await f.call(null, `${f.path}/administrators/${f.admin.id}`, 'PUT', { role: 'administrator', expectedRole: 'member' })), '401 unauthorized');
  assert.equal(code(await f.name(f.outsider)), '404 organization_member_not_found');
  const pinless = { role: 'administrator', expectedRole: 'member' };
  assert.equal(code(await f.call(f.owner, `${f.path}/administrators/${f.admin.id}`, 'PUT', pinless, {})), '403 membership_account_changed');
  assert.equal(code(await f.call(f.owner, `${f.path}/administrators/${f.admin.id}`, 'PUT', pinless, { 'X-Canevif-Account': f.admin.id })), '403 membership_account_changed');
  assert.equal((await f.role(f.owner, f.admin, 'owner', 'member')).status, 400);

  assert.equal((await f.name(f.admin)).status, 200);
  assert.equal(code(await f.name(f.admin)), '409 organization_role_changed', 'le rôle affiché n’est plus le bon');
  assert.equal((await f.ok(f.admin, '/api/organizations')).organizations[0].role, 'administrator');
  assert.deepEqual((await f.ok(f.admin, `${f.path}/members?details=1`)).members.map(member => [member.name, member.role]),
    [['owner', 'owner'], ['admin', 'administrator'], ['member', 'member'], ['second', 'member']]);

  assert.equal((await f.name(f.second, f.admin)).status, 200);
  assert.equal(code(await f.role(f.admin, f.owner, 'member', 'administrator')), '403 forbidden');
  assert.equal(code(await f.call(f.admin, `${f.path}/members/${f.owner.id}`, 'DELETE')), '403 forbidden');
  assert.equal(code(await f.call(f.admin, `${f.path}/members/${f.owner.id}?heir=${f.second.id}`)), '403 forbidden');
  // Retirer un administrateur, puis lui-même : il redevient simple membre, tout de suite.
  assert.equal((await f.role(f.second, f.admin, 'member', 'administrator')).status, 200);
  assert.equal(code(await f.call(f.admin, `${f.path}/overview`)), '403 forbidden');
  assert.equal(code(await f.name(f.member, f.admin)), '403 forbidden');
  assert.equal((await f.role(f.second, f.second, 'member', 'administrator')).status, 200);
  assert.equal(code(await f.role(f.second, f.second, 'administrator', 'member')), '403 forbidden');
  const events = (await f.ok(f.owner, `${f.path}/audit?type=organization.administrator.added&type=organization.administrator.removed`)).events;
  assert.deepEqual(events.map(event => [event.type.split('.').at(-1), event.previousRole, event.role]),
    [['removed', 'administrator', 'member'], ['removed', 'administrator', 'member'], ['added', 'member', 'administrator'], ['added', 'member', 'administrator']]);
});

test('an administrator runs the workspace but opens no board and gives themselves nothing', async t => {
  const f = await workspace(t);
  assert.equal((await f.name(f.admin)).status, 200);
  for (const section of ['overview', 'members', 'members?details=1', 'invites', 'audit', 'classification', 'data-discovery', 'retention',
    'visitor-link-policy', 'activity-audience-policy', 'directory-groups', 'spaces']) {
    assert.equal((await f.call(f.admin, `${f.path}/${section}`)).status, 200, section);
    if (section !== 'spaces') assert.equal((await f.call(f.member, `${f.path}/${section}`)).status, 403, section);
  }
  const roster = `/api/spaces/${f.space.id}/members`;
  assert.equal((await f.call(f.admin, `${roster}/${f.member.id}`, 'PUT', { role: 'editor', expectedRole: null })).status, 200);
  assert.equal(code(await f.call(f.admin, `${roster}/${f.member.id}`, 'PUT', { role: 'viewer', expectedRole: null })), '409 space_role_changed');
  assert.equal(code(await f.call(f.admin, `${roster}/${f.member.id}`, 'PUT', { role: 'viewer' }, {})), '403 administration_account_changed');
  const { board } = await f.ok(f.member, '/api/boards', 'POST', { name: 'Budget confidentiel', spaceId: f.space.id });

  // Aucun accès de lui-même : ni rôle, ni contenus transmis, ni salon vidé dans un salon où il a un accès.
  assert.equal((await f.call(f.admin, `/api/boards/${board.id}`)).status, 404);
  for (const [method, body] of [['PUT', { role: 'viewer', expectedRole: null }], ['DELETE', { expectedRole: null }]]) {
    assert.equal(code(await f.call(f.admin, `${roster}/${f.admin.id}`, method, body)), '403 administrator_self_advantage');
  }
  assert.equal(code(await f.call(f.admin, `${f.path}/members/${f.member.id}?heir=${f.admin.id}`)), '403 administrator_self_advantage');
  const { token } = await f.ok(f.admin, `${f.path}/members/${f.member.id}?heir=${f.second.id}`);
  assert.equal(code(await f.call(f.admin, `${f.path}/members/${f.member.id}`, 'DELETE', { heirId: f.admin.id, token })), '403 administrator_self_advantage');
  const mine = outsideRoom(f.database.path)((await f.ok(f.admin, `${f.path}/spaces`, 'POST', { name: 'Salon ouvert' })).space);
  await f.ok(f.owner, `/api/spaces/${mine.id}/members/${f.admin.id}`, 'PUT', { role: 'viewer', expectedRole: null });
  assert.equal(code(await f.call(f.admin, `/api/spaces/${f.space.id}/removal?destination=${mine.id}`)), '403 administrator_self_advantage');
  assert.equal((await f.call(f.admin, `/api/spaces/${f.space.id}/removal?destination=`)).status, 200);
  assert.equal((await f.call(f.admin, `/api/boards/${board.id}`)).status, 404);

  // Gardé au propriétaire : ouvrir l’espace vers l’extérieur, lever une conservation, céder l’espace.
  for (const [section, body] of [['visitor-link-policy', { mode: 'closed', expectedVersion: 0, allowedLabelIds: [] }],
    ['activity-audience-policy', { enabled: true, expectedVersion: 0 }], ['ownership', { userId: f.admin.id }]]) {
    assert.equal(code(await f.call(f.admin, `${f.path}/${section}`, 'PUT', body)), '403 forbidden', section);
  }
  assert.equal(code(await f.call(f.admin, `${f.path}/retention/${board.id}`, 'PUT', { held: true, expectedVersion: 0 })), '404 board_not_found', 'un tableau en service ne se conserve pas ici');
  const db = new DatabaseSync(f.database.path);
  db.prepare('INSERT INTO board_retention_holds (board_id, organization_id, held_at, version) VALUES (?, ?, 1, 1)').run(board.id, f.organization.id);
  db.close();
  assert.equal((await f.ok(f.admin, `${f.path}/retention`)).boards[0].name, null, 'le nom d’un tableau fermé reste masqué');
  // Une référence propre à chaque personne y remplace l’identifiant ; elle ne sert qu’à celle qui l’a reçue.
  const listed = async person => (await f.ok(person, `${f.path}/retention`)).boards[0];
  const [toAdmin, toOwner] = [await listed(f.admin), await listed(f.owner)];
  assert.equal(toOwner.name, 'Budget confidentiel');
  assert.equal(new Set([board.id, toAdmin.id, toOwner.id]).size, 3);
  const release = (person, id) => f.call(person, `${f.path}/retention/${id}`, 'PUT', { held: false, expectedVersion: 1 });
  assert.equal(code(await release(f.admin, toAdmin.id)), '403 forbidden');
  for (const id of [board.id, toAdmin.id]) assert.equal(code(await release(f.owner, id)), '404 board_not_found');
  assert.equal((await release(f.owner, toOwner.id)).data.board.id, toOwner.id);
});

test('an administrator lifts no copy restriction, names the access they see, and empties no archive towards themselves', async t => {
  const f = await workspace(t);
  assert.equal((await f.name(f.admin)).status, 200);
  const path = `${f.path}/classification`;
  const label = (id, restrictReplication) => ({ id, name: id, description: 'Niveau de recette', color: 'teal', guidelineUrl: null, restrictReplication });
  const publish = async (person, labels) => {
    const { state } = await f.ok(person, path);
    const saved = await f.ok(person, path, 'PUT', { expectedVersion: state.version, catalog: { labels, defaultId: labels[0].id } });
    return f.call(person, `${path}/publish`, 'POST', { expectedVersion: saved.state.version });
  };
  assert.equal((await publish(f.admin, [label('ouvert', false), label('secret', true)])).status, 200, 'poser une restriction reste permis');
  assert.equal(code(await publish(f.admin, [label('ouvert', false), label('secret', false)])), '403 classification_restriction_owner_only');
  assert.equal((await publish(f.owner, [label('ouvert', false), label('secret', false)])).status, 200);
  // Retirer un niveau que le propriétaire ferme aux visiteurs le leur ouvrirait : lui seul le peut, qu’un tableau le porte ou non.
  const db = new DatabaseSync(f.database.path);
  db.prepare(`INSERT INTO organization_visitor_link_policies (organization_id, mode, version, allowed_label_ids) VALUES (?, 'read', 1, '["ouvert"]')`).run(f.organization.id);
  assert.equal(code(await publish(f.admin, [label('ouvert', false)])), '403 classification_rules_owner_only');
  // Même refus pour un niveau où il ferme l’IA.
  db.prepare("UPDATE organization_visitor_link_policies SET mode = 'closed', version = 2, allowed_label_ids = '[]' WHERE organization_id = ?").run(f.organization.id);
  const at = new Date().toISOString();
  db.prepare("INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color, archived) VALUES (?, 'Réglage de l’IA', ?, ?, ?, '#ffffff', 4)").run(`space-ai:${f.organization.id}`, f.owner.id, at, at);
  db.prepare("INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, 'settings', ?, 0)").run(`space-ai:${f.organization.id}`, JSON.stringify({ id: 'settings', enabled: true, blockedLabels: ['secret'], revision: 1 }));
  db.close();
  assert.equal(code(await publish(f.admin, [label('ouvert', false)])), '403 classification_rules_owner_only');
  assert.equal((await publish(f.admin, [label('ouvert', false), label('secret', false), label('autre', false)])).status, 200, 'le reste du catalogue lui reste ouvert');
  assert.equal((await publish(f.owner, [label('ouvert', false)])).status, 200);

  const roster = `/api/spaces/${f.space.id}/members`;
  assert.equal(code(await f.call(f.admin, `${roster}/${f.member.id}`, 'PUT', { role: 'editor' })), '400 invalid_request');
  assert.equal((await f.call(f.admin, `${roster}/${f.member.id}`, 'PUT', { role: 'editor', expectedRole: null })).status, 200);
  const { board } = await f.ok(f.member, '/api/boards', 'POST', { name: 'Budget', spaceId: f.space.id });
  await f.ok(f.member, `/api/boards/${board.id}/archive`, 'POST', {});
  const mine = outsideRoom(f.database.path)((await f.ok(f.admin, `${f.path}/spaces`, 'POST', { name: 'Salon ouvert' })).space);
  const removal = `/api/spaces/${f.space.id}/removal?destination=${mine.id}`;
  assert.equal((await f.call(f.admin, removal)).status, 200, 'sans accès à la destination, rien ne s’ouvre');
  await f.ok(f.owner, `/api/spaces/${mine.id}/members/${f.admin.id}`, 'PUT', { role: 'viewer', expectedRole: null });
  assert.equal(code(await f.call(f.admin, removal)), '403 administrator_self_advantage', 'une archive restaurée s’ouvrirait');
  assert.equal((await f.call(f.owner, removal)).status, 200);
});

test('leaving the workspace ends the administration for good', async t => {
  const f = await workspace(t);
  assert.equal((await f.name(f.admin)).status, 200);
  const { token } = await f.ok(f.admin, `${f.path}/membership`);
  await f.ok(f.admin, `${f.path}/membership`, 'DELETE', { token });
  assert.equal(code(await f.call(f.admin, `${f.path}/overview`)), '404 organization_not_found');
  await f.join(f.admin);
  assert.equal((await f.ok(f.admin, '/api/organizations')).organizations[0].role, 'member');
  assert.equal(code(await f.call(f.admin, `${f.path}/overview`)), '403 forbidden');
});

test('the workspace changes hands only with the consent of the person chosen', async t => {
  const f = await workspace(t);
  const ownership = `${f.path}/ownership`;
  for (const person of [f.owner, f.member]) assert.equal((await f.ok(person, ownership)).ownership.offer, null);
  assert.equal(code(await f.call(f.member, ownership, 'PUT', { userId: f.member.id })), '403 forbidden');
  assert.equal(code(await f.call(f.owner, ownership, 'PUT', { userId: f.outsider.id })), '404 organization_member_not_found');
  assert.equal(code(await f.call(f.owner, ownership, 'PUT', { userId: f.owner.id })), '409 organization_role_changed');
  assert.equal(code(await f.call(f.member, `${ownership}/accept`, 'POST')), '409 organization_offer_unavailable');
  await f.ok(f.owner, ownership, 'PUT', { userId: f.second.id });
  assert.equal((await f.ok(f.second, ownership)).ownership.offer.mine, true);
  assert.equal((await f.ok(f.member, ownership)).ownership.offer, null, 'une autre personne n’en sait rien');
  assert.equal(code(await f.call(f.member, `${ownership}/accept`, 'POST')), '409 organization_offer_unavailable');
  await f.ok(f.second, ownership, 'DELETE');
  assert.equal(code(await f.call(f.second, `${ownership}/accept`, 'POST')), '409 organization_offer_unavailable', 'refusée, elle ne vaut plus');

  assert.equal((await f.name(f.second)).status, 200);
  await f.ok(f.owner, ownership, 'PUT', { userId: f.second.id });
  assert.equal(code(await f.call(f.second, `${ownership}/accept`, 'POST', undefined, {})), '403 membership_account_changed');
  // Suspendue par l’annuaire entre-temps, puis au-delà de vingt espaces : la vérification se refait à l’acceptation.
  const db = new DatabaseSync(f.database.path);
  const many = Array.from({ length: 20 }, (_, index) => `plein-${index}`);
  for (const id of many) {
    db.prepare('INSERT INTO organizations (id, name) VALUES (?, ?)').run(id, id);
    db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'owner')").run(id, f.second.id);
  }
  assert.equal(code(await f.call(f.second, `${ownership}/accept`, 'POST')), '409 organization_owner_unavailable');
  for (const id of many) db.prepare('DELETE FROM organization_members WHERE organization_id = ?').run(id);
  db.close();
  await f.ok(f.second, `${ownership}/accept`, 'POST');
  assert.deepEqual(sql(f, 'SELECT user_id FROM organization_members WHERE organization_id = ? AND role = ?', f.organization.id, 'owner').map(row => row.user_id), [f.second.id]);
  assert.equal((await f.ok(f.owner, '/api/organizations')).organizations[0].role, 'administrator', 'l’ancien propriétaire administre encore');
  assert.equal(code(await f.call(f.owner, ownership, 'PUT', { userId: f.member.id })), '403 forbidden');
  assert.equal(code(await f.call(f.second, `${ownership}/accept`, 'POST')), '409 organization_offer_unavailable');
  await f.restart();
  assert.equal((await f.ok(f.second, '/api/organizations')).organizations[0].role, 'owner');
});

test('under required single sign-on, the space goes only to a linked, active person, and the installation restarts', async t => {
  const database = await temporaryDatabase();
  const stores = [];
  t.after(async () => { for (const store of stores) store.close(); await database.close(); });
  const time = Date.UTC(2026, 11, 23, 9);
  const issuer = 'https://identity.example.test/oidc';
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
  const seed = createStore(database.path);
  const [owner, linked, unlinked] = ['Nour', 'Camille', 'Luc'].map(name => seed.createUser(name, `${name}@example.test`, 'fixture-unused'));
  const organization = seed.organizations.create(owner.id, 'Atelier');
  seed.close();
  installAdministration(database.path);
  const db = new DatabaseSync(database.path);
  t.after(() => db.close());
  db.exec(organizationSsoPolicySchema);
  db.prepare(`INSERT INTO organization_sso_policies (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
    VALUES (?, 1, ?, ?, ?, 120)`).run(organization.id, issuer, profile.fingerprint, time / 1000);
  for (const person of [linked, unlinked]) db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')").run(organization.id, person.id);
  for (const person of [owner, linked]) db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
    .run(issuer, `sujet-${person.id}`, person.id, new Date(time).toISOString());
  t.mock.method(Date, 'now', () => time);
  const start = () => {
    const store = createStore(database.path, undefined, undefined, undefined, { organizationSsoProfile: profile, organizationSsoRuntime: true, organizationSsoNow: () => time });
    stores.push(store);
    return store;
  };
  const store = start();
  const commands = store.organizationAdministrators;
  const session = (person, digit, verified) => {
    const sessionHash = digit.repeat(64), expires = time + 86_400_000;
    store.replaceSession(null, sessionHash, person.id, time, expires, 'password');
    if (!verified) return { kind: 'member', accountId: person.id, sessionHash, accountPins: [person.id] };
    const proved = String(Number(digit) + 4).repeat(64);
    assert.ok(store.replaceVerifiedOidcSession(sessionHash, proved, person.id, time, expires, { issuer, authTime: time / 1000, verifiedAt: time,
      profileFingerprint: profile.fingerprint, subjectFingerprint: organizationSsoSubjectFingerprint(issuer, `sujet-${person.id}`) }));
    return { kind: 'member', accountId: person.id, sessionHash: proved, accountPins: [person.id] };
  };
  const unproved = session(owner, '1', false);
  for (const attempt of [() => commands.offer(organization.id, unproved, linked.id), () => commands.setRole(organization.id, unproved, linked.id, { role: 'administrator', expectedRole: 'member' })]) {
    assert.throws(attempt, { code: 'organization_sso_required' });
  }
  const giver = session(owner, '2', true), taker = session(linked, '3', true);
  assert.throws(() => commands.offer(organization.id, giver, unlinked.id), { code: 'organization_owner_unavailable' });
  commands.offer(organization.id, giver, linked.id);
  // L’annuaire suspend la personne entre la proposition et l’accord : rien ne change de main.
  const directory = '00000000-0000-4000-8000-000000000001', iso = new Date(time).toISOString();
  db.prepare('INSERT INTO scim_directories (id, organization_id, oidc_issuer) VALUES (?, ?, ?)').run(directory, organization.id, issuer);
  db.prepare('INSERT INTO scim_directory_users (user_id, directory_id, active, created_at, last_modified) VALUES (?, ?, 0, ?, ?)').run(linked.id, directory, iso, iso);
  assert.throws(() => commands.accept(organization.id, taker));
  assert.throws(() => commands.offer(organization.id, giver, linked.id), { code: 'organization_owner_unavailable' });
  assert.equal(store.organizations.roleOf(organization.id, owner.id), 'owner');
  db.prepare('UPDATE scim_directory_users SET active = 1 WHERE user_id = ?').run(linked.id);
  commands.accept(organization.id, taker);
  assert.equal(start().organizations.roleOf(organization.id, linked.id), 'owner', 'l’installation redémarre avec son nouveau propriétaire');
});

test('no other server file decides alone who administers a workspace', async () => {
  const directory = new URL('../../server/', import.meta.url);
  // Comparaisons gardées : la fonction commune, puis les gestes réservés au propriétaire et la protection de sa ligne.
  const allowed = { 'organization-administrators.mjs': 4, 'organizations.mjs': 4, 'organization-departures.mjs': 4, 'organization-suspensions.mjs': 1,
    // Commande d’exploitation : la base doit bien avoir un propriétaire avant qu’on le remplace.
    'organization-ownership-recovery.mjs': 1,
    // Rouvrir un type de fichier fermé aux invités revient au seul propriétaire.
    'organization-file-policy.mjs': 1 };
  const files = (await readdir(directory)).filter(file => /^(?:organization|space-group|workspace)[^/]*\.mjs$/u.test(file));
  assert.ok(files.length > 10);
  for (const file of files) {
    const source = await readFile(new URL(file, directory), 'utf8');
    const found = source.match(/[!=]==?\s*'owner'/gu)?.length ?? 0;
    assert.equal(found, allowed[file] ?? 0, `${file} : passer par « administers » ou justifier la comparaison`);
  }
});
