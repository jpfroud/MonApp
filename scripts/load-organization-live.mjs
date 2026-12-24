/**
 * Combien de personnes une instance tient en même temps, sur des tableaux différents de cinq personnes.
 *
 *   node scripts/load-organization-live.mjs --database /tmp/organisation.sqlite --people 500,1000,2000 [--profile soutenu]
 *
 * « ordinaire » : une écriture toutes les cinq secondes et deux positions de curseur par seconde, en moyenne par personne connectée.
 * « soutenu » : le rythme de scripts/load.mjs, deux écritures et dix positions par seconde, sans pause.
 */
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { WebSocket } from 'ws';
import { openDatabase } from '../server/database.mjs';
import { fixtureId } from './organization-fixture.mjs';
import { machine, openSessions, percentile, publicOrigin, startOrganizationServer, watchOthers } from './load-organization.mjs';

const profiles = { ordinaire: { writes: 0.2, positions: 2 }, soutenu: { writes: 2, positions: 10 } };
const team = 5;

async function runClients({ url, seats, seconds, profile }) {
  const { writes, positions } = profiles[profile];
  const pending = new Map();
  const acknowledged = [];
  const seen = [];
  const joins = [];
  const failures = {};
  let closed = 0;
  let finishing = false;
  const fail = reason => { failures[reason] = (failures[reason] ?? 0) + 1; };
  const people = [];
  const open = seat => new Promise(resolve => {
    const started = performance.now();
    const socket = new WebSocket(`${url.replace(/^http/u, 'ws')}/api/boards/${seat.board}/live`, {
      headers: { Host: new URL(publicOrigin).host, Origin: publicOrigin, Cookie: seat.cookie }, handshakeTimeout: 30_000 });
    socket.on('error', error => { fail(`connexion ${error.message}`); resolve(); });
    socket.on('close', () => { if (!finishing) closed += 1; resolve(); });
    socket.on('message', raw => {
      // Les positions des autres sont comptées par le serveur ; les relire ici chargerait le poste de mesure.
      if (raw.subarray(0, 18).includes('"presence"')) return;
      const message = JSON.parse(raw);
      if (message.type === 'snapshot') {
        joins.push(performance.now() - started);
        people.push({ socket, seat, object: message.objects[seat.order % message.objects.length].id });
        return resolve();
      }
      if (message.type === 'error') return fail(message.code);
      const commits = message.type === 'ops' ? message.operations : message.type === 'op' ? [message] : [];
      for (const { op } of commits) {
        const sent = pending.get(op.id);
        if (!sent) continue;
        (sent.socket === socket ? acknowledged : seen).push(performance.now() - sent.at);
        if (sent.socket === socket) sent.done = true;
      }
    });
  });
  for (let index = 0; index < seats.length; index += 20) await Promise.all(seats.slice(index, index + 20).map(open));
  parentPort.postMessage({ joined: people.length });
  await once(parentPort, 'message');
  const start = performance.now();
  const next = people.map(() => ({ write: start + Math.random() * 1000 / writes, position: start + Math.random() * 1000 / positions }));
  let sent = 0;
  let late = 0;
  let last = start;
  while (performance.now() - start < seconds * 1000) {
    const now = performance.now();
    late = Math.max(late, now - last);
    last = now;
    for (const [index, { socket, object }] of people.entries()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const due = next[index];
      if (now >= due.position) {
        socket.send(JSON.stringify({ type: 'presence', x: now % 900, y: index % 700, active: true }));
        due.position = Math.max(now, due.position + 1000 / positions);
      }
      if (now >= due.write) {
        const id = randomUUID();
        pending.set(id, { socket, at: performance.now() });
        socket.send(JSON.stringify({ type: 'op', op: { id, kind: 'update', objectId: object, patch: { x: Math.round(now) % 2000 } } }));
        sent += 1;
        due.write = Math.max(now, due.write + 1000 / writes);
      }
    }
    await wait(5);
  }
  await wait(1500);
  finishing = true;
  for (const { socket } of people) socket.terminate();
  parentPort.postMessage({ acknowledged, seen, joins, failures, closed, sent, unanswered: [...pending.values()].filter(({ done }) => !done).length, late });
}

