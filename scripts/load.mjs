import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { cpus, totalmem } from 'node:os';
import { parseArgs } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { WebSocket } from 'ws';
import { maintenance } from '../server/postgres/installation.mjs';
import { postgresLocation } from '../server/postgres/location.mjs';
import { createStore } from '../server/store.mjs';
import { account, request, temporaryDatabase } from '../tests/product/support.mjs';
import { grantEditors } from './load-members.mjs';
import { createSearchExercise } from './load-search.mjs';

const { values } = parseArgs({ options: {
  clients: { type: 'string', default: '120' },
  objects: { type: 'string', default: '5000' },
  seconds: { type: 'string', default: '60' },
  'rtt-ms': { type: 'string', default: '80' },
  'exercise-versions': { type: 'boolean', default: false },
  'exercise-arrangement': { type: 'boolean', default: false },
  /** Personnes qui écrivent sans arrêt, quatre envois par seconde chacune. */
  typists: { type: 'string', default: '0' },
  /** Personnes qui déplacent sans arrêt un objet, dix envois par seconde chacune ; la première en déplace 200. */
  movers: { type: 'string', default: '0' },
  /** Ce que reçoit une page pour les curseurs : « paths » (leur chemin daté) ou « former » (la dernière position, comme avant). */
  cursors: { type: 'string', default: 'paths' },
  /** Écart entre deux positions d’une même main. Une vraie page en envoie une toutes les 42 ms au plus. */
  'hand-ms': { type: 'string', default: '100' },
  'exercise-search': { type: 'boolean', default: false },
  /** Une base PostgreSQL vide mais installée, à la place d’un fichier SQLite jetable (tests/postgres/service/load.mjs). */
  database: { type: 'string' },
  /** Garde la préparation d’un passage (comptes, identifiants) pour rejouer la même base : écrit ce fichier, ou le relit s’il existe. */
  fixture: { type: 'string' },
  /** S’arrête une fois la préparation écrite. */
  'prepare-only': { type: 'boolean', default: false },
  /** Pods qui servent ce tableau pendant la charge, les personnes réparties entre eux ; le premier le tient. CANEVIF_KEYS donne leurs clés communes. */
  pods: { type: 'string', default: '1' },
  output: { type: 'string', default: '.local/recette-charge.json' },
} });

function integer(value, min, max, label) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw new Error(`${label}: ${min}–${max} attendu.`);
  return number;
}

const clients = integer(values.clients, 2, 300, 'clients');
const objects = integer(values.objects, clients, 20_000, 'objects');
const seconds = integer(values.seconds, 5, 3600, 'seconds');
const rtt = integer(values['rtt-ms'], 0, 1000, 'rtt-ms');
const pods = integer(values.pods, 1, 8, 'pods');
const typists = integer(values.typists, 0, clients, 'typists');
const movers = integer(values.movers, 0, clients, 'movers');
const movingPeriod = 100;
const largeSelection = 200;
const typingPeriod = 250;
const typingWords = 'Une idée que cette personne écrit devant les autres, mot après mot, sans s’arrêter. '.repeat(3);
const delay = rtt / 2;
const presencePeriod = integer(values['hand-ms'], 16, 1000, 'hand-ms');
if (!['paths', 'former'].includes(values.cursors)) throw new Error('cursors: paths ou former attendu.');
const cursorPaths = values.cursors === 'paths';
const exerciseVersions = values['exercise-versions'];
if (exerciseVersions && objects > 10_000) throw new Error('Le scénario de version accepte au maximum 10 000 objets.');

function percentile(values, point) {
  if (!values.length) return null;
  values.sort((left, right) => left - right);
  return Math.round(values[Math.ceil(values.length * point) - 1] * 10) / 10;
}

async function isolatedServer(path, podEnv) {
  const worker = new Worker(new URL('./load-server.mjs', import.meta.url), { workerData: { dbPath: path, podEnv } });
  const [url] = await once(worker, 'message');
  let ended = false;
  worker.once('exit', () => { ended = true; });
  return { url, /** Temps de processeur du seul fil du serveur, en millisecondes. */ async busy() {
    const { user, system } = await worker.cpuUsage();
    return (user + system) / 1000;
  }, async close() {
    if (ended) return; // L’erreur qui a arrêté le serveur reste celle qui s’affiche.
    const exit = once(worker, 'exit');
    worker.postMessage('close');
    const [code] = await exit;
    assert.equal(code, 0);
  } };
}

