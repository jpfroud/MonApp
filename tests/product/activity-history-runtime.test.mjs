import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { parseTableText } from '../../server/table-text.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('closed activity history is paged and readable without exposing other ballots or editing the board', { timeout: 12_000 }, async t => {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  app = await startServer(database.path, { secureCookies: false, staticDir: null });
  const [owner, reader, outsider] = await Promise.all([
    account(app.url, 'Propriétaire de recette'), account(app.url, 'Lecteur de recette'), account(app.url, 'Compte extérieur'),
  ]);

  async function createBoard(actor, name) {
    const response = await request(app.url, '/api/boards', { cookie: actor.cookie, method: 'POST', body: { name } });
    assert.equal(response.status, 201);
    return `/api/boards/${response.data.board.id}`;
  }
  const board = await createBoard(owner, 'Historique des activités');
  const foreignBoard = await createBoard(outsider, 'Activité d’un autre tableau');
  const granted = await request(app.url, `${board}/share`, {
    cookie: owner.cookie, method: 'POST', body: { email: reader.email, role: 'viewer' },
  });
  assert.equal(granted.status, 200);

  async function snapshot() {
    const response = await request(app.url, board, { cookie: owner.cookie });
    assert.equal(response.status, 200);
    return response.data;
  }
  async function activities(path, actor, { body, pin = actor.id } = {}) {
    const headers = { Cookie: actor.cookie, ...(pin && { 'X-Canevif-Account': pin }) };
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${app.url}${path}`, {
      method: body ? 'POST' : 'GET', headers: { 'X-Canevif-Language': 'fr', ...headers }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(5_000),
    });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return { status: response.status, data: await response.json() };
  }
  async function change(actor, command, path = board) {
    const response = await activities(`${path}/activities`, actor, { body: command });
    assert.equal(response.status, 200);
    return response.data.activity;
  }

  const start = (kind, prompt, settings) => ({ action: 'start', id: randomUUID(), kind, prompt, settings });
  const quiz = start('quiz', 'Quelle planète choisir ?', { options: ['Mars', 'Vénus'], correctOption: 2 });
  const scale = prompt => start('scale', prompt, { minLabel: 'Faible', maxLabel: 'Fort', steps: 5 });
  const middle = scale('Évaluer le premier choix');
  const newest = scale('Confirmer la priorité');
  const open = scale('Activité encore ouverte');
  const foreign = scale('Autre tableau');
  const close = (activity, actor = owner, path = board) => change(actor, { action: 'close', id: activity.id }, path);

  await change(owner, quiz);
  const ballot = value => ({ action: 'answer', id: quiz.id, expectedResponseVersion: 0, value });
  await change(owner, ballot(1));
  await change(reader, ballot(2));
  const old = await close(quiz);
  await change(owner, middle);
  const second = await close(middle);
  await change(owner, newest);
  const third = await close(newest);
  const active = await change(owner, open);
  await change(outsider, foreign, foreignBoard);
  await close(foreign, outsider, foreignBoard);

  const before = await snapshot();
  const path = `${board}/activities`;
  const detail = id => `${path}/${id}`;
  const list = `${path}/history?limit=2`;
  const summary = ({ id, kind, prompt, openedAt, closedAt, results }) =>
    ({ id, kind, prompt, openedAt, closedAt, responseCount: results.responseCount });
  assert.deepEqual(await activities(list, reader), {
    status: 200, data: { entries: [summary(third), summary(second)], nextBefore: middle.id },
  });
  const lastPage = { status: 200, data: { entries: [summary(old)], nextBefore: null } };
  assert.deepEqual(await activities(`${list}&before=${middle.id}`, reader), lastPage);
  assert.deepEqual(await activities(`${list}&before=${middle.id}`, owner), lastPage);
  assert.deepEqual(await activities(`${list}&before=${quiz.id}`, reader), {
    status: 200, data: { entries: [], nextBefore: null },
  });
  const invalidQueries = [`&before=${foreign.id}`, `&before=${open.id}`, `&before=${middle.id}&before=${middle.id}`, '&before=malforme', '&limit=2'];
  for (const suffix of invalidQueries) {
    assert.equal((await activities(`${list}${suffix}`, reader)).status, 400);
  }

  const results = { responseCount: 2, entries: [{ label: 'Mars', count: 1 }, { label: 'Vénus', count: 1 }], correctOption: 2, correctCount: 1 };
  const expected = { activity: {
    id: quiz.id, kind: quiz.kind, prompt: quiz.prompt, settings: { options: quiz.settings.options },
    active: false, openedAt: old.openedAt, closedAt: old.closedAt, results, myResponse: { version: 1, value: 1 },
  } };
  assert.deepEqual(await activities(detail(quiz.id), owner), { status: 200, data: expected });
  assert.deepEqual(await activities(detail(quiz.id), reader), {
    status: 200, data: { activity: { ...expected.activity, myResponse: { version: 1, value: 2 } } },
  });
  assert.equal((await activities(detail(open.id), reader)).status, 404);
  assert.equal((await activities(detail(foreign.id), reader)).status, 404);
  for (const inspected of [list, detail(quiz.id)]) {
    assert.equal((await activities(inspected, outsider)).status, 404);
    const unpinned = await activities(inspected, reader, { pin: null });
    assert.equal(unpinned.status, 403);
    assert.equal(unpinned.data.code, 'activity_account_changed');
  }
  const afterRead = await snapshot();
  assert.equal(afterRead.revision, before.revision);
  assert.deepEqual(afterRead.objects, before.objects);
  assert.deepEqual(await activities(path, owner), { status: 200, data: { activity: active } });

  const body = { format: 'table', x: 20, y: 30, draftScope: before.draftScope, requestId: randomUUID() };
  assert.equal((await activities(detail(quiz.id), reader, { body })).status, 403);
  const inserted = await activities(detail(quiz.id), owner, { body });
  assert.equal(inserted.status, 201);
  const afterInsert = await snapshot();
  assert.equal(afterInsert.revision, before.revision + 1);
  const object = afterInsert.objects.find(item => item.id === inserted.data.objectIds[0]);
  assert.equal(object?.type, 'table');
  assert.deepEqual(parseTableText(object.text), [
    ['Question', quiz.prompt, ''], ['Réponses', '2', ''], ['Bonnes réponses', '1', ''],
    ['Choix', 'Réponses', 'Solution'], ['Mars', '1', ''], ['Vénus', '1', 'Bonne réponse'],
  ]);
  assert.deepEqual(await activities(path, owner), { status: 200, data: { activity: active } });

  const latestClosed = await close(open);
  assert.deepEqual(await activities(list, reader), {
    status: 200, data: { entries: [summary(latestClosed), summary(third)], nextBefore: newest.id },
  });
  assert.deepEqual(await activities(`${list}&before=${middle.id}`, reader), lastPage);
});
