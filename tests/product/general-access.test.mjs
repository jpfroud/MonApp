import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';
import { createStore } from '../../server/store.mjs';
import { visitorServer } from '../support/visitor-guests.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const pin = person => ({ 'X-Canevif-Account': person.id });
const accounts = { generalAccessAccounts: true };

async function application(t, options = {}) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, options);
  t.after(async () => { await app.close(); await database.close(); });
  const call = (person, path, method = 'GET', body, headers = pin(person)) => request(app.url, path, { cookie: person.cookie, method, body, headers });
  const people = names => Promise.all(names.map(name => account(app.url, name)));
  const path = board => `/api/boards/${board.id}`;
  const rows = sql => { const db = new DatabaseSync(database.path, { readOnly: true }); try { return db.prepare(sql).all(); } finally { db.close(); } };
  return {
    app, call, people, path, database, rows,
    open: (person, board) => call(person, path(board)),
    join: (person, board) => call(person, `${path(board)}/general-access`, 'POST', {}),
    read: (person, board) => call(person, `${path(board)}/general-access`),
    set: (person, board, audience, role) => call(person, `${path(board)}/general-access`, 'PUT', { audience, role }),
    share: (owner, board, person, role) => call(owner, `${path(board)}/share`, 'POST', { email: person.email, role }),
    remove: (owner, board, person, restrict = '') => call(owner, `${path(board)}/share?email=${encodeURIComponent(person.email)}${restrict}`, 'DELETE'),
    async board(owner, spaceId) { return (await call(owner, '/api/boards', 'POST', { name: 'Atelier', ...(spaceId && { spaceId }) })).data.board; },
    async organization(owner, members) {
      const { organization } = (await call(owner, '/api/organizations', 'POST', { name: 'Studio Nord' })).data;
      const spaces = [];
      for (const name of ['Projets', 'Réserve']) spaces.push((await call(owner, `/api/organizations/${organization.id}/spaces`, 'POST', { name })).data.space);
      for (const person of members) {
        const { token } = (await call(owner, `/api/organizations/${organization.id}/invites`, 'POST')).data;
        assert.equal((await call(person, '/api/organization-invites/redeem', 'POST', { token })).status, 200);
      }
      return { organization, spaces, audit: async type => (await call(owner, `/api/organizations/${organization.id}/audit?type=${type}`)).data.events };
    },
  };
}

const closed = client => client.socket.readyState === 3 ? Promise.resolve() : once(client.socket, 'close', { signal: AbortSignal.timeout(4_000) });

test('only the owner sets the general access, and every other role is refused by the server', { timeout: 30_000 }, async t => {
  const { call, people, path, read, set, share, board: create, join } = await application(t, accounts);
  const [owner, editor, commenter, viewer, stranger] = await people(['Lou', 'Nour', 'Ari', 'Sam', 'Max']);
  const board = await create(owner);
  for (const [person, role] of [[editor, 'editor'], [commenter, 'commenter'], [viewer, 'viewer']]) assert.equal((await share(owner, board, person, role)).status, 200);
  assert.deepEqual((await read(owner, board)).data, { general: null, accountsAvailable: true });
  for (const [person, status] of [[editor, 403], [commenter, 403], [viewer, 403], [stranger, 404]]) {
    assert.equal((await set(person, board, 'accounts', 'viewer')).status, status);
    assert.equal((await set(person, board, 'restricted')).status, status);
    assert.equal((await read(person, board)).status, status === 403 ? 200 : 404);
  }
  // Un onglet resté sur un autre compte ne règle rien et n’entre nulle part.
  for (const headers of [{}, pin(editor)]) for (const [method, body] of [['PUT', { audience: 'accounts', role: 'viewer' }], ['POST', {}], ['GET', undefined]]) {
    assert.equal((await call(owner, `${path(board)}/general-access`, method, body, headers)).data.code, 'board_account_changed');
  }
  for (const body of [{}, { audience: 'accounts' }, { audience: 'accounts', role: 'owner' }, { audience: 'restricted', role: 'viewer' }, { audience: 'public', role: 'viewer' },
    { audience: 'accounts', role: 'viewer', boardId: board.id }]) assert.equal((await call(owner, `${path(board)}/general-access`, 'PUT', body)).status, 400);
  assert.equal((await set(owner, board, 'members', 'viewer')).data.code, 'general_access_unavailable');
  assert.deepEqual((await read(owner, board)).data.general, null);
  assert.equal((await join(stranger, board)).status, 404);
});

