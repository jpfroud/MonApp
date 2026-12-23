import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { guestAllowedSections, guestDeniedSections } from '../../server/organization-guests.mjs';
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
  for (const name of ['owner', 'admin', 'member', 'guest', 'outsider']) people[name] = await account(app.url, name);
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person?.cookie, method, body, headers: person && { 'X-MonApp-Account': person.id } });
  const ok = async (...args) => { const answer = await call(...args); assert.ok(answer.status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${code(answer)}`); return answer.data; };
  const { organization } = await ok(people.owner, '/api/organizations', 'POST', { name: 'Atelier' });
  const path = `/api/organizations/${organization.id}`;
  const invite = async role => (await ok(people.owner, `${path}/invites`, 'POST', role ? { role } : {})).token;
  const redeem = (person, token) => call(person, '/api/organization-invites/redeem', 'POST', { token });
  for (const name of ['admin', 'member']) assert.equal((await redeem(people[name], await invite())).status, 200);
  const { space } = await ok(people.owner, `${path}/spaces`, 'POST', { name: 'Recherche' });
  const board = async (person, name, spaceId) => (await ok(person, '/api/boards', 'POST', { name, ...(spaceId && { spaceId }) })).board;
  const shared = await board(people.owner, 'Partagé', space.id);
  const convert = (actor, person, role, expectedRole) => call(actor, `${path}/administrators/${person.id}`, 'PUT', { role, expectedRole });
  const roleOf = async person => (await ok(people.owner, `${path}/members?details=1`)).members.find(({ userId }) => userId === person.id)?.role;
  const enter = person => ok(people.owner, `/api/spaces/${space.id}/members/${person.id}`, 'PUT', { role: 'editor', expectedRole: null });
  if (installed) {
    assert.equal((await convert(people.owner, people.admin, 'administrator', 'member')).status, 200);
    assert.equal((await redeem(people.guest, await invite('guest'))).data.organization.role, 'guest');
    for (const person of [people.guest, people.member]) await enter(person);
  }
  return { ...people, database, call, ok, organization, path, space, shared, board, invite, redeem, convert, roleOf, enter };
}

test('without the optional contract, nobody is a guest and the invitation is refused', async t => {
  const f = await workspace(t, { installed: false });
  assert.equal(code(await f.call(f.owner, `${f.path}/invites`, 'POST', { role: 'guest' })), '404 not_found');
  assert.equal(code(await f.convert(f.owner, f.member, 'guest', 'member')), '404 not_found');
});

test('a guest works in the rooms opened to them, and nothing beyond', async t => {
  const f = await workspace(t);
  const at = `/api/boards/${f.shared.id}`;
  assert.equal((await f.call(f.guest, at)).status, (await f.call(f.member, at)).status);
  assert.deepEqual((await f.ok(f.guest, '/api/boards')).boards.map(({ id }) => id), [f.shared.id]);
  assert.equal((await f.call(f.guest, `${at}/membership`)).status, 200);

  assert.equal(code(await f.call(f.guest, '/api/boards', 'POST', { name: 'Le sien', spaceId: f.space.id })), '403 guest_forbidden');
  const comment = await f.call(f.guest, `${at}/comments`, 'POST', { text: 'Une remarque' });
  assert.equal(comment.status, 201, 'un invité éditeur participe');
  assert.equal(code(await f.call(f.guest, `${at}/access-requests/${f.outsider.id}`, 'PATCH', { approve: true })), '403 guest_forbidden');
  for (const section of guestDeniedSections) {
    assert.equal(code(await f.call(f.guest, `${at}/${section}`, 'POST', {})), '403 guest_forbidden', section);
  }
  for (const [method, path] of [['DELETE', at], ['POST', `${at}/share`], ['PUT', `${at}/general-access`], ['PUT', `${at}/classification`], ['POST', `${at}/activities/audience`]]) {
    assert.equal(code(await f.call(f.guest, path, method, {})), '403 guest_forbidden', path);
  }
  const second = await f.board(f.owner, 'Autre', f.space.id);
  assert.equal(code(await f.call(f.guest, '/api/boards/native-archive-batch', 'POST', { boardIds: [f.shared.id, second.id] })), '403 guest_forbidden');
  const personal = await f.board(f.guest, 'Personnel');
  assert.equal(code(await f.call(f.guest, `/api/boards/${personal.id}/space-move`, 'POST', { action: 'preview', destinationSpaceId: f.space.id })).slice(0, 1), '4');
  for (const path of ['/overview', '/members', '/invites', '/audit']) assert.equal(code(await f.call(f.guest, f.path + path)), '403 forbidden', path);
  assert.equal((await f.call(f.owner, `${at}/ownership`, 'POST', { userId: f.guest.id })).data.code, 'board_owner_guest');
  const db = new DatabaseSync(f.database.path);
  t.after(() => db.close());
  assert.equal(db.prepare('SELECT count(*) AS count FROM organization_boards l JOIN boards b ON b.id = l.board_id WHERE b.owner_id = ?').get(f.guest.id).count, 0);
  assert.equal((await f.call(f.member, '/api/boards', 'POST', { name: 'Le sien', spaceId: f.space.id })).status, 201, 'un membre garde ses droits');
});

test('general access opens a board to members, not to guests', async t => {
  const f = await workspace(t);
  const { board } = await f.ok(f.owner, '/api/boards', 'POST', { name: 'Ouvert', spaceId: (await f.ok(f.owner, `${f.path}/spaces`, 'POST', { name: 'Direction' })).space.id });
  await f.ok(f.owner, `/api/boards/${board.id}/general-access`, 'PUT', { audience: 'members', role: 'viewer' });
  assert.equal((await f.call(f.member, `/api/boards/${board.id}/general-access`, 'POST', {})).status, 200);
  const closed = await f.call(f.guest, `/api/boards/${board.id}/general-access`, 'POST', {});
  const missing = await f.call(f.guest, '/api/boards/00000000-0000-4000-8000-000000000009/general-access', 'POST', {});
  assert.equal(closed.status, 404);
  assert.deepEqual(closed.data, missing.data, 'rien ne dit à un invité que ce tableau existe');
});

test('conversions keep each role in its place', async t => {
  const f = await workspace(t);
  for (const person of [f.member, f.guest]) assert.equal(code(await f.convert(person, f.guest, 'member', 'guest')), '403 forbidden');
  assert.equal(code(await f.convert(f.admin, f.admin, 'guest', 'administrator')), '403 forbidden');
  assert.equal(code(await f.convert(f.owner, f.owner, 'guest', 'member')), '403 forbidden');
  assert.equal(code(await f.convert(f.owner, f.guest, 'administrator', 'guest')), '409 organization_member_guest');
  assert.equal(code(await f.convert(f.owner, f.guest, 'guest', 'member')), '409 organization_role_changed');
  assert.equal(code(await f.call(f.owner, `${f.path}/ownership`, 'PUT', { userId: f.guest.id })), '409 organization_owner_unavailable');
  await f.board(f.member, 'À transmettre', f.space.id);
  assert.equal(code(await f.convert(f.owner, f.member, 'guest', 'member')), '409 organization_board_owner');
  assert.equal((await f.call(f.owner, `${f.path}/members/${f.member.id}?heir=${f.guest.id}`)).data.code, 'departure_heir_unavailable');

  assert.equal((await f.convert(f.owner, f.admin, 'guest', 'administrator')).status, 200);
  assert.equal(code(await f.call(f.admin, `${f.path}/overview`)), '403 forbidden');
  assert.equal((await f.convert(f.owner, f.admin, 'member', 'guest')).status, 200);
  assert.equal(await f.roleOf(f.admin), 'member', 'l’administration ne revient pas');
  // Un lien de membre n’élève pas un invité ; un lien d’invité n’abaisse pas un membre.
  assert.equal((await f.redeem(f.guest, await f.invite())).data.organization.role, 'guest');
  assert.equal((await f.redeem(f.member, await f.invite('guest'))).data.organization.role, 'member');
  assert.equal((await f.convert(f.owner, f.guest, 'member', 'guest')).status, 200);
  assert.equal((await f.call(f.guest, '/api/boards', 'POST', { name: 'Le sien', spaceId: f.space.id })).status, 201);
});

test('guest invitations are listed, revoked, counted, and never written where an earlier image would read them', async t => {
  const f = await workspace(t);
  const token = await f.invite('guest');
  const { invites } = await f.ok(f.owner, `${f.path}/invites`);
  assert.deepEqual(invites.map(({ role, createdBy }) => [role, createdBy]), [['guest', 'owner']]);
  const db = new DatabaseSync(f.database.path);
  t.after(() => db.close());
  assert.equal(db.prepare('SELECT count(*) AS count FROM organization_invites').get().count, 0);
  assert.equal((await f.ok(f.owner, `${f.path}/overview`)).overview.invites.pending, 1);
  assert.equal(code(await f.call(f.member, `${f.path}/invites/${invites[0].id}`, 'DELETE')), '403 forbidden');
  await f.ok(f.owner, `${f.path}/invites/${invites[0].id}`, 'DELETE');
  assert.equal(code(await f.redeem(f.outsider, token)), '404 organization_invite_unavailable');
  assert.equal(code(await f.call(f.owner, `${f.path}/invites`, 'POST', { role: 'owner' })).slice(0, 3), '400');
  for (let index = 0; index < 50; index += 1) await f.invite(index % 2 ? 'guest' : undefined);
  for (const role of ['guest', 'member']) assert.equal(code(await f.call(f.owner, `${f.path}/invites`, 'POST', { role })), '409 organization_limit');
});

test('a deactivated guest comes back as a guest', async t => {
  const f = await workspace(t);
  await f.ok(f.owner, `${f.path}/suspensions`, 'POST', { userIds: [f.guest.id] });
  const { reactivation } = await f.ok(f.owner, `${f.path}/suspensions/${f.guest.id}`);
  await f.ok(f.owner, `${f.path}/suspensions/${f.guest.id}`, 'DELETE', { token: reactivation.token });
  assert.equal(await f.roleOf(f.guest), 'guest');
  const { events } = await f.ok(f.owner, `${f.path}/audit?type=organization.member.reactivated`);
  assert.equal(events[0].role, 'guest');
  assert.equal(code(await f.call(f.guest, '/api/boards', 'POST', { name: 'Le sien', spaceId: f.space.id })), '403 guest_forbidden');
});

test('every board address is sorted: open to guests, or refused', async () => {
  const source = await readFile(new URL('../../server/index.mjs', import.meta.url), 'utf8');
  const [, sections] = /const boardMatch = \/\^\\\/api\\\/boards\\\/\(\[\^\/\]\+\)\(\?:\\\/\(([a-z|-]+)\)/u.exec(source);
  assert.deepEqual([...guestAllowedSections, ...guestDeniedSections].sort(), sections.split('|').sort());
});
