import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { backupMonApp } from '../../scripts/backup.mjs';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { applicationAdministrationContract, inspectApplicationAdministrationObjects } from '../../server/application-administration-schema.mjs';
import { reassignmentDelay } from '../../server/application-administration.mjs';
import { createApplicationRules } from '../../server/application-rules.mjs';
import { issuePassword, manageAdministrators, recoverOwnership } from '../../server/manage-accounts.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationVisitorPolicyInput } from '../../server/organization-visitor-policy.mjs';
import { createStore } from '../../server/store.mjs';
import { missingRelease, publishedReleases, releaseModule, startRelease } from './previous-release.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const consent = { legacyDrained: true, rollbackReady: true, application: true };
const incompatible = { code: 'rolling_schema_incompatible' };
const hour = 3_600_000;
const start = { visitorMode: 'contribute', visitorMaxHours: 8760, visitorsUnderSso: true, spaceCreation: 'everyone' };
const visitors = { visitorLinksEnabled: true, visitorContributionEnabled: true };

async function installation(t, { contract = true, visitorOptions = visitors } = {}) {
  const database = await temporaryDatabase();
  const f = { path: database.path };
  t.after(async () => { await f.app?.close(); f.store?.close(); f.db?.close(); await database.close(); });
  createStore(database.path).close();
  if (contract) assert.deepEqual(await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, consent), { migrated: true });
  f.app = await startServer(database.path);
  // Un second processus porte les options des visiteurs, qui demandent HTTPS : il relit le réglage dans la base.
  f.store = createStore(database.path, {}, {}, undefined, visitorOptions);
  f.db = new DatabaseSync(database.path);
  f.people = Object.fromEntries(await Promise.all(['admin', 'owner', 'member'].map(async name => [name, await account(f.app.url, name)])));
  f.call = (person, path, method = 'GET', body, headers) => request(f.app.url, path, { cookie: person?.cookie, method, body, headers: { ...(person && { 'X-MonApp-Account': person.id }), ...headers } });
  f.ok = async (...args) => { const { status, data } = await f.call(...args); assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${status} ${JSON.stringify(data)}`); return data; };
  f.refused = async (code, ...args) => { const { status, data } = await f.call(...args); assert.equal(data.code, code, `${status} ${JSON.stringify(data)}`); return status; };
  f.email = person => f.db.prepare('SELECT email FROM users WHERE id = ?').get(person.id).email;
  f.designate = (person = f.people.admin) => manageAdministrators(f.path, { email: f.email(person) });
  f.settings = async change => {
    const { installation: { settings: { revision, ...current } } } = await f.ok(f.people.admin, '/api/application/settings');
    return f.ok(f.people.admin, '/api/application/settings', 'PUT', { ...current, ...change, expectedRevision: revision });
  };
  f.space = async (members = [f.people.member]) => {
    const { organization } = await f.ok(f.people.owner, '/api/organizations', 'POST', { name: 'Atelier' });
    for (const { id } of members) f.db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')").run(organization.id, id);
    return organization;
  };
  f.principal = person => ({ kind: 'member', accountId: person.id, accountPins: [person.id],
    sessionHash: f.db.prepare('SELECT token_hash AS hash FROM sessions WHERE user_id = ? ORDER BY expires_at DESC').get(person.id).hash });
  f.link = (board, person, { hours = 1, role = 'read' } = {}) => {
    try { return { status: 201, ...f.store.visitorLinks.create(board.id, person.id, hours * hour, null, role, { principal: f.principal(person) }) }; }
    catch (error) { if (error.status) return { status: error.status }; throw error; }
  };
  f.refusals = (board, person) => f.store.snapshot(board.id, person.id, undefined, f.principal(person)).visitorRefusals;
  return f;
}
const routes = [['settings'], ['settings', 'PUT'], ['spaces'], ['spaces', 'POST'], ['spaces/x'], ['spaces/x/owner', 'PUT'], ['accounts'], ['accounts/x'], ['accounts/x/suspension', 'PUT'], ['accounts/x/sessions', 'DELETE'], ['audit']];

test('without the contract or the role, the administration does not exist', async t => {
  await t.test('no contract', async child => {
    const f = await installation(child, { contract: false });
    for (const [path, method] of routes) assert.equal((await f.call(f.people.admin, `/api/application/${path}`, method, method && {})).status, 404, path);
    assert.throws(() => f.designate(), /pas installée/u);
  });
  const f = await installation(t);
  for (const person of [f.people.admin, f.people.owner]) {
    for (const [path, method] of routes) assert.equal((await f.call(person, `/api/application/${path}`, method, method && {})).status, 404, path);
    assert.equal('applicationAdministrator' in await f.ok(person, '/api/auth/me'), false);
  }
  f.designate();
  assert.equal((await f.ok(f.people.admin, '/api/auth/me')).applicationAdministrator, true);
  assert.equal((await f.call(f.people.owner, '/api/application/settings')).status, 404);
  assert.equal((await f.call(null, '/api/application/settings')).status, 401);
  assert.deepEqual((await f.ok(f.people.admin, '/api/application/settings')).installation.settings, { revision: 0, ...start });
  assert.equal((await f.call(f.people.admin, '/api/application/settings', 'GET', undefined, { 'X-MonApp-Account': f.people.owner.id })).status, 403);
  // Retiré pendant que la page est ouverte : la requête suivante ne trouve plus rien.
  manageAdministrators(f.path, { email: f.email(f.people.admin), remove: true });
  for (const [path, method] of routes) assert.equal((await f.call(f.people.admin, `/api/application/${path}`, method, method && {})).status, 404, path);
});

test('mandatory sign-in asks the administrator for the same proof, and an unread registry refuses', async t => {
  const f = await installation(t);
  f.designate();
  const { id } = await f.space();
  f.db.exec(organizationSsoPolicySchema);
  f.db.prepare(`INSERT INTO organization_sso_policies (organization_id, enforced, version, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds)
    VALUES (?, 1, 1, 'https://identity.example.test/oidc', ?, 1, 3600)`).run(id, 'a'.repeat(64));
  for (const path of ['settings', 'spaces', 'accounts', 'audit']) assert.equal(await f.refused('organization_sso_required', f.people.admin, `/api/application/${path}`), 403);
});

test('the ceiling closes personal links, never opens anything, and reopening revives no link', async t => {
  const f = await installation(t);
  f.designate();
  const { admin, owner } = f.people;
  const { board } = await f.ok(owner, '/api/boards', 'POST', { name: 'Titre secret' });
  const issue = body => f.link(board, owner, body);
  let issued = await issue({ hours: 48, role: 'contribute' });
  assert.equal(issued.status, 201);
  const links = () => f.db.prepare('SELECT count(*) AS total FROM board_visitor_links').get().total;

  assert.equal((await f.settings({ visitorMode: 'read' })).retiredLinks, 1);
  assert.equal(links(), 0, 'un lien de contribution dépasse la lecture');
  assert.equal((await issue({ hours: 48, role: 'contribute' })).status, 404);
  assert.deepEqual(f.refusals(board, owner), { contribution: 'application' });
  assert.equal((await issue({ hours: 48 })).status, 201);
  assert.equal((await f.settings({ visitorMaxHours: 24 })).retiredLinks, 1);
  assert.equal((await issue({ hours: 48 })).status, 409);
  issued = await issue({ hours: 24 });
  assert.equal(issued.status, 201);
  assert.ok(f.store.visitorLinks.redeem(issued.token));
  assert.equal((await f.settings({ visitorMode: 'closed' })).retiredLinks, 1);
  assert.deepEqual(f.refusals(board, owner), { links: 'application', contribution: 'application' });
  assert.equal((await issue({ hours: 1 })).status, 404);
  assert.equal((await f.settings(start)).retiredLinks, 0);
  assert.equal(links(), 0);
  assert.throws(() => f.store.visitorLinks.redeem(issued.token), { status: 404 });
  assert.equal((await issue({ hours: 1 })).status, 201);
  await f.refused('application_settings_changed', admin, '/api/application/settings', 'PUT', { ...start, expectedRevision: 0 });
  for (const wrong of [{ visitorMode: 'open' }, { visitorMaxHours: 9000 }, { visitorsUnderSso: 1 }, { spaceCreation: 'nobody' }, { extra: 1 }]) {
    assert.equal((await f.call(admin, '/api/application/settings', 'PUT', { ...start, expectedRevision: 5, ...wrong })).status, 400);
  }
  // Une image antérieure écrit directement : la base refuse, et un lien passé quand même est trié au démarrage.
  await f.settings({ visitorMode: 'read', visitorMaxHours: 2 });
  f.db.exec('DELETE FROM board_visitor_links');
  const insert = (created, expires) => f.db.prepare('INSERT INTO board_visitor_links VALUES (?, ?, ?, ?, ?, ?)').run('lien', board.id, owner.id, 'e'.repeat(64), created, expires);
  assert.throws(() => insert(Date.now(), Date.now() + 3 * hour), /monapp_visitor_ceiling/u);
  insert(Date.now(), Date.now() + hour);
  assert.throws(() => f.db.exec("INSERT INTO board_visitor_contribution_links VALUES ('lien')"), /monapp_visitor_ceiling/u);
  assert.throws(() => f.db.exec('UPDATE board_visitor_links SET expires_at = expires_at + 7200000'), /monapp_visitor_ceiling/u);
  f.db.exec('UPDATE application_settings SET visitor_mode = \'closed\'');
  createStore(f.path).close();
  assert.equal(links(), 0);
  // Retirer la dernière personne n’ouvre rien ; seule l’exploitation remet à zéro.
  manageAdministrators(f.path, { email: f.email(admin), remove: true });
  assert.equal((await issue({ hours: 1 })).status, 404);
  manageAdministrators(f.path, { reset: true });
  assert.equal((await issue({ hours: 1 })).status, 201);
});

test('an installation that keeps visitors closed stays closed under the widest setting', async t => {
  const f = await installation(t, { visitorOptions: {} });
  f.designate();
  await f.settings({ visitorMaxHours: 100 });
  const { board } = await f.ok(f.people.owner, '/api/boards', 'POST', { name: 'Tableau' });
  assert.equal((await f.call(f.people.owner, `/api/boards/${board.id}/visitor-link`, 'POST', { duration: 'hour' })).status, 404);
  assert.deepEqual((await f.ok(f.people.admin, '/api/application/settings')).installation.visitors, { linksEnabled: false, contributionEnabled: false, spaces: 0, openSpaces: 0 });
});

test('a space without any published label may open its links, until it publishes one', async t => {
  const f = await installation(t);
  const { owner } = f.people;
  const { id } = await f.space();
  const { board } = await f.ok(owner, '/api/boards', 'POST', { name: 'Tableau', organizationId: id });
  const refusals = () => f.refusals(board, owner);
  const read = () => f.store.organizationVisitorPolicy.read(id, f.principal(owner));
  assert.equal(refusals().links, 'policy', 'rien ne s’ouvre sans geste');
  let policy = read();
  assert.equal(policy.unclassifiedAvailable, true);
  assert.equal(policy.unclassified, false);
  const change = (body, person = owner) => {
    try { return { status: 200, policy: f.store.organizationVisitorPolicy.change(id, f.principal(person), { mode: 'read', expectedVersion: policy.version, allowedLabelIds: [], ...body }) }; }
    catch (error) { if (error.status) return { status: error.status }; throw error; }
  };
  assert.equal((change({})).status, 400, 'jamais sans la case');
  assert.equal((change({ unclassified: true, allowedLabelIds: ['ouvert'] })).status, 400, 'jamais avec des niveaux');
  assert.equal((change({ allowedLabelIds: ['*sans-classification*'] })).status, 400);
  assert.equal(change({ unclassified: true }, f.people.member).status, 403);
  ({ policy } = change({ unclassified: true }));
  assert.deepEqual([policy.mode, policy.unclassified, policy.allowedLabelIds], ['read', true, []]);
  // La route lit la demande, puis le magasin la relit.
  const sent = { mode: 'closed', expectedVersion: 0, allowedLabelIds: [], unclassified: true };
  assert.deepEqual(organizationVisitorPolicyInput(organizationVisitorPolicyInput(sent)), sent);
  assert.equal((await f.link(board, owner)).status, 201);
  const labels = JSON.stringify({ labels: [{ id: 'ouvert', name: 'Ouvert', description: '', color: 'teal', guidelineUrl: null, restrictReplication: false }], defaultId: null });
  f.db.prepare('INSERT INTO organization_classifications (organization_id, version, published_version, published, draft) VALUES (?, 1, 0, NULL, ?)').run(id, labels);
  assert.equal(refusals()?.links, undefined, 'un brouillon ne change rien');
  f.db.prepare('UPDATE organization_classifications SET published_version = 1, published = ? WHERE organization_id = ?').run(labels, id);
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_visitor_links').get().total, 0);
  assert.equal(refusals().links, 'unclassified');
  policy = read();
  assert.equal((change({ mode: 'contribute', unclassified: true })).status, 409);
  assert.equal((change({ mode: 'closed' })).status, 200);
});

test('a suspended account loses its sessions, links and tokens, and gets none back', async t => {
  const f = await installation(t);
  f.designate();
  const { admin, owner, member } = f.people;
  const { board } = await f.ok(owner, '/api/boards', 'POST', { name: 'Titre secret' });
  assert.equal((await f.link(board, owner)).status, 201);
  const suspension = (person, suspended = true) => [admin, `/api/application/accounts/${person.id}/suspension`, 'PUT', { suspended }];
  await f.refused('application_account_self', ...suspension(admin));
  f.designate(member);
  await f.refused('application_account_administrator', ...suspension(member));
  manageAdministrators(f.path, { email: f.email(member), remove: true });
  assert.equal((await f.call(admin, '/api/application/accounts/inconnu/suspension', 'PUT', { suspended: true })).status, 404);

  assert.deepEqual((await f.ok(...suspension(owner))).state, { managed: false, suspended: true, directorySuspended: false, administrator: false });
  assert.equal((await f.call(owner, '/api/boards')).status, 401);
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_visitor_links').get().total, 0);
  assert.throws(() => f.db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('x', ?, ?)").run(owner.id, Date.now() + hour), /monapp_account_suspended/u);
  const { password } = await issuePassword(f.path, f.email(owner));
  const login = () => request(f.app.url, '/api/auth/login', { method: 'POST', body: { email: f.email(owner), password } });
  assert.equal((await login()).status, 401);
  assert.throws(() => manageAdministrators(f.path, { email: f.email(owner) }), /suspendu/u);
  await f.ok(...suspension(owner, false));
  assert.equal((await login()).status, 200);
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_visitor_links').get().total, 0);

  assert.equal((await f.ok(admin, `/api/application/accounts/${member.id}/sessions`, 'DELETE')).endedCount, 1);
  assert.equal((await f.call(member, '/api/boards')).status, 401);

  const time = new Date().toISOString();
  const { events } = await f.ok(admin, '/api/application/audit');
  assert.deepEqual(events.map(({ type }) => type), ['application.sessions.ended', 'application.account.reactivated', 'application.account.suspended',
    'application.administrator.removed', 'application.administrator.added', 'application.administrator.added']);
  assert.ok(events.at(-1).createdAt <= Date.parse(time) + hour);
});

test('suspension retires published integrations and grants through the database itself', async t => {
  const f = await installation(t);
  const trigger = f.db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'application_suspended_account_grants'").get().sql;
  // Même effet que les déclencheurs de l’annuaire : une table ajoutée d’un côté doit l’être de l’autre.
  const directory = f.db.prepare("SELECT group_concat(sql, char(10)) AS sql FROM sqlite_schema WHERE type = 'trigger' AND tbl_name = 'scim_directory_users'").get().sql;
  const touched = sql => [...new Set([...sql.matchAll(/(?:DELETE FROM|UPDATE) (board_\w+)/gu)].map(([, table]) => table))].sort();
  assert.deepEqual(touched(directory).filter(table => table !== 'board_visitor_links'), touched(trigger));
  // Les liens visiteurs partent avec closeAccount, essayé plus haut.
});

test('a space changes hands only when its owner is really away, never to the administrator, and shows no content', async t => {
  const f = await installation(t);
  f.designate();
  const { admin, owner, member } = f.people;
  const { id } = await f.space([member, admin]);
  await f.ok(owner, '/api/boards', 'POST', { name: 'Titre secret', organizationId: id });
  const path = `/api/application/spaces/${id}`;
  const assign = (to, from = owner) => [admin, `${path}/owner`, 'PUT', { from: from.id, to: to.id }];
  await f.refused('application_space_owner_present', ...assign(member));
  await f.ok(admin, `/api/application/accounts/${owner.id}/suspension`, 'PUT', { suspended: true });
  const { space } = await f.ok(admin, path);
  assert.equal(space.assignable, false);
  assert.ok(space.assignableFrom > Date.now());
  await f.refused('application_space_owner_present', ...assign(member));
  f.db.prepare('UPDATE application_account_suspensions SET suspended_at = suspended_at - ?').run(reassignmentDelay + 1);
  await f.refused('application_space_self', ...assign(admin));
  await f.refused('application_space_changed', ...assign(member, admin));
  await f.refused('application_space_heir', ...assign({ id: 'inconnu' }));
  f.db.prepare('INSERT INTO application_account_suspensions VALUES (?, 1)').run(member.id);
  await f.refused('application_space_heir', ...assign(member));
  assert.equal(String(recoverOwnership(f.path, id).candidates.find(person => person.id === member.id).obstacle), 'compte suspendu par l’administration générale');
  f.db.prepare('DELETE FROM application_account_suspensions WHERE user_id = ?').run(member.id);
  assert.equal((await f.ok(...assign(member))).space.owner.id, member.id);
  assert.equal(f.db.prepare("SELECT count(*) AS total FROM organization_audit WHERE type = 'organization.ownership.assigned' AND actor_id = ?").get(admin.id).total, 2);

  const answers = await Promise.all(['settings', 'spaces', `spaces/${id}`, 'accounts', `accounts/${owner.id}`, 'audit'].map(part => f.ok(admin, `/api/application/${part}`)));
  assert.doesNotMatch(JSON.stringify(answers), /secret/iu);
  assert.deepEqual(answers[1].spaces.map(({ name, members, boards, state }) => ({ name, members, boards, state })), [{ name: 'Atelier', members: 3, boards: 1, state: 'active' }]);
  assert.equal((await f.ok(admin, '/api/application/accounts?q=%25')).accounts.length, 0, 'le joker SQL est un caractère');
  assert.equal((await f.call(admin, '/api/application/accounts?q=a&q=b')).status, 400);
});

test('space creation can be reserved, and an administrator creates one for somebody else only', async t => {
  const f = await installation(t);
  f.designate();
  const { admin, owner } = f.people;
  await f.settings({ spaceCreation: 'administrators' });
  await f.refused('space_creation_reserved', owner, '/api/organizations', 'POST', { name: 'Refusé' });
  await f.ok(admin, '/api/organizations', 'POST', { name: 'Le mien' });
  const create = ownerEmail => [admin, '/api/application/spaces', 'POST', { name: 'Pour elle', ownerEmail }];
  await f.refused('application_space_self', ...create(f.email(admin)));
  await f.refused('application_space_owner', ...create('personne@example.test'));
  const { space } = await f.ok(...create(f.email(owner)));
  assert.equal((await f.ok(owner, '/api/organizations')).organizations.find(({ id }) => id === space.id).role, 'owner');
  assert.equal((await f.ok(admin, '/api/organizations')).organizations.some(({ id }) => id === space.id), false);
});

test('repeating one kind of action never erases another from the journal', async t => {
  const f = await installation(t);
  const rules = createApplicationRules(f.db, () => true);
  rules.record({ type: 'application.account.suspended', actorId: f.people.admin.id, subjectId: f.people.owner.id });
  f.db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 10100)
    INSERT INTO application_audit (scope, type, actor_id, created_at) SELECT 'installation', 'application.settings.changed', 'x', i FROM n`);
  createApplicationRules(f.db, () => true).record({ type: 'application.settings.changed', actorId: 'x' });
  const total = type => f.db.prepare('SELECT count(*) AS total FROM application_audit WHERE type = ?').get(type).total;
  assert.equal(total('application.settings.changed'), 10_000);
  assert.equal(total('application.account.suspended'), 1);
});