test('each level lets in the people it covers with exactly its right, and keeps a stronger one', { timeout: 30_000 }, async t => {
  const { app, call, people, path, open, join, set, share, board: create } = await application(t, accounts);
  const [owner, editor, viewer, first, second, third] = await people(['Lou', 'Nour', 'Sam', 'Ari', 'Max', 'Zoé']);
  const board = await create(owner);
  await share(owner, board, editor, 'editor');
  await share(owner, board, viewer, 'viewer');
  const refused = await join(first, board);
  assert.deepEqual([refused.status, refused.data], [404, (await join(first, { id: crypto.randomUUID() })).data]);

  assert.equal((await set(owner, board, 'accounts', 'viewer')).status, 200);
  assert.equal((await open(first, board)).status, 404);
  assert.deepEqual((await join(first, board)).data, { changed: true, arrived: true });
  assert.equal((await open(first, board)).data.board.role, 'viewer');
  // Lire ne permet ni de commenter ni d’écrire ; commenter ne permet pas d’écrire.
  const comment = person => call(person, `${path(board)}/comments`, 'POST', { id: crypto.randomUUID(), text: 'Bonjour', x: 0, y: 0 });
  assert.equal((await comment(first)).status, 403);
  const rename = person => call(person, path(board), 'PATCH', { name: 'Autre nom' });
  assert.equal((await rename(first)).status, 403);
  await set(owner, board, 'accounts', 'commenter');
  assert.equal((await join(second, board)).status, 200);
  assert.equal((await open(second, board)).data.board.role, 'commenter');
  assert.equal((await rename(second)).status, 403);
  await set(owner, board, 'accounts', 'editor');
  assert.equal((await join(third, board)).status, 200);
  assert.equal((await open(third, board)).data.board.role, 'editor');

  // Baisser le réglage ne change pas les personnes entrées ; le relever élève qui rouvre le lien, jamais l’inverse.
  await set(owner, board, 'accounts', 'commenter');
  assert.equal((await open(third, board)).data.board.role, 'editor');
  assert.equal((await open(editor, board)).data.generalAccessRaise, undefined);
  assert.equal((await open(viewer, board)).data.generalAccessRaise, true);
  assert.deepEqual((await join(viewer, board)).data, { changed: true, arrived: false });
  for (const [person, role] of [[editor, 'editor'], [owner, 'owner'], [viewer, 'commenter']]) {
    assert.deepEqual((await join(person, board)).data, { changed: false, arrived: false });
    assert.equal((await open(person, board)).data.board.role, role);
  }
  // Sans compte, rien n’entre.
  assert.equal((await request(app.url, `${path(board)}/general-access`, { method: 'POST', body: {}, headers: pin(first) })).status, 401);
  await set(owner, board, 'restricted');
  const late = (await people(['Tim']))[0];
  assert.equal((await join(late, board)).status, 404);
  assert.equal((await open(first, board)).status, 200);
});

test('the account level is off by default, and a stored one opens to nobody while it is off', { timeout: 30_000 }, async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, accounts);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, entered, stranger] = await Promise.all(['Lou', 'Nour', 'Max'].map(name => account(app.url, name)));
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: pin(person) });
  const { board } = (await call(owner, '/api/boards', 'POST', { name: 'Atelier' })).data;
  const path = `/api/boards/${board.id}/general-access`;
  assert.equal((await call(owner, path, 'PUT', { audience: 'accounts', role: 'editor' })).status, 200);
  assert.equal((await call(entered, path, 'POST', {})).status, 200);
  await app.close();
  app = await startServer(database.path);
  assert.deepEqual((await call(owner, path)).data, { general: { audience: 'accounts', role: 'editor', active: false }, accountsAvailable: false });
  assert.equal((await call(stranger, path, 'POST', {})).status, 404);
  assert.equal((await call(entered, `/api/boards/${board.id}`)).data.board.role, 'editor');
  assert.equal((await call(owner, path, 'PUT', { audience: 'accounts', role: 'viewer' })).status, 409);
  assert.deepEqual((await call(owner, path, 'PUT', { audience: 'restricted' })).data, { general: null, accountsAvailable: false });
});

