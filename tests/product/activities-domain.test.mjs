import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { activitiesSchema, activityAction, createActivities, migrateActivities } from '../../server/activities.mjs';
import { RequestError } from '../../server/validation.mjs';

const start = (kind, settings = {}, prompt = 'Comment avancer ?') => ({ action: 'start', id: randomUUID(), kind, prompt, settings });
const answer = (activity, expectedResponseVersion, value) => ({ action: 'answer', id: activity.id, expectedResponseVersion, value });
const close = activity => ({ action: 'close', id: activity.id });

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE boards (id TEXT PRIMARY KEY, archived INTEGER NOT NULL DEFAULT 0) STRICT;
    CREATE TABLE users (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE members (
      board_id TEXT NOT NULL REFERENCES boards(id), user_id TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL,
      PRIMARY KEY (board_id, user_id)
    ) STRICT, WITHOUT ROWID;
    INSERT INTO boards (id) VALUES ('board-a'), ('board-b');
    INSERT INTO users VALUES ('owner'), ('editor'), ('reader'), ('commenter'), ('outsider');
    INSERT INTO members VALUES ('board-a', 'owner', 'owner'), ('board-a', 'editor', 'editor'),
      ('board-a', 'reader', 'viewer'), ('board-a', 'commenter', 'commenter'), ('board-b', 'owner', 'owner');
    ${activitiesSchema}`);
  migrateActivities(db);

  const role = db.prepare(`SELECT m.role FROM members m JOIN boards b ON b.id = m.board_id
    WHERE m.board_id = ? AND m.user_id = ? AND b.archived = 0`);
  function requireBoard(boardId, userId, permits = () => true) {
    const board = role.get(boardId, userId);
    if (!board) throw new RequestError(404, 'board_not_found', 'Tableau introuvable.');
    if (!permits(board.role)) throw new RequestError(403, 'forbidden', 'Action interdite.');
    return board;
  }
  function transaction(work, mode = 'IMMEDIATE') {
    db.exec(`BEGIN ${mode}`);
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  const activities = createActivities(db, requireBoard, transaction);
  const read = (userId, boardId = 'board-a') => activities.read(boardId, userId).activity;
  const change = (userId, input, boardId = 'board-a') => activities.change(boardId, userId, activityAction(input)).activity;
  return { db, read, change, transaction, activities };
}

test('activity input validates exact shapes, canonical bounds and ranked choices', () => {
  const id = randomUUID();
  const scale = { action: 'start', id: id.toUpperCase(), kind: 'scale', prompt: '  E\u0301valuation  ',
    settings: { minLabel: ' Bas ', maxLabel: ' Haut ', steps: 5 } };
  assert.deepEqual(activityAction(scale), { action: 'start', id, kind: 'scale', prompt: 'Évaluation',
    settings: { minLabel: 'Bas', maxLabel: 'Haut', steps: 5 } });
  assert.deepEqual(activityAction(answer({ id }, 0, [' Équipe ', 'e\u0301quipe', 'Plan'])).value, ['Équipe', 'Plan']);
  assert.deepEqual(activityAction(answer({ id }, 0, [2, 0, 1])).value, [2, 0, 1]);
  for (const bad of [null, [], { ...scale, id: 'wrong' }, { ...scale, prompt: 'x'.repeat(181) },
    { ...scale, prompt: 'a\u0000b' }, { ...scale, settings: { ...scale.settings, steps: 11 } },
    { ...scale, settings: { ...scale.settings, minLabel: 'x'.repeat(65) } }, { ...scale, redundant: true },
    start('rank', { options: ['Été', 'Ete'] }), start('rank', { options: ['A', 'X'.repeat(81)] }), start('text', { options: [] }),
    answer({ id }, 0, [1, 1]), answer({ id }, 0, [0, 2]), answer({ id }, -1, 1), answer({ id }, 0, [1, 'a']),
    answer({ id }, 0, 'x'.repeat(501)), answer({ id }, 0, ['x'.repeat(33)]), answer({ id }, 0, ['1', '2', '3', '4']),
    answer({ id }, 0, 1.2), { ...close({ id }), reveal: true }]) {
    assert.throws(() => activityAction(bad), { status: 400, code: 'invalid_request' });
  }
});

test('guest ballots are private, share the tally and block a closure that would omit them', t => {
  const { db, read, change, transaction, activities } = fixture(t);
  const activity = change('owner', start('quiz', { options: ['Orme', 'Hêtre'], correctOption: 2 }));
  const guestId = randomUUID();
  const otherGuestId = randomUUID();
  const respond = input => transaction(() => activities.answerAudience('board-a', activity.id, guestId, activityAction(input))).activity;
  change('reader', answer(activity, 0, 1));
  assert.deepEqual(respond(answer(activity, 0, 2)).myResponse, { version: 1, value: 2 });
  assert.deepEqual(respond(answer(activity, 0, 2)).myResponse, { version: 1, value: 2 });
  assert.throws(() => respond(answer(activity, 0, 1)), { status: 409, code: 'activity_response_changed' });
  const other = activities.readAudience('board-a', activity.id, otherGuestId).activity;
  assert.equal(other.myResponse, null);
  assert.equal(other.results, null);
  assert.equal(Object.hasOwn(other.settings, 'correctOption'), false);
  assert.equal(activities.readAudience('board-b', activity.id, guestId).activity, null);
  assert.equal(read('owner').results, null);

  const omitGuests = db.prepare('UPDATE board_activities SET closed_at = ?, results = ? WHERE board_id = ? AND id = ?');
  assert.throws(() => omitGuests.run(Date.now(), JSON.stringify({ responseCount: 1, correctOption: 2, correctCount: 0, entries: [] }),
    'board-a', activity.id), /Activity closure must count guest responses/u);
  assert.equal(read('owner').active, true);
  const closed = change('owner', close(activity));
  assert.deepEqual(closed.results, { responseCount: 2, entries: [{ label: 'Orme', count: 1 }, { label: 'Hêtre', count: 1 }],
    correctOption: 2, correctCount: 1 });
  assert.deepEqual(respond(answer(activity, 0, 2)).results, closed.results);
  assert.throws(() => respond(answer(activity, 1, 1)), { status: 409, code: 'activity_closed' });
  const next = change('owner', start('text', {}, 'Activité suivante réservée aux membres'));
  assert.notEqual(next.id, activity.id);
  assert.equal(activities.readAudience('board-a', activity.id, guestId).activity.id, activity.id);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
});

test('the responder limit counts both member and guest ballots', t => {
  const { db, change, transaction, activities } = fixture(t);
  const activity = change('owner', start('text'));
  const insert = db.prepare(`INSERT INTO board_activity_guest_responses (board_id, activity_id, participant_id, version, value)
    VALUES ('board-a', ?, ?, 1, '"Présent"')`);
  transaction(() => {
    for (let index = 0; index < 1999; index++) insert.run(activity.id, randomUUID());
  });
  assert.equal(change('reader', answer(activity, 0, 'Présente')).myResponse.version, 1);
  assert.throws(() => transaction(() => activities.answerAudience('board-a', activity.id, randomUUID(),
    activityAction(answer(activity, 0, 'En trop')))), { status: 409, code: 'activity_response_limit' });
  assert.throws(() => change('editor', answer(activity, 0, 'En trop')), { status: 409, code: 'activity_response_limit' });
  assert.equal(change('reader', answer(activity, 1, 'Disponible')).myResponse.version, 2);
  assert.equal(change('owner', close(activity)).results.responseCount, 2000);
});

test('poll selections are canonical, bounded and tallied with zeros across members and guests', t => {
  const { db, read, change, activities, transaction } = fixture(t);
  const settings = { options: ['Écrit', 'Atelier', 'Tableau', 'Vidéo'], maxSelections: 2 };
  const activity = change('owner', start('poll', settings, 'Quels supports retenez-vous ?'));
  const vote = (version, choices) => answer(activity, version, { choices });
  assert.deepEqual(activity.settings, settings);
  assert.deepEqual(change('reader', vote(0, [3, 1])).myResponse, { version: 1, value: { choices: [1, 3] } });
  assert.deepEqual(change('reader', vote(0, [1, 3])).myResponse, { version: 1, value: { choices: [1, 3] } });
  assert.throws(() => change('reader', vote(0, [2, 3])), { status: 409, code: 'activity_response_changed' });
  assert.throws(() => change('reader', vote(1, [2, 2])), { status: 400, code: 'invalid_request' });
  assert.throws(() => change('reader', vote(1, [1, 2, 3])), { status: 400, code: 'invalid_request' });
  assert.throws(() => change('reader', vote(1, [5])), { status: 400, code: 'invalid_request' });
  assert.throws(() => change('reader', answer(activity, 1, [0, 1])), { status: 400, code: 'invalid_request' });
  const guest = randomUUID();
  assert.deepEqual(transaction(() => activities.answerAudience('board-a', activity.id, guest, activityAction(vote(0, [3])))).activity.myResponse,
    { version: 1, value: { choices: [3] } });
  assert.equal(read('owner').results, null);
  assert.equal(read('owner').myResponse, null);

  const invalidBallot = db.prepare('UPDATE board_activity_guest_responses SET value = ? WHERE participant_id = ?');
  assert.throws(() => invalidBallot.run('{"choices":[3,3]}', guest), /Invalid activity ballot type/u);
  assert.throws(() => invalidBallot.run('{"choices":["3"]}', guest), /Invalid activity ballot type/u);
  const closeWithoutCount = db.prepare('UPDATE board_activities SET closed_at = ?, results = ? WHERE id = ?');
  assert.throws(() => closeWithoutCount.run(Date.now(), '{"responseCount":2,"entries":[]}', activity.id), /CHECK constraint failed/u);
  assert.equal(read('owner').active, true);

  assert.deepEqual(change('owner', close(activity)).results, {
    responseCount: 2, selectionCount: 3,
    entries: [{ label: 'Écrit', count: 1 }, { label: 'Atelier', count: 0 }, { label: 'Tableau', count: 2 }, { label: 'Vidéo', count: 0 }],
  });
  assert.throws(() => change('owner', start('poll', { options: ['Équipe', 'Equipe'], maxSelections: 1 })), { status: 400 });
  assert.throws(() => change('owner', start('poll', { options: ['A', 'B'], maxSelections: 3 })), { status: 400 });
  const next = change('owner', start('poll', { options: ['A', 'B'], maxSelections: 1 }));
  assert.throws(() => change('reader', answer(next, 0, { choices: [1, 2] })), { status: 400 });
  assert.deepEqual(change('reader', answer(next, 0, { choices: [2] })).myResponse, { version: 1, value: { choices: [2] } });
});

test('replies remain personal until closure and write guards reject stale or unauthorized actions', t => {
  const { read, change, db } = fixture(t);
  const request = start('scale', { minLabel: 'Faible', maxLabel: 'Fort', steps: 5 });
  assert.equal(read('owner'), null);
  assert.throws(() => read('outsider'), { status: 404 });
  assert.throws(() => change('reader', request), { status: 403 });
  const activity = change('editor', request);
  assert.equal(activity.active, true);
  assert.equal(activity.closedAt, null);
  assert.equal(activity.results, null);
  assert.equal(Number.isSafeInteger(activity.openedAt), true);
  assert.deepEqual(change('editor', request), activity);
  assert.throws(() => change('editor', { ...request, prompt: 'Autre sujet' }), { code: 'activity_id_conflict' });
  assert.throws(() => change('editor', start('text')), { code: 'activity_open' });
  assert.throws(() => change('reader', close(activity)), { status: 403 });
  assert.throws(() => change('outsider', answer(activity, 0, 2)), { status: 404 });
  assert.throws(() => change('reader', answer(activity, 0, 6)), { status: 400 });
  assert.throws(() => change('reader', answer(activity, 0, '4')), { status: 400 });

  assert.deepEqual(change('reader', answer(activity, 0, 2)).myResponse, { version: 1, value: 2 });
  assert.deepEqual(change('reader', answer(activity, 0, 2)).myResponse, { version: 1, value: 2 });
  assert.throws(() => change('reader', answer(activity, 0, 4)), { code: 'activity_response_changed' });
  assert.deepEqual(change('reader', answer(activity, 1, 4)).myResponse, { version: 2, value: 4 });
  assert.deepEqual(change('reader', answer(activity, 2, 4)).myResponse, { version: 2, value: 4 });
  assert.deepEqual(change('commenter', answer(activity, 0, 3)).myResponse, { version: 1, value: 3 });
  assert.deepEqual(read('owner'), activity);
  assert.equal(read('reader').results, null);
  db.prepare('DELETE FROM members WHERE board_id = ? AND user_id = ?').run('board-a', 'reader');
  assert.throws(() => change('reader', answer(activity, 2, 1)), { status: 404 });
  db.prepare('INSERT INTO members VALUES (?, ?, ?)').run('board-a', 'reader', 'viewer');

  const closed = change('owner', close(activity));
  assert.equal(closed.active, false);
  assert.ok(closed.closedAt >= closed.openedAt);
  assert.deepEqual(closed.results, { responseCount: 2, entries: [0, 0, 1, 1, 0].map((count, i) => ({ label: String(i + 1), count })), average: 3.5 });
  assert.deepEqual(change('editor', close(activity)), closed);
  assert.deepEqual(change('reader', answer(activity, 1, 4)).myResponse, { version: 2, value: 4 });
  assert.throws(() => change('reader', answer(activity, 2, 5)), { code: 'activity_closed' });
  assert.equal(change('owner', request).active, false);

  const another = change('owner', start('text'));
  assert.equal(change('owner', request).id, another.id);
  assert.throws(() => change('owner', close(activity)), { code: 'activity_changed' });
  assert.throws(() => change('reader', answer(activity, 2, 3)), { code: 'activity_changed' });
  assert.equal(read('owner', 'board-b'), null);
  assert.equal(change('owner', { ...request, prompt: 'Ce tableau uniquement' }, 'board-b').id, request.id);
  assert.equal(read('owner').id, another.id);
});

test('each activity exposes deterministic aggregates only after closing', t => {
  const { read, change } = fixture(t);
  const words = change('owner', start('words'));
  assert.deepEqual(change('reader', answer(words, 0, [' Équipe ', 'e\u0301quipe', 'Délai'])).myResponse.value, ['Équipe', 'Délai']);
  change('commenter', answer(words, 0, ['DELAI', 'EQUIPE', 'Clarté']));
  assert.equal(read('editor').results, null);
  assert.deepEqual(change('owner', close(words)).results, { responseCount: 2, entries: [
    { label: 'Délai', count: 2 }, { label: 'Équipe', count: 2 }, { label: 'Clarté', count: 1 },
  ] });

  const text = change('owner', start('text'));
  change('reader', answer(text, 0, ' Écrire plus tôt '));
  change('editor', answer(text, 0, 'E\u0301crire plus tôt'));
  change('commenter', answer(text, 0, 'écrire plus tôt'));
  assert.deepEqual(change('editor', close(text)).results, { responseCount: 3, entries: [
    { label: 'Écrire plus tôt', count: 2 }, { label: 'écrire plus tôt', count: 1 },
  ] });

  const rank = change('owner', start('rank', { options: ['Cartes', 'Vues', 'Rôles'] }));
  assert.throws(() => change('reader', answer(rank, 0, [1, 0])), { status: 400 });
  change('reader', answer(rank, 0, [2, 0, 1]));
  change('commenter', answer(rank, 0, [0, 1, 2]));
  assert.deepEqual(change('editor', close(rank)).results, { responseCount: 2, entries: [
    { label: 'Cartes', count: 3 }, { label: 'Rôles', count: 2 }, { label: 'Vues', count: 1 },
  ] });

  const scale = change('owner', start('scale', { minLabel: 'Bas', maxLabel: 'Haut', steps: 2 }));
  assert.deepEqual(change('owner', close(scale)).results,
    { responseCount: 0, entries: [{ label: '1', count: 0 }, { label: '2', count: 0 }], average: null });
});

test('matrix ballots use independent zero-based axes and close into an anonymous table with zeros', t => {
  const { db, read, change } = fixture(t);
  const request = start('matrix', { rows: [' Priorité ', 'Délai'], columns: ['Priorité', ' En cours ', 'Fini'] });
  const matrix = change('owner', request);
  assert.deepEqual(matrix.settings, { rows: ['Priorité', 'Délai'], columns: ['Priorité', 'En cours', 'Fini'] });
  assert.throws(() => change('owner', start('matrix', { rows: ['Été', 'Ete'], columns: ['Oui', 'Non'] })), { status: 400 });
  assert.throws(() => change('owner', start('matrix', { rows: ['A', 'B'], columns: ['A'] })), { status: 400 });
  assert.throws(() => change('owner', start('matrix', { rows: ['A', 'B'], columns: ['Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept'] })), { status: 400 });
  for (const invalid of [{ row: -1, column: 0 }, { row: 1, column: 3 }, { row: 0, column: 0, extra: true }, [1, 0], 2]) {
    assert.throws(() => change('reader', answer(matrix, 0, invalid)), { status: 400 });
  }
  const insert = db.prepare(`INSERT INTO board_activity_responses (board_id, activity_id, user_id, version, value)
    VALUES ('board-a', ?, 'reader', 1, ?)`);
  for (const invalid of ['{"row":0,"column":0,"extra":true}', '{"row":2,"column":0}', '{"row":0,"column":3}', '{"row":0,"row":0}']) {
    assert.throws(() => insert.run(matrix.id, invalid), /Invalid activity ballot type/u);
  }
  const cell = { row: 1, column: 2 };
  assert.deepEqual(change('reader', answer(matrix, 0, { column: 2, row: 1 })).myResponse, { version: 1, value: cell });
  assert.deepEqual(change('reader', answer(matrix, 0, cell)).myResponse, { version: 1, value: cell });
  assert.throws(() => change('reader', answer(matrix, 0, { row: 0, column: 0 })), { code: 'activity_response_changed' });
  change('commenter', answer(matrix, 0, cell));
  change('editor', answer(matrix, 0, { row: 0, column: 1 }));
  assert.deepEqual(read('owner'), matrix);
  assert.throws(() => db.prepare('UPDATE board_activities SET closed_at = opened_at, results = ? WHERE id = ?')
    .run('{"responseCount":3,"entries":[]}', matrix.id), /CHECK constraint failed/);
  assert.deepEqual(change('owner', close(matrix)).results, { responseCount: 3, entries: [], matrix: [[0, 1, 0], [0, 0, 2]] });
  assert.deepEqual(read('reader').myResponse, { version: 1, value: cell });
});

test('quiz keys remain private across projections and cannot be guessed by another editor replaying a start or archive receipt', t => {
  const { activities, db, read, change, transaction } = fixture(t);
  for (const settings of [{ options: ['A', 'B'] }, { options: ['Été', 'Ete'], correctOption: 1 },
    { options: ['A', 'B'], correctOption: 0 }, { options: ['A', 'B'], correctOption: 3 }]) {
    assert.throws(() => change('editor', start('quiz', settings)), { status: 400 });
  }
  const request = start('quiz', { options: [' Forêt ', 'Désert', 'Prairie'], correctOption: 2 });
  const quiz = change('editor', request);
  const guess = { ...request, settings: { ...request.settings, correctOption: 1 } };
  const conflict = { status: 409, code: 'activity_id_conflict', message: 'Cet identifiant désigne une autre activité.' };
  assert.throws(() => change('owner', request), conflict);
  assert.throws(() => change('owner', guess), conflict);
  assert.throws(() => change('editor', guess), conflict);
  assert.deepEqual(change('editor', request), quiz);
  assert.deepEqual(quiz.settings, { options: ['Forêt', 'Désert', 'Prairie'] });
  assert.deepEqual(JSON.parse(db.prepare('SELECT settings FROM board_activities WHERE id = ?').get(quiz.id).settings), quiz.settings);
  assert.equal(quiz.results, null);
  assert.deepEqual(read('owner'), quiz);
  assert.deepEqual(read('reader'), quiz);
  const legacyAnswer = db.prepare(`INSERT INTO board_activity_responses (board_id, activity_id, user_id, version, value)
    VALUES ('board-a', ?, 'reader', 1, '[2,0,1]')`);
  assert.throws(() => legacyAnswer.run(quiz.id), /Invalid activity ballot type/u);
  assert.equal(read('reader').myResponse, null);
  assert.throws(() => change('reader', answer(quiz, 0, 4)), { status: 400 });
  assert.throws(() => change('reader', answer(quiz, 0, { row: 0, column: 0 })), { status: 400 });
  assert.deepEqual(change('reader', answer(quiz, 0, 2)), { ...quiz, myResponse: { version: 1, value: 2 } });
  assert.throws(() => db.prepare(`UPDATE board_activity_responses SET value = '[0,1,2]' WHERE activity_id = ?`).run(quiz.id),
    /Invalid activity ballot type/u);
  assert.deepEqual(read('reader').myResponse, { version: 1, value: 2 });
  change('commenter', answer(quiz, 0, 1));
  assert.deepEqual(read('editor'), quiz);
  assert.throws(() => db.prepare('UPDATE board_activities SET closed_at = opened_at, results = ? WHERE id = ?')
    .run('{"responseCount":2,"entries":[]}', quiz.id), /CHECK constraint failed/);
  const closed = change('owner', close(quiz));
  assert.deepEqual(closed.settings, quiz.settings);
  assert.deepEqual(closed.results, { responseCount: 2,
    entries: [{ label: 'Forêt', count: 1 }, { label: 'Désert', count: 1 }, { label: 'Prairie', count: 0 }], correctOption: 2, correctCount: 1 });

  const retired = { ...request, id: randomUUID() };
  assert.equal(change('editor', retired).active, true);
  change('reader', answer(retired, 0, 2));
  assert.equal(transaction(() => activities.discardActive('board-a')), true);
  assert.deepEqual(change('editor', retired), closed);
  assert.throws(() => change('owner', retired), conflict);
  assert.throws(() => change('owner', { ...guess, id: retired.id }), conflict);
  assert.throws(() => change('editor', { ...guess, id: retired.id }), conflict);
  assert.equal(db.prepare('SELECT count(*) AS total FROM board_activity_responses WHERE activity_id = ?').get(retired.id).total, 0);
});

test('the workshop migration preserves legacy rows, ordinals, foreign keys, indexes and archive fingerprints', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE boards (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE users (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE board_activities (
      ordinal INTEGER PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      id TEXT NOT NULL CHECK (length(id) = 36), kind TEXT NOT NULL CHECK (kind IN ('scale', 'text', 'words', 'rank')),
      prompt TEXT NOT NULL, settings TEXT NOT NULL CHECK (json_valid(settings) AND json_type(settings) = 'object'),
      opened_at INTEGER NOT NULL, closed_at INTEGER,
      results TEXT CHECK (results IS NULL OR (json_valid(results) AND json_type(results) = 'object')),
      UNIQUE (board_id, id), CHECK ((closed_at IS NULL) = (results IS NULL))
    ) STRICT;
    CREATE INDEX board_activities_latest ON board_activities(board_id, ordinal DESC);
    CREATE UNIQUE INDEX board_activities_one_active ON board_activities(board_id) WHERE closed_at IS NULL;
    CREATE TABLE board_activity_responses (
      ordinal INTEGER PRIMARY KEY, board_id TEXT NOT NULL, activity_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, version INTEGER NOT NULL CHECK (version > 0),
      value TEXT NOT NULL CHECK (json_valid(value)), UNIQUE (board_id, activity_id, user_id),
      FOREIGN KEY (board_id, activity_id) REFERENCES board_activities(board_id, id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE discarded_board_activities (
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, id TEXT NOT NULL CHECK (length(id) = 36),
      opening_hash TEXT NOT NULL CHECK (length(opening_hash) = 64), PRIMARY KEY (board_id, id)
    ) STRICT, WITHOUT ROWID;
    INSERT INTO boards VALUES ('old-board');
    INSERT INTO users VALUES ('legacy-user');
  `);
  const rank = start('rank', { options: ['A', 'B'] });
  const scale = start('scale', { minLabel: 'Bas', maxLabel: 'Haut', steps: 2 });
  const retired = start('text');
  const fingerprint = createHash('sha256').update(JSON.stringify(['text', retired.prompt, '{}'])).digest('hex');
  const seed = db.prepare(`INSERT INTO board_activities
    (ordinal, board_id, id, kind, prompt, settings, opened_at, closed_at, results) VALUES (?, 'old-board', ?, ?, ?, ?, 10, ?, ?)`);
  seed.run(17, rank.id, rank.kind, rank.prompt, JSON.stringify(rank.settings), 12, '{"responseCount":1,"entries":[{"label":"B","count":1},{"label":"A","count":0}]}');
  seed.run(41, scale.id, scale.kind, scale.prompt, JSON.stringify(scale.settings), null, null);
  db.prepare(`INSERT INTO discarded_board_activities VALUES ('old-board', ?, ?)`).run(retired.id, fingerprint);
  const replies = db.prepare(`INSERT INTO board_activity_responses VALUES (?, 'old-board', ?, 'legacy-user', ?, ?)`);
  replies.run(5, rank.id, 1, '[1,0]');
  replies.run(43, scale.id, 3, '2');
  const activities = () => db.prepare(`SELECT ordinal, board_id, id, kind, prompt, settings, opened_at, closed_at, results
    FROM board_activities ORDER BY ordinal`).all();
  const responses = () => db.prepare('SELECT * FROM board_activity_responses ORDER BY ordinal').all();
  const legacy = { activities: activities(), responses: responses() };

  db.exec('PRAGMA foreign_keys = OFF');
  replies.run(45, randomUUID(), 1, '1');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(activitiesSchema);
  assert.throws(() => migrateActivities(db), /FOREIGN KEY constraint failed/);
  assert.deepEqual(activities(), legacy.activities);
  assert.deepEqual(responses().slice(0, 2), legacy.responses);
  assert.equal(db.prepare(`SELECT name FROM sqlite_schema
    WHERE name IN ('board_activities_upgrade', 'board_activity_responses_upgrade')`).get(), undefined);
  db.exec('DELETE FROM board_activity_responses WHERE ordinal = 45');
  migrateActivities(db);
  migrateActivities(db);
  assert.deepEqual(activities(), legacy.activities);
  assert.deepEqual(responses(), legacy.responses);
  assert.equal(db.prepare('SELECT opening_hash FROM discarded_board_activities WHERE id = ?').get(retired.id).opening_hash, fingerprint);
  assert.equal(db.prepare('SELECT quiz_started_by FROM discarded_board_activities WHERE id = ?').get(retired.id).quiz_started_by, null);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  const indexes = db.prepare('PRAGMA index_list(board_activities)').all().map(index => index.name);
  for (const name of ['board_activities_latest', 'board_activities_one_active']) assert.ok(indexes.includes(name));
  const triggers = db.prepare(`SELECT name FROM sqlite_schema WHERE type = 'trigger' AND tbl_name = 'board_activity_responses'
    ORDER BY name`).all().map(({ name }) => name);
  assert.deepEqual(triggers, ['board_activity_typed_ballot_insert', 'board_activity_typed_ballot_update']);
  assert.throws(() => seed.run(42, randomUUID(), scale.kind, scale.prompt, JSON.stringify(scale.settings), null, null), /UNIQUE constraint failed/u);
  assert.equal(db.prepare(`UPDATE board_activity_responses SET value = '[0,1]' WHERE activity_id = ?`).run(rank.id).changes, 1);
  db.prepare('DELETE FROM board_activities WHERE id = ?').run(rank.id);
  assert.deepEqual(responses(), [legacy.responses[1]]);
});

