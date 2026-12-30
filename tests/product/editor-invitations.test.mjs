import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { installAdministration } from '../support/contracts.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t, { application = false, ...options } = {}) {
  const database = await temporaryDatabase();
  if (application) {
    createStore(database.path).close();
    assert.equal(installAdministration(database.path, { application }), true);
  }
  const app = await startServer(database.path, options);
  const db = new DatabaseSync(database.path);
  t.after(async () => { db.close(); await app.close(); await database.close(); });
  const people = Object.fromEntries(await Promise.all(['owner', 'editor', 'second', 'commenter', 'viewer', 'outsider'].map(async name => [name, await account(app.url, name)])));
  const call = (person, path, method = 'GET', body, headers) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id, ...headers } });
  const board = (await call(people.owner, '/api/boards', 'POST', { name: 'Atelier' })).data.board;
  const path = `/api/boards/${board.id}`;
  for (const [name, role] of [['editor', 'editor'], ['second', 'editor'], ['commenter', 'commenter'], ['viewer', 'viewer']]) {
    assert.equal((await call(people.owner, `${path}/share`, 'POST', { email: people[name].email, role })).status, 200);
  }
  const invite = (person, role = 'viewer') => call(person, `${path}/invite`, 'POST', { role });
  const redeem = (person, token) => call(person, '/api/invites/redeem', 'POST', { token });
  return { app, db, board, path, call, invite, redeem, ...people };
}

test('an editor invites with at most the editor role; nobody below does, and owner gestures stay closed', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  for (const person of [f.commenter, f.viewer]) assert.equal((await f.invite(person)).status, 403);
  assert.equal((await f.invite(f.outsider)).status, 404);
  assert.equal((await f.invite(f.editor, 'owner')).status, 400);
  const made = await f.invite(f.editor, 'editor');
  assert.equal(made.status, 201);

  const listed = async person => (await f.call(person, `${f.path}/invite`)).data.invitations.map(({ id }) => id);
  const own = await f.invite(f.owner);
  assert.deepEqual(await listed(f.editor), [made.data.id], 'an editor sees only the links they made');
  assert.deepEqual(await listed(f.second), []);
  assert.deepEqual((await listed(f.owner)).sort(), [made.data.id, own.data.id].sort());
  const cancel = (person, body) => f.call(person, `${f.path}/invite`, 'DELETE', body);
  for (const target of [{ id: own.data.id }, { token: own.data.token }, undefined]) assert.equal((await cancel(f.second, target)).data.cancelled, 0);
  assert.equal((await cancel(f.viewer)).status, 403);

  const joined = await f.redeem(f.outsider, made.data.token);
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  assert.equal((await f.call(f.outsider, f.path)).data.board.role, 'editor');
  assert.equal((await f.redeem(f.second, made.data.token)).status, 404, 'a link serves once');

  // Ce qui touche aux accès des autres reste au propriétaire.
  assert.equal((await f.call(f.editor, `${f.path}/share`, 'POST', { email: f.viewer.email, role: 'editor' })).status, 403, 'raising someone already there');
  assert.equal((await f.call(f.editor, `${f.path}/share`, 'PATCH', { userId: f.viewer.id, role: 'editor', expectedRole: 'viewer' })).status, 403);
  assert.equal((await f.call(f.editor, `${f.path}/share?member=${f.viewer.id}`, 'DELETE')).status, 403);
  assert.equal((await f.call(f.editor, `${f.path}/general-access`, 'PUT', { audience: 'accounts', role: 'viewer' })).status, 403);
  assert.equal((await f.call(f.viewer, f.path)).data.board.role, 'viewer');
  const answer = await f.call(f.editor, `${f.path}/share`, 'POST', { email: (await account(f.app.url, 'Nouvelle')).email, role: 'commenter' });
  assert.equal(answer.status, 200);
  assert.ok(answer.data.members.every(({ userId, email }) => userId === f.editor.id || !email), 'no address reaches an editor');
});

test('a link made by an editor dies with the right to make it', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const usable = async token => (await f.call(f.outsider, '/api/invites/preview', 'POST', { token })).status;
  const link = async () => (await f.invite(f.editor, 'editor')).data.token;
  const role = (next, expectedRole) => f.call(f.owner, `${f.path}/share`, 'PATCH', { userId: f.editor.id, role: next, expectedRole });

  const demoted = await link();
  assert.equal(await usable(demoted), 200);
  assert.equal((await role('viewer', 'editor')).status, 200);
  assert.equal(await usable(demoted), 404);
  assert.equal((await f.redeem(f.outsider, demoted)).status, 404);
  assert.equal((await role('editor', 'viewer')).status, 200);
  assert.equal(await usable(demoted), 404, 'a right given back does not reopen an old link');

  const kept = await link();
  assert.equal((await f.call(f.owner, `${f.path}/share?member=${f.editor.id}`, 'DELETE')).status, 200);
  assert.equal((await f.redeem(f.editor, kept)).status, 404, 'a removed editor does not come back with their own link');
});

