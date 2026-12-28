/**
 * Séance entière : 120 éditeurs, des visiteurs et une page Chromium témoin sur un même tableau, d’étape en étape.
 * node scripts/load-session.mjs [--phase-seconds 40] [--cycles 1] [--phases edition,prive,vote,presentation,suivi,coupure]
 *                               (manche-pleine : 32 Mo d’images privées révélées d’un coup ; à jouer seule, en dernier)
 *                               [--chromium CHEMIN] [--no-page] [--profile] [--restart-cycle N] [--clients 120] [--visitors 20] [--objects 5000] [--output .local/seance.json]
 * Tout tourne sur la même machine, en boucle locale : les délais ne comptent aucun réseau.
 */
import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { request as httpRequest, Agent } from 'node:http';
import { cpus, totalmem } from 'node:os';
import { dirname } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { crc32, deflateSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { WebSocket } from 'ws';
import { temporaryDatabase } from '../tests/product/support.mjs';
import { grantEditors } from './load-members.mjs';
import { observeSession } from './load-session-page.mjs';

const everyPhase = ['edition', 'prive', 'vote', 'presentation', 'suivi', 'coupure'];
/** Seulement sur demande : elle laisse 32 Mo d’images sur le tableau, plus que ce qu’un visiteur peut ouvrir. */
const heavyPhase = 'manche-pleine';
const { values } = parseArgs({ options: {
  clients: { type: 'string', default: '120' }, visitors: { type: 'string', default: '20' }, objects: { type: 'string', default: '5000' },
  movers: { type: 'string', default: '30' }, typists: { type: 'string', default: '30' },
  'phase-seconds': { type: 'string', default: '40' }, cycles: { type: 'string', default: '1' }, phases: { type: 'string', default: everyPhase.join() },
  chromium: { type: 'string' }, 'no-page': { type: 'boolean', default: false }, profile: { type: 'boolean', default: false }, 'restart-cycle': { type: 'string' }, output: { type: 'string', default: '.local/seance.json' },
} });
const clients = Number(values.clients), visitorCount = Number(values.visitors), objectCount = Number(values.objects);
const movers = Number(values.movers), typists = Number(values.typists), phaseMs = Number(values['phase-seconds']) * 1000, cycles = Number(values.cycles);
const phases = values.phases.split(',');
for (const [name, value, least] of [['clients', clients, 4], ['visitors', visitorCount, 0], ['objects', objectCount, 500], ['phase-seconds', phaseMs / 1000, 5], ['cycles', cycles, 1]]) {
  if (!Number.isInteger(value) || value < least) throw new Error(`${name} : entier d’au moins ${least} attendu.`);
}
for (const phase of phases) if (phase !== heavyPhase && !everyPhase.includes(phase)) throw new Error(`Étape inconnue : ${phase}.`);

const stats = samples => {
  if (!samples.length) return { count: 0 };
  const sorted = Float64Array.from(samples).sort();
  const at = share => Math.round(sorted[Math.ceil(sorted.length * share) - 1] * 10) / 10;
  return { count: sorted.length, p50: at(.5), p95: at(.95), p99: at(.99), max: at(1) };
};
const tally = map => Object.fromEntries([...map].sort(([, left], [, right]) => right - left));
const count = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);

/** Image PNG de bruit : elle ne se compresse pas, et chacune est différente. */
function noisyPicture(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  const pixels = randomBytes((width * 3 + 1) * height);
  for (let row = 0; row < height; row++) pixels[row * (width * 3 + 1)] = 0;
  return `data:image/png;base64,${Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]).toString('base64')}`;
}

const certificates = /CANEVIF_OIDC_BROWSER_CERTS=(\S+)/u.exec(execFileSync('scripts/agent/tls-certs.sh', { encoding: 'utf8' }))[1].replaceAll(/['"\\]/gu, '');
const database = await temporaryDatabase();
const agent = new Agent({ keepAlive: true, maxSockets: 256 });
let server;

async function boot() {
  const child = fork(new URL('./load-session-server.mjs', import.meta.url), [JSON.stringify({ dbPath: database.path, certificates,
    httpPort: server?.httpPort ?? 0, httpsPort: server?.httpsPort ?? 0 })], { execArgv: ['--expose-gc', ...values.profile ? ['--cpu-prof', `--cpu-prof-dir=${values.output}.serveur`] : []] });
  const [ready] = await Promise.race([once(child, 'message'), once(child, 'exit').then(([code]) => { throw new Error(`Le serveur s’est arrêté : ${code}.`); })]);
  server = { child, url: ready.url, origin: ready.origin, host: new URL(ready.origin).host, httpPort: Number(new URL(ready.url).port), httpsPort: Number(new URL(ready.origin).port),
    /** Mémoire du processus, lue du système : le serveur figé ne répondrait pas. */
    memory: () => Number(/VmRSS:\s+(\d+)/u.exec(readFileSync(`/proc/${child.pid}/status`, 'utf8'))[1]) >> 10 };
}
async function serverStats(collect) {
  if (collect) server.child.send('collect');
  else server.child.send({ id: randomUUID() });
  const [message] = await once(server.child, 'message', { signal: AbortSignal.timeout(30_000) });
  const { type, id, ...measured } = message;
  return measured;
}
function call(path, { cookie, account, method = 'GET', body, headers = {} } = {}) {
  const json = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const request = httpRequest(server.url + path, { method, agent, timeout: 15_000, headers: { Host: server.host, Origin: server.origin,
      ...(cookie && { Cookie: cookie }), ...(account && { 'X-Canevif-Account': account }),
      ...(json !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(json) }), ...headers } }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        try { resolve({ status: response.statusCode, data: raw ? JSON.parse(raw) : undefined, cookie: response.headers['set-cookie']?.[0]?.split(';')[0] }); } catch (error) { reject(error); }
      });
    });
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error(`Délai dépassé : ${method} ${path}`)));
    request.end(json);
  });
}