test('archive discard rolls back with the board and keeps a replay receipt without private replies', t => {
  const { activities, db, read, change, transaction } = fixture(t);
  const closed = change('owner', start('text'));
  change('reader', answer(closed, 0, 'Réponse déjà publiée'));
  const prior = change('owner', close(closed));
  const request = start('text', {}, 'Question privée de la préparation');
  const active = change('owner', request);
  change('reader', answer(active, 0, 'Réponse encore privée'));

  assert.throws(() => transaction(() => {
    assert.equal(activities.discardActive('board-a'), true);
    throw new Error('archive fixture failure');
  }), /archive fixture failure/u);
  assert.equal(read('reader').myResponse.value, 'Réponse encore privée');
  assert.equal(db.prepare('SELECT count(*) AS count FROM discarded_board_activities').get().count, 0);
  transaction(() => {
    db.prepare('UPDATE boards SET archived = 1 WHERE id = ?').run('board-a');
    assert.equal(activities.discardActive('board-a'), true);
    assert.equal(activities.discardActive('board-a'), false);
  });
  assert.throws(() => read('owner'), { status: 404 });
  assert.equal(db.prepare('SELECT count(*) AS count FROM board_activity_responses WHERE activity_id = ?').get(active.id).count, 0);
  const receipt = db.prepare('SELECT * FROM discarded_board_activities').get();
  assert.deepEqual(Object.keys(receipt).sort(), ['board_id', 'id', 'opening_hash', 'quiz_started_by']);
  assert.equal(receipt.quiz_started_by, null);
  assert.match(receipt.opening_hash, /^[a-f0-9]{64}$/u);

  db.prepare('UPDATE boards SET archived = 0 WHERE id = ?').run('board-a');
  assert.deepEqual(read('owner'), prior);
  assert.deepEqual(change('owner', request), prior);
  assert.throws(() => change('owner', { ...request, prompt: 'Réutilisation de l’identifiant' }), { code: 'activity_id_conflict' });
  assert.throws(() => change('owner', close(active)), { code: 'activity_changed' });
});