test('the board setting closes invitations by editors, pending links included', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const { data } = await f.call(f.owner, `${f.path}?metadata=1`);
  assert.equal(data.boardSettings.editorsInvite, true);
  const { token } = (await f.invite(f.editor)).data;
  const change = (person, editorsInvite) => f.call(person, `${f.path}/appearance/settings`, 'PATCH', { editorsInvite, expectedVersion: 0, draftScope: data.draftScope });
  assert.equal((await change(f.editor, false)).status >= 400, true);
  const saved = await change(f.owner, false);
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.deepEqual([(await f.invite(f.editor)).data.code, (await f.redeem(f.outsider, token)).status], ['invitations_reserved', 404]);
  assert.equal((await f.invite(f.owner)).status, 201);
  assert.equal((await f.call(f.owner, `${f.path}/appearance/settings`, 'PATCH', { editorsInvite: true, expectedVersion: 1, draftScope: data.draftScope })).status, 200);
  assert.equal((await f.redeem(f.outsider, token)).status, 404, 'reopening does not bring the old link back');
});

test('a link made by an editor lets someone in but raises nobody', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const { token } = (await f.invite(f.editor, 'editor')).data;
  assert.equal((await f.call(f.viewer, '/api/invites/preview', 'POST', { token })).data.role ?? 'viewer', 'viewer');
  assert.equal((await f.redeem(f.editor, token)).status, 200, 'its author tries it without using it up');
  assert.equal((await f.redeem(f.viewer, token)).status, 200);
  assert.equal((await f.call(f.viewer, f.path)).data.board.role, 'viewer');
  // Utilisé par un membre, il ne le ferait pas revenir après un retrait.
  for (const person of [f.viewer, f.outsider]) assert.equal((await f.redeem(person, token)).status, 404);
  const raised = (await f.invite(f.owner, 'editor')).data.token;
  await f.redeem(f.viewer, raised);
  assert.equal((await f.call(f.viewer, f.path)).data.board.role, 'editor', 'the owner still raises');
});

test('one editor does not use up the invitations of another, and the owner sees who made each', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  for (let index = 0; index < 20; index += 1) assert.equal((await f.invite(f.editor)).status, 201);
  assert.equal((await f.invite(f.editor)).data.code, 'invite_limit');
  assert.equal((await f.invite(f.second)).status, 201);
  const { invitations } = (await f.call(f.owner, `${f.path}/invite`)).data;
  assert.deepEqual([...new Set(invitations.map(({ by }) => by))].sort(), ['editor', 'second']);
});

test('the rule of the space reserves invitations and rooms; every member creates rooms and edits in them', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  const { organization } = (await f.call(f.owner, '/api/organizations', 'POST', { name: 'Studio' })).data;
  const space = `/api/organizations/${organization.id}`;
  f.db.prepare("INSERT INTO organization_members VALUES (?, ?, 'member')").run(organization.id, f.editor.id);
  const room = await f.call(f.editor, `${space}/spaces`, 'POST', { name: 'Salon de Camille' });
  assert.equal(room.status, 201, JSON.stringify(room.data));
  assert.equal(room.data.space.role, 'editor');
  const inRoom = await f.call(f.editor, '/api/boards', 'POST', { name: 'Dedans', spaceId: room.data.space.id });
  assert.equal(inRoom.status, 201, JSON.stringify(inRoom.data));
  assert.equal((await f.call(f.outsider, `${space}/spaces`, 'POST', { name: 'Intrus' })).status, 404);
  assert.equal((await f.call(f.owner, `${space}/spaces`, 'POST', { name: 'Salon de direction' })).data.space.role, 'editor');
  // Préparé pour les tableaux d’autres personnes : l’administration n’y entre pas. Un simple membre, lui, entre toujours dans le sien.
  assert.equal((await f.call(f.owner, `${space}/spaces`, 'POST', { name: 'Salon d’import', outside: true })).data.space.role, null);
  assert.equal((await f.call(f.editor, `${space}/spaces`, 'POST', { name: 'Second salon', outside: true })).data.space.role, 'editor');
  const flag = async person => (await f.call(person, '/api/organizations')).data.organizations[0].createsRooms;
  assert.equal(await flag(f.editor), true);

  const shared = (await f.call(f.owner, '/api/boards', 'POST', { name: 'Commun', organizationId: organization.id })).data.board;
  const boardPath = `/api/boards/${shared.id}`;
  await f.call(f.owner, `${boardPath}/share`, 'POST', { email: f.editor.email, role: 'editor' });
  const { token } = (await f.call(f.editor, `${boardPath}/invite`, 'POST', { role: 'viewer' })).data;
  assert.ok(token);

  const rules = { editorsInvite: false, membersCreateRooms: false, expectedRevision: 0 };
  assert.equal((await f.call(f.editor, `${space}/member-rules`, 'PUT', rules)).status, 403);
  assert.equal((await f.call(f.editor, `${space}/member-rules`)).status, 403);
  assert.equal((await f.call(f.outsider, `${space}/member-rules`)).status, 404);
  assert.deepEqual((await f.call(f.owner, `${space}/member-rules`, 'PUT', rules)).data.rules, { editorsInvite: false, membersCreateRooms: false, revision: 1 });
  assert.equal((await f.call(f.owner, `${space}/member-rules`, 'PUT', rules)).data.code, 'member_rules_changed');
  assert.equal((await f.call(f.editor, `${space}/spaces`, 'POST', { name: 'Encore' })).data.code, 'room_creation_reserved');
  assert.equal(await flag(f.editor), undefined);
  assert.equal((await f.call(f.editor, `${boardPath}/invite`, 'POST', { role: 'viewer' })).data.code, 'invitations_reserved');
  f.db.prepare("INSERT INTO organization_members VALUES (?, ?, 'member')").run(organization.id, f.outsider.id);
  assert.equal((await f.redeem(f.outsider, token)).status, 404);
  const { events } = (await f.call(f.owner, `${space}/audit`)).data;
  assert.deepEqual(events.filter(({ type }) => /member_rules|editor_invites|member_rooms/u.test(type)).map(({ type }) => type).toSorted(), ['organization.editor_invites.closed', 'organization.member_rooms.closed']);
  await f.call(f.owner, `${space}/member-rules`, 'PUT', { editorsInvite: false, membersCreateRooms: true, expectedRevision: 1 });
  assert.equal((await f.call(f.owner, `${space}/audit`)).data.events[0].type, 'organization.member_rooms.opened');
});

