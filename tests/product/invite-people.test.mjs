import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t, secureCookies = true) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies });
  t.after(async () => { await app.close(); await database.close(); });
  const people = await Promise.all(['Nour Haddad', 'Zoé Lambert', 'Luc Petit', 'Robin Zoé'].map(name => account(app.url, name)));
  const [owner, zoe, luc, outsider] = people;
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id, ...headers } });
  const ok = async (...input) => { const { status, data } = await call(...input); assert.ok(status < 300, `${input[1]} ${status} ${JSON.stringify(data)}`); return data; };
  const { organization } = await ok(owner, '/api/organizations', 'POST', { name: 'Studio' });
  const join = async user => { const { token } = await ok(owner, `/api/organizations/${organization.id}/invites`, 'POST');
    await ok(user, '/api/organization-invites/redeem', 'POST', { token }); };
  for (const user of [zoe, luc]) await join(user);
  const { space } = await ok(owner, `/api/organizations/${organization.id}/spaces`, 'POST', { name: 'Projets' });
  const { board } = await ok(owner, '/api/boards', 'POST', { name: 'Plan', spaceId: space.id });
  const { board: personal } = await ok(owner, '/api/boards', 'POST', { name: 'Carnet' });
  const sql = (query, ...values) => { const db = new DatabaseSync(database.path); try { return db.prepare(query).run(...values); } finally { db.close(); } };
  /** Rattache un compte à l’annuaire de l’organisation, actif ou suspendu. */
  const enrol = (user, active) => {
    sql("INSERT INTO scim_directories (id, organization_id) VALUES ('annuaire', ?)", organization.id);
    sql("INSERT INTO scim_directory_users (user_id, directory_id, active, created_at, last_modified) VALUES (?, 'annuaire', ?, 'x', 'x')", user.id, active);
  };
  return { app, enrol, owner, zoe, luc, outsider, organization, space, board, personal, call, ok, sql, join };
}
const at = (board, path) => `/api/boards/${board.id}/${path}`;

for (const secure of [true, false]) test(`the owner adds a workspace member by name and nobody else (${secure ? 'HTTPS' : 'HTTP'})`, { timeout: 20_000 }, async t => {
  const { owner, zoe, luc, outsider, board, personal, call, ok } = await fixture(t, secure);
  const search = (user, query, target = board) => call(user, at(target, 'share/candidates'), 'POST', { query });
  const add = (user, id, role = 'commenter', target = board, headers) => call(user, at(target, 'share/members'), 'POST', { userId: id, role }, headers);

  const masked = `${zoe.email[0]}…@${zoe.email.split('@')[1]}`;
  assert.deepEqual((await search(owner, 'zoe')).data.people, [{ userId: zoe.id, name: zoe.name, email: masked }], 'une personne extérieure ne se propose jamais, une adresse ne se relève pas');
  assert.deepEqual((await search(owner, zoe.email.toUpperCase())).data.people, [{ userId: zoe.id, name: zoe.name, email: zoe.email }]);
  // Une adresse contenue dans celle d’un membre, ou recopiée dans un nom, ne le désigne pas.
  assert.deepEqual((await search(owner, zoe.email.slice(1))).data.people, []);
  await ok(luc, '/api/auth/profile', 'PATCH', { name: 'ana@example.test' });
  assert.deepEqual((await search(owner, 'ana@example.test')).data.people, []);
  await ok(luc, '/api/auth/profile', 'PATCH', { name: luc.name });
  for (const query of ['', 'z', outsider.email, owner.name]) assert.deepEqual((await search(owner, query)).data.people, []);
  assert.deepEqual((await search(owner, 'zoe', personal)).data.people, []);
  assert.equal((await search(outsider, 'zoe')).status, 404);

  // Même réponse pour un compte extérieur et pour un identifiant inventé.
  const [foreign, unknown] = [await add(owner, outsider.id), await add(owner, '6f1d2c3b-0000-4000-8000-000000000000')];
  assert.deepEqual([foreign.status, foreign.data], [404, unknown.data]);
  assert.equal((await add(owner, zoe.id, 'editor', personal)).status, 404);
  assert.equal((await add(owner, owner.id)).status, 404);
  assert.equal((await add(owner, zoe.id, 'owner')).status, 400);
  assert.equal((await add(owner, zoe.id, 'viewer', board, { 'X-Canevif-Account': luc.id })).status, 403);

  const added = await add(owner, zoe.id, 'editor');
  assert.equal(added.data.already, false);
  assert.equal(added.data.members.find(member => member.userId === zoe.id).role, 'editor');
  assert.equal((await ok(zoe, `/api/boards/${board.id}?metadata=1`)).board.role, 'editor');
  assert.deepEqual((await search(owner, 'zoe')).data.people, []);
  assert.equal((await add(owner, zoe.id, 'viewer')).data.already, true);
  assert.equal((await ok(zoe, `/api/boards/${board.id}?metadata=1`)).board.role, 'editor', 'inviter de nouveau ne baisse aucun droit');

  for (const response of [await search(zoe, 'luc'), await add(zoe, luc.id), await call(zoe, at(board, 'invite')), await call(zoe, at(board, 'invite'), 'POST', { role: 'viewer' })]) {
    assert.notEqual(response.status, 403, 'un éditeur invite, depuis le 28 décembre 2026');
  }
  await ok(owner, at(board, 'share'), 'PATCH', { userId: zoe.id, role: 'commenter', expectedRole: 'editor' });
  for (const response of [await search(zoe, 'luc'), await add(zoe, luc.id), await call(zoe, at(board, 'invite')), await call(zoe, at(board, 'invite'), 'POST', { role: 'viewer' })]) {
    assert.equal(response.status, 403, 'un commentateur n’invite pas');
  }
  if (secure) assert.equal((await call(owner, at(board, 'share'), 'POST', { email: luc.email, role: 'viewer' })).data.code, 'invite_required');
});

