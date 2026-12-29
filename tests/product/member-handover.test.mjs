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
  const design = await room('Équipe design');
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
  const sql = (query, ...values) => { const db = new DatabaseSync(database.path); try { return db.prepare(query).all(...values).map(row => ({ ...row })); } finally { db.close(); } };
  async function share(from, board, to, role) {
    const { token } = await ok(from, `/api/boards/${board.id}/invite`, 'POST', { role }, 201);
    await ok(to, '/api/invites/redeem', 'POST', { token });
  }
  const path = (user, heir = owner) => `/api/organizations/${org.id}/members/${user.id}${heir ? `?heir=${heir.id}` : ''}`;
  const preview = (user, heir) => ok(owner, path(user, heir));
  const removeWith = (user, heir, token, actor = owner) => call(actor, path(user, null), 'DELETE', { heirId: heir.id, token });
  return { app, owner, editor, reader, outsider, org, design, call, ok, create, status, read, sql, share, path, preview, removeWith };
}

const roles = "SELECT role FROM organization_members WHERE user_id = ?";

test('only the workspace owner hands over the boards of someone, to an active member', { timeout: 30_000 }, async t => {
  const { app, owner, editor, reader, outsider, org, design, call, create, status, sql, path, preview, removeWith } = await fixture(t);
  const board = await create(editor, 'Dossier confidentiel', design.id);
  const announced = await preview(editor);
  assert.deepEqual([announced.active, announced.archived, announced.prepared], [1, 0, 0]);
  assert.doesNotMatch(JSON.stringify(announced), /confidentiel/u, 'un nombre, jamais un titre');
  for (const [user, expected] of [[reader, 403], [editor, 403], [outsider, 404]]) {
    assert.equal((await call(user, path(editor))).status, expected);
    assert.equal((await removeWith(editor, owner, announced.token, user)).status, expected);
  }
  assert.equal((await request(app.url, path(editor))).status, 401);
  assert.equal((await request(app.url, path(editor, null), { method: 'DELETE', body: { heirId: owner.id, token: announced.token } })).status, 401);
  assert.equal((await call(owner, path(editor), 'GET', undefined, { 'X-Canevif-Account': reader.id })).status, 403);
  assert.equal((await call(owner, path(owner, reader))).status, 403);
  assert.equal((await removeWith(owner, reader, announced.token)).status, 403);
  assert.equal((await call(owner, path(outsider))).status, 404);
  assert.equal((await call(owner, path(editor, null))).status, 400);
  for (const heir of [editor, outsider, { id: crypto.randomUUID() }]) {
    for (const response of [await call(owner, path(editor, heir)), await removeWith(editor, heir, announced.token)]) {
      assert.deepEqual([response.status, response.data.code], [409, 'departure_heir_unavailable']);
    }
  }
  assert.equal((await removeWith(editor, reader, announced.token)).data.code, 'departure_changed', 'un aperçu ne vaut que pour la personne choisie');
  for (const body of [{ token: announced.token }, { heirId: owner.id }, { heirId: owner.id, token: announced.token, force: true }]) {
    assert.equal((await call(owner, path(editor, null), 'DELETE', body)).status, 400);
  }
  assert.equal((await call(owner, path(editor, null), 'DELETE')).data.code, 'organization_board_owner', 'sans choix, rien n’est transmis');
  sql('INSERT INTO scim_directories (id, organization_id) VALUES (?, ?) RETURNING id', 'annuaire', org.id);
  sql(`INSERT INTO scim_directory_users (user_id, directory_id, external_id, active, created_at, last_modified) VALUES (?, 'annuaire', 'luc', 0, '2026-01-01', '2026-01-01') RETURNING user_id`, reader.id);
  assert.equal((await call(owner, path(editor, reader))).data.code, 'departure_heir_unavailable', 'un compte suspendu ne reçoit rien');
  assert.equal(await status(editor, board), 200);
  assert.deepEqual(sql(roles, editor.id), [{ role: 'member' }]);
});

