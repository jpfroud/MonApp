import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase, outsideRoom } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const options = { secureCookies: true };
  let app = await startServer(database.path, options);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, reader, third] = await Promise.all([
    account(app.url, 'Nour'), account(app.url, 'Luc'), account(app.url, 'Camille'),
  ]);
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const invite = async (user, boardPath, role) => (await call(user, `${boardPath}/invite`, 'POST', { role })).data.token;
  const redeem = (user, token) => call(user, '/api/invites/redeem', 'POST', { token });
  const create = async (user, spaceId) => (await call(user, '/api/boards', 'POST', { name: 'Plan de travail', spaceId })).data.board;
  return {
    database, owner, reader, third, call, invite, redeem, create,
    socket: (user, boardId) => connectBoard(app.url, boardId, user.cookie),
    async restart() { await app.close(); app = await startServer(database.path, options); },
  };
}

test('transfer atomically changes ownership, keeps editor continuity and rotates board invitations', { timeout: 15_000 }, async (t) => {
  const { database, owner, reader, third, call, invite, redeem, create, socket, restart } = await fixture(t);
  const board = await create(owner);
  const path = `/api/boards/${board.id}`;
  const transfer = (actor, userId) => call(actor, `${path}/ownership`, 'POST', { userId });
  assert.equal((await redeem(reader, await invite(owner, path, 'viewer'))).status, 200);
  assert.equal((await transfer(reader, reader.id)).status, 403);
  assert.equal((await transfer(owner, third.id)).data.code, 'board_member_not_found');
  const possibleInvite = await invite(owner, path, 'viewer');
  assert.equal((await transfer(owner, owner.id)).data.board.role, 'owner');
  assert.equal((await redeem(third, possibleInvite)).status, 200);
  const expiredInvite = await invite(owner, path, 'editor');
  const version = await call(owner, `${path}/versions`, 'POST', { name: 'Provenance' });
  assert.equal(version.status, 201);

  const former = socket(owner, board.id);
  const next = socket(reader, board.id);
  const observer = socket(third, board.id);
  t.after(async () => { await former.close(); await next.close(); await observer.close(); });
  await Promise.all([former.open, next.open, observer.open]);
  const before = await former.next(({ type }) => type === 'snapshot');
  assert.equal((await next.next(({ type }) => type === 'snapshot')).draftScope, undefined);

  const result = await transfer(owner, reader.id);
  assert.equal(result.status, 200);
  assert.equal(result.data.board.ownerId, reader.id);
  assert.equal(result.data.board.role, 'editor');
  const resultMembers = result.data.members;
  assert.deepEqual(resultMembers.filter(({ role }) => role === 'owner').map(({ userId }) => userId), [reader.id]);
  assert.equal(resultMembers.find(({ userId }) => userId === reader.id).email, '');
  assert.equal(resultMembers.find(({ userId }) => userId === owner.id).email, owner.email);
  assert.equal((await transfer(owner, reader.id)).status, 403);
  assert.equal((await call(owner, `${path}/versions`)).status, 403);
  assert.equal((await call(reader, `${path}/versions`)).data.versions[0].name, 'Provenance');
  assert.equal((await redeem(third, expiredInvite)).data.code, 'invite_unavailable');
  assert.equal((await redeem(third, await invite(reader, path, 'editor'))).data.board.role, 'editor');

  assert.equal((await former.next(({ type, board }) => type === 'snapshot' && board.role === 'editor')).draftScope, before.draftScope);
  const promoted = await next.next(({ type, board }) => type === 'snapshot' && board.role === 'owner');
  assert.ok(promoted.draftScope);
  assert.equal(promoted.board.ownerId, reader.id);
  await observer.next(({ type, members }) => type === 'members' && members.some(({ userId, role }) => userId === reader.id && role === 'owner'));
  assert.equal((await transfer(reader, reader.id)).status, 200);
  await restart();
  assert.equal((await call(owner, path)).data.draftScope, before.draftScope);
  assert.equal((await call(reader, path)).data.draftScope, promoted.draftScope);
  const db = new DatabaseSync(database.path, { readOnly: true });
  try {
    const rows = db.prepare('SELECT board_id, actor_id, target_id, created_at FROM board_ownership_transfers').all();
    assert.equal(rows.length, 1);
    assert.deepEqual({ ...rows[0] }, { board_id: board.id, actor_id: owner.id, target_id: reader.id, created_at: rows[0].created_at });
    assert.ok(Number.isFinite(Date.parse(rows[0].created_at)));
  } finally {
    db.close();
  }
});