test('the member level covers the organization beyond the room, never an outsider or a former member', { timeout: 30_000 }, async t => {
  const { call, people, open, join, set, read, organization, board: create, app } = await application(t, accounts);
  const [owner, member, former, stranger] = await people(['Lou', 'Nour', 'Ari', 'Max']);
  const { organization: { id }, spaces: [space], audit } = await organization(owner, [member, former]);
  const board = await create(owner, space.id);
  assert.equal((await set(owner, board, 'accounts', 'viewer')).data.code, 'general_access_unavailable');
  assert.deepEqual((await set(owner, board, 'members', 'commenter')).data,
    { general: { audience: 'members', role: 'commenter', active: true }, accountsAvailable: false, organizationName: 'Studio Nord' });
  // Le même réglage ne s’écrit ni ne se journalise deux fois.
  await set(owner, board, 'members', 'commenter');
  assert.equal((await call(owner, `/api/organizations/${id}/members/${former.id}`, 'DELETE')).status, 200);
  for (const person of [stranger, former]) assert.equal((await join(person, board)).status, 404);
  assert.deepEqual((await Promise.all([join(member, board), join(member, board)])).map(({ data }) => data.changed).sort(), [false, true]);
  for (let index = 0; index < 100; index++) assert.equal((await join(member, board)).data.changed, false);
  assert.equal((await open(member, board)).data.board.role, 'commenter');
  assert.deepEqual((await audit('board.general_access.joined')).map(event => [event.actorId, event.subjectId, event.previousRole, event.role]), [[member.id, member.id, null, 'commenter']]);
  assert.deepEqual((await audit('board.general_access.changed')).map(event => [event.actorId, event.previousRole, event.role]), [[owner.id, null, 'commenter']]);
  assert.equal((await audit('board.member.role_changed')).length, 0);

  // Un départ de l’organisation ferme le tableau et coupe la page ouverte, malgré l’accès général.
  const live = connectBoard(app.url, board.id, member.cookie);
  await live.next(({ type }) => type === 'snapshot');
  const ended = closed(live);
  assert.equal((await call(owner, `/api/organizations/${id}/members/${member.id}`, 'DELETE')).status, 200);
  await ended;
  assert.equal((await join(member, board)).status, 404);
  assert.deepEqual([(await read(member, board)).status, (await set(member, board, 'members', 'editor')).status], [404, 404]);
});

test('removing someone cuts their open page, and only the combined removal keeps them out', { timeout: 30_000 }, async t => {
  const { app, call, people, path, open, join, set, read, remove, board: create } = await application(t, accounts);
  const [owner, guest, other] = await people(['Lou', 'Nour', 'Max']);
  const board = await create(owner);
  await set(owner, board, 'accounts', 'editor');
  const enter = async person => {
    assert.equal((await join(person, board)).status, 200);
    const live = connectBoard(app.url, board.id, person.cookie);
    await live.next(({ type }) => type === 'snapshot');
    return live;
  };
  const first = closed(await enter(guest));
  assert.equal((await remove(owner, board, guest)).status, 200);
  await first;
  assert.equal((await open(guest, board)).status, 404);
  // Le lien le laisse revenir : la fenêtre propose donc de fermer aussi l’entrée.
  const again = closed(await enter(guest));
  const staying = await enter(other);
  assert.equal((await remove(owner, board, guest, '&restrict=oui')).status, 400);
  assert.equal((await remove(other, board, guest, '&restrict=1')).status, 403);
  // Ni un commentateur ni un lecteur ne ferme l’entrée par un retrait ou un changement de droit.
  const lower = (person, member, expectedRole, role, restrict) => call(person, `${path(board)}/share`, 'PATCH', { userId: member.id, role, expectedRole, restrict });
  for (const [from, to] of [['editor', 'commenter'], ['commenter', 'viewer']]) {
    assert.equal((await lower(owner, other, from, to)).status, 200);
    assert.equal((await remove(other, board, guest, '&restrict=1')).status, 403);
    assert.equal((await lower(other, guest, 'editor', 'viewer', true)).status, 403);
  }
  assert.equal((await lower(owner, other, 'viewer', 'editor')).status, 200);
  assert.notEqual((await read(owner, board)).data.general, null);
  assert.equal((await remove(owner, board, guest, '&restrict=1')).status, 200);
  await again;
  assert.equal((await read(owner, board)).data.general, null);
  for (const answer of [await join(guest, board), await open(guest, board)]) assert.equal(answer.status, 404);
  // Qui est entré reste, sa page aussi.
  assert.equal(staying.socket.readyState, 1);
  assert.equal((await open(other, board)).data.board.role, 'editor');
  await staying.close();
  assert.equal((await call(guest, `${path(board)}/share?email=${encodeURIComponent(other.email)}`, 'DELETE')).status, 404);
});

