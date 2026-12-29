import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { backup, DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { activityAction } from '../../server/activities.mjs';
import { createActivityWriteQueue } from '../../server/activity-write-queue.mjs';
import { createStore } from '../../server/store.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const quiz = prompt => ({ action: 'start', id: randomUUID(), kind: 'quiz', prompt,
  settings: { options: ['Correct', 'Incorrect'], correctOption: 1 } });

async function fixture(t, names) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  let socket;
  let state;
  t.after(async () => {
    try { await socket?.close(); await app.close(); }
    finally { await database.close(); }
  });
  const [owner, outsider, ...members] = await Promise.all(['Alix Présentation', 'Externe', ...names].map(name => account(app.url, name)));
  const [first, second, final, omitted, nested] = ['Quiz 1', 'Quiz 2', 'Résultats', 'Zone omise', 'Zone imbriquée'].map((text, index) => ({
    id: randomUUID(), type: 'frame', text, x: index * 480, y: 0, w: 420, h: 270,
  }));
  nested.frameParentId = first.id;
  nested.x = 30;
  nested.y = 25;
  nested.w = 150;
  nested.h = 110;
  const objects = [first, second, final, omitted, nested];
  const sequence = objects.map(({ id }) => ({ id, omitted: id === omitted.id }));
  const created = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST',
    body: { name: 'Présentation pour classement', objects, presentationSequence: sequence } });
  assert.equal(created.status, 201);
  const path = `/api/boards/${created.data.board.id}`;
  for (const member of members) {
    await checked(request(app.url, `${path}/share`, { cookie: owner.cookie, method: 'POST', body: { email: member.email, role: 'viewer' } }));
  }
  const call = (user, suffix, method = 'GET', body, accountId = user?.id) => request(app.url, `${path}${suffix}`, {
    cookie: user?.cookie, method, body, headers: accountId === null ? {} : { 'X-Canevif-Account': accountId ?? owner.id },
  });
  function view(user, body, { presentation = state, accountId, run, after } = {}) {
    const params = new URLSearchParams({ presentation: presentation.id, frame: presentation.frameId, step: String(presentation.step),
      ...(run && { run }), ...(after != null && { after: String(after) }) });
    return call(user, `/presentation-quiz?${params}`, body ? 'POST' : 'GET', body, accountId);
  }
  const activity = (user, body) => call(user, '/activities', body ? 'POST' : 'GET', body);
  function wait(next) {
    return socket.next(message => message.type === 'shared-presentation' && message.presentation && next(message.presentation)).then(message => message.presentation);
  }
  async function start() {
    socket = connectBoard(app.url, created.data.board.id, owner.cookie, [['presentationVeil', '1']]);
    await socket.open;
    socket.draftScope = (await socket.next(message => message.type === 'snapshot')).draftScope;
    socket.send({ type: 'shared-presentation-start', draftScope: socket.draftScope });
    state = await wait(presentation => presentation.step === 0);
    assert.equal(state.frameId, first.id);
  }
  async function update(command, fields, predicate) {
    const previous = state.step;
    socket.send({ type: `shared-presentation-${command}`, id: state.id, step: previous, draftScope: socket.draftScope, ...fields });
    state = await wait(presentation => presentation.step > previous && predicate(presentation));
  }
  const select = id => update('frame', { frameId: id }, presentation => presentation.frameId === id);
  const veil = veiled => update('veil', { veiled }, presentation => Boolean(presentation.veiled) === veiled);
  async function commit(change) {
    const op = { id: randomUUID(), ...change };
    socket.send({ type: 'op', op, draftScope: socket.draftScope });
    return socket.next(message => message.type === 'op' && message.op.id === op.id);
  }
  async function restart() {
    await socket.close();
    await app.close();
    app = await startServer(database.path);
    await start();
  }
  await start();
  const heard = type => socket.next(message => message.type === type);
  return { heard, owner, outsider, members, first, second, final, omitted, nested, sequence, database, path, call, view, activity, select, veil, commit, restart,
    current: () => state };
}

async function checked(pending, expected = 200) {
  const response = await pending;
  assert.equal(response.status, expected, JSON.stringify(response.data));
  return response.data;
}

function noIdentity(value, people) {
  const raw = JSON.stringify(value);
  for (const person of people) for (const item of [person.id, person.name, person.email]) assert.ok(!raw.includes(item));
}

const ballot = (activity, value, expectedResponseVersion = 0) => ({ action: 'answer', id: activity.id, value, expectedResponseVersion });

