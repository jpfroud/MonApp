import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { on, once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { scimSchemas } from '../../server/scim-protocol.mjs';
import { createStore } from '../../server/store.mjs';
import { votingAction } from '../../server/voting.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const address = () => `${randomUUID()}@example.test`;
const digest = value => createHash('sha256').update(value).digest('hex');
const createShape = () => ({
  id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'rect', x: 0, y: 0, w: 30, h: 20 },
});

async function fixture(t) {
  const database = await temporaryDatabase();
  let store;
  let closeRuntime;
  function stop() {
    store?.close();
    store = undefined;
  }
  t.after(async () => {
    try { await closeRuntime?.(); }
    finally { try { stop(); } finally { await database.close(); } }
  });
  store = createStore(database.path);
  const owner = store.createUser('Propriétaire', address(), 'unused-fixture');
  const organization = store.organizations.create(owner.id, 'Organisation de recette');
  const space = store.organizations.createSpace(organization.id, owner.id, 'Espace de recette');
  const scope = { id: randomUUID(), organizationId: organization.id, oidcIssuer: null };

  function restart(directoryScope = scope) {
    stop();
    store = createStore(database.path, undefined, undefined, undefined, { directoryScope });
    return store;
  }
  restart();
  return {
    database: database.path, owner, organization, space, scope, stop, restart,
    closeBeforeDatabase(close) { closeRuntime = close; },
    get store() { return store; },
    member(displayName) {
      const userName = address();
      const row = store.scimDirectory.create(scope, { userName, displayName, externalId: null, active: true });
      return { id: row.id, email: userName };
    },
    group(displayName, users) { return store.scimGroups.create(scope, { displayName, members: users.map(user => user.id) }); },
    board(name) { return store.createBoard(owner.id, name, space.id); },
    grant(board, group, role, expectedRole) { return store.changeGroupGrant(board.id, owner.id, group.id, role, expectedRole); },
  };
}

