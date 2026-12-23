import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { createStore } from '../../server/store.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const everything = { mention: true, 'thread-reply': true, 'board-comment': true, 'board-entered': true, 'invitation-used': true, facilitator: true };

async function fixture(t, { installed = true } = {}) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  createStore(database.path).close();
  if (installed) await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, { legacyDrained: true, rollbackReady: true });
  app = await startServer(database.path, { generalAccessAccounts: true });
  const people = Object.fromEntries(await Promise.all(['owner', 'lea', 'max'].map(async name => [name, await account(app.url, name)])));
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-MonApp-Account': person.id } });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${status} ${JSON.stringify(data)}`); return data; };
  const { board } = await ok(people.owner, '/api/boards', 'POST', { name: 'Atelier' });
  const path = `/api/boards/${board.id}`;
  return { ...people, call, ok, board, path,
    invited: async (person, role = 'editor') => ok(person, '/api/invites/redeem', 'POST', { token: (await ok(people.owner, `${path}/invite`, 'POST', { role })).token }),
    choose: (person, kind, enabled) => call(person, '/api/notifications/preferences', 'PUT', { kind, enabled }),
    kinds: async person => (await ok(person, '/api/notifications')).notifications.map(({ kind, authorName }) => `${kind} ${authorName}`),
    comment: (person, input) => ok(person, `${path}/comments`, 'POST', input) };
}

test('without the optional contract nothing changes: no choice, no new notice', async t => {
  const f = await fixture(t, { installed: false });
  assert.deepEqual(await f.ok(f.lea, '/api/notifications/preferences'), { cardAssignments: true });
  assert.equal((await f.choose(f.lea, 'mention', false)).status, 409);
  await f.invited(f.lea);
  await f.ok(f.owner, `${f.path}/facilitators/${f.lea.id}`, 'PUT', { facilitator: true });
  for (const person of [f.owner, f.lea]) assert.deepEqual(await f.kinds(person), []);
});

test('each kind is refused on its own, for oneself only, and card assignments keep their own switch', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.ok(f.lea, '/api/notifications/preferences'), { cardAssignments: true, choices: everything });
  assert.deepEqual((await f.choose(f.lea, 'facilitator', false)).data, { cardAssignments: true, choices: { ...everything, facilitator: false } });
  assert.deepEqual(await f.ok(f.lea, '/api/notifications/preferences', 'PUT', { cardAssignments: false }), { cardAssignments: false, choices: { ...everything, facilitator: false } });
  assert.deepEqual(await f.ok(f.owner, '/api/notifications/preferences'), { cardAssignments: true, choices: everything });
  assert.deepEqual((await f.choose(f.lea, 'facilitator', true)).data, { cardAssignments: false, choices: everything });
  for (const wrong of [{ kind: 'board-mention', enabled: false }, { kind: 'mention', enabled: 0 }, { kind: 'mention' }, { kind: 'mention', enabled: false, cardAssignments: true }]) {
    assert.equal((await f.call(f.lea, '/api/notifications/preferences', 'PUT', wrong)).status, 400);
  }
});

test('a refused mention leaves the reply notice in place, and its author learns nothing', async t => {
  const f = await fixture(t);
  await f.invited(f.lea);
  const { comment } = await f.comment(f.lea, { text: 'Question' });
  await f.ok(f.lea, `${f.path}/comment-follows/${comment.id}`, 'PUT', {});
  await f.choose(f.lea, 'mention', false);
  const answer = await f.comment(f.owner, { text: 'Réponse', parentId: comment.id, mentions: [f.lea.id], mentionBoard: true });
  assert.deepEqual(Object.keys(answer), ['comment']);
  assert.deepEqual(await f.kinds(f.lea), ['thread-reply owner']);
  await f.choose(f.lea, 'thread-reply', false);
  await f.comment(f.owner, { text: 'Encore', parentId: comment.id });
  await f.comment(f.owner, { text: 'Tous', mentions: [f.lea.id] });
  assert.deepEqual(await f.kinds(f.lea), ['thread-reply owner']);
  await f.choose(f.lea, 'mention', true);
  await f.comment(f.owner, { text: 'Et là', mentions: [f.lea.id] });
  assert.deepEqual(await f.kinds(f.lea), ['mention owner', 'thread-reply owner']);
});

