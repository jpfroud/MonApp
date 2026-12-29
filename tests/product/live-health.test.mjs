/** Liaisons en direct : gros messages, contrôles de présence et sessions fermées ailleurs. */
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { createByteBudget, liveBytes, watchPresence } from '../../server/live-health.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const mebibyte = 1024 * 1024;

test('le budget d’un compte suit toutes ses liaisons, se refait avec le temps et s’oublie', () => {
  let time = 0;
  const budget = createByteBudget({ burst: 4 * mebibyte, perSecond: mebibyte, now: () => time });
  for (let index = 0; index < 4; index++) assert.equal(budget.spend('a', mebibyte), 0);
  assert.equal(budget.spend('a', mebibyte / 2), 500);
  assert.equal(budget.spend('b', mebibyte), 0);
  time += 2_500;
  assert.equal(budget.spend('a', 2 * mebibyte), 0);
  assert.equal(budget.spend('a', mebibyte), 1_000);
  budget.spend('a', 1_000 * mebibyte);
  assert.equal(budget.spend('a', 0), 20_000);
  time += 61_000;
  budget.spend('c', 1);
  assert.equal(budget.size(), 1);
});

function socket() {
  const handle = { bytesWritten: 0, writeQueueSize: 0 };
  return Object.assign(new EventEmitter(), { _socket: { _handle: handle }, handle, bufferedAmount: 0, pings: [], ping(data) { this.pings.push(data); } });
}

test('une réponse devinée ne prouve rien, la bonne tient la liaison', () => {
  let time = 0;
  const link = socket();
  const health = watchPresence(link, { now: () => time });
  for (let beat = 0; beat < 4; beat++) { time += 25_000; health.beat(); link.emit('pong', Buffer.alloc(0)); link.emit('pong', Buffer.alloc(8)); }
  assert.equal(health.silentFor(), 100_000);
  link.emit('pong', link.pings.at(-1));
  assert.equal(health.silentFor(), 0);
});

test('un long envoi régulier tient la liaison, un envoi arrêté non, même avec des messages', () => {
  let time = 0;
  const link = socket();
  Object.assign(link.handle, { bytesWritten: 20 * mebibyte, writeQueueSize: 20 * mebibyte });
  link.bufferedAmount = 20 * mebibyte;
  const health = watchPresence(link, { now: () => time });
  for (let beat = 0; beat < 5; beat++) { time += 25_000; link.handle.writeQueueSize -= 3_000_000; health.beat(); assert.equal(health.silentFor(), 0); }
  for (let beat = 0; beat < 4; beat++) { time += 25_000; health.beat(); health.heard(); }
  assert.equal(health.silentFor(), 100_000);
});

test('un curseur énorme ferme la liaison ; une session fermée ailleurs aussi, en quelques secondes', { timeout: 30_000 }, async t => {
  const { path, close } = await temporaryDatabase();
  const app = await startServer(path);
  t.after(async () => { await app.close(); await close(); });
  const owner = await account(app.url, 'Propriétaire');
  const { data } = await request(app.url, '/api/boards', { method: 'POST', cookie: owner.cookie, body: { name: 'Présence' } });
  const id = data.board?.id ?? data.id;
  const heavy = connectBoard(app.url, id, owner.cookie);
  await once(heavy.socket, 'open');
  const cut = once(heavy.socket, 'close');
  heavy.socket.send(JSON.stringify({ type: 'presence', x: 1, y: 1, bourrage: 'x'.repeat(liveBytes.light) }));
  assert.equal((await cut)[0], 1008);

  const page = connectBoard(app.url, id, owner.cookie);
  await once(page.socket, 'open');
  const closed = once(page.socket, 'close');
  const from = performance.now();
  const sql = new DatabaseSync(path);
  sql.prepare('DELETE FROM sessions WHERE user_id = ?').run(owner.id);
  sql.close();
  await closed;
  assert.ok(performance.now() - from < 8_000);
});

