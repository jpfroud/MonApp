import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { activityAudienceSchema } from '../../server/activity-audience.mjs';
import { activityAudienceRankingSchema, createActivityAudienceRanking } from '../../server/activity-audience-ranking.mjs';
import { initializeGuestQuizProofBundles } from '../../server/activity-audience-proof-bundles.mjs';
import { activitiesSchema, createActivities, migrateActivities } from '../../server/activities.mjs';
import { organizationActivityAudienceSchema } from '../../server/organization-activity-audience.mjs';
import { createPresentationQuizzes, createPresentationQuizTiming, migratePresentationQuizTiming, presentationQuizSchema } from '../../server/presentation-quiz.mjs';
import { temporaryDatabase } from './support.mjs';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA foreign_keys = ON; CREATE TABLE boards (id TEXT PRIMARY KEY); CREATE TABLE users (id TEXT PRIMARY KEY);');
  db.exec(activitiesSchema + presentationQuizSchema);
  migrateActivities(db);
  migratePresentationQuizTiming(db);
  db.exec(activityAudienceSchema + activityAudienceRankingSchema);

  const boardId = randomUUID();
  const ownerId = 'synthetic-owner';
  const frames = ['first', 'second', 'final'].map((id, generation) => ({ id, generation }));
  const deck = new Map(frames.map(frame => [frame.id, frame]));
  let currentFrame = frames[0];
  let time = Date.now();
  let nativeTime = time;
  t.mock.method(Date, 'now', () => time);
  db.function('unixepoch', precision => { assert.equal(precision, 'subsec'); return nativeTime / 1000; });
  db.prepare('INSERT INTO boards VALUES (?)').run(boardId);
  db.prepare('INSERT INTO users VALUES (?)').run(ownerId);
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function requireBoard(id, user, permits = () => true) {
    assert.equal(id, boardId);
    const role = user === ownerId ? 'owner' : 'viewer';
    assert.ok(permits(role));
    return { role, draft_scope: 'synthetic-scope' };
  }
  const quizTiming = createPresentationQuizTiming(db);
  let ranking = createActivityAudienceRanking(db, { quizTiming, now: () => time });
  let activities = createActivities(db, requireBoard, transaction, quizTiming, ranking);
  const ordinaryActivities = createActivities(db, requireBoard, transaction, quizTiming);
  const quizzes = createPresentationQuizzes(db, {
    requireBoard, requireCurrentSession() {}, transaction, activities, quizTiming,
    presentationSequences: { rankedFrames: (id, ids) => ids.map(key => deck.get(key)) },
  });
  const context = () => ({ frame: currentFrame, deck, host: { session: { user: { id: ownerId }, hash: 'synthetic' } }, scope: 'synthetic-scope' });
  const runId = randomUUID();
  const change = command => quizzes.change(boardId, ownerId, undefined, context, { id: runId, ...command });
  change({ action: 'create', frames: ['first', 'second'], finalFrame: 'final' });
  let grantId;
  let issued = 0;
  let sessions = 0;
  const rounds = db.prepare(`SELECT round.activity_id AS activityId, round.frame_id AS frameId, round.generation,
      question.kind, question.closed_at AS closedAt, round.speed_bonus AS speedBonus
    FROM board_presentation_quiz_rounds AS round
    LEFT JOIN board_activities AS question ON question.board_id = round.board_id AND question.id = round.activity_id
    WHERE round.board_id = ? AND round.run_id = ? ORDER BY round.position`);
  const runRow = db.prepare(`SELECT id, status, final_frame_id AS finalFrame, final_generation AS finalGeneration
    FROM board_presentation_quizzes WHERE board_id = ? AND id = ?`);
  const grantRow = db.prepare('SELECT * FROM board_activity_audiences WHERE id = ?');
  function request(id = runId) {
    const row = runRow.get(boardId, id);
    return { boardId, runId: id, grant: grantId ? grantRow.get(grantId) : null,
      run: row ? { ...row, rounds: rounds.all(boardId, id) } : null };
  }
  function open(frame, timing = {}) {
    currentFrame = deck.get(frame);
    const id = randomUUID();
    change({ action: 'open', activity: { id, kind: 'quiz', prompt: 'Question synthétique', settings: { options: ['A', 'B'], correctOption: 1 } }, ...timing });
    return id;
  }
  function invite(activityId, expiresAt = time + 60_000) {
    grantId = randomUUID();
    db.prepare(`INSERT INTO board_activity_audiences
      (id, board_id, activity_id, owner_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(grantId, boardId, activityId, ownerId, (++issued).toString(16).padStart(64, '0'), time, expiresAt);
    return grantId;
  }
  function session() {
    const participantId = randomUUID();
    const scope = randomUUID();
    db.prepare(`INSERT INTO board_activity_audience_sessions (token_hash, audience_id, scope, participant_id)
      VALUES (?, ?, ?, ?)`).run((++sessions).toString(16).padStart(64, '0'), grantId, scope, participantId);
    return () => ({ ...grantRow.get(grantId), participant_id: participantId, scope });
  }
  return {
    db, boardId, runId, open, invite, session, request,
    readOwner: () => transaction(() => ranking.ownerRead(request())),
    bind: () => transaction(() => ranking.bind(request())),
    publish: () => transaction(() => ranking.publish(request())),
    enroll: guest => transaction(() => ranking.enrollGuest(guest())),
    read: (guest, cursor) => transaction(() => ranking.readGuest(guest(), cursor)),
    answer: (guest, activityId, value, expectedResponseVersion = 0) => transaction(() =>
      activities.answerAudience(boardId, activityId, guest().participant_id, { action: 'answer', id: activityId, value, expectedResponseVersion }, grantId)),
    answerWithoutRanking: (guest, activityId, value, expectedResponseVersion = 0) => transaction(() =>
      ordinaryActivities.answerAudience(boardId, activityId, guest().participant_id, { action: 'answer', id: activityId, value, expectedResponseVersion })),
    close: id => activities.change(boardId, ownerId, { action: 'close', id }),
    memberPublish() { currentFrame = deck.get('final'); return change({ action: 'publish' }); },
    abandon: () => change({ action: 'abandon' }),
    ordinaryOpen() {
      const id = randomUUID();
      activities.change(boardId, ownerId, { action: 'start', id, kind: 'quiz', prompt: 'Quiz ordinaire',
        settings: { options: ['A', 'B'], correctOption: 1 } });
      return id;
    },
    advance: id => db.prepare('UPDATE board_activity_audiences SET activity_id = ? WHERE id = ?').run(id, grantId),
    leave: guest => db.prepare('DELETE FROM board_activity_audience_sessions WHERE participant_id = ?').run(guest().participant_id),
    revoke: () => db.prepare('DELETE FROM board_activity_audiences WHERE id = ?').run(grantId),
    setTime(value, sqlite = value) { time = value; nativeTime = sqlite; },
    reloadRanking() { ranking = createActivityAudienceRanking(db, { quizTiming, now: () => time }); },
    selectProofStorage(proofBundles) {
      if (proofBundles) transaction(() => initializeGuestQuizProofBundles(db));
      ranking = createActivityAudienceRanking(db, { quizTiming, now: () => time, proofBundles });
      activities = createActivities(db, requireBoard, transaction, quizTiming, ranking);
    },
  };
}

test('guest ranking freezes last ballots separately from members and keeps bounded scoped pages', t => {
  const f = fixture(t);
  const first = f.open('first');
  const grant = f.invite(first);
  const guests = Array.from({ length: 28 }, () => f.session());
  const [leaving, noBallot, leader, ...rest] = guests;
  const unranked = f.session();
  const zero = rest.at(-1);
  assert.equal(f.readOwner().invitationId, grant);
  assert.equal(f.readOwner().canBind, true);
  assert.equal(f.bind().state, 'bound');
  assert.equal(f.bind().invitationId, grant);
  for (const guest of guests) assert.equal(f.enroll(guest).state, 'joined');
  assert.equal(f.enroll(leader).state, 'joined');
  f.answer(unranked, first, 1);
  assert.throws(() => f.enroll(unranked), { status: 409 });
  f.answer(leaving, first, 1);
  f.leave(leaving);
  assert.equal(f.read(leaving).state, 'unavailable');
  f.answer(leader, first, 2);
  f.answer(leader, first, 1, 1);
  for (const guest of rest) f.answer(guest, first, guest === zero ? 2 : 1);
  f.close(first);
  assert.throws(() => f.publish(), { status: 409 });

  const second = f.open('second');
  f.advance(second);
  assert.equal(f.read(leader).state, 'joined');
  assert.equal(f.read(unranked).state, 'consent-locked');
  f.answer(leader, second, 1);
  f.close(second);
  f.memberPublish();
  assert.equal(f.read(leader).state, 'joined');
  assert.equal(f.publish().state, 'published');
  assert.equal(f.publish().state, 'published');
  assert.equal(f.read(unranked).state, 'consent-locked');
  assert.equal(f.read(noBallot).mine, null);

  const page = f.read(zero);
  assert.equal(page.state, 'published');
  assert.equal(page.mine.points, 0);
  assert.equal(page.mine.rank, 26);
  assert.equal(page.entries.length, 25);
  assert.deepEqual(page.entries.map(({ rank, points }) => [rank, points]),
    [[1, 2_000], ...Array.from({ length: 24 }, () => [2, 1_000])]);
  assert.match(page.nextCursor, /^[a-z0-9_-]{40}$/iu);
  assert.ok(page.entries.every(row => Object.keys(row).sort().join(',') === 'points,pseudonym,rank'));
  assert.equal(page.entries.some(row => row.pseudonym === page.mine.pseudonym), false);
  assert.throws(() => f.read(leader, page.nextCursor), { status: 400 });
  assert.throws(() => f.read(zero, 'A'.repeat(40)), { status: 400 });
  f.reloadRanking();
  assert.deepEqual(f.read(zero, page.nextCursor).entries, [page.mine]);
  assert.equal(f.read(zero, page.nextCursor).nextCursor, null);
  f.leave(leader);
  assert.equal(f.read(leader).state, 'unavailable');
  assert.deepEqual(f.read(zero).entries, page.entries);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('native enrollment rejects T after a T−1 precheck and authorized consent replays at T', t => {
  const f = fixture(t);
  const start = Date.now();
  const first = f.open('first', { durationSeconds: 30 });
  f.invite(first);
  const enrolled = f.session();
  const late = f.session();
  f.bind();
  f.setTime(start + 29_999);
  assert.equal(f.enroll(enrolled).state, 'joined');
  f.setTime(start + 29_999, start + 30_000);
  assert.equal(f.read(late).state, 'consent-available');
  assert.throws(() => f.enroll(late), { status: 409, code: 'activity_deadline_reached' });
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_enrollments').get().total, 1);
  f.setTime(start + 30_000);
  assert.equal(f.enroll(enrolled).state, 'joined');
  assert.equal(f.read(late).state, 'consent-locked');
});

for (const proofBundles of [false, true]) test(`expiry during ${proofBundles ? 'bundle' : 'legacy'} freezing rolls back every score and leaves no publication key`, t => {
  const f = fixture(t);
  f.selectProofStorage(proofBundles);
  const start = Date.now();
  const expiry = start + 60_000;
  const first = f.open('first', proofBundles ? { speedBonus: true, durationSeconds: 30 } : {});
  f.invite(first, expiry);
  const guest = f.session();
  f.bind();
  f.enroll(guest);
  f.answer(guest, first, 1);
  f.close(first);
  const second = f.open('second');
  f.advance(second);
  f.close(second);
  assert.equal(f.readOwner().canPublish, true);

  f.db.function('synthetic_expiry_at_scoring', () => { f.setTime(expiry); return 0; });
  f.db.exec(`CREATE TRIGGER synthetic_expiry AFTER INSERT ON board_presentation_quiz_guest_scores
    BEGIN SELECT synthetic_expiry_at_scoring(); END;`);
  assert.throws(() => f.publish(), { status: 409 });
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_scores').get().total, 0);
  assert.equal(f.db.prepare('SELECT publication_key FROM board_presentation_quiz_guest_cohorts').get().publication_key, null);
  assert.throws(() => f.read(guest), { status: 401 });
  if (proofBundles) assert.equal(bundledProofs(f).length, 1);
});

async function interruptPublication(path, ownerRequest, afterCommit, proofBundles) {
  const rankingModule = new URL('../../server/activity-audience-ranking.mjs', import.meta.url).href;
  const timingModule = new URL('../../server/presentation-quiz.mjs', import.meta.url).href;
  const source = `
    import { DatabaseSync } from 'node:sqlite';
    import { createActivityAudienceRanking } from ${JSON.stringify(rankingModule)};
    import { createPresentationQuizTiming } from ${JSON.stringify(timingModule)};
    const [path, ownerRequest, afterCommit, proofBundles] = process.argv.slice(1);
    const db = new DatabaseSync(path);
    db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
    const ranking = createActivityAudienceRanking(db, { quizTiming: createPresentationQuizTiming(db), proofBundles: proofBundles === 'true' });
    db.exec('BEGIN IMMEDIATE');
    if (ranking.publish(JSON.parse(ownerRequest)).state !== 'published') throw new Error('Publication not staged');
    if (afterCommit === 'true') db.exec('COMMIT');
    process.stdout.write('ready');
    process.stdin.resume();
  `;
  const child = spawn(process.execPath, ['--input-type=module', '--eval', source, path, JSON.stringify(ownerRequest), String(afterCommit), String(proofBundles)],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  const closed = once(child, 'close');
  try {
    const result = await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(8_000) }).then(([data]) => data.toString()),
      closed.then(() => { throw new Error('Worker exited before reaching the publication boundary'); }),
    ]);
    assert.equal(result, 'ready');
    assert.equal(child.kill('SIGKILL'), true);
    assert.deepEqual(await closed, [null, 'SIGKILL']);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await closed;
  }
}

for (const [withBonus, proofBundles] of [[false, false], [true, false], [true, true]]) test(`a process interruption respects the commit boundary of a ${proofBundles ? 'bundled' : withBonus ? 'mixed' : 'fixed'} ranking`, async t => {
  const f = fixture(t);
  f.selectProofStorage(proofBundles);
  const first = f.open('first');
  f.invite(first);
  const guest = f.session();
  f.bind();
  f.enroll(guest);
  f.answer(guest, first, 1);
  f.close(first);
  const second = f.open('second', withBonus ? { durationSeconds: 30, speedBonus: true } : {});
  f.advance(second);
  if (withBonus) f.setTime(Date.now() + 15_000);
  f.answer(guest, second, 1);
  f.close(second);
  assert.equal(f.readOwner().canPublish, true);
  const privateCopy = await temporaryDatabase();
  t.after(() => privateCopy.close());

  for (const committed of [false, true]) {
    const path = join(dirname(privateCopy.path), committed ? 'committed.sqlite' : 'uncommitted.sqlite');
    f.db.prepare('VACUUM INTO ?').run(path);
    await interruptPublication(path, f.request(), committed, proofBundles);
    const reopened = new DatabaseSync(path);
    try {
      reopened.exec('PRAGMA foreign_keys = ON;');
      const ranking = createActivityAudienceRanking(reopened, { quizTiming: createPresentationQuizTiming(reopened) });
      assert.equal(reopened.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      assert.deepEqual(reopened.prepare('PRAGMA foreign_key_check').all(), []);
      const { state, entries } = ranking.readGuest(guest());
      assert.equal(state, committed ? 'published' : 'joined');
      assert.deepEqual(entries?.map(row => [row.rank, row.points]), committed ? [[1, withBonus ? 1750 : 2000]] : undefined);
      assert.equal(reopened.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_scores').get().total, Number(committed));
      if (proofBundles) assert.equal(bundledProofs({ db: reopened }).length, Number(!committed));
    } finally { reopened.close(); }
  }
});

test('markers prevent reuse in both directions after a grant or run is deleted', t => {
  const f = fixture(t);
  const first = f.open('first');
  f.invite(first);
  const guest = f.session();
  f.bind();
  f.enroll(guest);
  f.answer(guest, first, 1);
  f.revoke();
  f.invite(first);
  assert.equal(f.readOwner().reason, 'cohort_closed');
  assert.throws(() => f.bind(), { status: 409 });
  const count = table => f.db.prepare(`SELECT count(*) AS total FROM ${table}`).get().total;
  assert.equal(count('board_presentation_quiz_guest_enrollments'), 0);
  assert.equal(count('board_presentation_quiz_guest_run_uses'), 1);
  assert.equal(count('board_activity_guest_responses'), 1);

  const other = fixture(t);
  const otherFirst = other.open('first');
  other.invite(otherFirst);
  other.bind();
  other.db.prepare('DELETE FROM board_presentation_quizzes WHERE board_id = ? AND id = ?').run(other.boardId, other.runId);
  assert.equal(other.db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_grant_uses').get().total, 1);
  assert.equal(other.db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_cohorts').get().total, 0);
  assert.deepEqual(other.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('bonus proof follows the guest ballot version and the native exclusive deadline', t => {
  const f = fixture(t);
  const start = Date.now();
  const first = f.open('first', { durationSeconds: 30, speedBonus: true });
  f.invite(first);
  const [fast, corrected, last, noConsent] = Array.from({ length: 4 }, () => f.session());
  assert.equal(f.bind().state, 'bound');
  for (const guest of [fast, corrected, last]) assert.equal(f.enroll(guest).state, 'joined');
  const proof = guest => f.db.prepare(`SELECT version, points FROM board_presentation_quiz_guest_ballot_speed
    WHERE board_id = ? AND activity_id = ? AND participant_id = ?`).get(f.boardId, first, guest().participant_id);
  assert.equal(f.answer(fast, first, 1).activity.myResponse.version, 1);
  assert.equal(proof(fast).points, 1000);
  f.answer(corrected, first, 2);
  assert.equal(proof(corrected).points, 0);
  f.answer(noConsent, first, 1);
  assert.equal(proof(noConsent), undefined);
  f.setTime(start + 14_999, start + 15_000);
  assert.equal(f.answer(corrected, first, 1, 1).activity.myResponse.version, 2);
  assert.equal(proof(corrected).points, 750);
  assert.throws(() => f.answer(corrected, first, 2, 1), { status: 409, code: 'activity_response_changed' });
  f.setTime(start + 29_999);
  f.answer(last, first, 1);
  assert.equal(proof(last).points, 500);
  f.setTime(start + 29_999, start + 30_000);
  assert.throws(() => f.answer(last, first, 2, 1), { status: 409, code: 'activity_deadline_reached' });
  assert.equal(f.answer(corrected, first, 1, 1).activity.myResponse.version, 2);
  assert.equal(proof(corrected).points, 750);
  assert.equal(proof(last).version, 1);
});

test('mixed guest publication keeps proof through member publication and refuses missing or stale proof', t => {
  const f = fixture(t);
  const start = Date.now();
  const first = f.open('first', { durationSeconds: 30, speedBonus: true });
  f.invite(first);
  f.bind();
  const [leader, wrong, missing, stale] = Array.from({ length: 4 }, () => f.session());
  for (const guest of [leader, wrong, missing, stale]) f.enroll(guest);
  const count = () => f.db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_ballot_speed').get().total;
  f.db.exec(`CREATE TRIGGER test_interrupt_guest_proof BEFORE INSERT ON board_presentation_quiz_guest_ballot_speed
    BEGIN SELECT RAISE(ABORT, 'fixture interrupted proof'); END`);
  assert.throws(() => f.answer(leader, first, 1), /fixture interrupted proof/);
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_activity_guest_responses').get().total, 0);
  f.db.exec('DROP TRIGGER test_interrupt_guest_proof');
  f.setTime(start + 15_000);
  f.answer(leader, first, 1);
  f.answer(wrong, first, 2);
  f.answerWithoutRanking(missing, first, 2);
  f.answer(stale, first, 1);
  f.answerWithoutRanking(stale, first, 2, 1);
  assert.equal(f.answer(stale, first, 2, 1).activity.myResponse.version, 2);
  assert.equal(count(), 3);
  f.close(first);
  const second = f.open('second');
  f.advance(second);
  f.answer(leader, second, 1);
  f.close(second);
  f.memberPublish();
  assert.equal(count(), 3);
  assert.throws(() => f.publish(), { status: 409, code: 'activity_audience_ranking_bonus_proof_missing' });
  f.leave(missing);
  assert.throws(() => f.publish(), { status: 409, code: 'activity_audience_ranking_bonus_proof_missing' });
  f.leave(stale);
  assert.equal(f.read(leader).state, 'joined');
  assert.equal(f.publish().state, 'published');
  assert.deepEqual(f.read(leader).entries.map(({ rank, points }) => [rank, points]), [[1, 1750], [2, 0]]);
  assert.equal(count(), 0);
  f.reloadRanking();
  assert.equal(f.read(leader).mine.points, 1750);
  const ordinary = f.ordinaryOpen();
  f.advance(ordinary);
  assert.equal(f.read(leader).state, 'unavailable');
  f.answer(leader, ordinary, 1);
  assert.equal(count(), 0);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('abandoning or revoking a guest bonus removes proof while preserving ordinary ballots', t => {
  for (const action of ['abandon', 'revoke']) {
    const f = fixture(t);
    const activityId = f.open('first', { durationSeconds: 30, speedBonus: true });
    f.invite(activityId);
    f.bind();
    const guest = f.session();
    f.enroll(guest);
    f.answer(guest, activityId, 1);
    const count = () => f.db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_ballot_speed').get().total;
    assert.equal(count(), 1);
    f[action]();
    assert.equal(count(), 0);
    if (action === 'abandon') {
      assert.equal(f.read(guest).state, 'unavailable');
      assert.equal(f.answer(guest, activityId, 2, 1).activity.myResponse.version, 2);
      assert.equal(count(), 0);
    }
    assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_activity_guest_responses').get().total, 1);
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  }
});

test('revoking a cohort purges proofs before either branch of enrollment cascades', async t => {
  for (const root of ['invitation', 'sponsor session', 'quiz run']) await t.test(root, subtest => {
    const f = fixture(subtest);
    const activityId = f.open('first', { durationSeconds: 30, speedBonus: true });
    const grantId = f.invite(activityId);
    f.bind();
    const guests = Array.from({ length: 3 }, () => f.session());
    for (const guest of guests) {
      f.enroll(guest);
      f.answer(guest, activityId, 1);
    }

    const count = table => f.db.prepare(`SELECT count(*) AS total FROM ${table}`).get().total;
    const proofCount = () => count('board_presentation_quiz_guest_ballot_speed');
    assert.equal(proofCount(), 3);
    f.leave(guests[0]);
    assert.equal(proofCount(), 2);
    assert.equal(f.read(guests[1]).state, 'joined');

    f.db.exec(`CREATE TEMP TRIGGER test_enrollment_cascade_order
      BEFORE DELETE ON board_presentation_quiz_guest_enrollments
      WHEN EXISTS (SELECT 1 FROM board_presentation_quiz_guest_ballot_speed
        WHERE board_id = OLD.board_id AND run_id = OLD.run_id AND participant_id = OLD.participant_id)
      BEGIN SELECT RAISE(ABORT, 'fixture enrollment cascade started with proof still present'); END;
      CREATE TEMP TRIGGER test_session_cascade_order
      BEFORE DELETE ON board_activity_audience_sessions
      WHEN EXISTS (SELECT 1 FROM board_presentation_quiz_guest_ballot_speed WHERE participant_id = OLD.participant_id)
      BEGIN SELECT RAISE(ABORT, 'fixture session cascade started with proof still present'); END;`);

    let retire = f.revoke;
    let rootTable = 'board_activity_audiences';
    if (root === 'sponsor session') {
      f.db.exec(`CREATE TABLE organizations (id TEXT PRIMARY KEY);
        CREATE TABLE sessions (token_hash TEXT PRIMARY KEY);
        CREATE TABLE organization_classifications (organization_id TEXT, published_version INTEGER);
        CREATE TABLE board_classifications (board_id TEXT, organization_id TEXT, version INTEGER);
        CREATE TABLE organization_boards (board_id TEXT, organization_id TEXT, space_id TEXT);
        ${organizationActivityAudienceSchema}`);
      f.db.exec("INSERT INTO organizations VALUES ('organization-fixture');");
      const sponsor = 'e'.repeat(64);
      f.db.prepare('INSERT INTO sessions VALUES (?)').run(sponsor);
      f.db.prepare("INSERT INTO board_activity_audience_organization VALUES (?, 'organization-fixture', ?, '[]')").run(grantId, sponsor);
      retire = () => f.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sponsor);
    } else if (root === 'quiz run') {
      retire = () => f.db.prepare('DELETE FROM board_presentation_quizzes WHERE board_id = ? AND id = ?').run(f.boardId, f.runId);
      rootTable = 'board_presentation_quizzes';
    }
    f.db.exec(`CREATE TEMP TRIGGER test_retire_failure AFTER DELETE ON ${rootTable}
      BEGIN SELECT RAISE(ABORT, 'fixture retirement interrupted after cascades'); END;`);
    assert.throws(retire, /fixture retirement interrupted after cascades/u);
    assert.equal(proofCount(), 2);
    assert.equal(count('board_activity_audience_sessions'), 2);
    assert.equal(f.read(guests[1]).state, 'joined');
    f.db.exec('DROP TRIGGER test_retire_failure;');
    retire();
    assert.equal(proofCount(), 0);
    assert.equal(count('board_presentation_quiz_guest_enrollments'), 0);
    assert.equal(count('board_activity_guest_responses'), 3);
    assert.equal(count('board_presentation_quiz_guest_run_uses'), root === 'quiz run' ? 0 : 1);
    assert.equal(count('board_presentation_quiz_guest_grant_uses'), root === 'quiz run' ? 1 : 0);
    assert.equal(count('board_activity_audience_sessions'), root === 'quiz run' ? 2 : 0);
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  });
});

function bundledProofs(f) {
  return f.db.prepare(`SELECT key AS activity, json_extract(value, '$[0]') AS version, json_extract(value, '$[1]') AS points
    FROM board_presentation_quiz_guest_ballot_bundles CROSS JOIN jsonb_each(payload) ORDER BY key`).all()
    .map(row => ({ ...row }));
}

function legacyProofCount(f) {
  return f.db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_ballot_speed').get().total;
}

test('guest proof bundles move a pending legacy proof, import an old correction and never reconstruct missing evidence', t => {
  const f = fixture(t);
  const speed = f.open('first', { speedBonus: true, durationSeconds: 30 });
  f.invite(speed);
  const opened = f.request().grant.created_at;
  f.bind();
  const guest = f.session();
  const unproven = f.session();
  f.enroll(guest);
  f.enroll(unproven);
  f.answer(guest, speed, 2);
  assert.equal(legacyProofCount(f), 1);

  f.selectProofStorage(true);
  assert.equal(legacyProofCount(f), 0);
  assert.deepEqual(bundledProofs(f), [{ activity: speed, version: 1, points: 0 }]);
  f.selectProofStorage(true);
  assert.deepEqual(bundledProofs(f), [{ activity: speed, version: 1, points: 0 }]);

  f.selectProofStorage(false);
  f.setTime(opened + 15_000);
  assert.equal(f.answer(guest, speed, 1, 1).activity.myResponse.version, 2);
  f.answerWithoutRanking(unproven, speed, 1);
  assert.equal(legacyProofCount(f), 1);
  f.selectProofStorage(true);
  assert.equal(legacyProofCount(f), 0);
  assert.deepEqual(bundledProofs(f), [{ activity: speed, version: 2, points: 750 }]);
  f.setTime(opened + 25_000);
  assert.equal(f.answer(guest, speed, 1, 1).activity.myResponse.version, 2);
  assert.equal(f.answer(unproven, speed, 1).activity.myResponse.version, 1);
  assert.deepEqual(bundledProofs(f), [{ activity: speed, version: 2, points: 750 }]);

  f.close(speed);
  const fixed = f.open('second');
  f.advance(fixed);
  f.answer(guest, fixed, 1);
  f.close(fixed);
  f.memberPublish();
  assert.throws(f.publish, { code: 'activity_audience_ranking_bonus_proof_missing' });
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_scores').get().total, 0);
  f.leave(unproven);
  f.selectProofStorage(false);
  assert.throws(f.publish, { code: 'activity_audience_ranking_bonus_proof_missing' });
  f.selectProofStorage(true);
  assert.equal(f.publish().state, 'published');
  assert.deepEqual(bundledProofs(f), []);
  assert.equal(legacyProofCount(f), 0);
  const published = f.read(guest);
  assert.deepEqual(published.entries.map(x => x.points), [1750]);
  f.selectProofStorage(false);
  assert.equal(f.publish().state, 'published');
  assert.deepEqual(f.read(guest), published);
  assert.deepEqual(bundledProofs(f), []);
  f.selectProofStorage(true);
  assert.deepEqual(f.read(guest), published);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('bundle scoring refuses missing or stale proof even when every final answer is incorrect', t => {
  const f = fixture(t);
  f.selectProofStorage(true);
  const bonus = f.open('first', { speedBonus: true, durationSeconds: 30 });
  f.invite(bonus);
  f.bind();
  const [ranked, missing, stale] = Array.from({ length: 3 }, () => f.session());
  for (const guest of [ranked, missing, stale]) f.enroll(guest);
  f.answer(ranked, bonus, 2);
  f.answerWithoutRanking(missing, bonus, 2);
  f.answer(stale, bonus, 1);
  f.answerWithoutRanking(stale, bonus, 2, 1);
  f.close(bonus);
  const fixed = f.open('second');
  f.advance(fixed);
  for (const guest of [ranked, missing, stale]) f.answer(guest, fixed, 2);
  f.close(fixed);

  assert.throws(f.publish, { code: 'activity_audience_ranking_bonus_proof_missing' });
  f.leave(missing);
  assert.throws(f.publish, { code: 'activity_audience_ranking_bonus_proof_missing' });
  assert.equal(f.read(ranked).state, 'joined');
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_guest_scores').get().total, 0);
  f.leave(stale);
  assert.equal(f.publish().state, 'published');
  assert.deepEqual(f.read(ranked).entries.map(({ rank, points }) => [rank, points]), [[1, 0]]);
  assert.deepEqual(bundledProofs(f), []);
});

test('bundle safeguards reject oversized pairs, noninteger points and orphan entries and remove just the deleted ballot', t => {
  const f = fixture(t);
  f.selectProofStorage(true);
  const timing = { speedBonus: true, durationSeconds: 30 };
  const first = f.open('first', timing);
  f.invite(first);
  f.bind();
  const guest = f.session();
  f.enroll(guest);
  f.answer(guest, first, 1);
  f.close(first);
  const second = f.open('second', timing);
  f.advance(second);
  f.answer(guest, second, 2);
  assert.equal(bundledProofs(f).length, 2);

  const bundle = 'board_presentation_quiz_guest_ballot_bundles';
  const corrupt = f.db.prepare(`UPDATE ${bundle} SET payload = jsonb_set(payload, ?, jsonb(?))`);
  assert.throws(() => corrupt.run(`$."${first}"`, '[1, 750.0]'), /Invalid guest quiz proof bundle/u);
  assert.throws(() => corrupt.run('$."unrelated"', '[1, 750]'), /Invalid guest quiz proof bundle/u);
  assert.throws(() => corrupt.run(`$."${first}"`, '[1, 750, 900]'), /Invalid guest quiz proof bundle/u);
  assert.equal(bundledProofs(f).length, 2);

  const p = guest().participant_id;
  const ballot = 'board_activity_guest_responses';
  assert.throws(() => f.db.prepare(`UPDATE ${ballot} SET activity_id = 'unrelated' WHERE activity_id = ? AND participant_id = ?`).run(first, p),
    /Guest quiz proof bundle references this ballot/u);
  f.db.prepare(`DELETE FROM ${ballot} WHERE activity_id = ? AND participant_id = ?`).run(first, p);
  assert.deepEqual(bundledProofs(f), [{ activity: second, version: 1, points: 0 }]);
  f.leave(guest);
  assert.deepEqual(bundledProofs(f), []);
  assert.equal(f.db.prepare(`SELECT count(*) AS total FROM ${ballot}`).get().total, 1);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('bundle migration aborts and preserves both layouts if a legacy proof disagrees at the same version', t => {
  const f = fixture(t);
  f.selectProofStorage(true);
  const activity = f.open('first', { speedBonus: true, durationSeconds: 30 });
  f.invite(activity);
  f.bind();
  const guest = f.session();
  f.enroll(guest);
  f.answer(guest, activity, 2);
  f.db.prepare(`INSERT INTO board_presentation_quiz_guest_ballot_speed
    (board_id, run_id, activity_id, participant_id, version, points) VALUES (?, ?, ?, ?, 1, 750)`)
    .run(f.boardId, f.runId, activity, guest().participant_id);
  assert.throws(() => f.selectProofStorage(true), /Conflicting proof for the same guest quiz ballot version/u);
  assert.deepEqual(bundledProofs(f), [{ activity, version: 1, points: 0 }]);
  assert.equal(legacyProofCount(f), 1);
});

test('a bundled ballot or session withdrawal preserves the proof of another guest on both rounds', t => {
  const f = fixture(t);
  f.selectProofStorage(true);
  const timing = { speedBonus: true, durationSeconds: 30 };
  const first = f.open('first', timing);
  f.invite(first);
  f.bind();
  const guests = [f.session(), f.session()];
  for (const guest of guests) {
    f.enroll(guest);
    f.answer(guest, first, 1);
  }
  f.close(first);
  const second = f.open('second', timing);
  f.advance(second);
  for (const guest of guests) f.answer(guest, second, 2);

  const [leaving, remaining] = guests;
  const proofs = f.db.prepare(`SELECT key AS activity FROM board_presentation_quiz_guest_ballot_bundles
    CROSS JOIN jsonb_each(payload) WHERE participant_id = ? ORDER BY key`);
  const activities = guest => proofs.all(guest().participant_id).map(row => row.activity);
  const bothRounds = [first, second].sort();
  assert.deepEqual(activities(leaving), bothRounds);
  assert.deepEqual(activities(remaining), bothRounds);
  f.db.prepare('DELETE FROM board_activity_guest_responses WHERE activity_id = ? AND participant_id = ?')
    .run(first, leaving().participant_id);
  assert.deepEqual(activities(leaving), [second]);
  assert.deepEqual(activities(remaining), bothRounds);

  f.leave(leaving);
  assert.deepEqual(activities(leaving), []);
  assert.deepEqual(activities(remaining), bothRounds);
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_activity_guest_responses').get().total, 3);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

for (const parent of ['invitation', 'cohort']) test(`retiring the ${parent} purges bundled proofs before cascading through enrollments`, t => {
  const f = fixture(t);
  f.selectProofStorage(true);
  const activity = f.open('first', { speedBonus: true, durationSeconds: 30 });
  f.invite(activity);
  f.bind();
  const guest = f.session();
  f.enroll(guest);
  f.answer(guest, activity, 1);
  assert.equal(bundledProofs(f).length, 1);
  f.db.exec(`CREATE TRIGGER assert_bundle_purge_first BEFORE DELETE ON board_presentation_quiz_guest_enrollments
    WHEN EXISTS (SELECT 1 FROM board_presentation_quiz_guest_ballot_bundles
      WHERE board_id = OLD.board_id AND run_id = OLD.run_id AND participant_id = OLD.participant_id)
    BEGIN SELECT RAISE(ABORT, 'Expected proof purge before enrollment cascade'); END;`);
  if (parent === 'invitation') f.revoke();
  else f.db.prepare('DELETE FROM board_presentation_quiz_guest_cohorts WHERE board_id = ? AND run_id = ?').run(f.boardId, f.runId);
  assert.deepEqual(bundledProofs(f), []);
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_activity_guest_responses').get().total, 1);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});
