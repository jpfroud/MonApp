import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { createNoteKeywordExecutor } from '../../server/note-keyword-executor.mjs';
import { planNoteKeywordClusters } from '../../server/note-keyword-cluster-layout.mjs';

const sticky = (id, text, fields = {}) => ({ id, type: 'sticky', x: 10, y: 12, w: 110, h: 80, text, ...fields });
const notes = [sticky('first', 'RÉSEAU et délai'), sticky('second', 'réseau et seuil')];
const unavailable = { status: 503, code: 'note_keyword_cluster_unavailable' };
const invalid = { status: 400, code: 'invalid_request' };

function makeExecutor(t) {
  const executor = createNoteKeywordExecutor();
  t.after(() => executor.close());
  return executor;
}

test('worker matches the exact lexical plan, keeps root guards and excludes unrelated note data', async t => {
  const executor = makeExecutor(t);
  const postMessage = Worker.prototype.postMessage;
  const messages = [];
  t.mock.method(Worker.prototype, 'postMessage', function (message) {
    messages.push({ message, threadId: this.threadId });
    return postMessage.call(this, message);
  });
  const requestId = 'keyword-executor-proof';
  const enriched = [{ ...notes[0], tags: ['Interne'], color: '#01ab33', userId: 'synthetic-unrelated', imageAlt: 'pas de projection' }, notes[1]];
  assert.deepEqual(await executor.plan(enriched, { requestId }), planNoteKeywordClusters(notes, { requestId }));
  assert.deepEqual(messages[0].message, { type: 'keyword-plan', id: 1, requestId, notes });

  const badGroup = { ...notes[0], groupId: 'another-group' };
  const nested = { ...notes[0], frameParentId: 'another-frame' };
  await assert.rejects(executor.plan([badGroup, notes[1]], { requestId }), invalid);
  const fromArea = await executor.plan([nested, notes[1]], { requestId });
  assert.equal(fromArea.notes.find(({ id }) => id === nested.id).before.parentId, nested.frameParentId);
  assert.equal(messages[1].message.notes[0].groupId, badGroup.groupId);
  assert.equal(messages[2].message.notes[0].frameParentId, nested.frameParentId);
  await assert.rejects(executor.plan([{ ...notes[0], locked: true }, notes[1]], { requestId }),
    { status: 409, code: 'object_locked', message: 'Un objet de la sélection est verrouillé.' });
  await assert.rejects(executor.plan([notes[0], notes[0]], { requestId }), invalid);
  await assert.rejects(executor.plan([sticky('oversize', 'x'.repeat(8193)), notes[1]], { requestId }), invalid);
  assert.equal(messages.length, 5);
  assert.equal(new Set(messages.map(item => item.threadId)).size, 1);
});

test('limits the waiting queue, releases canceled entries and waits for exit before replacing an active worker', async t => {
  const executor = makeExecutor(t);
  const postMessage = Worker.prototype.postMessage;
  const calls = [];
  t.mock.method(Worker.prototype, 'postMessage', function (message) {
    calls.push({ worker: this, requestId: message.requestId, priorThreadId: calls[0]?.worker.threadId });
    if (message.requestId !== 'active-abort') return postMessage.call(this, message);
  });
  const first = new AbortController();
  const waitingAbort = new AbortController();
  const activeReason = new Error('Arrêt de la demande active');
  const waitingReason = new Error('Arrêt d’une demande en attente');
  const active = assert.rejects(executor.plan(notes, { requestId: 'active-abort' }, { signal: first.signal }), error => error === activeReason);
  const removed = assert.rejects(executor.plan(notes, { requestId: 'waiting-abort' }, { signal: waitingAbort.signal }), error => error === waitingReason);
  const queued = executor.plan(notes, { requestId: 'waiting-valid' });
  await assert.rejects(executor.plan(notes, { requestId: 'overflow' }), { status: 503, code: 'note_keyword_cluster_busy' });
  assert.deepEqual(calls.map(call => call.requestId), ['active-abort']);
  waitingAbort.abort(waitingReason);
  await removed;
  const admitted = executor.plan(notes, { requestId: 'admitted-after-cancel' });
  first.abort(activeReason);
  await active;
  assert.equal(calls[0].worker.threadId, -1);
  assert.deepEqual(await queued, planNoteKeywordClusters(notes, { requestId: 'waiting-valid' }));
  assert.deepEqual(await admitted, planNoteKeywordClusters(notes, { requestId: 'admitted-after-cancel' }));
  assert.deepEqual(calls.map(({ requestId }) => requestId), ['active-abort', 'waiting-valid', 'admitted-after-cancel']);
  assert.equal(calls[1].priorThreadId, -1);
  assert.equal(calls[1].worker, calls[2].worker);

  const failedDuringClose = assert.rejects(executor.plan(notes, { requestId: 'close-active' }), unavailable);
  const waitingDuringClose = assert.rejects(executor.plan(notes, { requestId: 'close-waiting' }), unavailable);
  const closing = executor.close();
  assert.equal(executor.close(), closing);
  await Promise.all([failedDuringClose, waitingDuringClose, closing]);
  await assert.rejects(executor.plan(notes, { requestId: 'closed' }), unavailable);
  assert.equal(calls[1].worker.threadId, -1);
  assert.equal(calls.some(call => call.requestId === 'close-waiting'), false);
});

test('the five-second deadline includes queueing and permits a clean next analysis', { timeout: 12_000 }, async t => {
  const executor = makeExecutor(t);
  const postMessage = Worker.prototype.postMessage;
  const calls = [];
  t.mock.method(Worker.prototype, 'postMessage', function (message) {
    calls.push({ requestId: message.requestId, worker: this });
    if (message.requestId === 'normal-after-timeout') return postMessage.call(this, message);
  });
  const started = performance.now();
  const running = assert.rejects(executor.plan(notes, { requestId: 'deadline-active' }), unavailable);
  const waiting = assert.rejects(executor.plan(notes, { requestId: 'deadline-waiting' }), unavailable);
  const other = assert.rejects(executor.plan(notes, { requestId: 'deadline-other' }), unavailable);
  await Promise.all([running, waiting, other]);
  assert.ok(performance.now() - started >= 4_900);
  assert.equal(calls[0].requestId, 'deadline-active');
  const expiredWorkers = new Set(calls.map(({ worker }) => worker));
  assert.ok([...expiredWorkers].every(worker => worker.threadId === -1));
  const result = await executor.plan(notes, { requestId: 'normal-after-timeout' });
  assert.equal(result.groups[0].keyword, 'réseau');
  assert.equal(expiredWorkers.has(calls.at(-1).worker), false);
});

test('a queued job rechecks its admission before delivering note content to the worker', async t => {
  const executor = makeExecutor(t);
  const send = Worker.prototype.postMessage;
  const dispatched = [];
  t.mock.method(Worker.prototype, 'postMessage', function (message) {
    dispatched.push(message.requestId);
    return send.call(this, message);
  });
  const revoked = new Error('Droit de lecture révoqué');
  let authorized = true;
  const active = executor.plan(notes, { requestId: 'original-analysis' });
  const rejected = assert.rejects(executor.plan(notes, { requestId: 'denied-before-dispatch' }, {
    beforeDispatch() { if (!authorized) throw revoked; },
  }), error => error === revoked);
  const after = executor.plan(notes, { requestId: 'next-analysis' });
  authorized = false;

  await Promise.all([active, rejected, after]);
  assert.deepEqual(dispatched, ['original-analysis', 'next-analysis']);
});
