import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { looseBoardLimit } from '../../server/organizations.mjs';
import { createStore } from '../../server/store.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('a board is born in a workspace without a room, for its author alone, and only a member may put it there', async t => {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  createStore(database.path).close();
  await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, { legacyDrained: true, rollbackReady: true });
  app = await startServer(database.path);
  const [owner, member, guest, outsider] = await Promise.all(['owner', 'member', 'guest', 'outsider'].map(name => account(app.url, name)));
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-MonApp-Account': person.id } });
  const { data: { organization } } = await call(owner, '/api/organizations', 'POST', { name: 'Atelier' });
  for (const [person, role] of [[member, undefined], [guest, 'guest']]) {
    const { data: { token } } = await call(owner, `/api/organizations/${organization.id}/invites`, 'POST', role ? { role } : {});
    assert.equal((await call(person, '/api/organization-invites/redeem', 'POST', { token })).status, 200);
  }
  assert.equal((await call(owner, '/api/organizations')).data.boardsInSpace, true);

  const made = await call(member, '/api/boards', 'POST', { name: 'Note de cadrage', organizationId: organization.id });
  assert.equal(made.status, 201);
  assert.equal(made.data.board.organizationId, organization.id);
  assert.equal(made.data.board.spaceId, undefined);
  assert.equal((await call(owner, `/api/boards/${made.data.board.id}`)).status, 404, 'le propriétaire de l’espace n’y entre pas');

  const refused = async (person, body) => { const { status, data } = await call(person, '/api/boards', 'POST', { name: 'Refusé', ...body }); return `${status} ${data.code}`; };
  assert.equal(await refused(guest, { organizationId: organization.id }), '403 guest_forbidden');
  assert.equal(await refused(outsider, { organizationId: organization.id }), await refused(outsider, { organizationId: crypto.randomUUID() }), 'un espace existant ne se devine pas');
  const pinned = await request(app.url, '/api/boards', { cookie: member.cookie, method: 'POST', body: { name: 'Autre compte', organizationId: organization.id }, headers: { 'X-MonApp-Account': owner.id } });
  assert.equal(`${pinned.status} ${pinned.data.code}`, '403 library_account_changed');
  for (let index = 1; index < looseBoardLimit; index++) assert.equal((await call(member, '/api/boards', 'POST', { name: `N${index}`, organizationId: organization.id })).status, 201);
  assert.match(await refused(member, { organizationId: organization.id }), /^409 /u, 'un membre ne remplit pas l’espace à lui seul');
  assert.equal((await call(owner, '/api/boards', 'POST', { name: 'Suite', organizationId: organization.id })).status, 201);
  const { data: { space } } = await call(owner, `/api/organizations/${organization.id}/spaces`, 'POST', { name: 'Projets' });

  // Copier, restaurer ou recevoir un tableau hors salon compte comme en créer un.
  const answer = async (...request) => { const { status, data } = await call(...request); return `${status} ${data.code}`; };
  const own = `/api/boards/${made.data.board.id}`;
  assert.equal(await answer(member, `${own}/duplicate`, 'POST', { name: 'Copie' }), '409 organization_limit');
  assert.equal((await call(member, `${own}/archive`, 'POST')).status, 200);
  assert.equal((await call(member, '/api/boards', 'POST', { name: 'Remplaçant', organizationId: organization.id })).status, 201);
  assert.equal(await answer(member, `${own}/restore`, 'POST', {}), '409 organization_limit');
  const { data: { board: given } } = await call(owner, '/api/boards', 'POST', { name: 'À transmettre', organizationId: organization.id });
  assert.equal((await call(owner, `/api/boards/${given.id}/share`, 'POST', { email: member.email, role: 'editor' })).status, 200);
  assert.equal(await answer(owner, `/api/boards/${given.id}/ownership`, 'POST', { userId: member.id }), '409 organization_limit');
  assert.equal((await call(owner, `/api/boards/${given.id}/duplicate`, 'POST', { name: 'Copie', spaceId: space.id })).status, 201);
  const { data: { board: roomed } } = await call(owner, '/api/boards', 'POST', { name: 'Dans le salon', spaceId: space.id });
  assert.equal((await call(owner, `/api/boards/${roomed.id}/share`, 'POST', { email: member.email, role: 'editor' })).status, 200);
  assert.equal((await call(owner, `/api/boards/${roomed.id}/ownership`, 'POST', { userId: member.id })).status, 200, 'dans un salon, la limite du salon suffit');
  assert.match(await refused(owner, { organizationId: organization.id, spaceId: space.id }), /^400 /u);
  assert.deepEqual((await call(outsider, '/api/boards')).data.boards, []);
});
