import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('activities enforce the current HTTP identity and board scope, persist results and discard unclosed archive replies', async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => {
    await app.close();
    await database.close();
  });
  const [owner, editor, viewer, outsider] = await Promise.all(
    ['Sonia', 'Alexis', 'Éloi', 'Clara'].map(name => account(app.url, name)),
  );
  const create = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Atelier activités' } });
  assert.equal(create.status, 201);
  const path = `/api/boards/${create.data.board.id}`;
  const boardCall = (user, suffix, method, body) => request(app.url, `${path}${suffix}`, { cookie: user.cookie, method, body });
  for (const { user, role } of [{ user: editor, role: 'editor' }, { user: viewer, role: 'viewer' }]) {
    assert.equal((await boardCall(owner, '/share', 'POST', { email: user.email, role })).status, 200);
  }

  async function activity(user, body, accountId = user.id) {
    const headers = new Headers({ Cookie: user.cookie });
    if (accountId) headers.set('X-Canevif-Account', accountId);
    if (body) headers.set('Content-Type', 'application/json');
    const response = await fetch(`${app.url}${path}/activities`, {
      method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return { status: response.status, data: await response.json() };
  }

  assert.equal((await activity(owner, undefined, null)).data.code, 'activity_account_changed');
  assert.equal((await activity(viewer, undefined, owner.id)).status, 403);
  assert.equal((await activity(outsider)).status, 404);
  assert.deepEqual((await activity(owner)).data, { activity: null });

  const session = { action: 'start', id: randomUUID(), kind: 'rank', prompt: 'Quel ordre de travail ?', settings: { options: ['Comprendre', 'Mesurer', 'Concevoir'] } };
  assert.equal((await activity(viewer, session)).status, 403);
  assert.equal((await activity(editor, session)).data.activity.active, true);
  const answer = { action: 'answer', id: session.id, expectedResponseVersion: 0, value: [2, 0, 1] };
  assert.equal((await activity(outsider, answer)).status, 404);
  assert.equal((await activity(viewer, { ...answer, id: randomUUID() })).status, 409);
  assert.deepEqual((await activity(viewer, answer)).data.activity.myResponse, { version: 1, value: [2, 0, 1] });
  const beforeClose = (await activity(editor)).data.activity;
  assert.equal(beforeClose.myResponse, null);
  assert.equal(beforeClose.results, null);
  assert.equal((await activity(viewer, { action: 'close', id: session.id })).status, 403);
  const closed = (await activity(editor, { action: 'close', id: session.id })).data.activity;
  const results = { responseCount: 1, entries: [{ label: 'Concevoir', count: 2 }, { label: 'Comprendre', count: 1 }, { label: 'Mesurer', count: 0 }] };
  assert.deepEqual(closed.results, results);
  for (const privateValue of [viewer.id, viewer.name, viewer.email]) {
    assert.equal(JSON.stringify(closed).includes(privateValue), false);
  }

  await app.close();
  app = await startServer(database.path);
  assert.deepEqual((await activity(owner)).data.activity.results, results);
  const unpublished = { action: 'start', id: randomUUID(), kind: 'text', prompt: 'Brouillon privé', settings: {} };
  assert.equal((await activity(owner, unpublished)).status, 200);
  assert.equal((await activity(viewer, { action: 'answer', id: unpublished.id, expectedResponseVersion: 0, value: 'Proposition jamais publiée' })).status, 200);

  assert.equal((await boardCall(owner, '/archive', 'POST')).status, 200);
  assert.equal((await activity(owner)).status, 404);
  assert.equal((await boardCall(owner, '/restore', 'POST')).status, 200);
  assert.equal((await activity(viewer)).status, 404);
  assert.equal((await activity(owner)).data.activity.id, session.id);
  assert.deepEqual((await activity(owner, unpublished)).data.activity.results, results);
  const oldAnswer = { action: 'answer', id: unpublished.id, expectedResponseVersion: 0, value: 'Proposition jamais publiée' };
  assert.equal((await activity(owner, oldAnswer)).status, 409);
  assert.equal((await activity(owner, { ...unpublished, prompt: 'Réutilisation' })).data.code, 'activity_id_conflict');
});
