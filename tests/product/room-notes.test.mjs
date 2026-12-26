import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, member, outsider] = await Promise.all(['Nour', 'Camille', 'Robin'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id, Origin: app.url, ...headers } });
  async function ok(user, path, method, body, status = 200) {
    const response = await call(user, path, method, body);
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(response.data)}`);
    return response.data;
  }
  const { organization } = await ok(owner, '/api/organizations', 'POST', { name: 'Studio' }, 201);
  const { space: room } = await ok(owner, `/api/organizations/${organization.id}/spaces`, 'POST', { name: 'Design' }, 201);
  const { token } = await ok(owner, `/api/organizations/${organization.id}/invites`, 'POST', undefined, 201);
  await ok(member, '/api/organization-invites/redeem', 'POST', { token });
  const setRole = role => ok(owner, `/api/spaces/${room.id}/members/${member.id}`, role ? 'PUT' : 'DELETE', role ? { role } : undefined);
  await setRole('viewer');
  const rooms = async user => (await ok(user, `/api/organizations/${organization.id}/spaces`)).spaces;
  const star = (user, method = 'PUT', headers) => call(user, `/api/spaces/${room.id}/favorite`, method, undefined, headers);
  const settle = (user, body) => call(user, `/api/spaces/${room.id}`, 'PATCH', body);
  function sql(query, ...values) {
    const db = new DatabaseSync(database.path);
    try { return db.prepare(query).all(...values); } finally { db.close(); }
  }
  return { owner, member, outsider, organization, room, call, ok, setRole, rooms, star, settle, sql };
}

test('a starred room belongs to one account, and only to an account that sees the room', { timeout: 20_000 }, async t => {
  const { owner, member, outsider, organization, room, ok, setRole, rooms, star } = await fixture(t);
  assert.equal((await ok(member, `/api/organizations/${organization.id}/spaces`)).roomNotes, true);
  assert.deepEqual((await star(member)).data, { favorite: true });
  assert.deepEqual((await star(member)).data, { favorite: true });
  assert.equal((await rooms(member))[0].favorite, true);
  assert.equal((await rooms(owner))[0].favorite, undefined);
  assert.equal((await star(outsider)).status, 404);
  assert.equal((await star(member, 'PUT', { 'X-Canevif-Account': owner.id })).status, 403);
  // L’accès retiré, l’étoile ne montre rien et se retire encore.
  await setRole(null);
  assert.deepEqual(await rooms(member), []);
  assert.equal((await star(member)).status, 404);
  assert.deepEqual((await star(member, 'DELETE')).data, { favorite: false });
  await setRole('viewer');
  assert.deepEqual(await rooms(member), [{ id: room.id, organizationId: organization.id, name: 'Design', role: 'viewer' }]);
});

test('whoever manages the room describes it for its members; the text leaves with the room', { timeout: 20_000 }, async t => {
  const { owner, member, outsider, room, call, ok, rooms, star, settle, sql } = await fixture(t);
  assert.equal((await settle(member, { name: 'Design', description: 'Pris' })).status, 403);
  assert.equal((await settle(outsider, { name: 'Design', description: 'Pris' })).status, 404);
  for (const description of ['x'.repeat(301), 12, null, 'caché\u202e']) assert.equal((await settle(owner, { name: 'Autre', description })).status, 400);
  assert.equal((await rooms(owner))[0].name, 'Design');

  assert.equal((await settle(owner, { name: 'Design', description: '  Maquettes\n et  parcours ' })).data.space.description, 'Maquettes et parcours');
  assert.equal((await rooms(member))[0].description, 'Maquettes et parcours');
  // Une page plus ancienne n’envoie que le nom : la description reste.
  await settle(owner, { name: 'Design produit' });
  assert.equal((await rooms(member))[0].description, 'Maquettes et parcours');
  await settle(owner, { name: 'Design produit', description: 'Maquettes et parcours' });
  assert.equal(sql("SELECT id FROM organization_audit WHERE type = 'space.described'").length, 1);

  // Décrire depuis une fenêtre ancienne n’annule pas un renommage fait entre-temps.
  await settle(owner, { name: 'Design RH' });
  const renamed = () => sql("SELECT id FROM organization_audit WHERE type = 'space.renamed'").length;
  const before = renamed();
  assert.equal((await settle(owner, { description: 'Autre usage' })).data.space.name, 'Design RH');
  assert.equal(renamed(), before);
  assert.equal((await settle(owner, {})).status, 400);

  // 300 caractères de plusieurs octets passent.
  assert.equal((await settle(owner, { name: 'é'.repeat(120), description: '€'.repeat(300) })).status, 200);
  await star(member);
  // Ces lignes ne sont pas des tableaux.
  assert.deepEqual((await ok(owner, '/api/boards')).boards, []);
  for (const { id } of sql("SELECT id FROM boards WHERE id LIKE 'room:%'")) for (const user of [owner, member]) {
    assert.equal((await call(user, `/api/boards/${encodeURIComponent(id)}`)).status, 404);
  }
  const { token } = await ok(owner, `/api/spaces/${room.id}/removal`);
  await ok(owner, `/api/spaces/${room.id}`, 'DELETE', { destinationSpaceId: null, token });
  assert.deepEqual(sql("SELECT id FROM boards WHERE id LIKE 'room:about:%'"), []);
  assert.deepEqual(await rooms(member), []);
});