test('a removal hands every board over, archives included, and closes what led outside', { timeout: 30_000 }, async t => {
  const { app, owner, editor, reader, design, call, ok, create, status, read, sql, share, preview, removeWith } = await fixture(t);
  const board = await create(editor, 'Plan', design.id);
  const old = await create(editor, 'Ancien', design.id);
  const expired = await create(editor, 'Dépassé', design.id);
  for (const { id } of [old, expired]) await ok(editor, `/api/boards/${id}`, 'DELETE');
  sql('UPDATE board_archive_dates SET archived_at = ? WHERE board_id = ? RETURNING board_id', Date.now() - 91 * 86_400_000, expired.id);
  const personal = await create(editor, 'Carnet');
  const shared = await create(reader, 'Partagé');
  await share(reader, shared, editor, 'editor');
  const { token: invite } = await ok(editor, `/api/boards/${board.id}/invite`, 'POST', { role: 'viewer' }, 201);
  const { organization: elsewhere } = await ok(editor, '/api/organizations', 'POST', { name: 'Ailleurs' }, 201);
  const { space } = await ok(editor, `/api/organizations/${elsewhere.id}/spaces`, 'POST', { name: 'Autre' }, 201);
  const other = await create(editor, 'Autre espace', space.id);

  const { socket, open, next, send, fresh } = connectBoard(app.url, board.id, editor.cookie);
  await open;
  const { draftScope } = await next(({ type }) => type === 'snapshot');
  const frame = { id: crypto.randomUUID(), type: 'frame', x: 0, y: 0, w: 800, h: 600, text: 'Zone' };
  const saved = fresh(({ type }) => type === 'op');
  send({ type: 'op', draftScope, op: { id: crypto.randomUUID(), kind: 'create', object: frame } });
  await saved;
  const stage = `/api/boards/${board.id}/frame-stages/${frame.id}`;
  const { frameRevision } = await ok(editor, stage);
  await ok(editor, stage, 'PUT', { frameRevision, draftScope, expectedVersion: null, notes: ['Surprise à garder pour moi'] });

  const announced = await preview(editor, reader);
  assert.deepEqual([announced.active, announced.archived, announced.prepared], [1, 1, 1]);
  const closed = once(socket, 'close');
  assert.equal((await removeWith(editor, reader, announced.token)).status, 200);
  await closed;
  assert.equal((await removeWith(editor, reader, announced.token)).data.code, 'departure_changed', 'un second retrait ne fait rien');

  assert.deepEqual(await Promise.all([board, shared, personal, other].map(item => status(editor, item))), [404, 200, 200, 200]);
  assert.deepEqual([(await read(reader, board)).role, await status(owner, board)], ['owner', 404], 'seule la personne choisie reçoit l’accès');
  assert.doesNotMatch(JSON.stringify(await ok(reader, stage)), /Surprise/u, 'les préparations privées ne se transmettent pas');
  assert.equal(sql("SELECT 1 FROM board_frame_stages WHERE notes LIKE '%Surprise%'").length, 0);
  assert.equal((await call(owner, '/api/invites/redeem', 'POST', { token: invite })).status, 404);
  assert.deepEqual((await ok(editor, '/api/boards/archived')).boards, []);
  assert.deepEqual((await ok(reader, '/api/boards/archived')).boards.map(({ id }) => id), [old.id]);
  assert.equal((await call(editor, `/api/boards/${old.id}/restore`, 'POST', {})).status, 404);
  await ok(reader, `/api/boards/${old.id}/restore`, 'POST', {});
  assert.equal((await read(reader, old)).role, 'owner');
  assert.deepEqual(sql('SELECT owner_id FROM boards WHERE id = ?', expired.id), [{ owner_id: editor.id }], 'l’archive au délai dépassé attend sa purge');

  const { events } = await ok(owner, `/api/organizations/${design.organizationId}/audit`);
  const transfers = events.filter(({ type }) => type === 'board.ownership.transferred');
  assert.deepEqual(transfers.map(({ actorId, subjectId, previousOwnerId }) => [actorId, subjectId, previousOwnerId]), Array(2).fill([owner.id, reader.id, editor.id]));
  const removed = events.find(({ type }) => type === 'organization.member.removed');
  assert.deepEqual([removed.actorId, removed.subjectId, removed.createdAt], [owner.id, editor.id, transfers[0].createdAt]);
  assert.deepEqual(sql('PRAGMA foreign_key_check'), []);
});

