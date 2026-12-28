import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { account, connectBoard, request, startServer, temporaryDatabase, outsideRoom } from './support.mjs';

const startTime = Date.UTC(2027, 3, 10, 12, 13, 14, 567);
const windowMs = 90 * 24 * 60 * 60 * 1000;
const pathOf = (id) => `/api/boards/${id}`;
const archivePath = '/api/boards/archived';

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  const connections = [];
  let time = startTime;
  const options = { archiveOptions: { now: () => time } };
  let app = await startServer(database.path, options);
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    for (const db of connections) db.close();
    await database.close();
  });
  const [admin, owner, editor, viewer] = await Promise.all(['Nadia', 'Aurélie', 'Malik', 'Lou'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });

  async function create(user, name, spaceId) {
    const result = await call(user, '/api/boards', 'POST', { name, spaceId });
    assert.equal(result.status, 201);
    return result.data.board;
  }

  async function organization() {
    const { data: { organization: org }, status } = await call(admin, '/api/organizations', 'POST', { name: 'Équipe confidentielle' });
    assert.equal(status, 201);
    const path = `/api/organizations/${org.id}`;
    const join = async (user) => {
      const invite = await call(admin, `${path}/invites`, 'POST');
      assert.equal(invite.status, 201);
      assert.equal((await call(user, '/api/organization-invites/redeem', 'POST', { token: invite.data.token })).status, 200);
    };
    for (const user of [owner, editor, viewer]) await join(user);
    const result = await call(admin, `${path}/spaces`, 'POST', { name: 'Salle confidentielle' });
    assert.equal(result.status, 201);
    const space = outsideRoom(database.path)(result.data.space);
    const roster = (user, role) => call(admin, `/api/spaces/${space.id}/members/${user.id}`, 'PUT', { role });
    assert.equal((await roster(owner, 'editor')).status, 200);
    assert.equal((await roster(editor, 'commenter')).status, 200);
    return { org, path, join, space, roster };
  }

  async function open(board, user) {
    const socket = connectBoard(app.url, board.id, user.cookie);
    sockets.push(socket);
    await socket.open;
    const snapshot = await socket.next(message => message.type === 'snapshot');
    return { socket, snapshot };
  }

  return {
    admin, owner, editor, viewer, create, organization, open, call,
    advance(ms) { time += ms; },
    database() {
      const db = new DatabaseSync(database.path);
      connections.push(db);
      return db;
    },
    async emulateLegacyArchive(boardId) {
      await app.close();
      const db = new DatabaseSync(database.path);
      try {
        db.exec('DROP TABLE board_archive_dates;');
        db.prepare('UPDATE boards SET updated_at = ? WHERE id = ?').run('inconnue', boardId);
      } finally { db.close(); }
      app = await startServer(database.path, options);
    },
  };
}

function sticky(text) {
  return { id: randomUUID(), type: 'sticky', x: 0, y: 10, w: 100, h: 100, text };
}

async function write(socket, input) {
  const op = { id: randomUUID(), ...input };
  socket.send({ type: 'op', op });
  return socket.next(message => message.type === 'op' && message.op.id === op.id);
}

function legacyInvitation(db, boardId, token) {
  const hash = createHash('sha256').update(token).digest('hex');
  db.prepare('INSERT INTO board_invites (token_hash, board_id, role, expires_at) VALUES (?, ?, ?, ?)')
    .run(hash, boardId, 'viewer', Date.now() + 60 * 60 * 1000);
}

