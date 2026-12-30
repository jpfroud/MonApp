import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { installAdministration } from '../support/contracts.mjs';
import { account, connectBoard, outsideRoom, request, startServer, temporaryDatabase } from './support.mjs';

/** Deux espaces ; le propriétaire du tableau est membre des deux, sans en administrer aucun. */
async function fixture(t) {
  const database = await temporaryDatabase();
  createStore(database.path).close();
  assert.equal(installAdministration(database.path), true);
  const app = await startServer(database.path);
  const db = new DatabaseSync(database.path);
  t.after(async () => { db.close(); await app.close(); await database.close(); });
  const people = {};
  for (const name of ['owner', 'first', 'second', 'both', 'inherited', 'only', 'guest']) people[name] = await account(app.url, name);
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id } });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} ${status} ${data?.code}`); return data; };
  const space = async (admin, name, members) => {
    const { organization } = await ok(admin, '/api/organizations', 'POST', { name });
    for (const { id } of members) db.prepare("INSERT INTO organization_members VALUES (?, ?, 'member')").run(organization.id, id);
    const room = outsideRoom(database.path)((await ok(admin, `/api/organizations/${organization.id}/spaces`, 'POST', { name: `Salon ${name}` })).space);
    return { ...organization, path: `/api/organizations/${organization.id}`, room };
  };
  const { owner, first, second, both, inherited, only } = people;
  const from = await space(first, 'Départ', [owner, both, inherited, only]);
  const to = await space(second, 'Arrivée', [owner, both, inherited]);
  const role = (admin, room, person, value) => ok(admin, `/api/spaces/${room.id}/members/${person.id}`, 'PUT', { role: value,
    expectedRole: db.prepare('SELECT role FROM private_space_members WHERE space_id = ? AND user_id = ?').get(room.id, person.id)?.role ?? null });
  await role(first, from.room, owner, 'editor');
  await role(first, from.room, inherited, 'editor');
  await role(second, to.room, owner, 'editor');
  const { board } = await ok(owner, '/api/boards', 'POST', { name: 'Voyageur', spaceId: from.room.id });
  const path = `/api/boards/${board.id}`;
  for (const [person, given] of [[both, 'commenter'], [only, 'editor']]) await ok(owner, `${path}/share`, 'POST', { email: person.email, role: given });
  const draftScope = async () => (await ok(owner, path)).draftScope;
  const preview = async room => call(owner, `${path}/space-move/preview`, 'POST', { destinationSpaceId: room.id, draftScope: await draftScope() });
  const move = async (room, token) => call(owner, `${path}/space-move`, 'POST', { destinationSpaceId: room.id, draftScope: await draftScope(), previewToken: token });
  return { ...people, app, db, call, ok, from, to, role, board, path, preview, move, draftScope };
}

test('a board moves to another of its owner’s spaces, exactly as previewed', { timeout: 40_000 }, async t => {
  const f = await fixture(t);
  const { owner, first, second, both, inherited, only, from, to, path, ok, call } = f;
  const { token: invite } = await ok(owner, `${path}/invite`, 'POST', { role: 'viewer' });
  await ok(owner, `${path}/general-access`, 'PUT', { audience: 'members', role: 'viewer' });
  const { destinations } = await ok(owner, `${path}/space-move`);
  assert.deepEqual(destinations.map(({ id, organizationName }) => [id, organizationName]), [[to.room.id, 'Arrivée']]);

  const { preview } = (await f.preview(to.room)).data;
  // « both » garde son droit direct ; « inherited » ne tenait le sien que du salon ; « only » n’est pas de l’espace d’arrivée.
  assert.deepEqual([preview.access, preview.leavesOrganization, preview.organizationName, preview.invitationsToExpire, preview.closesGeneralAccess],
    [{ gained: 0, lost: 2, promoted: 0, demoted: 0, unchanged: 1 }, true, 'Arrivée', 1, true]);
  // Un accès qui change après l’aperçu l’annule.
  await f.role(second, to.room, inherited, 'viewer');
  assert.equal((await f.move(to.room, preview.token)).data.code, 'board_space_move_changed');
  const again = (await f.preview(to.room)).data.preview;
  assert.deepEqual(again.access, { gained: 0, lost: 1, promoted: 0, demoted: 1, unchanged: 1 });

  const live = connectBoard(f.app.url, f.board.id, only.cookie);
  await live.open;
  const closed = once(live.socket, 'close', { signal: AbortSignal.timeout(5000) });
  const moved = await f.move(to.room, again.token);
  assert.deepEqual([moved.status, moved.data.board?.organizationId, moved.data.board?.spaceId], [200, to.id, to.room.id], JSON.stringify(moved.data));
  await closed;
  assert.equal((await f.move(to.room, again.token)).data.changed, false, 'the same request again moves nothing');

  const roles = await Promise.all([both, inherited, only, first, second].map(async person => { const { status, data } = await call(person, path); return status === 200 ? data.board.role : status; }));
  assert.deepEqual(roles, ['commenter', 'viewer', 404, 404, 404]);
  assert.equal((await call(only, '/api/invites/redeem', 'POST', { token: invite })).status, 404);
  assert.equal((await ok(owner, `${path}/general-access`)).general, null);
  // Changer les droits de l’ancien salon ne touche plus le tableau.
  await f.role(first, from.room, only, 'editor');
  assert.equal((await call(only, path)).status, 404);
  const journal = async (admin, space) => (await ok(admin, `${space.path}/audit?limit=100`)).events.filter(({ type }) => type.startsWith('board.moved'));
  const [left, entered] = [await journal(first, from), await journal(second, to)];
  assert.deepEqual([left.map(({ type }) => type), entered.map(({ type }) => type)], [['board.moved_out'], ['board.moved_in']]);
  for (const [events, foreign] of [[left, to], [entered, from]]) for (const secret of [foreign.id, foreign.room.id]) assert.equal(JSON.stringify(events).includes(secret), false, 'neither space learns the other');
  // Parti, le tableau garde son identifiant sur la seule ligne de son départ ; de retour, il se tait de nouveau.
  const named = async () => (await ok(first, `${from.path}/audit?limit=100`)).events.filter(({ boardId }) => boardId === f.board.id).map(({ type }) => type);
  assert.deepEqual(await named(), ['board.moved_out']);
  for (const table of ['organization_board_grants', 'board_classifications', 'organization_boards']) {
    assert.deepEqual(f.db.prepare(`SELECT DISTINCT organization_id AS id FROM ${table} WHERE board_id = ?`).all(f.board.id).map(({ id }) => id).filter(id => id !== to.id), [], table);
  }
  const back = await f.move(from.room, (await f.preview(from.room)).data.preview.token);
  assert.equal(back.status, 200, JSON.stringify(back.data));
  assert.deepEqual(await named(), []);
  const repeat = f.db.prepare("INSERT INTO organization_audit (id, organization_id, type, actor_id, board_id, created_at) VALUES (lower(hex(randomblob(16))), ?, 'board.moved_out', ?, ?, ?)");
  for (let index = 0; index < 19; index += 1) repeat.run(from.id, owner.id, f.board.id, new Date().toISOString());
  assert.equal((await f.move(to.room, (await f.preview(to.room)).data.preview.token)).data.code, 'board_departure_limited');
});

test('a restricted board, a stranger’s room, a guest or a reader never crosses', { timeout: 40_000 }, async t => {
  const f = await fixture(t);
  const { owner, second, both, from, to, path, ok, call } = f;
  const scope = async person => (await ok(person, path)).draftScope;
  assert.equal((await call(both, `${path}/space-move`)).status, 403);
  const { organization: foreign } = await ok(f.guest, '/api/organizations', 'POST', { name: 'Étranger' });
  const { space: room } = await ok(f.guest, `/api/organizations/${foreign.id}/spaces`, 'POST', { name: 'Salon étranger' });
  assert.equal((await f.preview(room)).data.code, 'space_not_found');
  await f.role(second, to.room, owner, 'viewer');
  assert.equal((await f.preview(to.room)).status, 403, 'reading the room is not enough');
  await f.role(second, to.room, owner, 'editor');
  await ok(second, `${to.path}/administrators/${owner.id}`, 'PUT', { role: 'guest', expectedRole: 'member' });
  assert.equal((await f.preview(to.room)).status, 403, 'a guest brings no board in');
  assert.deepEqual((await ok(owner, `${path}/space-move`)).destinations, []);
  await ok(second, `${to.path}/administrators/${owner.id}`, 'PUT', { role: 'member', expectedRole: 'guest' });

  const label = { id: 'prive', name: 'Privé', description: '', color: 'red', guidelineUrl: null, restrictReplication: true };
  const { state } = await ok(f.first, `${from.path}/classification`, 'PUT', { expectedVersion: 0, catalog: { labels: [label], defaultId: null } });
  const allowed = (await f.preview(to.room)).data.preview;
  const { state: { publishedVersion } } = await ok(f.first, `${from.path}/classification/publish`, 'POST', { expectedVersion: state.version });
  const { classification } = await ok(owner, `${path}/classification`);
  await ok(owner, `${path}/classification`, 'PUT', { expectedVersion: classification.version, catalogVersion: publishedVersion, labelId: 'prive', reason: null, draftScope: await scope(owner) });
  assert.deepEqual([(await f.preview(to.room)).data.code, (await f.move(to.room, allowed.token)).data.code], ['board_replication_restricted', 'board_replication_restricted']);
  const offered = await ok(owner, `${path}/space-move`);
  assert.deepEqual([offered.destinations, offered.confined], [[], true]);
  assert.equal((await ok(owner, path)).board.organizationId, from.id);
});

test('a board its space retains is not offered elsewhere, and the preview says why', { timeout: 40_000 }, async t => {
  const f = await fixture(t);
  f.db.prepare('INSERT INTO board_retention_holds (board_id, organization_id, held_at, version) VALUES (?, ?, 1, 1)').run(f.board.id, f.from.id);
  const { destinations, held } = await f.ok(f.owner, `${f.path}/space-move`);
  assert.deepEqual([destinations, held], [[], true]);
  const { status, data } = await f.preview(f.to.room);
  assert.deepEqual([status, data.code], [409, 'board_retention_hold']);
});
