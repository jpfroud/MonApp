import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { account, connectBoard, outsideRoom, startServer, temporaryDatabase } from './support.mjs';

const level = (id, name, color) => ({ id, name, color, description: '', guidelineUrl: null });
const levelView = ({ id, name, color }) => ({ id, name, color });
const levels = [level('interne', 'Interne', 'blue'), level('unclassified', 'Usage limité', 'amber'), level('reserve', 'Réservé', 'red')];

function row(board, classification, status, analyzedAt = null, matchedRules = null, matchedObjects = null) {
  return { id: board.id, name: board.name, classification, analyzedAt, status, matchedRules, matchedObjects };
}

function assertRows(actual, expected) {
  assert.equal(actual.length, expected.length);
  assert.deepEqual(new Map(actual.map(item => [item.id, item])), new Map(expected.map(item => [item.id, item])));
}

async function waitForReport(read, ready) {
  const deadline = performance.now() + 8_000;
  while (performance.now() < deadline) {
    const report = await read();
    if (ready(report.rows)) return report;
    await wait(25);
  }
  assert.fail('Les résultats planifiés attendus ne sont pas apparus dans le rapport.');
}

test('organization discovery report projects fresh counts only for currently writable boards', { timeout: 35_000 }, async t => {
  const database = await temporaryDatabase();
  let now = Date.UTC(2026, 9, 13, 10, 20);
  let service;
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(live => live.close())); }
    finally {
      try { await service?.close(); }
      finally { await database.close(); }
    }
  });
  service = await startServer(database.path, {
    secureCookies: false, staticDir: null, discoveryScheduleOptions: { now: () => now, pollMilliseconds: 20 },
  });
  const [owner, collaborator, outsider] = await Promise.all(['Direction de recette', 'Éditeur de recette', 'Tiers de recette']
    .map(name => account(service.url, name)));

  async function call(actor, path, { method = 'GET', body, pin = actor?.id, status = 200, code } = {}) {
    const response = await fetch(service.url + path, {
      method, signal: AbortSignal.timeout(5_000), headers: {
        ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }),
        ...(method !== 'GET' && { Origin: service.url }), ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, status, `${method} ${path} ${data.code ?? ''}`);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    if (code) assert.equal(data.code, code);
    return data;
  }

  const { organization } = await call(owner, '/api/organizations', {
    method: 'POST', body: { name: 'Organisation de recette' }, status: 201,
  });
  const orgPath = `/api/organizations/${organization.id}`;
  const rulesPath = `${orgPath}/data-discovery`;
  const reportPath = `${rulesPath}/report`;
  const read = async (search = '') => {
    const value = await call(owner, reportPath + search);
    assert.deepEqual(Object.keys(value), ['report']);
    assert.deepEqual(Object.keys(value.report).sort(), ['levels', 'rows', 'scheduleEnabled']);
    return value.report;
  };
  const catalogPath = `${orgPath}/classification`;
  const { space } = await call(owner, `${orgPath}/spaces`, {
    method: 'POST', body: { name: 'Espace de recette' }, status: 201,
  });
  outsideRoom(database.path)(space);
  const { token } = await call(owner, `${orgPath}/invites`, { method: 'POST', status: 201 });
  await call(collaborator, '/api/organization-invites/redeem', { method: 'POST', body: { token } });
  await call(owner, `/api/spaces/${space.id}/members/${collaborator.id}`, { method: 'PUT', body: { role: 'editor' } });

  const { state: draft } = await call(owner, catalogPath, {
    method: 'PUT', body: { expectedVersion: 0, catalog: { defaultId: null, labels: levels } },
  });
  const { state: published } = await call(owner, `${catalogPath}/publish`, { method: 'POST', body: { expectedVersion: draft.version } });
  const catalogVersion = published.publishedVersion;
  const rules = [
    { id: 'signal-quartz', name: 'Source de règle synthétique', phrases: ['Accord Quartz'], objectTypes: ['sticky'] },
    { id: 'signal-basalte', name: 'Autre règle synthétique', phrases: ['Étude Basalte'], objectTypes: ['sticky'] },
  ];
  await call(owner, rulesPath, { method: 'PUT', body: { expectedVersion: 0, catalogVersion, rules } });

  const boardPath = board => `/api/boards/${board.id}`;
  const create = async (actor, name, spaceId = space.id) => (await call(actor, '/api/boards', {
    method: 'POST', body: { name, spaceId }, status: 201,
  })).board;
  const matching = await create(owner, 'Dossier Étoile actif');
  const empty = await create(owner, 'Dossier sans signal');
  const convertible = await create(collaborator, 'Tableau éditable temporairement');
  const personal = await create(owner, 'Dossier Étoile personnel', null);
  const share = role => call(collaborator, `${boardPath(convertible)}/share`, { method: 'POST', body: { email: owner.email, role } });
  await share('editor');
  const { board: hidden } = await call(collaborator, `${boardPath(convertible)}/duplicate`, {
    method: 'POST', body: { name: 'Dossier Étoile privé dans la même organisation' }, status: 201,
  });
  assert.equal(hidden.organizationId, organization.id);
  await call(owner, boardPath(hidden), { status: 404 });

  async function observe(board) {
    const live = connectBoard(service.url, board.id, owner.cookie);
    sockets.push(live);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    assert.ok(snapshot.draftScope);
    return { live, snapshot, scope: snapshot.draftScope };
  }
  const observedMatch = await observe(matching);
  const observedEmpty = await observe(empty);
  const observedConvertible = await observe(convertible);
  assert.equal(observedConvertible.snapshot.board.role, 'editor');

  async function classify(board, labelId, draftScope, expectedVersion = 0) {
    const { classification } = await call(owner, `${boardPath(board)}/classification`, {
      method: 'PUT', body: { expectedVersion, catalogVersion, labelId, draftScope },
    });
    return classification;
  }
  const matchingClassification = await classify(matching, levels[0].id, observedMatch.scope);
  await classify(convertible, levels[1].id, observedConvertible.scope);

  async function commit({ live, scope }, operation) {
    const op = { id: randomUUID(), ...operation };
    live.send({ type: 'op', op, draftScope: scope });
    const event = await live.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(event.type, 'op', event.code);
    return event.revision;
  }
  const note = text => ({ id: randomUUID(), type: 'sticky', text, x: 40, y: 50, w: 180, h: 90 });
  const match = note('ACCORD QUARTZ et ETUDE BASALTE. Texte privé de recette.');
  const matchRevision = await commit(observedMatch, { kind: 'create', object: match });
  await commit(observedEmpty, { kind: 'create', object: note('Observations sans signal configuré.') });

  await call(owner, reportPath, { pin: null, status: 403, code: 'discovery_account_changed' });
  await call(owner, reportPath, { pin: collaborator.id, status: 403, code: 'discovery_account_changed' });
  await call(collaborator, reportPath, { status: 403 });
  await call(outsider, reportPath, { status: 404 });
  await call(null, reportPath, { status: 401 });
  for (const invalid of ['?status=done', '?status=current&status=current', '?matches=yes', '?q=a&q=b',
    '?level=%21', '?extra=x', `?q=${'a'.repeat(81)}`]) {
    await call(owner, reportPath + invalid, { status: 400, code: 'invalid_request' });
  }

  const pendingMatch = row(matching, levelView(levels[0]), 'pending');
  const pendingEmpty = row(empty, null, 'pending');
  const pendingConvertible = row(convertible, levelView(levels[1]), 'pending');
  const pending = await read('?status=pending');
  assert.equal(pending.scheduleEnabled, false);
  assert.deepEqual(pending.levels, levels.map(levelView));
  assertRows(pending.rows, [pendingMatch, pendingEmpty, pendingConvertible]);
  assert.deepEqual((await read('?matches=none')).rows, []);
  assertRows((await read('?q=eTOILE')).rows, [pendingMatch]);
  assertRows((await read('?level=~unclassified')).rows, [pendingEmpty]);
  assertRows((await read('?level=unclassified')).rows, [pendingConvertible]);
  assert.deepEqual((await read(`?q=${encodeURIComponent(hidden.name)}`)).rows, []);

  const { schedule } = await call(owner, `${rulesPath}/schedule`, { method: 'PUT', body: { expectedVersion: 0, enabled: true } });
  const checkedAt = new Date(now).toISOString();
  const fresh = await waitForReport(read, rows => rows.length === 3 && rows.every(value => value.status === 'current'));
  assert.equal(fresh.scheduleEnabled, true);
  const freshMatch = row(matching, levelView(levels[0]), 'current', checkedAt, 2, 1);
  const freshEmpty = row(empty, null, 'current', checkedAt, 0, 0);
  const freshConvertible = row(convertible, levelView(levels[1]), 'current', checkedAt, 0, 0);
  assertRows(fresh.rows, [freshMatch, freshEmpty, freshConvertible]);
  assertRows((await read('?status=current&matches=present&level=interne&q=eTOILE')).rows, [freshMatch]);
  assertRows((await read('?status=current&matches=none')).rows, [freshEmpty, freshConvertible]);
  const exposed = JSON.stringify(fresh);
  for (const privateValue of [hidden.id, hidden.name, personal.id, personal.name, match.id, match.text,
    ...rules.flatMap(rule => [rule.id, rule.name, ...rule.phrases])]) {
    assert.ok(!exposed.includes(privateValue));
  }
  assert.equal((await call(owner, boardPath(matching))).revision, matchRevision);

  await classify(matching, levels[2].id, observedMatch.scope, matchingClassification.version);
  const reclassified = { ...freshMatch, classification: levelView(levels[2]) };
  assertRows((await read('?level=reserve')).rows, [reclassified]);
  await commit(observedMatch, { kind: 'update', objectId: match.id, patch: { text: 'Signal supprimé du tableau.' } });
  const staleMatch = row(matching, levelView(levels[2]), 'stale', checkedAt);
  assertRows((await read('?status=stale')).rows, [staleMatch]);
  assert.deepEqual((await read('?matches=present')).rows, []);
  assertRows((await read('?matches=none')).rows, [freshEmpty, freshConvertible]);

  await share('viewer');
  const demoted = await observedConvertible.live.next(message => message.type === 'snapshot' && message.board?.role === 'viewer');
  assert.ok(!demoted.draftScope);
  await call(owner, `${boardPath(empty)}/archive`, { method: 'POST' });
  assertRows((await read()).rows, [staleMatch]);
  assert.deepEqual((await read('?level=unclassified')).rows, []);
  assert.deepEqual((await read('?level=~unclassified')).rows, []);

  now += schedule.intervalMinutes * 60_000 + 1;
  const recheckedAt = new Date(now).toISOString();
  const refreshed = await waitForReport(read, rows => rows.some(value => value.analyzedAt === recheckedAt));
  assertRows(refreshed.rows, [row(matching, levelView(levels[2]), 'current', recheckedAt, 0, 0)]);
});