test('presentation quiz publishes only voluntary scores, ranks ties and preserves results after restart', async t => {
  const f = await fixture(t, ['Après correction', 'Une bonne réponse A', 'Une bonne réponse B', 'Zéro point', 'Hors classement']);
  const { owner, outsider, members: [first, tiedA, tiedB, zero, privateReader], first: firstFrame, second, final, view, activity } = f;
  const id = randomUUID();
  const create = { action: 'create', id, frames: [firstFrame.id, second.id], finalFrame: final.id };
  assert.equal((await checked(view(first, create), 403)).code, 'forbidden');
  assert.equal((await checked(view(outsider), 404)).code, 'board_not_found');
  await checked(view(null), 401);
  await checked(view(owner, undefined, { accountId: null }), 403);
  await checked(view(owner, undefined, { accountId: [owner.id, owner.id] }), 403);
  await checked(view(owner, undefined, { accountId: first.id }), 403);
  const before = await checked(view(owner, create));
  assert.deepEqual(await checked(view(owner, create)), before);
  await checked(view(owner, { ...create, frames: [second.id, firstFrame.id] }), 409);
  await checked(view(owner, { ...create, id: randomUUID() }), 409);

  const firstQuiz = quiz('Première question');
  const open = { action: 'open', id, activity: firstQuiz };
  const told = f.heard('activities-changed');
  await checked(view(owner, open));
  await told;
  await checked(view(owner, open));
  await checked(view(owner, { ...open, activity: { ...firstQuiz, prompt: 'Autre contenu' } }), 409);
  const active = (await checked(view(tiedA))).frame.activity;
  assert.equal(active.results, null);
  assert.equal(active.myResponse, null);
  assert.deepEqual(active.settings, { options: ['Correct', 'Incorrect'] });
  assert.equal(JSON.stringify(active).includes('correctOption'), false);
  for (const member of [first, tiedA, tiedB, zero]) await checked(view(member, { action: 'join', id }));
  await checked(view(first, { action: 'join', id }));
  for (const [member, value] of [[first, 2], [tiedA, 1], [tiedB, 2], [zero, 2], [privateReader, 1]]) {
    await checked(activity(member, ballot(firstQuiz, value)));
  }
  await checked(activity(first, ballot(firstQuiz, 1, 1)));
  assert.equal((await checked(view(privateReader))).frame.consent, 'locked');
  await checked(view(privateReader, { action: 'join', id }), 409);
  await checked(activity(owner, { action: 'close', id: firstQuiz.id }));
  await checked(activity(first, ballot(firstQuiz, 2, 2)), 409);

  const previous = f.current();
  await f.select(final.id);
  assert.deepEqual((await checked(view(privateReader))).frame, { kind: 'results', results: null });
  await checked(view(owner, { action: 'publish', id }), 409);
  await checked(view(owner, undefined, { presentation: previous }), 409);
  await f.select(second.id);
  const unrelated = quiz('Quiz ordinaire');
  await checked(activity(owner, unrelated));
  await checked(activity(owner, { action: 'close', id: unrelated.id }));
  await checked(view(owner, { action: 'open', id, activity: unrelated }), 409);
  const secondQuiz = quiz('Deuxième question');
  await checked(view(owner, { action: 'open', id, activity: secondQuiz }));
  for (const [member, answer] of [[first, 1], [tiedA, 2], [tiedB, 1], [privateReader, 1]]) await checked(activity(member, ballot(secondQuiz, answer)));
  await checked(activity(owner, { action: 'close', id: secondQuiz.id }));

  await f.select(final.id);
  await checked(view(privateReader, { action: 'publish', id }), 403);
  const published = await checked(view(owner, { action: 'publish', id }));
  const scores = published.frame.results.entries;
  assert.deepEqual(scores.map(({ rank, points }) => [rank, points]), [[1, 2000], [2, 1000], [2, 1000], [4, 0]]);
  assert.equal(new Set(scores.map(entry => entry.pseudonym)).size, 4);
  assert.deepEqual(await checked(view(owner, { action: 'publish', id })), published);
  assert.equal((await checked(view(first))).frame.results.mine.points, 2000);
  assert.equal((await checked(view(privateReader))).frame.results.mine, null);
  noIdentity(published, [owner, outsider, first, tiedA, tiedB, zero, privateReader]);
  assert.ok(scores.every(value => JSON.stringify(Object.keys(value).sort()) === JSON.stringify(['points', 'pseudonym', 'rank'])));
  assert.equal(JSON.stringify(await checked(f.call(owner, ''))).includes(scores[0].pseudonym), false);

  await f.restart();
  await f.select(final.id);
  assert.deepEqual(await checked(view(owner, undefined, { run: id })), published);
  await f.veil(true);
  await checked(view(owner), 409);
  await f.veil(false);
  assert.deepEqual(await checked(view(owner)), published);
  await checked(f.call(owner, `/share?email=${encodeURIComponent(first.email)}`, 'DELETE'));
  await checked(view(first), 404);
  const copy = await checked(f.call(owner, '/duplicate', 'POST', {}), 201);
  const reader = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    assert.deepEqual(reader.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(reader.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    const records = reader.prepare('SELECT count(*) AS total FROM board_presentation_quizzes WHERE board_id = ?');
    assert.equal(records.get(copy.board.id).total, 0);
  } finally { reader.close(); }
});

test('presentation quiz rejects omitted or nested frames and blocks publication if the saved sequence changes', async t => {
  const f = await fixture(t, []);
  const { owner, first, second, final, nested, omitted, view } = f;
  const id = randomUUID();
  const create = { action: 'create', id, frames: [first.id, second.id], finalFrame: final.id };
  for (const invalidFrame of [nested.id, omitted.id, randomUUID()]) {
    await checked(view(owner, { ...create, frames: [first.id, invalidFrame] }), 409);
  }
  await checked(view(owner, { ...create, finalFrame: first.id }), 400);
  await checked(view(owner, create));
  await f.select(second.id);
  const sequence = await checked(f.call(owner, '/presentation-sequence'));
  const board = await checked(f.call(owner, ''));
  await checked(f.call(owner, '/presentation-sequence', 'PATCH', { expectedVersion: sequence.sequence.version, draftScope: board.draftScope,
    frames: f.sequence.map(frame => ({ ...frame, omitted: frame.omitted || frame.id === second.id })) }));
  await checked(view(owner), 409);
  await f.select(final.id);
  await checked(view(owner, { action: 'publish', id }), 409);
  await checked(view(owner, { action: 'abandon', id }));
  await checked(view(owner, { action: 'abandon', id }));
  assert.deepEqual(await checked(view(owner)), { run: null, frame: null });
  await checked(view(owner, create), 409);
});

test('a timed presentation quiz stops writes at the exact deadline without losing a confirmed retry', async t => {
  const f = await fixture(t, ['Camille', 'Dominique', 'Editor']);
  const { owner, first, second, final, view, activity } = f;
  const [earlyReader, lateReader, otherEditor] = f.members;
  await checked(f.call(owner, '/share', 'POST', { email: otherEditor.email, role: 'editor' }));
  const run = randomUUID();
  await checked(view(owner, { action: 'create', id: run, frames: [first.id, second.id], finalFrame: final.id }));

  const openedAt = Date.now();
  const endsAt = openedAt + 15_000;
  let now = openedAt;
  t.mock.method(Date, 'now', () => now);
  const question = quiz('What is the correct choice before the deadline?');
  const open = { action: 'open', id: run, activity: question, durationSeconds: 15 };
  for (const durationSeconds of [14, 121, 15.5, '30', null]) {
    await checked(view(owner, { ...open, durationSeconds }), 400);
  }
  const opened = await checked(view(owner, open));
  assert.equal(opened.frame.activity.id, question.id);
  assert.deepEqual(opened.frame.activity.timing, { endsAt, serverNow: openedAt });
  const otherEditorReplay = await checked(view(otherEditor, open), 409);
  assert.deepEqual(await checked(view(otherEditor, { ...open, durationSeconds: 30 }), 409), otherEditorReplay);

  now += 1_000;
  const reopened = await checked(view(owner, open));
  assert.deepEqual(reopened.frame.activity.timing, { endsAt, serverNow: now });
  await checked(view(owner, { ...open, durationSeconds: 120 }), 409);

  const join = { action: 'join', id: run };
  assert.equal((await checked(view(earlyReader, join))).frame.consent, 'joined');

  now = endsAt - 1;
  const answer = ballot(question, 1);
  const confirmed = await checked(activity(earlyReader, answer));
  assert.deepEqual(confirmed.activity.myResponse, { version: 1, value: 1 });

  now = endsAt;
  const replay = await checked(activity(earlyReader, answer));
  assert.deepEqual(replay.activity.myResponse, confirmed.activity.myResponse);
  assert.deepEqual((await checked(view(owner, open))).frame.activity.timing, { endsAt, serverNow: now });
  assert.equal((await checked(view(earlyReader, join))).frame.consent, 'joined');
  for (const refusal of [
    activity(earlyReader, ballot(question, 2, 1)),
    activity(lateReader, ballot(question, 1)),
    view(lateReader, join),
  ]) {
    assert.equal((await checked(refusal, 409)).code, 'activity_deadline_reached');
  }

  const observed = await checked(view(lateReader));
  assert.equal(observed.frame.consent, 'locked');
  assert.equal(observed.frame.activity.myResponse, null);
  assert.equal(observed.frame.activity.results, null);
  assert.equal(Object.hasOwn(observed.frame.activity.settings, 'correctOption'), false);

  const reader = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const boardId = f.path.split('/').at(-1);
    const accepted = reader.prepare('SELECT user_id AS userId, version, value FROM board_activity_responses WHERE board_id = ? AND activity_id = ?')
      .all(boardId, question.id);
    assert.deepEqual(accepted.map(row => ({ ...row })), [{ userId: earlyReader.id, version: 1, value: '1' }]);
    const round = reader.prepare('SELECT closed_at AS closedAt, results FROM board_activities WHERE board_id = ? AND id = ?')
      .get(boardId, question.id);
    assert.deepEqual({ ...round }, { closedAt: null, results: null });
    const enrolled = reader.prepare('SELECT user_id AS userId FROM board_presentation_quiz_members WHERE board_id = ? AND run_id = ?')
      .all(boardId, run);
    assert.deepEqual(enrolled.map(row => ({ ...row })), [{ userId: earlyReader.id }]);
  } finally { reader.close(); }

  await f.veil(true);
  await checked(view(owner, open), 409);
  await f.veil(false);
  const closed = await checked(activity(owner, { action: 'close', id: question.id }));
  assert.equal(closed.activity.results.correctOption, 1);
  assert.equal(closed.activity.results.correctCount, 1);
  assert.equal(Object.hasOwn(closed.activity, 'timing'), false);
  await f.select(second.id);
  const longRound = quiz('What is the correct choice in the next round?');
  const longest = await checked(view(owner, { ...open, activity: longRound, durationSeconds: 120 }));
  assert.equal(longest.frame.activity.timing.endsAt, now + 120_000);
  await checked(activity(earlyReader, ballot(longRound, 1)));
  await checked(activity(owner, { action: 'close', id: longRound.id }));
  await f.select(final.id);
  const published = await checked(view(owner, { action: 'publish', id: run }));
  assert.deepEqual(published.frame.results.entries.map(({ rank, points }) => ({ rank, points })), [{ rank: 1, points: 2_000 }]);
});

