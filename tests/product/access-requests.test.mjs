import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const options = { secureCookies: true };
  let app = await startServer(database.path, options);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, member, applicant, other] = await Promise.all([
    account(app.url, 'Nour'), account(app.url, 'Luc'), account(app.url, 'Camille'), account(app.url, 'Robin'),
  ]);
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });
  const createBoard = async (user, name) => (await call(user, '/api/boards', 'POST', { name })).data.board;
  const board = await createBoard(owner, 'Plan de travail');
  const boardPath = `/api/boards/${board.id}`;
  const endpoint = `${boardPath}/access-requests`;
  const invite = async (user, role) => {
    const { data } = await call(owner, `${boardPath}/invite`, 'POST', { role });
    assert.equal((await call(user, '/api/invites/redeem', 'POST', { token: data.token })).status, 200);
  };

  await invite(member, 'viewer');
  return {
    database, owner, member, applicant, other, board, boardPath, endpoint, call, createBoard, invite,
    submit: (user, role) => call(user, endpoint, 'POST', { role }),
    socket: (user, id = board.id) => connectBoard(app.url, id, user.cookie),
    async restart() { await app.close(); app = await startServer(database.path, options); },
  };
}

const accepted = { status: 202, data: { ok: true }, cookie: undefined };

test('request submission hides board state and can only be reviewed by its owner', { timeout: 15_000 }, async (t) => {
  const { owner, member, applicant, other, boardPath, endpoint, call, createBoard, submit, socket } = await fixture(t);
  const archived = await createBoard(owner, 'Archives');
  const personal = await createBoard(applicant, 'Personnel');
  await call(owner, `/api/boards/${archived.id}`, 'DELETE');

  assert.equal((await submit(null, 'viewer')).status, 401);
  assert.equal((await submit(applicant, 'owner')).status, 400);
  assert.equal((await call(applicant, boardPath)).status, 404);
  assert.equal((await call(applicant, endpoint)).status, 404);
  assert.equal((await call(member, endpoint)).status, 403);
  assert.equal((await call(owner, `${boardPath}/share`, 'POST', { email: applicant.email, role: 'viewer' })).status, 403);

  const ownerLive = socket(owner);
  const applicantLive = socket(applicant, personal.id);
  t.after(async () => { await ownerLive.close(); await applicantLive.close(); });
  await Promise.all([ownerLive.open, applicantLive.open]);
  const ownFrames = [];
  applicantLive.socket.on('message', (raw) => ownFrames.push(JSON.parse(raw.toString())));
  assert.deepEqual(await call(applicant, `/api/boards/${randomUUID()}/access-requests`, 'POST', { role: 'viewer' }), accepted);
  assert.deepEqual(await call(applicant, `/api/boards/${archived.id}/access-requests`, 'POST', { role: 'viewer' }), accepted);
  assert.deepEqual(await submit(applicant, 'viewer'), accepted);
  assert.deepEqual(await ownerLive.next(({ type }) => type === 'access-requests-changed'), { type: 'access-requests-changed' });
  assert.deepEqual(await submit(applicant, 'viewer'), accepted);
  assert.deepEqual(await submit(applicant, 'commenter'), accepted);
  assert.deepEqual(await submit(applicant, 'viewer'), accepted);
  assert.deepEqual(await submit(member, 'viewer'), accepted);
  assert.equal(ownFrames.filter(({ type }) => type === 'access-requests-changed').length, 0);
  const { requests } = (await call(owner, endpoint)).data;
  assert.equal(requests.length, 1);
  const [pending] = requests;
  assert.deepEqual(pending, {
    id: pending.id, requestedRole: 'commenter', currentRole: null,
    requester: { userId: applicant.id, name: applicant.name, email: applicant.email },
    createdAt: pending.createdAt,
  });
  const decision = `${endpoint}/${pending.id}`;
  assert.equal((await call(member, decision, 'PATCH', { action: 'approve', role: 'viewer' })).status, 403);
  assert.equal((await call(applicant, decision, 'PATCH', { action: 'approve', role: 'viewer' })).status, 404);
  assert.equal((await call(owner, decision, 'PATCH', { action: 'approve', role: 'editor' })).status, 400);
  const unrelated = await createBoard(other, 'Autre tableau');
  assert.equal((await call(other, `/api/boards/${unrelated.id}/access-requests/${pending.id}`, 'PATCH', { action: 'dismiss' })).status, 404);

  assert.equal((await call(owner, decision, 'PATCH', { action: 'approve', role: 'viewer' })).status, 200);
  assert.deepEqual(await applicantLive.next(({ type }) => type === 'access-requests-changed'), { type: 'access-requests-changed' });
  assert.equal((await call(applicant, boardPath)).data.board.role, 'viewer');
  assert.equal((await call(owner, decision, 'PATCH', { action: 'dismiss' })).data.code, 'access_request_closed');
  assert.deepEqual((await call(owner, endpoint)).data.requests, []);
});

