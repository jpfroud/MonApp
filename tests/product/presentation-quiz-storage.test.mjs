import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { activitiesSchema, createActivities, migrateActivities } from '../../server/activities.mjs';
import { createPresentationQuizzes, createPresentationQuizTiming, migratePresentationQuizTiming, presentationQuizSchema } from '../../server/presentation-quiz.mjs';

test('ranking pages advance by stable positions while an eligible viewer keeps their score', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys = ON; CREATE TABLE boards (id TEXT PRIMARY KEY); CREATE TABLE users (id TEXT PRIMARY KEY);');
    db.exec(activitiesSchema + presentationQuizSchema);
    migrateActivities(db);
    migratePresentationQuizTiming(db);
    const board = 'test-board';
    const owner = 'test-owner';
    const scope = 'test-scope';
    const users = db.prepare('INSERT INTO users (id) VALUES (?)');
    db.prepare('INSERT INTO boards (id) VALUES (?)').run(board);
    users.run(owner);
    const members = Array.from({ length: 28 }, (_, index) => {
      const actor = `fixture-reader-${index}`;
      users.run(actor);
      return actor;
    });
    function requireBoard(id, actor, permits = () => true) {
      assert.equal(id, board);
      const role = actor === owner ? 'owner' : 'viewer';
      assert.ok(permits(role));
      return { role, draft_scope: scope };
    }
    function transaction(work) {
      db.exec('BEGIN');
      try { const result = work(); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    }
    const activities = createActivities(db, requireBoard, transaction);
    const sites = ['first', 'second', 'result'].map((id, generation) => ({ id, generation }));
    const deck = new Map(sites.map(item => [item.id, item]));
    const presentationSequences = { rankedFrames: (id, ids) => ids.map(key => deck.get(key)) };
    const tests = createPresentationQuizzes(db, { requireBoard, requireCurrentSession() {}, transaction, presentationSequences, activities });
    let currentFrame = sites[0];
    const context = () => ({ frame: currentFrame, deck, host: { session: { user: { id: owner }, hash: 'fixture' } }, scope });
    const id = randomUUID();
    const change = (user, input) => tests.change(board, user, undefined, context, { id, ...input });
    change(owner, { action: 'create', frames: ['first', 'second'], finalFrame: 'result' });
    for (const [index, frame] of sites.slice(0, 2).entries()) {
      currentFrame = frame;
      const activity = { action: 'start', id: randomUUID(), kind: 'quiz', prompt: 'Question de recette', settings: { options: ['A', 'B'], correctOption: 1 } };
      change(owner, { action: 'open', activity });
      if (index === 0) {
        for (const [position, member] of members.entries()) {
          change(member, { action: 'join' });
          // The last enrollment has no ballot and should be removed at publication.
          if (position === 27) continue;
          activities.change(board, member, { action: 'answer', id: activity.id, value: position === 26 ? 2 : 1, expectedResponseVersion: 0 });
        }
      }
      activities.change(board, owner, { action: 'close', id: activity.id });
    }
    currentFrame = sites[2];
    const first = change(owner, { action: 'publish' }).frame.results;
    assert.equal(first.nextAfter, 25);
    assert.equal(first.entries.length, 25);
    assert.ok(first.entries.every(row => row.points === 1000 && row.rank === 1));
    const read = after => tests.read(board, members[26], undefined, context, { run: id, after }).frame.results;
    const tail = read(first.nextAfter);
    assert.equal(tail.nextAfter, null);
    assert.deepEqual(tail.entries.map(row => [row.rank, row.points]), [[1, 1000], [27, 0]]);
    assert.deepEqual(tail.mine, read(0).mine);
    assert.equal(tail.mine.rank, 27);
    assert.equal(read(0).entries.some(row => row.pseudonym === tail.mine.pseudonym), false);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_members').get().total, 27);
    assert.equal(db.prepare('EXPLAIN QUERY PLAN SELECT position FROM board_presentation_quiz_members WHERE board_id = ? AND run_id = ? AND position > ? ORDER BY position').all(board, id, 25)
      .some(row => /board_presentation_quiz_members_score/u.test(row.detail)), true);
    db.prepare('DELETE FROM users WHERE id = ?').run(members[26]);
    assert.equal(read(0).mine, null);
    db.prepare('DELETE FROM boards WHERE id = ?').run(board);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_presentation_quizzes').get().total, 0);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_members').get().total, 0);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
});

function speedFixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA foreign_keys = ON; CREATE TABLE boards (id TEXT PRIMARY KEY); CREATE TABLE users (id TEXT PRIMARY KEY);');
  db.exec(activitiesSchema + presentationQuizSchema);
  migrateActivities(db);
  migratePresentationQuizTiming(db);

  const boardId = 'speed-fixture-board';
  const owner = 'speed-fixture-owner';
  const scope = 'speed-fixture-scope';
  db.prepare('INSERT INTO boards (id) VALUES (?)').run(boardId);
  const addUser = db.prepare('INSERT INTO users (id) VALUES (?)');
  for (const user of [owner, 'early', 'mid', 'late', 'incorrect', 'tie', 'unranked']) addUser.run(user);
  const frames = ['first', 'second', 'result'].map((id, generation) => ({ id, generation }));
  const deck = new Map(frames.map(frame => [frame.id, frame]));
  let frame = frames[0];
  let time = Date.now();
  t.mock.method(Date, 'now', () => time);
  // Override only this test connection so BEFORE and AFTER triggers have the same exact SQLite instant.
  db.function('unixepoch', precision => { assert.equal(precision, 'subsec'); return time / 1000; });
  function transaction(work, mode = 'IMMEDIATE') {
    db.exec(`BEGIN ${mode}`);
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function requireBoard(id, user, permits = () => true) {
    assert.equal(id, boardId);
    const role = user === owner ? 'owner' : 'viewer';
    assert.ok(permits(role));
    return { role, draft_scope: scope };
  }
  const activities = createActivities(db, requireBoard, transaction, createPresentationQuizTiming(db));
  const quizzes = createPresentationQuizzes(db, {
    requireBoard, requireCurrentSession() {}, transaction, activities,
    presentationSequences: { rankedFrames: (id, ids) => ids.map(key => deck.get(key)) },
  });
  const context = () => ({ frame, deck, host: { session: { user: { id: owner }, hash: 'fixture' } }, scope });
  const id = randomUUID();
  const change = (user, input) => quizzes.change(boardId, user, undefined, context, { id, ...input });
  const question = () => ({ action: 'start', id: randomUUID(), kind: 'quiz', prompt: 'Question synthétique',
    settings: { options: ['Correct', 'Incorrect'], correctOption: 1 } });
  const answer = (user, activity, value, expectedResponseVersion = 0) =>
    activities.change(boardId, user, { action: 'answer', id: activity.id, value, expectedResponseVersion });
  const close = activity => activities.change(boardId, owner, { action: 'close', id: activity.id });
  const open = (activity, speedBonus = false) => change(owner, { action: 'open', activity, ...(speedBonus && { speedBonus, durationSeconds: 30 }) });
  const scores = () => db.prepare(`SELECT user_id AS user, version, speed_points AS points
    FROM board_presentation_quiz_ballot_speed WHERE board_id = ? AND run_id = ? ORDER BY user_id`).all(boardId, id).map(row => ({ ...row }));
  change(owner, { action: 'create', frames: ['first', 'second'], finalFrame: 'result' });
  return { db, id, boardId, owner, context, quizzes, change, question, answer, close, open, scores,
    select(id) { frame = deck.get(id); }, setTime(value) { time = value; } };
}

