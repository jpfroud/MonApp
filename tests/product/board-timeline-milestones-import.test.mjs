import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const timelinePath = id => `${boardPath(id)}/timeline-milestones`;

test('a pinned JSON import carries exactly fifty milestones into a private board and binds the receipt to that list', { timeout: 25_000 }, async t => {
  const database = await temporaryDatabase();
  const start = () => startServer(database.path, { secureCookies: false, staticDir: null });
  let app = await start();
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const [owner, reader] = await Promise.all([account(app.url, 'Noa Planification'), account(app.url, 'Mina Lecture')]);

  async function call(path, { actor = owner, method = 'GET', body, pin = actor.id, status = 200, code } = {}) {
    const response = await fetch(app.url + path, {
      method, signal: AbortSignal.timeout(5_000),
      headers: { Cookie: actor.cookie, ...(pin && { 'X-Canevif-Account': pin }),
        ...(method !== 'GET' && { Origin: app.url }), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, status, `${method} ${path}: ${data.code ?? ''}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (code) assert.equal(data.code, code);
    return data;
  }

  const { organization } = await call('/api/organizations', { method: 'POST', body: { name: 'Organisation de recette' }, status: 201 });
  const orgPath = `/api/organizations/${organization.id}`;
  const { space } = await call(`${orgPath}/spaces`, { method: 'POST', body: { name: 'Espace de recette' }, status: 201 });
  const { token } = await call(`${orgPath}/invites`, { method: 'POST', status: 201 });
  await call('/api/organization-invites/redeem', { actor: reader, method: 'POST', body: { token } });
  const { board: source } = await call('/api/boards', { method: 'POST', body: { name: 'Calendrier source', spaceId: space.id }, status: 201 });
  const sourcePath = boardPath(source.id);
  await call(`${sourcePath}/share`, { method: 'POST', body: { email: reader.email, role: 'viewer' } });
  const { draftScope } = await call(sourcePath);
  const before = { id: randomUUID(), date: '2027-12-31', title: 'Jalon de la version privée', color: 'neutral' };
  await call(timelinePath(source.id), { method: 'PUT', body: { expectedVersion: 0, draftScope, milestones: [before] } });
  const { version: historical } = await call(`${sourcePath}/versions`, { method: 'POST', body: { name: 'Gel avant mise à jour' }, status: 201 });

  const colors = ['teal', 'blue', 'amber', 'violet', 'red', 'neutral'];
  const milestones = Array.from({ length: 50 }, (_, index) => ({
    id: randomUUID(), date: new Date(Date.UTC(2028, 1, index + 1)).toISOString().slice(0, 10),
    title: `Jalon ${index + 1} · décision 🌿`, color: colors[index % colors.length],
  }));
  const sourceState = await call(timelinePath(source.id), { method: 'PUT', body: { expectedVersion: 1, draftScope, milestones } });
  assert.deepEqual(sourceState, { version: 2, milestones });
  assert.deepEqual(await call(timelinePath(source.id), { actor: reader }), sourceState);
  assert.deepEqual((await call(`${sourcePath}/versions/${historical.id}`)).timelineMilestones, [before]);

  const archive = {
    importId: randomUUID(), name: 'Calendrier importé',
    objects: [{ id: randomUUID(), type: 'sticky', x: 40, y: 60, w: 180, h: 100, text: 'Contenu de l’archive JSON' }],
    timelineMilestones: milestones,
  };
  const send = (body, options) => call('/api/boards/import', { method: 'POST', body, status: 201, ...options });
  const list = async () => (await call('/api/boards')).boards.map(board => board.id);
  const substituteFirst = fields => [{ ...milestones[0], ...fields }, ...milestones.slice(1)];
  await send(archive, { pin: null, status: 403, code: 'board_import_account_changed' });
  await send(archive, { actor: reader, pin: owner.id, status: 403, code: 'board_import_account_changed' });
  for (const invalid of [
    null, [...milestones, before], substituteFirst({ id: milestones[1].id }), substituteFirst({ id: 'jalon' }),
    substituteFirst({ date: '2027-02-29' }), substituteFirst({ title: 'Titre\nsur deux lignes' }),
    substituteFirst({ color: 'rose' }), substituteFirst({ version: 1 }),
  ]) {
    await send({ ...archive, timelineMilestones: invalid }, { status: 400, code: 'invalid_request' });
  }
  assert.deepEqual(await list(), [source.id]);

  const imported = await send(archive);
  const { board: copy } = imported;
  assert.notEqual(copy.id, source.id);
  assert.equal(copy.ownerId, owner.id);
  assert.equal(copy.role, 'owner');
  assert.equal(copy.organizationId, undefined);
  assert.equal(copy.spaceId, undefined);
  assert.deepEqual(await send(archive), imported);
  await send({ ...archive, timelineMilestones: substituteFirst({ title: 'Une autre liste' }) },
    { status: 409, code: 'board_import_request_changed' });
  assert.deepEqual(new Set(await list()), new Set([source.id, copy.id]));

  const snapshot = await call(boardPath(copy.id));
  assert.equal(snapshot.revision, 0);
  assert.deepEqual(snapshot.objects, archive.objects);
  assert.deepEqual(snapshot.members.map(member => member.userId), [owner.id]);
  await call(boardPath(copy.id), { actor: reader, status: 404, code: 'board_not_found' });
  await call(timelinePath(copy.id), { actor: reader, status: 404, code: 'board_not_found' });
  assert.deepEqual(await call(`${boardPath(copy.id)}/versions`), { versions: [], manage: true });
  await call(`${boardPath(copy.id)}/versions/${historical.id}`, { status: 404, code: 'version_not_found' });
  assert.deepEqual((await call(`${orgPath}/audit?affected=${copy.id}`)).events, []);
  assert.ok((await call(`${orgPath}/audit?affected=${source.id}`)).events.length > 0);

  await call(timelinePath(source.id), { method: 'PUT', body: { expectedVersion: 2, draftScope, milestones: [] } });
  await app.close();
  app = undefined;
  app = await start();
  assert.deepEqual(await send(archive), imported);
  assert.deepEqual(await call(timelinePath(copy.id)), { version: 1, milestones });
  assert.deepEqual(await call(timelinePath(source.id)), { version: 3, milestones: [] });
  assert.deepEqual((await call(`${sourcePath}/versions/${historical.id}`)).timelineMilestones, [before]);
  const db = new DatabaseSync(database.path, { readOnly: true });
  try { assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []); }
  finally { db.close(); }
});