test('a burst of searches or of new names is slowed down', { timeout: 20_000 }, async t => {
  const { owner, luc, board, call } = await fixture(t);
  const burst = async (count, run) => (await Promise.all(Array.from({ length: count }, (_, index) => run(index)))).filter(({ status }) => status === 429).length;
  assert.equal(await burst(125, () => call(owner, at(board, 'share/candidates'), 'POST', { query: 'zo' })), 5);
  assert.equal(await burst(14, index => call(luc, '/api/auth/profile', 'PATCH', { name: `Luc ${index}` })), 2);
});

test('a list of invitations keeps to fifty links a board and sixty requests a minute, whichever way in', { timeout: 20_000 }, async t => {
  for (const secure of [true, false]) {
    const { owner, luc, board, personal, call } = await fixture(t, secure);
    const answers = [];
    for (let index = 0; index < 51; index += 1) answers.push(await call(owner, at(personal, 'invite'), 'POST', { role: 'viewer', durationHours: 168 }));
    assert.deepEqual([answers[49].status, answers[50].status, answers[50].data.code], [201, 409, 'invite_limit']);
    for (let index = 0; index < 9; index += 1) await call(owner, at(board, 'share/members'), 'POST', { userId: luc.id, role: 'viewer' });
    const late = [await call(owner, at(board, 'invite'), 'POST', { role: 'viewer' }), await call(owner, at(board, 'share/members'), 'POST', { userId: luc.id, role: 'viewer' }),
      ...secure ? [] : [await call(owner, at(board, 'share'), 'POST', { email: luc.email, role: 'viewer' })]];
    for (const { status } of late) assert.equal(status, 429);
    assert.equal((await call(luc, at(board, 'invite'), 'POST', { role: 'viewer' })).status, 403, 'chacun a sa limite');
  }
});

test('a suspended account is neither proposed nor added', { timeout: 20_000 }, async t => {
  const { owner, luc, board, call, ok, enrol } = await fixture(t);
  enrol(luc, 0);
  assert.deepEqual((await ok(owner, at(board, 'share/candidates'), 'POST', { query: 'luc' })).people, []);
  assert.equal((await call(owner, at(board, 'share/members'), 'POST', { userId: luc.id, role: 'viewer' })).status, 404);
});