test('archiving, moving, handing over or copying a board never carries its general access', { timeout: 30_000 }, async t => {
  const { call, people, path, join, set, read, share, organization, board: create, open, rows } = await application(t, accounts);
  const [owner, heir, stranger] = await people(['Lou', 'Nour', 'Max']);
  const handed = await create(owner);
  await share(owner, handed, heir, 'editor');
  await set(owner, handed, 'accounts', 'viewer');
  const copy = (await call(owner, `${path(handed)}/duplicate`, 'POST', {})).data.board;
  assert.equal((await read(owner, copy)).data.general, null);
  assert.equal((await call(owner, `${path(handed)}/ownership`, 'POST', { userId: heir.id })).status, 200);
  assert.equal((await read(heir, handed)).data.general, null);
  assert.equal((await join(stranger, handed)).status, 404);

  const archived = await create(owner);
  await set(owner, archived, 'accounts', 'viewer');
  assert.equal((await call(owner, path(archived), 'DELETE')).status, 200);
  assert.equal((await join(stranger, archived)).status, 404);
  assert.equal((await call(owner, `${path(archived)}/restore`, 'POST', {})).status, 200);
  assert.equal((await read(owner, archived)).data.general, null);
  assert.equal((await join(stranger, archived)).status, 404);

  const { spaces: [space, destination] } = await organization(owner, [heir]);
  const moved = await create(owner, space.id);
  await set(owner, moved, 'members', 'viewer');
  await call(owner, `${path(moved)}/invite`, 'POST', { role: 'viewer' });
  const { draftScope } = (await open(owner, moved)).data;
  const preview = (await call(owner, `${path(moved)}/space-move/preview`, 'POST', { destinationSpaceId: destination.id, draftScope })).data.preview;
  assert.deepEqual([preview.invitationsToExpire, preview.closesGeneralAccess], [1, true]);
  assert.equal((await call(owner, `${path(moved)}/space-move`, 'POST', { destinationSpaceId: destination.id, draftScope, previewToken: preview.token })).status, 200);
  assert.equal((await read(owner, moved)).data.general, null);
  assert.equal((await join(heir, moved)).status, 404);
  assert.deepEqual(rows("SELECT token_hash FROM board_invites WHERE token_hash LIKE 'general:%'"), []);
});

test('the reserved line is never an invitation: it is neither counted, cancelled nor redeemed', { timeout: 30_000 }, async t => {
  const { call, people, path, join, set, read, rows, board: create } = await application(t, accounts);
  const [owner, guest] = await people(['Lou', 'Nour']);
  const board = await create(owner);
  await set(owner, board, 'accounts', 'viewer');
  await set(owner, board, 'accounts', 'editor');
  assert.equal(rows('SELECT * FROM board_invites').length, 1);
  assert.equal((await call(guest, '/api/invites/redeem', 'POST', { token: `general:accounts:${board.id}` })).status, 400);
  for (let index = 0; index < 50; index++) assert.equal((await call(owner, `${path(board)}/invite`, 'POST', { role: 'viewer' })).status, 201);
  assert.equal((await call(owner, `${path(board)}/invite`, 'POST', { role: 'viewer' })).status, 409);
  assert.deepEqual((await call(owner, `${path(board)}/invite`, 'DELETE')).data, { cancelled: 50 });
  assert.equal((await read(owner, board)).data.general.role, 'editor');
  assert.equal((await join(guest, board)).status, 200);
});