// ————— Tableau : post-it, formes, connecteurs façonnés et quatre zones à présenter —————
const columns = 60, stepX = 190, stepY = 170;
const lineCount = Math.floor(objectCount * .15), frameCount = 4, cardCount = objectCount - lineCount - frameCount;
const cards = Array.from({ length: cardCount }, (_, index) => {
  const place = { id: randomUUID(), x: index % columns * stepX, y: Math.floor(index / columns) * stepY, w: 150, h: 132, text: `Carte ${index + 1}` };
  return index % 5 ? { ...place, type: 'sticky', color: ['#fff1a5', '#cbdcfa', '#f5c8d3', '#bde9e1'][index % 4] }
    : { ...place, type: 'rect', fill: '#ffffff', stroke: '#223344', strokeWidth: 2 };
});
const lines = Array.from({ length: lineCount }, (_, index) => {
  const from = cards[index * 3 % (cardCount - columns - 1)], to = cards[index * 3 % (cardCount - columns - 1) + columns + 1];
  const [w, h] = [to.x - from.x, to.y - from.y];
  return { id: randomUUID(), type: 'connector', x: from.x + 75, y: from.y + 66, w, h, points: [{ x: 0, y: 0 }, { x: w, y: h }], fromId: from.id, toId: to.id,
    lineAnchors: 'outline', lineRoute: index % 2 ? 'elbow' : 'curve', color: '#334455', ...(index % 2 && { handRoute: { axis: 'x', turns: [[.3, 7]] } }) };
});
const frames = Array.from({ length: frameCount }, (_, index) => ({ id: randomUUID(), type: 'frame', text: `Étape ${index + 1}`, x: index * 700, y: -700, w: 640, h: 400 }));
const stickies = cards.filter(({ type }) => type === 'sticky'), shapes = cards.filter(({ type }) => type === 'rect'), elbows = lines.filter(({ handRoute }) => handRoute);

// ————— Mesures de l’étape en cours —————
let measured;
const fresh = () => ({ ack: [], remote: [], motion: [], typing: [], visitorSees: [], visitorWrite: [], notes: [], reads: [], scenes: [], ballots: [], voters: [], slides: [], views: [], reveals: [], errors: new Map(), http: new Map(), bytes: 0, sent: 0 });
measured = fresh();
const total = { sent: 0, acknowledged: 0, resent: 0, refused: new Map(), disconnects: new Map() };
const pending = new Map();
let expectingCut = false, finishing = false, running = true, sequence = 0;
const motionSent = new Map(), typingSent = new Map(), motionAuthors = new Map(), motionSeen = new Set();
let revealedAt = 0, slideSentAt = 0, viewSentAt = new Map();

/** Une diffusion arrive aux mêmes octets chez tous : la relire une seule fois laisse le processeur au serveur mesuré. */
const recent = [];
let heavy;
function parse(raw) {
  if (heavy && heavy.raw.length === raw.length && heavy.raw.equals(raw)) return heavy.message;
  for (const entry of recent) if (entry.raw.length === raw.length && entry.raw.equals(raw)) return entry.message;
  const message = JSON.parse(raw.toString());
  if (raw.length < 256 * 1024) { recent.unshift({ raw, message }); recent.length = Math.min(recent.length, 12); }
  else heavy = { raw, message };
  return message;
}

