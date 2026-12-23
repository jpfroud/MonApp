import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const code = ({ status, data }) => `${status} ${data?.code ?? ''}`.trim();

/** Un espace, un salon, un tableau du propriétaire et un de Léa ; `installed` active le contrat, serveur arrêté. */
async function workspace(t, { installed = true } = {}) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  createStore(database.path).close();
  if (installed) await migrateWorkspaceAdministration(database.path, database.path + '.avant', { legacyDrained: true, rollbackReady: true });
  app = await startServer(database.path);
  const people = {};
  for (const name of ['owner', 'admin', 'lea', 'member', 'outsider']) people[name] = await account(app.url, name);
  const call = (person, path, method = 'GET', body, headers) => request(app.url, path, {
    cookie: person?.cookie, method, body, headers: headers ?? (person && { 'X-MonApp-Account': person.id }) });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${status} ${data?.code}`); return data; };
  const { organization } = await ok(people.owner, '/api/organizations', 'POST', { name: 'Atelier' });
  const path = `/api/organizations/${organization.id}`;
  const invite = async () => (await ok(people.owner, `${path}/invites`, 'POST', {})).token;
  const redeem = (person, token) => call(person, '/api/organization-invites/redeem', 'POST', { token });
  for (const name of ['admin', 'lea', 'member']) assert.equal((await redeem(people[name], await invite())).status, 200);
  if (installed) await ok(people.owner, `${path}/administrators/${people.admin.id}`, 'PUT', { role: 'administrator', expectedRole: 'member' });
  const room = async name => (await ok(people.owner, `${path}/spaces`, 'POST', { name })).space;
  const grant = (space, person, role) => ok(people.owner, `/api/spaces/${space.id}/members/${person.id}`, 'PUT', { role, expectedRole: null });
  const space = await room('Recherche');
  for (const name of ['lea', 'member']) await grant(space, people[name], 'editor');
  const board = async (person, name, spaceId) => (await ok(person, '/api/boards', 'POST', { name, ...(spaceId && { spaceId }) })).board;
  const shared = await board(people.owner, 'Partagé', space.id), own = await board(people.lea, 'À Léa', space.id), personal = await board(people.lea, 'Personnel');
  const suspend = (actor, ...targets) => call(actor, `${path}/suspensions`, 'POST', { userIds: targets.map(({ id }) => id) });
  const reactivate = async (actor, person) => {
    const { reactivation } = await ok(actor, `${path}/suspensions/${person.id}`);
    return { reactivation, answer: await call(actor, `${path}/suspensions/${person.id}`, 'DELETE', { token: reactivation.token }) };
  };
  return { ...people, database, call, ok, path, organization, space, shared, own, personal, invite, redeem, room, grant, board, suspend, reactivate, get url() { return app.url; } };
}

test('without the optional contract, nobody can be deactivated and nothing is announced', async t => {
  const f = await workspace(t, { installed: false });
  assert.equal(code(await f.suspend(f.owner, f.lea)), '404 not_found');
  assert.equal(code(await f.call(f.owner, `${f.path}/suspensions`)), '404 not_found');
  assert.equal(code(await f.call(f.lea, `${f.path}/reactivation`, 'POST', {})), '404 not_found');
  assert.equal('suspended' in await f.ok(f.lea, '/api/organizations'), false);
});

test('each role gets the answer of the rights matrix, and a refused batch changes nobody', async t => {
  const f = await workspace(t);
  const suspensions = `${f.path}/suspensions`;
  for (const [actor, expected] of [[f.member, '403 forbidden'], [f.outsider, '404 organization_not_found'], [null, '401 unauthorized']]) {
    assert.equal(code(await f.suspend(actor, f.lea)), expected);
    assert.equal(code(await f.call(actor, suspensions)), expected);
    assert.equal(code(await f.call(actor, `${suspensions}/${f.lea.id}`)), expected);
    assert.equal(code(await f.call(actor, `${f.path}/reactivation/${f.lea.id}`, 'DELETE', {})), expected);
  }
  assert.equal(code(await f.suspend(f.owner, f.owner)), '403 forbidden');
  assert.equal(code(await f.suspend(f.admin, f.admin)), '403 forbidden');
  assert.equal(code(await f.suspend(f.admin, f.lea, f.owner)), '403 forbidden');
  assert.equal(code(await f.suspend(f.admin, f.lea, f.outsider)), '404 organization_member_not_found');
  assert.equal((await f.call(f.lea, `/api/boards/${f.shared.id}`)).status, 200, 'Léa n’a pas été touchée par le lot refusé');
  assert.equal(code(await f.call(f.admin, suspensions, 'POST', { userIds: [f.lea.id] }, { 'X-MonApp-Account': f.owner.id })), '403 membership_account_changed');
  assert.equal(code(await f.call(f.admin, suspensions, 'POST', { userIds: [f.lea.id] }, {})), '403 membership_account_changed');
  for (const userIds of [[], [f.lea.id, f.lea.id], Array.from({ length: 51 }, (_, index) => `personne-${index}`), 'lea']) {
    assert.equal((await f.call(f.admin, suspensions, 'POST', { userIds })).status, 400);
  }

  const db = new DatabaseSync(f.database.path);
  t.after(() => db.close());
  const time = new Date().toISOString();
  db.prepare('INSERT INTO scim_directories (id, organization_id, oidc_issuer) VALUES (?, ?, NULL)').run('annuaire', f.organization.id);
  db.prepare('INSERT INTO scim_directory_users (user_id, directory_id, active, created_at, last_modified) VALUES (?, ?, 1, ?, ?)').run(f.lea.id, 'annuaire', time, time);
  assert.equal(code(await f.suspend(f.owner, f.lea)), '409 organization_member_managed');
  assert.equal((await f.suspend(f.owner, f.admin, f.member)).status, 200, 'un administrateur se désactive aussi');
  assert.equal(code(await f.call(f.admin, `${f.path}/members`)), '404 organization_not_found');
});

test('a deactivated person loses every way into the space, keeps the rest, and gets it back as it was', async t => {
  const f = await workspace(t);
  const other = await f.room('Achats');
  await f.grant(other, f.lea, 'viewer');
  const pending = await f.invite();
  const live = connectBoard(f.url, f.own.id, f.lea.cookie);
  const cut = once(live.socket, 'close');
  await live.open;
  assert.equal((await f.suspend(f.admin, f.lea)).status, 200);
  await cut;

  for (const { id } of [f.shared, f.own]) {
    for (const [method, path, body] of [['GET', ''], ['GET', '/members'], ['GET', '/versions'], ['GET', '/comments'], ['PATCH', '', { name: 'Repris' }],
      ['POST', '/comments', { text: 'Encore là' }], ['POST', '/invite', { role: 'viewer' }], ['POST', '/general-access', {}]]) {
      assert.equal((await f.call(f.lea, `/api/boards/${id}${path}`, method, body)).status, 404, `${method} ${path}`);
    }
    const again = connectBoard(f.url, id, f.lea.cookie);
    await assert.rejects(again.open);
  }
  assert.equal((await f.call(f.lea, `/api/boards/${f.personal.id}`)).status, 200);
  assert.deepEqual((await f.ok(f.lea, '/api/boards')).boards.map(({ id }) => id), [f.personal.id]);
  assert.deepEqual((await f.ok(f.lea, '/api/search', 'POST', { query: 'Partagé' })).results, []);
  const mine = await f.ok(f.lea, '/api/organizations');
  assert.deepEqual(mine, { boardsInSpace: true, organizations: [], suspended: [{ id: f.organization.id, name: 'Atelier', request: 'none' }] });
  for (const path of ['/overview', '/members', '/spaces', '/membership', '/suspensions']) assert.equal((await f.call(f.lea, f.path + path)).status, 404, path);
  assert.equal(code(await f.redeem(f.lea, pending)), '403 organization_access_suspended');
  assert.equal((await f.redeem(f.outsider, pending)).status, 200, 'le lien n’a pas été consommé');

  // Les autres gardent les tableaux de la personne ; ils restent à elle.
  assert.equal((await f.call(f.member, `/api/boards/${f.own.id}`)).status, 200);
  const { suspensions: [listed] } = await f.ok(f.owner, `${f.path}/suspensions`);
  assert.deepEqual([listed.userId, listed.suspendedBy, listed.boards, listed.requestedAt], [f.lea.id, 'admin', 1, null]);
  assert.equal(code(await f.suspend(f.owner, f.lea)), '409 organization_suspension_changed');

  const { reactivation } = await f.ok(f.owner, `${f.path}/suspensions/${f.lea.id}`);
  assert.deepEqual([reactivation.rooms.map(({ name, role }) => [name, role]).sort(), reactivation.owned, reactivation.missing],
    [[['Achats', 'viewer'], ['Recherche', 'editor']], 1, 0]);
  const removal = await f.ok(f.owner, `/api/spaces/${other.id}/removal`);
  await f.ok(f.owner, `/api/spaces/${other.id}`, 'DELETE', { destinationSpaceId: null, token: removal.token });
  assert.equal(code(await f.call(f.owner, `${f.path}/suspensions/${f.lea.id}`, 'DELETE', { token: reactivation.token })), '409 organization_suspension_changed');
  const next = await f.reactivate(f.owner, f.lea);
  assert.deepEqual([next.reactivation.rooms, next.reactivation.missing, next.answer.status], [[{ name: 'Recherche', role: 'editor' }], 1, 200]);
  assert.equal((await f.ok(f.lea, `/api/boards/${f.own.id}`)).board.role, 'owner');
  assert.equal((await f.ok(f.lea, `/api/boards/${f.shared.id}`)).board.role, 'editor');
  assert.equal((await f.ok(f.lea, '/api/organizations')).organizations[0].role, 'member');
  assert.equal(code(await f.call(f.owner, `${f.path}/suspensions/${f.lea.id}`)), '404 organization_suspension_not_found');
  const { events } = await f.ok(f.owner, `${f.path}/audit`);
  assert.deepEqual(events.filter(({ type }) => /^organization\.member\./u.test(type)).map(({ type }) => type), ['organization.member.reactivated', 'organization.member.suspended']);
});

test('reactivation never gives administration back, nor what the person had opened to the outside', async t => {
  const f = await workspace(t);
  const mine = await f.board(f.admin, 'De l’administrateur');
  assert.ok(mine);
  const { token } = await f.ok(f.lea, `/api/boards/${f.own.id}/invite`, 'POST', { role: 'viewer' });
  assert.equal((await f.suspend(f.owner, f.lea, f.admin)).status, 200);
  assert.equal((await f.reactivate(f.owner, f.lea)).answer.status, 200);
  assert.equal((await f.reactivate(f.owner, f.admin)).answer.status, 200);
  assert.equal(code(await f.call(f.admin, `${f.path}/members`)), '403 forbidden');
  assert.equal((await f.call(f.member, '/api/invites/redeem', 'POST', { token })).status, 404);
});

test('a request waits once, a refusal holds, and only the deactivated person can make it', async t => {
  const f = await workspace(t);
  const ask = person => f.call(person, `${f.path}/reactivation`, 'POST', {});
  assert.equal(code(await ask(f.lea)), '409 organization_member_active');
  assert.equal(code(await ask(f.outsider)), '404 organization_not_found');
  await f.suspend(f.owner, f.lea);
  for (let attempt = 0; attempt < 2; attempt++) assert.deepEqual((await ask(f.lea)).data, { request: 'pending' });
  const requested = (await f.ok(f.admin, `${f.path}/suspensions`)).suspensions[0].requestedAt;
  assert.ok(requested);
  assert.equal((await f.call(f.admin, `${f.path}/reactivation/${f.lea.id}`, 'DELETE', {})).status, 200);
  assert.equal(code(await f.call(f.admin, `${f.path}/reactivation/${f.lea.id}`, 'DELETE', {})), '409 organization_suspension_changed');
  assert.equal((await f.ok(f.lea, '/api/organizations')).suspended[0].request, 'declined');
  assert.equal(code(await ask(f.lea)), '409 organization_reactivation_declined');
  assert.equal((await f.ok(f.admin, `${f.path}/suspensions`)).suspensions[0].requestedAt, null);
});

test('a loop of appointments is stopped long before it could empty its own reserve', async t => {
  const f = await workspace(t);
  const db = new DatabaseSync(f.database.path);
  t.after(() => db.close());
  db.prepare(`WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM rows WHERE n < 499)
    INSERT INTO organization_audit (id, organization_id, type, actor_id, created_at)
    SELECT printf('10000000-0000-4000-8000-%012d', n), ?, 'organization.administrator.added', ?, ? FROM rows`).run(f.organization.id, f.admin.id, new Date().toISOString());
  assert.equal(code(await f.suspend(f.admin, f.lea, f.member)), '429 administration_rate_limited');
  assert.equal((await f.suspend(f.admin, f.lea)).status, 200);
  assert.equal(code(await f.call(f.admin, `${f.path}/administrators/${f.member.id}`, 'PUT', { role: 'administrator', expectedRole: 'member' })), '429 administration_rate_limited');
  assert.equal(code(await f.call(f.admin, `${f.path}/members/${f.member.id}`, 'DELETE')), '429 administration_rate_limited', 'un retrait compte aussi');
  assert.equal(db.prepare('SELECT count(*) AS count FROM organization_members WHERE user_id = ?').get(f.member.id).count, 1);
  db.prepare('UPDATE organization_audit SET created_at = ? WHERE actor_id = ?').run('2020-01-01T00:00:00.000Z', f.admin.id);
  db.prepare(`WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM rows WHERE n < 2000)
    INSERT INTO organization_audit (id, organization_id, type, actor_id, created_at)
    SELECT printf('20000000-0000-4000-8000-%012d', n), ?, 'organization.member.removed', ?, ? FROM rows`).run(f.organization.id, f.outsider.id, new Date().toISOString());
  // La relecture a montré qu’un compte malveillant pouvait remplir seul ce plafond et empêcher qu’on l’écarte.
  assert.equal((await f.call(f.admin, `${f.path}/administrators/${f.member.id}`, 'PUT', { role: 'administrator', expectedRole: 'member' })).status, 200,
    'le plafond commun laisse à chacun de quoi agir');
  db.prepare(`WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM rows WHERE n < 50)
    INSERT INTO organization_audit (id, organization_id, type, actor_id, created_at)
    SELECT printf('30000000-0000-4000-8000-%012d', n), ?, 'organization.member.removed', ?, ? FROM rows`).run(f.organization.id, f.admin.id, new Date().toISOString());
  assert.equal(code(await f.suspend(f.admin, f.member)), '429 administration_rate_limited', 'plusieurs comptes partagent un plafond');
  const { token } = await f.ok(f.member, `${f.path}/membership`);
  assert.equal((await f.call(f.member, `${f.path}/membership`, 'DELETE', { token })).status, 200, 'partir ne se refuse jamais');
  db.prepare(`WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM rows WHERE n < 4)
    INSERT INTO organization_audit (id, organization_id, type, actor_id, subject_id, created_at)
    SELECT printf('40000000-0000-4000-8000-%012d', n), ?, 'organization.member.removed', ?, ?, ? FROM rows`).run(f.organization.id, f.member.id, f.member.id, new Date().toISOString());
  const back = await f.invite();
  assert.equal(code(await f.redeem(f.member, back)), '429 organization_return_limited', 'entrer et repartir en boucle s’arrête à l’entrée');
  db.prepare("UPDATE organization_audit SET created_at = '2020-01-01T00:00:00.000Z' WHERE id LIKE '40000000-%'").run();
  assert.equal((await f.redeem(f.member, back)).status, 200, 'le lien est resté valable');
  assert.equal((await f.suspend(f.owner, f.member)).status, 200, 'le propriétaire n’est arrêté par personne');
});

test('a full space takes nobody back, and the person stays deactivated with everything kept', async t => {
  const f = await workspace(t);
  await f.suspend(f.owner, f.lea);
  const db = new DatabaseSync(f.database.path);
  t.after(() => db.close());
  const free = 200 - db.prepare('SELECT count(*) AS count FROM organization_members WHERE organization_id = ?').get(f.organization.id).count;
  const columns = db.prepare('PRAGMA table_info(users)').all().map(({ name }) => name);
  for (let index = 0; index < free; index++) {
    const source = db.prepare('SELECT * FROM users WHERE id = ?').get(f.outsider.id);
    const person = { ...source, id: `place-${index}`, email: `place-${index}@example.test` };
    db.prepare(`INSERT INTO users (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...columns.map(name => person[name]));
    db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')").run(f.organization.id, person.id);
  }
  const { answer } = await f.reactivate(f.owner, f.lea);
  assert.equal(answer.status, 409, code(answer));
  assert.equal((await f.ok(f.owner, `${f.path}/suspensions`)).suspensions.length, 1);
  db.prepare("DELETE FROM organization_members WHERE organization_id = ? AND user_id = 'place-0'").run(f.organization.id);
  assert.equal((await f.reactivate(f.owner, f.lea)).answer.status, 200);
  assert.equal((await f.ok(f.lea, `/api/boards/${f.own.id}`)).board.role, 'owner');
});

