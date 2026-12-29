import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('the owner cancels one invitation or all of them, and a cancelled link opens nothing', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, guest, late] = await Promise.all(['Lou', 'Nour', 'Ari', 'Sam'].map(name => account(app.url, name)));
  const { organization } = (await request(app.url, '/api/organizations', { cookie: owner.cookie, method: 'POST', body: { name: 'Studio' } })).data;
  const { space } = (await request(app.url, `/api/organizations/${organization.id}/spaces`, { cookie: owner.cookie, method: 'POST', body: { name: 'Projets' } })).data;
  for (const person of [editor, guest, late]) {
    const { token } = (await request(app.url, `/api/organizations/${organization.id}/invites`, { cookie: owner.cookie, method: 'POST' })).data;
    assert.equal((await request(app.url, '/api/organization-invites/redeem', { cookie: person.cookie, method: 'POST', body: { token } })).status, 200);
  }
  const createBoard = async name => (await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name, spaceId: space.id } })).data.board;
  const [board, other] = [await createBoard('Feuille de route'), await createBoard('Budget')];
  const path = `/api/boards/${board.id}`;
  const invite = async (role, target = path) => (await request(app.url, `${target}/invite`, { cookie: owner.cookie, method: 'POST', body: { role } })).data.token;
  const redeem = (person, token) => request(app.url, '/api/invites/redeem', { cookie: person.cookie, method: 'POST', body: { token } });
  const cancel = (caller, body, headers = { 'X-Canevif-Account': caller.id }, target = path) =>
    request(app.url, `${target}/invite`, { cookie: caller.cookie, method: 'DELETE', body, headers });

  assert.equal((await redeem(editor, await invite('editor'))).status, 200);
  const [strong, weak, elsewhere] = [await invite('editor'), await invite('viewer'), await invite('viewer', `/api/boards/${other.id}`)];

  // Ni un éditeur, ni une personne étrangère, ni un onglet resté sur un autre compte n’annule une invitation.
  assert.deepEqual((await cancel(editor, { token: strong })).data, { cancelled: 0 }, 'un éditeur n’annule que les siennes');
  assert.equal((await cancel(guest, { token: strong })).status, 404);
  for (const headers of [{}, { 'X-Canevif-Account': editor.id }]) {
    assert.deepEqual([(await cancel(owner, { token: strong }, headers)).data.code, (await cancel(owner, undefined, headers)).data.code], ['board_account_changed', 'board_account_changed']);
  }
  for (const body of [{ token: 'abc' }, { token: 42 }, { token: null }, { token: [strong] }, { token: strong, all: true }, { all: true }]) assert.equal((await cancel(owner, body)).status, 400);
  // Le jeton d’un autre tableau, ou inconnu, n’annule rien et n’apprend rien.
  assert.deepEqual((await cancel(owner, { token: elsewhere })).data, { cancelled: 0 });
  assert.deepEqual((await cancel(owner, { token: randomBytes(32).toString('hex') })).data, { cancelled: 0 });

  assert.deepEqual((await cancel(owner, { token: strong })).data, { cancelled: 1 });
  assert.deepEqual((await cancel(owner, { token: strong })).data, { cancelled: 0 });
  assert.equal((await redeem(guest, strong)).data.code, 'invite_unavailable');
  assert.equal((await request(app.url, path, { cookie: guest.cookie })).status, 404);
  assert.equal((await redeem(guest, weak)).data.board.role, 'viewer');

  // Lire ou commenter ne donne pas ce droit non plus.
  const pending = [await invite('commenter'), await invite('editor')];
  assert.deepEqual([(await cancel(guest, { token: pending[0] })).status, (await cancel(guest)).status], [403, 403]);
  assert.equal((await request(app.url, `${path}/share`, { cookie: owner.cookie, method: 'PATCH', headers: { 'X-Canevif-Account': owner.id },
    body: { userId: guest.id, role: 'commenter', expectedRole: 'viewer' } })).status, 200);
  assert.deepEqual([(await cancel(guest, { token: pending[0] })).status, (await cancel(guest)).status], [403, 403]);
  assert.deepEqual((await cancel(owner)).data, { cancelled: 2 });
  assert.deepEqual((await cancel(owner)).data, { cancelled: 0 });
  for (const token of pending) assert.equal((await redeem(late, token)).status, 404);
  assert.equal((await redeem(late, elsewhere)).status, 200);

  // Un tableau archivé se restaure d’abord : ses invitations ne se règlent plus.
  const archived = `/api/boards/${other.id}`;
  const token = await invite('viewer', archived);
  assert.equal((await request(app.url, `${archived}/archive`, { cookie: owner.cookie, method: 'POST' })).status, 200);
  assert.equal((await cancel(owner, { token }, undefined, archived)).status, 404);

  const { events } = (await request(app.url, `/api/organizations/${organization.id}/audit?type=board.invite.cancelled`, { cookie: owner.cookie })).data;
  assert.deepEqual(events.map(event => [event.type, event.actor?.id ?? event.actorId]), Array.from({ length: 3 }, () => ['board.invite.cancelled', owner.id]));
});

test('the activity log refuses to follow the browser to another account', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, reader] = await Promise.all(['Lou', 'Nour'].map(name => account(app.url, name)));
  const { board } = (await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Journal' } })).data;
  const path = `/api/boards/${board.id}`;
  assert.equal((await request(app.url, `${path}/share`, { cookie: owner.cookie, method: 'POST', body: { email: reader.email, role: 'viewer' } })).status, 200);
  const history = (cookie, headers) => request(app.url, `${path}/history`, { cookie, headers });
  assert.equal((await history(owner.cookie, { 'X-Canevif-Account': owner.id })).status, 200);
  // L’onglet du propriétaire, une fois le navigateur passé au compte du lecteur.
  const moved = await history(reader.cookie, { 'X-Canevif-Account': owner.id });
  assert.deepEqual([moved.status, moved.data.code], [403, 'board_account_changed']);
  assert.equal((await history(reader.cookie)).status, 200);
});
