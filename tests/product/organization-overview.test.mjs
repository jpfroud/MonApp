import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { archiveRecoveryWindow } from '../../server/board-archive.mjs';
import { createStore } from '../../server/store.mjs';
import { account, request, startServer, temporaryDatabase, outsideRoom } from './support.mjs';

const day = 24 * 60 * 60 * 1000;

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, member, reader, outsider] = await Promise.all(['Camille', 'Nour', 'Zoé', 'Robin'].map(name => account(app.url, name)));
  const call = (user, path, { method = 'GET', body, headers = user && { 'X-Canevif-Account': user.id } } = {}) =>
    request(app.url, path, { cookie: user?.cookie, method, body, headers });
  const post = async (user, path, body) => (await call(user, path, { method: 'POST', body })).data;
  const { organization } = await post(owner, '/api/organizations', { name: 'Studio Horizon' });
  const path = `/api/organizations/${organization.id}`;
  for (const user of [member, reader]) await post(user, '/api/organization-invites/redeem', { token: (await post(owner, `${path}/invites`)).token });
  const room = async name => outsideRoom(database.path)((await post(owner, `${path}/spaces`, { name })).space);
  const read = async user => (await call(user, `${path}/overview`)).data.overview;
  const people = async () => (await call(owner, `${path}/members?details=1`)).data.members;
  return { database, owner, member, reader, outsider, organization, path, call, post, room, read, people };
}

test('the overview counts what the owner manages and never names a board', { timeout: 15_000 }, async t => {
  const { database, owner, member, organization, path, call, post, room, read } = await fixture(t);
  const empty = await read(owner);
  assert.deepEqual(empty, {
    members: { total: 3, limit: 200, suspended: 0 }, rooms: { total: 0, limit: 20 }, boards: { active: 0, archived: 0, limit: 200 },
    invites: { pending: 0, limit: 50, nextExpiry: null }, checks: [{ code: 'classification_missing' }],
  });

  const space = await room('Recherche');
  await room('Salon vide');
  await call(owner, `/api/spaces/${space.id}/members/${member.id}`, { method: 'PUT', body: { role: 'editor' } });
  const { board } = await post(member, '/api/boards', { name: 'Titre confidentiel', spaceId: space.id });
  const old = await post(member, '/api/boards', { name: 'Archive confidentielle', spaceId: space.id });
  await post(member, '/api/boards', { name: 'Tableau personnel' });
  assert.equal((await call(member, `/api/boards/${old.board.id}`, { method: 'DELETE' })).status, 200);
  await post(owner, `${path}/invites`);
  for (const suffix of ['', '/preview']) {
    assert.equal((await call(owner, `/api/boards/${board.id}${suffix}`)).status, 404, 'compter un tableau n’ouvre pas son accès');
  }

  const db = new DatabaseSync(database.path);
  t.after(() => db.close());
  const level = JSON.stringify({ labels: [{ id: 'interne', name: 'Interne' }], defaultId: null });
  db.prepare('INSERT INTO organization_classifications VALUES (?, 2, 1, ?, ?)').run(organization.id, level, level);
  db.prepare('INSERT INTO organization_discovery VALUES (?, 1, ?)').run(organization.id, JSON.stringify([{}]));
  db.prepare('INSERT INTO organization_classification_automation VALUES (?, 1, 0, 0, 1)').run(organization.id);
  db.prepare('INSERT INTO organization_visitor_link_policies VALUES (?, ?, 1, ?)').run(organization.id, 'read', '["interne"]');
  db.prepare('UPDATE board_archive_dates SET archived_at = ? WHERE board_id = ?').run(Date.now() - archiveRecoveryWindow + 3 * day, old.board.id);
  // Un tableau sans niveau ne se compte que pour qui l’ouvre : une analyse de son contenu suffirait à changer le nombre.
  db.prepare("INSERT INTO board_members VALUES (?, ?, 'viewer')").run(board.id, owner.id);
  assert.deepEqual((await read(owner)).checks.filter(({ code }) => code === 'boards_unclassified'), [{ code: 'boards_unclassified', count: 1 }]);
  db.prepare('DELETE FROM board_members WHERE board_id = ? AND user_id = ?').run(board.id, owner.id);
  const { invites, ...state } = await read(owner);
  assert.equal(invites.pending, 1);
  assert.ok(Date.parse(invites.nextExpiry) > Date.now());
  assert.deepEqual(state, {
    members: { total: 3, limit: 200, suspended: 0 }, rooms: { total: 2, limit: 20 }, boards: { active: 1, archived: 1, limit: 200 },
    checks: [{ code: 'classification_draft' }, { code: 'discovery_unscheduled' },
      { code: 'automation_draft' }, { code: 'archives_expiring', count: 1 }, { code: 'rooms_empty', count: 1 }],
  }, 'les liens visiteurs, éteints sur ce serveur, ne se signalent pas');
  assert.equal(db.prepare('UPDATE board_retention_holds SET held_at = ? WHERE board_id = ?').run(Date.now(), old.board.id).changes, 1);
  assert.ok((await read(owner)).checks.some(({ code }) => code === 'archives_expiring'), 'un gel ne prolonge pas le délai de restauration');
  assert.doesNotMatch(JSON.stringify([await read(owner), (await call(owner, `${path}/members?details=1`)).data]), /confidentiel|personnel/iu);
});

