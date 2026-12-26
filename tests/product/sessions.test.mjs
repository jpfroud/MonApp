import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const endpoint = '/api/auth/sessions';
const password = 'Local-fixture-password';
const hash = (cookie) => createHash('sha256').update(cookie.split('=')[1]).digest('hex');

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const call = (path, cookie, method = 'GET', body) => request(app.url, path, { cookie, method, body });
  async function register(name) {
    const email = `${name.toLowerCase()}@example.test`;
    const response = await call('/api/auth/register', undefined, 'POST', { email, name, password });
    assert.equal(response.status, 201);
    return { ...response.data.user, cookie: response.cookie };
  }
  async function login(user) {
    const response = await call('/api/auth/login', undefined, 'POST', { email: user.email, password });
    assert.equal(response.status, 200);
    return response.cookie;
  }
  return {
    database, call, register, login,
    socket: (boardId, cookie) => connectBoard(app.url, boardId, cookie),
    origin: () => app.url,
    async stop() { await app.close(); },
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

test('session list is private, paginated and revokes the selected live socket without ending the current session', { timeout: 15_000 }, async (t) => {
  const { call, register, login, socket, origin, restart } = await fixture(t);
  assert.equal((await call(endpoint)).status, 401);
  const owner = await register('Nour');
  const other = await register('Camille');
  const selectedCookie = await login(owner);
  const remainingCookie = await login(owner);
  const subsequentCookie = await login(owner);
  const ownerCookie = owner.cookie;
  const list = (cookie, query = '') => call(endpoint + query, cookie);
  const currentId = async (cookie) => (await list(cookie, '?limit=1')).data.sessions[0].id;
  const foreignId = await currentId(other.cookie);
  const selectedId = await currentId(selectedCookie);
  const ownId = await currentId(ownerCookie);
  assert.match(ownId, /^[a-f0-9]{32}$/);
  assert.notEqual(ownId, hash(ownerCookie));
  const complete = (await list(ownerCookie)).data;
  assert.equal(complete.sessions.length, 4);
  assert.equal(complete.sessions[0].id, ownId);
  assert.deepEqual(complete.sessions.filter(({ current }) => current).map(({ id }) => id), [ownId]);
  assert.equal(complete.sessions.some(({ id }) => id === foreignId), false);
  for (const session of complete.sessions) {
    assert.deepEqual(Object.keys(session).sort(), ['authMethod', 'createdAt', 'current', 'expiresAt', 'id']);
    assert.equal(session.authMethod, 'password');
    assert.equal(Date.parse(session.expiresAt) - Date.parse(session.createdAt), 7 * 24 * 60 * 60 * 1000);
  }
  const first = (await list(ownerCookie, '?limit=1')).data;
  const second = (await list(ownerCookie, `?limit=2&cursor=${first.nextCursor}`)).data;
  const third = (await list(ownerCookie, `?cursor=${second.nextCursor}`)).data;
  assert.deepEqual([...first.sessions, ...second.sessions, ...third.sessions], complete.sessions);
  assert.equal(third.nextCursor, null);
  assert.equal((await list(ownerCookie, `?cursor=${foreignId}`)).data.code, 'session_cursor_changed');
  assert.equal((await call(`${endpoint}/${foreignId}`, ownerCookie, 'DELETE')).status, 404);
  assert.equal((await call(`${endpoint}/${ownId}`, ownerCookie, 'DELETE')).data.code, 'current_session');
  const foreignOrigin = await fetch(`${origin()}${endpoint}/${selectedId}`, {
    method: 'DELETE', headers: { Cookie: ownerCookie, Origin: 'https://another.example' },
  });
  assert.equal(foreignOrigin.status, 403);

  const { board } = (await call('/api/boards', ownerCookie, 'POST', { name: 'Contrôle des sessions' })).data;
  const current = socket(board.id, ownerCookie);
  const selected = socket(board.id, selectedCookie);
  const remaining = socket(board.id, remainingCookie);
  t.after(async () => { await current.close(); await selected.close(); await remaining.close(); });
  await Promise.all([current.open, selected.open, remaining.open]);
  const selectedClosed = once(selected.socket, 'close');
  assert.deepEqual((await call(`${endpoint}/${selectedId}`, ownerCookie, 'DELETE')).data, { endedCount: 1 });
  const [code, reason] = await selectedClosed;
  assert.equal(code, 1008);
  assert.equal(reason.toString(), 'Session ended');
  assert.equal((await list(selectedCookie)).status, 401);
  assert.equal((await list(remainingCookie)).status, 200);
  assert.equal((await list(ownerCookie, `?cursor=${selectedId}`)).data.code, 'session_cursor_changed');
  assert.equal((await call(`${endpoint}/${selectedId}`, ownerCookie, 'DELETE')).status, 404);
  const remainingClosed = once(remaining.socket, 'close');
  const all = await call(endpoint, ownerCookie, 'DELETE');
  assert.deepEqual(all.data, { endedCount: 2 });
  assert.equal(all.cookie, undefined);
  assert.equal((await remainingClosed)[0], 1008);
  assert.equal(current.socket.readyState, 1);
  assert.equal((await list(subsequentCookie)).status, 401);
  assert.deepEqual((await call(endpoint, ownerCookie, 'DELETE')).data, { endedCount: 0 });
  await restart();
  assert.deepEqual((await list(ownerCookie)).data, { sessions: first.sessions, nextCursor: null });
  assert.equal((await list(other.cookie)).data.sessions[0].id, foreignId);
  assert.equal((await list(selectedCookie)).status, 401);
});

test('legacy session cookies and expiry survive migration while creation dates stay unknown', { timeout: 15_000 }, async (t) => {
  const { database, call, register, login, stop, restart } = await fixture(t);
  const owner = await register('Nour');
  const olderCookie = await login(owner);
  const current = (await call(endpoint, owner.cookie)).data.sessions[0];
  await stop();
  const old = new DatabaseSync(database.path);
  try {
    old.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(Date.now() - 1, hash(olderCookie));
    old.exec('DROP TABLE session_metadata');
  } finally {
    old.close();
  }
  await restart();
  const migrated = (await call(endpoint, owner.cookie)).data;
  assert.equal(migrated.sessions.length, 1);
  const [legacy] = migrated.sessions;
  assert.equal(legacy.createdAt, null);
  assert.equal(legacy.expiresAt, current.expiresAt);
  assert.equal(legacy.authMethod, 'legacy');
  assert.ok(legacy.current);
  assert.equal((await call(endpoint, olderCookie)).status, 401);
  const fresh = await login(owner);
  await restart();
  const after = (await call(endpoint, owner.cookie)).data.sessions;
  assert.deepEqual(after[0], legacy);
  assert.ok(Date.parse(after[1].createdAt));
  assert.equal(after[1].authMethod, 'password');
  assert.equal((await call(endpoint, fresh)).data.sessions[0].id, after[1].id);
  assert.deepEqual((await call(endpoint, fresh, 'DELETE')).data, { endedCount: 1 });
  assert.equal((await call(endpoint, owner.cookie)).status, 401);
});

test('session cleanup defers SQLite contention without accepting expired sessions and retries successfully', async (t) => {
  const database = await temporaryDatabase();
  const store = createStore(database.path);
  const peer = new DatabaseSync(database.path);
  t.after(async () => { peer.close(); store.close(); await database.close(); });
  const owner = store.createUser('Nour', 'nour@example.test', 'synthetic');
  const expired = '4'.repeat(64);
  const active = '5'.repeat(64);
  const now = Date.now();
  store.replaceSession(null, expired, owner.id, now - 60_000, now - 1, 'password');
  store.replaceSession(null, active, owner.id, now, now + 60_000, 'password');
  const savedSession = peer.prepare('SELECT 1 FROM sessions WHERE token_hash = ?');

  peer.exec('BEGIN IMMEDIATE');
  try {
    assert.equal(store.deleteExpiredSessions(), undefined);
    assert.ok(savedSession.get(expired));
    assert.equal(store.sessionInfo(expired), null);
    assert.equal(store.sessionInfo(active)?.user.id, owner.id);
  } finally { peer.exec('ROLLBACK'); }

  peer.exec("CREATE TRIGGER block_cleanup_fixture BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'synthetic cleanup failure'); END");
  assert.throws(() => store.deleteExpiredSessions(), /synthetic cleanup failure/);
  peer.exec('DROP TRIGGER block_cleanup_fixture');

  assert.equal(store.deleteExpiredSessions().changes, 1);
  assert.equal(savedSession.get(expired), undefined);
  assert.equal(store.sessionInfo(expired), null);
  assert.equal(store.sessionInfo(active)?.user.id, owner.id);
  assert.equal(store.deleteExpiredSessions(), undefined);
});

test('preexisting session metadata survives migration and a failed rotation preserves the previous cookie', { timeout: 15_000 }, async t => {
  const { database, call, register, stop, restart } = await fixture(t);
  const owner = await register('Nour');
  const [issued] = (await call(endpoint, owner.cookie)).data.sessions;
  assert.equal(issued.authMethod, 'password');
  await stop();
  const old = new DatabaseSync(database.path);
  try { old.exec('ALTER TABLE session_metadata DROP COLUMN auth_method'); }
  finally { old.close(); }
  await restart();
  const migrated = { sessions: [{ ...issued, authMethod: 'legacy' }], nextCursor: null };
  assert.deepEqual((await call(endpoint, owner.cookie)).data, migrated);

  const credentials = { email: owner.email, password };
  const rotate = () => call('/api/auth/login', owner.cookie, 'POST', credentials);
  const sql = new DatabaseSync(database.path);
  try {
    sql.exec("CREATE TRIGGER fail_auth_method_fixture BEFORE INSERT ON session_metadata WHEN NEW.auth_method = 'password' BEGIN SELECT RAISE(ABORT, 'synthetic session metadata failure'); END");
    const failed = await rotate();
    assert.equal(failed.status, 500);
    assert.equal(failed.data.code, 'internal_error');
    assert.equal(failed.cookie, undefined);
    assert.deepEqual((await call(endpoint, owner.cookie)).data, migrated);
    assert.deepEqual(sql.prepare('SELECT token_hash FROM sessions').all().map(row => row.token_hash), [hash(owner.cookie)]);
  } finally {
    try { sql.exec('DROP TRIGGER IF EXISTS fail_auth_method_fixture'); }
    finally { sql.close(); }
  }

  const rotated = await rotate();
  assert.equal(rotated.status, 200);
  assert.ok(rotated.cookie);
  assert.notEqual(rotated.cookie, owner.cookie);
  assert.equal((await call(endpoint, owner.cookie)).status, 401);
  const { sessions } = (await call(endpoint, rotated.cookie)).data;
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].current, true);
  assert.equal(sessions[0].authMethod, 'password');
  assert.notEqual(sessions[0].id, issued.id);
});