test('the native SQLite clock rejects late mutations even if the application clock is early', async t => {
  const f = await fixture(t, ['Noor', 'Riley']);
  const { owner, first, second, final, view, activity } = f;
  const [earlyReader, lateReader] = f.members;
  const run = randomUUID();
  const question = quiz('Which SQLite deadline applies?');
  await checked(view(owner, { action: 'create', id: run, frames: [first.id, second.id], finalFrame: final.id }));
  await checked(view(owner, { action: 'open', id: run, activity: question, durationSeconds: 120 }));
  const committed = await checked(activity(earlyReader, ballot(question, 1)));

  const db = new DatabaseSync(f.database.path, { enableForeignKeyConstraints: true });
  try {
    const boardId = f.path.split('/').at(-1);
    const guest = randomUUID();
    const insertMember = db.prepare('INSERT INTO board_activity_responses (board_id, activity_id, user_id, version, value) VALUES (?, ?, ?, 1, ?)');
    const insertGuest = db.prepare('INSERT INTO board_activity_guest_responses (board_id, activity_id, participant_id, version, value) VALUES (?, ?, ?, 1, ?)');
    const updateMember = db.prepare('UPDATE board_activity_responses SET version = 2, value = ? WHERE board_id = ? AND activity_id = ? AND user_id = ?');
    const updateGuest = db.prepare('UPDATE board_activity_guest_responses SET version = 2, value = ? WHERE board_id = ? AND activity_id = ? AND participant_id = ?');
    const enroll = db.prepare('INSERT INTO board_presentation_quiz_members (board_id, run_id, user_id, pseudonym) VALUES (?, ?, ?, ?)');
    insertGuest.run(boardId, question.id, guest, '1');

    // The test fixture expires in SQLite's actual wall clock, independent of the Node mock.
    const { ms } = db.prepare("SELECT CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER) AS ms").get();
    const openedAt = ms - 120_001;
    db.prepare('UPDATE board_activities SET opened_at = ? WHERE board_id = ? AND id = ?').run(openedAt, boardId, question.id);
    t.mock.method(Date, 'now', () => ms - 1_000);
    for (const mutation of [
      () => insertMember.run(boardId, question.id, lateReader.id, '2'),
      () => updateMember.run('2', boardId, question.id, earlyReader.id),
      () => insertGuest.run(boardId, question.id, randomUUID(), '2'),
      () => updateGuest.run('2', boardId, question.id, guest),
      () => enroll.run(boardId, run, lateReader.id, 'Late reader'),
    ]) {
      assert.throws(mutation, { errcode: 1811, message: 'Presentation quiz deadline reached' });
    }

    const observed = await checked(view(earlyReader));
    assert(observed.frame.activity.timing.serverNow < observed.frame.activity.timing.endsAt);
    assert.equal((await checked(activity(earlyReader, ballot(question, 2, 1)), 409)).code, 'activity_deadline_reached');
    assert.equal((await checked(view(lateReader, { action: 'join', id: run }), 409)).code, 'activity_deadline_reached');
    assert.deepEqual((await checked(activity(earlyReader, ballot(question, 1)))).activity.myResponse, committed.activity.myResponse);
    const guestRows = db.prepare('SELECT version, value FROM board_activity_guest_responses WHERE board_id = ? AND activity_id = ?')
      .all(boardId, question.id);
    assert.deepEqual(guestRows.map(row => ({ ...row })), [{ version: 1, value: '1' }]);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  } finally { db.close(); }
});

