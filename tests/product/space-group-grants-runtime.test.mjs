import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { on, once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { scimSchemas } from '../../server/scim-protocol.mjs';
import { createStore } from '../../server/store.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://127.0.0.1:4479';
const host = new URL(origin).host;
const digest = value => createHash('sha256').update(value).digest('hex');
const address = () => `${randomUUID()}@example.test`;
const boardPath = board => `/api/boards/${board.id}`;
const spacePath = space => `/api/spaces/${space.id}`;
const organizationPath = organization => `/api/organizations/${organization.id}`;

function seed(path) {
  const store = createStore(path);
  try {
    const owner = store.createUser('Propriétaire local', address(), 'unused-fixture');
    const otherOwner = store.createUser('Propriétaire distant', address(), 'unused-fixture');
    const organization = store.organizations.create(owner.id, 'Organisation locale');
    const remote = store.organizations.create(otherOwner.id, 'Organisation distante');
    const space = store.organizations.createSpace(organization.id, owner.id, 'Espace existant');
    const empty = store.organizations.createSpace(organization.id, owner.id, 'Espace vide');
    const otherSpace = store.organizations.createSpace(remote.id, otherOwner.id, 'Autre espace');
    const scope = { id: randomUUID(), organizationId: organization.id, oidcIssuer: null };
    const email = address();
    const { id } = store.scimDirectory.create(scope, { userName: email, displayName: 'Membre géré de recette', externalId: null, active: true });
    const member = { id, email };
    const group = store.scimGroups.create(scope, { displayName: 'Groupe de recette', members: [member.id] });
    const joinOther = digest(randomBytes(32));
    store.organizations.createInvite(remote.id, otherOwner.id, joinOther, Date.now() + 60_000);
    store.organizations.redeemInvite(joinOther, member.id);
    store.organizations.changeSpaceMember(otherSpace.id, otherOwner.id, member.id, 'editor');
    const a = store.createBoard(owner.id, 'Premier tableau', space.id);
    const b = store.createBoard(owner.id, 'Deuxième tableau', space.id);
    const other = store.createBoard(otherOwner.id, 'Tableau distant', otherSpace.id);

    // Keep the runtime test focused on projection rather than an external identity provider.
    for (const user of [owner, otherOwner, member]) {
      const token = randomBytes(32).toString('base64url');
      const now = Date.now();
      store.replaceSession(null, digest(token), user.id, now, now + 3_600_000);
      user.cookie = `__Host-canevif_session=${token}`;
    }
    return { owner, otherOwner, member, organization, remote, scope, space, empty, otherSpace, group, a, b, other };
  } finally { store.close(); }
}

function call(url, path, { user, method = 'GET', body, token, pin } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const headers = {
    Host: host, Origin: origin, ...(user && { Cookie: user.cookie }), ...(token && { Authorization: `Bearer ${token}` }),
    ...(pin && { 'X-Canevif-Account': pin }),
    ...(payload !== undefined && { 'Content-Type': path.startsWith('/scim/') ? 'application/scim+json' : 'application/json',
      'Content-Length': Buffer.byteLength(payload) }),
  };
  return new Promise((resolve, reject) => {
    const request = httpRequest(`${url}${path}`, { method, headers, timeout: 5000 }, async response => {
      try {
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve({ status: response.statusCode, data: raw ? JSON.parse(raw) : null, cache: response.headers['cache-control'] });
      } catch (error) { reject(error); }
    });
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error('La requête locale de recette a expiré.')));
    request.end(payload);
  });
}

async function waitFrame(socket, predicate) {
  for await (const [raw] of on(socket, 'message', { signal: AbortSignal.timeout(4000) })) {
    const frame = JSON.parse(String(raw));
    if (predicate(frame)) return frame;
  }
}

const memberFrame = (socket, member, role) => waitFrame(socket, frame => frame.type === 'members' &&
  frame.members.some(entry => entry.userId === member.id && entry.role === role));
const closeFrame = socket => once(socket, 'close', { signal: AbortSignal.timeout(4000) });
const organizationHint = socket => waitFrame(socket, frame => frame.type === 'organizations-changed');