test('session issuer proof is private to its session and rolls back with a failed rotation', async (t) => {
  const database = await temporaryDatabase();
  let store = createStore(database.path);
  t.after(async () => { store?.close(); await database.close(); });
  const owner = store.createUser('Nour', 'nour@example.test', 'synthetic');
  const other = store.createUser('Camille', 'camille@example.test', 'synthetic');
  const legacy = '1'.repeat(64);
  const before = '2'.repeat(64);
  const after = '3'.repeat(64);
  const now = Date.now();
  const expiresAt = now + 60_000;
  const proof = { issuer: 'https://login.example.test/issuer', verifiedAt: now };
  store.replaceSession(null, legacy, owner.id, now, expiresAt, 'oidc');
  store.close();
  store = null;
  const previousSchema = new DatabaseSync(database.path);
  try { previousSchema.exec('DROP TABLE session_oidc_proofs'); }
  finally { previousSchema.close(); }
  store = createStore(database.path);
  assert.ok(store.sessionInfo(legacy));
  assert.equal(store.sessionOidcProof(owner.id, legacy), null);
  store.replaceSession(null, before, owner.id, now, expiresAt, 'oidc', proof);
  assert.deepEqual(store.sessionOidcProof(owner.id, before), proof);
  assert.equal(store.sessionOidcProof(other.id, before), null);
  assert.equal(store.sessionOidcProof(owner.id, before, expiresAt), null);

  const sql = new DatabaseSync(database.path);
  try {
    sql.exec("CREATE TRIGGER block_oidc_proof_fixture BEFORE INSERT ON session_oidc_proofs BEGIN SELECT RAISE(ABORT, 'proof rejected'); END");
    assert.throws(() => store.replaceSession(before, after, owner.id, now, expiresAt, 'oidc', proof), /proof rejected/);
    assert.deepEqual(store.sessionOidcProof(owner.id, before), proof);
    assert.equal(store.sessionInfo(after), null);
    sql.exec('DROP TRIGGER block_oidc_proof_fixture');

    assert.throws(() => store.replaceSession(before, after, owner.id, now, expiresAt, 'password', proof), TypeError);
    store.replaceSession(before, after, owner.id, now, expiresAt, 'password');
    assert.equal(store.sessionInfo(before), null);
    assert.equal(store.sessionOidcProof(owner.id, after), null);
    assert.equal(sql.prepare('SELECT count(*) AS count FROM session_oidc_proofs').get().count, 0);
    assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { sql.close(); }
});

test('une page restée sur l’ancien compte ne ferme pas les sessions du nouveau', async t => {
  const { register, login, call, origin } = await fixture(t);
  const [camille, nour] = [await register('Camille'), await register('Nour')];
  const elsewhere = await login(nour);
  const end = (headers) => request(origin(), endpoint, { cookie: nour.cookie, method: 'DELETE', headers });
  const refused = await end({ 'X-Canevif-Account': camille.id });
  assert.deepEqual([refused.status, refused.data.code], [403, 'account_changed']);
  assert.equal((await call('/api/boards', elsewhere)).status, 200);
  assert.deepEqual((await end({ 'X-Canevif-Account': nour.id })).data, { endedCount: 1 });
  assert.equal((await call('/api/boards', elsewhere)).status, 401);
  assert.equal((await end({})).status, 200, 'une page plus ancienne n’envoie pas l’en-tête');
});