test('a direct access that a restored board has cleared does not come back with the person', async t => {
  const f = await workspace(t);
  const [before, during] = [await f.board(f.owner, 'Archivé avant', f.space.id), await f.board(f.owner, 'Archivé pendant', f.space.id)];
  const db = new DatabaseSync(f.database.path);
  t.after(() => db.close());
  const grants = () => db.prepare('SELECT count(*) AS count FROM organization_board_grants WHERE user_id = ?').get(f.lea.id).count;
  for (const { id } of [before, during]) {
    db.prepare("INSERT INTO organization_board_grants (organization_id, board_id, user_id, role) VALUES (?, ?, ?, 'editor')").run(f.organization.id, id, f.lea.id);
  }
  const archive = ({ id }) => f.ok(f.owner, `/api/boards/${id}/archive`, 'POST', {});
  const restore = ({ id }) => f.ok(f.owner, `/api/boards/${id}/restore`, 'POST', {});
  await archive(before);
  await f.suspend(f.owner, f.lea);
  await archive(during);
  for (const board of [before, during]) await restore(board);
  const { answer } = await f.reactivate(f.owner, f.lea);
  assert.equal(answer.status, 200);
  assert.equal(grants(), 0);
  for (const { id } of [before, during]) assert.equal((await f.call(f.lea, `/api/boards/${id}`)).status, 404);
});

test('removing a deactivated person is refused with the way to do it, never silently accepted', async t => {
  const f = await workspace(t);
  await f.suspend(f.owner, f.lea);
  assert.equal(code(await f.call(f.owner, `${f.path}/members/${f.lea.id}`, 'DELETE')), '409 organization_member_suspended');
  assert.equal((await f.ok(f.owner, `${f.path}/suspensions`)).suspensions.length, 1);
});

test('a deactivation closes the invitations the person had prepared, and only those', async t => {
  const f = await workspace(t);
  const token = async (person, role) => (await f.ok(person, `${f.path}/invites`, 'POST', role ? { role } : {})).token;
  const [member, guest, kept] = [await token(f.admin), await token(f.admin, 'guest'), await token(f.owner)];
  assert.equal((await f.suspend(f.owner, f.admin)).status, 200);
  assert.equal((await f.redeem(f.outsider, member)).status, 404);
  assert.equal((await f.redeem(f.outsider, guest)).status, 404);
  assert.equal((await f.redeem(f.outsider, kept)).status, 200);
});