test('queued quiz answers use the execution deadline and check access before an exact retry', async t => {
  const f = await fixture(t, ['En attente', 'Accès retiré']);
  const { owner, first, second, final, view, activity } = f;
  const [waiting, revoked] = f.members;
  const boardId = f.path.split('/').at(-1);
  const run = randomUUID();
  const question = quiz('Which answer entered the queue in time?');
  await checked(view(owner, { action: 'create', id: run, frames: [first.id, second.id], finalFrame: final.id }));
  const { frame } = await checked(view(owner, { action: 'open', id: run, activity: question, durationSeconds: 15 }));
  const { endsAt } = frame.activity.timing;
  let now = endsAt - 1;
  t.mock.method(Date, 'now', () => now);
  const confirmed = ballot(question, 1);
  assert.deepEqual((await checked(activity(revoked, confirmed))).activity.myResponse, { version: 1, value: 1 });

  const store = createStore(f.database.path);
  const commits = [];
  const queue = createActivityWriteQueue(requests => {
    commits.push({ instant: Date.now(), size: requests.length });
    return store.commitActivityRequests(requests);
  });
  const submit = (member, answer) => queue.write(() => store.activities.change(boardId, member.id, activityAction(answer)));
  try {
    assert.equal(store.activities.read(boardId, waiting.id).activity.timing.serverNow, endsAt - 1);
    const lateAnswer = assert.rejects(submit(waiting, ballot(question, 2)), { status: 409, code: 'activity_deadline_reached' });
    const deniedRetry = assert.rejects(submit(revoked, confirmed), { status: 404, code: 'board_not_found' });
    assert.deepEqual(commits, []);
    store.revoke(boardId, owner.id, revoked.email);
    now = endsAt + 1;
    queue.flush();
    await Promise.all([lateAnswer, deniedRetry]);
    assert.deepEqual(commits, [{ instant: endsAt + 1, size: 2 }]);
    assert.equal((await checked(activity(waiting))).activity.myResponse, null);
    await checked(activity(revoked, confirmed), 404);
    const reader = new DatabaseSync(f.database.path, { readOnly: true });
    try {
      const rows = reader.prepare('SELECT user_id AS userId, version, value FROM board_activity_responses WHERE board_id = ? AND activity_id = ?')
        .all(boardId, question.id).map(row => ({ ...row }));
      assert.deepEqual(rows, [{ userId: revoked.id, version: 1, value: '1' }]);
    } finally { reader.close(); }
  } finally { queue.close(); store.close(); }
});

