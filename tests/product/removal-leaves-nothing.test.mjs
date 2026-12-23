import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

/** Un espace, un second administrateur et deux membres. */
async function workspace(t) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  createStore(database.path).close();
  await migrateWorkspaceAdministration(database.path, database.path + '.avant', { legacyDrained: true, rollbackReady: true });
  app = await startServer(database.path);
  const people = {};
  for (const name of ['owner', 'admin', 'member', 'late']) people[name] = await account(app.url, name);
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-MonApp-Account': person.id } });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${status} ${data?.code}`); return data; };
  const { organization } = await ok(people.owner, '/api/organizations', 'POST', { name: 'Atelier' });
  const path = `/api/organizations/${organization.id}`;
  const invite = async (author, role) => (await ok(author, `${path}/invites`, 'POST', role ? { role } : {})).token;
  const redeem = (person, token) => call(person, '/api/organization-invites/redeem', 'POST', { token });
  for (const name of ['admin', 'member']) assert.equal((await redeem(people[name], await invite(people.owner))).status, 200);
  await ok(people.owner, `${path}/administrators/${people.admin.id}`, 'PUT', { role: 'administrator', expectedRole: 'member' });
  const forget = () => { const sql = new DatabaseSync(database.path); sql.exec("DELETE FROM organization_audit WHERE type = 'organization.invite.created'"); sql.close(); };
  return { ...people, forget, call, ok, path, invite, redeem };
}

for (const [handedOver, forgotten] of [[false, false], [true, false], [false, true]]) {
  test(`an administrator ${handedOver ? 'removed with a handover' : 'removed'}${forgotten ? ', whose invitations left the log,' : ''} does not come back through an invitation made beforehand`, async t => {
    const f = await workspace(t);
    const [asMember, asGuest, fromOwner] = [await f.invite(f.admin), await f.invite(f.admin, 'guest'), await f.invite(f.owner)];
    if (forgotten) f.forget();
    if (handedOver) {
      await f.ok(f.admin, '/api/boards', 'POST', { name: 'Plan', spaceId: (await f.ok(f.owner, `${f.path}/spaces`, 'POST', { name: 'Recherche' })).space.id });
      const { token } = await f.ok(f.owner, `${f.path}/members/${f.admin.id}?heir=${f.owner.id}`);
      await f.ok(f.owner, `${f.path}/members/${f.admin.id}`, 'DELETE', { heirId: f.owner.id, token });
    } else await f.ok(f.owner, `${f.path}/members/${f.admin.id}`, 'DELETE');
    for (const token of [asMember, asGuest]) {
      const { status, data } = await f.redeem(f.admin, token);
      assert.deepEqual([status, data.code], [404, 'organization_invite_unavailable']);
    }
    const { members } = await f.ok(f.owner, `${f.path}/members`);
    assert.equal(members.some(({ id }) => id === f.admin.id), false);
    const { events } = await f.ok(f.owner, `${f.path}/audit`);
    assert.equal(events.filter(({ type, actorId }) => type === 'organization.invite.revoked' && actorId === f.owner.id).length, forgotten ? 3 : 2, 'le journal dit qui les a fermées');
    // Sans journal, l’auteur d’une invitation de membre est inconnu : toutes se ferment.
    assert.equal((await f.redeem(f.late, fromOwner)).status, forgotten ? 404 : 200, 'l’invitation d’une autre personne reste valable');
  });
}

test('a direct access withdrawn while someone is deactivated does not come back with them', async t => {
  const f = await workspace(t);
  const { space } = await f.ok(f.owner, `${f.path}/spaces`, 'POST', { name: 'Recherche' });
  const boards = [];
  for (const name of ['Retiré', 'Gardé']) {
    const { board } = await f.ok(f.owner, '/api/boards', 'POST', { name, spaceId: space.id });
    const { token } = await f.ok(f.owner, `/api/boards/${board.id}/invite`, 'POST', { role: 'editor' });
    await f.ok(f.member, '/api/invites/redeem', 'POST', { token });
    boards.push(board);
  }
  await f.ok(f.admin, `${f.path}/suspensions`, 'POST', { userIds: [f.member.id] });
  const answer = await f.ok(f.owner, `/api/boards/${boards[0].id}/share?email=${encodeURIComponent(f.member.email)}`, 'DELETE');
  assert.doesNotMatch(JSON.stringify(answer), /suspen|désactiv/iu, 'la réponse ne dit rien de la désactivation');
  const { reactivation } = await f.ok(f.admin, `${f.path}/suspensions/${f.member.id}`);
  assert.equal(reactivation.boards, 1);
  await f.ok(f.admin, `${f.path}/suspensions/${f.member.id}`, 'DELETE', { token: reactivation.token });
  assert.deepEqual(await Promise.all(boards.map(async ({ id }) => (await f.call(f.member, `/api/boards/${id}`)).status)), [404, 200]);
});