async function barrier(socket) {
  const marker = Buffer.from(randomUUID());
  const reply = once(socket, 'pong', { signal: AbortSignal.timeout(4000) });
  socket.ping(marker);
  assert.deepEqual((await reply)[0], marker);
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  let app;
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    try { await app?.close(); } finally { await database.close(); }
  });
  const state = seed(database.path);
  const token = randomBytes(32).toString('base64url');
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  let starting;
  try {
    starting = startServer(database.path, {
      secureCookies: true,
      oidcTest: { env: {
        CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_OIDC_ISSUER: 'https://127.0.0.1:4480/fixture',
        CANEVIF_OIDC_CLIENT_ID: 'synthetic-space-group-fixture', CANEVIF_OIDC_CLIENT_SECRET: randomUUID(),
        CANEVIF_SCIM_DIRECTORY_ID: state.scope.id, CANEVIF_SCIM_ORGANIZATION_ID: state.organization.id,
        CANEVIF_SCIM_TOKEN_SHA256: digest(token), CANEVIF_SCIM_TOKEN_EXPIRES_AT: new Date(Date.now() + 3_600_000).toISOString(),
      }, fetch() { throw new Error('La recette SCIM ne contacte aucun fournisseur.'); } },
    });
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
  app = await starting;
  return {
    ...state, database: database.path,
    call: (path, options) => call(app.url, path, options),
    scim: (path, options) => call(app.url, `/scim/v2${path}`, { token, ...options }),
    open(board, user = state.member) {
      const socket = new WebSocket(`${app.url.replace(/^http/u, 'ws')}${boardPath(board)}/live`, {
        headers: { Host: host, Origin: origin, Cookie: user.cookie }, handshakeTimeout: 4000,
      });
      socket.on('error', () => {});
      sockets.push(socket);
      return { socket, initial: waitFrame(socket, frame => frame.type === 'snapshot') };
    },
  };
}

async function success(pending, status = 200) {
  const response = await pending;
  assert.equal(response.status, status);
  return response.data;
}

