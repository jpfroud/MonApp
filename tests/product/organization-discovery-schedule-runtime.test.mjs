import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const intervalMinutes = 45;
const intervalMs = intervalMinutes * 60_000;
const scheduleState = (version, enabled) => ({ schedule: { version, enabled, intervalMinutes } });

async function waitForAnalysis(read, checkedAt) {
  const deadline = performance.now() + 8_000;
  while (performance.now() < deadline) {
    const { scheduled } = await read();
    if (scheduled?.checkedAt === checkedAt) return scheduled;
    await wait(25);
  }
  assert.fail(`L’analyse planifiée ne s’est pas achevée à la date simulée ${checkedAt}.`);
}

test('scheduled discovery records a private read-only report and persists it until disabled', { timeout: 30_000 }, async t => {
  const database = await temporaryDatabase();
  let now = Date.UTC(2026, 8, 16, 11, 59);
  const launch = () => startServer(database.path, {
    secureCookies: false, staticDir: null, discoveryScheduleOptions: { now: () => now, pollMilliseconds: 20 },
  });
  let service;
  let live;
  t.after(async () => {
    try { await live?.close(); }
    finally {
      try { await service?.close(); }
      finally { await database.close(); }
    }
  });
  service = await launch();
  const [owner, editor] = await Promise.all([
    account(service.url, 'Responsable de recette'), account(service.url, 'Éditeur de recette'),
  ]);

  async function call(actor, path, { method = 'GET', body, pin = actor.id, scope, status = 200, code } = {}) {
    const response = await fetch(service.url + path, {
      method, signal: AbortSignal.timeout(5_000),
      headers: { Cookie: actor.cookie, ...(pin && { 'X-Canevif-Account': pin }), ...(scope && { 'X-Canevif-Draft-Scope': scope }),
        ...(method !== 'GET' && { Origin: service.url }), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, status, `${method} ${path} ${data.code ?? ''}`);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    if (code) assert.equal(data.code, code);
    return data;
  }

  const { organization } = await call(owner, '/api/organizations', {
    method: 'POST', body: { name: 'Organisation de la recette planifiée' }, status: 201,
  });
  const orgPath = `/api/organizations/${organization.id}`;
  const rulesPath = `${orgPath}/data-discovery`;
  const schedulePath = `${rulesPath}/schedule`;
  const catalogPath = `${orgPath}/classification`;
  const { space } = await call(owner, `${orgPath}/spaces`, {
    method: 'POST', body: { name: 'Espace des analyses' }, status: 201,
  });
  const { token } = await call(owner, `${orgPath}/invites`, { method: 'POST', status: 201 });
  await call(editor, '/api/organization-invites/redeem', { method: 'POST', body: { token } });
  await call(owner, `/api/spaces/${space.id}/members/${editor.id}`, { method: 'PUT', body: { role: 'editor' } });

  const low = { id: 'interne', name: 'Interne', description: '', color: 'blue', guidelineUrl: null };
  const high = { id: 'reserve', name: 'Réservé', description: '', color: 'red', guidelineUrl: null };
  const { state: draft } = await call(owner, catalogPath, {
    method: 'PUT', body: { expectedVersion: 0, catalog: { defaultId: low.id, labels: [low, high] } },
  });
  const { state: published } = await call(owner, `${catalogPath}/publish`, { method: 'POST', body: { expectedVersion: draft.version } });
  const catalogVersion = published.publishedVersion;
  const phrase = 'Accord Quartz';
  const rule = { id: 'signal-interne', name: 'Intitulé de règle confidentiel', phrases: [phrase],
    objectTypes: ['sticky'], minimumLabelId: high.id };
  const { discovery } = await call(owner, rulesPath, {
    method: 'PUT', body: { expectedVersion: 0, catalogVersion, rules: [rule] },
  });
  assert.deepEqual(discovery, { version: 1, rules: [rule] });
  const { board } = await call(owner, '/api/boards', {
    method: 'POST', body: { name: 'Tableau de la recette planifiée', spaceId: space.id }, status: 201,
  });
  const boardPath = `/api/boards/${board.id}`;
  const reportPath = `${boardPath}/data-discovery`;
  const { draftScope: ownerScope } = await call(owner, boardPath);
  const { draftScope: editorScope } = await call(editor, boardPath);
  assert.ok(ownerScope && editorScope);
  const read = () => call(owner, reportPath, { scope: ownerScope });
  const setSchedule = (actor, expectedVersion, enabled, outcome) => call(actor, schedulePath, {
    method: 'PUT', body: { expectedVersion, enabled }, ...outcome,
  });
  assert.deepEqual(await call(owner, schedulePath), scheduleState(0, false));
  assert.deepEqual(await read(), { scheduled: null });
  await call(owner, schedulePath, { pin: null, status: 403 });
  await call(owner, reportPath, { pin: editor.id, scope: ownerScope, status: 403 });
  await call(owner, reportPath, { status: 400, code: 'invalid_request' });
  await call(owner, reportPath, { scope: randomUUID(), status: 403, code: 'write_scope_changed' });
  await call(editor, schedulePath, { status: 403 });
  await setSchedule(editor, 0, true, { status: 403 });

  live = connectBoard(service.url, board.id, editor.cookie);
  await live.open;
  assert.equal((await live.next(message => message.type === 'snapshot')).draftScope, editorScope);
  async function commit(operation) {
    const op = { id: randomUUID(), ...operation };
    live.send({ type: 'op', draftScope: editorScope, op });
    const confirmed = await live.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(confirmed.type, 'op', confirmed.code);
    return confirmed.revision;
  }
  const note = { id: randomUUID(), type: 'sticky', x: 40, y: 50, w: 180, h: 90,
    text: 'ACCORD QUARTZ détail synthétique réservé' };
  const firstRevision = await commit({ kind: 'create', object: note });
  const classification = await call(owner, `${boardPath}/classification`);
  const firstBoard = await call(owner, boardPath);
  assert.equal(classification.classification.labelId, low.id);
  assert.equal(firstBoard.revision, firstRevision);
  assert.deepEqual(await read(), { scheduled: null });

  assert.deepEqual(await setSchedule(owner, 0, true), scheduleState(1, true));
  await setSchedule(owner, 0, false, { status: 409, code: 'discovery_schedule_changed' });
  assert.deepEqual(await call(owner, schedulePath), scheduleState(1, true));
  const firstCheckedAt = new Date(now).toISOString();
  const report = await waitForAnalysis(read, firstCheckedAt);
  const matched = { version: discovery.version, matchedRules: 1, matchedObjects: 1,
    suggestion: { id: high.id, name: high.name, color: high.color, rank: 2, currentRank: 1, catalogVersion, boardRevision: firstRevision } };
  assert.deepEqual(report, { checkedAt: firstCheckedAt, boardRevision: firstRevision, catalogVersion, current: true, result: matched });
  const denied = await call(editor, reportPath, { scope: editorScope, status: 403 });
  const exposed = JSON.stringify({ report, denied });
  for (const value of [note.id, note.text, rule.id, rule.name, phrase]) {
    assert.ok(!exposed.includes(value));
  }
  assert.deepEqual(await call(owner, `${boardPath}/classification`), classification);
  assert.deepEqual(await call(owner, boardPath), firstBoard);

  const latestRevision = await commit({ kind: 'update', objectId: note.id, patch: { text: 'Aucune correspondance désormais' } });
  assert.ok(latestRevision > firstRevision);
  const stale = { ...report, current: false };
  assert.deepEqual(await read(), { scheduled: stale });
  await live.close();
  live = undefined;
  await service.close();
  service = await launch();
  assert.deepEqual(await call(owner, schedulePath), scheduleState(1, true));
  assert.deepEqual(await read(), { scheduled: stale });

  now += intervalMs + 1;
  const secondCheckedAt = new Date(now).toISOString();
  assert.deepEqual(await waitForAnalysis(read, secondCheckedAt), {
    checkedAt: secondCheckedAt, boardRevision: latestRevision, catalogVersion, current: true,
    result: { version: discovery.version, matchedRules: 0, matchedObjects: 0 },
  });
  assert.equal((await call(owner, boardPath)).revision, latestRevision);
  assert.deepEqual(await call(owner, `${boardPath}/classification`), classification);

  assert.deepEqual(await setSchedule(owner, 1, false), scheduleState(2, false));
  assert.deepEqual(await read(), { scheduled: null });
  await service.close();
  service = await launch();
  assert.deepEqual(await call(owner, schedulePath), scheduleState(2, false));
  assert.deepEqual(await read(), { scheduled: null });
});