test('approval survives restart, emits new live rights and commits atomically with the draft scope', { timeout: 15_000 }, async (t) => {
  const { database, owner, member, endpoint, boardPath, call, submit, socket, restart } = await fixture(t);
  assert.deepEqual(await submit(member, 'editor'), accepted);
  await restart();
  const [pending] = (await call(owner, endpoint)).data.requests;
  assert.equal(pending.currentRole, 'viewer');
  const live = socket(member);
  t.after(() => live.close());
  await live.open;
  const initial = await live.next(({ type }) => type === 'snapshot');
  assert.equal(initial.draftScope, undefined);

  const decide = () => call(owner, `${endpoint}/${pending.id}`, 'PATCH', { action: 'approve', role: 'editor' });
  const db = new DatabaseSync(database.path);
  try {
    db.exec(`CREATE TRIGGER test_access_scope_failure BEFORE INSERT ON board_draft_scopes
      BEGIN SELECT RAISE(ABORT, 'synthetic edit scope failure'); END;`);
    assert.equal((await decide()).status, 500);
    assert.equal((await call(member, boardPath)).data.board.role, 'viewer');
    assert.equal((await call(owner, endpoint)).data.requests[0].id, pending.id);
    db.exec('DROP TRIGGER test_access_scope_failure;');
  } finally {
    db.close();
  }

  assert.equal((await decide()).status, 200);
  const changed = await live.next(({ type, draftScope }) => type === 'members' && typeof draftScope === 'string');
  assert.equal(changed.members.find(({ userId }) => userId === member.id).role, 'editor');
  assert.deepEqual((await call(owner, endpoint)).data.requests, []);
  await restart();
  const restored = (await call(member, boardPath)).data;
  assert.equal(restored.board.role, 'editor');
  assert.equal(restored.draftScope, changed.draftScope);
});

test('lesser approval preserves existing rights and decisions cannot revive through re-request or revoke', { timeout: 15_000 }, async (t) => {
  const { owner, member, applicant, endpoint, boardPath, call, submit, invite } = await fixture(t);
  await invite(member, 'commenter');
  assert.deepEqual(await submit(member, 'editor'), accepted);
  const [upgrade] = (await call(owner, endpoint)).data.requests;
  assert.equal((await call(owner, `${endpoint}/${upgrade.id}`, 'PATCH', { action: 'approve', role: 'viewer' })).status, 200);
  assert.equal((await call(member, boardPath)).data.board.role, 'commenter');
  assert.deepEqual(await submit(member, 'editor'), accepted);
  assert.deepEqual((await call(owner, endpoint)).data.requests, []);

  assert.deepEqual(await submit(applicant, 'editor'), accepted);
  const [pending] = (await call(owner, endpoint)).data.requests;
  assert.equal((await call(owner, `${endpoint}/${pending.id}`, 'PATCH', { action: 'dismiss' })).status, 200);
  assert.deepEqual(await submit(applicant, 'editor'), accepted);
  assert.equal((await call(applicant, boardPath)).status, 404);
  assert.deepEqual((await call(owner, endpoint)).data.requests, []);
  await invite(applicant, 'editor');
  assert.equal((await call(applicant, boardPath)).data.board.role, 'editor');
  assert.equal((await call(owner, `${boardPath}/share?email=${encodeURIComponent(applicant.email)}`, 'DELETE')).status, 200);
  assert.equal((await call(owner, `${endpoint}/${pending.id}`, 'PATCH', { action: 'approve', role: 'editor' })).status, 409);
  assert.equal((await call(applicant, boardPath)).status, 404);
});