test('group, space and direct grants preserve editable continuity and reproject on organization invitation', async t => {
  const f = await fixture(t);
  const { owner, organization, space, scope } = f;
  const member = f.member('Membre de recette');
  const first = f.group('Communication', [member]);
  const second = f.group('Études', [member]);
  const board = f.board('Droits superposés');
  const snapshot = () => f.store.snapshot(board.id, member.id);
  const ownerRoster = () => f.store.snapshot(board.id, owner.id).members.find(entry => entry.userId === member.id);
  const audit = () => f.store.organizationAudit.list(organization.id, owner.id, { cursor: null, limit: 100 })
    .events.filter(event => event.type === 'board.group.role_changed');

  assert.throws(snapshot, { code: 'board_not_found' });
  f.store.organizations.changeSpaceMember(space.id, owner.id, member.id, 'commenter');
  f.store.grant(board.id, owner.id, member.email, 'viewer');
  assert.equal(snapshot().board.role, 'commenter');
  assert.equal(snapshot().draftScope, undefined);
  assert.throws(() => f.store.groupGrants(board.id, member.id), { code: 'forbidden' });
  assert.throws(() => f.store.changeGroupGrant(board.id, owner.id, randomUUID(), 'editor', null), { code: 'board_group_not_found' });

  f.grant(board, first, 'editor', null);
  const firstScope = snapshot().draftScope;
  assert.ok(firstScope);
  assert.deepEqual(ownerRoster(), {
    userId: member.id, name: 'Membre de recette', email: member.email, role: 'editor',
    directRole: 'viewer', inheritedRole: 'commenter', groupRole: 'editor',
  });
  assert.ok(snapshot().members.every(entry => !('groupRole' in entry) && !('draftScope' in entry)));
  assert.equal(f.grant(board, first, 'editor', null).access, null);
  assert.throws(() => f.grant(board, first, 'commenter', 'viewer'), { code: 'board_group_changed' });
  assert.equal(audit().length, 1);
  assert.equal(f.store.setFavorite(board.id, member.id, true), true);

  f.store.grant(board.id, owner.id, member.email, 'editor');
  f.grant(board, first, 'viewer', 'editor');
  assert.equal(snapshot().draftScope, firstScope);
  f.grant(board, second, 'editor', null);
  f.store.revoke(board.id, owner.id, member.email);
  assert.equal(snapshot().draftScope, firstScope);
  assert.equal(ownerRoster().groupRole, 'editor');
  const initial = createShape();
  assert.deepEqual(f.store.applyOperation(board.id, member.id, initial, firstScope), { duplicate: false, revision: 1 });

  f.grant(board, second, null, 'editor');
  assert.equal(snapshot().board.role, 'commenter');
  assert.equal(snapshot().draftScope, undefined);
  assert.equal(f.store.boards(member.id).find(entry => entry.id === board.id).favorite, true);
  f.grant(board, first, 'editor', 'viewer');
  const secondScope = snapshot().draftScope;
  assert.ok(secondScope);
  assert.notEqual(secondScope, firstScope);
  assert.throws(() => f.store.applyOperation(board.id, member.id, createShape(), firstScope), { code: 'write_scope_changed' });

  const revoked = f.store.organizations.revokeMember(organization.id, owner.id, member.id);
  assert.deepEqual(revoked.revokedBoardIds, [board.id]);
  assert.throws(snapshot, { code: 'board_not_found' });
  assert.deepEqual(f.store.boards(member.id), []);
  assert.deepEqual(f.store.scimGroups.read(scope, first.id).members, [member.id]);

  const tokenHash = digest(randomBytes(32));
  f.store.organizations.createInvite(organization.id, owner.id, tokenHash, Date.now() + 60_000);
  const joined = f.store.organizations.redeemInvite(tokenHash, member.id);
  assert.deepEqual(joined.boardIds, [board.id]);
  assert.equal(snapshot().board.role, 'editor');
  const latestScope = snapshot().draftScope;
  assert.ok(latestScope);
  assert.notEqual(latestScope, secondScope);
  assert.equal(ownerRoster().directRole, null);
  assert.equal(ownerRoster().inheritedRole, null);
  assert.equal(f.store.boards(member.id).find(entry => entry.id === board.id).favorite, false);
  f.restart();
  assert.equal(snapshot().draftScope, latestScope);
  assert.deepEqual(snapshot().objects, [initial.object]);
  assert.throws(() => f.store.applyOperation(board.id, member.id, createShape(), secondScope), { code: 'write_scope_changed' });
  assert.deepEqual(audit().map(({ subjectId, previousRole, role }) => [subjectId, previousRole, role]), [
    [first.id, 'viewer', 'editor'], [second.id, 'editor', null], [second.id, null, 'editor'],
    [first.id, 'editor', 'viewer'], [first.id, null, 'editor'],
  ]);
});