async function createFixture(url, dbPath) {
  // The synchronous SQLite seed can outlast the HTTP connection's idle lifetime.
  const setupHeaders = { Connection: 'close' };
  const owner = await account(url, 'Responsable de la recette', { headers: setupHeaders });
  const response = await request(url, '/api/boards', {
    cookie: owner.cookie, method: 'POST', headers: setupHeaders, body: { name: 'Recette collaborative' },
  });
  const boardId = response.data.board.id;
  const path = `/api/boards/${boardId}`;
  const initialIds = Array.from({ length: objects }, () => randomUUID());
  // Sur PostgreSQL, un seul processus sert : le serveur s’arrête le temps de préparer le tableau.
  if (values.database) await service.close();
  const fixtureStore = createStore(dbPath);
  try {
    const { draftScope } = fixtureStore.snapshot(boardId, owner.id, { metadataOnly: true });
    initialIds.forEach((id, index) => fixtureStore.applyOperation(boardId, owner.id, {
      id: randomUUID(), kind: 'create', object: {
        id, type: 'sticky', x: (index % 70) * 190, y: Math.floor(index / 70) * 170,
        w: 150, h: 132, text: `Note ${index + 1}`, color: '#fff1aa',
      },
    }, draftScope));
  } finally {
    fixtureStore.close();
  }
  if (values.database) {
    await maintenance(postgresLocation(process.env.CANEVIF_POSTGRES_OWNER), client => client.query('ANALYZE'));
    service = await isolatedServer(dbPath);
    url = service.url;
  }
  console.log(`${objects} objets persistés. Création des ${clients} comptes de recette.`);
  const actors = [owner];
  for (let batch = 1; batch < clients; batch += 8) {
    const guests = await Promise.all(Array.from({ length: Math.min(8, clients - batch) }, (_, index) => account(url, `Éditeur ${batch + index + 1}`)));
    actors.push(...guests);
  }
  if (values.database) await service.close();
  grantEditors(dbPath, boardId, owner, actors.slice(1));
  if (values.database) service = await isolatedServer(dbPath);
  return { boardId, path, actors, initialIds, owner };
}