test('une page silencieuse garde sa liaison ; une rafale de contrôles la ferme ; un gros collage attend sans rien perdre', { timeout: 40_000 }, async t => {
  const { path, close } = await temporaryDatabase();
  const app = await startServer(path);
  t.after(async () => { await app.close(); await close(); });
  const owner = await account(app.url, 'Propriétaire');
  const { data } = await request(app.url, '/api/boards', { method: 'POST', cookie: owner.cookie, body: { name: 'Contrôles' } });
  const id = data.board?.id ?? data.id;
  const open = async () => { const page = connectBoard(app.url, id, owner.cookie); await once(page.socket, 'open'); return page.socket; };
  const calm = await open(), other = await open(), noisy = await open(), busy = await open();
  const ended = once(noisy, 'close');
  // Plus de contrôles qu’il n’en faut, mais étalés : la fenêtre se referme entre eux.
  for (let round = 0; round < 3; round++) {
    for (let index = 0; index < 60; index++) calm.pong();
    await new Promise(resolve => setTimeout(resolve, 1_050));
  }
  assert.equal(calm.readyState, 1);
  for (let index = 0; index < 400; index++) noisy.ping();
  await ended; // Le motif se perd parfois : l’autre bout écrit encore quand la liaison se ferme.
  // 36 messages refusés de près d’un mébioctet dépassent le budget : la liaison ralentit et répond à tous.
  let refused = 0;
  busy.on('message', raw => { if (JSON.parse(raw).type === 'error') refused++; });
  for (let index = 0; index < 36; index++) busy.send(JSON.stringify({ type: 'op-inconnue', contenu: 'x'.repeat(1_000_000) }));
  // Un autre onglet, retenu par la même dette, envoie de petits messages : ils arrivent ensemble et passent tous.
  let answers = 0;
  other.on('message', raw => { if (JSON.parse(raw).type === 'error') answers++; });
  other.send(JSON.stringify({ type: 'op-inconnue', contenu: 'x'.repeat(1_000_000) }));
  for (let round = 0; round < 20; round++) {
    for (let index = 0; index < 12; index++) other.send(JSON.stringify({ type: 'inconnu', contenu: 'x'.repeat(200) }));
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  while (refused < 36) { assert.equal(busy.readyState, 1); await new Promise(resolve => setTimeout(resolve, 50)); }
  while (answers < 241) { assert.equal(other.readyState, 1); await new Promise(resolve => setTimeout(resolve, 50)); }
});

test('un compte au plafond : une arrivée attend sans recevoir de tableau, un onglet sans file reste ouvert', { timeout: 30_000 }, async t => {
  const { path, close } = await temporaryDatabase();
  const app = await startServer(path);
  t.after(async () => { await app.close(); await close(); });
  const owner = await account(app.url, 'Propriétaire');
  const { data } = await request(app.url, '/api/boards', { method: 'POST', cookie: owner.cookie, body: { name: 'Plafond' } });
  const id = data.board?.id ?? data.id;
  const calm = connectBoard(app.url, id, owner.cookie);
  await once(calm.socket, 'open');
  // Une file pleine pour le seul plafond du compte : vue partout, elle ferait aussi couper cet onglet comme lecteur en retard.
  const own = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'bufferedAmount');
  let full = true;
  Object.defineProperty(WebSocket.prototype, 'bufferedAmount', { ...own, get() { return full && this._isServer && new Error().stack.includes('relieve') ? liveBytes.waiting + 1 : own.get.call(this); } });
  t.after(() => Object.defineProperty(WebSocket.prototype, 'bufferedAmount', own));
  for (let index = 0; index < 5; index++) {
    const late = connectBoard(app.url, id, owner.cookie);
    let boards = 0;
    late.socket.on('message', raw => { if (JSON.parse(raw).type === 'snapshot') boards++; });
    assert.equal((await once(late.socket, 'close'))[0], 1013);
    assert.equal(boards, 0);
  }
  full = false;
  assert.equal(calm.socket.readyState, 1);
  const back = connectBoard(app.url, id, owner.cookie);
  await back.next(({ type }) => type === 'snapshot');
});

test('un compte en dette : une liaison neuve attend, puis des retenues courtes gardent le crédit d’une longue, et ce crédit s’oublie', { timeout: 60_000 }, async t => {
  const { path, close } = await temporaryDatabase();
  const app = await startServer(path);
  t.after(async () => { await app.close(); await close(); });
  const owner = await account(app.url, 'Propriétaire');
  const { data } = await request(app.url, '/api/boards', { method: 'POST', cookie: owner.cookie, body: { name: 'Dette' } });
  const id = data.board?.id ?? data.id;
  const open = async () => { const page = connectBoard(app.url, id, owner.cookie); await once(page.socket, 'open'); return page.socket; };
  const heavy = await Promise.all(Array.from({ length: 28 }, open));
  // La dette dure plusieurs secondes de plus que la mesure : une machine lente en laisse passer une partie avant de la commencer.
  for (let round = 0; round < 3; round++) for (const socket of heavy) socket.send(JSON.stringify({ type: 'op-inconnue', contenu: 'x'.repeat(1_000_000) }));
  // La retenue a commencé quand plus rien ne part : une machine lente met plus longtemps à recevoir ces 84 Mo.
  for (let still = 0, last; still < 3;) {
    await new Promise(resolve => setTimeout(resolve, 100));
    const waiting = heavy.reduce((total, socket) => total + socket.bufferedAmount, 0);
    still = waiting === last ? still + 1 : 0;
    last = waiting;
  }
  const fresh = await open();
  let answers = 0, firstAt;
  fresh.on('message', raw => { if (JSON.parse(raw).type === 'error') { answers++; firstAt ??= performance.now(); } });
  const from = performance.now();
  // Deux fois la limite d’une seconde, moins que ce que la retenue a duré.
  for (let index = 0; index < 240; index++) fresh.send(JSON.stringify({ type: 'inconnu', contenu: 'x'.repeat(6_000) }));
  while (!firstAt) await new Promise(resolve => setTimeout(resolve, 20));
  const held = firstAt - from;
  t.diagnostic(`retenue de ${Math.round(held)} ms`);
  assert.ok(held > 1_100, `${Math.round(held)} ms`);
  while (answers < 240) { assert.equal(fresh.readyState, 1); await new Promise(resolve => setTimeout(resolve, 20)); }
  await new Promise(resolve => setTimeout(resolve, 11_000));
  const ended = once(fresh, 'close');
  for (let index = 0; index < 400; index++) fresh.ping();
  await ended;
});
