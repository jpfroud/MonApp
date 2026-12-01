import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createMonAppServer } from '../../server/index.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://atelier-recette.example.test:8443';
const host = new URL(origin).host;
const foreignOrigin = 'https://exterieur-recette.example.test';
const cookieName = '__Host-monapp_activity';
const joinPath = '/api/audience/join';
const roundPath = '/api/audience/round';
const sessionPath = '/api/audience/session';

function withAudienceEnvironment(settings, start) {
  const previous = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('MONAPP_')));
  try {
    for (const key of Object.keys(previous)) delete process.env[key];
    Object.assign(process.env, settings);
    return start();
  } finally {
    for (const key of Object.keys(settings)) delete process.env[key];
    Object.assign(process.env, previous);
  }
}

function call(base, path, { method = 'GET', body, cookie, account, scope, ifNoneMatch, requestOrigin = origin } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const headers = { Host: host, ...(requestOrigin !== null && { Origin: requestOrigin }),
    ...(cookie && { Cookie: cookie }), ...(account && { 'X-MonApp-Account': account }),
    ...(scope && { 'X-MonApp-Activity-Session': scope }),
    ...(ifNoneMatch && { 'If-None-Match': ifNoneMatch }),
    ...(payload !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }) };
  return new Promise((resolve, reject) => {
    const outgoing = request(`${base}${path}`, { method, headers, agent: false, timeout: 5_000 }, response => {
      response.setEncoding('utf8');
      let raw = '';
      response.on('data', chunk => { raw += chunk; });
      response.on('error', reject);
      response.on('end', () => {
        try {
          const data = raw || response.statusCode !== 304 ? JSON.parse(raw) : undefined;
          resolve({ status: response.statusCode, data, cookies: response.headers['set-cookie'] ?? [],
            cache: response.headers['cache-control'], etag: response.headers.etag, bytes: Buffer.byteLength(raw) });
        } catch { reject(new Error('La réponse de recette ne contient pas de JSON valide.')); }
      });
    });
    outgoing.on('error', reject);
    outgoing.on('timeout', () => outgoing.destroy(new Error('La requête de recette a expiré.')));
    outgoing.end(payload);
  });
}

async function expectStatus(pending, status, errorCode) {
  const result = await pending;
  assert.equal(result.status, status);
  assert.equal(result.cache, 'no-store');
  if (errorCode) {
    assert.equal(result.data.code, errorCode);
    assert.equal(result.cookies.length, 0);
  }
  return result;
}

function guestCookie(result) {
  assert.equal(result.cookies.length, 1);
  const [pair, ...attributes] = result.cookies[0].split(/;\s*/u);
  assert.ok(new RegExp(`^${cookieName}=[A-Za-z0-9_-]{43}$`, 'u').test(pair), 'Cookie d’atelier distinct attendu.');
  for (const attribute of ['Path=/', 'HttpOnly', 'SameSite=Strict', 'Secure']) assert.ok(attributes.includes(attribute));
  assert.ok(attributes.some(attribute => /^Max-Age=[1-9]\d*$/u.test(attribute)));
  assert.ok(!attributes.some(attribute => /^Domain=/iu.test(attribute)));
  return pair;
}

function expectRoundTtl(data) {
  assert.ok(Number.isSafeInteger(data.expiresInMs) && data.expiresInMs > 0 && data.expiresInMs <= 15 * 60_000);
  return data.expiresInMs;
}

test('guest activities require a canonical HTTPS origin and secure cookies', () => {
  for (const [settings, secureCookies] of [
    [{ MONAPP_ACTIVITY_AUDIENCE: '1' }, true],
    [{ MONAPP_ACTIVITY_AUDIENCE: '1', MONAPP_PUBLIC_ORIGIN: origin }, false],
  ]) {
    assert.throws(() => withAudienceEnvironment(settings, () => createMonAppServer({ dbPath: ':memory:', secureCookies })),
      /requires secure cookies and a canonical HTTPS public origin/u);
  }
});