// ————— Personnes membres —————
const people = [];
let liveQuery = '', boardId, path;
function join(person) {
  const started = performance.now();
  const socket = person.socket = new WebSocket(`${server.url.replace(/^http/u, 'ws')}${path}/live?${liveQuery}account=${person.id}`, { headers: { Host: server.host, Origin: server.origin, Cookie: person.cookie }, perMessageDeflate: false });
  person.ready = false;
  return new Promise(resolve => {
    socket.on('error', () => {});
    socket.on('close', code => {
      person.ready = false;
      resolve(false);
      if (finishing) return;
      if (!expectingCut) count(total.disconnects, String(code));
      person.attempts = (person.attempts ?? 0) + 1;
      setTimeout(() => { if (!finishing) join(person); }, Math.min(4000, 250 * 2 ** Math.min(4, person.attempts)) * (.7 + Math.random() * .6)).unref();
    });
    socket.on('message', raw => {
      measured.bytes += raw.length;
      const message = parse(raw), now = Date.now();
      switch (message.type) {
        case 'snapshot':
          Object.assign(person, { ready: true, attempts: 0, scope: message.draftScope, revision: message.revision, joinMs: performance.now() - started, backAt: now });
          // Le serveur reconnaît une opération déjà enregistrée à son identifiant : la redire n’en crée pas deux.
          for (const operation of pending.values()) if (operation.person === person && !operation.acknowledged) { total.resent++; operation.sentAt = undefined; emit(operation); }
          return resolve(true);
        case 'error':
          count(measured.errors, message.code);
          if (message.opId && pending.delete(message.opId)) count(total.refused, message.code);
          return;
        case 'cursor-chat-policy': person.epoch = message.epoch; return;
        case 'ack': return settle(person, message.opId, now);
        case 'op': person.revision = message.revision; return settle(person, message.op.id, now);
        case 'ops':
          if (revealedAt && message.operations.some(({ op }) => op.kind === 'create' && op.object?.type === 'image')) person.revealed = now - revealedAt;
          for (const { op } of message.operations) settle(person, op.id, now);
          person.revision = message.operations.at(-1).revision;
          return;
        case 'object-motions':
          for (const { id, key } of message.started) motionAuthors.set(id, key % 1000);
          for (const [id, [slot]] of [...message.started.map(({ id, values }) => [id, values]), ...message.moved]) {
            const author = motionAuthors.get(id);
            if (person.index === (author + 1) % people.length) sawMotion(author, slot, now);
          }
          return;
        case 'typing':
          for (const { text } of message.updates) {
            const [author, slot] = text.split(' ', 1)[0].split('-').map(Number);
            const at = typingSent.get(`${author}-${slot}`);
            if (at && person.index === (author + 1) % people.length) measured.typing.push(now - at);
          }
          return;
        case 'shared-presentation':
          if (person.index === 0) person.presentation = message.presentation;
          else if (message.presentation && slideSentAt) measured.slides.push(now - slideSentAt);
          return;
        case 'follow-view':
        case 'view': {
          const at = viewSentAt.get(message.view?.x);
          if (at) measured.views.push(now - at);
          return;
        }
        default: return;
      }
    });
  });
}
function sawMotion(author, slot, now) {
  const key = `${author}-${slot}`, at = motionSent.get(key);
  if (at && !motionSeen.has(key)) { motionSeen.add(key); measured.motion.push(now - at); }
}
function settle(person, id, now) {
  const operation = pending.get(id);
  if (!operation) return;
  if (operation.person === person) {
    if (!operation.acknowledged) {
      operation.acknowledged = true;
      total.acknowledged++;
      if (operation.sentAt) measured.ack.push(now - operation.sentAt);
    }
  } else if (person.index === (operation.person.index + 1) % people.length && !operation.seen) {
    operation.seen = true;
    if (operation.sentAt) measured.remote.push(now - operation.sentAt);
  }
  if (operation.acknowledged && operation.seen) pending.delete(id);
}
function emit(operation) {
  const { person, op } = operation;
  if (!person.ready) return;
  person.socket.send(JSON.stringify({ type: 'op', draftScope: person.scope, op }));
}
function modify(person) {
  const n = sequence++, now = Date.now(), kind = n % 20;
  const [objectId, patch] = kind < 14 ? [stickies[n * 17 % stickies.length].id, { x: n % 600 * 4, y: n % 450 * 4 }]
    : kind < 16 ? [stickies[n * 13 % stickies.length].id, (current === 'prive' || current === heavyPhase) ? { color: n % 2 ? '#fff1a5' : '#cbdcfa' } : { text: `Reprise ${n}` }]
      : kind < 18 ? [shapes[n * 7 % shapes.length].id, { x: n % 700 * 4, y: n % 500 * 4 }]
        : [elbows[n * 3 % elbows.length].id, { handRoute: { axis: 'x', turns: [[(n % 60 + 20) / 100, 7]] } }];
  const operation = { person, sentAt: now, op: { id: `s${person.index}-${n}-${now}`, kind: 'update', objectId, patch } };
  pending.set(operation.op.id, operation);
  total.sent++;
  measured.sent++;
  emit(operation);
}

