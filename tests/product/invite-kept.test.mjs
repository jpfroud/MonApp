import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const people = await Promise.all(['Nour', 'Camille', 'Luc'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id } });
  return { people, call };
}

test('a link its own sender opens still waits for its guest, then works once', { timeout: 30_000 }, async t => {
  const { people: [owner, guest, late], call } = await fixture(t);
  const { organization } = (await call(owner, '/api/organizations', 'POST', { name: 'Studio' })).data;
  const space = (await call(owner, `/api/organizations/${organization.id}/invites`, 'POST')).data.token;
  const { board } = (await call(owner, '/api/boards', 'POST', { name: 'Atelier' })).data;
  const link = (await call(owner, `/api/boards/${board.id}/invite`, 'POST', { role: 'viewer' })).data.token;
  assert.match(space, /^[0-9a-f]{64}$/u);
  assert.match(link, /^[0-9a-f]{64}$/u);
  for (const [path, token] of [['/api/organization-invites/redeem', space], ['/api/invites/redeem', link]]) {
    const own = await call(owner, path, 'POST', { token });
    assert.equal(own.status, 200);
    assert.equal((own.data.organization ?? own.data.board).role, 'owner', 'ouvrir son propre lien ne change aucun droit');
    assert.equal((await call(guest, path, 'POST', { token })).status, 200);
    assert.notEqual((await call(late, path, 'POST', { token })).status, 200, 'le lien ne sert qu’une fois');
  }
  // Un membre consomme le lien : une fois retiré, il ne peut pas s’en servir pour revenir.
  const again = (await call(owner, `/api/boards/${board.id}/invite`, 'POST', { role: 'viewer' })).data.token;
  assert.equal((await call(guest, '/api/invites/redeem', 'POST', { token: again })).status, 200);
  assert.equal((await call(owner, `/api/boards/${board.id}/share?email=${encodeURIComponent(guest.email)}`, 'DELETE')).status, 200);
  assert.equal((await call(guest, '/api/invites/redeem', 'POST', { token: again })).status, 404);
  assert.equal((await call(guest, `/api/boards/${board.id}`)).status, 404);
  assert.equal((await call(late, `/api/boards/${board.id}`)).status, 404);
});

test('a creation sent again after a lost answer creates nothing twice, and its identifier belongs to one account', { timeout: 30_000 }, async t => {
  const { people: [owner, other], call } = await fixture(t);
  const requestId = randomUUID();
  const create = (user, name = 'Studio') => call(user, '/api/organizations', 'POST', { name, requestId });
  const first = (await create(owner)).data.organization;
  assert.deepEqual((await create(owner)).data.organization, first);
  assert.equal((await call(owner, '/api/organizations')).data.organizations.length, 1);
  const foreign = (await create(other)).data.organization;
  assert.notEqual(foreign.id, first.id);
  const rooms = `/api/organizations/${first.id}/spaces`;
  const room = (await call(owner, rooms, 'POST', { name: 'Équipe', requestId })).data.space;
  assert.deepEqual((await call(owner, rooms, 'POST', { name: 'Équipe', requestId })).data.space, room);
  assert.equal((await call(owner, rooms)).data.spaces.length, 1);
  assert.notEqual((await call(other, rooms, 'POST', { name: 'Équipe', requestId })).status, 201);
  assert.equal((await call(owner, '/api/organizations', 'POST', { name: 'Autre', requestId: 'x y' })).status, 400);
});
