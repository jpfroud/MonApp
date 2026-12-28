import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { backup, DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCanevifServer } from '../../server/index.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { connectBoard, startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://atelier-recette.example.test:8443';
const host = new URL(origin).host;
const foreignOrigin = 'https://exterieur-recette.example.test';
const cookieName = '__Host-canevif_activity';
const joinPath = '/api/audience/join';
const roundPath = '/api/audience/round';
const sessionPath = '/api/audience/session';

function withAudienceEnvironment(settings, start) {
  const previous = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('CANEVIF_')));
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
    ...(cookie && { Cookie: cookie }), ...(account && { 'X-Canevif-Account': account }),
    ...(scope && { 'X-Canevif-Activity-Session': scope }),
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
    [{ CANEVIF_ACTIVITY_AUDIENCE: '1' }, true],
    [{ CANEVIF_ACTIVITY_AUDIENCE: '1', CANEVIF_PUBLIC_ORIGIN: origin }, false],
  ]) {
    assert.throws(() => withAudienceEnvironment(settings, () => createCanevifServer({ dbPath: ':memory:', secureCookies })),
      /requires secure cookies and a canonical HTTPS public origin/u);
  }
});

test('guest quiz ranking cannot be enabled without the HTTPS audience', () => {
  assert.throws(() => withAudienceEnvironment({ CANEVIF_AUDIENCE_QUIZ_RANKING: '1', CANEVIF_PUBLIC_ORIGIN: origin },
    () => createCanevifServer({ dbPath: ':memory:', secureCookies: true })), /requires CANEVIF_ACTIVITY_AUDIENCE/u);
});