// ————— Visiteurs —————
const visitors = [];
const moving = new Map();
async function visit(visitor, link) {
  const socket = visitor.socket = new WebSocket(`${server.url.replace(/^http/u, 'ws')}/api/visitors/live`, { headers: { Host: server.host, Origin: server.origin, Cookie: visitor.cookie } });
  visitor.ready = false;
  socket.on('error', () => {});
  socket.on('open', () => socket.send(JSON.stringify({ type: 'join', linkId: link.id })));
  socket.on('close', code => {
    visitor.ready = false;
    if (finishing) return;
    if (!expectingCut) count(total.disconnects, `visiteur ${code}`);
    setTimeout(() => { if (!finishing) visit(visitor, link); }, 1000 + Math.random() * 1500).unref();
  });
  /** Comme la page : une relecture entière à la fois, espacée de 700 à 1 300 ms de la précédente, et une minute d’attente après un refus de débit. */
  let reading = false, again = false;
  async function read() {
    if (reading) { again = true; return; }
    reading = true;
    await wait(Math.max(0, (visitor.nextRead ?? 0) - Date.now()));
    again = false;
    const started = Date.now();
    const answer = await call('/api/visitors/board', { cookie: visitor.cookie, headers: { ...visitor.headers, 'X-Canevif-Visit-Projection-Channel': visitor.channel } }).catch(error => ({ status: error.message }));
    reading = false;
    if (finishing || visitor.socket !== socket) return;
    visitor.nextRead = Date.now() + (answer.status === 429 ? 60_000 : 700 + Math.random() * 600);
    if (answer.status !== 200) {
      count(measured.http, `lecture visiteur ${answer.status} ${answer.data?.code ?? ''}`);
      if (socket.readyState === WebSocket.OPEN) void read();
      return;
    }
    measured.scenes.push(Date.now() - started);
    visitor.generations = new Map(answer.data.contribution?.edits?.objects);
    visitor.places ??= new Map(answer.data.objects.filter(({ id }) => id === visitor.own.id).map(({ id, x, y }) => [id, { x, y }]));
    visitor.ready = true;
    visitor.scenes = (visitor.scenes ?? 0) + 1;
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'projection-base', basis: answer.data.projectionBasis }));
    if (again) void read();
  }
  socket.on('message', raw => {
    measured.bytes += raw.length;
    const message = JSON.parse(raw.toString()), now = Date.now();
    if (message.type === 'ready') {
      visitor.headers = { 'X-Canevif-Visit': link.id, 'X-Canevif-Visit-Scope': message.scope, 'X-Canevif-Visitor-Edits': '1', 'X-Canevif-Visitor-Wide-Projection': '1' };
      visitor.channel = message.projectionChannel;
      for (const greeting of [{ type: 'visitor-identity', name: '', animal: 'cat' }, { type: 'visitor-typing-watch', writes: true }, { type: 'visitor-motion-watch' }]) socket.send(JSON.stringify(greeting));
      void read();
    } else if (message.type === 'projection-refresh') void read();
    else if (message.type === 'projection-delta') {
      for (const { id, x } of message.objects) if (moving.get(id)?.x === x && moving.get(id).by !== visitor) measured.visitorSees.push(now - moving.get(id).at);
      socket.send(JSON.stringify({ type: 'projection-applied', ack: message.ack }));
    }
  });
}
async function visitorMoves(visitor) {
  const { id } = visitor.own, before = visitor.places?.get(id), createdRevision = visitor.generations?.get(id);
  if (!visitor.ready || visitor.busy || !before || createdRevision === undefined) return;
  visitor.busy = true;
  const at = Date.now(), patch = { x: before.x + 5, y: before.y };
  moving.set(id, { x: patch.x, at, by: visitor });
  try {
    const answer = await call('/api/visitors/notes', { cookie: visitor.cookie, headers: visitor.headers, method: 'POST',
      body: { id: randomUUID(), kind: 'edit', operations: [{ kind: 'update', objectId: id, createdRevision, expected: before, patch }] } });
    if (answer.status === 200) { visitor.places.set(id, patch); measured.visitorWrite.push(Date.now() - at); visitor.written = (visitor.written ?? 0) + 1; }
    else count(measured.http, `geste visiteur ${answer.status} ${answer.data?.code}`);
  } catch (error) { count(measured.http, `geste visiteur ${error.code ?? error.message}`); } finally { visitor.busy = false; }
}

