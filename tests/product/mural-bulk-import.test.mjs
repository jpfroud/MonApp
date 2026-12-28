import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const note = (text = 'Repris') => ({ objects: [{ id: 'm-1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text }], textFormats: [], background: 'white' });

/** Un espace : son propriétaire, une membre, une personne extérieure. */
async function workspace(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const people = {};
  for (const name of ['owner', 'member', 'colleague', 'outsider']) people[name] = await account(app.url, name);
  const call = (person, path, method = 'GET', body, headers = { 'X-Canevif-Account': person.id }) => request(app.url, path, { cookie: person.cookie, method, body, headers });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${status} ${data?.code}`); return data; };
  const { organization } = await ok(people.owner, '/api/organizations', 'POST', { name: 'Atelier' });
  const path = `/api/organizations/${organization.id}`;
  for (const name of ['member', 'colleague']) {
    const { token } = await ok(people.owner, `${path}/invites`, 'POST', {});
    await ok(people[name], '/api/organization-invites/redeem', 'POST', { token });
  }
  const sql = (query, ...values) => { const db = new DatabaseSync(database.path); try { return db.prepare(query).all(...values); } finally { db.close(); } };
  const emailOf = person => sql('SELECT email FROM users WHERE id = ?', person.id)[0].email;
  const plan = (murals, person = people.owner) => ok(person, `${path}/mural-import/plan`, 'POST', { murals });
  const board = (fields = {}) => ({ passId: randomUUID(), mural: { id: 'm1', updatedOn: 1 }, ownerId: people.member.id, spaceId: null, spaceAccess: null, name: 'Atelier repris', scene: note(), ...fields });
  const send = (fields, person = people.owner, headers) => call(person, `${path}/mural-import/boards`, 'POST', board(fields), headers);
  const undo = passId => ok(people.owner, `${path}/mural-import/undo`, 'POST', { passId });
  const boards = async person => (await ok(person, '/api/boards')).boards;
  return { ...people, organization, path, call, ok, sql, emailOf, plan, send, undo, boards, board };
}
const code = ({ status, data }) => `${status} ${data?.code ?? ''}`.trim();

test('l’essai à blanc retrouve les seuls membres et n’écrit rien', async t => {
  const f = await workspace(t);
  const before = f.sql('SELECT count(*) AS n FROM boards')[0].n;
  const { murals, spaces, passes, activeBoards } = await f.plan([
    { id: 'm1', updatedOn: 1, emails: [` ${f.emailOf(f.member).toUpperCase()} `] },
    { id: 'm2', emails: [f.emailOf(f.outsider)] }, { id: 'm3', emails: ['personne@example.com'] }, { id: 'm4', emails: [] }]);
  assert.deepEqual(murals.map(({ state, owner }) => [state, owner?.id ?? null]), [['new', f.member.id], ['new', null], ['new', null], ['new', null]]);
  assert.deepEqual([spaces, passes, activeBoards], [[], [], 0]);
  assert.equal(f.sql('SELECT count(*) AS n FROM boards')[0].n, before);
});

test('seul le propriétaire de l’espace importe, et rien ne va à qui n’est pas membre', async t => {
  const f = await workspace(t);
  assert.equal(code(await f.send({}, f.member)), '403 forbidden');
  assert.equal(code(await f.send({}, f.outsider)), '404 organization_not_found');
  for (const target of ['plan', 'undo']) assert.equal(code(await f.call(f.member, `${f.path}/mural-import/${target}`, 'POST', { murals: [], passId: randomUUID() })), '403 forbidden');
  assert.equal(code(await f.send({}, f.owner, {})), '403 membership_account_changed');
  assert.equal(code(await f.send({}, f.owner, { 'X-Canevif-Account': f.member.id })), '403 membership_account_changed');
  assert.equal(code(await f.send({ ownerId: f.outsider.id })), '409 mural_owner_unavailable');
  assert.equal(code(await f.send({ ownerId: 'inconnu' })), '409 mural_owner_unavailable');

  const { organization } = await f.ok(f.owner, '/api/organizations', 'POST', { name: 'Ailleurs' });
  const { space } = await f.ok(f.owner, `/api/organizations/${organization.id}/spaces`, 'POST', { name: 'Autre' });
  assert.equal(code(await f.send({ spaceId: space.id })), '404 space_not_found');
  for (const fields of [{ passId: 'x' }, { spaceAccess: 1 }, { scene: { ...note(), presentationSequence: [] } }, { scene: { ...note(), objects: 'x' } }, { mural: { id: '' } }, { inconnu: 1 }]) {
    assert.equal((await f.send(fields)).status, 400, JSON.stringify(fields));
  }
  assert.equal(f.sql('SELECT count(*) AS n FROM boards')[0].n, 0);
});

test('le tableau appartient à sa personne, l’importateur n’y entre pas et le journal le nomme', async t => {
  const f = await workspace(t);
  const { space } = await f.ok(f.owner, `${f.path}/spaces`, 'POST', { name: 'Recherche' });
  f.sql('DELETE FROM private_space_members WHERE space_id = ?', space.id); // Un importateur sans accès au salon.
  assert.equal((await f.send({ spaceId: space.id })).status, 201);
  const [board] = await f.boards(f.member);
  assert.deepEqual([board.name, board.ownerId, board.spaceId], ['Atelier repris', f.member.id, space.id]);
  assert.equal((await f.call(f.member, `/api/boards/${board.id}`)).status, 200);
  for (const person of [f.owner, f.colleague]) assert.equal((await f.call(person, `/api/boards/${board.id}`)).status, 404);
  assert.deepEqual({ ...f.sql("SELECT actor_id, subject_id FROM organization_audit WHERE type = 'board.created'")[0] }, { actor_id: f.owner.id, subject_id: f.member.id });

  // Quelqu’un rejoint le salon après l’essai : le tableau suivant attend un nouvel essai.
  await f.ok(f.owner, `/api/spaces/${space.id}/members/${f.colleague.id}`, 'PUT', { role: 'viewer' });
  assert.equal(code(await f.send({ mural: { id: 'm2' }, spaceId: space.id })), '409 mural_space_changed');
  const access = async () => (await f.plan([])).spaces[0].access;
  const seen = await access();
  assert.equal((await f.send({ mural: { id: 'm2' }, spaceId: space.id, spaceAccess: seen })).status, 201);
  // Une autre personne à la même place, ou un autre rôle : même nombre, mais ce n’est plus ce que l’essai a montré.
  await f.ok(f.owner, `/api/spaces/${space.id}/members/${f.colleague.id}`, 'DELETE');
  await f.ok(f.owner, `/api/spaces/${space.id}/members/${f.member.id}`, 'PUT', { role: 'viewer' });
  assert.equal(code(await f.send({ mural: { id: 'm3' }, spaceId: space.id, spaceAccess: seen })), '409 mural_space_changed');
});

test('relancer ne crée aucun doublon et signale ce qui a changé ou a été archivé', async t => {
  const f = await workspace(t);
  const passId = randomUUID();
  assert.deepEqual((await f.send({ passId })).data, { created: true, already: false });
  assert.deepEqual((await f.send({ passId })).data, { created: false, already: false }, 'même passage : une réponse perdue');
  assert.deepEqual((await f.send({ mural: { id: 'm1', updatedOn: 2 }, scene: note('Autre') })).data, { created: false, already: true });
  assert.equal((await f.boards(f.member)).length, 1);
  const state = async updatedOn => (await f.plan([{ id: 'm1', updatedOn, emails: [] }])).murals[0].state;
  assert.deepEqual([await state(1), await state(2)], ['imported', 'changed']);
  const [board] = await f.boards(f.member);
  await f.ok(f.member, `/api/boards/${board.id}`, 'DELETE');
  assert.equal(await state(1), 'archived');
  assert.deepEqual((await f.send({})).data, { created: false, already: true });
  assert.equal((await f.boards(f.member)).length, 0);
});

test('annuler un passage archive ce que personne n’a touché, et permet de recommencer', async t => {
  const f = await workspace(t);
  const passId = randomUUID();
  for (const id of ['m1', 'm2', 'm3', 'm4']) assert.equal((await f.send({ passId, mural: { id }, name: id })).status, 201);
  assert.equal((await f.send({ mural: { id: 'autre' }, name: 'autre' })).status, 201);
  const byName = Object.fromEntries((await f.boards(f.member)).map(board => [board.name, board.id]));
  await f.ok(f.member, `/api/boards/${byName.m2}`, 'PATCH', { name: 'm2 renommé' });
  const { status } = await f.call(f.member, `/api/boards/${byName.m3}/share`, 'POST', { email: f.emailOf(f.colleague), role: 'viewer' });
  assert.ok(status < 300, `partage : ${status}`);

  assert.deepEqual((await f.plan([])).passes.find(({ id }) => id === passId).untouched, 2);
  assert.deepEqual(await f.undo(passId), { removed: 2, kept: 2 });
  assert.deepEqual((await f.boards(f.member)).map(({ name }) => name).sort(), ['autre', 'm2 renommé', 'm3']);
  assert.deepEqual((await f.ok(f.member, '/api/boards/archived')).boards.map(({ name }) => name).sort(), ['m1', 'm4'], 'récupérables par leur propriétaire');
  assert.deepEqual(await f.undo(passId), { removed: 0, kept: 2 });
  assert.equal((await f.send({ mural: { id: 'm1' } })).status, 201);
});

test('un tableau annulé puis restauré compte comme importé', async t => {
  const f = await workspace(t);
  const passId = randomUUID();
  assert.equal((await f.send({ passId })).status, 201);
  const [{ id }] = await f.boards(f.member);
  assert.deepEqual(await f.undo(passId), { removed: 1, kept: 0 });
  const state = async () => (await f.plan([{ id: 'm1', updatedOn: 1, emails: [] }])).murals[0].state;
  assert.equal(await state(), 'new');
  await f.ok(f.member, `/api/boards/${id}/restore`, 'POST', {});
  assert.equal(await state(), 'imported');
  assert.deepEqual((await f.send({})).data, { created: false, already: true });
  assert.equal((await f.boards(f.member)).length, 1);
  assert.deepEqual(await f.undo(passId), { removed: 0, kept: 1 }, 'restauré exprès : il reste');
});

test('tout usage retient le tableau, même sans changer sa révision', async t => {
  const f = await workspace(t);
  const passId = randomUUID();
  const share = id => f.ok(f.member, `/api/boards/${id}/share`, 'POST', { email: f.emailOf(f.colleague), role: 'editor' });
  const start = { id: randomUUID(), name: 'Que livrer ?', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null };
  const gestures = {
    partage: share,
    vote: id => f.ok(f.member, `/api/boards/${id}/voting`, 'POST', { action: 'start', ...start }),
    'manche privée': id => f.ok(f.member, `/api/boards/${id}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false }),
    favori: id => f.ok(f.member, `/api/boards/${id}/favorite`, 'PUT', { favorite: true }),
    transmission: async id => {
      await share(id);
      await f.ok(f.member, `/api/boards/${id}/ownership`, 'POST', { userId: f.colleague.id });
    },
  };
  const names = [...Object.keys(gestures), 'intact'];
  for (const name of names) assert.equal((await f.send({ passId, mural: { id: name }, name })).status, 201);
  const ids = Object.fromEntries((await f.boards(f.member)).map(board => [board.name, board.id]));
  // Lire un tableau n’est pas l’utiliser.
  for (const name of names) await f.ok(f.member, `/api/boards/${ids[name]}`);
  const revisions = () => f.sql('SELECT sum(revision) AS n FROM boards')[0].n;
  const before = revisions();
  for (const [name, act] of Object.entries(gestures)) await act(ids[name]);
  assert.equal(revisions(), before, 'aucun de ces gestes ne se lit dans la révision');
  assert.deepEqual(await f.undo(passId), { removed: 1, kept: names.length - 1 });
  assert.equal((await f.boards(f.member)).some(({ name }) => name === 'intact'), false);
});