test('pending invitations are listed without their secret, last one or seven days, and stop working once cancelled', { timeout: 20_000 }, async t => {
  const { owner, zoe, luc, outsider, personal, call, ok } = await fixture(t);
  const invite = body => ok(owner, at(personal, 'invite'), 'POST', body);
  const day = 24 * 3600 * 1000;
  const [short, long] = [await invite({ role: 'viewer' }), await invite({ role: 'editor', durationHours: 168 })];
  assert.equal((await call(owner, at(personal, 'invite'), 'POST', { role: 'viewer', durationHours: 720 })).status, 400);
  await ok(owner, at(personal, 'general-access'));
  const { invitations } = await ok(owner, at(personal, 'invite'));
  assert.deepEqual(invitations.map(({ id, role }) => ({ id, role })), [{ id: short.id, role: 'viewer' }, { id: long.id, role: 'editor' }]);
  const lifetimes = invitations.map(item => Math.round((Date.parse(item.expiresAt) - Date.now()) / day));
  assert.deepEqual(lifetimes, [1, 7]);
  for (const { token } of [short, long]) assert.ok(!JSON.stringify(invitations).includes(token));

  assert.equal((await call(owner, at(personal, 'invite'), 'DELETE', { id: short.id, token: short.token })).status, 400);
  assert.equal((await ok(owner, at(personal, 'invite'), 'DELETE', { id: 'f'.repeat(32) })).cancelled, 0);
  assert.equal((await ok(owner, at(personal, 'invite'), 'DELETE', { id: short.id })).cancelled, 1);
  const redeem = (user, token) => call(user, '/api/invites/redeem', 'POST', { token });
  assert.equal((await redeem(zoe, short.token)).status, 404);
  // Deux personnes sur le même lien : une seule entre.
  assert.deepEqual((await Promise.all([redeem(luc, long.token), redeem(outsider, long.token)])).map(({ status }) => status).sort(), [200, 404]);
  assert.deepEqual((await ok(owner, at(personal, 'invite'))).invitations, []);
});

test('the bell carries access requests to the owner and the accepted answer to the requester', { timeout: 20_000 }, async t => {
  const { owner, zoe, luc, board, personal, call, ok } = await fixture(t);
  const bell = async user => (await ok(user, '/api/notifications')).accessRequests;
  await ok(zoe, at(board, 'access-requests'), 'POST', { role: 'commenter' });
  await ok(luc, at(board, 'access-requests'), 'POST', { role: 'editor' });
  await ok(zoe, at(personal, 'access-requests'), 'POST', { role: 'editor' });
  const { received, accepted } = await bell(owner);
  assert.deepEqual(accepted, []);
  assert.equal(received.length, 3);
  const mine = received.find(item => item.boardId === board.id && item.requester.email === zoe.email);
  assert.deepEqual({ ...mine, id: 0, createdAt: 0 }, { id: 0, boardId: board.id, boardName: 'Plan', requestedRole: 'commenter', requester: { name: zoe.name, email: zoe.email }, createdAt: 0 });
  assert.equal(await bell(zoe), undefined, 'une demande en attente n’annonce rien à son auteur');

  await ok(owner, at(board, `access-requests/${mine.id}`), 'PATCH', { action: 'approve', role: 'commenter' });
  const refused = received.find(item => item.requester.email === luc.email);
  await ok(owner, at(board, `access-requests/${refused.id}`), 'PATCH', { action: 'dismiss' });
  assert.deepEqual((await bell(zoe)).accepted.map(({ boardId, boardName, role }) => ({ boardId, boardName, role })), [{ boardId: board.id, boardName: 'Plan', role: 'commenter' }]);
  assert.equal(await bell(luc), undefined, 'un refus ne se dit pas');
  assert.equal((await bell(owner)).received.length, 1);
  assert.equal((await call(luc, at(board, `access-requests/${mine.id}`), 'PATCH', { action: 'approve', role: 'editor' })).status, 404);
});