// ————— Rythme commun —————
let current = 'edition', cadenceStart = 0;
const words = 'Une idée que cette personne écrit devant les autres, mot après mot. '.repeat(3);
async function cadence() {
  cadenceStart = performance.now();
  let due = 0;
  const slots = { presence: new Int32Array(clients).fill(-1), typing: new Int32Array(clients).fill(-1), motion: new Int32Array(clients).fill(-1), visit: new Int32Array(visitorCount).fill(-1), view: -1 };
  const tick = (list, index, period, size, run) => {
    const slot = Math.floor((performance.now() - cadenceStart - index * period / size) / period);
    if (slot <= list[index]) return;
    list[index] = slot;
    run(slot);
  };
  while (running) {
    const elapsed = performance.now() - cadenceStart, now = Date.now();
    // Deux modifications par seconde et par personne ; une personne coupée du serveur garde les siennes et les redit à son retour.
    for (const target = Math.floor(elapsed * people.length * 2 / 1000); due < target; due++) {
      const person = people[due % people.length];
      if (person.ready) modify(person);
    }
    for (const person of people) {
      const { index, socket } = person;
      if (!person.ready) continue;
      tick(slots.presence, index, 100, people.length, () => socket.send(JSON.stringify({ type: 'presence', x: index * 30, y: Math.floor(elapsed) % 800, active: true })));
      if (index < typists) tick(slots.typing, index, 250, typists, slot => {
        typingSent.set(`${index}-${slot}`, now);
        socket.send(JSON.stringify({ type: 'typing', epoch: person.epoch, objectId: stickies.at(-1 - index).id, text: `${index}-${slot} ${words.slice(0, 20 + slot * 3 % 180)}` }));
      });
      if (index >= typists && index < typists + movers) tick(slots.motion, index, 100, movers, slot => {
        // Un geste dure trois secondes, puis un autre commence.
        const first = person.motionFor !== socket || slot % 30 === 0;
        person.motionFor = socket;
        motionSent.set(`${index}-${slot}`, now);
        const { id, x, y, w, h } = stickies[index];
        socket.send(JSON.stringify({ type: 'object-motion', key: index + 1000 * Math.floor(slot / 30), ...(first && { ids: [id], from: [x, y, w, h, 0] }), kind: 'at', values: [slot, index * 40] }));
      });
    }
    for (const [index, visitor] of visitors.entries()) if (visitor.ready) tick(slots.visit, index, 2000, visitors.length, () => {
      void visitorMoves(visitor);
      visitor.socket.send(JSON.stringify({ type: 'visitor-cursor', x: index * 20, y: elapsed % 500 }));
    });
    if (current === 'suivi' && people[0].ready && elapsed - slots.view > 100) {
      slots.view = elapsed;
      const x = Math.round(elapsed % 1e6);
      viewSentAt.set(x, now);
      people[0].socket.send(JSON.stringify({ type: 'view', view: { x, y: 0, zoom: 1 } }));
    }
    if (sequence % 5000 < 3) for (const sent of [motionSent, typingSent]) if (sent.size > 60_000) for (const key of [...sent.keys()].slice(0, 30_000)) { sent.delete(key); motionSeen.delete(key); }
    await wait(8);
  }
}