test('guest activity HTTP sessions, ballots and closed aggregate remain isolated and durable', { timeout: 18_000 }, async t => {
  const database = await temporaryDatabase();
  const start = (enabled = true) => withAudienceEnvironment({
    MONAPP_PUBLIC_ORIGIN: origin, MONAPP_VISITOR_LINKS: '1', ...(enabled && { MONAPP_ACTIVITY_AUDIENCE: '1' }),
  }, () => startServer(database.path, { secureCookies: true, staticDir: null }));
  let app = await start();
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const send = (path, options) => call(app.url, path, options);
  const post = (path, body, options) => send(path, { ...options, method: 'POST', body });
  const remove = (path, options) => send(path, { ...options, method: 'DELETE' });

  async function register(name) {
    const result = await expectStatus(post('/api/auth/register', {
      name, email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}`,
    }), 201);
    assert.equal(result.cookies.length, 1);
    return { id: result.data.user.id, cookie: result.cookies[0].split(';', 1)[0] };
  }
  const [owner, member] = await Promise.all([register('Propriétaire de recette'), register('Éditeur de recette')]);
  const authenticate = actor => ({ cookie: actor.cookie, account: actor.id });
  const ownerAccess = authenticate(owner);
  async function createBoard(name, spaceId) {
    const { data } = await expectStatus(post('/api/boards', { name, ...(spaceId && { spaceId }) }, ownerAccess), 201);
    return `/api/boards/${data.board.id}`;
  }
  const first = await createBoard('Atelier privé de recette');
  const second = await createBoard('Autre atelier de recette');
  const { data: invitation } = await expectStatus(post(`${first}/invite`, { role: 'editor' }, ownerAccess), 201);
  await expectStatus(post('/api/invites/redeem', { token: invitation.token }, authenticate(member)), 200);
  const beforeRevision = (await expectStatus(send(first, ownerAccess), 200)).data.revision;
  const settings = { minLabel: 'Faible', maxLabel: 'Fort', steps: 5 };
  async function startRound(board) {
    const id = randomUUID();
    const command = { action: 'start', id, kind: 'scale', prompt: 'Quel est le niveau de préparation ?', settings };
    await expectStatus(post(`${board}/activities`, command, ownerAccess), 200);
    return id;
  }
  const firstId = await startRound(first);
  const secondId = await startRound(second);
  const publicInvitation = `${first}/activities/audience`;
  const otherInvitation = `${second}/activities/audience`;
  const issue = { activityId: firstId, lifetimeMinutes: 15 };
  await expectStatus(post(publicInvitation, issue, { cookie: owner.cookie }), 403, 'activity_account_changed');
  await expectStatus(post(publicInvitation, issue, authenticate(member)), 403);
  await expectStatus(post(publicInvitation, issue, { ...ownerAccess, requestOrigin: null }), 403, 'invalid_origin');
  await expectStatus(post(publicInvitation, { ...issue, activityId: secondId }, ownerAccess), 409, 'activity_closed');
  const { data: invitationA } = await expectStatus(post(publicInvitation, issue, ownerAccess), 201);
  const { data: invitationB } = await expectStatus(post(otherInvitation, { ...issue, activityId: secondId }, ownerAccess), 201);
  assert.ok(/^[0-9A-HJKMNP-TV-Z]{10}$/u.test(invitationA.code), 'Code de recette valide attendu.');
  const ownerRead = (await expectStatus(send(publicInvitation, ownerAccess), 200)).data;
  assert.deepEqual(Object.keys(ownerRead), ['audience']);
  assert.deepEqual(Object.keys(ownerRead.audience).sort(), ['activityId', 'expiresAt', 'id']);
  assert.ok(ownerRead.audience.id === invitationA.audience.id);
  await expectStatus(post(publicInvitation, issue, ownerAccess), 409, 'activity_audience_exists');

  const { data: org } = await expectStatus(post('/api/organizations', { name: 'Organisation de recette' }, ownerAccess), 201);
  const { data: space } = await expectStatus(post(`/api/organizations/${org.organization.id}/spaces`, { name: 'Espace de recette' }, ownerAccess), 201);
  const organizationBoard = await createBoard('Tableau d’organisation', space.space.id);
  const organizationRound = await startRound(organizationBoard);
  await expectStatus(send(`${organizationBoard}/activities/audience`, ownerAccess), 404, 'activity_audience_unavailable');
  await expectStatus(post(`${organizationBoard}/activities/audience`, { activityId: organizationRound, lifetimeMinutes: 15 }, ownerAccess), 404,
    'activity_audience_unavailable');

  const { data: visitorLink } = await expectStatus(post(`${first}/visitor-link`, { durationHours: 1 }, ownerAccess), 201);
  const visitor = await expectStatus(post('/api/visitors/redeem', { token: visitorLink.token }), 200);
  assert.equal(visitor.cookies.length, 1);
  const visitorCookie = visitor.cookies[0].split(';', 1)[0];
  for (const requestOrigin of [null, foreignOrigin, [origin, origin]]) {
    await expectStatus(post(joinPath, { code: invitationA.code }, { requestOrigin }), 403, 'invalid_origin');
  }
  async function joinGuest(code, existing) {
    const response = await expectStatus(post(joinPath, { code }, existing), 200);
    assert.deepEqual(Object.keys(response.data).sort(), ['activity', 'scope']);
    assert.deepEqual(Object.keys(response.data.activity).sort(),
      ['active', 'closedAt', 'id', 'kind', 'myResponse', 'openedAt', 'prompt', 'results', 'settings']);
    return { cookie: guestCookie(response), scope: response.data.scope, activity: response.data.activity };
  }
  const firstGuest = await joinGuest(invitationA.code.toLowerCase());
  const secondGuest = await joinGuest(invitationA.code, { cookie: `${owner.cookie}; ${visitorCookie}` });
  assert.ok(firstGuest.scope !== secondGuest.scope && firstGuest.cookie !== secondGuest.cookie, 'Les sièges invités sont distincts.');
  const expectedTag = `"${firstGuest.scope}.${firstId}"`;
  const openRead = await expectStatus(send(roundPath, { ...firstGuest, ifNoneMatch: expectedTag }), 200);
  assert.equal(openRead.etag, undefined);
  assert.equal(openRead.data.activity.active, true);
  const initialTtl = expectRoundTtl(openRead.data);
  assert.equal(firstGuest.activity.myResponse, null);
  assert.equal(firstGuest.activity.results, null);
  assert.deepEqual((await expectStatus(send('/api/auth/me', firstGuest), 200)).data, { user: null });
  for (const path of [first, `${first}/activities`, '/api/visitors/board']) {
    await expectStatus(send(path, firstGuest), 401);
  }
  await expectStatus(post('/api/auth/draft-key', {}, firstGuest), 401);
  for (const cookie of [owner.cookie, visitorCookie, secondGuest.cookie, `${firstGuest.cookie}; ${firstGuest.cookie}`]) {
    await expectStatus(send(roundPath, { cookie, scope: firstGuest.scope }), 401, 'activity_audience_unavailable');
  }
  await expectStatus(send(roundPath, { cookie: firstGuest.cookie }), 401, 'activity_audience_unavailable');
  const originalCookiePair = `${secondGuest.cookie}; ${owner.cookie}; ${visitorCookie}`;
  assert.ok((await expectStatus(send('/api/auth/me', { cookie: originalCookiePair }), 200)).data.user.id === owner.id);
  await expectStatus(send('/api/visitors/board', { cookie: originalCookiePair }), 200);

  const ballot = (value, expectedResponseVersion = 0, id = firstId) => ({ action: 'answer', id, expectedResponseVersion, value });
  await expectStatus(post(roundPath, ballot(1), { ...firstGuest, requestOrigin: foreignOrigin }), 403, 'invalid_origin');
  await expectStatus(remove(sessionPath, { ...firstGuest, requestOrigin: null }), 403, 'invalid_origin');
  await expectStatus(post(roundPath, ballot(1, 0, secondId), firstGuest), 409, 'activity_changed');
  await expectStatus(post(roundPath, { action: 'close', id: firstId }, firstGuest), 400);
  for (let replay = 0; replay < 2; replay++) {
    const { data } = await expectStatus(post(roundPath, ballot(1), firstGuest), 200);
    assert.deepEqual(data.activity.myResponse, { version: 1, value: 1 });
  }
  await expectStatus(post(roundPath, ballot(4), firstGuest), 409, 'activity_response_changed');
  assert.equal((await expectStatus(send(roundPath, secondGuest), 200)).data.activity.myResponse, null);
  const corrected = (await expectStatus(post(roundPath, ballot(5, 1), firstGuest), 200)).data;
  assert.ok(expectRoundTtl(corrected) <= initialTtl);
  assert.deepEqual(corrected.activity.myResponse, { version: 2, value: 5 });
  await expectStatus(post(roundPath, ballot(3), secondGuest), 200);
  await expectStatus(post(`${first}/activities`, ballot(2), authenticate(member)), 200);
  const open = (await expectStatus(send(`${first}/activities`, ownerAccess), 200)).data.activity;
  assert.equal(open.myResponse, null);
  assert.equal(open.results, null);

  const expected = { responseCount: 3, average: 10 / 3, entries: [0, 1, 1, 0, 1].map((count, index) => ({ label: String(index + 1), count })) };
  const closed = (await expectStatus(post(`${first}/activities`, { action: 'close', id: firstId }, ownerAccess), 200)).data.activity;
  assert.deepEqual(closed.results, expected);
  const fullRead = await expectStatus(send(roundPath, firstGuest), 200);
  assert.ok(fullRead.etag === expectedTag, 'Le validateur doit être propre au siège et à l’activité.');
  expectRoundTtl(fullRead.data);
  assert.deepEqual(fullRead.data.activity.results, expected);
  const conditional = await expectStatus(send(roundPath, { ...firstGuest, ifNoneMatch: fullRead.etag }), 304);
  assert.ok(conditional.etag === fullRead.etag);
  assert.equal(conditional.bytes, 0);
  assert.equal(conditional.data, undefined);
  assert.equal(conditional.cookies.length, 0);
  const otherSeat = await expectStatus(send(roundPath, { ...secondGuest, ifNoneMatch: fullRead.etag }), 200);
  assert.ok(otherSeat.etag === `"${secondGuest.scope}.${firstId}"`);
  await expectStatus(post(joinPath, { code: invitationA.code }), 404, 'activity_audience_unavailable');
  const rejoined = await expectStatus(post(joinPath, { code: invitationA.code }, firstGuest), 200);
  assert.equal(rejoined.cookies.length, 0);
  assert.ok(rejoined.data.scope === firstGuest.scope);
  assert.deepEqual(rejoined.data.activity.results, expected);
  const replay = (await expectStatus(post(roundPath, ballot(5, 1), firstGuest), 200)).data;
  expectRoundTtl(replay);
  assert.deepEqual(replay.activity.myResponse, { version: 2, value: 5 });
  assert.deepEqual(replay.activity.results, expected);
  await expectStatus(post(roundPath, ballot(4, 2), firstGuest), 409, 'activity_closed');

  await app.close();
  app = await start();
  const restarted = (await expectStatus(send(roundPath, firstGuest), 200)).data.activity;
  assert.deepEqual(restarted.results, expected);
  assert.deepEqual(restarted.myResponse, { version: 2, value: 5 });
  const rotated = await joinGuest(invitationB.code, secondGuest);
  assert.ok(rotated.scope !== secondGuest.scope && rotated.activity.id === secondId && rotated.activity.myResponse === null);
  await expectStatus(send(roundPath, secondGuest), 401, 'activity_audience_unavailable');
  await expectStatus(send(roundPath, { cookie: rotated.cookie, scope: secondGuest.scope }), 401, 'activity_audience_unavailable');
  const staleLeave = await expectStatus(remove(sessionPath, { cookie: rotated.cookie, scope: secondGuest.scope }), 200);
  assert.equal(staleLeave.cookies.length, 0);
  await expectStatus(send(roundPath, rotated), 200);

  const withdrawn = await expectStatus(remove(publicInvitation, { ...ownerAccess, body: { id: invitationA.audience.id } }), 200);
  assert.deepEqual(withdrawn.data, { audience: null });
  const revoked = await expectStatus(send(roundPath, { ...firstGuest, ifNoneMatch: fullRead.etag }), 401, 'activity_audience_unavailable');
  assert.equal(revoked.etag, undefined);
  await expectStatus(post(joinPath, { code: invitationA.code }), 404, 'activity_audience_unavailable');
  const unrelated = await expectStatus(send(roundPath, rotated), 200);
  assert.ok(unrelated.data.activity.id === secondId);
  const leave = await expectStatus(remove(sessionPath, rotated), 200);
  assert.deepEqual(leave.data, { ok: true });
  assert.equal(leave.cookies.length, 0, 'Une fermeture ne doit pas effacer le cookie d’une nouvelle session concurrente.');
  await expectStatus(send(roundPath, rotated), 401, 'activity_audience_unavailable');
  assert.deepEqual((await expectStatus(send(`${first}/activities`, ownerAccess), 200)).data.activity.results, expected);
  assert.equal((await expectStatus(send(first, ownerAccess), 200)).data.revision, beforeRevision);

  await app.close();
  const db = new DatabaseSync(database.path, { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT count(*) AS count FROM board_activity_guest_responses WHERE activity_id = ?').get(firstId).count, 2);
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  } finally { db.close(); }
  app = await start(false);
  await expectStatus(post(joinPath, { code: invitationB.code }), 404);
  await expectStatus(send(otherInvitation, ownerAccess), 404);
  assert.deepEqual((await expectStatus(send(`${first}/activities`, ownerAccess), 200)).data.activity.results, expected);
});

test('only the owner can advance a live audience from a closed activity to the next open activity on the same board', { timeout: 12_000 }, async t => {
  const database = await temporaryDatabase();
  const start = () => withAudienceEnvironment({ MONAPP_PUBLIC_ORIGIN: origin, MONAPP_ACTIVITY_AUDIENCE: '1' },
    () => startServer(database.path, { secureCookies: true, staticDir: null }));
  let app;
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  app = await start();
  const send = (path, options) => call(app.url, path, options);
  const post = (path, body, options) => send(path, { ...options, method: 'POST', body });

  async function register(name) {
    const { data, cookies } = await expectStatus(post('/api/auth/register', {
      name, email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}`,
    }), 201);
    return { account: data.user.id, cookie: cookies[0].split(';', 1)[0] };
  }

  const [owner, reader] = await Promise.all([register('Propriétaire de recette'), register('Lectrice de recette')]);
  async function createBoard(name) {
    const { data } = await expectStatus(post('/api/boards', { name }, owner), 201);
    return `/api/boards/${data.board.id}`;
  }
  const board = await createBoard('Atelier en plusieurs temps');
  const otherBoard = await createBoard('Atelier séparé');
  const audiencePath = `${board}/activities/audience`;
  const { data: invite } = await expectStatus(post(`${board}/invite`, { role: 'viewer' }, owner), 201);
  await expectStatus(post('/api/invites/redeem', { token: invite.token }, reader), 200);
  const revision = (await expectStatus(send(board, reader), 200)).data.revision;

  const settings = { minLabel: 'Faible', maxLabel: 'Fort', steps: 5 };
  const startRound = (target, id, prompt) => expectStatus(post(`${target}/activities`, {
    action: 'start', id, kind: 'scale', prompt, settings,
  }, owner), 200);
  const closeRound = id => expectStatus(post(`${board}/activities`, { action: 'close', id }, owner), 200);
  const [historicalId, firstId, nextId, foreignId] = Array.from({ length: 4 }, () => randomUUID());
  await startRound(board, historicalId, 'Activité antérieure');
  await closeRound(historicalId);
  await startRound(board, firstId, 'Activité de départ');
  await startRound(otherBoard, foreignId, 'Activité sur un autre tableau');
  const { data: invitation } = await expectStatus(post(audiencePath, { activityId: firstId, lifetimeMinutes: 15 }, owner), 201);
  const { audience, code } = invitation;
  const command = { id: audience.id, expectedActivityId: firstId, activityId: nextId };
  const advance = (body = command, access = owner, path = audiencePath) => send(path, { ...access, method: 'PUT', body });
  const oldBallot = { action: 'answer', id: firstId, expectedResponseVersion: 0, value: 2 };
  const joined = await expectStatus(post(joinPath, { code }), 200);
  const guest = { cookie: guestCookie(joined), scope: joined.data.scope };
  const initial = (await expectStatus(post(roundPath, oldBallot, guest), 200)).data;

  await expectStatus(advance(), 409, 'activity_changed');
  await closeRound(firstId);
  const oldRound = await expectStatus(send(roundPath, guest), 200);
  assert.ok(typeof oldRound.etag === 'string');
  assert.deepEqual(oldRound.data.activity.myResponse, { version: 1, value: 2 });
  assert.equal(oldRound.data.activity.results.responseCount, 1);
  const oldConditional = { ...guest, ifNoneMatch: oldRound.etag };

  await startRound(board, nextId, 'Activité suivante');
  assert.deepEqual((await expectStatus(send(audiencePath, owner), 200)).data, { audience });
  assert.equal((await expectStatus(send(roundPath, oldConditional), 304)).bytes, 0);
  await expectStatus(post(joinPath, { code }), 404, 'activity_audience_unavailable');
  await expectStatus(advance(command, reader), 403);
  await expectStatus(advance(command, { cookie: owner.cookie }), 403, 'activity_account_changed');
  await expectStatus(advance(command, { ...owner, account: reader.account }), 403, 'activity_account_changed');
  await expectStatus(advance(command, { ...owner, requestOrigin: foreignOrigin }), 403, 'invalid_origin');
  await expectStatus(advance(command, owner, `${otherBoard}/activities/audience`), 409, 'activity_audience_changed');
  await expectStatus(advance({ ...command, activityId: foreignId }), 409, 'activity_changed');
  await expectStatus(advance({ ...command, activityId: historicalId }), 409, 'activity_changed');
  await expectStatus(advance({ ...command, expectedActivityId: historicalId }), 409, 'activity_audience_changed');

  const db = new DatabaseSync(database.path);
  try {
    db.exec(`CREATE TRIGGER fail_activity_audience_advance AFTER UPDATE OF activity_id ON board_activity_audiences
      BEGIN SELECT RAISE(ABORT, 'Synthetic audience advance failure'); END;`);
    await expectStatus(advance(), 500, 'internal_error');
    assert.deepEqual((await expectStatus(send(audiencePath, owner), 200)).data, { audience });
    assert.equal((await expectStatus(send(roundPath, oldConditional), 304)).bytes, 0);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.exec('DROP TRIGGER IF EXISTS fail_activity_audience_advance');
    db.close();
  }

  const advanced = { audience: { ...audience, activityId: nextId } };
  assert.deepEqual((await expectStatus(advance(), 200)).data, advanced);
  assert.deepEqual((await expectStatus(advance(), 200)).data, advanced);
  await expectStatus(advance({ ...command, activityId: historicalId }), 409, 'activity_audience_changed');
  await expectStatus(post(roundPath, oldBallot, guest), 409, 'activity_changed');
  const current = await expectStatus(send(roundPath, oldConditional), 200);
  assert.equal(current.etag, undefined);
  assert.equal(current.cookies.length, 0);
  assert.ok(current.data.scope === guest.scope);
  assert.equal(current.data.expiresAt, audience.expiresAt);
  assert.ok(expectRoundTtl(current.data) <= expectRoundTtl(initial));
  assert.equal(current.data.activity.id, nextId);
  assert.equal(current.data.activity.active, true);
  assert.equal(current.data.activity.myResponse, null);
  assert.equal(current.data.activity.results, null);

  const returning = await expectStatus(post(joinPath, { code }, guest), 200);
  assert.equal(returning.cookies.length, 0);
  assert.ok(returning.data.scope === guest.scope);
  assert.equal(returning.data.activity.id, nextId);
  const newcomer = await expectStatus(post(joinPath, { code }), 200);
  assert.equal(newcomer.data.activity.id, nextId);
  assert.ok(newcomer.data.scope !== guest.scope && guestCookie(newcomer) !== guest.cookie);
  const newBallot = { ...oldBallot, id: nextId, value: 4 };
  assert.deepEqual((await expectStatus(post(roundPath, newBallot, guest), 200)).data.activity.myResponse, { version: 1, value: 4 });
  assert.equal((await closeRound(nextId)).data.activity.results.responseCount, 1);

  await app.close();
  app = undefined;
  app = await start();
  assert.deepEqual((await expectStatus(send(audiencePath, owner), 200)).data, advanced);
  const persisted = await expectStatus(send(roundPath, oldConditional), 200);
  assert.ok(persisted.etag === `"${guest.scope}.${nextId}"`);
  assert.deepEqual(persisted.data.activity.myResponse, { version: 1, value: 4 });
  assert.equal(persisted.data.activity.results.average, 4);
  assert.equal((await expectStatus(send(board, reader), 200)).data.revision, revision);
});
