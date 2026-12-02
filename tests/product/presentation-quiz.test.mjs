import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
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
  const [first, second, final, omitted, nested] = ['Quiz 1', 'Quiz 2', 'Résultats', 'Cadre omis', 'Cadre imbriqué'].map((text, index) => ({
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
    cookie: user?.cookie, method, body, headers: accountId === null ? {} : { 'X-MonApp-Account': accountId ?? owner.id },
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
  async function restart() {
    await socket.close();
    await app.close();
    app = await startServer(database.path);
    await start();
  }
  await start();
  return { owner, outsider, members, first, second, final, omitted, nested, sequence, database, path, call, view, activity, select, veil, restart,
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
  await checked(view(owner, open));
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