test('a person renames their account, and colleagues on an open board see it', { timeout: 20_000 }, async t => {
  const { app, owner, zoe, board, call, ok, enrol } = await fixture(t);
  await ok(owner, at(board, 'share/members'), 'POST', { userId: zoe.id, role: 'editor' });
  const live = connectBoard(app.url, board.id, owner.cookie);
  t.after(() => live.close());
  await live.open;
  assert.deepEqual(await ok(zoe, '/api/auth/profile'), { name: zoe.name, email: zoe.email, canRename: true, canChangePassword: true, identities: [], identityRemoval: 'password' });
  assert.equal((await call(zoe, '/api/auth/profile', 'PATCH', { name: 'Z' }, { 'X-Canevif-Account': owner.id })).status, 403);
  for (const body of [{ name: '  ' }, { name: 'Zoé', email: 'autre@example.test' }]) assert.equal((await call(zoe, '/api/auth/profile', 'PATCH', body)).status, 400);
  const seen = live.next(message => message.type === 'members' && message.members.some(member => member.name === 'Zoé L.'));
  assert.equal((await ok(zoe, '/api/auth/profile', 'PATCH', { name: 'Zoé L.' })).user.name, 'Zoé L.');
  await seen;
  assert.equal((await ok(zoe, '/api/auth/me')).user.name, 'Zoé L.');

  enrol(zoe, 1);
  assert.equal((await ok(zoe, '/api/auth/profile')).canRename, false);
  assert.equal((await call(zoe, '/api/auth/profile', 'PATCH', { name: 'Autre' })).data.code, 'account_managed');
});

test('changing the password needs the old one, ends every other session and spares SSO accounts', { timeout: 20_000 }, async t => {
  const { app, zoe, call, sql } = await fixture(t);
  const email = `${crypto.randomUUID()}@example.test`;
  const first = await request(app.url, '/api/auth/register', { method: 'POST', body: { name: 'Ana', email, password: 'ancien-mot-de-passe' } });
  const login = password => request(app.url, '/api/auth/login', { method: 'POST', body: { email, password } });
  const other = await login('ancien-mot-de-passe');
  const ana = { ...first.data.user, cookie: first.cookie };
  const change = (currentPassword, newPassword, user = ana) => call(user, '/api/auth/password', 'PUT', { currentPassword, newPassword });
  assert.equal((await change('faux-mot-de-passe', 'nouveau-mot-de-passe')).data.code, 'wrong_password');
  assert.equal((await change('ancien-mot-de-passe', 'court')).status, 400);
  assert.equal((await change('ancien-mot-de-passe', 'ancien-mot-de-passe')).status, 400);
  assert.equal((await login('ancien-mot-de-passe')).status, 200, 'un refus ne change rien');
  const changed = await change('ancien-mot-de-passe', 'nouveau-mot-de-passe');
  assert.deepEqual([changed.status, changed.data.endedCount], [200, 2]);
  assert.equal((await call({ ...ana, cookie: other.cookie }, '/api/auth/me')).data.user, null);
  assert.equal((await call(ana, '/api/auth/me')).data.user.id, ana.id);
  assert.equal((await login('ancien-mot-de-passe')).status, 401);
  assert.equal((await login('nouveau-mot-de-passe')).status, 200);

  sql("UPDATE users SET password_hash = '!' || password_hash WHERE id = ?", zoe.id);
  assert.equal((await call(zoe, '/api/auth/profile')).data.canChangePassword, false);
  assert.equal((await change('peu-importe', 'nouveau-mot-de-passe', zoe)).data.code, 'password_unavailable');
});

test('archives of a removed member stay closed to everyone and open again when they return', { timeout: 20_000 }, async t => {
  const { owner, zoe, organization, call, ok, join, sql } = await fixture(t);
  const { space } = await ok(owner, `/api/organizations/${organization.id}/spaces`, 'POST', { name: 'Zoé' });
  await ok(owner, `/api/spaces/${space.id}/members/${zoe.id}`, 'PUT', { role: 'editor' });
  const { board } = await ok(zoe, '/api/boards', 'POST', { name: 'Notes de Zoé', spaceId: space.id });
  await ok(zoe, `/api/boards/${board.id}`, 'DELETE');
  // Un retrait demande maintenant qui reçoit l’archive. Les personnes retirées avant cette règle gardent la leur, fermée.
  assert.equal((await call(owner, `/api/organizations/${organization.id}/members/${zoe.id}`, 'DELETE')).data.code, 'organization_board_owner');
  sql('DELETE FROM private_space_members WHERE user_id = ?', zoe.id);
  sql('DELETE FROM organization_members WHERE user_id = ?', zoe.id);
  for (const user of [owner, zoe]) assert.equal((await call(user, at(board, 'restore'), 'POST', {})).status, 404);
  await join(zoe);
  assert.equal((await call(zoe, at(board, 'restore'), 'POST', {})).status, 200);
});
