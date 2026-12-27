import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('pending invitations are listed and revoked by the workspace owner alone', { timeout: 30_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, member, guest, outsider] = await Promise.all(['Nour', 'Camille', 'Luc', 'Robin'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user?.cookie, method, body, headers: { ...(user && { 'X-Canevif-Account': user.id }), Origin: app.url, ...headers } });
  async function ok(user, path, method, body, status = 200) {
    const response = await call(user, path, method, body);
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(response.data)}`);
    return response.data;
  }
  const space = async (user, name) => `/api/organizations/${(await ok(user, '/api/organizations', 'POST', { name }, 201)).organization.id}/invites`;
  const path = await space(owner, 'Studio Horizon');
  const elsewhere = await space(outsider, 'Ailleurs');
  const invite = async () => (await ok(owner, path, 'POST', undefined, 201)).token;
  const redeem = (user, token) => call(user, '/api/organization-invites/redeem', 'POST', { token });
  const list = async () => (await ok(owner, path)).invites;

  assert.deepEqual(await list(), []);
  const used = await invite();
  const [usedInvite] = await list();
  assert.equal((await redeem(member, used)).status, 200);
  assert.deepEqual(await list(), []);
  assert.equal((await call(owner, `${path}/${usedInvite.id}`, 'DELETE')).data.code, 'organization_invite_unavailable', 'une invitation utilisée ne se dit pas révoquée');

  const token = await invite();
  const reader = new DatabaseSync(database.path, { readOnly: true });
  const [{ token_hash: digest }] = reader.prepare('SELECT token_hash FROM organization_invites').all();
  reader.close();
  const [pending] = await list();
  assert.deepEqual([Object.keys(pending).sort(), pending.createdBy], [['createdAt', 'createdBy', 'expiresAt', 'id'], 'Nour']);
  assert.match(pending.id, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
  for (const secret of [token, digest]) assert.ok(![pending.id.slice(0, 8), pending.id.slice(24)].some(part => secret.includes(part)), 'ni le lien ni son empreinte');

  const target = `${path}/${pending.id}`;
  for (const [user, status] of [[member, 403], [outsider, 404], [guest, 404], [null, 401]]) {
    assert.equal((await call(user, path)).status, status);
    assert.equal((await call(user, target, 'DELETE')).status, status);
  }
  assert.equal((await call(outsider, `${elsewhere}/${pending.id}`, 'DELETE')).status, 404, 'l’identifiant d’un autre espace ne révoque rien');
  assert.equal((await call(owner, target, 'DELETE', undefined, { 'X-Canevif-Account': member.id })).status, 403);
  assert.equal((await call(owner, path, 'GET', undefined, { 'X-Canevif-Account': member.id })).status, 403, 'une page restée sur un autre compte');
  for (const [url, method] of [[path, 'GET'], [target, 'DELETE']]) {
    assert.equal((await request(app.url, url, { cookie: owner.cookie, method, headers: { Origin: app.url } })).status, 403, 'le compte affiché est exigé');
  }
  assert.equal((await call(owner, `${path}/${crypto.randomUUID()}`, 'DELETE')).status, 404);
  assert.equal((await list()).length, 1);

  for (let attempt = 0; attempt < 2; attempt++) await ok(owner, target, 'DELETE');
  assert.deepEqual([(await redeem(guest, token)).status, (await redeem(guest, token)).data.code], [404, 'organization_invite_unavailable']);
  const { events } = await ok(owner, path.replace(/invites$/u, `audit?affected=${pending.id}`));
  assert.deepEqual(events.map(({ type, actorId }) => [type, actorId]), [['organization.invite.revoked', owner.id], ['organization.invite.created', owner.id]]);

  // Révoquer et utiliser au même moment : une seule des deux gagne.
  const contested = await invite();
  const [{ id }] = await list();
  const [entry, revocation] = await Promise.all([redeem(guest, contested), call(owner, `${path}/${id}`, 'DELETE')]);
  assert.deepEqual([entry.status, revocation.status].sort(), [200, 404]);

  // Une invitation créée avant cette version : ni auteur ni date, mais révocable.
  const old = await invite();
  const db = new DatabaseSync(database.path);
  db.exec("UPDATE organization_audit SET subject_id = NULL WHERE type = 'organization.invite.created'");
  db.close();
  const [legacy] = await list();
  assert.deepEqual(Object.keys(legacy).sort(), ['expiresAt', 'id']);
  await ok(owner, `${path}/${legacy.id}`, 'DELETE');
  assert.equal((await redeem(guest, old)).status, 404);
});

test('a full workspace refuses to create an invitation its guest could not use', { timeout: 30_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Ana Plein');
  const call = (path, method, body) => request(app.url, path, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id } });
  const { organization } = (await call('/api/organizations', 'POST', { name: 'Atelier plein' })).data;
  const invite = () => call(`/api/organizations/${organization.id}/invites`, 'POST', {});
  const db = new DatabaseSync(database.path);
  try {
    const user = db.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)');
    const member = db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')");
    for (let index = 0; index < 199; index += 1) {
      const id = `membre-${index}`;
      user.run(id, `Membre ${index}`, `${id}@example.test`, 'x');
      if (index < 198) member.run(organization.id, id);
    }
    assert.equal((await invite()).status, 201);
    member.run(organization.id, 'membre-198');
  } finally { db.close(); }
  const refused = await invite();
  assert.equal(refused.status, 409);
  assert.match(refused.data.message, /espace est complet/u);
});