test('SCIM space grants reconcile existing boards and live roles without touching another organization', { timeout: 25_000 }, async t => {
  const f = await fixture(t);
  const { owner, otherOwner, member, organization, remote, space, empty, otherSpace, group, a, b, other } = f;
  const spaces = async (org = organization) => (await success(f.call(`${organizationPath(org)}/spaces`, { user: member }))).spaces;
  const localSpaceRole = async target => (await spaces()).find(entry => entry.id === target.id)?.role;
  const read = (board, user = member) => f.call(boardPath(board), { user });
  const preview = board => f.call(`${boardPath(board)}/preview`, { user: member, pin: member.id });
  const board = (target, user = member) => success(read(target, user));
  const list = (target, user = owner, pin = user.id) => f.call(`${spacePath(target)}/group-grants`, { user, pin });
  const grant = (target, role, expectedRole, user = owner) => f.call(`${spacePath(target)}/group-grants/${group.id}`, {
    user, pin: user.id, method: 'PUT', body: { role, expectedRole },
  });
  const directSpace = (role) => f.call(`${spacePath(space)}/members/${member.id}`, {
    user: owner, method: role ? 'PUT' : 'DELETE', body: role ? { role } : undefined,
  });
  const create = async (user, name) => (await success(f.call('/api/boards', {
    user, method: 'POST', body: { name, spaceId: space.id },
  }), 201)).board;
  const groupPath = `/Groups/${group.id}`;
  const patch = members => f.scim(groupPath, { method: 'PATCH', body: {
    schemas: [scimSchemas.patch], Operations: [{ op: 'replace', path: 'members', value: members.map(user => ({ value: user.id })) }],
  } });

  assert.deepEqual(await spaces(), []);
  assert.equal((await read(a)).status, 404);
  const foreign = f.open(other);
  const foreignInitial = await foreign.initial;
  assert.equal(foreignInitial.board.role, 'editor');
  assert.ok(foreignInitial.draftScope);
  assert.equal((await spaces(remote))[0].id, otherSpace.id);
  const foreignMembers = [];
  foreign.socket.on('message', raw => {
    const frame = JSON.parse(String(raw));
    if (frame.type === 'members') foreignMembers.push(frame);
  });
  assert.deepEqual(await list(space, owner, null).then(({ status, data }) => [status, data.code]), [403, 'space_group_account_changed']);
  assert.equal((await list(space, owner, member.id)).status, 403);
  assert.equal((await grant(otherSpace, 'viewer', null)).status, 404);
  assert.equal((await grant(otherSpace, 'viewer', null, otherOwner)).status, 403);
  assert.deepEqual((await success(list(space))).groups, [{ id: group.id, displayName: group.displayName, memberCount: 1 }]);

  const [, emptyGrant] = await Promise.all([organizationHint(foreign.socket), grant(empty, 'viewer', null)]);
  assert.equal(emptyGrant.status, 200);
  assert.equal(await localSpaceRole(empty), 'viewer');
  assert.equal(await localSpaceRole(space), undefined);
  const granted = await grant(space, 'editor', null);
  assert.equal(granted.status, 200);
  assert.equal(granted.cache, 'no-store');
  assert.deepEqual(granted.data.grants, [{ id: group.id, displayName: group.displayName, memberCount: 1, role: 'editor' }]);
  assert.equal((await list(space, member)).status, 403);
  assert.deepEqual(await grant(space, 'commenter', 'viewer').then(({ status, data }) => [status, data.code]), [409, 'space_group_changed']);
  assert.equal(await localSpaceRole(space), 'editor');
  const first = f.open(a);
  const second = f.open(b);
  const [firstInitial, secondInitial] = await Promise.all([first.initial, second.initial]);
  assert.equal(firstInitial.board.role, 'editor');
  assert.equal(secondInitial.board.role, 'editor');
  const scopes = [firstInitial.draftScope, secondInitial.draftScope];
  assert.ok(scopes.every(Boolean));

  const owned = await create(member, 'Tableau créé par héritage');
  const ownerScope = (await board(owned)).draftScope;
  assert.ok(ownerScope);
  assert.equal(owned.ownerId, member.id);
  assert.equal(owned.role, 'owner');
  assert.equal(owned.spaceId, space.id);
  await success(directSpace('editor'));
  await success(grant(space, 'viewer', 'editor'));
  assert.equal(await localSpaceRole(space), 'editor');
  assert.deepEqual([(await board(a)).draftScope, (await board(b)).draftScope], scopes);
  await success(grant(space, 'editor', 'viewer'));
  await success(directSpace(null));
  assert.deepEqual([(await board(a)).draftScope, (await board(b)).draftScope], scopes);

  const original = boardPath(a);
  const duplicate = (await success(f.call(`${original}/duplicate`, { user: owner, method: 'POST', body: {} }), 201)).board;
  const version = (await success(f.call(`${original}/versions`, { user: owner, method: 'POST', body: { name: 'Version de recette' } }), 201)).version;
  const versionCopy = (await success(f.call(`${original}/versions/${version.id}`, { user: owner, method: 'POST', body: {} }), 201)).board;
  const archived = await create(owner, 'Tableau à restaurer');
  assert.equal((await board(archived)).board.role, 'editor');
  await success(f.call(`${boardPath(archived)}/archive`, { user: owner, method: 'POST' }));
  const restored = (await success(f.call(`${boardPath(archived)}/restore`, { user: owner, method: 'POST' }))).board;
  assert.equal(restored.id, archived.id);
  for (const copy of [duplicate, versionCopy, restored]) {
    assert.equal(copy.organizationId, organization.id);
    assert.equal(copy.spaceId, undefined);
    assert.equal((await read(copy)).status, 404);
  }
  assert.equal((await success(list(space))).grants[0].id, group.id);

  async function inviteRole(target, role) {
    const { token } = await success(f.call(`${boardPath(target)}/invite`, { user: owner, method: 'POST', body: { role } }), 201);
    await success(f.call('/api/invites/redeem', { user: member, method: 'POST', body: { token } }));
  }
  await inviteRole(a, 'viewer');
  const db = new DatabaseSync(f.database);
  try {
    db.exec(`CREATE TRIGGER test_second_space_scope_failure BEFORE DELETE ON board_draft_scopes
      WHEN OLD.user_id = '${member.id}' AND OLD.board_id IN ('${a.id}', '${b.id}')
      AND (SELECT count(*) FROM board_draft_scopes WHERE user_id = OLD.user_id AND board_id IN ('${a.id}', '${b.id}')) = 1
      BEGIN SELECT RAISE(ABORT, 'synthetic second space projection failure'); END;`);
    assert.equal((await patch([])).status, 500);
    const stillPresent = await success(f.scim(groupPath));
    assert.deepEqual(stillPresent.members.map(entry => entry.value), [member.id]);
    assert.equal(await localSpaceRole(space), 'editor');
    assert.deepEqual([(await board(a)).draftScope, (await board(b)).draftScope], scopes);
  } finally {
    db.exec('DROP TRIGGER IF EXISTS test_second_space_scope_failure');
    db.close();
  }

  const [lostEdit, [firstClose], removed] = await Promise.all([
    memberFrame(first.socket, member, 'viewer'), closeFrame(second.socket), patch([]),
  ]);
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.data.members, []);
  assert.equal(lostEdit.draftScope, undefined);
  assert.equal(firstClose, 1008);
  assert.equal((await read(b)).status, 404);
  assert.deepEqual(await spaces(), []);
  assert.equal((await board(owned)).board.role, 'owner');
  assert.equal((await board(owned)).draftScope, ownerScope);
  const [upgraded, added] = await Promise.all([memberFrame(first.socket, member, 'editor'), patch([member])]);
  assert.equal(added.status, 200);
  const reconnected = f.open(b);
  const reconnectedState = await reconnected.initial;
  assert.ok(upgraded.draftScope && reconnectedState.draftScope);
  assert.notEqual(upgraded.draftScope, scopes[0]);
  assert.notEqual(reconnectedState.draftScope, scopes[1]);
  const staleOperation = { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'rect', x: 0, y: 0, w: 20, h: 20 } };
  const rejected = waitFrame(first.socket, frame => frame.type === 'error' && frame.opId === staleOperation.id);
  first.socket.send(JSON.stringify({ type: 'op', op: staleOperation, draftScope: scopes[0] }));
  assert.equal((await rejected).code, 'write_scope_changed');

  await inviteRole(a, 'editor');
  await barrier(first.socket);
  assert.equal((await preview(b)).status, 200, 'le groupe ouvre la miniature comme le tableau');
  const [keptEdit, [deleteClose], deleted] = await Promise.all([
    memberFrame(first.socket, member, 'editor'), closeFrame(reconnected.socket), f.scim(groupPath, { method: 'DELETE' }),
  ]);
  assert.equal(deleted.status, 204);
  assert.equal(deleteClose, 1008);
  assert.equal(keptEdit.draftScope, upgraded.draftScope);
  assert.equal((await read(b)).status, 404);
  assert.deepEqual(await preview(b).then(({ status, data }) => [status, data.code]), [404, 'board_not_found'], 'la miniature gardée se ferme avec le groupe');
  assert.equal((await preview(a)).status, 200);
  assert.equal((await board(a)).board.role, 'editor');
  assert.equal((await board(a)).draftScope, upgraded.draftScope);
  assert.equal((await board(owned)).draftScope, ownerScope);
  assert.deepEqual((await success(list(space))).grants, []);
  assert.deepEqual((await success(list(empty))).grants, []);
  assert.deepEqual(await spaces(), []);
  assert.equal((await board(other)).draftScope, foreignInitial.draftScope);
  assert.deepEqual((await spaces(remote)).map(({ id, role }) => [id, role]), [[otherSpace.id, 'editor']]);
  await barrier(foreign.socket);
  assert.deepEqual(foreignMembers, []);
});