test('guest quiz ranking routes are unavailable by default even when the ordinary audience is enabled', async t => {
  const app = await withAudienceEnvironment({ CANEVIF_ACTIVITY_AUDIENCE: '1', CANEVIF_PUBLIC_ORIGIN: origin },
    () => startServer(':memory:', { secureCookies: true, staticDir: null }));
  t.after(() => app.close());
  await expectStatus(call(app.url, '/api/audience/quiz-ranking'), 404);
  await expectStatus(call(app.url, '/api/audience/quiz-ranking', { method: 'POST', body: { consent: true } }), 404);
  await expectStatus(call(app.url, '/api/audience/quiz-ranking?cursor=unknown'), 404);
  const registration = await expectStatus(call(app.url, '/api/auth/register', { method: 'POST',
    body: { name: 'Propriétaire de recette', email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` } }), 201);
  const member = { cookie: registration.cookies[0].split(';', 1)[0], account: registration.data.user.id };
  const board = await expectStatus(call(app.url, '/api/boards', { ...member, method: 'POST', body: { name: 'Bac désactivé' } }), 201);
  const path = `/api/boards/${board.data.board.id}`;
  const state = await expectStatus(call(app.url, `${path}?metadata=1`, member), 200);
  assert.equal(state.data.activityAudience, true);
  assert.equal(Object.hasOwn(state.data, 'audienceQuizRanking'), false);
  await expectStatus(call(app.url, `${path}/presentation-quiz/audience`, member), 404);
});

test('a guest quiz ranking is published separately and stays bound to its invitation after restart', { timeout: 25_000 }, async t => {
  const database = await temporaryDatabase();
  const start = (dbPath = database.path) => withAudienceEnvironment({ CANEVIF_ACTIVITY_AUDIENCE: '1', CANEVIF_AUDIENCE_QUIZ_RANKING: '1',
    CANEVIF_PUBLIC_ORIGIN: origin }, () => startServer(dbPath, { secureCookies: true, staticDir: null }));
  let app = await start();
  let socket;
  let editorSocket;
  t.after(async () => {
    try { await editorSocket?.close(); await socket?.close(); await app.close(); }
    finally { await database.close(); }
  });
  const send = (path, options) => call(app.url, path, options);
  const post = (path, body, options) => send(path, { ...options, method: 'POST', body });
  const email = `${randomUUID()}@example.test`;
  const password = `Qa-${randomUUID()}`;
  const registration = await expectStatus(post('/api/auth/register', { name: 'Pilote de recette', email, password }), 201);
  const owner = { cookie: registration.cookies[0].split(';', 1)[0], account: registration.data.user.id };
  const login = await expectStatus(post('/api/auth/login', { email, password }), 200);
  const anotherSession = { ...owner, cookie: login.cookies[0].split(';', 1)[0] };

  const [first, second, final] = ['Quiz 1', 'Quiz 2', 'Résultats'].map((text, index) => ({
    id: randomUUID(), type: 'frame', text, x: index * 480, y: 0, w: 420, h: 270,
  }));
  const created = await expectStatus(post('/api/boards/import', { name: 'Classement invité', objects: [first, second, final] }, owner), 201);
  const boardId = created.data.board.id;
  const path = `/api/boards/${boardId}`;
  const run = randomUUID();
  const rankingPath = '/api/audience/quiz-ranking';
  const metadata = await expectStatus(send(`${path}?metadata=1`, owner), 200);
  assert.equal(metadata.data.audienceQuizRanking, true);

  socket = connectBoard(app.url, boardId, owner.cookie, [['presentationVeil', '1']], { Host: host, Origin: origin });
  const liveMessages = [];
  socket.socket.on('message', data => liveMessages.push(data.toString()));
  await socket.open;
  const { draftScope, audienceQuizRanking } = await socket.next(message => message.type === 'snapshot');
  assert.equal(audienceQuizRanking, true);
  socket.send({ type: 'shared-presentation-start', draftScope });
  let { presentation } = await socket.next(message => message.type === 'shared-presentation' && message.presentation?.step === 0);
  async function select(frameId) {
    const previous = presentation.step;
    socket.send({ type: 'shared-presentation-frame', id: presentation.id, step: previous, draftScope, frameId });
    ({ presentation } = await socket.next(message => message.type === 'shared-presentation'
      && message.presentation?.frameId === frameId && message.presentation.step > previous));
  }
  function memberPath(suffix = '', read = false) {
    return `${path}/presentation-quiz${suffix}?${new URLSearchParams({ presentation: presentation.id,
      frame: presentation.frameId, step: String(presentation.step), ...(read && { run }) })}`;
  }
  const memberQuiz = body => expectStatus(post(memberPath(), { id: run, ...body }, owner), 200);
  const pilot = (body, actor = owner) => body ? post(memberPath('/audience'), { id: run, ...body }, actor)
    : send(memberPath('/audience', true), actor);
  const activity = prompt => ({ action: 'start', id: randomUUID(), kind: 'quiz', prompt,
    settings: { options: ['Correct', 'Incorrect'], correctOption: 1 } });
  const firstQuiz = activity('Question un');
  const secondQuiz = activity('Question deux');
  await memberQuiz({ action: 'create', frames: [first.id, second.id], finalFrame: final.id });
  await memberQuiz({ action: 'open', activity: firstQuiz });
  const { data: issued } = await expectStatus(post(`${path}/activities/audience`, { activityId: firstQuiz.id, lifetimeMinutes: 15 }, owner), 201);
  const ordinary = await guest(false);
  const bind = { action: 'bind', invitationId: issued.audience.id };
  await expectStatus(pilot(bind, anotherSession), 403, 'presentation_quiz_audience_host_required');
  assert.equal((await expectStatus(pilot(), 200)).data.canBind, true);
  assert.equal((await expectStatus(pilot(bind), 200)).data.state, 'bound');
  assert.equal((await expectStatus(pilot(bind), 200)).data.state, 'bound');
  assert.equal((await expectStatus(send(roundPath, ordinary), 200)).data.quizRankingEnabled, true);

  async function guest(linked = true) {
    const joined = await expectStatus(post(joinPath, { code: issued.code }), 200);
    assert.equal(joined.data.quizRankingEnabled, linked ? true : undefined);
    return { cookie: guestCookie(joined), scope: joined.data.scope };
  }
  const [winner, tieA, tieB, zero, withoutBallot] = await Promise.all(Array.from({ length: 5 }, () => guest()));
  await expectStatus(post(rankingPath, { consent: true }, { ...winner, requestOrigin: foreignOrigin }), 403, 'invalid_origin');
  await expectStatus(post(rankingPath, { consent: false }, winner), 400);
  const vote = (guest, quiz, value, expectedResponseVersion = 0) => expectStatus(post(roundPath,
    { action: 'answer', id: quiz.id, value, expectedResponseVersion }, guest), 200);
  for (const actor of [winner, tieA, tieB, zero, withoutBallot]) {
    assert.equal((await expectStatus(post(rankingPath, { consent: true }, actor), 200)).data.state, 'joined');
  }
  await vote(winner, firstQuiz, 2);
  await vote(winner, firstQuiz, 1, 1);
  await vote(tieA, firstQuiz, 1);
  await vote(tieB, firstQuiz, 2);
  await vote(zero, firstQuiz, 2);
  await vote(ordinary, firstQuiz, 1);
  await expectStatus(post(rankingPath, { consent: true }, ordinary), 409);
  await expectStatus(post(`${path}/activities`, { action: 'close', id: firstQuiz.id }, owner), 200);

  await select(second.id);
  await memberQuiz({ action: 'open', activity: secondQuiz });
  await expectStatus(send(`${path}/activities/audience`, { ...owner, method: 'PUT', body: {
    id: issued.audience.id, expectedActivityId: firstQuiz.id, activityId: secondQuiz.id,
  } }), 200);
  await vote(winner, secondQuiz, 1);
  await vote(tieB, secondQuiz, 1);
  await vote(ordinary, secondQuiz, 1);
  await expectStatus(post(`${path}/activities`, { action: 'close', id: secondQuiz.id }, owner), 200);
  await select(final.id);
  await memberQuiz({ action: 'publish' });
  const staleFinal = memberPath('/audience');
  await select(second.id);
  await expectStatus(post(staleFinal, { action: 'publish', id: run }, owner), 409);
  await select(final.id);
  await expectStatus(pilot({ action: 'publish' }, anotherSession), 403, 'presentation_quiz_audience_host_required');
  const stillPrivate = await expectStatus(send(rankingPath, winner), 200);
  assert.equal(stillPrivate.data.state, 'joined');
  assert.equal(Object.hasOwn(stillPrivate.data, 'entries'), false);
  const ordinaryBefore = await expectStatus(send(roundPath, ordinary), 200);
  assert.ok(ordinaryBefore.etag);

  const fault = new DatabaseSync(database.path);
  try {
    fault.exec(`CREATE TRIGGER test_retire_grant_at_seal
      AFTER UPDATE OF publication_key ON board_presentation_quiz_guest_cohorts
      WHEN NEW.publication_key IS NOT NULL
      BEGIN DELETE FROM board_activity_audiences WHERE id = NEW.grant_id; END;`);
    await expectStatus(pilot({ action: 'publish' }), 409);
    assert.equal((await expectStatus(send(rankingPath, winner), 200)).data.state, 'joined');
    assert.equal(fault.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_scores').get().total, 0);
  } finally {
    fault.exec('DROP TRIGGER IF EXISTS test_retire_grant_at_seal');
    fault.close();
  }

  const confirmations = await Promise.all([pilot({ action: 'publish' }), pilot({ action: 'publish' })]);
  for (const result of confirmations) {
    assert.equal(result.status, 200);
    assert.equal(result.data.state, 'published');
  }
  const published = await expectStatus(send(rankingPath, { ...winner, ifNoneMatch: '"ancienne-projection"' }), 200);
  assert.equal(published.etag, undefined);
  assert.equal(published.data.state, 'published');
  assert.deepEqual(published.data.entries.map(({ rank, points }) => [rank, points]), [[1, 2000], [2, 1000], [2, 1000], [4, 0]]);
  assert.deepEqual(published.data.mine, published.data.entries[0]);
  assert.equal((await expectStatus(send(rankingPath, withoutBallot), 200)).data.mine, null);
  assert.equal(Object.hasOwn((await expectStatus(send(rankingPath, ordinary), 200)).data, 'entries'), false);
  await expectStatus(send(rankingPath, { ...winner, scope: tieA.scope }), 401);
  await expectStatus(send(rankingPath), 401, 'activity_audience_unavailable');
  await expectStatus(send(rankingPath, owner), 401, 'activity_audience_unavailable');
  const cachedOrdinary = await expectStatus(send(roundPath, { ...ordinary, ifNoneMatch: ordinaryBefore.etag }), 304);
  assert.equal(cachedOrdinary.bytes, 0);
  assert.equal(cachedOrdinary.etag, ordinaryBefore.etag);
  const closed = await expectStatus(send(`${path}/activities/${secondQuiz.id}`, owner), 200);
  assert.equal(closed.data.activity.results.responseCount, 3);
  await expectStatus(post(`${path}/activities/${secondQuiz.id}`, {
    format: 'notes', requestId: randomUUID(), draftScope, x: 20, y: 30,
  }, owner), 201);
  const history = await expectStatus(send(`${path}/activities/history`, owner), 200);
  const scene = await expectStatus(send(`${path}/native-archive`, owner), 200);
  const projections = JSON.stringify([ordinaryBefore.data, closed.data, history.data, scene.data]);
  for (const { pseudonym } of published.data.entries) assert.equal(projections.includes(pseudonym), false);
  assert.equal((await expectStatus(pilot({ action: 'publish' }), 200)).data.state, 'published');
  await select(second.id);
  assert.equal((await expectStatus(pilot(bind), 200)).data.state, 'published');
  const nextRun = randomUUID();
  await memberQuiz({ id: nextRun, action: 'create', frames: [first.id, second.id], finalFrame: final.id });
  const otherRun = new URL(memberPath('/audience', true), app.url);
  otherRun.searchParams.set('run', nextRun);
  assert.equal((await expectStatus(pilot(), 200)).data.state, 'published');
  assert.equal((await expectStatus(send(otherRun.pathname + otherRun.search, owner), 200)).data.reason, 'cohort_closed');
  for (const { pseudonym } of published.data.entries) assert.equal(liveMessages.some(message => message.includes(pseudonym)), false);

  const invite = await expectStatus(post(`${path}/invite`, { role: 'editor' }, owner), 201);
  const editorAccount = await expectStatus(post('/api/auth/register', { name: 'Éditeur de recette',
    email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` }), 201);
  const editor = { cookie: editorAccount.cookies[0].split(';', 1)[0], account: editorAccount.data.user.id };
  await expectStatus(post('/api/invites/redeem', { token: invite.data.token }, editor), 200);
  socket.send({ type: 'shared-presentation-stop', id: presentation.id, draftScope });
  await socket.next(message => message.type === 'shared-presentation' && message.presentation === null);
  editorSocket = connectBoard(app.url, boardId, editor.cookie, [['presentationVeil', '1']], { Host: host, Origin: origin });
  const editorDraft = await editorSocket.next(message => message.type === 'snapshot');
  editorSocket.send({ type: 'shared-presentation-start', draftScope: editorDraft.draftScope });
  ({ presentation } = await editorSocket.next(message => message.type === 'shared-presentation' && message.presentation?.host.id === editor.account));
  await expectStatus(pilot({ action: 'publish' }, editor), 403, 'forbidden');
  await editorSocket.close();
  editorSocket = undefined;

  await socket.close();
  socket = undefined;
  await app.close();
  app = await start();
  assert.deepEqual((await expectStatus(send(rankingPath, winner), 200)).data.entries, published.data.entries);

  const otherBoard = (await expectStatus(post('/api/boards', { name: 'Autre tableau de recette' }, owner), 201)).data.board.id;
  const otherActivity = activity('Question hors du classement');
  await expectStatus(post(`/api/boards/${otherBoard}/activities`, otherActivity, owner), 200);
  const otherCode = (await expectStatus(post(`/api/boards/${otherBoard}/activities/audience`, {
    activityId: otherActivity.id, lifetimeMinutes: 15,
  }, owner), 201)).data.code;
  const swapped = await expectStatus(post(joinPath, { code: otherCode }, tieA), 200);
  const anotherScope = { cookie: guestCookie(swapped), scope: swapped.data.scope };
  assert.ok(anotherScope.cookie !== tieA.cookie && anotherScope.scope !== tieA.scope);
  await expectStatus(send(rankingPath, tieA), 401, 'activity_audience_unavailable');
  assert.equal((await expectStatus(send(rankingPath, anotherScope), 200)).data.state, 'unavailable');
  assert.deepEqual((await expectStatus(send(rankingPath, winner), 200)).data.entries, published.data.entries);

  const expiredCopy = await temporaryDatabase();
  let expiredApp;
  try {
    const source = new DatabaseSync(database.path, { readOnly: true });
    try { await backup(source, expiredCopy.path); }
    finally { source.close(); }
    const copy = new DatabaseSync(expiredCopy.path);
    try {
      assert.equal(copy.prepare('UPDATE board_activity_audiences SET expires_at = created_at + 1 WHERE id = ?')
        .run(issued.audience.id).changes, 1);
    } finally { copy.close(); }
    expiredApp = await start(expiredCopy.path);
    await expectStatus(call(expiredApp.url, rankingPath, winner), 401, 'activity_audience_unavailable');
    await expectStatus(call(expiredApp.url, rankingPath, { ...winner, method: 'POST', body: { consent: true } }), 401);
    await expectStatus(call(expiredApp.url, roundPath, { ...ordinary, ifNoneMatch: ordinaryBefore.etag }), 401);
    await expectStatus(call(expiredApp.url, joinPath, { method: 'POST', body: { code: issued.code } }), 404);
  } finally {
    try { await expiredApp?.close(); } finally { await expiredCopy.close(); }
  }

  await expectStatus(send(`${path}/activities/audience`, { ...owner, method: 'DELETE', body: { id: issued.audience.id } }), 200);
  await expectStatus(send(rankingPath, winner), 401, 'activity_audience_unavailable');
});

test('a guest bonus correction with the ranking disabled preserves the ballot and blocks publication on return', { timeout: 25_000 }, async t => {
  const database = await temporaryDatabase();
  const start = enabled => withAudienceEnvironment({ CANEVIF_ACTIVITY_AUDIENCE: '1', CANEVIF_PUBLIC_ORIGIN: origin,
    ...(enabled && { CANEVIF_AUDIENCE_QUIZ_RANKING: '1' }) },
  () => startServer(database.path, { secureCookies: true, staticDir: null }));
  let app = await start(true);
  let socket;
  t.after(async () => {
    try { await socket?.close(); await app.close(); }
    finally { await database.close(); }
  });
  const send = (path, options) => call(app.url, path, options);
  const post = (path, body, options) => send(path, { ...options, method: 'POST', body });
  const registration = await expectStatus(post('/api/auth/register', { name: 'Pilote bonus invité',
    email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` }), 201);
  const owner = { cookie: registration.cookies[0].split(';', 1)[0], account: registration.data.user.id };
  const [first, second, final] = ['Bonus', 'Fixe', 'Résultats'].map((text, index) => ({
    id: randomUUID(), type: 'frame', text, x: index * 480, y: 0, w: 420, h: 270,
  }));
  const created = await expectStatus(post('/api/boards/import', { name: 'Reprise bonus invité', objects: [first, second, final] }, owner), 201);
  const boardId = created.data.board.id;
  const path = `/api/boards/${boardId}`;
  const run = randomUUID();
  const rankingPath = '/api/audience/quiz-ranking';
  let presentation;
  let draftScope;
  async function startPresentation() {
    socket = connectBoard(app.url, boardId, owner.cookie, [['presentationVeil', '1']], { Host: host, Origin: origin });
    await socket.open;
    ({ draftScope } = await socket.next(message => message.type === 'snapshot'));
    socket.send({ type: 'shared-presentation-start', draftScope });
    ({ presentation } = await socket.next(message => message.type === 'shared-presentation' && message.presentation?.step === 0));
  }
  async function select(frameId) {
    const previous = presentation.step;
    socket.send({ type: 'shared-presentation-frame', id: presentation.id, step: previous, draftScope, frameId });
    ({ presentation } = await socket.next(message => message.type === 'shared-presentation'
      && message.presentation?.frameId === frameId && message.presentation.step > previous));
  }
  async function restart(enabled) {
    await socket?.close();
    socket = undefined;
    await app.close();
    app = await start(enabled);
  }
  const quiz = (body, suffix = '') => post(`${path}/presentation-quiz${suffix}?${new URLSearchParams({
    presentation: presentation.id, frame: presentation.frameId, step: String(presentation.step),
  })}`, { id: run, ...body }, owner);
  const activity = prompt => ({ action: 'start', id: randomUUID(), kind: 'quiz', prompt,
    settings: { options: ['Correct', 'Incorrect'], correctOption: 1 } });
  const bonusQuiz = activity('Question bonus');
  const fixedQuiz = activity('Question fixe');
  await startPresentation();
  await expectStatus(quiz({ action: 'create', frames: [first.id, second.id], finalFrame: final.id }), 200);
  await expectStatus(quiz({ action: 'open', activity: bonusQuiz, durationSeconds: 120, speedBonus: true }), 200);
  const { data: issued } = await expectStatus(post(`${path}/activities/audience`, { activityId: bonusQuiz.id, lifetimeMinutes: 15 }, owner), 201);
  const joined = await expectStatus(post(joinPath, { code: issued.code }), 200);
  const guest = { cookie: guestCookie(joined), scope: joined.data.scope };
  assert.equal(Object.hasOwn(joined.data.activity, 'speedBonus'), false);
  await expectStatus(quiz({ action: 'bind', invitationId: issued.audience.id }, '/audience'), 200);
  const linked = await expectStatus(send(roundPath, guest), 200);
  assert.equal(linked.data.quizRankingEnabled, true);
  assert.equal(linked.data.activity.speedBonus, true);
  assert.equal((await expectStatus(post(rankingPath, { consent: true }, guest), 200)).data.state, 'joined');
  const answer = (value, version) => post(roundPath, { action: 'answer', id: bonusQuiz.id, value, expectedResponseVersion: version }, guest);
  const accepted = await expectStatus(answer(1, 0), 200);
  assert.deepEqual(accepted.data.activity.myResponse, { version: 1, value: 1 });
  assert.equal(accepted.data.activity.speedBonus, true);
  for (const field of ['points', 'acceptedAt', 'participantId']) assert.equal(Object.hasOwn(accepted.data.activity, field), false);
  const proofDb = new DatabaseSync(database.path, { readOnly: true });
  try {
    const proof = proofDb.prepare(`SELECT json_extract(entry.value, '$[0]') AS version, json_extract(entry.value, '$[1]') AS points
      FROM board_presentation_quiz_guest_ballot_bundles CROSS JOIN jsonb_each(payload) AS entry
      WHERE board_id = ? AND run_id = ? AND entry.key = ?`).get(boardId, run, bonusQuiz.id);
    assert.equal(proof?.version, 1);
    assert.ok(proof.points >= 500 && proof.points <= 1000);
    assert.equal(proofDb.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_ballot_speed').get().total, 0);
  } finally { proofDb.close(); }

  await restart(false);
  await expectStatus(send(rankingPath, guest), 404);
  const correction = await expectStatus(answer(2, 1), 200);
  assert.deepEqual(correction.data.activity.myResponse, { version: 2, value: 2 });
  assert.equal(Object.hasOwn(correction.data, 'quizRankingEnabled'), false);
  assert.equal(Object.hasOwn(correction.data.activity, 'speedBonus'), false);
  await restart(true);
  await startPresentation();
  assert.deepEqual((await expectStatus(answer(2, 1), 200)).data.activity.myResponse, { version: 2, value: 2 });
  await expectStatus(post(`${path}/activities`, { action: 'close', id: bonusQuiz.id }, owner), 200);
  await select(second.id);
  await expectStatus(quiz({ action: 'open', activity: fixedQuiz }), 200);
  await expectStatus(send(`${path}/activities/audience`, { ...owner, method: 'PUT', body: {
    id: issued.audience.id, expectedActivityId: bonusQuiz.id, activityId: fixedQuiz.id,
  } }), 200);
  assert.equal((await expectStatus(send(roundPath, guest), 200)).data.activity.speedBonus, false);
  await expectStatus(post(`${path}/activities`, { action: 'close', id: fixedQuiz.id }, owner), 200);
  await select(final.id);
  await expectStatus(quiz({ action: 'publish' }), 200);
  await expectStatus(quiz({ action: 'publish' }, '/audience'), 409, 'activity_audience_ranking_bonus_proof_missing');
  const stillPrivate = await expectStatus(send(rankingPath, guest), 200);
  assert.equal(stillPrivate.data.state, 'joined');
  assert.equal(Object.hasOwn(stillPrivate.data, 'entries'), false);
});

test('guest activity HTTP sessions, ballots and closed aggregate remain isolated and durable', { timeout: 18_000 }, async t => {
  const database = await temporaryDatabase();
  const start = (enabled = true) => withAudienceEnvironment({
    CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_VISITOR_LINKS: '1', ...(enabled && { CANEVIF_ACTIVITY_AUDIENCE: '1' }),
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
  const start = () => withAudienceEnvironment({ CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_ACTIVITY_AUDIENCE: '1' },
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

async function organizationAudienceFixture(t, { ranking = false } = {}) {
  const database = await temporaryDatabase();
  const start = () => withAudienceEnvironment({ CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_ACTIVITY_AUDIENCE: '1',
    ...(ranking && { CANEVIF_AUDIENCE_QUIZ_RANKING: '1' }) },
    () => startServer(database.path, { secureCookies: true, staticDir: null }));
  let app = await start();
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const send = (path, options) => call(app.url, path, options);
  function post(path, body, options) { return send(path, { ...options, method: 'POST', body }); }
  function put(path, body, options) { return send(path, { ...options, method: 'PUT', body }); }
  async function register(name) {
    const email = `${randomUUID()}@example.test`;
    const password = `Qa-${randomUUID()}`;
    const response = await expectStatus(post('/api/auth/register', { name, email, password }), 201);
    return { account: response.data.user.id, cookie: response.cookies[0].split(';', 1)[0], email, password };
  }
  let owner = await register('Animatrice fictive');
  const member = await register('Membre fictif');
  const organization = (await expectStatus(post('/api/organizations', { name: 'Organisation fictive' }, owner), 201)).data.organization.id;
  const organizationPath = `/api/organizations/${organization}`;
  const policy = `${organizationPath}/activity-audience-policy`;
  const order = (await expectStatus(post(`${organizationPath}/invites`, {}, owner), 201)).data;
  await expectStatus(post('/api/organization-invites/redeem', { token: order.token }, member), 200);
  const spaces = [];
  for (const name of ['Espace initial', 'Espace temporaire']) {
    spaces.push((await expectStatus(post(`${organizationPath}/spaces`, { name }, owner), 201)).data.space.id);
  }
  const board = (await expectStatus(post('/api/boards', { name: 'Tableau fictif', spaceId: spaces[0] }, owner), 201)).data.board.id;
  const boardPath = `/api/boards/${board}`;
  const audiencePath = `${boardPath}/activities/audience`;
  const memberInvite = (await expectStatus(post(`${boardPath}/invite`, { role: 'editor' }, owner), 201)).data;
  await expectStatus(post('/api/invites/redeem', { token: memberInvite.token }, member), 200);
  async function openRound(prompt) {
    const id = randomUUID();
    await expectStatus(post(`${boardPath}/activities`, { action: 'start', id, kind: 'quiz', prompt,
      settings: { options: ['Correct', 'Incorrect'], correctOption: 1 } }, owner), 200);
    return id;
  }
  async function closeRound(id) { return expectStatus(post(`${boardPath}/activities`, { action: 'close', id }, owner), 200); }
  const configure = (enabled, expectedVersion, who = owner) => put(policy, { enabled, expectedVersion }, who);
  const issue = (activityId, who = owner) => post(audiencePath, { activityId, lifetimeMinutes: 15 }, who);
  async function join(code) {
    const joined = await expectStatus(post(joinPath, { code }), 200);
    return { cookie: guestCookie(joined), scope: joined.data.scope, activity: joined.data.activity };
  }
  async function loginAgain() {
    const login = await expectStatus(post('/api/auth/login', { email: owner.email, password: owner.password }), 200);
    owner = { ...owner, cookie: login.cookies[0].split(';', 1)[0] };
    return owner;
  }
  function modifyFixture(work) {
    const db = new DatabaseSync(database.path);
    try { db.exec('PRAGMA foreign_keys = ON;'); return work(db); }
    finally { db.close(); }
  }
  async function restart() { await app.close(); app = await start(); }
  const connect = (who = owner) => connectBoard(app.url, board, who.cookie, [['presentationVeil', '1']], { Host: host, Origin: origin });
  return { database, organization, organizationPath, policy, member, board, boardPath, audiencePath, spaces, send, post, put, openRound, closeRound,
    configure, issue, join, loginAgain, modifyFixture, restart, connect, owner: () => owner };
}

const rankingPath = '/api/audience/quiz-ranking';

async function publishedOrganizationRanking(f) {
  const socket = f.connect();
  const owner = f.owner();
  try {
    const { draftScope } = await socket.next(message => message.type === 'snapshot');
    const frames = ['Manche une', 'Manche deux', 'Résultats'].map((text, index) => ({
      id: randomUUID(), type: 'frame', text, x: index * 480, y: 0, w: 420, h: 270,
    }));
    for (const object of frames) {
      const id = randomUUID();
      socket.send({ type: 'op', op: { id, kind: 'create', object } });
      await socket.next(message => message.type === 'op' && message.op.id === id);
    }

    socket.send({ type: 'shared-presentation-start', draftScope });
    let { presentation } = await socket.next(message => message.type === 'shared-presentation' && message.presentation?.step === 0);
    const run = randomUUID();
    const command = (body, route = '') => expectStatus(f.post(`${f.boardPath}/presentation-quiz${route}?${new URLSearchParams({
      presentation: presentation.id, frame: presentation.frameId, step: String(presentation.step),
    })}`, { id: run, ...body }, owner), 200);
    async function select(frame) {
      const step = presentation.step;
      socket.send({ type: 'shared-presentation-frame', id: presentation.id, step, draftScope, frameId: frame.id });
      ({ presentation } = await socket.next(message => message.type === 'shared-presentation'
        && message.presentation?.frameId === frame.id && message.presentation.step > step));
    }
    if (presentation.frameId !== frames[0].id) await select(frames[0]);
    await command({ action: 'create', frames: frames.slice(0, 2).map(frame => frame.id), finalFrame: frames[2].id });
    const questions = frames.slice(0, 2).map(frame => ({
      action: 'start', id: randomUUID(), kind: 'quiz', prompt: frame.text, settings: { options: ['Correct', 'Incorrect'], correctOption: 1 },
    }));
    async function answer(activity, guest) {
      await expectStatus(f.post(roundPath, { action: 'answer', id: activity.id, value: 1, expectedResponseVersion: 0 }, guest), 200);
    }
    await command({ action: 'open', activity: questions[0] });
    const { data: invitation } = await expectStatus(f.issue(questions[0].id), 201);
    const { data: bound } = await command({ action: 'bind', invitationId: invitation.audience.id }, '/audience');
    assert.equal(bound.state, 'bound');
    const guest = await f.join(invitation.code);
    assert.equal((await expectStatus(f.post(rankingPath, { consent: true }, guest), 200)).data.state, 'joined');
    await answer(questions[0], guest);
    await f.closeRound(questions[0].id);
    await select(frames[1]);
    await command({ action: 'open', activity: questions[1] });
    await expectStatus(f.put(f.audiencePath, { id: invitation.audience.id, expectedActivityId: questions[0].id,
      activityId: questions[1].id }, owner), 200);
    await answer(questions[1], guest);
    await f.closeRound(questions[1].id);
    const { etag } = await expectStatus(f.send(roundPath, guest), 200);
    assert.ok(etag);
    await select(frames[2]);
    const { data: published } = await command({ action: 'publish' }, '/audience');
    assert.equal(published.state, 'published');
    return { run, guest, invitation, etag, lastActivityId: questions[1].id };
  } finally { await socket.close(); }
}

test('organization changes close a published guest quiz ranking permanently', { timeout: 35_000 }, async t => {
  const transitions = [
    { name: 'policy disabled then enabled', change: f => expectStatus(f.configure(false, 1), 200),
      restore: f => expectStatus(f.configure(true, 2), 200) },
    { name: 'sponsor logs out then signs in',
      change: f => expectStatus(f.post('/api/auth/logout', {}, f.owner()), 200), restore: f => f.loginAgain() },
    { name: 'classification restricted then restored',
      async prepare(f) {
        const path = `${f.organizationPath}/classification`;
        const labels = [{ id: 'ouvert', name: 'Ouvert', description: 'Participation permise', color: 'teal', guidelineUrl: null, restrictReplication: false },
          { id: 'prive', name: 'Privé', description: 'Participation restreinte', color: 'red', guidelineUrl: null, restrictReplication: true }];
        const { data: { state } } = await expectStatus(f.put(path, { expectedVersion: 0, catalog: { labels, defaultId: 'ouvert' } }, f.owner()), 200);
        await expectStatus(f.post(`${path}/publish`, { expectedVersion: state.version }, f.owner()), 200);
      },
      change: f => assignClassification(f, 'prive'),
      restore: f => assignClassification(f, 'ouvert', 'Retour à la classification de recette') },
    { name: 'board moved to another space and back',
      change: f => moveBoard(f, f.spaces[1]), restore: f => moveBoard(f, f.spaces[0]) },
    { name: 'board archived then restored',
      change: f => expectStatus(f.post(`${f.boardPath}/archive`, {}, f.owner()), 200),
      restore: f => expectStatus(f.post(`${f.boardPath}/restore`, {}, f.owner()), 200) },
    { name: 'ownership transferred then returned',
      change: f => expectStatus(f.post(`${f.boardPath}/ownership`, { userId: f.member.account }, f.owner()), 200),
      restore: f => expectStatus(f.post(`${f.boardPath}/ownership`, { userId: f.owner().account }, f.member), 200) },
    { name: 'synthetic SSO policy enforced then lifted after restart',
      change: f => f.modifyFixture(db => {
        db.exec(organizationSsoPolicySchema);
        db.prepare(`INSERT INTO organization_sso_policies(organization_id,enforced,version,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds)
          VALUES (?,1,1,'https://identity.example.test',?,?,3600)`).run(f.organization, 'a'.repeat(64), 100);
      }),
      async restore(f) {
        f.modifyFixture(db => db.prepare('UPDATE organization_sso_policies SET enforced = 0, version = 2 WHERE organization_id = ?').run(f.organization));
        await f.restart();
      } },
  ];

  async function assignClassification(f, labelId, reason) {
    const path = `${f.boardPath}/classification`;
    const owner = f.owner();
    const { data: { classification } } = await expectStatus(f.send(path, owner), 200);
    const { data: { draftScope } } = await expectStatus(f.send(f.boardPath, owner), 200);
    await expectStatus(f.put(path, { expectedVersion: classification.version, catalogVersion: classification.catalogVersion,
      labelId, draftScope, ...(reason && { reason }) }, owner), 200);
  }

  async function moveBoard(f, destinationSpaceId) {
    const path = `${f.boardPath}/space-move`;
    const owner = f.owner();
    const { data: { draftScope } } = await expectStatus(f.send(f.boardPath, owner), 200);
    const input = { destinationSpaceId, draftScope };
    const { data: { preview } } = await expectStatus(f.post(`${path}/preview`, input, owner), 200);
    const { data } = await expectStatus(f.post(path, { ...input, previewToken: preview.token }, owner), 200);
    assert.equal(data.board.spaceId, destinationSpaceId);
  }

  for (const transition of transitions) await t.test(transition.name, async subtest => {
    const f = await organizationAudienceFixture(subtest, { ranking: true });
    await expectStatus(f.configure(true, 0), 200);
    await transition.prepare?.(f);
    const { run, guest, invitation, etag, lastActivityId } = await publishedOrganizationRanking(f);
    const { data } = await expectStatus(f.send(rankingPath, guest), 200);
    assert.equal(data.state, 'published');
    assert.equal(data.entries.length, 1);
    assert.deepEqual({ rank: data.mine.rank, points: data.mine.points }, { rank: 1, points: 2_000 });

    async function assertRetired() {
      const denied = await expectStatus(f.send(rankingPath, guest), 401, 'activity_audience_unavailable');
      assert.equal(Object.hasOwn(denied.data, 'entries'), false);
      await expectStatus(f.post(rankingPath, { consent: true }, guest), 401, 'activity_audience_unavailable');
      await expectStatus(f.send(roundPath, { ...guest, ifNoneMatch: etag }), 401, 'activity_audience_unavailable');
      await expectStatus(f.post(joinPath, { code: invitation.code }, guest), 404, 'activity_audience_unavailable');
    }

    await transition.change(f);
    await assertRetired();
    await transition.restore(f);
    await assertRetired();
    const { data: ordinary } = await expectStatus(f.send(`${f.boardPath}/activities/${lastActivityId}`, f.owner()), 200);
    assert.equal(ordinary.activity.results.correctCount, 1);
    assert.equal(JSON.stringify(ordinary).includes(data.mine.pseudonym), false);
    const later = await f.openRound('Nouvelle activité ordinaire');
    const next = (await expectStatus(f.issue(later), 201)).data;
    const nextGuest = await f.join(next.code);
    const replacement = await expectStatus(f.send(rankingPath, nextGuest), 200);
    assert.equal(replacement.data.state, 'unavailable');
    assert.equal(Object.hasOwn(replacement.data, 'entries'), false);
    f.modifyFixture(db => {
      const keys = [f.board, run];
      assert.equal(db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_run_uses WHERE board_id = ? AND run_id = ?').get(...keys).total, 1);
      for (const table of ['cohorts', 'enrollments', 'scores']) {
        assert.equal(db.prepare(`SELECT count(*) AS total FROM board_presentation_quiz_guest_${table} WHERE board_id = ? AND run_id = ?`).get(...keys).total, 0);
      }
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    });
  });
});

test('organization activity audience requires explicit owner policy and keeps QR guests outside the board', { timeout: 20000 }, async t => {
  const f = await organizationAudienceFixture(t);
  const owner = f.owner();
  const id = await f.openRound('Question réservée à cette invitation');
  assert.deepEqual((await expectStatus(f.send(f.policy, owner), 200)).data.policy, { enabled: false, version: 0, available: true });
  await expectStatus(f.send(f.policy, { cookie: owner.cookie }), 403, 'activity_audience_account_changed');
  await expectStatus(f.configure(true, 0, f.member), 403);
  for (const requestOrigin of [null, foreignOrigin, [origin, origin]]) {
    await expectStatus(f.configure(true, 0, { ...owner, requestOrigin }), 403, 'invalid_origin');
  }
  await expectStatus(f.issue(id), 404, 'activity_audience_unavailable');
  await expectStatus(f.send(f.audiencePath, owner), 404, 'activity_audience_unavailable');
  await expectStatus(f.configure(true, 1), 409, 'activity_audience_policy_changed');
  const enabled = await expectStatus(f.configure(true, 0), 200);
  assert.deepEqual(enabled.data.policy, { enabled: true, version: 1, available: true });
  assert.deepEqual((await expectStatus(f.configure(true, 1), 200)).data, enabled.data);
  await expectStatus(f.issue(id, f.member), 403);
  assert.deepEqual((await expectStatus(f.send(f.audiencePath, owner), 200)).data, { audience: null });
  const invitation = (await expectStatus(f.issue(id), 201)).data;
  const guest = await f.join(invitation.code);
  assert.equal(guest.activity.id, id);
  assert.equal(guest.activity.results, null);
  assert.equal(Object.hasOwn(guest.activity.settings, 'correctOption'), false);
  for (const path of [f.boardPath, `${f.boardPath}/activities`, f.policy]) {
    await expectStatus(f.send(path, guest), 401);
  }
  const vote = { action: 'answer', id, expectedResponseVersion: 0, value: 1 };
  await expectStatus(f.post(roundPath, vote, guest), 200);
  const result = await f.closeRound(id);
  assert.equal(result.data.activity.results.correctCount, 1);
  const closed = await expectStatus(f.send(roundPath, guest), 200);
  assert.equal(closed.data.activity.results.responseCount, 1);
  assert.ok(closed.etag);
  await expectStatus(f.send(roundPath, { ...guest, ifNoneMatch: closed.etag }), 304);

  const disabled = await expectStatus(f.configure(false, 1), 200);
  assert.deepEqual(disabled.data.policy, { enabled: false, version: 2, available: true });
  await expectStatus(f.send(roundPath, { ...guest, ifNoneMatch: closed.etag }), 401, 'activity_audience_unavailable');
  await expectStatus(f.post(roundPath, vote, guest), 401, 'activity_audience_unavailable');
  await expectStatus(f.post(joinPath, { code: invitation.code }, guest), 404, 'activity_audience_unavailable');
  const audit = (await expectStatus(f.send(`${f.organizationPath}/audit`, owner), 200)).data.events;
  assert.equal(audit.filter(event => event.type === 'organization.activity_audience.enabled').length, 1);
  assert.ok(audit.some(event => event.type === 'organization.activity_audience.disabled'));
  assert.ok(audit.some(event => event.type === 'board.activity_audience.issued' && event.boardId === f.board));
  assert.equal(JSON.stringify(audit).includes(invitation.code), false);
  assert.equal(JSON.stringify(audit).includes(guest.scope), false);
  await expectStatus(f.configure(true, 2), 200);
  await expectStatus(f.send(roundPath, guest), 401, 'activity_audience_unavailable');
  const later = await f.openRound('Deuxième activité de l’organisation');
  const next = (await expectStatus(f.issue(later), 201)).data;
  const nextGuest = await f.join(next.code);
  await expectStatus(f.post('/api/auth/logout', {}, owner), 200);
  f.modifyFixture(db => {
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_activity_audiences WHERE id = ?').get(next.audience.id).total, 0);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_activity_audience_sessions WHERE audience_id = ?').get(next.audience.id).total, 0);
  });
  await expectStatus(f.send(roundPath, nextGuest), 401, 'activity_audience_unavailable');
  await expectStatus(f.post(joinPath, { code: next.code }), 404, 'activity_audience_unavailable');
  const renewed = await f.loginAgain();
  assert.deepEqual((await expectStatus(f.send(f.audiencePath, renewed), 200)).data, { audience: null });
  const replacement = (await expectStatus(f.issue(later), 201)).data;
  const durable = await f.join(replacement.code);
  await f.restart();
  const resumed = await expectStatus(f.send(roundPath, durable), 200);
  assert.equal(resumed.data.activity.id, later);
  await expectStatus(f.send(roundPath, nextGuest), 401, 'activity_audience_unavailable');
  f.modifyFixture(db => {
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  });
});

test('organization activity audience retires codes on classification, placement, owner and SSO changes', { timeout: 20000 }, async t => {
  const f = await organizationAudienceFixture(t);
  const owner = f.owner();
  await expectStatus(f.configure(true, 0), 200);
  const id = await f.openRound('Activité avec règles de partage');
  const initial = (await expectStatus(f.issue(id), 201)).data;
  const guest = await f.join(initial.code);
  const catalogPath = `${f.organizationPath}/classification`;
  const labels = [{ id: 'ouvert', name: 'Ouvert', description: 'Participation permise', color: 'teal', guidelineUrl: null, restrictReplication: false },
    { id: 'prive', name: 'Privé', description: 'Participation restreinte', color: 'red', guidelineUrl: null, restrictReplication: true }];
  const catalog = (await expectStatus(f.put(catalogPath, { expectedVersion: 0, catalog: { labels, defaultId: 'ouvert' } }, owner), 200)).data.state;
  await expectStatus(f.post(`${catalogPath}/publish`, { expectedVersion: catalog.version }, owner), 200);
  await expectStatus(f.send(roundPath, guest), 401, 'activity_audience_unavailable');
  const beforeAssignment = (await expectStatus(f.issue(id), 201)).data;
  const taggedGuest = await f.join(beforeAssignment.code);
  const classify = `${f.boardPath}/classification`;
  async function assign(labelId, reason) {
    const { data: { classification } } = await expectStatus(f.send(classify, owner), 200);
    const { data: { draftScope } } = await expectStatus(f.send(f.boardPath, owner), 200);
    return expectStatus(f.put(classify, { expectedVersion: classification.version, catalogVersion: classification.catalogVersion,
      labelId, draftScope, ...(reason && { reason }) }, owner), 200);
  }
  await assign('prive');
  await expectStatus(f.send(roundPath, taggedGuest), 401, 'activity_audience_unavailable');
  await expectStatus(f.issue(id), 404, 'activity_audience_unavailable');
  await assign('ouvert', 'Retour à la classification de recette');
  await expectStatus(f.post(joinPath, { code: beforeAssignment.code }), 404, 'activity_audience_unavailable');
  const beforeMove = (await expectStatus(f.issue(id), 201)).data;
  const movingGuest = await f.join(beforeMove.code);
  async function move(destinationSpaceId) {
    const { data: { draftScope } } = await expectStatus(f.send(f.boardPath, owner), 200);
    const input = { destinationSpaceId, draftScope };
    const { data: { preview } } = await expectStatus(f.post(`${f.boardPath}/space-move/preview`, input, owner), 200);
    const { data: moved } = await expectStatus(f.post(`${f.boardPath}/space-move`, { ...input, previewToken: preview.token }, owner), 200);
    assert.equal(moved.changed, true);
    assert.equal(moved.board.spaceId, destinationSpaceId);
  }
  await move(f.spaces[1]);
  await move(f.spaces[0]);
  await expectStatus(f.send(roundPath, movingGuest), 401, 'activity_audience_unavailable');
  const beforeSso = (await expectStatus(f.issue(id), 201)).data;
  const ssoGuest = await f.join(beforeSso.code);
  f.modifyFixture(db => {
    db.exec(organizationSsoPolicySchema);
    db.prepare(`INSERT INTO organization_sso_policies(organization_id,enforced,version,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds)
      VALUES (?,1,1,'https://identity.example.test',?,?,3600)`).run(f.organization, 'a'.repeat(64), 100);
  });
  await expectStatus(f.send(roundPath, ssoGuest), 401, 'activity_audience_unavailable');
  await expectStatus(f.issue(id), 404, 'activity_audience_unavailable');
  f.modifyFixture(db => db.prepare('UPDATE organization_sso_policies SET enforced = 0, version = 2 WHERE organization_id = ?').run(f.organization));
  await f.restart();
  await expectStatus(f.send(roundPath, ssoGuest), 401, 'activity_audience_unavailable');
  f.modifyFixture(db => {
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_activity_audiences WHERE id = ?').get(beforeSso.audience.id).total, 0);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_activity_audience_sessions WHERE audience_id = ?').get(beforeSso.audience.id).total, 0);
  });
  const beforeTransfer = (await expectStatus(f.issue(id), 201)).data;
  const transferGuest = await f.join(beforeTransfer.code);
  await expectStatus(f.post(`${f.boardPath}/ownership`, { userId: f.member.account }, owner), 200);
  await expectStatus(f.send(roundPath, transferGuest), 401, 'activity_audience_unavailable');
  await expectStatus(f.post(joinPath, { code: beforeTransfer.code }), 404, 'activity_audience_unavailable');
  await expectStatus(f.issue(id, f.member), 201);
});

test('publishing a catalog releases retired guest seats for another organization without raising the quota', { timeout: 20_000 }, async t => {
  const f = await organizationAudienceFixture(t);
  const owner = f.owner();
  const anotherOwner = f.member;
  const otherOrganization = (await expectStatus(f.post('/api/organizations', { name: 'Autre organisation' }, anotherOwner), 201)).data.organization.id;
  const otherPath = `/api/organizations/${otherOrganization}`;
  const otherSpace = (await expectStatus(f.post(`${otherPath}/spaces`, { name: 'Espace indépendant' }, anotherOwner), 201)).data.space.id;
  await expectStatus(f.put(`${otherPath}/activity-audience-policy`, { enabled: true, expectedVersion: 0 }, anotherOwner), 200);
  await expectStatus(f.configure(true, 0), 200);

  async function invitationFor(spaceId, actor, number) {
    const board = (await expectStatus(f.post('/api/boards', { name: `Atelier ${number}`, spaceId }, actor), 201)).data.board.id;
    const activityId = randomUUID();
    const activities = `/api/boards/${board}/activities`;
    await expectStatus(f.post(activities, { action: 'start', id: activityId, kind: 'text', prompt: 'Question de recette', settings: {} }, actor), 200);
    return (await expectStatus(f.post(`${activities}/audience`, { activityId, lifetimeMinutes: 15 }, actor), 201)).data;
  }

  // Deux salles pleines épuisent la part d’un propriétaire, pas celle des autres.
  const crowded = [await invitationFor(f.spaces[0], owner, 'a'), await invitationFor(f.spaces[0], owner, 'b')];
  const third = await invitationFor(f.spaces[0], owner, 'c');
  const neighbour = await invitationFor(otherSpace, anotherOwner, 'voisin');
  f.modifyFixture(db => {
    db.prepare(`WITH RECURSIVE seats(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seats WHERE n < 2000)
      INSERT INTO board_activity_audience_sessions (token_hash, audience_id, scope, participant_id)
      SELECT lower(hex(randomblob(32))), value, lower(hex(randomblob(16))), lower(hex(randomblob(16)))
      FROM json_each(?) CROSS JOIN seats`).run(JSON.stringify(crowded.map(({ audience }) => audience.id)));
  });
  await expectStatus(f.post(joinPath, { code: third.code }), 429, 'activity_audience_limit');
  await expectStatus(f.post(joinPath, { code: neighbour.code }), 200);
  f.modifyFixture(db => db.exec('DELETE FROM board_activity_audience_sessions; DELETE FROM board_activity_audiences;'));

  const firstOrganizationIds = [];
  for (let index = 0; index < 10; index++) {
    firstOrganizationIds.push((await invitationFor(f.spaces[0], owner, index)).audience.id);
  }
  const otherInvitation = await invitationFor(otherSpace, anotherOwner, 'indépendant');
  f.modifyFixture(db => {
    // Populate exactly ten permitted audiences at 2,000 distinct seats each.
    const filled = db.prepare(`WITH RECURSIVE seats(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seats WHERE n < 2000)
      INSERT INTO board_activity_audience_sessions (token_hash, audience_id, scope, participant_id)
      SELECT lower(hex(randomblob(32))), value, lower(hex(randomblob(16))), lower(hex(randomblob(16)))
      FROM json_each(?) CROSS JOIN seats`).run(JSON.stringify(firstOrganizationIds));
    assert.equal(filled.changes, 20_000);
  });
  await expectStatus(f.post(joinPath, { code: otherInvitation.code }), 429, 'activity_audience_limit');

  const catalogPath = `${f.organizationPath}/classification`;
  const labels = [{ id: 'ouvert', name: 'Ouvert', description: 'Participation permise', color: 'teal', guidelineUrl: null }];
  const catalog = (await expectStatus(f.put(catalogPath, { expectedVersion: 0, catalog: { labels, defaultId: 'ouvert' } }, owner), 200)).data.state;
  await expectStatus(f.post(`${catalogPath}/publish`, { expectedVersion: catalog.version }, owner), 200);
  const independentGuest = await f.join(otherInvitation.code);
  assert.equal(independentGuest.activity.id, otherInvitation.audience.activityId);
  f.modifyFixture(db => {
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_activity_audiences').get().total, 1);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_activity_audience_sessions').get().total, 1);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });
});