test('entering by the link is rate limited for each account', { timeout: 30_000 }, async t => {
  const { people, join, board: create } = await application(t, { authRateLimit: true });
  const [owner, guest, other] = await people(['Lou', 'Nour', 'Max']);
  const board = await create(owner);
  const statuses = [];
  for (let index = 0; index < 1_010; index++) statuses.push((await join(guest, board)).status);
  // Au-delà de sa part, un compte n’entame plus celle de son adresse réseau.
  assert.deepEqual([...new Set(statuses.slice(0, 60)), ...new Set(statuses.slice(60))], [404, 429]);
  assert.equal((await join(other, board)).status, 404);
});

test('a suspended account does not enter, nor does anyone enter the board of a suspended owner', { timeout: 30_000 }, async t => {
  const { database, call, people, join, set, open, share, organization, board: create, app } = await application(t, accounts);
  const [owner, suspended, member, entered] = await people(['Lou', 'Nour', 'Ari', 'Sam']);
  const { organization: { id }, spaces: [space] } = await organization(owner, [suspended, member, entered]);
  const shared = await create(owner, space.id), personal = await create(owner);
  await set(owner, shared, 'members', 'editor');
  await set(owner, personal, 'accounts', 'viewer');
  assert.equal((await join(entered, shared)).status, 200);
  const write = (sql, ...values) => { const db = new DatabaseSync(database.path); try { db.prepare(sql).run(...values); } finally { db.close(); } };
  write('INSERT INTO scim_directories (id, organization_id) VALUES (?, ?)', 'annuaire', id);
  const suspend = person => write("INSERT INTO scim_directory_users VALUES (?, 'annuaire', NULL, 0, '2026-01-01', '2026-01-01')", person.id);
  suspend(suspended);
  for (const board of [shared, personal]) assert.equal((await join(suspended, board)).status, 401);
  assert.equal((await join(member, shared)).status, 200);
  suspend(owner);
  const newcomer = (await people(['Zoé']))[0];
  assert.equal((await join(newcomer, personal)).status, 404);
  assert.equal((await open(entered, shared)).status, 200);
});

test('required single sign-on is asked only of the people the link covers', async t => {
  const database = await temporaryDatabase();
  t.after(database.close);
  const created = Date.UTC(2026, 11, 22, 9), expires = created + 86_400_000;
  const issuer = 'https://identity.example.test/oidc';
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
  const bootstrap = createStore(database.path);
  const [owner, member, stranger] = ['proprietaire', 'membre', 'inconnu'].map(name => bootstrap.createUser(name, `${name}@example.test`, 'fixture-unused'));
  const organization = bootstrap.organizations.create(owner.id, 'Studio');
  const space = bootstrap.organizations.createSpace(organization.id, owner.id, 'Projets');
  const open = bootstrap.createBoard(owner.id, 'Ouvert', space.id), closedBoard = bootstrap.createBoard(owner.id, 'Restreint', space.id);
  bootstrap.generalAccess.set(open.id, owner.id, { audience: 'members', role: 'viewer' });
  bootstrap.replaceSession(null, 'password-session', member.id, created, expires, 'password');
  bootstrap.close();
  const db = new DatabaseSync(database.path);
  db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')").run(organization.id, member.id);
  db.exec(organizationSsoPolicySchema);
  db.prepare(`INSERT INTO organization_sso_policies
    (organization_id,enforced,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds) VALUES (?,1,?,?,?,120)`)
    .run(organization.id, issuer, profile.fingerprint, created / 1000);
  for (const person of [owner, member]) db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
    .run(issuer, `sujet-${person.id}`, person.id, new Date(created).toISOString());
  db.close();
  t.mock.method(Date, 'now', () => created);
  const store = createStore(database.path, undefined, undefined, undefined, { organizationSsoProfile: profile, organizationSsoRuntime: true, organizationSsoNow: () => created });
  t.after(() => store.close());
  const principal = (person, sessionHash) => ({ kind: 'member', accountId: person.id, sessionHash, accountPins: [person.id] });
  const enter = (board, person, hash) => () => store.generalAccess.join(board.id, person.id, principal(person, hash));
  assert.throws(enter(open, member, 'password-session'), { code: 'organization_sso_required' });
  assert.equal(store.access(open.id, member.id), null);
  assert.throws(enter(open, stranger, 'password-session'), { code: 'board_not_found' });
  assert.throws(enter(closedBoard, member, 'password-session'), { code: 'board_not_found' });
  const hash = '2'.repeat(64);
  assert.ok(store.replaceVerifiedOidcSession('password-session', hash, member.id, created, expires, { issuer, authTime: created / 1000, verifiedAt: created,
    profileFingerprint: profile.fingerprint, subjectFingerprint: organizationSsoSubjectFingerprint(issuer, `sujet-${member.id}`) }));
  assert.deepEqual(enter(open, member, hash)(), { changed: true, arrived: true });
});