test('an archived timed round keeps its opening receipt without recreating the question or ballots', async t => {
  const f = await fixture(t, ['Avant archivage']);
  const { owner, first, second, final, view, activity } = f;
  const [reader] = f.members;
  const boardId = f.path.split('/').at(-1);
  const id = randomUUID();
  const question = quiz('Which answer stays private after archiving?');
  await checked(view(owner, { action: 'create', id, frames: [first.id, second.id], finalFrame: final.id }));
  const open = { action: 'open', id, activity: question, durationSeconds: 15 };
  const { frame } = await checked(view(owner, open));
  await checked(activity(reader, ballot(question, 1)));
  t.mock.method(Date, 'now', () => frame.activity.timing.endsAt);
  await checked(f.call(owner, '/archive', 'POST'));
  await checked(activity(owner), 404);
  await checked(f.call(owner, '/restore', 'POST'));
  await f.restart();

  const replay = await checked(view(owner, open));
  assert.deepEqual(replay.frame, { kind: 'round', status: 'unavailable', activity: null });
  await checked(view(owner, { ...open, durationSeconds: 30 }), 409);
  await checked(view(owner, { ...open, activity: { ...question, prompt: 'Question modifiée' } }), 409);
  assert.deepEqual(await checked(activity(owner)), { activity: null });
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const receipt = db.prepare('SELECT opening_hash AS fingerprint, quiz_started_by AS opener FROM discarded_board_activities WHERE board_id = ? AND id = ?')
      .get(boardId, question.id);
    assert.match(receipt.fingerprint, /^[a-f0-9]{64}$/u);
    assert.equal(receipt.opener, owner.id);
    assert.equal(db.prepare('SELECT duration_seconds AS duration FROM board_presentation_quiz_rounds WHERE board_id = ? AND activity_id = ?')
      .get(boardId, question.id).duration, 15);
    assert.deepEqual(db.prepare('SELECT 1 FROM board_activity_responses WHERE board_id = ? AND activity_id = ?').all(boardId, question.id), []);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
});

