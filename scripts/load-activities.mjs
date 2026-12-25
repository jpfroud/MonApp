import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import { account, request, temporaryDatabase } from '../tests/product/support.mjs';

const { values } = parseArgs({ options: {
  clients: { type: 'string', default: '120' },
  report: { type: 'string', default: `.local/recette-charge-activites-${randomUUID().slice(0, 8)}.json` },
} });
const clients = Number(values.clients);
if (!Number.isSafeInteger(clients) || clients < 2 || clients > 300) throw new Error('Le nombre de clients doit être un entier de 2 à 300.');
const output = resolve(values.report);
const round = value => Math.round(value * 10) / 10;
const sha256 = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function within(promise, label, milliseconds = 15_000) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Délai dépassé pour ${label}.`)), milliseconds);
  })]).finally(() => clearTimeout(timer));
}

async function isolatedServer(dbPath) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^CANEVIF_/iu.test(key)));
  const worker = new Worker(new URL('./load-server.mjs', import.meta.url), { workerData: { dbPath }, env });
  const exited = once(worker, 'exit').then(([code]) => code);
  void exited.catch(() => {});
  try {
    const [url] = await within(Promise.race([once(worker, 'message'), exited.then(code => {
      throw new Error(`Fin du serveur avant écoute (${code}).`);
    })]), 'le serveur de recette');
    assert.match(url, /^http:\/\/127\.0\.0\.1:[1-9]\d*$/u);
    return {
      url,
      async close() {
        if (worker.threadId !== -1) worker.postMessage('close');
        try { assert.equal(await within(exited, 'l’arrêt du serveur'), 0, 'Fin anormale du serveur.'); }
        catch (error) { await worker.terminate(); throw error; }
      },
    };
  } catch (error) { await worker.terminate(); throw error; }
}

async function fixture(url) {
  const owner = await account(url, 'Responsable de la recette');
  const created = await request(url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Charge activités' } });
  assert.equal(created.status, 201, 'Création du tableau de recette.');
  const path = `/api/boards/${created.data.board.id}`;
  const actors = [owner];
  const roles = { owner: 1, editor: 0, commenter: 0, viewer: 0 };
  const attendeeRoles = ['editor', 'commenter', 'viewer'];
  for (let first = 1; first < clients; first += 8) {
    const accounts = await Promise.all(Array.from({ length: Math.min(8, clients - first) }, (_, index) => account(url, `Participant ${first + index}`)));
    for (const actor of accounts) {
      const role = attendeeRoles[(actors.length - 1) % attendeeRoles.length];
      const grant = await request(url, `${path}/share`, { cookie: owner.cookie, method: 'POST', body: { email: actor.email, role } });
      assert.equal(grant.status, 200, 'Autorisation du participant de recette.');
      actors.push(actor);
      roles[role]++;
    }
  }
  assert.equal(new Set(actors.map(actor => actor.id)).size, clients, 'Chaque requête doit utiliser un compte distinct.');
  return { owner, actors, roles, endpoint: `${path}/activities` };
}

function measurements(durations, elapsed = durations.reduce((sum, time) => sum + time, 0)) {
  const sorted = [...durations].sort((left, right) => left - right);
  const percentile = point => round(sorted[Math.ceil(sorted.length * point) - 1]);
  return {
    requests: sorted.length, wallMs: round(elapsed), requestsPerSecond: round(sorted.length * 1000 / elapsed),
    p50Ms: percentile(0.5), p95Ms: percentile(0.95), maxMs: round(sorted.at(-1)),
  };
}

async function runPhase(report, name, participants, work) {
  const started = performance.now();
  const complete = await Promise.allSettled(participants.map(work));
  const failed = complete.filter(result => result.status === 'rejected');
  if (failed.length) throw new Error(`${name}: ${failed.length} requête(s) en échec. ${failed[0].reason.message}`);
  const responses = complete.map(result => result.value);
  report.phases[name] = measurements(responses.map(response => response.duration), performance.now() - started);
  return responses.map(response => response.data);
}

function verifySnapshot(snapshot, state, own, results) {
  assert.ok(snapshot && snapshot.id === state.id && snapshot.kind === 'scale' && snapshot.prompt === state.prompt, 'Activité inattendue.');
  assert.deepEqual(Object.keys(snapshot).sort(), ['active', 'closedAt', 'id', 'kind', 'myResponse', 'openedAt', 'prompt', 'results', 'settings']);
  assert.deepEqual(snapshot.settings, state.settings);
  assert.equal(snapshot.openedAt, state.openedAt);
  assert.equal(snapshot.active, state.active);
  assert.equal(snapshot.closedAt, state.closedAt);
  assert.deepEqual(snapshot.myResponse, own);
  assert.deepEqual(snapshot.results, results);
}

const report = { scenario: 'HTTP loopback, synthetic members, no network latency injection', clients, node: process.version, phases: {} };
const database = await temporaryDatabase();
let service;
try {
  const setup = performance.now();
  service = await isolatedServer(database.path);
  const { owner, actors, roles, endpoint } = await fixture(service.url);
  report.setupMs = round(performance.now() - setup);
  report.roles = roles;

  async function makeRequest(actor, body, expected = 200) {
    const started = performance.now();
    const response = await fetch(service.url + endpoint, {
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(15_000),
      headers: { Cookie: actor.cookie, 'X-Canevif-Account': actor.id, ...(body && { 'Content-Type': 'application/json' }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    const duration = performance.now() - started;
    if (response.status !== expected) throw new Error(`HTTP ${response.status} reçu, ${expected} attendu.`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { duration, data };
  }

  const settings = { minLabel: 'Faible', maxLabel: 'Fort', steps: 5 };
  const start = { action: 'start', id: randomUUID(), kind: 'scale', prompt: 'Échelle de recette', settings };
  const [{ activity: opened }] = await runPhase(report, 'start', [owner], actor => makeRequest(actor, start));
  const openState = { id: start.id, prompt: start.prompt, settings, active: true, openedAt: opened.openedAt, closedAt: null };
  assert.ok(Number.isSafeInteger(opened.openedAt) && opened.openedAt > 0);
  verifySnapshot(opened, openState, null, null);

  const ballot = (wave, index) => ({ action: 'answer', id: start.id, expectedResponseVersion: wave - 1, value: (index + wave - 1) % settings.steps + 1 });
  for (const wave of [1, 2]) {
    const responses = await runPhase(report, `answers${wave}`, actors, (actor, index) => makeRequest(actor, ballot(wave, index)));
    for (const [index, { activity }] of responses.entries()) {
      verifySnapshot(activity, openState, { version: wave, value: ballot(wave, index).value }, null);
    }
  }
  const [stale] = await runPhase(report, 'staleAnswer', [owner], actor => makeRequest(actor, ballot(1, 0), 409));
  assert.equal(stale.code, 'activity_response_changed');
  const openReads = await runPhase(report, 'openReads', actors, actor => makeRequest(actor));
  for (const [index, { activity }] of openReads.entries()) verifySnapshot(activity, openState, { version: 2, value: ballot(2, index).value }, null);
  report.privateOpenResponses = clients;

  const counts = Array(settings.steps).fill(0);
  let sum = 0;
  for (const index of actors.keys()) { const value = ballot(2, index).value; counts[value - 1]++; sum += value; }
  const expected = { responseCount: clients, entries: counts.map((count, index) => ({ label: String(index + 1), count })), average: sum / clients };
  const [{ activity: closed }] = await runPhase(report, 'close', [owner], actor => makeRequest(actor, { action: 'close', id: start.id }));
  assert.ok(Number.isSafeInteger(closed.closedAt) && closed.closedAt >= opened.openedAt);
  const closedState = { ...openState, active: false, closedAt: closed.closedAt };
  verifySnapshot(closed, closedState, { version: 2, value: ballot(2, 0).value }, expected);
  const closedReads = await runPhase(report, 'closedReads', actors, actor => makeRequest(actor));
  for (const [index, { activity }] of closedReads.entries()) verifySnapshot(activity, closedState, { version: 2, value: ballot(2, index).value }, expected);

  const restarting = performance.now();
  const previous = service;
  service = undefined;
  await previous.close();
  service = await isolatedServer(database.path);
  report.restartMs = round(performance.now() - restarting);
  const restartedReads = await runPhase(report, 'restartedReads', actors, actor => makeRequest(actor));
  for (const [index, { activity }] of restartedReads.entries()) verifySnapshot(activity, closedState, { version: 2, value: ballot(2, index).value }, expected);

  report.answersVerified = clients * 2;
  report.measuredRequests = Object.values(report.phases).reduce((total, phase) => total + phase.requests, 0);
  report.answersPerSecond = round(report.answersVerified * 1000 / (report.phases.answers1.wallMs + report.phases.answers2.wallMs));
  report.anonymousResult = expected;
  report.resultSha256 = sha256(closed.results);
  assert.equal(sha256(restartedReads[0].activity.results), report.resultSha256, 'Empreinte d’agrégat modifiée après redémarrage.');
  report.postRestartSessionsVerified = restartedReads.length;
} finally {
  try { await service?.close(); }
  finally { await database.close(); }
}

await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.log(`Activités: ${report.answersVerified} réponses confirmées, ${report.postRestartSessionsVerified} sessions vérifiées après redémarrage.`);
console.log(output);