const database = values.database ? { path: values.database, async close() {} } : await temporaryDatabase();
let service;
const sockets = [];
/** Le service pendant la charge : seul, ou plusieurs pods dont le premier répond aux demandes du banc. */
async function serving() {
  if (pods === 1) return isolatedServer(database.path);
  const all = [];
  for (let rank = 0; rank < pods; rank++) all.push(await isolatedServer(database.path, { CANEVIF_KEYS: process.env.CANEVIF_KEYS,
    CANEVIF_POD_NAME: `pod-${rank}`, CANEVIF_POD_IP: '127.0.0.1', CANEVIF_POD_PORT: String(4300 + process.pid % 500 * 8 + rank) }));
  return { url: all[0].url, urls: all.map(({ url }) => url), async busy() { return (await this.each()).reduce((sum, value) => sum + value, 0); },
    each: () => Promise.all(all.map(pod => pod.busy())), async close() { for (const pod of all) await pod.close(); } };
}
async function play() {
  const known = values.fixture && existsSync(values.fixture) && JSON.parse(await readFile(values.fixture, 'utf8'));
  service = known ? await serving() : await isolatedServer(database.path);
  const fixture = known || await createFixture(service.url, database.path);
  if (values.fixture && !known) await writeFile(values.fixture, JSON.stringify(fixture), { mode: 0o600 });
  const { boardId, path, actors, initialIds, owner } = fixture;
  if (values['prepare-only']) return;
  if (pods > 1 && !known) { await service.close(); service = await serving(); }
  const search = values['exercise-search'] ? createSearchExercise({ actors, boardId, objectIds: initialIds }) : null;
  const groupId = values['exercise-arrangement'] ? randomUUID() : null;
  const arrangement = groupId ? {
    id: randomUUID(),
    operations: initialIds.slice(0, 200).map(objectId => ({ id: randomUUID(), kind: 'update', objectId, patch: { groupId } })),
    deliveryTimes: new Map(),
    started: 0,
    firstRevision: 0,
  } : null;
  const pending = new Map();
  const participantCounts = Array(clients).fill(0);
  const presenceSlots = new Int32Array(clients).fill(-1);
  const presencePhases = Array.from({ length: clients }, (_, index) => Math.floor(index * presencePeriod / clients));
  const presenceSent = new Uint32Array(clients);
  const receivedRevisions = Array(clients).fill(objects);
  const joinTimes = [];
  const ackTimes = [];
  const remoteTimes = [];
  const errors = new Map();
  const disconnects = [];
  const schedule = [];
  const versionJournal = [];
  let versionRequest;
  let scheduled = 0;
  let sent = 0;
  let acknowledged = 0;
  let presenceEvents = 0;
  const typingEpochs = Array(clients).fill(null);
  const typingSlots = new Int32Array(clients).fill(-1);
  const typingSentAt = new Map();
  const typingTimes = [];
  let typingSent = 0;
  let typingFrames = 0;
  let typingBytes = 0;
  const movingSlots = new Int32Array(clients).fill(-1);
  const movingSentAt = new Map();
  const movingTimes = [];
  const movingAuthors = new Map();
  let movingSent = 0;
  let movingFrames = 0;
  let movingBytes = 0;
  let cursorEvents = 0;
  let cursorBytes = 0;
  let receivedBytes = 0;
  let finishing = false;

  for (const [index, actor] of actors.entries()) {
    const url = service.urls?.[index % pods] ?? service.url;
    const started = performance.now();
    const socket = new WebSocket(`${url.replace(/^http/, 'ws')}${path}/live?${cursorPaths ? 'cursorPaths=1&' : ''}${typists ? 'typingPreviews=1&' : ''}${movers ? 'objectMotions=1' : ''}`, {
      headers: { Cookie: actor.cookie, Origin: url },
    });
    sockets.push(socket);
    socket.on('close', (code, reason) => {
      if (finishing) return;
      const event = { editor: index + 1, code, reason: reason.toString() };
      disconnects.push(event);
      console.error(`Déconnexion imprévue de l’éditeur ${event.editor}: ${code} ${event.reason}`);
    });
    const joined = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Session ${index + 1} indisponible.`)), 10_000);
      socket.once('error', (error) => { clearTimeout(timer); reject(error); });
      socket.on('message', (raw) => {
        receivedBytes += raw.length;
        const message = JSON.parse(raw.toString());
        if (message.type === 'snapshot') {
          assert.equal(message.objects.length, objects);
          joinTimes.push(performance.now() - started + rtt);
          clearTimeout(timer);
          resolve();
          return;
        }
        if (message.type === 'error') {
          errors.set(message.code, (errors.get(message.code) ?? 0) + 1);
          return;
        }
        if (message.type === 'cursor-chat-policy') {
          typingEpochs[index] = message.epoch;
          return;
        }
        if (message.type === 'typing') {
          typingFrames += 1;
          typingBytes += raw.length;
          for (const { text } of message.updates) {
            const [author, slot] = text.split(' ', 1)[0].split('-').map(Number);
            if (index === (author + 1) % clients) typingTimes.push(performance.now() - typingSentAt.get(`${author}-${slot}`) + delay * 2);
          }
          return;
        }
        if (message.type === 'object-motions') {
          movingFrames += 1;
          movingBytes += raw.length;
          for (const { id, key } of message.started) movingAuthors.set(id, key);
          for (const [id, [slot]] of [...message.started.map(({ id, values }) => [id, values]), ...message.moved]) {
            const author = movingAuthors.get(id);
            if (index === (author + 1) % clients) movingTimes.push(performance.now() - movingSentAt.get(`${author}-${slot}`) + delay * 2);
          }
          return;
        }
        if (message.type === 'cursors') {
          cursorEvents += 1;
          cursorBytes += raw.length;
          return;
        }
        if (message.type === 'presence') {
          presenceEvents += 1;
          cursorBytes += raw.length;
          return;
        }
        if (message.type !== 'op' && message.type !== 'ops') return;
        const commits = message.type === 'op' ? [message] : message.operations;
        for (const commit of commits) {
          receivedRevisions[index] = Math.max(receivedRevisions[index], commit.revision);
          if (exerciseVersions && index === 0 && commit.op.kind === 'update' && typeof commit.op.patch.x === 'number') {
            versionJournal.push({ revision: commit.revision, objectId: commit.op.objectId, x: commit.op.patch.x });
          }
          if (arrangement && commit.op.id === arrangement.operations[0].id && !arrangement.deliveryTimes.has(index)) {
            assert.equal(message.type, 'ops');
            assert.deepEqual(commits.map(entry => entry.op.id), arrangement.operations.map(operation => operation.id));
            assert.ok(commits.every((entry, order) => entry.revision === commit.revision + order));
            arrangement.firstRevision = commit.revision;
            arrangement.deliveryTimes.set(index, performance.now() - arrangement.started + delay);
          }
          const operation = pending.get(commit.op.id);
          if (!operation) continue;
          if (operation.index === index && operation.ack !== true) {
            operation.ack = true;
            acknowledged += 1;
            search?.acknowledge(commit);
            participantCounts[index] += 1;
            ackTimes.push(performance.now() - operation.started + delay);
          } else if (index === (operation.index + 1) % clients && operation.observed !== true) {
            operation.observed = true;
            remoteTimes.push(performance.now() - operation.started + delay);
          }
          if (operation.ack && operation.observed) pending.delete(commit.op.id);
        }
      });
    });
    schedule.push(joined);
  }
  await Promise.all(schedule);
  console.log(`Charge active ${clients} éditeurs, ${seconds}s, RTT synthétique ${rtt}ms.`);

  const busyBefore = await service.busy();
  const eachBefore = await service.each?.();
  receivedBytes = 0;
  cursorBytes = 0;
  const start = performance.now();
  const duration = seconds * 1000;
  const normalRate = clients * 2;
  const burstStart = Math.max(1000, Math.floor(duration / 2) - 2000);
  const burstLength = Math.min(4000, Math.floor(duration / 3));
  let lastReport = 0;
  for (let elapsed = 0; ; elapsed = Math.min(duration, performance.now() - start)) {
    const burstTime = Math.max(0, Math.min(elapsed - burstStart, burstLength));
    const due = Math.floor((elapsed * normalRate + burstTime * clients * 3) / 1000);
    while (scheduled < due) {
      const index = scheduled % clients;
      const object = initialIds[scheduled % 20 === 0 ? 0 : (scheduled * 17) % objects];
      const id = `load-${index}-${scheduled}`;
      const op = { id, kind: 'update', objectId: object, patch: { x: (scheduled % 600) * 4 } };
      const withText = search?.addText(op, scheduled, index);
      pending.set(id, { index, started: performance.now() });
      setTimeout(() => {
        if (sockets[index].readyState === WebSocket.OPEN) {
          sockets[index].send(JSON.stringify({ type: 'op', op }));
          sent += 1;
          if (withText) search.markSent();
        }
      }, delay);
      scheduled += 1;
    }
    search?.scheduleRead(service.url, elapsed);
    if (exerciseVersions && !versionRequest && elapsed >= duration / 2) {
      const started = performance.now();
      versionRequest = request(service.url, `${path}/versions`, {
        cookie: owner.cookie, method: 'POST', body: { name: 'État pendant la charge' },
      }).then(response => ({ response, elapsedMs: Math.round(performance.now() - started) }), failure => ({ failure }));
    }
    if (arrangement && !arrangement.started && elapsed >= duration / 2) {
      arrangement.started = performance.now();
      const payload = JSON.stringify({ type: 'op-batch', id: arrangement.id, operations: arrangement.operations });
      setTimeout(() => { if (sockets[0].readyState === WebSocket.OPEN) sockets[0].send(payload); }, delay);
    }
    const presenceElapsed = performance.now() - start;
    if (presenceElapsed < duration) {
      for (const [index, socket] of sockets.entries()) {
        const slot = Math.floor((presenceElapsed - presencePhases[index]) / presencePeriod);
        if (slot <= presenceSlots[index] || socket.readyState !== WebSocket.OPEN) continue;
        // A late tick publishes the latest position and leaves missed slots skipped.
        socket.send(JSON.stringify({ type: 'presence', x: index * 3, y: Math.floor(presenceElapsed) % 800, active: true, ...(cursorPaths && { at: Math.round(performance.now()) }) }));
        presenceSlots[index] = slot;
        presenceSent[index]++;
      }
    }
    for (let index = 0; index < typists; index++) {
      const slot = Math.floor((presenceElapsed - index * typingPeriod / typists) / typingPeriod);
      if (presenceElapsed >= duration || slot <= typingSlots[index] || sockets[index].readyState !== WebSocket.OPEN) continue;
      typingSlots[index] = slot;
      typingSentAt.set(`${index}-${slot}`, performance.now());
      sockets[index].send(JSON.stringify({ type: 'typing', epoch: typingEpochs[index], objectId: initialIds[objects - 1 - index],
        text: `${index}-${slot} ${typingWords.slice(0, 20 + slot * 3 % 220)}` }));
      typingSent += 1;
    }
    for (let index = 0; index < movers; index++) {
      const slot = Math.floor((presenceElapsed - index * movingPeriod / movers) / movingPeriod);
      if (presenceElapsed >= duration || slot <= movingSlots[index] || sockets[index].readyState !== WebSocket.OPEN) continue;
      const first = movingSlots[index] === -1;
      movingSlots[index] = slot;
      movingSentAt.set(`${index}-${slot}`, performance.now());
      const ids = index ? [initialIds[objects - largeSelection - index]] : initialIds.slice(objects - largeSelection);
      sockets[index].send(JSON.stringify({ type: 'object-motion', key: index, ...(first && { ids, from: [0, 0, 150, 132, 0] }), kind: 'at', values: [slot, index] }));
      movingSent += 1;
    }
    if (elapsed - lastReport >= 15_000) {
      console.log(`${Math.floor(elapsed / 1000)} s | ${acknowledged}/${sent} acquittées | ${pending.size} en attente`);
      lastReport = elapsed;
    }
    if (elapsed === duration) break;
    await wait(10);
  }
  const serverBusy = (await service.busy() - busyBefore) / duration;
  const eachBusy = (await service.each?.())?.map((value, rank) => Math.round((value - eachBefore[rank]) / duration * 1000) / 10);
  const drainUntil = performance.now() + 5000;
  while (pending.size && performance.now() < drainUntil) await wait(30);
  if (search) await search.drain();

  const before = await request(service.url, path, { cookie: owner.cookie });
  const searchBefore = search ? await search.verify(service.url, before.data.objects) : undefined;
  const recorded = versionRequest ? await versionRequest : undefined;
  if (recorded?.failure) throw recorded.failure;
  const converged = before.data.objects.length === objects && before.data.revision === objects + acknowledged + (arrangement?.operations.length ?? 0)
    && receivedRevisions.every((revision) => revision === before.data.revision);
  finishing = true;
  await Promise.all(sockets.map(async (socket) => {
    if (socket.readyState === WebSocket.CLOSED) return;
    const closed = once(socket, 'close');
    socket.close();
    await closed;
  }));
  await service.close();
  service = null;
  service = await isolatedServer(database.path);
  const after = await request(service.url, path, { cookie: owner.cookie });
  assert.equal(after.data.revision, before.data.revision);
  assert.deepEqual(after.data.objects, before.data.objects);
  const searchAfter = search ? await search.verify(service.url, after.data.objects) : undefined;

  let groupedArrangement;
  if (arrangement) {
    assert.equal(arrangement.deliveryTimes.size, clients, 'Chaque éditeur doit recevoir le même lot entier.');
    assert.deepEqual(new Set(after.data.objects.filter(object => object.groupId === groupId).map(object => object.id)), new Set(arrangement.operations.map(operation => operation.objectId)));
    groupedArrangement = {
      objects: arrangement.operations.length, receivingEditors: arrangement.deliveryTimes.size, firstRevision: arrangement.firstRevision,
      deliveryP95Ms: percentile([...arrangement.deliveryTimes.values()], 0.95), durableAfterRestart: true,
    };
  }

  let namedVersion;
  if (recorded) {
    assert.equal(recorded.response.status, 201, 'La version doit être enregistrée pendant la charge.');
    const { version } = recorded.response.data;
    assert.equal(version.objectCount, objects);
    assert.ok(version.revision > objects && version.revision < before.data.revision, 'La version doit capturer une révision intermédiaire.');
    const restored = await request(service.url, `${path}/versions/${version.id}`, {
      cookie: owner.cookie, method: 'POST', body: { name: 'Restauration de recette' },
    });
    assert.equal(restored.status, 201);
    const copy = await request(service.url, `/api/boards/${restored.data.board.id}`, { cookie: owner.cookie });
    assert.equal(copy.status, 200);
    assert.deepEqual(copy.data.members.map(member => member.userId), [owner.id]);
    const expectedPositions = new Map(initialIds.map((id, index) => [id, (index % 70) * 190]));
    for (const change of versionJournal) {
      if (change.revision <= version.revision) expectedPositions.set(change.objectId, change.x);
    }
    assert.deepEqual(new Map(copy.data.objects.map(object => [object.id, object.x])), expectedPositions);
    namedVersion = { revision: version.revision, objects: version.objectCount, captureMs: recorded.elapsedMs, restoredFromIntermediateRevision: true };
  }

  const presencePlannedPerEditor = duration / presencePeriod;
  const presencePlanned = clients * presencePlannedPerEditor;
  const presenceEmitted = presenceSent.reduce((total, count) => total + count, 0);
  const report = {
    date: new Date().toISOString(), clients, objects, seconds, simulatedRttMs: rtt,
    platform: process.platform, node: process.version, cpu: cpus()[0]?.model,
    logicalCpus: cpus().length, memoryGiB: Math.round(totalmem() / 1024 ** 3),
    scheduled, sent, acknowledged, ratio: acknowledged / scheduled,
    activeEditors: participantCounts.filter(Boolean).length,
    presenceMessages: presenceEvents, remoteSamples: remoteTimes.length,
    presence: { periodMs: presencePeriod, schedule: 'actor-phased-deadlines', planned: presencePlanned,
      emitted: presenceEmitted, skipped: presencePlanned - presenceEmitted,
      editors: Array.from(presenceSent, (emitted, index) => ({ client: index + 1, planned: presencePlannedPerEditor,
        emitted, skipped: presencePlannedPerEditor - emitted })),
    },
    ...(typists && { typing: { typists, periodMs: typingPeriod, sent: typingSent, frames: typingFrames, receivedMiB: Math.round(typingBytes / 1024 ** 2 * 10) / 10,
      kibPerSecondPerReader: Math.round(typingBytes / 1024 / clients / seconds * 10) / 10, shownP50Ms: percentile(typingTimes, 0.5), shownP95Ms: percentile(typingTimes, 0.95) } }),
    ...(movers && { moving: { movers, periodMs: movingPeriod, largeSelection, sent: movingSent, frames: movingFrames, receivedMiB: Math.round(movingBytes / 1024 ** 2 * 10) / 10,
      kibPerSecondPerReader: Math.round(movingBytes / 1024 / clients / seconds * 10) / 10, shownP50Ms: percentile(movingTimes, 0.5), shownP95Ms: percentile(movingTimes, 0.95) } }),
    cursors: { protocol: values.cursors, frames: presenceEvents + cursorEvents, kibPerSecondPerReader: Math.round(cursorBytes / 1024 / clients / seconds * 10) / 10 },
    received: { kibPerSecondPerReader: Math.round(receivedBytes / 1024 / clients / seconds * 10) / 10 },
    ...(pods > 1 && { pods, podsCpuPercent: eachBusy }),
    serverCpuPercent: Math.round(serverBusy * 1000) / 10,
    ackP50Ms: percentile(ackTimes, 0.5),
    joinP95Ms: percentile(joinTimes, 0.95), ackP95Ms: percentile(ackTimes, 0.95),
    remoteProtocolP95Ms: percentile(remoteTimes, 0.95), errors: Object.fromEntries(errors),
    disconnects, finalRevision: after.data.revision, converged, durableAfterRestart: true,
    ...(namedVersion ? { namedVersion } : {}),
    ...(groupedArrangement ? { groupedArrangement } : {}),
    ...(search ? { searchExercise: search.report(percentile, searchBefore, searchAfter) } : {}),
    sampling: 'WebSocket synthétique. Le délai demandé est ajouté à l’aller et à l’arrivée. Rendu navigateur mesuré à part.',
  };
  await mkdir('.local', { recursive: true });
  await writeFile(values.output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  assert.ok(report.converged, 'Les révisions confirmées ne convergent pas sur tous les clients.');
  assert.equal(report.activeEditors, clients);
  assert.equal(report.disconnects.length, 0, 'Connexions interrompues pendant la charge stable.');
  assert.ok(report.ratio >= 0.999, `${report.ratio} opérations admises, minimum 0,999`);
  assert.ok(report.remoteSamples > 0 && report.remoteProtocolP95Ms <= 250, 'Latence protocolaire hors seuil');
  search?.assertComplete(duration, searchBefore, searchAfter);
}
try { await play(); } finally {
  for (const socket of sockets) socket.terminate();
  if (service) await service.close();
  await database.close();
}