function readSpeed(f, run) {
  const reader = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    return reader.prepare(`SELECT user_id AS userId, version, speed_points AS points
      FROM board_presentation_quiz_ballot_speed WHERE board_id = ? AND run_id = ? ORDER BY user_id`)
      .all(f.path.split('/').at(-1), run).map(row => ({ ...row }));
  } finally { reader.close(); }
}

async function prepareRanking(f) {
  const id = randomUUID();
  await checked(f.view(f.owner, { action: 'create', id, frames: [f.first.id, f.second.id], finalFrame: f.final.id }));
  return id;
}

async function publishCloneSynchronously(f, id) {
  const { owner, first, second, final } = f;
  const boardId = f.path.split('/').at(-1);
  const { draftScope } = await checked(f.call(owner, ''));
  const clone = await temporaryDatabase();
  try {
    const source = new DatabaseSync(f.database.path, { readOnly: true });
    let ownerHash;
    try {
      const sessions = source.prepare('SELECT token_hash AS hash FROM sessions WHERE user_id = ?').all(owner.id);
      assert.equal(sessions.length, 1);
      ownerHash = sessions[0].hash;
      await backup(source, clone.path);
    } finally { source.close(); }
    const store = createStore(clone.path);
    try {
      const frames = store.presentationSequences.rankedFrames(boardId, [first.id, second.id, final.id]);
      const deck = new Map(frames.map(frame => [frame.id, frame]));
      assert.equal(f.current().frameId, final.id);
      const context = () => ({ frame: deck.get(final.id), deck, scope: draftScope, host: { session: { user: owner, hash: ownerHash } } });
      return store.presentationQuizzes.change(boardId, owner.id, undefined, context, { action: 'publish', id });
    } finally { store.close(); }
  } finally { await clone.close(); }
}

test('speed quiz requires a timed opt-in and keeps the accepted opening on an exact replay', async t => {
  const f = await fixture(t, ['Membre']);
  const { owner, members: [member], outsider, second, view, activity } = f;
  const ordinary = quiz('Question autonome');
  const ordinaryState = await checked(activity(owner, ordinary));
  assert.equal(Object.hasOwn(ordinaryState.activity, 'speedBonus'), false);
  await checked(activity(owner, { action: 'close', id: ordinary.id }));
  const id = await prepareRanking(f);
  const timed = quiz('Question chronométrée');
  const open = { action: 'open', id, activity: timed, durationSeconds: 30, speedBonus: true };
  for (const speedBonus of ['true', 1, null, [], {}]) await checked(view(owner, { ...open, speedBonus }), 400);
  await checked(view(owner, { action: 'open', id, activity: timed, speedBonus: true }), 400);
  const initial = await checked(view(owner, open));
  await checked(view(member, open), 403);
  await checked(view(outsider, open), 404);
  assert.equal(initial.frame.activity.speedBonus, true);
  assert.equal((await checked(view(member))).frame.activity.speedBonus, true);
  assert.equal((await checked(activity(member))).activity.speedBonus, true);
  assert.equal((await checked(view(owner, open))).frame.activity.timing.endsAt, initial.frame.activity.timing.endsAt);
  await checked(view(owner, { ...open, durationSeconds: 31 }), 409);
  await checked(view(owner, { ...open, speedBonus: false }), 409);
  const { speedBonus, ...legacyOpen } = open;
  await checked(view(owner, legacyOpen), 409);
  const closed = await checked(activity(owner, { action: 'close', id: timed.id }));
  assert.equal(Object.hasOwn(closed.activity, 'speedBonus'), false);
  const previous = f.current();
  await f.select(second.id);
  await checked(view(owner, open, { presentation: previous }), 409);
  await checked(view(owner, open), 409);
  const fixed = quiz('Question fixe');
  const fixedOpen = { action: 'open', id, activity: fixed };
  assert.equal((await checked(view(owner, fixedOpen))).frame.activity.speedBonus, false);
  assert.equal((await checked(activity(member))).activity.speedBonus, false);
  assert.equal((await checked(view(owner, { ...fixedOpen, speedBonus: false }))).frame.activity.id, fixed.id);
});