test('board copies and archive restore keep group access private and only the board owner can remove a grant', async t => {
  const f = await fixture(t);
  const { owner, organization, scope } = f;
  const successor = f.member('Nouveau propriétaire');
  const reader = f.member('Membre lecteur');
  const group = f.group('Équipe locale', [successor, reader]);
  const board = f.board('Tableau à transmettre');
  f.grant(board, group, 'viewer', null);
  const version = f.store.versions.save(board.id, owner.id, 'Instantané');
  const personal = f.store.createBoard(owner.id, 'Tableau personnel');
  assert.throws(() => f.store.groupGrants(personal.id, owner.id), { code: 'board_not_found' });
  for (const copy of [
    f.store.duplicateBoard(board.id, owner.id, 'Duplicata'),
    f.store.versions.restore(board.id, owner.id, version.id, 'Copie de la version'),
  ]) {
    assert.equal(copy.organizationId, organization.id);
    assert.equal(copy.spaceId, undefined);
    assert.equal(f.store.access(copy.id, reader.id), null);
    assert.deepEqual(f.store.groupGrants(copy.id, owner.id).grants, []);
  }
  assert.equal(f.store.access(board.id, reader.id).role, 'viewer');

  f.restart(null);
  const historical = f.store.groupGrants(board.id, owner.id);
  assert.equal(historical.canAdd, false);
  assert.deepEqual(historical.groups, []);
  assert.deepEqual(historical.grants.map(item => ({ ...item })), [
    { id: group.id, displayName: group.displayName, memberCount: 2, role: 'viewer', readOnly: true },
  ]);
  assert.throws(() => f.grant(board, group, 'editor', 'viewer'), { code: 'board_group_unavailable' });
  f.restart();
  f.store.transferOwnership(board.id, owner.id, successor.id);
  assert.throws(() => f.store.groupGrants(board.id, owner.id), { code: 'forbidden' });
  const transferred = f.store.groupGrants(board.id, successor.id);
  assert.equal(transferred.canAdd, false);
  assert.equal(transferred.grants.length, 1);
  assert.throws(() => f.store.changeGroupGrant(board.id, successor.id, group.id, 'editor', 'viewer'), { code: 'board_group_unavailable' });
  assert.deepEqual(f.store.changeGroupGrant(board.id, successor.id, group.id, null, 'viewer').catalog.grants, []);
  assert.equal(f.store.access(board.id, reader.id), null);
  assert.equal(f.store.access(board.id, successor.id).role, 'owner');
  assert.deepEqual(f.store.scimGroups.read(scope, group.id).members.sort(), [reader.id, successor.id].sort());

  const original = f.board('Tableau à archiver');
  f.grant(original, group, 'editor', null);
  assert.ok(f.store.snapshot(original.id, reader.id).draftScope);
  f.store.archiveBoard(original.id, owner.id);
  assert.equal(f.store.access(original.id, reader.id), null);
  assert.deepEqual(f.store.scimGroups.read(scope, group.id).members.sort(), [reader.id, successor.id].sort());
  const archived = new DatabaseSync(f.database, { readOnly: true });
  try {
    assert.equal(archived.prepare('SELECT count(*) AS count FROM board_group_grants WHERE board_id = ?').get(original.id).count, 0);
  } finally { archived.close(); }
  const restored = f.store.restoreArchivedBoard(original.id, owner.id);
  assert.equal(restored.id, original.id);
  assert.equal(restored.organizationId, organization.id);
  assert.equal(restored.spaceId, undefined);
  assert.deepEqual(f.store.groupGrants(original.id, owner.id).grants, []);
  assert.equal(f.store.access(original.id, reader.id), null);
});

function seedSession(store, user) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  store.replaceSession(null, digest(token), user.id, now, now + 3_600_000);
  return `__Host-canevif_session=${token}`;
}

const origin = 'https://127.0.0.1:4499';
const host = new URL(origin).host;

function loopbackRequest(url, path, { method = 'GET', cookie, token, pin, body } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const headers = {
    Host: host, Origin: origin, ...(cookie && { Cookie: cookie }), ...(token && { Authorization: `Bearer ${token}` }),
    ...(pin && { 'X-Canevif-Account': pin }),
    ...(payload !== undefined && { 'Content-Type': path.startsWith('/scim/') ? 'application/scim+json' : 'application/json',
      'Content-Length': Buffer.byteLength(payload) }),
  };
  return new Promise((resolve, reject) => {
    const call = httpRequest(`${url}${path}`, { method, headers, timeout: 5_000 }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: response.statusCode, data: text ? JSON.parse(text) : null, cache: response.headers['cache-control'] });
        } catch (error) { reject(error); }
      });
    });
    call.on('error', reject);
    call.on('timeout', () => call.destroy(new Error('La requête locale de recette a expiré.')));
    call.end(payload);
  });
}

async function waitFrame(socket, predicate) {
  for await (const [raw] of on(socket, 'message', { signal: AbortSignal.timeout(4000) })) {
    const frame = JSON.parse(raw.toString());
    if (predicate(frame)) return frame;
  }
}