/** Cinq personnes d’un même salon par tableau ; chacune n’a qu’une place. */
function chooseSeats(database, count) {
  const db = openDatabase(database, { readOnly: true });
  const boards = db.prepare('SELECT board_id AS id, space_id AS space FROM organization_boards WHERE space_id IS NOT NULL ORDER BY space_id, board_id').all();
  const members = db.prepare("SELECT user_id AS id FROM board_members WHERE board_id = ? ORDER BY user_id");
  const taken = new Set();
  const seats = [];
  for (const { id } of boards) {
    const free = members.all(id).filter(member => !taken.has(member.id)).slice(0, team);
    if (free.length < team) continue;
    free.forEach((member, order) => { taken.add(member.id); seats.push({ board: id, member: member.id, order }); });
    if (seats.length >= count) break;
  }
  const total = db.prepare('SELECT count(*) AS n FROM users').get().n;
  db.close();
  if (seats.length < count) throw new Error(`Cette base n’offre que ${seats.length} places.`);
  const indexes = new Map(Array.from({ length: total }, (_, index) => [fixtureId('compte', index), index]));
  const actors = openSessions(database, seats.map(({ member }) => indexes.get(member)));
  return seats.slice(0, count).map((seat, index) => ({ board: seat.board, order: seat.order, cookie: actors[index].cookie }));
}

async function measure(database, count, seconds, profile, workers) {
  const seats = chooseSeats(database, count);
  const server = await startOrganizationServer(database);
  const others = watchOthers(server.url);
  const threads = Array.from({ length: workers }, (_, part) => new Worker(new URL(import.meta.url), { workerData: {
    url: server.url, seconds, profile, seats: seats.filter((_seat, index) => Math.floor(index / team) % workers === part) } }));
  try {
    const arriving = performance.now();
    const joined = await Promise.all(threads.map(async thread => (await once(thread, 'message'))[0].joined));
    const arrivalSeconds = (performance.now() - arriving) / 1000;
    await server.usage();
    others.take();
    const finals = threads.map(thread => once(thread, 'message'));
    for (const thread of threads) thread.postMessage('partez');
    await wait(seconds * 1000);
    const usage = await server.usage();
    const waited = others.take();
    const parts = (await Promise.all(finals)).map(([message]) => message);
    const all = key => parts.flatMap(part => part[key]);
    const sum = key => parts.reduce((total, part) => total + part[key], 0);
    const failures = {};
    for (const part of parts) for (const [reason, times] of Object.entries(part.failures)) failures[reason] = (failures[reason] ?? 0) + times;
    return { personnes: count, tableaux: count / team, connectees: joined.reduce((a, b) => a + b, 0), arriveeSecondes: Math.round(arrivalSeconds * 10) / 10,
      ouvertureP95Ms: percentile(all('joins'), 0.95), ecritures: sum('sent'), ecrituresParSeconde: Math.round(sum('sent') / seconds),
      sansReponse: sum('unanswered'), coupures: sum('closed'), erreurs: failures,
      confirmationMedianeMs: percentile(all('acknowledged'), 0.5), confirmationP95Ms: percentile(all('acknowledged'), 0.95), confirmationMaxMs: percentile(all('acknowledged'), 1),
      vueParAutresP95Ms: percentile(all('seen'), 0.95), autreLectureP95Ms: percentile(waited, 0.95),
      processeur: Math.round(usage.cpuCores * 100) / 100, memoireMio: Math.round(usage.rssMiB), blocageMaxMs: Math.round(usage.blockedMaxMs),
      retardPosteDeMesureMs: Math.round(Math.max(...parts.map(part => part.late))) };
  } finally {
    await others.stop();
    await Promise.all(threads.map(thread => thread.terminate()));
    await server.close();
  }
}

if (!isMainThread) await runClients(workerData);
else {
  const { values } = parseArgs({ options: {
    database: { type: 'string' }, people: { type: 'string', default: '500' }, seconds: { type: 'string', default: '15' },
    profile: { type: 'string', default: 'ordinaire' }, workers: { type: 'string', default: '2' }, output: { type: 'string' },
  } });
  if (!values.database || !profiles[values.profile]) throw new Error('--database et un profil connu sont requis.');
  const report = { date: new Date().toISOString(), machine: machine(), profil: values.profile, ...profiles[values.profile], paliers: [] };
  for (const people of values.people.split(',').map(Number)) {
    const level = await measure(values.database, people, Number(values.seconds), values.profile, Number(values.workers));
    report.paliers.push(level);
    console.log(JSON.stringify(level));
  }
  if (values.output) await writeFile(values.output, `${JSON.stringify(report, null, 2)}\n`);
}