test('a speed quiz opening cannot be replayed on a recreated frame with the same id', async t => {
  const f = await fixture(t, ['Membre du classement']);
  const { owner, members: [member], second, view, activity } = f;
  const id = await prepareRanking(f);
  const timed = quiz('Une ancienne manche');
  const open = { action: 'open', id, activity: timed, durationSeconds: 30, speedBonus: true };
  await f.select(second.id);
  const accepted = await checked(view(owner, open));
  assert.equal(accepted.frame.activity.id, timed.id);
  await checked(view(member, { action: 'join', id }));
  await checked(activity(member, ballot(timed, 1)));
  const speedBefore = readSpeed(f, id);
  assert.equal(speedBefore.length, 1);

  await f.select(f.first.id);
  await f.commit({ kind: 'delete', objectId: second.id });
  const replacement = await f.commit({ kind: 'create', object: { ...second, text: 'Zone recréée' } });
  const boardId = f.path.split('/').at(-1);
  const reader = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const { generation } = reader.prepare(`SELECT generation FROM board_presentation_quiz_rounds
      WHERE board_id = ? AND run_id = ? AND frame_id = ?`).get(boardId, id, second.id);
    const liveFrame = reader.prepare('SELECT created_revision AS generation FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0')
      .get(boardId, second.id);
    assert.equal(liveFrame.generation, replacement.revision);
    assert.notEqual(generation, liveFrame.generation);
  } finally { reader.close(); }

  await f.restart();
  await f.select(second.id);
  assert.equal(f.current().frameId, second.id);
  const refused = await checked(view(owner, open), 409);
  assert.equal(refused.code, 'presentation_quiz_changed');
  assert.equal((await checked(activity(member))).activity.timing.endsAt, accepted.frame.activity.timing.endsAt);
  assert.deepEqual(readSpeed(f, id), speedBefore);
});

test('the speed worker publishes confirmed versions and fixed points together, then purges private scores', async t => {
  const f = await fixture(t, ['Correction', 'Deux réponses justes', 'Non inscrit']);
  const { owner, members: [corrected, second, unranked], view, activity } = f;
  const firstQuiz = quiz('Une réponse à corriger');
  firstQuiz.settings.options.push('Autre mauvaise réponse');
  const fixed = quiz('Une réponse fixe');
  const id = await prepareRanking(f);
  const open = { action: 'open', id, activity: firstQuiz, durationSeconds: 30, speedBonus: true };
  await checked(view(owner, open));
  for (const member of [corrected, second]) await checked(view(member, { action: 'join', id }));
  await checked(activity(corrected, ballot(firstQuiz, 2)));
  await checked(activity(second, ballot(firstQuiz, 1)));
  await checked(activity(unranked, ballot(firstQuiz, 1)));
  const candidates = await Promise.all([activity(corrected, ballot(firstQuiz, 1, 1)), activity(corrected, ballot(firstQuiz, 3, 1))]);
  assert.deepEqual(candidates.map(result => result.status).sort((a, b) => a - b), [200, 409]);
  assert.equal(candidates.find(result => result.status === 409).data.code, 'activity_response_changed');
  const winner = candidates.find(result => result.status === 200).data.activity.myResponse;
  assert.equal(winner.version, 2);
  const saved = readSpeed(f, id);
  assert.equal(saved.length, 2);
  assert.equal(saved.find(row => row.userId === corrected.id).version, 2);
  assert.ok(saved.every(row => Number.isSafeInteger(row.points) && row.points >= 500 && row.points <= 1000));

  await f.restart();
  assert.deepEqual((await checked(activity(corrected, ballot(firstQuiz, winner.value, 1)))).activity.myResponse, winner);
  assert.deepEqual((await checked(activity(corrected, ballot(firstQuiz, winner.value, 2)))).activity.myResponse, winner);
  assert.deepEqual(readSpeed(f, id), saved);
  const closed = await checked(activity(owner, { action: 'close', id: firstQuiz.id }));
  assert.equal(closed.activity.results.responseCount, 3);
  assert.equal((await checked(activity(corrected, ballot(firstQuiz, 2, 2)), 409)).code, 'activity_closed');
  assert.deepEqual((await checked(activity(corrected, ballot(firstQuiz, winner.value, 1)))).activity.myResponse, winner);
  assert.deepEqual(readSpeed(f, id), saved);

  await f.select(f.second.id);
  await checked(view(owner, { action: 'open', id, activity: fixed }));
  for (const member of [corrected, second, unranked]) await checked(activity(member, ballot(fixed, 1)));
  assert.deepEqual(readSpeed(f, id), saved);
  await checked(activity(owner, { action: 'close', id: fixed.id }));
  await f.select(f.final.id);
  assert.equal((await checked(view(second))).frame.results, null);
  const synchronous = await publishCloneSynchronously(f, id);
  assert.deepEqual(readSpeed(f, id), saved);
  const published = await checked(view(owner, { action: 'publish', id }));
  assert.deepEqual(published, synchronous);
  const awarded = member => saved.find(row => row.userId === member.id).points;
  const totals = [1_000 + (winner.value === 1 ? awarded(corrected) : 0), 1_000 + awarded(second)];
  assert.deepEqual(published.frame.results.entries.map(entry => entry.points), [...totals].sort((a, b) => b - a));
  for (const [member, total] of [[corrected, totals[0]], [second, totals[1]]]) {
    assert.equal((await checked(view(member))).frame.results.mine.points, total);
  }
  assert.equal((await checked(view(unranked))).frame.results.mine, null);
  assert.ok(published.frame.results.entries.every(value => Object.keys(value).sort().join(',') === 'points,pseudonym,rank'));
  noIdentity(published, [owner, corrected, second, unranked]);
  assert.deepEqual(readSpeed(f, id), []);
  await f.restart();
  await f.select(f.final.id);
  assert.deepEqual(await checked(view(owner, undefined, { run: id })), published);
});