test('a fully granted request allows an immediate upgrade while a partial grant keeps the cooldown', { timeout: 15_000 }, async (t) => {
  const { owner, applicant, other, endpoint, boardPath, call, submit } = await fixture(t);
  const pending = async () => (await call(owner, endpoint)).data.requests;
  const approve = (id, role) => call(owner, `${endpoint}/${id}`, 'PATCH', { action: 'approve', role });

  assert.deepEqual(await submit(applicant, 'viewer'), accepted);
  const [first] = await pending();
  assert.equal((await approve(first.id, 'viewer')).status, 200);
  assert.deepEqual(await submit(applicant, 'viewer'), accepted);
  assert.deepEqual(await pending(), []);
  assert.deepEqual(await submit(applicant, 'editor'), accepted);
  const [upgrade] = await pending();
  assert.notEqual(upgrade.id, first.id);
  assert.equal(upgrade.currentRole, 'viewer');
  assert.equal(upgrade.requestedRole, 'editor');
  assert.equal((await approve(upgrade.id, 'editor')).status, 200);
  assert.equal((await call(applicant, boardPath)).data.board.role, 'editor');

  assert.deepEqual(await submit(other, 'commenter'), accepted);
  const [partial] = await pending();
  assert.equal((await approve(partial.id, 'viewer')).status, 200);
  assert.deepEqual(await submit(other, 'editor'), accepted);
  assert.deepEqual(await pending(), []);
  assert.equal((await call(other, boardPath)).data.board.role, 'viewer');
});

test('the submission budget includes nonexistent targets without changing requester responses', { timeout: 15_000 }, async (t) => {
  const { owner, applicant, endpoint, call, submit, restart } = await fixture(t);
  for (let index = 0; index < 20; index += 1) {
    const missing = `/api/boards/${randomUUID()}/access-requests`;
    assert.deepEqual(await call(applicant, missing, 'POST', { role: 'viewer' }), accepted);
  }
  await restart();
  assert.deepEqual(await submit(applicant, 'editor'), accepted);
  assert.deepEqual((await call(owner, endpoint)).data.requests, []);
});

test('expired requests cannot grant access and archival purges pending decisions', { timeout: 15_000 }, async (t) => {
  const { database, owner, applicant, endpoint, boardPath, call, submit } = await fixture(t);
  assert.deepEqual(await submit(applicant, 'viewer'), accepted);
  const [old] = (await call(owner, endpoint)).data.requests;
  const db = new DatabaseSync(database.path);
  try {
    db.prepare('UPDATE board_access_requests SET expires_at = ? WHERE id = ?').run(Date.now() - 1, old.id);
    assert.deepEqual((await call(owner, endpoint)).data.requests, []);
    const expired = await call(owner, `${endpoint}/${old.id}`, 'PATCH', { action: 'approve', role: 'viewer' });
    assert.equal(expired.data.code, 'access_request_closed');
    assert.equal((await call(applicant, boardPath)).status, 404);

    assert.deepEqual(await submit(applicant, 'viewer'), accepted);
    const [renewed] = (await call(owner, endpoint)).data.requests;
    assert.notEqual(renewed.id, old.id);
    assert.equal((await call(owner, boardPath, 'DELETE')).status, 200);
    assert.equal(db.prepare('SELECT count(*) AS count FROM board_access_requests').get().count, 0);
    assert.deepEqual(await submit(applicant, 'viewer'), accepted);
    assert.equal((await call(owner, endpoint)).status, 404);
  } finally {
    db.close();
  }
});