test('visitor links are reported only where the server allows them', async t => {
  const database = await temporaryDatabase();
  t.after(database.close);
  for (const visitorLinksEnabled of [false, true]) {
    const store = createStore(database.path, {}, {}, undefined, { visitorLinksEnabled });
    try {
      const owner = store.createUser('Camille', `${randomUUID()}@example.test`, 'inutilisé');
      const { id } = store.organizations.create(owner.id, 'Studio Horizon');
      const sessionHash = randomUUID();
      store.replaceSession(null, sessionHash, owner.id, Date.now(), Date.now() + day);
      const db = new DatabaseSync(database.path);
      db.prepare('INSERT INTO organization_visitor_link_policies VALUES (?, ?, 1, ?)').run(id, 'read', '["interne"]');
      db.close();
      const { checks } = store.organizationOverview.read(id, { accountId: owner.id, sessionHash, accountPins: [owner.id] });
      assert.deepEqual(checks.filter(({ code }) => code === 'visitor_links_open'), visitorLinksEnabled ? [{ code: 'visitor_links_open', mode: 'read' }] : []);
    } finally { store.close(); }
  }
});

test('members carry their rooms, board counts and the suspension decided by their own directory', { timeout: 15_000 }, async t => {
  const { database, owner, member, reader, organization, path, call, post, room, read, people } = await fixture(t);
  const [design, research] = [await room('Design'), await room('Recherche')];
  await call(owner, `/api/spaces/${design.id}/members/${member.id}`, { method: 'PUT', body: { role: 'editor' } });
  await call(owner, `/api/spaces/${research.id}/members/${member.id}`, { method: 'PUT', body: { role: 'viewer' } });
  const { board } = await post(member, '/api/boards', { name: 'Parcours', spaceId: design.id });
  const [first, ...others] = await people();
  assert.deepEqual([first.userId, first.role, first.rooms], [owner.id, 'owner', []]);
  assert.deepEqual(others.find(person => person.userId === member.id), {
    userId: member.id, name: 'Nour', email: member.email, role: 'member', directory: false, suspended: false,
    boards: { active: 1, archived: 0 },
    rooms: [{ id: design.id, role: 'editor', direct: 'editor' }, { id: research.id, role: 'viewer', direct: 'viewer' }],
  });

  const db = new DatabaseSync(database.path);
  t.after(() => db.close());
  const directory = (organizationId, userId, active) => {
    const id = randomUUID();
    db.prepare('INSERT INTO scim_directories VALUES (?, ?, NULL)').run(id, organizationId);
    db.prepare('INSERT INTO scim_directory_users VALUES (?, ?, NULL, ?, ?, ?)').run(userId, id, active, '2026-01-01', '2026-01-01');
    return id;
  };
  const scope = directory(organization.id, member.id, 0);
  const group = randomUUID();
  const columns = db.prepare('PRAGMA table_info(scim_groups)').all().map(({ name }) => name);
  const values = { directory_id: scope, id: group, display_name: 'Designers', name_key: 'designers' };
  db.prepare(`INSERT INTO scim_groups (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
    .run(...columns.map(name => values[name] ?? '2026-01-01'));
  db.prepare('INSERT INTO scim_group_members (directory_id, group_id, user_id) VALUES (?, ?, ?)').run(scope, group, member.id);
  db.prepare('INSERT INTO space_group_grants VALUES (?, ?, ?, ?, ?)').run(organization.id, research.id, scope, group, 'editor');
  const { organization: elsewhere } = await post(reader, '/api/organizations', { name: 'Autre organisation' });
  directory(elsewhere.id, reader.id, 0);

  const state = await people();
  const managed = state.find(person => person.userId === member.id);
  assert.deepEqual([managed.directory, managed.suspended], [true, true]);
  assert.deepEqual(managed.rooms.at(-1), { id: research.id, role: 'editor', direct: 'viewer' }, 'un groupe donne plus que l’accès direct');
  const foreign = state.find(person => person.userId === reader.id);
  assert.deepEqual([foreign.directory, foreign.suspended], [false, false], 'l’annuaire d’une autre organisation reste discret');
  const { members, checks } = await read(owner);
  assert.equal(members.suspended, 1);
  assert.deepEqual(checks.find(({ code }) => code === 'suspended_owners'), { code: 'suspended_owners', count: 1 });

  db.prepare('UPDATE boards SET archived = 1 WHERE id = ?').run(board.id);
  assert.equal((await read(owner)).checks.some(({ code }) => code === 'suspended_owners'), false);

  // Un compte suspendu ne lit plus rien, même avec une session encore présente : ni l’espace qu’il possède, ni une miniature.
  const { board: own } = await post(owner, '/api/boards', { name: 'Tableau à soi' });
  const paths = [`${path}/overview`, `${path}/members?details=1`, `/api/boards/${own.id}/preview`];
  for (const target of paths) assert.equal((await call(owner, target)).status, 200, target);
  db.prepare('INSERT INTO scim_directory_users VALUES (?, ?, NULL, 0, ?, ?)').run(owner.id, scope, '2026-01-01', '2026-01-01');
  for (const target of paths) {
    const { status, data } = await call(owner, target);
    assert.deepEqual([status, data.code], [401, 'unauthorized'], target);
  }
});

test('ordinary members, outsiders and visitors reach none of the administration reads', { timeout: 15_000 }, async t => {
  const { owner, member, outsider, path, call } = await fixture(t);
  for (const target of [`${path}/overview`, `${path}/members?details=1`]) {
    const outcome = async (user, options) => { const { status, data } = await call(user, target, options); return [status, data.code]; };
    assert.deepEqual(await outcome(undefined), [401, 'unauthorized']);
    assert.deepEqual(await outcome(member), [403, 'forbidden']);
    assert.deepEqual(await outcome(outsider), [404, 'organization_not_found']);
    for (const headers of [{}, { 'X-Canevif-Account': member.id }]) {
      assert.deepEqual(await outcome(owner, { headers }), [403, 'administration_account_changed']);
    }
    assert.equal((await call(owner, target)).status, 200);
  }
  for (const [target, method] of [[`${path}/overview`, 'POST'], [`${path}/overview`, 'DELETE'], [`${path}/overview?all=1`, 'GET'], [`${path}/overview/tout`, 'GET'],
    ['/api/organizations/inconnue/overview', 'GET']]) {
    assert.equal((await call(owner, target, { method })).status, 404, `${method} ${target}`);
  }
  const { data } = await call(owner, `${path}/members`);
  assert.deepEqual(Object.keys(data.members[0]).sort(), ['email', 'name', 'role', 'userId'], 'la lecture d’origine reste inchangée');
  assert.equal((await call(owner, `${path}/members/${member.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(member, `${path}/overview`)).status, 404, 'une personne retirée ne voit plus l’espace');
});

test('an administration change comes from the account that prepared it', { timeout: 15_000 }, async t => {
  const { owner, member, reader, path, call, room, people } = await fixture(t);
  const space = await room('Recherche');
  const access = `/api/spaces/${space.id}/members/${member.id}`;
  const before = await people();
  const writes = [[`${path}/spaces`, 'POST', { name: 'Atelier' }], [`${path}/invites`, 'POST', {}], [access, 'PUT', { role: 'editor' }],
    [access, 'DELETE'], [`${path}/members/${reader.id}`, 'DELETE']];
  for (const [target, method, body] of writes) {
    const { status, data } = await call(owner, target, { method, body, headers: { 'X-Canevif-Account': member.id } });
    assert.deepEqual([status, data.code], [403, 'administration_account_changed'], `${method} ${target}`);
  }
  assert.deepEqual(await people(), before);
  const { rooms, invites } = (await call(owner, `${path}/overview`)).data.overview;
  assert.deepEqual([rooms.total, invites.pending], [1, 0]);
  for (const [target, method, body] of writes.filter(([target]) => target !== access)) {
    assert.ok((await call(owner, target, { method, body })).status < 300, `${method} ${target}`);
  }
});