test('the speed worker publishes an empty ranking when only non-enrolled members answer', async t => {
  const f = await fixture(t, ['Hors classement']);
  const { owner, members: [member], view, activity } = f;
  const id = await prepareRanking(f);
  const timed = quiz('Manche bonus avec participation facultative');
  await checked(view(owner, { action: 'open', id, activity: timed, durationSeconds: 30, speedBonus: true }));
  await checked(activity(member, ballot(timed, 1)));
  await checked(activity(owner, { action: 'close', id: timed.id }));
  await f.select(f.second.id);
  const fixed = quiz('Manche fixe sans réponse');
  await checked(view(owner, { action: 'open', id, activity: fixed }));
  await checked(activity(owner, { action: 'close', id: fixed.id }));
  await f.select(f.final.id);
  assert.deepEqual(readSpeed(f, id), []);
  const synchronous = await publishCloneSynchronously(f, id);
  const published = await checked(view(owner, { action: 'publish', id }));
  assert.deepEqual(published, synchronous);
  assert.deepEqual(published.frame.results, { entries: [], nextAfter: null, mine: null });
  assert.deepEqual(await checked(view(member, undefined, { run: id })), published);
});

test('the speed worker keeps an incomplete draft hidden even when the sole eligible ballot is incorrect', async t => {
  const f = await fixture(t, ['Réponse fausse']);
  const { owner, members: [member], view, activity } = f;
  const id = await prepareRanking(f);
  const timed = quiz('Donnée privée de calcul');
  await checked(view(owner, { action: 'open', id, activity: timed, durationSeconds: 30, speedBonus: true }));
  await checked(view(member, { action: 'join', id }));
  await checked(activity(member, ballot(timed, 2)));
  assert.equal(readSpeed(f, id).length, 1);
  await checked(activity(owner, { action: 'close', id: timed.id }));
  await f.select(f.second.id);
  const fixed = quiz('Seconde manche sans réponse');
  await checked(view(owner, { action: 'open', id, activity: fixed }));
  await checked(activity(owner, { action: 'close', id: fixed.id }));
  await f.select(f.final.id);
  const writer = new DatabaseSync(f.database.path);
  try {
    const boardId = f.path.split('/').at(-1);
    assert.equal(writer.prepare('DELETE FROM board_presentation_quiz_ballot_speed WHERE board_id = ? AND run_id = ?').run(boardId, id).changes, 1);
    const refused = await view(owner, { action: 'publish', id });
    assert.ok(refused.status >= 400 && refused.status < 600);
    assert.equal(refused.data.code, 'presentation_quiz_score_unavailable');
    assert.deepEqual((await checked(view(member))).frame, { kind: 'results', results: null });
    const { status, scoreVersion } = writer.prepare('SELECT status, score_version AS scoreVersion FROM board_presentation_quizzes WHERE board_id = ? AND id = ?')
      .get(boardId, id);
    assert.equal(status, 'draft');
    assert.equal(scoreVersion, 0);
  } finally { writer.close(); }
});

test('abandoning a speed ranking purges private scores while ordinary answers remain allowed', async t => {
  const f = await fixture(t, ['Encore une réponse']);
  const { owner, members: [member], view, activity } = f;
  const id = await prepareRanking(f);
  const timed = quiz('Activité toujours ouverte');
  await checked(view(owner, { action: 'open', id, activity: timed, durationSeconds: 30, speedBonus: true }));
  await checked(view(member, { action: 'join', id }));
  await checked(activity(member, ballot(timed, 1)));
  assert.equal(readSpeed(f, id).length, 1);
  await checked(view(owner, { action: 'abandon', id }));
  assert.deepEqual(readSpeed(f, id), []);
  const ordinary = await checked(activity(member, ballot(timed, 2, 1)));
  assert.equal(ordinary.activity.active, true);
  assert.equal(Object.hasOwn(ordinary.activity, 'speedBonus'), false);
  assert.deepEqual(ordinary.activity.myResponse, { version: 2, value: 2 });
  assert.deepEqual(readSpeed(f, id), []);
});