// ————— Étapes —————
const member = (person, suffix, body) => call(`${path}/${suffix}`, { cookie: person.cookie, account: person.id, ...(body && { method: 'POST', body }) });
async function timed(list, label, run) {
  const started = Date.now();
  try {
    const answer = await run();
    if (answer.status >= 400) count(measured.http, `${label} ${answer.status} ${answer.data?.code}`);
    else list.push(Date.now() - started);
    return answer;
  } catch (error) { count(measured.http, `${label} ${error.code ?? error.message}`); return { status: 0 }; }
}
const until = end => Math.max(0, end - performance.now());
const steps = {
  async edition(end) { await wait(until(end)); return {}; },
  async prive(end) {
    const opened = await member(people[0], 'private-workshop', { action: 'start', anonymous: true, allowOthersToClose: false });
    assert.equal(opened.status, 200, JSON.stringify(opened.data));
    const roundId = opened.data.round.id;
    let written = 0;
    // Chacun écrit une note privée toutes les quatre secondes, sans se concerter.
    await Promise.all(people.slice(1).map(async (person, index) => {
      await wait(index * 4000 / people.length);
      for (let n = 0; until(end) > 2000; n++) {
        const next = performance.now() + 4000;
        const { status } = await timed(measured.notes, 'note privée', () => member(person, 'private-workshop', { action: 'save-note', roundId, noteId: `p${index}-${roundId}-${n % 5}`, text: `Idée ${n} de ${index}`, x: index * 40, y: -1200 - n % 5 * 200 }));
        if (status === 200) written++;
        await wait(until(next));
      }
    }));
    await wait(until(end));
    const revealing = [];
    await timed(revealing, 'révélation', () => member(people[0], 'private-workshop', { action: 'close', roundId }));
    return { written, revealMs: revealing[0] };
  },
  /** Quatre personnes remplissent la manche jusqu’à sa limite, puis tout arrive d’un coup à la salle qui continue de travailler. */
  async 'manche-pleine'() {
    const opened = await member(people[0], 'private-workshop', { action: 'start', anonymous: true, allowOthersToClose: false });
    assert.equal(opened.status, 200, JSON.stringify(opened.data));
    const roundId = opened.data.round.id;
    let bytes = 0, images = 0;
    await Promise.all(people.slice(1, 5).map(async (person, author) => {
      for (let n = 0; n < 13; n++) {
        const url = noisyPicture(400, 360);
        const { status, data } = await timed(measured.notes, 'image privée', () => member(person, 'private-workshop', { action: 'save-note', roundId, noteId: `i${author}-${n}`, text: '',
          x: n * 420, y: -2500 - author * 400, object: { type: 'image', w: 400, h: 360, url } }));
        if (status !== 200) { count(measured.errors, data?.code ?? String(status)); break; }
        bytes += url.length;
        images++;
      }
    }));
    await wait(2000);
    const before = await serverStats(true);
    let peakMiB = before.rssMiB, sampling = true;
    const sampler = (async () => { while (sampling) { peakMiB = Math.max(peakMiB, server.memory()); await wait(20); } })();
    // Les délais d’avant la révélation ne doivent pas adoucir ceux qui la suivent.
    const quiet = { ack: stats(measured.ack), remote: stats(measured.remote) };
    measured.ack = []; measured.remote = [];
    for (const person of people) person.revealed = undefined;
    revealedAt = Date.now();
    const revealing = [];
    const closed = await timed(revealing, 'révélation', () => member(people[0], 'private-workshop', { action: 'close', roundId }));
    for (const limit = Date.now() + 60_000; people.some(({ revealed }) => revealed === undefined) && Date.now() < limit;) await wait(50);
    await wait(8000);
    sampling = false;
    await sampler;
    measured.reveals = people.flatMap(({ revealed }) => revealed ?? []);
    revealedAt = 0;
    return { status: closed.status, images, MiB: Math.round(bytes / 1024 ** 2), closeMs: revealing[0], rssBeforeMiB: before.rssMiB, rssPeakMiB: peakMiB, reached: measured.reveals.length, people: people.length, quiet };
  },
  async vote(end) {
    const id = randomUUID();
    const opened = await member(people[0], 'voting', { action: 'start', id, name: 'Priorités', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null });
    assert.equal(opened.status, 200, JSON.stringify(opened.data));
    const cast = new Map();
    let full;
    // Chaque page relit le vote toutes les deux secondes, et chacun pose ses trois votes un par un.
    await Promise.all(people.map(async (person, index) => {
      await wait(index * 2000 / people.length);
      let version = 0;
      const votes = [];
      for (let turn = 0; until(end) > 1500; turn++) {
        const next = performance.now() + 2000;
        const { data } = await timed(measured.reads, 'lecture du vote', () => member(person, 'voting'));
        if (data?.active) {
          for (let voter = person.known ?? 0; voter < data.active.voters; voter++) if (index === 0 && cast.get(voter)) measured.voters.push(Date.now() - cast.get(voter));
          person.known = data.active.voters;
          if (data.active.voters === people.length) full ??= performance.now();
        }
        if (votes.length < 3 && turn >= 1 + index % 5) {
          votes.push(stickies[(index * 3 + votes.length) % 40].id);
          const answer = await timed(measured.ballots, 'bulletin', () => member(person, 'voting', { action: 'vote', id, expectedVersion: version, votes }));
          if (answer.status === 200) { version = answer.data.active.mine.version; if (votes.length === 1) cast.set(cast.size, Date.now()); } else votes.pop();
        }
        await wait(until(next));
      }
    }));
    for (const person of people) person.known = 0;
    await wait(until(end));
    const { data } = await member(people[0], 'voting');
    const closing = [];
    await timed(closing, 'clôture', () => member(people[0], 'voting', { action: 'close', id }));
    const result = await member(people[0], `voting/${id}`);
    return { voters: data.active?.voters, expectedVoters: people.length, closeMs: closing[0], recordedVotes: result.data?.voteCount ?? result.data?.results?.voteCount };
  },
  async presentation(end) {
    const host = people[0];
    host.presentation = undefined;
    host.socket.send(JSON.stringify({ type: 'shared-presentation-start', draftScope: host.scope }));
    for (const limit = performance.now() + 5000; !host.presentation && performance.now() < limit;) await wait(20);
    assert.ok(host.presentation, 'La présentation doit démarrer.');
    let changes = 0;
    while (until(end) > 2000) {
      await wait(1500);
      const { id, step, frameId } = host.presentation;
      slideSentAt = Date.now();
      host.socket.send(JSON.stringify({ type: 'shared-presentation-frame', id, step, frameId: frames[(frames.findIndex(frame => frame.id === frameId) + 1) % frames.length].id, draftScope: host.scope }));
      changes++;
    }
    await wait(until(end));
    slideSentAt = 0;
    host.socket.send(JSON.stringify({ type: 'shared-presentation-stop', id: host.presentation.id, draftScope: host.scope }));
    return { changes, readers: people.length - 1 };
  },
  async suivi(end) {
    for (const person of people.slice(1)) person.socket.send(JSON.stringify({ type: 'follow', userId: people[0].id }));
    await wait(until(end));
    for (const person of people.slice(1)) if (person.ready) person.socket.send(JSON.stringify({ type: 'follow', userId: null }));
    return {};
  },
  /** Le serveur s’arrête net, sans prévenir, puis repart sur la même base. */
  async coupure(end) {
    await wait(3000);
    expectingCut = true;
    const cutAt = Date.now(), exited = once(server.child, 'exit');
    server.child.kill('SIGKILL');
    await exited;
    await boot();
    const readyAt = Date.now();
    while (people.some(person => !person.ready || person.backAt < cutAt) && Date.now() - cutAt < 30_000) await wait(20);
    const back = people.map(person => person.backAt - cutAt);
    const visitorsBack = async () => { while (visitors.some(({ ready }) => !ready) && Date.now() - cutAt < 30_000) await wait(20); return Date.now() - cutAt; };
    const visitorsBackMs = visitors.length ? await visitorsBack() : undefined;
    expectingCut = false;
    await wait(until(end));
    return { serverBackMs: readyAt - cutAt, membersBackMs: stats(back), visitorsBackMs, stillAway: people.filter(({ ready }) => !ready).length };
  },
};