test('two hundred boards change hands together, or none does', { timeout: 60_000 }, async t => {
  const { owner, editor, org, ok, create, sql, preview, removeWith } = await fixture(t);
  let last;
  for (let index = 0; index < 4; index++) {
    const { space } = await ok(owner, `/api/organizations/${org.id}/spaces`, 'POST', { name: `Salon ${index}` }, 201);
    await ok(owner, `/api/spaces/${space.id}/members/${editor.id}`, 'PUT', { role: 'editor' });
    for (let board = 0; board < 50; board++) last = await create(editor, `Tableau ${board}`, space.id);
  }
  const owned = () => sql('SELECT count(*) AS total FROM boards WHERE owner_id = ?', editor.id)[0].total;
  const stale = await preview(editor);
  assert.equal(stale.active, 200);
  sql(`CREATE TRIGGER halfway BEFORE INSERT ON board_ownership_transfers WHEN NEW.board_id = '${last.id}' BEGIN SELECT RAISE(ABORT, 'panne'); END`);
  assert.equal((await removeWith(editor, owner, stale.token)).status, 500);
  assert.deepEqual([owned(), sql(roles, editor.id)], [200, [{ role: 'member' }]]);
  assert.equal(sql("SELECT 1 FROM organization_audit WHERE type IN ('board.ownership.transferred', 'organization.member.removed')").length, 0);
  sql('DROP TRIGGER halfway');
  const personal = await create(editor, 'Carnet');
  assert.equal((await removeWith(editor, owner, stale.token)).status, 200, 'un tableau personnel ne change pas ce qui est annoncé');
  assert.deepEqual(sql('SELECT id FROM boards WHERE owner_id = ?', editor.id), [{ id: personal.id }]);
});

test('a board created after the preview, or two removals at once, are never handed over by surprise', { timeout: 30_000 }, async t => {
  const { owner, editor, design, create, status, preview, removeWith } = await fixture(t);
  const announced = await preview(editor);
  const late = await create(editor, 'Arrivé entre-temps', design.id);
  assert.equal((await removeWith(editor, owner, announced.token)).data.code, 'departure_changed');
  assert.equal(await status(editor, late), 200);
  const { token } = await preview(editor);
  const answers = await Promise.all([removeWith(editor, owner, token), removeWith(editor, owner, token)]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 409]);
});

test('someone who keeps changing their boards cannot stop their own removal', { timeout: 30_000 }, async t => {
  const { owner, editor, reader, design, call, create, status, sql, path, preview, removeWith } = await fixture(t);
  const boards = [await create(editor, 'Premier', design.id)];
  const whole = (user, heir, token, extra) => call(owner, path(user, null), 'DELETE', { heirId: heir.id, token, whole: true, ...extra });
  const first = await preview(editor);
  boards.push(await create(editor, 'Deuxième', design.id));
  assert.equal((await removeWith(editor, owner, first.token)).data.code, 'departure_changed');
  const second = await preview(editor);
  boards.push(await create(editor, 'Troisième', design.id));
  // Chaque reçu a son usage, et ne vaut que pour la personne et le destinataire annoncés.
  assert.equal((await removeWith(editor, owner, second.wholeToken)).data.code, 'departure_changed');
  assert.equal((await whole(editor, owner, second.token)).data.code, 'departure_changed');
  assert.equal((await whole(editor, reader, second.wholeToken)).data.code, 'departure_changed');
  assert.equal((await whole(reader, owner, second.wholeToken)).data.code, 'departure_changed');
  assert.equal((await whole(editor, owner, second.wholeToken, { whole: 'oui' })).status, 400);
  assert.deepEqual(sql(roles, editor.id), [{ role: 'member' }]);
  assert.equal((await whole(editor, owner, second.wholeToken)).status, 200);
  for (const board of boards) assert.deepEqual([await status(owner, board), await status(editor, board)], [200, 404]);
});

test('the preview of a removal never tells how many private notes someone has waiting', { timeout: 30_000 }, async t => {
  const { editor, reader, design, create, sql, preview, removeWith } = await fixture(t);
  const board = await create(editor, 'Plan', design.id);
  sql(`INSERT INTO private_workshop_rounds VALUES ('manche', ?, ?, 1, 0, 1, '2026-01-01T00:00:00.000Z') RETURNING id`, board.id, editor.id);
  const seen = async user => { const { token, wholeToken, expiresAt, ...counts } = await preview(user, user === editor ? reader : editor); return { token, counts }; };
  const before = [await seen(editor), await seen(reader)];
  for (const [user, id] of [[editor, 'a'], [reader, 'b'], [reader, 'c']]) {
    sql(`INSERT INTO private_workshop_notes (round_id, user_id, id, status, text, x, y) VALUES ('manche', ?, ?, 'pending', 'Brouillon', 0, 0) RETURNING id`, user.id, id);
  }
  // Relu à chaque contour qui apparaît, un nombre dirait à qui il est.
  assert.deepEqual([(await seen(editor)).counts, (await seen(reader)).counts], before.map(({ counts }) => counts));
  assert.equal((await removeWith(reader, editor, before[1].token)).status, 200, 'un refus du reçu dirait qu’une note est née');
  assert.equal(sql(`SELECT 1 FROM private_workshop_notes WHERE user_id = ? AND text IS NOT NULL`, reader.id).length, 0, 'le retrait efface toujours ses notes');
});