test('a failed transfer rolls back owner, grant, audit and invitations; a committed transfer permits departure', { timeout: 15_000 }, async (t) => {
  const { database, owner: admin, reader: former, third: successor, call, invite, redeem, create } = await fixture(t);
  const org = (await call(admin, '/api/organizations', 'POST', { name: 'Équipe' })).data.organization;
  const orgPath = `/api/organizations/${org.id}`;
  for (const user of [former, successor]) {
    const invite = (await call(admin, `${orgPath}/invites`, 'POST')).data.token;
    assert.equal((await call(user, '/api/organization-invites/redeem', 'POST', { token: invite })).status, 200);
  }
  const space = outsideRoom(database.path)((await call(admin, `${orgPath}/spaces`, 'POST', { name: 'Espace' })).data.space);
  const roster = `/api/spaces/${space.id}/members`;
  await call(admin, `${roster}/${former.id}`, 'PUT', { role: 'editor' });
  await call(admin, `${roster}/${successor.id}`, 'PUT', { role: 'viewer' });
  const board = await create(former, space.id);
  const path = `/api/boards/${board.id}`;
  const transfer = (actor) => call(actor, `${path}/ownership`, 'POST', { userId: successor.id });
  const departure = () => call(admin, `${orgPath}/members/${former.id}`, 'DELETE');
  assert.equal((await transfer(admin)).status, 404);
  assert.equal((await departure()).data.code, 'organization_board_owner');
  const survivingInvite = await invite(former, path, 'viewer');

  const db = new DatabaseSync(database.path);
  try {
    db.exec(`CREATE TRIGGER test_ownership_audit_failure BEFORE INSERT ON board_ownership_transfers
      BEGIN SELECT RAISE(ABORT, 'synthetic ownership audit failure'); END;`);
    assert.equal((await transfer(former)).status, 500);
    assert.equal((await call(former, path)).data.board.role, 'owner');
    assert.equal((await call(successor, path)).data.board.role, 'viewer');
    assert.equal(db.prepare('SELECT count(*) AS count FROM board_ownership_transfers').get().count, 0);
    assert.equal(db.prepare('SELECT count(*) AS count FROM board_invites WHERE board_id = ?').get(board.id).count, 1);
    assert.equal((await redeem(successor, survivingInvite)).status, 200);
    db.exec('DROP TRIGGER test_ownership_audit_failure;');
  } finally {
    db.close();
  }

  assert.equal((await transfer(former)).status, 200);
  assert.equal((await call(admin, `${roster}/${former.id}`, 'DELETE')).status, 200);
  const afterTransfer = (await call(successor, path)).data;
  const formerMember = afterTransfer.members.find(({ userId }) => userId === former.id);
  assert.equal(formerMember.role, 'editor');
  assert.equal(formerMember.directRole, 'editor');
  assert.equal(formerMember.inheritedRole, null);
  assert.equal((await departure()).status, 200);
  assert.equal((await call(former, path)).status, 404);
  const retained = (await call(successor, path)).data;
  assert.equal(retained.board.organizationId, org.id);
  assert.equal(retained.board.spaceId, space.id);
  assert.equal(retained.board.role, 'owner');
  assert.deepEqual(retained.members.map(({ userId }) => userId), [successor.id]);
});

test('a board changes hands twenty times a day at most, each board on its own', { timeout: 30_000 }, async t => {
  const { owner, reader, call, invite, redeem, create, database } = await fixture(t);
  const [board, other] = [await create(owner), await create(owner)];
  const hand = (actor, target, { id }) => call(actor, `/api/boards/${id}/ownership`, 'POST', { userId: target.id });
  for (const { id } of [board, other]) await redeem(reader, await invite(owner, `/api/boards/${id}`, 'editor'));
  let [from, to] = [owner, reader];
  for (let index = 0; index < 20; index += 1) { assert.equal((await hand(from, to, board)).status, 200); [from, to] = [to, from]; }
  const refused = await hand(from, to, board);
  assert.deepEqual([refused.status, refused.data.code], [429, 'ownership_transfer_limited']);
  assert.equal((await hand(owner, reader, other)).status, 200);
  const db = new DatabaseSync(database.path);
  try { db.prepare('UPDATE board_ownership_transfers SET created_at = ? WHERE board_id = ?').run(new Date(Date.now() - 25 * 3_600_000).toISOString(), board.id); } finally { db.close(); }
  assert.equal((await hand(from, to, board)).status, 200, 'the next day it goes on');
});