test('speed ranking uses the native decision instant with exact bounds, corrections and synchronous purge', t => {
  const f = speedFixture(t);
  const timed = f.question();
  const openedAt = Date.now();
  f.open(timed, true);
  for (const member of ['early', 'mid', 'late', 'incorrect', 'tie']) f.change(member, { action: 'join' });
  f.answer('early', timed, 1);
  f.answer('mid', timed, 2);
  f.setTime(openedAt + 15_000);
  f.answer('mid', timed, 1, 1);
  f.answer('tie', timed, 1);
  f.answer('incorrect', timed, 2);
  f.answer('unranked', timed, 1);
  f.setTime(openedAt + 29_999);
  f.answer('late', timed, 1);
  f.answer('mid', timed, 1, 1);
  f.answer('early', timed, 1, 1);
  const saved = [
    { user: 'early', version: 1, points: 1000 },
    { user: 'incorrect', version: 1, points: 750 },
    { user: 'late', version: 1, points: 500 },
    { user: 'mid', version: 2, points: 750 },
    { user: 'tie', version: 1, points: 750 },
  ];
  assert.deepEqual(f.scores(), saved);
  f.setTime(openedAt + 30_000);
  assert.throws(() => f.answer('late', timed, 2, 1), { status: 409, code: 'activity_deadline_reached' });
  assert.deepEqual(f.answer('late', timed, 1).activity.myResponse, { version: 1, value: 1 });
  assert.deepEqual(f.scores(), saved);
  f.close(timed);
  f.select('second');
  const fixed = f.question();
  f.open(fixed);
  for (const member of ['early', 'mid', 'late', 'tie', 'unranked']) f.answer(member, fixed, 1);
  f.close(fixed);
  f.select('result');
  const published = f.change(f.owner, { action: 'publish' }).frame.results;
  assert.deepEqual(published.entries.map(({ rank, points }) => [rank, points]), [[1, 2000], [2, 1750], [2, 1750], [4, 1500], [5, 0]]);
  assert.equal(f.quizzes.read(f.boardId, 'unranked', undefined, f.context, { run: f.id, after: 0 }).frame.results.mine, null);
  const stored = f.db.prepare('SELECT status, score_version AS scoreVersion FROM board_presentation_quizzes WHERE board_id = ? AND id = ?')
    .get(f.boardId, f.id);
  assert.deepEqual({ ...stored }, { status: 'published', scoreVersion: 1 });
  assert.deepEqual(f.scores(), []);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('deleting either speed-score parent purges only its private points', t => {
  const f = speedFixture(t);
  const question = f.question();
  f.open(question, true);
  for (const user of ['early', 'mid', 'tie']) {
    f.change(user, { action: 'join' });
    f.answer(user, question, 1);
  }
  const scores = f.scores();
  assert.deepEqual(scores.map(row => row.user), ['early', 'mid', 'tie']);

  const enrollment = f.db.prepare('SELECT 1 AS enrolled FROM board_presentation_quiz_members WHERE board_id = ? AND run_id = ? AND user_id = ?');
  const ballot = f.db.prepare('SELECT version FROM board_activity_responses WHERE board_id = ? AND activity_id = ? AND user_id = ?');
  assert.equal(f.db.prepare('DELETE FROM board_presentation_quiz_members WHERE board_id = ? AND run_id = ? AND user_id = ?')
    .run(f.boardId, f.id, 'early').changes, 1);
  assert.equal(ballot.get(f.boardId, question.id, 'early').version, 1);
  assert.deepEqual(f.scores(), scores.slice(1));

  assert.equal(f.db.prepare('DELETE FROM board_activity_responses WHERE board_id = ? AND activity_id = ? AND user_id = ?')
    .run(f.boardId, question.id, 'mid').changes, 1);
  assert.equal(enrollment.get(f.boardId, f.id, 'mid').enrolled, 1);
  assert.deepEqual(f.scores(), scores.slice(2));
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('speed ranking distinguishes a legitimately empty result from a missing score for its only eligible ballot', async t => {
  for (const missing of [false, true]) await t.test(missing ? 'missing incorrect ballot score' : 'legitimately empty', t => {
    const f = speedFixture(t);
    const timed = f.question();
    f.open(timed, true);
    if (missing) f.change('incorrect', { action: 'join' });
    f.answer('incorrect', timed, 2);
    if (missing) {
      assert.equal(f.scores().length, 1);
      assert.equal(f.db.prepare('DELETE FROM board_presentation_quiz_ballot_speed WHERE board_id = ? AND run_id = ?').run(f.boardId, f.id).changes, 1);
    } else assert.deepEqual(f.scores(), []);
    f.close(timed);
    f.select('second');
    const fixed = f.question();
    f.open(fixed);
    f.close(fixed);
    f.select('result');
    const publish = () => f.change(f.owner, { action: 'publish' });
    if (missing) {
      assert.throws(publish, { code: 'presentation_quiz_score_unavailable' });
      assert.deepEqual(f.quizzes.read(f.boardId, f.owner, undefined, f.context, { run: null, after: 0 }).frame, { kind: 'results', results: null });
    } else {
      assert.deepEqual(publish().frame.results, { entries: [], nextAfter: null, mine: null });
    }
  });
});

test('the legacy ballot and publication SQL still obey native speed rules on the migrated volume', t => {
  const f = speedFixture(t);
  const timed = f.question();
  const openedAt = Date.now();
  f.open(timed, true);
  f.change('mid', { action: 'join' });
  f.setTime(openedAt + 15_000);
  // Statements used by the predecessor, with explicit columns and no knowledge of the speed table.
  const legacyBallot = f.db.prepare(`INSERT INTO board_activity_responses (board_id, activity_id, user_id, version, value) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(board_id, activity_id, user_id) DO UPDATE SET version = excluded.version, value = excluded.value`);
  legacyBallot.run(f.boardId, timed.id, 'mid', 1, '1');
  assert.deepEqual(f.scores(), [{ user: 'mid', version: 1, points: 750 }]);
  f.setTime(openedAt + 30_000);
  assert.throws(() => legacyBallot.run(f.boardId, timed.id, 'mid', 2, '2'), { errcode: 1811 });
  assert.deepEqual(f.scores(), [{ user: 'mid', version: 1, points: 750 }]);
  const close = f.close(timed);
  assert.equal(close.activity.results.responseCount, 1);
  f.select('second');
  const fixed = f.question();
  f.open(fixed);
  f.close(fixed);
  f.select('result');
  const legacyTransitions = [
    () => f.db.prepare('UPDATE board_presentation_quizzes SET status = ? WHERE board_id = ? AND id = ?').run('published', f.boardId, f.id),
    () => f.db.prepare("UPDATE board_presentation_quizzes SET status = 'published' WHERE board_id = ? AND id = ? AND status = 'draft'").run(f.boardId, f.id),
  ];
  const row = f.db.prepare('SELECT status, score_version AS scoreVersion FROM board_presentation_quizzes WHERE board_id = ? AND id = ?');
  for (const publish of legacyTransitions) {
    assert.throws(publish, { errcode: 1811 });
    assert.deepEqual({ ...row.get(f.boardId, f.id) }, { status: 'draft', scoreVersion: 0 });
    assert.deepEqual(f.scores(), [{ user: 'mid', version: 1, points: 750 }]);
    assert.equal(f.quizzes.read(f.boardId, f.owner, undefined, f.context, { run: null, after: 0 }).frame.results, null);
  }
  f.db.exec('BEGIN IMMEDIATE');
  try {
    f.db.prepare("UPDATE board_presentation_quizzes SET status = 'published', score_version = 1 WHERE board_id = ? AND id = ?").run(f.boardId, f.id);
    assert.deepEqual(f.scores(), []);
  } finally { f.db.exec('ROLLBACK'); }
  assert.deepEqual({ ...row.get(f.boardId, f.id) }, { status: 'draft', scoreVersion: 0 });
  assert.deepEqual(f.scores(), [{ user: 'mid', version: 1, points: 750 }]);
  assert.equal(f.change(f.owner, { action: 'publish' }).frame.results.entries[0].points, 750);
  assert.deepEqual(f.scores(), []);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('speed migration preserves fixed and abandoned legacy quizzes across repeated migration', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`PRAGMA foreign_keys = ON;
      CREATE TABLE boards (id TEXT PRIMARY KEY);
      CREATE TABLE users (id TEXT PRIMARY KEY);
      CREATE TABLE board_presentation_quizzes (
        ordinal INTEGER PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
        id TEXT NOT NULL, final_frame_id TEXT NOT NULL, final_generation INTEGER NOT NULL,
        enrolled INTEGER NOT NULL DEFAULT 0 CHECK (enrolled BETWEEN 0 AND 40000),
        status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'abandoned')),
        UNIQUE (board_id, id)
      ) STRICT;
      CREATE TABLE board_presentation_quiz_rounds (
        board_id TEXT NOT NULL, run_id TEXT NOT NULL, frame_id TEXT NOT NULL, generation INTEGER NOT NULL,
        position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 20), activity_id TEXT,
        duration_seconds INTEGER CHECK (duration_seconds BETWEEN 15 AND 120),
        PRIMARY KEY (board_id, run_id, frame_id), UNIQUE (board_id, run_id, position),
        FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quizzes(board_id, id) ON DELETE CASCADE
      ) STRICT, WITHOUT ROWID;
      INSERT INTO boards VALUES ('legacy-board');
      INSERT INTO users VALUES ('legacy-member');
      INSERT INTO board_presentation_quizzes (board_id, id, final_frame_id, final_generation, status) VALUES
        ('legacy-board', 'old-published', 'results', 3, 'published'),
        ('legacy-board', 'old-abandoned', 'results', 3, 'draft');
      UPDATE board_presentation_quizzes SET status = 'abandoned' WHERE board_id = 'legacy-board' AND id = 'old-abandoned';
      INSERT INTO board_presentation_quizzes (board_id, id, final_frame_id, final_generation, status) VALUES
        ('legacy-board', 'old-draft', 'results', 3, 'draft');
      INSERT INTO board_presentation_quiz_rounds (board_id, run_id, frame_id, generation, position, duration_seconds) VALUES
        ('legacy-board', 'old-published', 'question', 1, 1, NULL),
        ('legacy-board', 'old-abandoned', 'question', 1, 1, 45),
        ('legacy-board', 'old-draft', 'question', 1, 1, 30);`);
    db.exec(activitiesSchema + presentationQuizSchema);
    migrateActivities(db);
    db.prepare(`INSERT INTO board_presentation_quiz_members (board_id, run_id, user_id, pseudonym, position, rank, points)
      VALUES ('legacy-board', 'old-published', 'legacy-member', 'Joueur historique', 1, 1, 1000)`).run();
    const schema = db.prepare("SELECT name, sql FROM sqlite_schema WHERE name GLOB '*quiz*' ORDER BY name");
    const migrate = () => {
      db.exec('BEGIN IMMEDIATE');
      try { migratePresentationQuizTiming(db); db.exec('COMMIT'); }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    };
    migrate();
    const first = schema.all();
    migrate();
    assert.deepEqual(schema.all(), first);

    const runs = db.prepare('SELECT id, status, score_version AS scoreVersion FROM board_presentation_quizzes ORDER BY ordinal');
    assert.deepEqual(runs.all().map(row => ({ ...row })), [
      { id: 'old-published', status: 'published', scoreVersion: 0 },
      { id: 'old-abandoned', status: 'abandoned', scoreVersion: 0 },
      { id: 'old-draft', status: 'draft', scoreVersion: 0 },
    ]);
    const rounds = db.prepare('SELECT run_id AS runId, duration_seconds AS duration, speed_bonus AS speedBonus FROM board_presentation_quiz_rounds ORDER BY run_id');
    assert.deepEqual(rounds.all().map(row => ({ ...row })), [
      { runId: 'old-abandoned', duration: 45, speedBonus: 0 },
      { runId: 'old-draft', duration: 30, speedBonus: 0 },
      { runId: 'old-published', duration: null, speedBonus: 0 },
    ]);
    assert.equal(db.prepare('SELECT points FROM board_presentation_quiz_members WHERE run_id = ?').get('old-published').points, 1000);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_ballot_speed').get().total, 0);
    const speedColumns = db.prepare("SELECT name FROM pragma_table_info('board_presentation_quiz_ballot_speed')").all().map(row => row.name).sort();
    assert.deepEqual(speedColumns, ['activity_id', 'board_id', 'run_id', 'speed_points', 'user_id', 'version']);
    const legacyPublish = db.prepare("UPDATE board_presentation_quizzes SET status = 'published' WHERE board_id = ? AND id = ? AND status = 'draft'");
    assert.equal(legacyPublish.run('legacy-board', 'old-abandoned').changes, 0);
    assert.equal(legacyPublish.run('legacy-board', 'old-draft').changes, 1);
    assert.deepEqual(runs.all().map(row => ({ ...row })), [
      { id: 'old-published', status: 'published', scoreVersion: 0 },
      { id: 'old-abandoned', status: 'abandoned', scoreVersion: 0 },
      { id: 'old-draft', status: 'published', scoreVersion: 0 },
    ]);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  } finally { db.close(); }
});
