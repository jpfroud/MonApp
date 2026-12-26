import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('the owner changes the right of someone who already has access, and of nobody else', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, member, outsider] = await Promise.all(['Sasha', 'Hugo', 'Ari'].map(name => account(app.url, name)));
  const { board } = (await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Droits' } })).data;
  const path = `/api/boards/${board.id}`;
  const change = (caller, body, headers = { 'X-Canevif-Account': caller.id }) => request(app.url, `${path}/share`, { cookie: caller.cookie, method: 'PATCH', body, headers });
  const roleOf = async () => (await request(app.url, path, { cookie: owner.cookie })).data.members.find(item => item.userId === member.id)?.role;

  assert.equal((await request(app.url, `${path}?metadata=1`, { cookie: owner.cookie })).data.memberRoleChanges, true);
  // En production, l’ajout direct reste refusé : le changement de droit ne doit pas le contourner ni révéler un compte.
  const absent = await change(owner, { userId: outsider.id, role: 'editor', expectedRole: 'viewer' });
  const unknown = await change(owner, { userId: randomUUID(), role: 'editor', expectedRole: 'viewer' });
  assert.deepEqual([absent.status, absent.data], [409, unknown.data]);
  assert.equal(absent.data.code, 'member_access_changed');
  assert.equal((await request(app.url, path, { cookie: outsider.cookie })).status, 404);

  const { token } = (await request(app.url, `${path}/invite`, { cookie: owner.cookie, method: 'POST', body: { role: 'viewer' } })).data;
  assert.equal((await request(app.url, '/api/invites/redeem', { cookie: member.cookie, method: 'POST', body: { token } })).status, 200);
  const target = { userId: member.id, role: 'commenter', expectedRole: 'viewer' };
  for (const headers of [{}, { 'X-Canevif-Account': member.id }]) {
    assert.deepEqual([(await change(owner, target, headers)).data.code, await roleOf()], ['board_account_changed', 'viewer']);
  }
  for (const body of [{ ...target, role: 'owner' }, { ...target, expectedRole: 'owner' }, { ...target, email: member.email }, { ...target, userId: 42 }, { role: 'editor' }]) {
    assert.deepEqual([(await change(owner, body)).status, await roleOf()], [400, 'viewer']);
  }
  assert.deepEqual([(await change(member, target)).status, await roleOf()], [403, 'viewer']);
  assert.equal((await change(outsider, target)).status, 404);
  assert.equal((await change(owner, { userId: owner.id, role: 'viewer', expectedRole: 'viewer' })).status, 409);

  const raised = await change(owner, { ...target, role: 'editor' });
  assert.equal(raised.status, 200);
  assert.equal(raised.data.members.find(item => item.userId === member.id).role, 'editor');
  // Un second onglet qui affiche encore l’ancien droit n’écrase pas le nouveau.
  assert.deepEqual([(await change(owner, target)).data.code, await roleOf()], ['member_access_changed', 'editor']);
  assert.equal((await change(member, { userId: owner.id, role: 'viewer', expectedRole: 'editor' })).status, 403);
});