test('the owner hears once of each arrival, only while both still have access', async t => {
  const f = await fixture(t);
  await f.invited(f.lea);
  const page = await f.ok(f.owner, '/api/notifications');
  assert.equal(page.unreadCount, 1);
  const [arrival] = page.notifications;
  assert.deepEqual({ ...arrival, id: '', createdAt: '' }, { id: '', kind: 'invitation-used', boardId: f.board.id, boardName: 'Atelier', commentId: null, objectId: null, authorName: 'lea', snippet: '', createdAt: '', read: false });
  assert.equal((await f.ok(f.owner, `/api/notifications/${arrival.id}`, 'PATCH', { read: true })).unreadCount, 0);
  assert.equal((await f.call(f.lea, `/api/notifications/${arrival.id}`, 'PATCH', { read: true })).status, 404, 'personne d’autre ne la lit');
  await f.invited(f.lea, 'viewer');
  assert.deepEqual((await f.ok(f.owner, '/api/notifications')).notifications.length, 1);

  // Partie, son nom ne se montre plus ; revenue, la même ligne reparaît sans se redire nouvelle.
  await f.ok(f.lea, `${f.path}/membership`, 'DELETE');
  assert.deepEqual(await f.kinds(f.owner), []);
  await f.invited(f.lea);
  const back = await f.ok(f.owner, '/api/notifications');
  assert.deepEqual([back.notifications.length, back.unreadCount], [1, 0]);

  // Partie puis revenue par l’adresse : toujours une seule arrivée.
  await f.ok(f.lea, `${f.path}/membership`, 'DELETE');
  await f.ok(f.owner, `${f.path}/general-access`, 'PUT', { audience: 'accounts', role: 'viewer' });
  await f.ok(f.lea, `${f.path}/general-access`, 'POST', {});
  assert.deepEqual(await f.kinds(f.owner), ['invitation-used lea']);

  // Ajoutée par le propriétaire : il le sait déjà.
  await f.ok(f.owner, `${f.path}/share`, 'POST', { email: f.max.email, role: 'viewer' });
  assert.equal((await f.kinds(f.owner)).length, 1);
  await f.ok(f.owner, `${f.path}/archive`, 'POST');
  assert.deepEqual(await f.kinds(f.owner), []);
});

test('a first entry by the board address is told to the owner, unless refused', async t => {
  const f = await fixture(t);
  await f.ok(f.owner, `${f.path}/general-access`, 'PUT', { audience: 'accounts', role: 'viewer' });
  const enter = async person => (await f.ok(person, `${f.path}/general-access`, 'POST', {})).arrived;
  assert.equal(await enter(f.lea), true);
  assert.equal(await enter(f.lea), false);
  assert.deepEqual(await f.kinds(f.owner), ['board-entered lea']);
  await f.choose(f.owner, 'board-entered', false);
  assert.equal(await enter(f.max), true);
  assert.deepEqual(await f.kinds(f.owner), ['board-entered lea']);
});

test('being named facilitator is told once per naming, and goes with the role or the access', async t => {
  const f = await fixture(t);
  await f.invited(f.lea);
  const name = facilitator => f.ok(f.owner, `${f.path}/facilitators/${f.lea.id}`, 'PUT', { facilitator });
  await name(true);
  await name(true);
  assert.deepEqual(await f.kinds(f.lea), ['facilitator owner']);
  await name(false);
  assert.deepEqual(await f.kinds(f.lea), []);
  await name(true);
  await f.ok(f.owner, `${f.path}/share`, 'POST', { email: f.lea.email, role: 'viewer' });
  assert.deepEqual(await f.kinds(f.lea), [], 'le rôle perdu, l’avis part');
  await f.ok(f.owner, `${f.path}/share`, 'POST', { email: f.lea.email, role: 'editor' });
  await name(true);
  assert.equal((await f.ok(f.lea, '/api/notifications')).unreadCount, 1);
  await f.ok(f.owner, `${f.path}/share?email=${encodeURIComponent(f.lea.email)}`, 'DELETE');
  assert.deepEqual(await f.kinds(f.lea), []);
  await f.choose(f.lea, 'facilitator', false);
  await f.invited(f.lea);
  await name(true);
  assert.deepEqual(await f.kinds(f.lea), []);
});
