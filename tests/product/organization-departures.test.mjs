import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase, outsideRoom } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, reader, outsider] = await Promise.all(['Nour', 'Camille', 'Luc', 'Robin'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id, Origin: app.url, ...headers } });
  async function ok(user, path, method, body, status = 200) {
    const response = await call(user, path, method, body);
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(response.data)}`);
    return response.data;
  }
  const { organization: org } = await ok(owner, '/api/organizations', 'POST', { name: 'Studio Horizon' }, 201);
  const room = async name => outsideRoom(database.path)((await ok(owner, `/api/organizations/${org.id}/spaces`, 'POST', { name }, 201)).space);
  const [design, research] = [await room('Équipe design'), await room('Recherche')];
  for (const user of [editor, reader]) {
    const { token } = await ok(owner, `/api/organizations/${org.id}/invites`, 'POST', undefined, 201);
    await ok(user, '/api/organization-invites/redeem', 'POST', { token });
  }
  const setRole = (space, user, role) => ok(owner, `/api/spaces/${space.id}/members/${user.id}`, 'PUT', { role });
  await setRole(design, editor, 'editor');
  await setRole(design, reader, 'viewer');
  const create = async (user, name, spaceId) => (await ok(user, '/api/boards', 'POST', { name, ...(spaceId && { spaceId }) }, 201)).board;
  const status = async (user, board) => (await call(user, `/api/boards/${board.id}`)).status;
  const read = async (user, board) => (await ok(user, `/api/boards/${board.id}?metadata=1`)).board;
  const rooms = async user => (await ok(user, `/api/organizations/${org.id}/spaces`)).spaces.map(({ name }) => name).sort((a, b) => a.localeCompare(b, 'fr'));
  const sql = (query, ...values) => { const db = new DatabaseSync(database.path); try { return db.prepare(query).all(...values).map(row => ({ ...row })); } finally { db.close(); } };
  async function share(from, board, to, role) {
    const { token } = await ok(from, `/api/boards/${board.id}/invite`, 'POST', { role }, 201);
    await ok(to, '/api/invites/redeem', 'POST', { token });
  }
  const removal = (space, to) => ok(owner, `/api/spaces/${space.id}/removal${to === undefined ? '' : `?destination=${to ?? ''}`}`);
  const remove = (user, space, body) => call(user, `/api/spaces/${space.id}`, 'DELETE', body);
  return { app, owner, editor, reader, outsider, org, design, research, call, ok, setRole, create, status, read, rooms, sql, share, removal, remove };
}

test('only the workspace owner renames a room', { timeout: 20_000 }, async t => {
  const { owner, editor, outsider, org, design, call, rooms, sql } = await fixture(t);
  const rename = (user, name, headers) => call(user, `/api/spaces/${design.id}`, 'PATCH', { name }, headers);
  assert.equal((await rename(editor, 'Pris')).status, 403);
  assert.equal((await rename(outsider, 'Pris')).status, 404);
  assert.equal((await rename(owner, '   ')).status, 400);
  assert.equal((await rename(owner, 'Pris', { 'X-Canevif-Account': editor.id })).status, 403);
  const { data } = await rename(owner, '  Design produit ');
  assert.deepEqual(data.space, { id: design.id, organizationId: org.id, name: 'Design produit', role: null });
  assert.deepEqual(await rooms(editor), ['Design produit']);
  await rename(owner, 'Design produit');
  assert.equal(sql("SELECT id FROM organization_audit WHERE type = 'space.renamed'").length, 1);
});

test('deleting a room never deletes its boards: they go where announced', { timeout: 30_000 }, async t => {
  const { app, owner, editor, reader, outsider, org, design, research, call, ok, setRole, create, status, read, rooms, sql, removal, remove } = await fixture(t);
  await setRole(research, reader, 'editor');
  const board = await create(editor, 'Plan', design.id);
  const old = await create(editor, 'Ancien', design.id);
  await ok(editor, `/api/boards/${old.id}`, 'DELETE');

  assert.deepEqual(await removal(design), { boards: 1, archived: 1, members: 2 }, 'des nombres, sans titre ni jeton tant que rien n’est choisi');
  const announced = await removal(design, research.id);
  assert.deepEqual([announced.gained, announced.lost, announced.promoted, announced.demoted, announced.fits], [0, 0, 1, 0, true], 'Luc, lecteur ici, est éditeur là-bas');
  const body = { destinationSpaceId: research.id, token: announced.token };
  for (const [user, expected] of [[editor, 403], [outsider, 404]]) {
    assert.equal((await remove(user, design, body)).status, expected);
    assert.equal((await call(user, `/api/spaces/${design.id}/removal`)).status, expected);
  }
  assert.equal((await remove(owner, design, { token: announced.token })).status, 400, 'la destination se dit toujours');
  assert.equal((await remove(owner, design, { destinationSpaceId: null, token: announced.token })).status, 409, 'un aperçu ne vaut que pour sa destination');
  assert.equal((await call(owner, `/api/spaces/${design.id}/removal?destination=${design.id}`)).status, 404);

  const late = await create(editor, 'Arrivé entre-temps', design.id);
  assert.equal((await remove(owner, design, body)).status, 409);
  assert.deepEqual(await rooms(owner), ['Équipe design', 'Recherche']);

  const { socket, open } = connectBoard(app.url, board.id, reader.cookie);
  await open;
  t.after(() => socket.terminate());
  const told = new Promise(resolve => socket.on('message', data => { const message = JSON.parse(data); if (message.type === 'board-space-changed') resolve(message); }));
  assert.equal((await remove(owner, design, { ...body, token: (await removal(design, research.id)).token })).status, 200);
  assert.equal((await told).spaceId, research.id);
  for (const item of [board, late]) assert.deepEqual([(await read(editor, item)).spaceId, (await read(reader, item)).role], [research.id, 'editor']);
  assert.equal(await status(owner, board), 404, 'le propriétaire de l’espace n’entre pas dans un salon dont il n’est pas membre');
  assert.deepEqual(await rooms(owner), ['Recherche']);
  assert.deepEqual(await rooms(editor), []);
  // L’archive a suivi, mais son propriétaire n’a pas accès à l’autre salon : elle revient pour lui seul.
  const { boards: [archive] } = await ok(editor, '/api/boards/archived');
  assert.deepEqual([archive.id, archive.space], [old.id, undefined]);
  await ok(editor, `/api/boards/${old.id}/restore`, 'POST', {});
  assert.equal(await status(reader, old), 404);
  assert.equal(sql("SELECT 1 FROM organization_audit WHERE type = 'board.moved' AND space_id = ?", research.id).length, 2);
  assert.equal(sql("SELECT 1 FROM organization_audit WHERE type = 'space.deleted' AND organization_id = ?", org.id).length, 1);
});

test('boards left without a room stay with their owner and their own guests', { timeout: 30_000 }, async t => {
  const { owner, editor, reader, design, research, ok, create, status, read, share, removal, remove } = await fixture(t);
  const board = await create(editor, 'Plan', design.id);
  const shared = await create(editor, 'Partagé', design.id);
  await share(editor, shared, reader, 'commenter');
  const announced = await removal(design, null);
  assert.deepEqual([announced.gained, announced.lost], [0, 1]);
  assert.equal((await remove(owner, design, { destinationSpaceId: null, token: announced.token })).status, 200);
  assert.equal((await read(editor, board)).spaceId, undefined);
  assert.equal(await status(reader, board), 404);
  assert.equal((await read(reader, shared)).role, 'commenter');
  const { events } = await ok(owner, `/api/organizations/${design.organizationId}/audit`);
  assert.deepEqual(events.find(event => event.type === 'board.moved').placement, { previousSpaceId: design.id, spaceId: null });
  // Un salon vide se supprime sans destination.
  assert.equal((await remove(owner, research, { destinationSpaceId: null, token: (await removal(research)).token })).status, 200);
});

test('leaving a room stops its access only, and is refused when a group gives it', { timeout: 30_000 }, async t => {
  const { app, owner, editor, reader, outsider, org, design, call, ok, create, status, rooms, sql, share } = await fixture(t);
  const board = await create(editor, 'Plan', design.id);
  const shared = await create(editor, 'Partagé', design.id);
  await share(editor, shared, reader, 'commenter');
  const path = `/api/spaces/${design.id}/membership`;
  const preview = async user => { const { token, expiresAt, ...counts } = await ok(user, path); return { token, counts }; };
  const { token, counts } = await preview(reader);
  assert.deepEqual(counts, { role: 'viewer', canLeave: true, owned: 0, kept: 1, lost: 1, notes: 0 });
  assert.deepEqual((await preview(editor)).counts, { role: 'editor', canLeave: true, owned: 2, kept: 0, lost: 0, notes: 0 });
  await create(editor, 'Arrivé entre-temps', design.id);
  assert.equal((await call(reader, path, 'DELETE', { token })).status, 409, 'un tableau de plus serait perdu');
  assert.equal((await call(outsider, path, 'DELETE', { token })).status, 404);
  assert.equal((await call(owner, path, 'DELETE', { token })).status, 409, 'le propriétaire de l’espace n’est pas membre du salon');

  const { socket, open } = connectBoard(app.url, board.id, reader.cookie);
  await open;
  const closed = once(socket, 'close');
  await ok(reader, path, 'DELETE', { token: (await preview(reader)).token });
  await closed;
  assert.deepEqual([await status(reader, board), await status(reader, shared)], [404, 200]);
  assert.deepEqual(await rooms(reader), []);
  assert.equal((await call(reader, path, 'DELETE', { token })).status, 404);
  assert.deepEqual(sql("SELECT actor_id AS actor, subject_id AS subject, previous_role AS previous FROM organization_audit WHERE type = 'space.member.role_changed' AND role IS NULL"),
    [{ actor: reader.id, subject: reader.id, previous: 'viewer' }]);

  sql('INSERT INTO scim_directories (id, organization_id) VALUES (?, ?) RETURNING id', 'annuaire', org.id);
  sql(`INSERT INTO scim_groups (id, directory_id, display_name, name_key, created_at, last_modified) VALUES ('groupe', 'annuaire', 'Équipe', 'équipe', '2026-01-01', '2026-01-01') RETURNING id`);
  sql(`INSERT INTO scim_directory_users (user_id, directory_id, external_id, active, created_at, last_modified) VALUES (?, 'annuaire', 'camille', 1, '2026-01-01', '2026-01-01') RETURNING user_id`, editor.id);
  sql(`INSERT INTO scim_group_members (directory_id, group_id, user_id) VALUES ('annuaire', 'groupe', ?) RETURNING user_id`, editor.id);
  sql(`INSERT INTO space_group_grants (organization_id, space_id, directory_id, group_id, role) VALUES (?, ?, 'annuaire', 'groupe', 'viewer') RETURNING role`, org.id, design.id);
  const refusal = await ok(editor, path);
  assert.deepEqual([refusal.canLeave, /groupe/u.test(refusal.reason)], [false, true]);
  assert.equal((await call(editor, path, 'DELETE', { token })).status, 409);
  const managed = await ok(editor, `/api/organizations/${org.id}/membership`);
  assert.deepEqual([managed.canLeave, /annuaire/u.test(managed.reason)], [false, true]);
  assert.equal((await call(editor, `/api/organizations/${org.id}/membership`, 'DELETE', { token: 'x' })).status, 409);
});

test('leaving a workspace hands its boards over to the owner, archives included', { timeout: 30_000 }, async t => {
  const { app, owner, editor, reader, outsider, org, design, call, ok, create, status, read, sql } = await fixture(t);
  const path = `/api/organizations/${org.id}/membership`;
  const board = await create(editor, 'Plan', design.id);
  const old = await create(editor, 'Ancien', design.id);
  await ok(editor, `/api/boards/${old.id}`, 'DELETE');
  const other = await create(reader, 'Personnel de Luc');
  const personal = await create(editor, 'Carnet');
  const { token: invite } = await ok(editor, `/api/boards/${board.id}/invite`, 'POST', { role: 'viewer' }, 201);

  const refusal = await ok(owner, path);
  assert.deepEqual([refusal.canLeave, (await call(owner, path, 'DELETE', { token: 'x' })).status], [false, 409]);
  assert.equal((await call(outsider, path)).status, 404);
  assert.equal((await call(outsider, path, 'DELETE', { token: 'x' })).status, 404);

  const announced = await ok(editor, path);
  assert.deepEqual([announced.heir, announced.rooms, announced.transferred, announced.shared],
    ['Nour', ['Équipe design'], [{ name: 'Ancien', archived: true }, { name: 'Plan' }], 0]);
  assert.equal((await call(editor, path, 'DELETE', {})).status, 409);
  const late = await create(editor, 'Arrivé entre-temps', design.id);
  assert.equal((await call(editor, path, 'DELETE', { token: announced.token })).status, 409);
  assert.equal(await status(editor, board), 200);

  const { socket, open } = connectBoard(app.url, board.id, editor.cookie);
  await open;
  const closed = once(socket, 'close');
  await ok(editor, path, 'DELETE', { token: (await ok(editor, path)).token });
  await closed;
  assert.deepEqual([await status(editor, board), await status(editor, late), await status(editor, personal), await status(reader, other)], [404, 404, 200, 200]);
  assert.deepEqual([(await read(owner, board)).role, (await read(owner, board)).spaceId, (await read(reader, board)).role], ['owner', design.id, 'viewer']);
  assert.equal((await call(reader, '/api/invites/redeem', 'POST', { token: invite })).status, 404);
  assert.deepEqual((await ok(editor, '/api/organizations')).organizations, []);
  assert.deepEqual((await ok(editor, '/api/boards/archived')).boards, []);
  assert.deepEqual((await ok(owner, '/api/boards/archived')).boards.map(({ id }) => id), [old.id]);
  await ok(owner, `/api/boards/${old.id}/restore`, 'POST', {});
  assert.equal((await read(owner, old)).role, 'owner');
  assert.equal(sql("SELECT 1 FROM organization_audit WHERE type = 'board.ownership.transferred' AND actor_id = ? AND subject_id = ?", editor.id, owner.id).length, 3);
  assert.equal(sql("SELECT 1 FROM organization_audit WHERE type = 'organization.member.removed' AND actor_id = subject_id").length, 1);
  assert.deepEqual(sql('PRAGMA foreign_key_check'), []);
});

test('an archived board opens read-only, for its owner alone and while it can be restored', { timeout: 30_000 }, async t => {
  const { app, owner, editor, reader, outsider, design, call, ok, create, status, sql } = await fixture(t);
  const board = await create(editor, 'Plan', design.id);
  const member = connectBoard(app.url, board.id, editor.cookie);
  await member.open;
  const { draftScope } = await member.next(({ type }) => type === 'snapshot');
  const object = { id: crypto.randomUUID(), type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Gardé' };
  const saved = member.fresh(({ type }) => type === 'op');
  member.send({ type: 'op', draftScope, op: { id: crypto.randomUUID(), kind: 'create', object } });
  await saved;
  const path = `/api/boards/archived/${board.id}`;
  assert.equal((await call(editor, path)).status, 404, 'un tableau actif n’est pas une archive');
  await ok(editor, `/api/boards/${board.id}`, 'DELETE');
  const { archive } = await ok(editor, path);
  assert.deepEqual([archive.name, archive.space, archive.objects.map(({ text }) => text)], ['Plan', { id: design.id, name: design.name }, ['Gardé']]);
  for (const user of [owner, reader, outsider]) assert.equal((await call(user, path)).status, 404);
  assert.equal((await call(editor, path, 'GET', undefined, { 'X-Canevif-Account': reader.id })).status, 403);
  assert.equal(await status(editor, board), 404, 'l’adresse ordinaire reste fermée');
  assert.equal((await call(editor, `/api/boards/${board.id}`, 'PATCH', { name: 'Changé' })).status, 404);
  sql('UPDATE board_archive_dates SET archived_at = ? WHERE board_id = ? RETURNING board_id', Date.now() - 91 * 86_400_000, board.id);
  assert.equal((await call(editor, path)).status, 404);
});

test('the preview of a departure tells what is erased, and no more about the owner than needed', { timeout: 30_000 }, async t => {
  const { owner, editor, reader, org, design, ok, create, sql } = await fixture(t);
  const path = `/api/organizations/${org.id}/membership`;
  assert.equal((await ok(editor, path)).heir, undefined, 'sans tableau à transmettre, personne n’est nommé');
  const board = await create(editor, 'Plan', design.id);
  sql(`INSERT INTO private_workshop_rounds VALUES ('manche', ?, ?, 0, 0, 0, '2026-01-01T00:00:00.000Z') RETURNING id`, board.id, editor.id);
  for (const [user, id] of [[editor, 'a'], [reader, 'b'], [reader, 'c']]) {
    sql(`INSERT INTO private_workshop_notes (round_id, user_id, id, status, text, x, y) VALUES ('manche', ?, ?, 'pending', 'Brouillon', 0, 0) RETURNING id`, user.id, id);
  }
  const room = `/api/spaces/${design.id}/membership`;
  assert.deepEqual([(await ok(editor, path)).notes, (await ok(reader, path)).notes], [1, 2]);
  assert.deepEqual([(await ok(editor, room)).notes, (await ok(reader, room)).notes], [0, 2], 'qui garde son tableau garde ses notes');
  sql('INSERT INTO scim_directories (id, organization_id) VALUES (?, ?) RETURNING id', 'annuaire', org.id);
  sql(`INSERT INTO scim_directory_users (user_id, directory_id, external_id, active, created_at, last_modified) VALUES (?, 'annuaire', 'nour', 0, '2026-01-01', '2026-01-01') RETURNING user_id`, owner.id);
  const refusal = await ok(editor, path);
  assert.equal(refusal.canLeave, false);
  assert.doesNotMatch(refusal.reason, /suspend/u);
});