test('only the original owner recovers the same board privately with fresh rights and complete visible content', { timeout: 15_000 }, async (t) => {
  const { admin, owner, editor, viewer, create, organization, open, call, database, advance } = await fixture(t);
  const { org, path: orgPath, space, roster } = await organization();
  const board = await create(owner, 'Tableau Étoile', space.id);
  const path = pathOf(board.id);
  assert.equal((await call(owner, `${path}/share`, 'POST', { email: viewer.email, role: 'viewer' })).status, 200);
  const [author, guest] = await Promise.all([open(board, owner), open(board, viewer)]);
  const object = sticky('Amarante visible');
  const gone = sticky('Luciole retirée');
  await write(author.socket, { kind: 'create', object });
  await write(author.socket, { kind: 'create', object: gone });
  await write(author.socket, { kind: 'delete', objectId: gone.id });

  const kept = (await call(editor, `${path}/comments`, 'POST', { text: 'Lanterne dans le commentaire', mentions: [owner.id] })).data.comment;
  assert.ok(kept);
  const removed = (await call(owner, `${path}/comments`, 'POST', { text: 'Chardon effacé' })).data.comment;
  assert.equal((await call(owner, `${path}/comments/${removed.id}?expectedVersion=0`, 'DELETE')).status, 200);
  assert.equal((await call(owner, `${path}/comment-follows/${kept.id}`, 'PUT')).status, 200);
  assert.equal((await call(owner, '/api/notifications')).data.unreadCount, 1);
  const started = await call(owner, `${path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  const { round } = started.data;
  assert.equal((await call(owner, `${path}/private-workshop`, 'POST', {
    action: 'save-note', roundId: round.id, noteId: 'secret-note', text: 'Orchidée secrète', x: 1, y: 3,
  })).status, 200);
  const version = (await call(owner, `${path}/versions`, 'POST', { name: 'Version conservée' })).data.version;
  assert.ok(version);
  const oldInvite = (await call(owner, `${path}/invite`, 'POST', { role: 'viewer' })).data.token;
  assert.ok(oldInvite);
  const before = (await call(owner, path)).data;
  const search = async (user, query) => (await call(user, '/api/search', 'POST', { query })).data.results;
  assert.equal((await search(owner, 'amarante'))[0].sourceId, object.id);
  assert.equal((await search(viewer, 'lanterne'))[0].sourceId, kept.id);

  const closed = [author, guest].map(({ socket }) => once(socket.socket, 'close'));
  assert.equal((await call(owner, path, 'DELETE')).status, 200);
  for (const event of await Promise.all(closed)) assert.equal(event[0], 1008);
  assert.equal((await call(owner, path)).status, 404);
  assert.deepEqual(await search(owner, 'amarante'), []);
  assert.deepEqual((await call(owner, archivePath)).data, {
    boards: [{ id: board.id, name: board.name, archivedAt: new Date(startTime).toISOString(), space: { id: space.id, name: space.name } }], nextCursor: null,
  });
  assert.equal((await call(null, archivePath)).status, 401);
  for (const nonowner of [editor, viewer, admin]) {
    assert.deepEqual((await call(nonowner, archivePath)).data, { boards: [], nextCursor: null });
    const denied = await call(nonowner, `${path}/restore`, 'POST');
    assert.equal(denied.status, 404);
    assert.equal(denied.data.code, 'board_not_found');
  }

  const sql = database();
  assert.equal(sql.prepare('SELECT count(*) AS count FROM board_invites WHERE board_id = ?').get(board.id).count, 0);
  legacyInvitation(sql, board.id, oldInvite);
  advance(1000);
  assert.equal((await call(owner, `${path}/restore`, 'POST', { spaceId: space.id })).status, 400);
  const responses = await Promise.all([call(owner, `${path}/restore`, 'POST'), call(owner, `${path}/restore`, 'POST', {})]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 404]);
  const restored = responses.find(response => response.status === 200).data.board;
  assert.deepEqual(restored, {
    id: board.id, name: board.name, role: 'owner', ownerId: owner.id, organizationId: org.id,
    description: null, status: null,
    createdAt: board.createdAt, updatedAt: new Date(startTime + 1000).toISOString(), thumbnailColor: board.thumbnailColor,
  });
  const recovered = (await call(owner, path)).data;
  assert.equal(recovered.revision, before.revision);
  assert.deepEqual(recovered.objects, before.objects);
  assert.deepEqual(recovered.comments, before.comments);
  assert.deepEqual(recovered.members.map(member => member.userId), [owner.id]);
  assert.notEqual(recovered.draftScope, before.draftScope);
  assert.equal(recovered.privateRoundActive, false);
  assert.deepEqual((await call(owner, `${path}/versions`)).data.versions, [version]);
  assert.deepEqual((await call(owner, `${path}/comment-follows`)).data.commentIds, []);
  assert.deepEqual((await call(owner, '/api/notifications')).data.notifications, []);
  assert.deepEqual((await call(owner, archivePath)).data.boards, []);
  assert.deepEqual((await call(owner, `${path}/versions/${version.id}`)).data.objects, [object]);

  assert.equal((await call(viewer, '/api/invites/redeem', 'POST', { token: oldInvite })).status, 404);
  assert.equal((await roster(editor, 'editor')).status, 200);
  for (const former of [editor, viewer, admin]) {
    assert.equal((await call(former, path)).status, 404);
    assert.deepEqual(await search(former, 'amarante'), []);
  }
  for (const [word, id] of [['étoile', board.id], ['amarante', object.id], ['lanterne', kept.id]]) {
    assert.equal((await search(owner, word))[0].sourceId, id);
  }
  for (const word of ['luciole', 'chardon', 'orchidée']) assert.deepEqual(await search(owner, word), []);

  const reopened = await open(board, owner);
  assert.equal(reopened.snapshot.draftScope, recovered.draftScope);
  reopened.socket.send({ type: 'op', draftScope: before.draftScope, op: { id: 'stale', kind: 'update', objectId: object.id, patch: { x: 201 } } });
  assert.equal((await reopened.socket.next(message => message.type === 'error' && message.opId === 'stale')).code, 'write_scope_changed');
  const audit = (await call(admin, `${orgPath}/audit`)).data.events.filter(event => event.type === 'board.restored');
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actorId, owner.id);
  assert.deepEqual([audit[0].boardId, audit[0].boardWithheld], [null, true], 'the administrator does not open this board');
  assert.equal(audit[0].spaceId, null);
  assert.ok(!JSON.stringify(audit).includes(board.name));
  const fresh = await call(owner, `${path}/invite`, 'POST', { role: 'viewer' });
  assert.equal(fresh.status, 201);
  assert.equal((await call(viewer, '/api/invites/redeem', 'POST', { token: fresh.data.token })).data.board.role, 'viewer');
});

test('legacy archive dates are migrated once and keyset pages remain scoped through removal and the exact 90-day boundary', { timeout: 15_000 }, async (t) => {
  const { owner, editor, create, call, advance, emulateLegacyArchive, database } = await fixture(t);
  const oldest = await create(owner, 'Limite de conservation');
  const malformed = await create(owner, 'Date dégradée');
  const foreign = await create(editor, 'Archive étrangère');
  for (const [user, board] of [[owner, oldest], [owner, malformed], [editor, foreign]]) {
    assert.equal((await call(user, pathOf(board.id), 'DELETE')).status, 200);
  }
  advance(500);
  const tied = [await create(owner, 'Archive A'), await create(owner, 'Archive B')];
  for (const board of tied) assert.equal((await call(owner, pathOf(board.id), 'DELETE')).status, 200);
  tied.sort((a, b) => (a.id < b.id ? 1 : -1));
  await emulateLegacyArchive(malformed.id);
  advance(windowMs - 501);
  for (const query of ['?limit=0', '?limit=51', '?cursor=!']) assert.equal((await call(owner, archivePath + query)).status, 400);
  const first = (await call(owner, `${archivePath}?limit=1`)).data;
  assert.deepEqual(first.boards, [{ id: tied[0].id, name: tied[0].name, archivedAt: new Date(startTime + 500).toISOString() }]);
  assert.ok(first.nextCursor);
  assert.equal((await call(owner, `${pathOf(tied[0].id)}/restore`, 'POST')).status, 200);
  const follow = (await call(owner, `${archivePath}?limit=1&cursor=${first.nextCursor}`)).data;
  assert.equal(follow.boards[0].id, tied[1].id);
  const last = (await call(owner, `${archivePath}?limit=1&cursor=${follow.nextCursor}`)).data;
  assert.deepEqual(last, { boards: [{ id: oldest.id, name: oldest.name, archivedAt: new Date(startTime).toISOString() }], nextCursor: null });
  assert.equal((await call(owner, `${pathOf(foreign.id)}/restore`, 'POST')).status, 404);
  assert.equal((await call(owner, `${pathOf(malformed.id)}/restore`, 'POST')).status, 404);

  advance(1);
  assert.equal((await call(owner, `${pathOf(oldest.id)}/restore`, 'POST')).status, 404);
  assert.deepEqual((await call(owner, archivePath)).data.boards.map(board => board.id), [tied[1].id]);
  const db = database();
  assert.equal(db.prepare('SELECT archived FROM boards WHERE id = ?').get(oldest.id).archived, 1);
  assert.equal(db.prepare('SELECT archived_at FROM board_archive_dates WHERE board_id = ?').get(oldest.id).archived_at, startTime);
  assert.equal(db.prepare('SELECT archived FROM boards WHERE id = ?').get(malformed.id).archived, 1);
});

test('organization membership and active-board capacity apply to recovery and reindex or audit failure rolls back the whole restore', { timeout: 15_000 }, async (t) => {
  const { admin, owner, editor, viewer, create, organization, open, call, database } = await fixture(t);
  const { org, path: orgPath, join, space } = await organization();
  const board = await create(owner, 'Restauration atomique', space.id);
  const path = pathOf(board.id);
  assert.equal((await call(owner, `${path}/share`, 'POST', { email: viewer.email, role: 'viewer' })).status, 200);
  const { socket } = await open(board, owner);
  const object = sticky('Quartz public');
  await write(socket, { kind: 'create', object });
  assert.equal((await call(owner, path, 'DELETE')).status, 200);
  const removal = await call(admin, `${orgPath}/members/${owner.id}`, 'DELETE');
  assert.deepEqual([removal.status, removal.data.code], [409, 'organization_board_owner'], 'une archive récupérable ne reste pas sans personne pour la restaurer');
  assert.equal((await call(owner, archivePath)).data.boards[0].id, board.id);
  database().prepare('DELETE FROM organization_members WHERE organization_id = ? AND user_id = ?').run(org.id, owner.id);
  assert.deepEqual((await call(owner, archivePath)).data.boards, []);
  assert.equal((await call(owner, `${path}/restore`, 'POST')).status, 404);
  await join(owner);
  assert.equal((await call(owner, archivePath)).data.boards[0].id, board.id);

  const db = database();
  const addBoard = db.prepare('INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color) VALUES (?, ?, ?, ?, ?, ?)');
  const link = db.prepare('INSERT INTO organization_boards (board_id, organization_id) VALUES (?, ?)');
  const addOwner = db.prepare("INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, 'owner')");
  const synthetic = Array.from({ length: 200 }, () => randomUUID());
  const stamp = new Date(startTime).toISOString();
  db.exec('BEGIN IMMEDIATE');
  for (const id of synthetic) {
    addBoard.run(id, 'Tableau de quota', admin.id, stamp, stamp, '#eeeeee');
    link.run(id, org.id);
    addOwner.run(id, admin.id);
  }
  db.exec('COMMIT');
  const full = await call(owner, `${path}/restore`, 'POST');
  assert.equal(full.status, 409);
  assert.equal(full.data.code, 'organization_limit');
  assert.equal((await call(admin, pathOf(synthetic[0]), 'DELETE')).status, 200);

  const oldToken = randomUUID().replaceAll('-', '').repeat(2);
  legacyInvitation(db, board.id, oldToken);
  const assertArchived = async () => {
    assert.equal((await call(owner, path)).status, 404);
    assert.equal(db.prepare('SELECT archived FROM boards WHERE id = ?').get(board.id).archived, 1);
    assert.equal(db.prepare('SELECT space_id FROM organization_boards WHERE board_id = ?').get(board.id).space_id, space.id);
    assert.equal(db.prepare('SELECT count(*) AS count FROM organization_board_grants WHERE board_id = ?').get(board.id).count, 1);
    assert.equal(db.prepare('SELECT count(*) AS count FROM board_members WHERE board_id = ?').get(board.id).count, 3);
    for (const [table, count] of [['board_draft_scopes', 0], ['board_invites', 1], ['library_search_documents', 0], ['board_archive_dates', 1]]) {
      assert.equal(db.prepare(`SELECT count(*) AS count FROM ${table} WHERE board_id = ?`).get(board.id).count, count);
    }
  };
  db.exec(`CREATE TRIGGER fail_archive_index_fixture BEFORE INSERT ON library_search_documents WHEN NEW.kind = 'object'
    BEGIN SELECT RAISE(ABORT, 'Synthetic archive search failure'); END;`);
  assert.equal((await call(owner, `${path}/restore`, 'POST')).status, 500);
  await assertArchived();
  db.exec('DROP TRIGGER fail_archive_index_fixture;');

  db.exec(`CREATE TRIGGER fail_archive_audit_fixture BEFORE INSERT ON organization_audit WHEN NEW.type = 'board.restored'
    BEGIN SELECT RAISE(ABORT, 'Synthetic archive audit failure'); END;`);
  assert.equal((await call(owner, `${path}/restore`, 'POST')).status, 500);
  await assertArchived();
  db.exec('DROP TRIGGER fail_archive_audit_fixture;');
  assert.equal((await call(owner, `${path}/restore`, 'POST')).status, 200);
  assert.equal((await call(editor, path)).status, 404);
  assert.equal((await call(viewer, '/api/invites/redeem', 'POST', { token: oldToken })).status, 404);
  const after = await call(owner, '/api/search', 'POST', { query: 'quartz' });
  assert.equal(after.data.results[0].sourceId, object.id);
});