test('one member does not fill the rooms of a space', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const { organization } = (await f.call(f.owner, '/api/organizations', 'POST', { name: 'Studio' })).data;
  f.db.prepare("INSERT INTO organization_members VALUES (?, ?, 'member')").run(organization.id, f.editor.id);
  const create = person => f.call(person, `/api/organizations/${organization.id}/spaces`, 'POST', { name: `Salon ${randomUUID()}` });
  for (let index = 0; index < 5; index += 1) assert.equal((await create(f.editor)).status, 201);
  assert.equal((await create(f.editor)).data.code, 'room_creation_limited');
  for (let index = 0; index < 10; index += 1) assert.equal((await create(f.owner)).status, 201);
  f.db.prepare("INSERT INTO organization_members VALUES (?, ?, 'member')").run(organization.id, f.second.id);
  assert.equal((await create(f.second)).status, 409, 'the last rooms stay with the administration');
  assert.equal((await create(f.owner)).status, 201);
});

test('nobody enters through an editor while the owner of the board is suspended', { timeout: 20_000 }, async t => {
  const f = await fixture(t, { application: true });
  const { token } = (await f.invite(f.editor)).data;
  f.db.prepare('INSERT INTO application_account_suspensions VALUES (?, 1)').run(f.owner.id);
  assert.equal((await f.invite(f.editor)).data.code, 'invitations_reserved');
  assert.equal((await f.redeem(f.outsider, token)).status, 404);
  f.db.prepare('DELETE FROM application_account_suspensions WHERE user_id = ?').run(f.owner.id);
  assert.equal((await f.invite(f.editor)).status, 201);
});

test('a member turned guest loses the links they gave, even once a member again', { timeout: 20_000 }, async t => {
  const f = await fixture(t, { application: true });
  const { organization } = (await f.call(f.owner, '/api/organizations', 'POST', { name: 'Studio' })).data;
  for (const person of [f.editor, f.outsider]) f.db.prepare("INSERT INTO organization_members VALUES (?, ?, 'member')").run(organization.id, person.id);
  const shared = (await f.call(f.owner, '/api/boards', 'POST', { name: 'Commun', organizationId: organization.id })).data.board;
  const path = `/api/boards/${shared.id}`;
  await f.call(f.owner, `${path}/share`, 'POST', { email: f.editor.email, role: 'editor' });
  const { token } = (await f.call(f.editor, `${path}/invite`, 'POST', { role: 'viewer' })).data;
  const turn = (role, expectedRole) => f.call(f.owner, `/api/organizations/${organization.id}/administrators/${f.editor.id}`, 'PUT', { role, expectedRole });
  const converted = await turn('guest', 'member');
  assert.equal(converted.status, 200, JSON.stringify(converted.data));
  assert.equal((await f.call(f.editor, `${path}/invite`, 'POST', { role: 'viewer' })).status, 403);
  assert.equal((await turn('member', 'guest')).status, 200);
  assert.equal((await f.redeem(f.outsider, token)).status, 404);
});
