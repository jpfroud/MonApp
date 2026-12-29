import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase, outsideRoom } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, reader, outsider] = await Promise.all([
    account(app.url, 'Nour'), account(app.url, 'Camille'), account(app.url, 'Luc'), account(app.url, 'Robin'),
  ]);
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user?.cookie, method, body, headers });
  const org = (await call(owner, '/api/organizations', 'POST', { name: 'Atelier public de recherche' })).data.organization;
  const orgPath = `/api/organizations/${org.id}`;
  const space = outsideRoom(database.path)((await call(owner, `${orgPath}/spaces`, 'POST', { name: 'Travail confidentiel' })).data.space);
  const roster = `/api/spaces/${space.id}/members`;

  async function join(user) {
    const { status, data: { token } } = await call(owner, `${orgPath}/invites`, 'POST');
    assert.equal(status, 201);
    assert.equal((await call(user, '/api/organization-invites/redeem', 'POST', { token })).data.organization.role, 'member');
    return token;
  }

  await join(editor);
  await join(reader);

  return {
    database, owner, editor, reader, outsider, org, orgPath, space, roster, call, join,
    setRole: (user, role) => call(owner, `${roster}/${user.id}`, role ? 'PUT' : 'DELETE', role ? { role } : undefined),
    create: (user, name, spaceId) => call(user, '/api/boards', 'POST', { name, spaceId }),
    socket: (user, id) => connectBoard(app.url, id, user.cookie),
    async restart() { await app.close(); app = await startServer(database.path, { secureCookies: true }); },
  };
}

test('private space roster and board ownership stay isolated across organizations', { timeout: 15_000 }, async (t) => {
  const { owner, editor, reader, outsider, org, orgPath, space, roster, call, setRole, create, join } = await fixture(t);
  assert.deepEqual((await call(outsider, '/api/organizations')).data.organizations, []);
  assert.equal((await call(outsider, `${orgPath}/spaces`)).status, 404);
  assert.deepEqual((await call(reader, `${orgPath}/spaces`)).data.spaces, []);
  assert.equal((await call(reader, `${orgPath}/members`)).status, 403);
  assert.equal((await call(owner, `${orgPath}/spaces`)).data.spaces[0].role, null);
  assert.equal((await call(reader, roster)).status, 404);
  assert.equal((await setRole(outsider, 'editor')).status, 404);

  const secondOrg = (await call(outsider, '/api/organizations', 'POST', { name: 'Autre organisation' })).data.organization;
  assert.notEqual(secondOrg.id, org.id);
  assert.equal((await create(outsider, 'Autre', space.id)).status, 404);
  await setRole(editor, 'editor');
  await setRole(reader, 'viewer');
  assert.equal((await call(reader, roster)).status, 403);
  assert.equal((await call(editor, `${roster}/${reader.id}`, 'PUT', { role: 'editor' })).status, 403);
  assert.equal((await create(reader, 'Interdit', space.id)).status, 403);

  const { data: { board }, status } = await create(editor, 'Tableau associé', space.id);
  assert.equal(status, 201);
  assert.equal(board.organizationId, org.id);
  assert.equal(board.spaceId, space.id);
  assert.equal(board.ownerId, editor.id);
  const boardPath = `/api/boards/${board.id}`;
  assert.equal((await call(owner, boardPath)).status, 404);
  assert.equal((await call(reader, boardPath)).data.board.role, 'viewer');
  assert.equal((await call(outsider, boardPath)).status, 404);
  assert.equal((await call(outsider, `${boardPath}/access-requests`, 'POST', { role: 'editor' })).status, 202);
  assert.deepEqual((await call(editor, `${boardPath}/access-requests`)).data.requests, []);
  const v = await call(editor, `${boardPath}/invite`, 'POST', { role: 'viewer' });
  assert.equal((await call(outsider, '/api/invites/redeem', 'POST', { token: v.data.token })).status, 404);
  const organizationToken = await join(outsider);
  assert.equal((await call(outsider, '/api/organization-invites/redeem', 'POST', { token: organizationToken })).status, 404);
  assert.equal((await call(outsider, boardPath)).status, 404);
  assert.equal((await call(outsider, '/api/invites/redeem', 'POST', { token: v.data.token })).data.board.role, 'viewer');
  assert.equal((await setRole(editor, null)).status, 200);
  assert.equal((await call(editor, boardPath)).data.board.role, 'owner');
  assert.equal((await call(owner, `${orgPath}/members/${editor.id}`, 'DELETE')).data.code, 'organization_board_owner');
  assert.equal((await call(editor, boardPath, 'DELETE')).status, 200);
  const removal = `${orgPath}/members/${editor.id}`;
  assert.equal((await call(owner, removal, 'DELETE')).data.code, 'organization_board_owner', 'une archive récupérable demande aussi un destinataire');
  const pin = { 'X-Canevif-Account': owner.id };
  const { token } = (await call(owner, `${removal}?heir=${owner.id}`, 'GET', undefined, pin)).data;
  assert.equal((await call(owner, removal, 'DELETE', { heirId: owner.id, token }, pin)).status, 200);
  assert.deepEqual((await call(editor, '/api/organizations')).data.organizations, []);
});