function sendOperation(socket, op, draftScope) {
  const reply = waitFrame(socket, frame => frame.type === 'error' && frame.opId === op.id ||
    frame.type === 'op' && frame.op.id === op.id || frame.type === 'ops' && frame.operations.some(entry => entry.op.id === op.id));
  socket.send(JSON.stringify({ type: 'op', op, draftScope }));
  return reply;
}

test('SCIM PATCH and DELETE reconcile all linked boards atomically and refresh live authorization', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const member = f.member('Éditeur annuaire');
  const group = f.group('Éditeurs de recette', [member]);
  const first = f.board('Accès lecteur de secours');
  const second = f.board('Accès par groupe uniquement');
  f.store.grant(first.id, f.owner.id, member.email, 'viewer');
  const ownerCookie = seedSession(f.store, f.owner);
  const memberCookie = seedSession(f.store, member);
  f.stop();

  const token = randomBytes(32).toString('base64url');
  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  let starting;
  try {
    starting = startServer(f.database, { secureCookies: true, oidcTest: {
      env: {
        CANEVIF_PUBLIC_ORIGIN: origin,
        CANEVIF_OIDC_ISSUER: 'https://127.0.0.1:4498/fixture',
        CANEVIF_OIDC_CLIENT_ID: 'synthetic-board-group-fixture',
        CANEVIF_OIDC_CLIENT_SECRET: randomUUID(),
        CANEVIF_SCIM_DIRECTORY_ID: f.scope.id,
        CANEVIF_SCIM_ORGANIZATION_ID: f.organization.id,
        CANEVIF_SCIM_TOKEN_SHA256: digest(token),
        CANEVIF_SCIM_TOKEN_EXPIRES_AT: new Date(Date.now() + 3_600_000).toISOString(),
      },
      fetch() { throw new Error('La recette d’accès par groupe ne contacte aucun fournisseur.'); },
    } });
  } finally {
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
  }
  const app = await starting;
  const sockets = [];
  f.closeBeforeDatabase(async () => {
    for (const socket of sockets) socket.terminate();
    await app.close();
  });
  const call = (path, options) => loopbackRequest(app.url, path, options);
  const path = board => `/api/boards/${board.id}`;
  const groupPath = `/scim/v2/Groups/${group.id}`;
  const pinned = { cookie: ownerCookie, pin: f.owner.id };
  const current = board => call(path(board), { cookie: memberCookie });
  const list = board => call(`${path(board)}/group-grants`, pinned);
  const add = board => call(`${path(board)}/group-grants/${group.id}`, {
    ...pinned, method: 'PUT', body: { role: 'editor', expectedRole: null },
  });
  const patchMembers = members => call(groupPath, { token, method: 'PATCH', body: {
    schemas: [scimSchemas.patch],
    Operations: [{ op: 'replace', path: 'members', value: members.map(user => ({ value: user.id })) }],
  } });
  const removeGroup = () => call(groupPath, { token, method: 'DELETE' });
  function open(board) {
    const socket = new WebSocket(`${app.url.replace(/^http/u, 'ws')}${path(board)}/live`, {
      headers: { Host: host, Origin: origin, Cookie: memberCookie }, handshakeTimeout: 4000,
    });
    socket.on('error', () => {});
    sockets.push(socket);
    return { socket, initial: waitFrame(socket, frame => frame.type === 'snapshot') };
  }

  const withoutPin = await call(`${path(first)}/group-grants`, { cookie: ownerCookie });
  assert.equal(withoutPin.status, 403);
  assert.equal(withoutPin.data.code, 'board_group_account_changed');
  const crossAccountPut = await call(`${path(first)}/group-grants/${group.id}`, {
    cookie: ownerCookie, pin: member.id, method: 'PUT', body: { role: 'editor', expectedRole: null },
  });
  assert.equal(crossAccountPut.status, 403);
  assert.equal(crossAccountPut.data.code, 'board_group_account_changed');
  assert.deepEqual((await list(first)).data.groups, [{ id: group.id, displayName: group.displayName, memberCount: 1 }]);
  for (const board of [first, second]) {
    const result = await add(board);
    assert.equal(result.status, 200);
    assert.equal(result.cache, 'no-store');
    assert.deepEqual(result.data, { canAdd: true, groups: [], grants: [{
      id: group.id, displayName: group.displayName, memberCount: 1, role: 'editor',
    }] });
  }
  assert.equal((await call(`${path(first)}/group-grants`, { cookie: memberCookie, pin: member.id })).status, 403);
  const a = open(first);
  const b = open(second);
  const [originalA, originalB] = await Promise.all([a.initial, b.initial]);
  assert.equal(originalA.board.role, 'editor');
  assert.equal(originalB.board.role, 'editor');
  assert.ok(originalA.draftScope && originalB.draftScope);
  let replacementSnapshots = 0;
  a.socket.addEventListener('message', event => {
    if (JSON.parse(String(event.data)).type === 'snapshot') replacementSnapshots++;
  });
  const receivesRole = role => frame => frame.type === 'members' && frame.members.some(entry => entry.userId === member.id && entry.role === role);

  const fault = new DatabaseSync(f.database);
  try {
    // The first removal changes the database before the second is forced to fail.
    fault.exec(`CREATE TRIGGER test_group_second_scope_failure BEFORE DELETE ON board_draft_scopes
      WHEN OLD.user_id = '${member.id}' AND (SELECT count(*) FROM board_draft_scopes WHERE user_id = OLD.user_id) = 1
      BEGIN SELECT RAISE(ABORT, 'synthetic second group projection failure'); END;`);
    assert.equal((await patchMembers([])).status, 500);
    assert.equal((await removeGroup()).status, 500);
    assert.deepEqual((await call(groupPath, { token })).data.members.map(entry => entry.value), [member.id]);
    assert.equal((await list(first)).data.grants[0].role, 'editor');
    assert.equal((await list(second)).data.grants[0].role, 'editor');
    assert.equal((await current(first)).data.draftScope, originalA.draftScope);
    assert.equal((await current(second)).data.draftScope, originalB.draftScope);
    for (const [socket, scope] of [[a.socket, originalA.draftScope], [b.socket, originalB.draftScope]]) {
      const commit = await sendOperation(socket, createShape(), scope);
      assert.ok(commit.type === 'op' || commit.type === 'ops');
    }
    fault.exec('DROP TRIGGER test_group_second_scope_failure;');
  } finally { fault.close(); }

  const [downgraded, [disconnectCode], patched] = await Promise.all([
    waitFrame(a.socket, receivesRole('viewer')),
    once(b.socket, 'close', { signal: AbortSignal.timeout(4000) }),
    patchMembers([]),
  ]);
  assert.equal(patched.status, 200);
  assert.deepEqual(patched.data.members, []);
  assert.equal(downgraded.draftScope, undefined);
  assert.equal(disconnectCode, 1008);
  assert.equal((await current(second)).status, 404);
  assert.equal((await sendOperation(a.socket, createShape(), undefined)).code, 'forbidden');

  const [upgraded, repatched] = await Promise.all([
    waitFrame(a.socket, receivesRole('editor')),
    patchMembers([member]),
  ]);
  assert.equal(repatched.status, 200);
  const renewedA = upgraded.draftScope;
  const reconnected = open(second);
  const renewedB = (await reconnected.initial).draftScope;
  assert.ok(renewedA && renewedB);
  assert.notEqual(renewedA, originalA.draftScope);
  assert.notEqual(renewedB, originalB.draftScope);
  assert.equal((await sendOperation(a.socket, createShape(), originalA.draftScope)).code, 'write_scope_changed');

  const [fallback, [revokedCode], deleted] = await Promise.all([
    waitFrame(a.socket, receivesRole('viewer')),
    once(reconnected.socket, 'close', { signal: AbortSignal.timeout(4000) }),
    removeGroup(),
  ]);
  assert.equal(deleted.status, 204);
  assert.equal(fallback.draftScope, undefined);
  assert.equal(revokedCode, 1008);
  assert.equal((await current(second)).status, 404);
  assert.equal((await call(groupPath, { token })).status, 404);
  assert.equal((await call(`/scim/v2/Users/${member.id}`, { token })).data.id, member.id);
  assert.equal(replacementSnapshots, 0);
  for (const board of [first, second]) assert.deepEqual((await list(board)).data.grants, []);
  const db = new DatabaseSync(f.database, { readOnly: true });
  try {
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual(db.prepare('SELECT type FROM scim_group_audit WHERE group_id = ? ORDER BY ordinal')
      .all(group.id).map(event => event.type), [
      'scim.group.created', 'scim.group.updated', 'scim.group.updated', 'scim.group.deleted',
    ]);
  } finally { db.close(); }
});

