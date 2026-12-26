import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const interval = 45 * 60_000;
const label = (id, name, color) => ({ id, name, color, description: '', guidelineUrl: null });
const base = { ...label('interne', 'Interne', 'blue'), restrictReplication: true };
const high = label('reserve', 'Réservé', 'red');
const protectedHigh = { ...high, restrictReplication: true };
const descriptor = ({ id, name }) => ({ id, name });
const automationOff = { version: 0, publishedVersion: 0, enabled: false, draftEnabled: null };

async function waitForReport(read, time) {
  const checkedAt = new Date(time).toISOString();
  const deadline = performance.now() + 8_000;
  while (performance.now() < deadline) {
    const { scheduled } = await read();
    if (scheduled?.checkedAt === checkedAt) return scheduled;
    await wait(25);
  }
  assert.fail(`Aucun rapport enregistré à la date simulée ${checkedAt}.`);
}

test('automation publishes through impact review, preserves replication restrictions and respects the manual text basis', { timeout: 50_000 }, async t => {
  const database = await temporaryDatabase();
  let now = Date.UTC(2026, 8, 16, 12);
  let app;
  let live;
  t.after(async () => {
    try { await live?.close(); }
    finally {
      try { await app?.close(); }
      finally { await database.close(); }
    }
  });
  app = await startServer(database.path, { staticDir: null, secureCookies: false,
    discoveryScheduleOptions: { now: () => now, pollMilliseconds: 20 } });
  const [owner, editor] = await Promise.all([
    account(app.url, 'Responsable de recette automatique'), account(app.url, 'Éditeur de recette automatique'),
  ]);

  function send(actor, path, { method = 'GET', pin = actor.id, headers, body } = {}) {
    return fetch(app.url + path, { method, signal: AbortSignal.timeout(5_000),
      headers: { Cookie: actor.cookie, ...(pin && { 'X-Canevif-Account': pin }), ...(method !== 'GET' && { Origin: app.url }),
        ...headers }, body });
  }
  async function call(actor, path, { method = 'GET', pin, scope, data, status = 200, code } = {}) {
    const response = await send(actor, path, { method, pin,
      headers: { ...(scope && { 'X-Canevif-Draft-Scope': scope }), ...(data !== undefined && { 'Content-Type': 'application/json' }) },
      body: data === undefined ? undefined : JSON.stringify(data) });
    const result = await response.json();
    assert.equal(response.status, status, `${method} ${path} ${result.code ?? ''}`);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    if (code) assert.equal(result.code, code);
    return result;
  }

  const { organization } = await call(owner, '/api/organizations', {
    method: 'POST', data: { name: 'Organisation de classification automatique' }, status: 201,
  });
  const orgPath = `/api/organizations/${organization.id}`;
  const catalogPath = `${orgPath}/classification`;
  const automationPath = `${catalogPath}/automation`;
  const rulesPath = `${orgPath}/data-discovery`;
  const schedulePath = `${rulesPath}/schedule`;
  const { space } = await call(owner, `${orgPath}/spaces`, { method: 'POST', data: { name: 'Espace de recette' }, status: 201 });
  const { token } = await call(owner, `${orgPath}/invites`, { method: 'POST', status: 201 });
  await call(editor, '/api/organization-invites/redeem', { method: 'POST', data: { token } });
  await call(owner, `/api/spaces/${space.id}/members/${editor.id}`, { method: 'PUT', data: { role: 'editor' } });

  const { state: catalogDraft } = await call(owner, catalogPath, {
    method: 'PUT', data: { expectedVersion: 0, catalog: { defaultId: base.id, labels: [base, high] } },
  });
  const { state: catalog } = await call(owner, `${catalogPath}/publish`, {
    method: 'POST', data: { expectedVersion: catalogDraft.version },
  });
  const catalogVersion = catalog.publishedVersion;
  const phrase = 'Accord Quartz';
  const rule = { id: 'regle-privee', name: 'Intitulé privé de recette', phrases: [phrase], objectTypes: ['sticky'], minimumLabelId: high.id };
  const { discovery } = await call(owner, rulesPath, { method: 'PUT', data: { expectedVersion: 0, catalogVersion, rules: [rule] } });
  const { board } = await call(owner, '/api/boards', { method: 'POST', data: { name: 'Tableau classifié', spaceId: space.id }, status: 201 });
  const boardPath = `/api/boards/${board.id}`;
  const reportPath = `${boardPath}/data-discovery`;
  const classificationPath = `${boardPath}/classification`;
  const readClassification = async () => (await call(editor, classificationPath)).classification;
  const { draftScope: ownerScope } = await call(owner, boardPath);
  assert.ok(ownerScope);
  const readReport = () => call(owner, reportPath, { scope: ownerScope });
  const automation = () => call(owner, automationPath);
  const saveDraft = (actor, expectedVersion, status = 200, code) =>
    call(actor, automationPath, { method: 'PUT', data: { expectedVersion, enabled: true }, status, code });
  const impact = expectedVersion => call(owner, `${catalogPath}/automation-impact?version=${expectedVersion}`);
  const audit = async () => (await call(owner, `${orgPath}/audit?type=board.classification.automatic_changed&affected=${board.id}`)).events;

  live = connectBoard(app.url, board.id, editor.cookie);
  const classifications = [];
  live.socket.on('message', bytes => {
    const message = JSON.parse(bytes.toString());
    if (message.type === 'board-classification-changed') classifications.push(message);
  });
  await live.open;
  const opened = await live.next(message => message.type === 'snapshot');
  const editorScope = opened.draftScope;
  assert.ok(editorScope && editorScope !== ownerScope);
  assert.equal(opened.board.role, 'editor');
  assert.deepEqual(opened.board.classification, base);
  async function commit(operation) {
    const op = { id: randomUUID(), ...operation };
    live.send({ type: 'op', draftScope: editorScope, op });
    const accepted = await live.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(accepted.type, 'op', accepted.code);
    return accepted.revision;
  }
  async function expectClassifications(...labels) {
    const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
    live.socket.ping();
    await pong;
    assert.deepEqual(classifications, labels.map(label => ({ type: 'board-classification-changed', label })));
  }

  const originalText = 'ACCORD QUARTZ, détail synthétique privé';
  const note = { id: randomUUID(), type: 'sticky', x: 40, y: 50, w: 180, h: 90, text: originalText };
  const originalRevision = await commit({ kind: 'create', object: note });
  const bytes = Buffer.from('Pièce jointe synthétique pour la recette.\n');
  const attachmentPath = `${boardPath}/attachments/${randomUUID()}`;
  const uploaded = await send(owner, attachmentPath, { method: 'PUT', body: bytes, headers: {
    'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length),
    'X-Canevif-File-Name': 'recette.txt', 'X-Canevif-Draft-Scope': ownerScope,
  } });
  assert.equal(uploaded.status, 201);
  await uploaded.json();
  assert.equal((await send(editor, attachmentPath, { method: 'HEAD' })).status, 403);
  const originalClassification = await readClassification();
  assert.equal(originalClassification.labelId, base.id);
  assert.ok(!Object.hasOwn(originalClassification, 'automatic'));
  assert.deepEqual(await readReport(), { scheduled: null });

  assert.deepEqual(await automation(), { automation: automationOff });
  await call(owner, automationPath, { pin: null, status: 403, code: 'classification_account_changed' });
  await saveDraft(owner, 0, 409, 'automation_schedule_required');
  const { schedule } = await call(owner, schedulePath, { method: 'PUT', data: { expectedVersion: 0, enabled: true } });
  const first = await waitForReport(readReport, now);
  assert.equal(first.boardRevision, originalRevision);
  assert.equal(first.current, true);
  assert.equal(first.result.suggestion.id, high.id);
  assert.deepEqual(await readClassification(), originalClassification);
  await expectClassifications();

  const { automation: firstDraft } = await saveDraft(owner, 0);
  assert.deepEqual(firstDraft, { ...automationOff, version: 1, draftEnabled: true });
  const denied = await call(editor, automationPath, { status: 403 });
  await saveDraft(editor, firstDraft.version, 403);
  await call(editor, automationPath, { method: 'DELETE', data: { expectedVersion: firstDraft.version }, status: 403 });
  assert.ok(!Object.hasOwn(denied, 'automation'));
  await call(editor, `${catalogPath}/automation-impact?version=${firstDraft.version}`, { status: 403 });
  assert.deepEqual(await readClassification(), originalClassification);
  await expectClassifications();
  const { automation: discarded } = await call(owner, automationPath, { method: 'DELETE', data: { expectedVersion: firstDraft.version } });
  assert.deepEqual(discarded, { ...automationOff, version: 2 });
  const { automation: staged } = await saveDraft(owner, discarded.version);
  assert.deepEqual(await automation(), { automation: staged });
  const { impact: review } = await impact(staged.version);
  assert.deepEqual(review, { version: staged.version, catalogVersion, discoveryVersion: discovery.version,
    scheduleVersion: schedule.version, scheduleEnabled: true, draftEnabled: true,
    total: 1, current: 1, promotions: 1, demotions: 0, unchanged: 0, pending: 0 });
  const publication = { expectedVersion: review.version, catalogVersion: review.catalogVersion,
    discoveryVersion: review.discoveryVersion, scheduleVersion: review.scheduleVersion };
  await call(editor, automationPath, { method: 'POST', data: publication, status: 403 });
  await call(owner, automationPath, { method: 'POST', data: { ...publication, catalogVersion: catalogVersion + 1 },
    status: 409, code: 'automation_changed' });
  assert.deepEqual(await readClassification(), originalClassification);

  now++;
  const { automation: published } = await call(owner, automationPath, { method: 'POST', data: publication });
  assert.deepEqual(published, { version: staged.version + 1, publishedVersion: 1, enabled: true, draftEnabled: null });
  const promotedReport = await waitForReport(readReport, now);
  assert.equal(promotedReport.boardRevision, originalRevision);
  assert.equal(promotedReport.current, false);
  await expectClassifications(protectedHigh);
  const promoted = await readClassification();
  assert.equal(promoted.labelId, high.id);
  assert.deepEqual(promoted.automatic, { baseLabelId: base.id, restrictReplication: true });
  const open = await call(editor, boardPath);
  assert.deepEqual(open.board.classification, protectedHigh);
  assert.equal(open.revision, originalRevision);
  const library = await call(editor, '/api/boards');
  assert.deepEqual(library.boards.find(item => item.id === board.id).classification, protectedHigh);
  const refusedFile = await call(editor, attachmentPath, { status: 403, code: 'board_replication_restricted' });
  assert.ok(!Object.hasOwn(refusedFile, 'file'));
  const permitted = await send(owner, attachmentPath);
  assert.equal(permitted.status, 200);
  assert.deepEqual(Buffer.from(await permitted.arrayBuffer()), bytes);
  assert.deepEqual((await audit()).map(event => [event.actorId, event.classification]), [
    ['system', { previous: descriptor(base), label: descriptor(high), reason: null }],
  ]);

  const assign = (actor, scope, labelId, reason, status, code) => call(actor, classificationPath, {
    method: 'PUT', data: { draftScope: scope, expectedVersion: promoted.version, catalogVersion, labelId, reason }, status, code,
  });
  await assign(editor, editorScope, high.id, 'Demande de classement manuel', 403, 'classification_replication_protected');
  assert.deepEqual(await readClassification(), promoted);
  await expectClassifications(protectedHigh);
  await assign(owner, ownerScope, base.id, undefined, 400, 'classification_reason_required');
  const reason = 'Revue manuelle maintenant le classement de départ';
  const { classification: overridden } = await assign(owner, ownerScope, base.id, reason, 200);
  assert.equal(overridden.labelId, base.id);
  assert.equal(overridden.version, promoted.version + 1);
  assert.ok(!Object.hasOwn(overridden, 'automatic'));
  await expectClassifications(protectedHigh, base);

  const movedRevision = await commit({ kind: 'update', objectId: note.id, patch: { x: 160 } });
  assert.equal((await readReport()).scheduled.current, false);
  now += interval + 1;
  const moved = await waitForReport(readReport, now);
  assert.equal(moved.boardRevision, movedRevision);
  assert.equal(moved.current, true);
  assert.equal(moved.result.suggestion.id, high.id);
  assert.deepEqual(await readClassification(), overridden);
  await expectClassifications(protectedHigh, base);
  assert.equal((await audit()).length, 1);

  const editedRevision = await commit({ kind: 'update', objectId: note.id, patch: { text: 'ACCORD QUARTZ, nouveau détail' } });
  now += interval + 1;
  const edited = await waitForReport(readReport, now);
  assert.equal(edited.boardRevision, editedRevision);
  assert.equal(edited.current, false);
  assert.equal(edited.result.suggestion.id, high.id);
  assert.deepEqual((await readClassification()).automatic, { baseLabelId: base.id, restrictReplication: true });
  await expectClassifications(protectedHigh, base, protectedHigh);

  const removedRevision = await commit({ kind: 'delete', objectId: note.id });
  now += interval + 1;
  const removed = await waitForReport(readReport, now);
  assert.equal(removed.boardRevision, removedRevision);
  assert.equal(removed.current, false);
  assert.deepEqual(removed.result, { version: discovery.version, matchedRules: 0, matchedObjects: 0 });
  await expectClassifications(protectedHigh, base, protectedHigh, base);
  const closed = await readClassification();
  assert.equal(closed.labelId, base.id);
  assert.ok(!Object.hasOwn(closed, 'automatic'));
  const finalBoard = await call(editor, boardPath);
  assert.equal(finalBoard.revision, removedRevision);
  assert.deepEqual(finalBoard.objects, []);
  assert.deepEqual(finalBoard.board.classification, base);
  const events = await audit();
  assert.deepEqual((await call(owner, `${orgPath}/audit?type=board.classification.automatic_changed&affected=${space.id}`)).events, events);
  assert.deepEqual(events.map(event => [event.actorId, event.classification]), [
    ['system', { previous: descriptor(high), label: descriptor(base), reason: null }],
    ['system', { previous: descriptor(base), label: descriptor(high), reason: null }],
    ['system', { previous: descriptor(base), label: descriptor(high), reason: null }],
  ]);
  const projections = JSON.stringify([review, classifications, first, promotedReport, moved, edited, removed, events]);
  for (const privateValue of [rule.id, rule.name, phrase, note.id, originalText]) assert.ok(!projections.includes(privateValue));
});
