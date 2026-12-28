/** Liaisons en direct : gros messages, contrôles de présence et sessions fermées ailleurs. */
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createByteBudget, liveBytes, watchPresence } from '../../server/live-health.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const mebibyte = 1024 * 1024;

test('le budget d’un compte suit toutes ses liaisons, se refait avec le temps et s’oublie', () => {
  let time = 0;
  const budget = createByteBudget({ burst: 4 * mebibyte, perSecond: mebibyte, now: () => time });
  for (let index = 0; index < 4; index++) assert.equal(budget.spend('a', mebibyte), true);
  assert.equal(budget.spend('a', 1), false);
  assert.equal(budget.spend('b', mebibyte), true);
  time += 2_000;
  assert.equal(budget.spend('a', 2 * mebibyte), true);
  assert.equal(budget.spend('a', 1), false);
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