test('no new file tests the directory suspension alone', async () => {
  // Chaque fichier ci-dessous a été relu : les accès y passent aussi par une session, par accountActive ou par un retrait fait à la suspension.
  const reviewed = ['activity-audience.mjs', 'board-note-grants.mjs', 'board-read-grants.mjs', 'board-version-capture.mjs', 'live-board-embeds.mjs', 'manage-accounts.mjs', 'notifications.mjs',
    'organization-discovery-report.mjs', 'organization-ownership-recovery.mjs', 'organization-visitor-policy.mjs', 'organizations.mjs', 'sticky-reactions.mjs', 'store.mjs', 'version-embeds.mjs'];
  const directory = new URL('../../server/', import.meta.url);
  const found = [];
  for (const name of (await readdir(directory)).filter(file => file.endsWith('.mjs') && !file.startsWith('scim-'))) {
    const source = await readFile(new URL(name, directory), 'utf8');
    if (/scim_directory_users[^;`]{0,120}\bactive (?:=|<>) [01]|AFTER UPDATE OF active ON scim_directory_users/u.test(source)) found.push(name);
  }
  assert.deepEqual(found.sort(), reviewed);
});

for (const commit of publishedReleases) test(`a return to ${commit} opens nothing wider, then nothing is lost`, { skip: missingRelease(commit), timeout: 60_000 }, async t => {
  const f = await installation(t);
  f.designate();
  const { admin, owner, member } = f.people;
  const { board } = await f.ok(member, '/api/boards', 'POST', { name: 'Tableau' });
  await f.settings({ visitorMode: 'closed' });
  await f.ok(admin, `/api/application/accounts/${owner.id}/suspension`, 'PUT', { suspended: true });
  const { password } = await issuePassword(f.path, f.email(owner));
  const login = () => request(f.app.url, '/api/auth/login', { method: 'POST', body: { email: f.email(owner), password } });
  await f.app.close();
  f.store.close();
  f.app = await startRelease(commit, f.path);
  const { createStore: previousStore } = await releaseModule(commit, 'store.mjs');
  assert.throws(() => previousStore(f.path, {}, {}, undefined, { rolling: true }), incompatible, 'refus propre en mode roulant');
  f.store = previousStore(f.path, {}, {}, undefined, visitors);
  assert.ok((await login()).status >= 400, 'le compte suspendu n’entre pas');
  assert.throws(() => f.link(board, member), /monapp_visitor_ceiling/u, 'le plafond tient');
  assert.equal((await f.call(member, '/api/boards')).status, 200);
  assert.equal((await f.call(admin, '/api/application/settings')).status, 404);
  await f.app.close();
  f.app = await startServer(f.path);
  assert.equal((await f.ok(admin, '/api/application/settings')).installation.settings.visitorMode, 'closed');
  assert.equal((await login()).status, 401);
});

test('an account suspended across a restart comes back able to edit, from the page and from the command', async t => {
  const f = await installation(t);
  f.designate();
  const { admin, owner } = f.people;
  const { board } = await f.ok(owner, '/api/boards', 'POST', { name: 'Tableau' });
  const suspension = suspended => f.ok(admin, `/api/application/accounts/${owner.id}/suspension`, 'PUT', { suspended });
  const scopes = () => f.db.prepare('SELECT draft_scope AS scope FROM board_draft_scopes WHERE board_id = ? AND user_id = ?').all(board.id, owner.id).map(({ scope }) => scope);
  const [first] = scopes();
  const draftKey = () => f.db.prepare('SELECT * FROM user_draft_keys WHERE user_id = ?').get(owner.id);
  await f.ok(owner, '/api/auth/draft-key', 'POST');
  assert.ok(draftKey());
  await suspension(true);
  assert.deepEqual(scopes(), []);
  assert.equal(draftKey(), undefined, 'la saisie gardée sur l’appareil devient illisible');
  await f.app.close();
  f.app = await startServer(f.path);
  await suspension(false);
  const [second, ...others] = scopes();
  assert.ok(second && second !== first && !others.length);
  await suspension(true);
  manageAdministrators(f.path, { email: f.email(owner), reactivate: true });
  assert.equal(scopes().length, 1);
});

test('a start installs nothing, and refuses a partial contract', async t => {
  const f = await installation(t);
  assert.equal(inspectApplicationAdministrationObjects(f.db), applicationAdministrationContract);
  createStore(f.path, {}, {}, undefined, { rolling: true }).close();
  assert.deepEqual(await migrateWorkspaceAdministration(f.path, `${f.path}.encore`, consent), { migrated: false });
  f.db.exec('DROP TRIGGER application_suspended_account_session');
  for (const options of [undefined, { rolling: true }]) assert.throws(() => createStore(f.path, {}, {}, undefined, options), { ...incompatible, message: /manage-accounts\.mjs administrator --repair/u });
  manageAdministrators(f.path, { repair: true });
  createStore(f.path).close();
  // Suspendu pendant que le déclencheur manquait : la réparation ferme son tableau intégré et le journal la note, une seule fois.
  f.db.exec('DROP TRIGGER application_suspended_account_grants');
  const { board } = await f.ok(f.people.owner, '/api/boards', 'POST', { name: 'Intégré' });
  const now = Date.now(), day = 86_400_000;
  f.db.prepare("INSERT INTO board_live_embeds (id, board_id, owner_id, parent_origin, days, created_at, expires_at, digest) VALUES (?, ?, ?, 'https://site.test', 1, ?, ?, ?)")
    .run(randomUUID(), board.id, f.people.owner.id, now, now + day, 'a'.repeat(64));
  f.db.prepare('INSERT INTO application_account_suspensions (user_id, suspended_at) VALUES (?, ?)').run(f.people.owner.id, now);
  const embed = () => f.db.prepare('SELECT digest, reason FROM board_live_embeds WHERE board_id = ?').get(board.id);
  const repairs = () => f.db.prepare("SELECT count(*) AS total FROM application_audit WHERE type = 'application.contract.repaired'").get().total;
  assert.equal(embed().reason, null);
  const before = repairs();
  for (let turn = 0; turn < 2; turn++) manageAdministrators(f.path, { repair: true });
  assert.deepEqual({ ...embed() }, { digest: null, reason: 'owner_suspended' });
  assert.equal(repairs(), before + 1);
  f.db.exec('PRAGMA foreign_keys = OFF; DROP TABLE application_audit');
  assert.throws(() => manageAdministrators(f.path, { repair: true }), /sauvegarde saine/u);
});

test('the command installs it only when asked, and a backup restores roles, settings and suspensions', async t => {
  const database = await temporaryDatabase();
  t.after(() => database.close());
  createStore(database.path).close();
  const { application: _application, ...usual } = consent;
  assert.deepEqual(await migrateWorkspaceAdministration(database.path, `${database.path}.un`, usual), { migrated: true });
  const contract = path => { const db = new DatabaseSync(path); try { return inspectApplicationAdministrationObjects(db); } finally { db.close(); } };
  assert.equal(contract(database.path), 'absent');
  assert.deepEqual(await migrateWorkspaceAdministration(database.path, `${database.path}.deux`, consent), { migrated: true });
  assert.equal(contract(database.path), applicationAdministrationContract);

  const f = await installation(t);
  f.designate();
  await f.settings({ visitorMode: 'read' });
  await f.ok(f.people.admin, `/api/application/accounts/${f.people.owner.id}/suspension`, 'PUT', { suspended: true });
  await backupMonApp(f.path, `${f.path}.copie`);
  const restored = await startServer(`${f.path}.copie`);
  t.after(() => restored.close());
  const get = path => request(restored.url, path, { cookie: f.people.admin.cookie, headers: { 'X-MonApp-Account': f.people.admin.id } });
  assert.equal((await get('/api/application/settings')).data.installation.settings.visitorMode, 'read');
  assert.equal((await get(`/api/application/accounts/${f.people.owner.id}`)).data.account.suspended, true);
  manageAdministrators(f.path, { email: f.email(f.people.owner), reactivate: true });
  assert.equal((await f.ok(f.people.admin, `/api/application/accounts/${f.people.owner.id}`)).account.suspended, false);
});