const report = { date: new Date().toISOString(), machine: { cpu: cpus()[0]?.model, cores: cpus().length, memoryGiB: Math.round(totalmem() / 1024 ** 3), node: process.version },
  editors: clients, visitors: visitorCount, objects: objectCount, connectors: lineCount, shapedConnectors: elbows.length, movers, typists, phaseSeconds: phaseMs / 1000, cycles,
  network: 'Boucle locale, aucun délai de réseau ajouté.', phases: [] };
let browser;
try {
  await boot();
  const register = async name => {
    const email = `${randomUUID()}@example.test`;
    const { status, data, cookie } = await call('/api/auth/register', { method: 'POST', body: { name, email, password: `Qa-${randomUUID()}` } });
    assert.equal(status, 201, JSON.stringify(data));
    return { ...data.user, email, cookie };
  };
  const accounts = [];
  while (accounts.length < clients) accounts.push(...await Promise.all(Array.from({ length: Math.min(4, clients - accounts.length) }, (_, index) => register(`Personne ${accounts.length + index + 1}`))));
  const [owner] = accounts;
  const imported = await call('/api/boards/import', { cookie: owner.cookie, account: owner.id, method: 'POST', body: { name: 'Séance de charge', objects: [...frames, ...cards, ...lines],
    presentationSequence: frames.map(({ id }) => ({ id, omitted: false })) } });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  boardId = imported.data.board.id;
  path = `/api/boards/${boardId}`;
  grantEditors(database.path, boardId, owner, accounts.slice(1));
  const startView = await call(`${path}/start-view`, { cookie: owner.cookie, account: owner.id, method: 'PUT', body: { x: -200, y: -200, zoom: .5 } });
  assert.equal(startView.status, 200, JSON.stringify(startView.data));

  // La dernière personne travaille dans une vraie page ; les autres reprennent les capacités que cette page annonce.
  let page, cdp;
  const pageErrors = [];
  if (!values['no-page']) {
    browser = await chromium.launch(values.chromium ? { executablePath: values.chromium } : {});
    const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: 'fr-FR', viewport: { width: 1440, height: 900 } });
    const [name, ...value] = accounts.at(-1).cookie.split('=');
    await context.addCookies([{ name, value: value.join('='), url: server.origin, httpOnly: true, secure: true, sameSite: 'Lax' }]);
    page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.addInitScript(observeSession);
    const opened = page.waitForEvent('websocket', socket => socket.url().includes('/live?'));
    await page.goto(`${server.origin}/?board=${boardId}`);
    const query = new URL((await opened).url()).searchParams;
    query.delete('account');
    liveQuery = `${query}&`;
    await page.locator('#connection-status', { hasText: 'En direct' }).waitFor({ timeout: 30_000 });
    cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    if (values.profile) await cdp.send('Profiler.enable');
  }
  people.push(...accounts.slice(0, page ? -1 : undefined).map((account, index) => ({ ...account, index })));
  // Le navigateur ne se compte pas parmi les clients de protocole : il est la dernière personne du tableau.
  const joined = await Promise.all(people.map(join));
  assert.ok(joined.every(Boolean), 'Toutes les personnes doivent entrer.');
  report.joinMs = stats(people.map(({ joinMs }) => joinMs));
  if (visitorCount) {
    const issued = await call(`${path}/visitor-link`, { cookie: owner.cookie, account: owner.id, method: 'POST', body: { durationHours: 24, role: 'contribute', ...(visitorCount > 50 && { maxSessions: 120 }) } });
    assert.equal(issued.status, 201, JSON.stringify(issued.data));
    for (let index = 0; index < visitorCount; index++) {
      const { status, cookie } = await call('/api/visitors/redeem', { method: 'POST', body: { token: issued.data.token } });
      assert.equal(status, 200);
      visitors.push({ cookie, own: stickies[200 + index] });
      await visit(visitors.at(-1), issued.data.link);
    }
    for (const limit = Date.now() + 20_000; visitors.some(({ ready }) => !ready) && Date.now() < limit;) await wait(50);
    assert.ok(visitors.every(({ ready }) => ready), `Visiteurs entrés : ${visitors.filter(({ ready }) => ready).length} sur ${visitorCount} ${JSON.stringify(tally(measured.http))}`);
  }
  // Un membre ne déplace pas les post-it des visiteurs : leurs gestes seraient refusés à juste titre.
  stickies.splice(200, visitorCount);

  const pageState = async () => {
    if (!page) return undefined;
    const seen = await page.evaluate(() => window.sessionProbe.take());
    for (const [key, slot, at] of seen.motions) { const sent = motionSent.get(`${key}-${slot}`); if (sent) seen.motionToDraw.push(at - sent); }
    await cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = await cdp.send('Performance.getMetrics');
    const metric = name => metrics.find(entry => entry.name === name)?.value;
    const status = await page.locator('#connection-status').textContent();
    await page.evaluate(() => window.sessionProbe.resume());
    return { status, frameInterval: stats(seen.frames), freezesOver200Ms: seen.frames.filter(value => value > 200).length, longTask: stats(seen.longTasks), longTasksOver200Ms: seen.longTasks.filter(value => value > 200).length,
      operationToDraw: stats(seen.operationToDraw), motionToDraw: stats(seen.motionToDraw), ownPointer: stats(seen.pointer), heapMiB: Math.round(metric('JSHeapUsedSize') / 1024 ** 2), domNodes: metric('Nodes'), listeners: metric('JSEventListeners') };
  };
  if (page) await page.evaluate(() => window.sessionProbe.resume());
  await serverStats(true);
  const beating = cadence();
  // La personne de la page parcourt le tableau : sa souris bouge sans cesse et la vue défile.
  let browsing = Boolean(page);
  const wandering = (async () => {
    for (let n = 0; browsing; n++) {
      await page.mouse.move(500 + n * 37 % 500, 350 + n * 23 % 300, { steps: 4 }).catch(() => {});
      if (n % 5 === 0) await page.mouse.wheel(0, n % 10 ? 120 : -120).catch(() => {});
      await wait(100);
    }
  })();
  for (let cycle = 1; cycle <= cycles; cycle++) for (const name of phases) {
    // Un redémarrage à chaque tour cacherait une mémoire qui monte.
    if (name === 'coupure' && values['restart-cycle'] && cycle !== Number(values['restart-cycle'])) continue;
    current = name;
    measured = fresh();
    const started = performance.now();
    const profiled = page && values.profile;
    if (profiled) await cdp.send('Profiler.start');
    const outcome = await steps[name](started + phaseMs);
    if (profiled) await writeFile(`${values.output}.${cycle}-${name}.cpuprofile`, JSON.stringify((await cdp.send('Profiler.stop')).profile));
    const collected = measured, seconds = (performance.now() - started) / 1000;
    const measuredServer = await serverStats(), measuredPage = await pageState();
    measured = fresh();
    const memory = await serverStats(true);
    const phase = { cycle, name, seconds: Math.round(seconds), sent: collected.sent, perSecond: Math.round(collected.sent / seconds), ...Object.fromEntries(['ack', 'remote', 'motion', 'typing', 'visitorSees', 'visitorWrite', 'notes', 'reads', 'scenes', 'ballots', 'voters', 'slides', 'views', 'reveals']
      .filter(key => collected[key].length).map(key => [key, stats(collected[key])])),
    outcome, errors: tally(collected.errors), http: tally(collected.http), receivedMiBPerSecond: Math.round(collected.bytes / 1024 ** 2 / seconds * 10) / 10,
    server: { ...measuredServer, rssAfterGcMiB: memory.rssMiB, heapAfterGcMiB: memory.heapMiB }, ...(measuredPage && { page: measuredPage }) };
    report.phases.push(phase);
    console.log(JSON.stringify(phase));
  }
  browsing = false;
  running = false;
  await Promise.all([beating, wandering]);
  for (const limit = Date.now() + 10_000; [...pending.values()].some(({ acknowledged }) => !acknowledged) && Date.now() < limit;) await wait(50);
  await wait(1000);
  const unanswered = [...pending.values()].filter(({ acknowledged }) => !acknowledged);
  const scene = await call(path, { cookie: owner.cookie, account: owner.id });
  finishing = true;
  report.integrity = { sent: total.sent, acknowledged: total.acknowledged, lost: unanswered.length, resent: total.resent, refused: tally(total.refused), unexpectedDisconnects: tally(total.disconnects),
    revision: scene.data.revision, membersAtRevision: people.filter(({ revision }) => revision === scene.data.revision).length, members: people.length,
    visitorWrites: visitors.reduce((sum, { written = 0 }) => sum + written, 0), visitorScenes: visitors.reduce((sum, { scenes = 0 }) => sum + scenes, 0), pageErrors };
  if (page) {
    // La page montre-t-elle bien ce qui est enregistré ? Sa dernière révision reçue le dit.
    report.integrity.pageRevision = await page.evaluate(() => window.sessionProbe.revision());
    await page.screenshot({ path: values.output.replace(/\.json$/u, '.png') });
  }
  await mkdir(dirname(values.output), { recursive: true });
  await writeFile(values.output, `${JSON.stringify(report, null, 1)}\n`);
  console.log(JSON.stringify({ joinMs: report.joinMs, integrity: report.integrity }));
  assert.equal(unanswered.length, 0, 'Des modifications envoyées sont restées sans réponse.');
  assert.equal(report.integrity.membersAtRevision, people.length, 'Des personnes n’ont pas reçu la dernière révision.');
  assert.deepEqual(report.integrity.unexpectedDisconnects, {}, 'Des liaisons se sont coupées sans raison.');
} finally {
  finishing = true;
  running = false;
  await browser?.close();
  for (const { socket } of [...people, ...visitors]) socket?.terminate();
  if (server?.child.connected) { const exited = once(server.child, 'exit'); server.child.send('close'); await exited; }
  agent.destroy();
  await database.close();
}