test('effective membership preserves continuity and clears private state only at the corresponding boundary', { timeout: 15_000 }, async (t) => {
  const { owner, editor, org, space, call, setRole, create, socket, restart } = await fixture(t);
  await setRole(editor, 'editor');
  const { data: { board } } = await create(owner, 'Tableau associé', space.id);
  const path = `/api/boards/${board.id}`;
  const editorLive = socket(editor, board.id);
  t.after(() => editorLive.close());
  await editorLive.open;
  const opened = await editorLive.next(({ type }) => type === 'snapshot');
  assert.equal(opened.board.role, 'editor');
  const scope = opened.draftScope;
  assert.ok(scope);
  const memberState = async () => (await call(owner, path)).data.members.find(({ userId }) => userId === editor.id);
  assert.equal((await memberState()).inheritedRole, 'editor');

  const { token } = (await call(owner, `${path}/invite`, 'POST', { role: 'viewer' })).data;
  assert.equal((await call(editor, '/api/invites/redeem', 'POST', { token })).status, 200);
  assert.equal((await memberState()).directRole, 'viewer');
  assert.equal((await call(owner, `${path}/share?email=${encodeURIComponent(editor.email)}`, 'DELETE')).status, 200);
  assert.equal((await memberState()).directRole, null);
  assert.equal((await call(editor, path)).data.draftScope, scope);
  await call(editor, `${path}/favorite`, 'PUT');
  await call(owner, `${path}/comments`, 'POST', { text: 'À vérifier', mentions: [editor.id] });
  const workshopPath = `${path}/private-workshop`;
  const round = (await call(owner, workshopPath, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false })).data.round;
  assert.equal((await call(editor, workshopPath, 'POST', {
    action: 'save-note', roundId: round.id, noteId: 'private-draft', text: 'Contribution privée', x: 10, y: 20,
  })).status, 200);

  assert.equal((await setRole(editor, 'viewer')).status, 200);
  const downgraded = await editorLive.next(({ type, board }) => type === 'snapshot' && board.role === 'viewer');
  assert.equal(downgraded.draftScope, undefined);
  assert.deepEqual((await call(editor, workshopPath)).data.notes, []);
  assert.equal((await call(editor, '/api/notifications')).data.unreadCount, 1);
  assert.equal((await call(editor, '/api/boards')).data.boards[0].favorite, true);
  await setRole(editor, 'editor');
  const upgraded = await editorLive.next(({ type, draftScope }) => type === 'members' && draftScope && draftScope !== scope);
  assert.ok(upgraded.draftScope);
  assert.equal((await call(editor, path)).data.draftScope, upgraded.draftScope);
  const closed = once(editorLive.socket, 'close');
  await setRole(editor, null);
  assert.equal((await closed)[0], 1008);
  assert.equal((await call(editor, path)).status, 404);
  assert.equal((await call(editor, '/api/notifications')).data.unreadCount, 0);
  await setRole(editor, 'viewer');
  await restart();
  const list = (await call(editor, '/api/boards')).data.boards;
  assert.equal(list[0].organizationId, org.id);
  assert.equal(list[0].favorite, false);
  assert.equal(list[0].role, 'viewer');
  assert.deepEqual((await call(editor, workshopPath)).data.notes, []);
});

test('organization revocation and copies retain tenant boundaries without inheriting board content access', { timeout: 15_000 }, async (t) => {
  const { owner, editor, reader, org, orgPath, space, call, setRole, create } = await fixture(t);
  await setRole(reader, 'editor');
  const { data: { board } } = await create(owner, 'Original', space.id);
  const path = `/api/boards/${board.id}`;
  const version = (await call(owner, `${path}/versions`, 'POST', { name: 'Avant atelier' })).data.version;
  const copies = [
    (await call(owner, `${path}/duplicate`, 'POST', {})).data.board,
    (await call(owner, `${path}/versions/${version.id}`, 'POST', { name: 'Restauration' })).data.board,
  ];
  for (const copy of copies) {
    assert.equal(copy.organizationId, org.id);
    assert.equal(copy.spaceId, undefined);
    assert.equal((await call(reader, `/api/boards/${copy.id}`)).status, 404);
    assert.equal((await call(owner, `/api/boards/${copy.id}`)).data.members.length, 1);
  }
  const { data: { board: personal } } = await create(editor, 'Tableau personnel');
  const direct = (await call(owner, `${path}/invite`, 'POST', { role: 'viewer' })).data.token;
  await call(reader, '/api/invites/redeem', 'POST', { token: direct });
  const personalInvite = (await call(editor, `/api/boards/${personal.id}/invite`, 'POST', { role: 'viewer' })).data.token;
  await call(reader, '/api/invites/redeem', 'POST', { token: personalInvite });
  assert.equal((await call(owner, `${orgPath}/members/${reader.id}`, 'DELETE')).status, 200);
  assert.equal((await call(reader, path)).status, 404);
  const visible = (await call(reader, '/api/boards')).data.boards;
  assert.deepEqual(visible.map(({ id, organizationId }) => [id, organizationId]), [[personal.id, undefined]]);
});

test('if a roster update fails midway, the complete effective access change rolls back', { timeout: 15_000 }, async (t) => {
  const { database, owner, editor, space, roster, call, setRole, create } = await fixture(t);
  const boards = [
    (await create(owner, 'Premier', space.id)).data.board,
    (await create(owner, 'Second', space.id)).data.board,
  ];
  const db = new DatabaseSync(database.path);
  try {
    db.exec(`CREATE TRIGGER test_space_projection_failure BEFORE INSERT ON board_draft_scopes
      WHEN EXISTS (SELECT 1 FROM board_draft_scopes WHERE user_id = NEW.user_id)
      BEGIN SELECT RAISE(ABORT, 'synthetic second board failure'); END;`);
    assert.equal((await setRole(editor, 'editor')).status, 500);
    assert.deepEqual((await call(owner, roster)).data.members, []);
    for (const { id } of boards) assert.equal((await call(editor, `/api/boards/${id}`)).status, 404);
    db.exec('DROP TRIGGER test_space_projection_failure;');
  } finally {
    db.close();
  }
  assert.equal((await setRole(editor, 'editor')).status, 200);
  for (const { id } of boards) assert.ok((await call(editor, `/api/boards/${id}`)).data.draftScope);
});