test('an access held through a space or a group is explained, never left silently', async t => {
  const f = await fixture(t);
  const { owner, organization, space } = f;
  const member = f.member('Membre de recette');
  const group = f.group('Communication', [member]);
  const board = f.board('Départs de recette');
  const leave = () => f.store.leaveBoard(board.id, member.id);
  const role = () => f.store.boards(member.id).find(({ id }) => id === board.id)?.role;
  const animates = () => f.store.canFacilitate(board.id, member.id);
  const inherited = message => ({ code: 'board_inherited_access', message });

  f.store.grant(board.id, owner.id, member.email, 'editor');
  f.grant(board, group, 'editor', null);
  f.store.changeFacilitator(board.id, owner.id, member.id, true);
  assert.throws(leave, inherited(/groupe de votre organisation/));
  assert.equal(f.store.membership(board.id, member.id).canLeave, false);
  assert.deepEqual([role(), animates()], ['editor', true], 'un refus ne change rien');
  const vote = { action: 'start', id: randomUUID(), name: 'Titre confidentiel', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null };
  for (const input of [vote, { action: 'close', id: vote.id }, { action: 'delete', id: vote.id }]) f.store.voting.change(board.id, member.id, votingAction(input));
  f.store.revoke(board.id, owner.id, member.email);
  assert.deepEqual([role(), animates()], ['editor', false], 'le groupe garde l’accès, pas le rôle d’animateur');
  f.grant(board, group, null, 'editor');
  assert.equal(role(), undefined);

  f.store.organizations.changeSpaceMember(space.id, owner.id, member.id, 'viewer');
  f.store.grant(board.id, owner.id, member.email, 'editor');
  assert.throws(leave, inherited(/salon/));
  assert.equal(role(), 'editor');
  f.store.organizations.changeSpaceMember(space.id, owner.id, member.id, null);
  assert.equal(f.store.membership(board.id, member.id).canLeave, true);
  leave();
  assert.equal(role(), undefined);
  assert.throws(leave, { code: 'board_not_found' });

  const { events } = f.store.organizationAudit.list(organization.id, owner.id, { cursor: null, limit: 100 });
  const changes = events.filter(({ type }) => type.startsWith('board.member') || type.startsWith('board.facilitator'))
    .map(({ type, actorId, subjectId, previousRole, role: next }) => [type, actorId, subjectId, previousRole, next]);
  assert.deepEqual(changes[0], ['board.member.role_changed', member.id, member.id, 'editor', null], 'le départ est signé par la personne partie');
  assert.ok(changes.some(([type, actorId, subjectId]) => type === 'board.facilitator.added' && actorId === owner.id && subjectId === member.id));
  const deletions = events.filter(({ type }) => type === 'board.voting.deleted');
  assert.deepEqual(deletions.map(({ actorId, boardId }) => [actorId, boardId]), [[member.id, board.id]]);
  assert.doesNotMatch(JSON.stringify(deletions), /confidentiel/, 'le titre du vote ne va pas au journal');
});
