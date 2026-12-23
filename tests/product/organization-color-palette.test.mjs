import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { createStore } from '../../server/store.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const code = ({ status, data }) => `${status} ${data?.code ?? ''}`.trim();

async function workspace(t, { installed = true } = {}) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  createStore(database.path).close();
  if (installed) await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, { legacyDrained: true, rollbackReady: true });
  app = await startServer(database.path);
  const people = {};
  for (const name of ['owner', 'admin', 'member', 'viewer', 'guest', 'outsider']) people[name] = await account(app.url, name);
  const call = (person, path, method = 'GET', body, headers) => request(app.url, path, { cookie: person?.cookie, method, body, headers: { ...(person && { 'X-MonApp-Account': person.id }), ...headers } });
  const ok = async (...args) => { const answer = await call(...args); assert.ok(answer.status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${code(answer)}`); return answer.data; };
  async function space(owner, name) {
    const { organization } = await ok(owner, '/api/organizations', 'POST', { name });
    const path = `/api/organizations/${organization.id}`;
    const { space: room } = await ok(owner, `${path}/spaces`, 'POST', { name: 'Recherche' });
    const { board } = await ok(owner, '/api/boards', 'POST', { name: 'Partagé', spaceId: room.id });
    return { path, room, at: `/api/boards/${board.id}`, id: organization.id };
  }
  const main = await space(people.owner, 'Atelier');
  for (const name of ['admin', 'member', 'viewer', 'guest']) {
    await ok(people[name], '/api/organization-invites/redeem', 'POST',
      { token: (await ok(people.owner, `${main.path}/invites`, 'POST', installed && name === 'guest' ? { role: 'guest' } : {})).token });
  }
  if (installed) await ok(people.owner, `${main.path}/administrators/${people.admin.id}`, 'PUT', { role: 'administrator', expectedRole: 'member' });
  for (const [name, role] of [['member', 'editor'], ['viewer', 'viewer'], ['guest', 'editor']]) {
    await ok(people.owner, `/api/spaces/${main.room.id}/members/${people[name].id}`, 'PUT', { role, expectedRole: null });
  }
  return { ...people, ...main, palette: `${main.path}/color-palette`, colors: `${main.at}/space-colors`, database, call, ok, space };
}

test('without the optional contract, a space has no colours and no board offers any', async t => {
  const f = await workspace(t, { installed: false });
  assert.equal(code(await f.call(f.owner, f.palette)), '404 not_found');
  assert.equal(code(await f.call(f.owner, f.palette, 'PUT', { colors: ['#112233'], revision: 0 })), '404 not_found');
  assert.equal(code(await f.call(f.owner, f.colors)), '404 not_found');
  assert.equal((await f.ok(f.owner, f.at)).board.spaceColors, undefined);
});

test('whoever administers a space arranges its colours, and a stale or invalid list changes nothing', async t => {
  const f = await workspace(t);
  assert.deepEqual((await f.ok(f.owner, f.palette)).palette, { colors: [], revision: 0 });
  assert.deepEqual((await f.ok(f.admin, f.palette, 'PUT', { colors: ['#112233', '#aabbcc'], revision: 0 })).palette, { colors: ['#112233', '#aabbcc'], revision: 1 });
  assert.deepEqual((await f.ok(f.owner, f.palette, 'PUT', { colors: ['#aabbcc', '#112233'], revision: 1 })).palette, { colors: ['#aabbcc', '#112233'], revision: 2 });
  assert.equal(code(await f.call(f.admin, f.palette, 'PUT', { colors: [], revision: 1 })), '409 color_palette_changed');
  // Enregistrer la même liste ne crée ni révision ni ligne au journal.
  assert.equal((await f.ok(f.owner, f.palette, 'PUT', { colors: ['#aabbcc', '#112233'], revision: 2 })).palette.revision, 2);

  const next = colors => ({ colors, revision: 2 });
  for (const body of [next(['rouge']), next(['#AABBCC']), next(['#aabbcc80']), next(['#aabbcc', '#aabbcc']), next([7]), next('#aabbcc'),
    next(Array.from({ length: 25 }, (_, index) => `#0000${String(index).padStart(2, '0')}`)), { colors: [] }, { ...next([]), organizationId: f.id }]) {
    assert.equal((await f.call(f.owner, f.palette, 'PUT', body)).status, 400, JSON.stringify(body));
  }
  for (const [person, status] of [[f.member, 403], [f.viewer, 403], [f.guest, 403], [f.outsider, 404], [undefined, 401]]) {
    assert.equal((await f.call(person, f.palette)).status, status);
    assert.equal((await f.call(person, f.palette, 'PUT', next([]))).status, status);
  }
  assert.equal(code(await f.call(f.owner, f.palette, 'PUT', next([]), { 'X-MonApp-Account': f.admin.id })), '403 membership_account_changed');
  assert.deepEqual((await f.ok(f.owner, f.palette)).palette, { colors: ['#aabbcc', '#112233'], revision: 2 });

  const db = new DatabaseSync(f.database.path, { readOnly: true });
  t.after(() => db.close());
  const events = db.prepare("SELECT * FROM organization_audit WHERE type = 'organization.color_palette.changed'").all();
  assert.equal(events.length, 2);
  assert.equal(JSON.stringify(events).includes('aabbcc'), false);
});

test('a board gives the colours of its own space to those who write in it, and to nobody else', async t => {
  const f = await workspace(t);
  await f.ok(f.owner, f.palette, 'PUT', { colors: ['#112233'], revision: 0 });
  const other = await f.space(f.outsider, 'Voisin');
  await f.ok(f.outsider, `${other.path}/color-palette`, 'PUT', { colors: ['#ff0000'], revision: 0 });

  for (const person of [f.owner, f.member, f.guest]) {
    assert.equal((await f.ok(person, f.at)).board.spaceColors, true);
    assert.deepEqual(await f.ok(person, f.colors), { colors: ['#112233'] });
  }
  assert.equal((await f.call(f.viewer, f.colors)).status, 403);
  // Un tableau fermé et un tableau inexistant donnent la même réponse.
  const closed = await f.call(f.outsider, f.colors);
  const missing = await f.call(f.outsider, '/api/boards/00000000-0000-4000-8000-000000000000/space-colors');
  assert.deepEqual([closed.status, closed.data], [404, missing.data]);
  assert.equal((await f.call(undefined, f.colors)).status, 401);
  assert.deepEqual(await f.ok(f.outsider, `${other.at}/space-colors`), { colors: ['#ff0000'] });

  // Aucun paramètre ne désigne un autre espace, et l’adresse ne sert qu’à lire.
  assert.equal((await f.call(f.member, `${f.colors}?organizationId=${other.id}`)).status, 404);
  assert.equal((await f.call(f.member, `${f.colors}/${other.id}`)).status, 404);
  assert.equal((await f.call(f.member, f.colors, 'PUT', { colors: [], revision: 1 })).status, 404);
  assert.equal((await f.call(f.guest, f.colors, 'PUT', { colors: [], revision: 1 })).status, 403);
  assert.equal(code(await f.call(f.member, f.colors, 'GET', undefined, { 'X-MonApp-Account': f.owner.id })), '403 board_account_changed');

  const { board } = await f.ok(f.owner, '/api/boards', 'POST', { name: 'Personnel' });
  assert.equal((await f.ok(f.owner, `/api/boards/${board.id}`)).board.spaceColors, undefined);
  assert.deepEqual(await f.ok(f.owner, `/api/boards/${board.id}/space-colors`), { colors: [] });
});