test('a closed visitor link cuts the open visit, and the general access gives a visitor nothing without an account', { timeout: 30_000 }, async t => {
  const server = await visitorServer(t, { generalAccessAccounts: true });
  const owner = await server.account('Lou');
  const boardId = await server.board(owner, 'Atelier ouvert');
  const link = await server.link(owner, boardId);
  const guest = await server.guest(link);
  const visit = await guest.live();
  const ended = once(visit.ws, 'close', { signal: AbortSignal.timeout(4_000) });
  assert.equal((await server.call(`/api/boards/${boardId}/general-access`, { cookie: guest.cookie, method: 'POST', body: {} })).status, 401);
  assert.equal((await server.call(`/api/boards/${boardId}/visitor-link/${link.id}`, { ...owner, method: 'DELETE' })).status, 200);
  await ended;
  assert.notEqual((await server.call('/api/visitors/board', { cookie: guest.cookie, headers: guest.headers })).status, 200);
  // Avec l’adresse du tableau, un compte neuf reste dehors tant que rien n’est ouvert.
  const registered = await server.account('Visiteur inscrit');
  const enter = () => server.call(`/api/boards/${boardId}/general-access`, { ...registered, method: 'POST', body: {} });
  assert.equal((await enter()).status, 404);
  assert.equal((await server.call(`/api/boards/${boardId}/general-access`, { ...owner, method: 'PUT', body: { audience: 'accounts', role: 'viewer' } })).status, 200);
  assert.equal((await server.call(`/api/boards/${boardId}/general-access`, { cookie: guest.cookie, method: 'POST', body: {} })).status, 401);
  assert.deepEqual((await enter()).data, { changed: true, arrived: true });
});

test('a lowered right holds only once the entry is closed with it, in one step', { timeout: 30_000 }, async t => {
  const { call, people, path, join, open, set, read, share, board: create } = await application(t, accounts);
  const [owner, member] = await people(['Lou', 'Nour']);
  const board = await create(owner);
  await share(owner, board, member, 'editor');
  await set(owner, board, 'accounts', 'editor');
  const lower = (expectedRole, restrict) => call(owner, `${path(board)}/share`, 'PATCH', { userId: member.id, role: 'viewer', expectedRole, restrict });
  assert.equal((await lower('editor')).status, 200);
  assert.equal((await open(member, board)).data.generalAccessRaise, true);
  assert.equal((await join(member, board)).data.changed, true);
  // Une demande dépassée ne ferme pas l’entrée à moitié.
  assert.equal((await lower('commenter', true)).status, 409);
  assert.equal((await lower('editor', 'oui')).status, 400);
  assert.equal((await read(owner, board)).data.general.role, 'editor');
  assert.equal((await lower('editor', true)).status, 200);
  assert.equal((await read(owner, board)).data.general, null);
  assert.equal((await join(member, board)).status, 404);
  assert.deepEqual([(await open(member, board)).data.board.role, (await open(member, board)).data.generalAccessRaise], ['viewer', undefined]);
});