test('responders are capped and closed text results preserve the full count', t => {
  const { db, read, change, transaction } = fixture(t);
  const activity = change('owner', start('text'));
  change('reader', answer(activity, 0, 'Réponse initiale'));
  const user = db.prepare('INSERT INTO users VALUES (?)');
  const membership = db.prepare("INSERT INTO members VALUES ('board-a', ?, 'viewer')");
  const row = db.prepare("INSERT INTO board_activity_responses (board_id, activity_id, user_id, version, value) VALUES ('board-a', ?, ?, 1, ?)");
  transaction(() => {
    for (let index = 0; index < 1999; index++) {
      const id = `fixture-${index}`;
      user.run(id);
      membership.run(id);
      row.run(activity.id, id, JSON.stringify(`Réponse ${index}`));
    }
  });
  assert.throws(() => change('editor', answer(activity, 0, 'Une nouvelle réponse')), { code: 'activity_response_limit' });
  assert.deepEqual(change('reader', answer(activity, 1, 'Modification au plafond')).myResponse,
    { version: 2, value: 'Modification au plafond' });
  assert.equal(read('owner').results, null);
  const closed = change('owner', close(activity));
  assert.equal(closed.results.responseCount, 2000);
  assert.equal(closed.results.entries.length, 100);
  assert.equal(closed.results.entries[0].label, 'Modification au plafond');
});
